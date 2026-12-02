//! Instruction modules & shared NAV/valuation helpers for `blender_vaults`.

pub mod admin_fees;
pub mod binary_hedge;
pub mod crank_rebalance;
pub mod short_pool;
pub mod vault_lifecycle;

pub use admin_fees::*;
pub use binary_hedge::*;
pub use crank_rebalance::*;
pub use short_pool::*;
pub use vault_lifecycle::*;

use anchor_lang::prelude::*;
use blender_math::{
    base_to_quote_notional_floor, clmm_amounts_from_liquidity, clmm_base_weight_bps,
    cpmm_amounts_from_liquidity, lp_value_quote, net_delta_bps, perp_equity_quote,
    perp_leverage_bps, perp_margin_ratio_bps, preview_redeem, price_e6_to_price_raw_q64,
    CPMM_BASE_WEIGHT_BPS,
};
use pinocchio::AccountView;

use crate::errors::{map_math_err, VaultError};
use crate::state::{
    BlenderVault, LeveragedShortPool, LpPositionView, PerpPositionView, VenueMarketView,
    AMM_MODE_CLMM, STRATEGY_CASH_AND_CARRY, STRATEGY_REVERSE_CASH_AND_CARRY,
};
use crate::token_ext::read_token_balance;

/// Live mark-to-market breakdown of a `BlenderVault` across all legs.
#[derive(Clone, Copy, Debug, Default)]
pub struct VaultNavSnapshot {
    pub nav_quote: u64,
    pub idle_quote: u64,
    pub spot_base: u64,
    pub spot_base_quote: u64,
    pub lp_base: u64,
    pub lp_quote: u64,
    pub lp_value_quote: u64,
    pub lp_liquidity: u128,
    pub lp_sqrt_lower_x64: u128,
    pub lp_sqrt_upper_x64: u128,
    pub perp_base: i64,
    pub perp_equity_quote: u64,
    pub short_receipt_shares: u64,
    pub short_receipt_equity_quote: u64,
    pub short_receipt_base: i64,
    pub total_perp_base: i64,
    pub total_perp_equity_quote: u64,
    pub price_raw_q64: u128,
    pub mark_price_raw_q64: u128,
    pub wb_bps: u64,
    pub net_delta_quote: i128,
    pub net_delta_bps: u16,
    pub margin_ratio_bps: u32,
    pub actual_leverage_bps: u32,
}

/// Marks a `LeveragedShortPool` (or `bLONG-Lx` pool) live NAV, perp equity, and margin ratio.
pub fn mark_short_pool_nav(
    pool: &LeveragedShortPool,
    quote_vault: &AccountView,
    venue_market: &VenueMarketView,
    perp_pos: Option<PerpPositionView>,
    now_ts: i64,
) -> Result<(u64, u64, i64, u32, u32, u128)> {
    let idle_quote = read_token_balance(quote_vault)?;
    let mark_price_q64 = price_e6_to_price_raw_q64(
        venue_market.mark_price_e6,
        pool.base_decimals,
        pool.quote_decimals,
    )
    .map_err(map_math_err)?;
    let proj_cum_funding = venue_market.projected_cum_funding_q64(now_ts)?;

    let (perp_eq, base_size) = if let Some(pp) = perp_pos {
        let eq = perp_equity_quote(
            pp.margin_quote,
            pp.base_size,
            pp.quote_entry,
            mark_price_q64,
            proj_cum_funding,
            pp.last_cum_funding_q64,
        )
        .map_err(map_math_err)?;
        (eq, pp.base_size)
    } else {
        (0u64, 0i64)
    };

    let nav = idle_quote
        .checked_add(perp_eq)
        .ok_or(VaultError::MathOverflow)?;
    let margin_ratio =
        perp_margin_ratio_bps(perp_eq, base_size, mark_price_q64).map_err(map_math_err)?;
    let leverage = perp_leverage_bps(nav, base_size, mark_price_q64).map_err(map_math_err)?;
    Ok((nav, perp_eq, base_size, margin_ratio, leverage, mark_price_q64))
}

/// Marks a `BlenderVault` live across idle quote, spot base, AMM LP, direct perp, and `bSHORT-Lx` receipt custody.
#[allow(clippy::too_many_arguments)]
pub fn mark_vault_nav(
    vault: &BlenderVault,
    vault_address: &Address,
    quote_vault: &AccountView,
    base_vault: &AccountView,
    venue_market: &VenueMarketView,
    perp_pos_view: &AccountView,
    lp_pos_view: &AccountView,
    short_pool_view: &AccountView,
    short_receipt_vault_view: &AccountView,
    short_perp_pos_opt: Option<&AccountView>,
    short_quote_vault_opt: Option<&AccountView>,
    now_ts: i64,
) -> Result<VaultNavSnapshot> {
    let idle_quote = read_token_balance(quote_vault)?;
    let spot_base = read_token_balance(base_vault)?;

    let price_raw_q64 = price_e6_to_price_raw_q64(
        venue_market.oracle_price_e6,
        vault.base_decimals,
        vault.quote_decimals,
    )
    .map_err(map_math_err)?;
    let mark_price_raw_q64 = price_e6_to_price_raw_q64(
        venue_market.mark_price_e6,
        vault.base_decimals,
        vault.quote_decimals,
    )
    .map_err(map_math_err)?;
    let spot_base_quote =
        base_to_quote_notional_floor(spot_base, price_raw_q64).map_err(map_math_err)?;

    // LP Position valuation
    let lp_opt = LpPositionView::load_optional(
        lp_pos_view,
        &vault.venue_program,
        &vault.venue_market,
        vault_address,
    )?;
    let (lp_base, lp_quote, lp_val, lp_liq, lp_sa, lp_sb) = if let Some(lp) = lp_opt {
        let (x, y) = if lp.liquidity == 0 {
            (0u64, 0u64)
        } else if vault.amm_mode == AMM_MODE_CLMM
            && lp.sqrt_price_lower_x64 > 0
            && lp.sqrt_price_lower_x64 < lp.sqrt_price_upper_x64
        {
            clmm_amounts_from_liquidity(
                lp.liquidity,
                venue_market.sqrt_price_x64,
                lp.sqrt_price_lower_x64,
                lp.sqrt_price_upper_x64,
                false,
            )
            .map_err(map_math_err)?
        } else {
            cpmm_amounts_from_liquidity(lp.liquidity, venue_market.sqrt_price_x64, false)
                .map_err(map_math_err)?
        };
        let total_b = x.checked_add(lp.fee_owed_base).ok_or(VaultError::MathOverflow)?;
        let total_q = y.checked_add(lp.fee_owed_quote).ok_or(VaultError::MathOverflow)?;
        let v = lp_value_quote(total_b, total_q, price_raw_q64).map_err(map_math_err)?;
        (
            total_b,
            total_q,
            v,
            lp.liquidity,
            lp.sqrt_price_lower_x64,
            lp.sqrt_price_upper_x64,
        )
    } else {
        (0, 0, 0, 0, 0, 0)
    };

    // Direct Perp Position valuation
    let proj_cum_funding = venue_market.projected_cum_funding_q64(now_ts)?;
    let perp_opt = PerpPositionView::load_optional(
        perp_pos_view,
        &vault.venue_program,
        &vault.venue_market,
        vault_address,
    )?;
    let (perp_base, perp_eq) = if let Some(pp) = perp_opt {
        let eq = perp_equity_quote(
            pp.margin_quote,
            pp.base_size,
            pp.quote_entry,
            mark_price_raw_q64,
            proj_cum_funding,
            pp.last_cum_funding_q64,
        )
        .map_err(map_math_err)?;
        (pp.base_size, eq)
    } else {
        (0i64, 0u64)
    };

    // Composable bSHORT-Lx receipt custody valuation
    let mut short_receipt_shares = 0u64;
    let mut short_receipt_equity = 0u64;
    let mut short_receipt_base = 0i64;
    let mut short_margin_ratio = u32::MAX;

    if vault.uses_short_pool()
        && anchor_lang::address_eq(short_pool_view.address(), &vault.short_pool)
        && short_pool_view.owned_by(&crate::ID)
    {
        if short_receipt_vault_view.data_len() >= crate::token_ext::SPL_TOKEN_ACCOUNT_BASE_LEN {
            short_receipt_shares = read_token_balance(short_receipt_vault_view)?;
        }
        if short_receipt_shares > 0 {
            let sp_data = short_pool_view.try_borrow()?;
            require!(sp_data.len() >= 8 + 400, VaultError::InvalidVenueProgram);
            let sp: &LeveragedShortPool = bytemuck::from_bytes(&sp_data[8..8 + 400]);

            // Mark short pool live when its perp & quote vault are supplied; otherwise use cached `last_nav_quote`.
            let (sp_nav, sp_base, sp_mr) =
                if let (Some(sp_pp_v), Some(sp_qv_v)) = (short_perp_pos_opt, short_quote_vault_opt) {
                    let sp_pp = PerpPositionView::load_optional(
                        sp_pp_v,
                        &sp.venue_program,
                        &sp.venue_market,
                        short_pool_view.address(),
                    )?;
                    let (nav, _peq, bsz, mr, _lev, _) =
                        mark_short_pool_nav(sp, sp_qv_v, venue_market, sp_pp, now_ts)?;
                    (nav, bsz, mr)
                } else {
                    (sp.last_nav_quote, 0i64, sp.last_margin_ratio_bps)
                };

            short_receipt_equity = preview_redeem(short_receipt_shares, sp_nav, sp.total_shares)
                .map_err(map_math_err)?;
            if sp.total_shares > 0 && sp_base != 0 {
                let pro_rata = (sp_base as i128)
                    .checked_mul(short_receipt_shares as i128)
                    .ok_or(VaultError::MathOverflow)?
                    / (sp.total_shares as i128);
                short_receipt_base = i64::try_from(pro_rata).map_err(|_| VaultError::MathOverflow)?;
            }
            short_margin_ratio = sp_mr;
        }
    }

    let total_perp_base = perp_base
        .checked_add(short_receipt_base)
        .ok_or(VaultError::MathOverflow)?;
    let total_perp_equity = perp_eq
        .checked_add(short_receipt_equity)
        .ok_or(VaultError::MathOverflow)?;

    let nav_quote = idle_quote
        .checked_add(spot_base_quote)
        .and_then(|v| v.checked_add(lp_val))
        .and_then(|v| v.checked_add(total_perp_equity))
        .ok_or(VaultError::MathOverflow)?;

    // Determine effective base weight w_b
    let wb_bps = if vault.strategy_kind == STRATEGY_CASH_AND_CARRY
        || vault.strategy_kind == STRATEGY_REVERSE_CASH_AND_CARRY
    {
        blender_math::CASH_AND_CARRY_BASE_WEIGHT_BPS
    } else if vault.amm_mode == AMM_MODE_CLMM && lp_sa > 0 && lp_sa < lp_sb {
        clmm_base_weight_bps(venue_market.sqrt_price_x64, lp_sa, lp_sb).map_err(map_math_err)?
    } else {
        CPMM_BASE_WEIGHT_BPS
    };

    let (net_delta_quote, net_delta_bps_val) = net_delta_bps(
        spot_base,
        lp_base,
        total_perp_base,
        price_raw_q64,
        nav_quote,
    )
    .map_err(map_math_err)?;

    let direct_mr =
        perp_margin_ratio_bps(perp_eq, perp_base, mark_price_raw_q64).map_err(map_math_err)?;
    let margin_ratio_bps = direct_mr.min(short_margin_ratio);
    let actual_leverage_bps =
        perp_leverage_bps(total_perp_equity, total_perp_base, mark_price_raw_q64)
            .map_err(map_math_err)?;

    Ok(VaultNavSnapshot {
        nav_quote,
        idle_quote,
        spot_base,
        spot_base_quote,
        lp_base,
        lp_quote,
        lp_value_quote: lp_val,
        lp_liquidity: lp_liq,
        lp_sqrt_lower_x64: lp_sa,
        lp_sqrt_upper_x64: lp_sb,
        perp_base,
        perp_equity_quote: perp_eq,
        short_receipt_shares,
        short_receipt_equity_quote: short_receipt_equity,
        short_receipt_base,
        total_perp_base,
        total_perp_equity_quote: total_perp_equity,
        price_raw_q64,
        mark_price_raw_q64,
        wb_bps,
        net_delta_quote,
        net_delta_bps: net_delta_bps_val,
        margin_ratio_bps,
        actual_leverage_bps,
    })
}
