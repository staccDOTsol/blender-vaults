//! Permissionless real-time on-chain strategy rebalancer (`#[discrim = 7] crank_rebalance`).
//!
//! Supports all 4 mechanical strategies across ANY SPL Token or Token-2022 `(base_mint, quote_mint)`:
//! 0. `CashAndCarry`: spot base + leveraged short perp (`w_b = 10_000`, positive funding harvest)
//! 1. `DeltaNeutralLp`: CPMM (`w_b = 5_000`) / CLMM (`w_b(s)`) LP + leveraged short perp / `bSHORT-Lx`
//! 2. `ReverseCashAndCarry`: negative-funding harvest (`+L * E / P` long perp + base offset)
//! 3. `HybridBorrowLpGamma`: CLMM/CPMM LP + high-L perp gamma hedge (composable with borrow banks)
//!
//! Enforces strict post-rebalance NAV slippage (`<= hard_max_rebalance_slippage_bps <= 50 bps`),
//! net delta tolerance (`<= target_delta_tol_bps`), maintenance margin health, and immutable
//! bounded keeper bounty (`<= hard_max_keeper_bounty_bps <= 25 bps`, Lean T27).

use anchor_lang::prelude::*;
use blender_math::{
    allocate_deployable_equity, base_to_quote_notional_ceil, clmm_amounts_from_liquidity,
    clmm_base_weight_bps, clmm_liquidity_from_quote_budget, compute_symmetric_clmm_range,
    cpmm_amounts_from_liquidity, cpmm_liquidity_from_quote_budget, mul_div_ceil_u64,
    mul_div_floor_u64, perp_equity_quote, preview_withdraw, quote_to_base_atoms_floor, BPS,
    CASH_AND_CARRY_BASE_WEIGHT_BPS, CPMM_BASE_WEIGHT_BPS,
};

use crate::adapters::blender_venue::{
    cpi_accrue_funding, cpi_add_lp_liquidity, cpi_deposit_perp_margin, cpi_modify_perp_position,
    cpi_recenter_lp_range, cpi_remove_lp_liquidity, cpi_spot_swap, cpi_withdraw_perp_margin,
};
use crate::errors::{map_math_err, VaultError};
use crate::events::VaultRebalancedEvent;
use crate::instructions::{
    burn_leveraged_receipt_raw, mark_short_pool_nav, mark_vault_nav, mint_leveraged_receipt_raw,
};
use crate::state::{
    BlenderVault, LeveragedShortPool, PerpPositionView, VenueMarketView, AMM_MODE_CLMM,
    FUNDING_MODE_AUTO_FLIP_BIDIRECTIONAL, FUNDING_MODE_DERISK_ON_NEGATIVE, PERP_DIR_FLAT,
    PERP_DIR_LONG, PERP_DIR_SHORT, SHORT_POOL_SEED, STRATEGY_CASH_AND_CARRY,
    STRATEGY_DELTA_NEUTRAL_LP, STRATEGY_HYBRID_BORROW_LP_GAMMA, STRATEGY_REVERSE_CASH_AND_CARRY,
    VAULT_SEED, VAULT_SHORT_RCPT_SEED,
};
use crate::token_ext::{
    create_pda_token_account, read_token_balance, token_transfer_checked_delta,
};

#[derive(Accounts)]
pub struct CrankRebalance {
    pub keeper: Signer,
    /// CHECK: Keeper quote token account receiving bounded bounty.
    #[account(mut)]
    pub keeper_quote_account: UncheckedAccount,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.quote_mint.as_ref(), vault.base_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump
    )]
    pub vault: Account<BlenderVault>,
    /// CHECK: Bound to `vault.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.base_vault`.
    #[account(mut)]
    pub base_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Bound to `vault.base_mint`.
    pub base_mint: UncheckedAccount,
    /// CHECK: Bound to `vault.venue_market`.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Venue base vault.
    #[account(mut)]
    pub venue_base_vault: UncheckedAccount,
    /// CHECK: Venue quote vault.
    #[account(mut)]
    pub venue_quote_vault: UncheckedAccount,
    /// CHECK: Venue perp vault.
    #[account(mut)]
    pub venue_perp_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.perp_position`.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Bound to `vault.lp_position`.
    #[account(mut)]
    pub lp_position: UncheckedAccount,
    /// CHECK: Optional `LeveragedShortPool` (validated when `vault.uses_short_pool()`).
    #[account(mut)]
    pub short_pool: UncheckedAccount,
    /// CHECK: Optional `bSHORT-Lx` share mint.
    #[account(mut)]
    pub short_share_mint: UncheckedAccount,
    /// CHECK: Optional short pool quote vault.
    #[account(mut)]
    pub short_quote_vault: UncheckedAccount,
    /// CHECK: Optional short pool perp position.
    #[account(mut)]
    pub short_perp_position: UncheckedAccount,
    /// CHECK: Vault `bSHORT-Lx` custody vault.
    #[account(mut)]
    pub short_receipt_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.venue_program`.
    pub venue_program: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Bound to `vault.base_token_program`.
    pub base_token_program: UncheckedAccount,
    /// CHECK: Bound to `vault.share_token_program`.
    pub share_token_program: UncheckedAccount,
}

pub fn handle_crank_rebalance(ctx: &mut Context<CrankRebalance>) -> Result<()> {
    require!(
        ctx.accounts.vault.reentrancy_lock == 0,
        VaultError::ReentrancyDetected
    );
    require!(
        anchor_lang::address_eq(ctx.accounts.quote_vault.address(), &ctx.accounts.vault.quote_vault)
            && anchor_lang::address_eq(ctx.accounts.base_vault.address(), &ctx.accounts.vault.base_vault)
            && anchor_lang::address_eq(ctx.accounts.quote_mint.address(), &ctx.accounts.vault.quote_mint)
            && anchor_lang::address_eq(ctx.accounts.base_mint.address(), &ctx.accounts.vault.base_mint)
            && anchor_lang::address_eq(ctx.accounts.venue_market.address(), &ctx.accounts.vault.venue_market)
            && anchor_lang::address_eq(ctx.accounts.perp_position.address(), &ctx.accounts.vault.perp_position)
            && anchor_lang::address_eq(ctx.accounts.lp_position.address(), &ctx.accounts.vault.lp_position)
            && anchor_lang::address_eq(ctx.accounts.venue_program.address(), &ctx.accounts.vault.venue_program)
            && anchor_lang::address_eq(ctx.accounts.quote_token_program.address(), &ctx.accounts.vault.quote_token_program)
            && anchor_lang::address_eq(ctx.accounts.base_token_program.address(), &ctx.accounts.vault.base_token_program)
            && anchor_lang::address_eq(ctx.accounts.share_token_program.address(), &ctx.accounts.vault.share_token_program),
        VaultError::InvalidVenueProgram
    );

    ctx.accounts.vault.reentrancy_lock = 1;
    let vault_key = *ctx.accounts.vault.account().address();
    let vault_handle = ctx.accounts.vault.to_cpi_handle();
    let uses_short_pool = ctx.accounts.vault.uses_short_pool();

    let clock = Clock::get()?;
    let vm_pre = VenueMarketView::load(
        ctx.accounts.venue_market.account(),
        ctx.accounts.venue_program.address(),
    )?;
    vm_pre.validate_oracle(
        clock.unix_timestamp,
        ctx.accounts.vault.max_oracle_staleness_secs,
        ctx.accounts.vault.max_oracle_conf_bps,
        Some(ctx.accounts.vault.max_mark_deviation_bps),
    )?;
    require!(
        anchor_lang::address_eq(ctx.accounts.venue_base_vault.address(), &vm_pre.base_vault)
            && anchor_lang::address_eq(ctx.accounts.venue_quote_vault.address(), &vm_pre.quote_vault)
            && anchor_lang::address_eq(ctx.accounts.venue_perp_vault.address(), &vm_pre.perp_vault),
        VaultError::InvalidVenueProgram
    );

    // 1. Permissionless funding accrual on venue before marking NAV
    cpi_accrue_funding(
        ctx.accounts.venue_program.address(),
        ctx.accounts.venue_market.account(),
    )?;
    let vm = VenueMarketView::load(
        ctx.accounts.venue_market.account(),
        ctx.accounts.venue_program.address(),
    )?;

    let (sp_pp_opt, sp_qv_opt) = if uses_short_pool {
        (
            Some(ctx.accounts.short_perp_position.account()),
            Some(ctx.accounts.short_quote_vault.account()),
        )
    } else {
        (None, None)
    };

    let pre = mark_vault_nav(
        &ctx.accounts.vault,
        &vault_key,
        ctx.accounts.quote_vault.account(),
        ctx.accounts.base_vault.account(),
        &vm,
        ctx.accounts.perp_position.account(),
        ctx.accounts.lp_position.account(),
        ctx.accounts.short_pool.account(),
        ctx.accounts.short_receipt_vault.account(),
        sp_pp_opt,
        sp_qv_opt,
        clock.unix_timestamp,
    )?;
    require!(pre.nav_quote > 0, VaultError::InsolventVault);

    // 2. Cooldown check (bypassed during emergency margin rescue or first deployment)
    let emergency_margin = pre.margin_ratio_bps < u32::from(vm.init_margin_bps);
    if ctx.accounts.vault.last_rebalance_ts > 0 && !emergency_margin {
        let elapsed = clock
            .unix_timestamp
            .saturating_sub(ctx.accounts.vault.last_rebalance_ts);
        require!(
            elapsed >= i64::from(ctx.accounts.vault.min_rebalance_interval_secs),
            VaultError::RebalanceCooldown
        );
    }

    // 3. Evaluate rebalance triggers
    let clmm_out_of_range = (ctx.accounts.vault.strategy_kind == STRATEGY_DELTA_NEUTRAL_LP
        || ctx.accounts.vault.strategy_kind == STRATEGY_HYBRID_BORROW_LP_GAMMA)
        && ctx.accounts.vault.amm_mode == AMM_MODE_CLMM
        && (pre.lp_sqrt_lower_x64 == 0
            || vm.sqrt_price_x64 <= pre.lp_sqrt_lower_x64
            || vm.sqrt_price_x64 >= pre.lp_sqrt_upper_x64);

    let want_derisk = ctx.accounts.vault.funding_mode == FUNDING_MODE_DERISK_ON_NEGATIVE
        && (if ctx.accounts.vault.is_derisked == 0 {
            vm.funding_rate_bps_per_day <= i64::from(ctx.accounts.vault.funding_exit_bps_per_day)
        } else {
            vm.funding_rate_bps_per_day < i64::from(ctx.accounts.vault.funding_enter_bps_per_day)
        });
    let funding_regime_flip = want_derisk != (ctx.accounts.vault.is_derisked != 0);

    let want_reverse_long = ctx.accounts.vault.strategy_kind == STRATEGY_REVERSE_CASH_AND_CARRY
        || (ctx.accounts.vault.funding_mode == FUNDING_MODE_AUTO_FLIP_BIDIRECTIONAL
            && vm.funding_rate_bps_per_day <= i64::from(ctx.accounts.vault.funding_exit_bps_per_day));
    let direction_flip = (want_reverse_long && ctx.accounts.vault.active_perp_direction() != PERP_DIR_LONG)
        || (!want_reverse_long
            && !want_derisk
            && ctx.accounts.vault.active_perp_direction() == PERP_DIR_LONG);

    let target_reserve = mul_div_ceil_u64(
        pre.nav_quote,
        u64::from(ctx.accounts.vault.reserve_buffer_bps),
        BPS,
    )
    .map_err(map_math_err)?;
    let idle_diff = pre.idle_quote.abs_diff(target_reserve);
    let idle_drift_actual =
        mul_div_floor_u64(idle_diff, BPS, pre.nav_quote).map_err(map_math_err)?;
    let idle_trigger = !want_derisk && idle_drift_actual > u64::from(ctx.accounts.vault.idle_drift_bps);

    let delta_trigger = pre.net_delta_bps > ctx.accounts.vault.max_delta_drift_bps;
    let lev_trigger = !want_derisk
        && pre.total_perp_base != 0
        && pre
            .actual_leverage_bps
            .abs_diff(ctx.accounts.vault.target_leverage_bps)
            > ctx.accounts.vault.max_leverage_drift_bps;

    require!(
        emergency_margin
            || clmm_out_of_range
            || funding_regime_flip
            || direction_flip
            || idle_trigger
            || delta_trigger
            || lev_trigger,
        VaultError::NoRebalanceNeeded
    );

    let vault_id_le = ctx.accounts.vault.vault_id.to_le_bytes();
    let vault_bump_arr = [ctx.accounts.vault.bump];
    let vault_seeds: &[&[u8]] = &[
        VAULT_SEED,
        ctx.accounts.vault.quote_mint.as_ref(),
        ctx.accounts.vault.base_mint.as_ref(),
        &vault_id_le,
        &vault_bump_arr,
    ];
    let vault_signers = [vault_seeds];

    // Helper closure-style flags for post-rebalance telemetry (avoid mutating ctx.accounts.vault while vault_handle is live)
    let mut final_wb_bps: u16 = pre.wb_bps as u16;
    let mut final_f_lp_bps: u16 = 0;
    let mut final_f_perp_bps: u16 = 0;
    let next_is_derisked: u8;
    let next_perp_dir: u8;

    // 4. Execute Strategy Rebalance
    if want_derisk {
        // De-risk completely to quote cash (close perp, burn bSHORT-Lx, remove LP, sell spot base)
        if pre.lp_liquidity > 0 {
            cpi_remove_lp_liquidity(
                ctx.accounts.venue_program.address(),
                vault_handle,
                ctx.accounts.venue_market.account(),
                ctx.accounts.lp_position.account(),
                ctx.accounts.venue_base_vault.account(),
                ctx.accounts.venue_quote_vault.account(),
                ctx.accounts.base_vault.account(),
                ctx.accounts.quote_vault.account(),
                ctx.accounts.base_mint.account(),
                ctx.accounts.quote_mint.account(),
                ctx.accounts.base_token_program.account(),
                ctx.accounts.quote_token_program.account(),
                pre.lp_liquidity,
                0,
                0,
                &vault_signers,
            )?;
        }
        if uses_short_pool && pre.short_receipt_shares > 0 {
            burn_vault_short_shares(ctx, vault_handle, &vault_key, &vault_signers, pre.short_receipt_shares)?;
        }
        if pre.perp_base != 0 {
            cpi_modify_perp_position(
                ctx.accounts.venue_program.address(),
                vault_handle,
                ctx.accounts.venue_market.account(),
                ctx.accounts.perp_position.account(),
                -pre.perp_base,
                ctx.accounts.vault.hard_max_rebalance_slippage_bps,
                &vault_signers,
            )?;
        }
        if let Some(pp) = PerpPositionView::load_optional(
            ctx.accounts.perp_position.account(),
            ctx.accounts.venue_program.address(),
            ctx.accounts.venue_market.address(),
            &vault_key,
        )? {
            let eq_free = perp_equity_quote(
                pp.margin_quote,
                pp.base_size,
                pp.quote_entry,
                pre.mark_price_raw_q64,
                vm.cum_funding_q64,
                pp.last_cum_funding_q64,
            )
            .map_err(map_math_err)?;
            if eq_free > 0 {
                cpi_withdraw_perp_margin(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.perp_position.account(),
                    ctx.accounts.venue_perp_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.quote_token_program.account(),
                    eq_free,
                    &vault_signers,
                )?;
            }
        }
        let base_now = read_token_balance(ctx.accounts.base_vault.account())?;
        if base_now > 0 {
            cpi_spot_swap(
                ctx.accounts.venue_program.address(),
                vault_handle,
                ctx.accounts.venue_market.account(),
                ctx.accounts.venue_base_vault.account(),
                ctx.accounts.venue_quote_vault.account(),
                ctx.accounts.base_vault.account(),
                ctx.accounts.quote_vault.account(),
                ctx.accounts.base_mint.account(),
                ctx.accounts.quote_mint.account(),
                ctx.accounts.base_token_program.account(),
                ctx.accounts.quote_token_program.account(),
                base_now,
                true,
                0,
                &vault_signers,
            )?;
        }
        next_is_derisked = 1;
        next_perp_dir = PERP_DIR_FLAT;
    } else if want_reverse_long {
        // Strategy 2 (ReverseCashAndCarry) or AutoFlipBidirectional during negative funding:
        // Harvest negative funding via leveraged LONG perp (`+L * E / P`) + quote collateral.
        let alloc = allocate_deployable_equity(
            pre.nav_quote,
            ctx.accounts.vault.reserve_buffer_bps,
            ctx.accounts.vault.target_leverage_bps,
            CASH_AND_CARRY_BASE_WEIGHT_BPS,
        )
        .map_err(map_math_err)?;
        final_wb_bps = CASH_AND_CARRY_BASE_WEIGHT_BPS as u16;
        final_f_lp_bps = alloc.f_lp_bps as u16;
        final_f_perp_bps = alloc.f_perp_bps as u16;

        // Close any spot base to quote
        let base_now = read_token_balance(ctx.accounts.base_vault.account())?;
        if base_now > 0 {
            cpi_spot_swap(
                ctx.accounts.venue_program.address(),
                vault_handle,
                ctx.accounts.venue_market.account(),
                ctx.accounts.venue_base_vault.account(),
                ctx.accounts.venue_quote_vault.account(),
                ctx.accounts.base_vault.account(),
                ctx.accounts.quote_vault.account(),
                ctx.accounts.base_mint.account(),
                ctx.accounts.quote_mint.account(),
                ctx.accounts.base_token_program.account(),
                ctx.accounts.quote_token_program.account(),
                base_now,
                true,
                0,
                &vault_signers,
            )?;
        }
        // Adjust perp margin to `alloc.target_perp_equity` and open `+target_long_base`
        adjust_direct_perp_margin_and_size(
            ctx,
            vault_handle,
            &vault_key,
            &vault_signers,
            &vm,
            pre.mark_price_raw_q64,
            alloc.target_perp_equity,
            {
                let long_abs =
                    quote_to_base_atoms_floor(alloc.target_short_notional, pre.mark_price_raw_q64)
                        .map_err(map_math_err)?;
                i64::try_from(long_abs).map_err(|_| VaultError::MathOverflow)?
            },
        )?;
        next_is_derisked = 0;
        next_perp_dir = PERP_DIR_LONG;
    } else if ctx.accounts.vault.strategy_kind == STRATEGY_CASH_AND_CARRY {
        // Strategy 1: On-chain Cash-and-Carry Funding Arbitrage (`w_b = 10_000`)
        let alloc = allocate_deployable_equity(
            pre.nav_quote,
            ctx.accounts.vault.reserve_buffer_bps,
            ctx.accounts.vault.target_leverage_bps,
            CASH_AND_CARRY_BASE_WEIGHT_BPS,
        )
        .map_err(map_math_err)?;
        final_wb_bps = CASH_AND_CARRY_BASE_WEIGHT_BPS as u16;
        final_f_lp_bps = alloc.f_lp_bps as u16;
        final_f_perp_bps = alloc.f_perp_bps as u16;

        // First shrink perp if over-margined or reducing exposure so quote is available for spot
        if pre.perp_equity_quote > alloc.target_perp_equity {
            let target_spot_base =
                quote_to_base_atoms_floor(alloc.target_lp_equity, pre.price_raw_q64)
                    .map_err(map_math_err)?;
            let target_short = -(i64::try_from(target_spot_base).map_err(|_| VaultError::MathOverflow)?);
            if pre.perp_base < target_short {
                let reduce_delta = target_short
                    .checked_sub(pre.perp_base)
                    .ok_or(VaultError::MathOverflow)?;
                cpi_modify_perp_position(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.perp_position.account(),
                    reduce_delta,
                    ctx.accounts.vault.hard_max_rebalance_slippage_bps,
                    &vault_signers,
                )?;
            }
            let excess_margin = pre.perp_equity_quote.saturating_sub(alloc.target_perp_equity);
            if excess_margin > 0 {
                let _ = cpi_withdraw_perp_margin(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.perp_position.account(),
                    ctx.accounts.venue_perp_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.quote_token_program.account(),
                    excess_margin,
                    &vault_signers,
                );
            }
        }

        // Rebalance spot base leg toward `alloc.target_lp_equity`
        let target_spot_base =
            quote_to_base_atoms_floor(alloc.target_lp_equity, pre.price_raw_q64)
                .map_err(map_math_err)?;
        let cur_spot = read_token_balance(ctx.accounts.base_vault.account())?;
        if cur_spot > target_spot_base {
            let sell_base = cur_spot.saturating_sub(target_spot_base);
            if sell_base > 0 {
                cpi_spot_swap(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.venue_base_vault.account(),
                    ctx.accounts.venue_quote_vault.account(),
                    ctx.accounts.base_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.base_mint.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.base_token_program.account(),
                    ctx.accounts.quote_token_program.account(),
                    sell_base,
                    true,
                    0,
                    &vault_signers,
                )?;
            }
        } else if target_spot_base > cur_spot {
            let need_base = target_spot_base.saturating_sub(cur_spot);
            let need_quote =
                base_to_quote_notional_ceil(need_base, pre.price_raw_q64).map_err(map_math_err)?;
            let avail_quote = read_token_balance(ctx.accounts.quote_vault.account())?;
            // Keep enough quote for reserve + perp margin deposit if possible
            let margin_needed_more = alloc.target_perp_equity.saturating_sub(pre.perp_equity_quote);
            let max_spend = avail_quote
                .saturating_sub(alloc.reserve_quote)
                .saturating_sub(margin_needed_more);
            let spend = need_quote.min(max_spend);
            if spend > 0 {
                cpi_spot_swap(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.venue_base_vault.account(),
                    ctx.accounts.venue_quote_vault.account(),
                    ctx.accounts.base_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.base_mint.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.base_token_program.account(),
                    ctx.accounts.quote_token_program.account(),
                    spend,
                    false,
                    0,
                    &vault_signers,
                )?;
            }
        }

        // Match exact short perp base directly to post-swap actual spot_base => net delta = 0!
        let actual_spot_base = read_token_balance(ctx.accounts.base_vault.account())?;
        let target_short_base = -(i64::try_from(actual_spot_base).map_err(|_| VaultError::MathOverflow)?);
        adjust_direct_perp_margin_and_size(
            ctx,
            vault_handle,
            &vault_key,
            &vault_signers,
            &vm,
            pre.mark_price_raw_q64,
            alloc.target_perp_equity,
            target_short_base,
        )?;
        next_is_derisked = 0;
        next_perp_dir = PERP_DIR_SHORT;
    } else {
        // Strategy 1 (DeltaNeutralLp) & Strategy 3 (HybridBorrowLpGamma):
        // Simultaneous CPMM / CLMM LP + exact matched Leveraged Short (`bSHORT-Lx` or direct perp)!
        let mut cur_liq = pre.lp_liquidity;
        let mut sa = pre.lp_sqrt_lower_x64;
        let mut sb = pre.lp_sqrt_upper_x64;

        // Step A: Recenter CLMM range if out of bounds
        if ctx.accounts.vault.amm_mode == AMM_MODE_CLMM
            && (sa == 0 || vm.sqrt_price_x64 <= sa || vm.sqrt_price_x64 >= sb)
        {
            if cur_liq > 0 {
                cpi_remove_lp_liquidity(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.lp_position.account(),
                    ctx.accounts.venue_base_vault.account(),
                    ctx.accounts.venue_quote_vault.account(),
                    ctx.accounts.base_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.base_mint.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.base_token_program.account(),
                    ctx.accounts.quote_token_program.account(),
                    cur_liq,
                    0,
                    0,
                    &vault_signers,
                )?;
                cur_liq = 0;
            }
            let (new_sa, new_sb) = compute_symmetric_clmm_range(
                vm.sqrt_price_x64,
                ctx.accounts.vault.clmm_range_width_bps,
            )
            .map_err(map_math_err)?;
            cpi_recenter_lp_range(
                ctx.accounts.venue_program.address(),
                vault_handle,
                ctx.accounts.venue_market.account(),
                ctx.accounts.lp_position.account(),
                new_sa,
                new_sb,
                &vault_signers,
            )?;
            sa = new_sa;
            sb = new_sb;
        }

        // Step B: Exact master WAD delta-neutral split for live w_b(s)
        let wb_bps = if ctx.accounts.vault.amm_mode == AMM_MODE_CLMM && sa > 0 && sa < sb {
            clmm_base_weight_bps(vm.sqrt_price_x64, sa, sb).map_err(map_math_err)?
        } else {
            CPMM_BASE_WEIGHT_BPS
        };
        let alloc = allocate_deployable_equity(
            pre.nav_quote,
            ctx.accounts.vault.reserve_buffer_bps,
            ctx.accounts.vault.target_leverage_bps,
            wb_bps,
        )
        .map_err(map_math_err)?;
        final_wb_bps = wb_bps as u16;
        final_f_lp_bps = alloc.f_lp_bps as u16;
        final_f_perp_bps = alloc.f_perp_bps as u16;

        // Step C: Sync bSHORT-Lx leverage & free excess short equity first if short is overweight
        if uses_short_pool && pre.short_receipt_shares > 0 {
            let _ = sync_short_pool_to_target_leverage(ctx, &vm, clock.unix_timestamp)?;
            let live_short_eq =
                current_vault_short_equity(ctx, &vm, clock.unix_timestamp, pre.short_receipt_shares)?;
            if live_short_eq > alloc.target_perp_equity {
                let excess_q = live_short_eq.saturating_sub(alloc.target_perp_equity);
                let burn_s = compute_short_shares_for_quote(
                    ctx,
                    &vm,
                    clock.unix_timestamp,
                    excess_q,
                    pre.short_receipt_shares,
                )?;
                if burn_s > 0 {
                    burn_vault_short_shares(ctx, vault_handle, &vault_key, &vault_signers, burn_s)?;
                }
            }
        } else if !uses_short_pool && pre.perp_equity_quote > alloc.target_perp_equity {
            let target_short_abs =
                quote_to_base_atoms_floor(alloc.target_short_notional, pre.mark_price_raw_q64)
                    .map_err(map_math_err)?;
            let target_short = -(i64::try_from(target_short_abs).map_err(|_| VaultError::MathOverflow)?);
            if pre.perp_base < target_short {
                cpi_modify_perp_position(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.perp_position.account(),
                    target_short.checked_sub(pre.perp_base).ok_or(VaultError::MathOverflow)?,
                    ctx.accounts.vault.hard_max_rebalance_slippage_bps,
                    &vault_signers,
                )?;
            }
            let excess_m = pre.perp_equity_quote.saturating_sub(alloc.target_perp_equity);
            if excess_m > 0 {
                let _ = cpi_withdraw_perp_margin(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.perp_position.account(),
                    ctx.accounts.venue_perp_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.quote_token_program.account(),
                    excess_m,
                    &vault_signers,
                );
            }
        }

        // Step D: Adjust LP liquidity toward `alloc.target_lp_equity`
        let target_liq = if ctx.accounts.vault.amm_mode == AMM_MODE_CLMM && sa > 0 && sa < sb {
            clmm_liquidity_from_quote_budget(alloc.target_lp_equity, vm.sqrt_price_x64, sa, sb)
                .map_err(map_math_err)?
        } else {
            cpmm_liquidity_from_quote_budget(alloc.target_lp_equity, vm.sqrt_price_x64)
                .map_err(map_math_err)?
        };

        if cur_liq > target_liq {
            let rem_liq = cur_liq.saturating_sub(target_liq);
            if rem_liq > 0 {
                cpi_remove_lp_liquidity(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.lp_position.account(),
                    ctx.accounts.venue_base_vault.account(),
                    ctx.accounts.venue_quote_vault.account(),
                    ctx.accounts.base_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.base_mint.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.base_token_program.account(),
                    ctx.accounts.quote_token_program.account(),
                    rem_liq,
                    0,
                    0,
                    &vault_signers,
                )?;
                cur_liq = target_liq;
            }
        } else if target_liq > cur_liq {
            let add_liq = target_liq.saturating_sub(cur_liq);
            let (req_base, req_quote) =
                if ctx.accounts.vault.amm_mode == AMM_MODE_CLMM && sa > 0 && sa < sb {
                    clmm_amounts_from_liquidity(add_liq, vm.sqrt_price_x64, sa, sb, true)
                        .map_err(map_math_err)?
                } else {
                    cpmm_amounts_from_liquidity(add_liq, vm.sqrt_price_x64, true)
                        .map_err(map_math_err)?
                };

            // Swap between quote and base so vault holds the exact required ratio for `add_lp_liquidity`
            let have_base = read_token_balance(ctx.accounts.base_vault.account())?;
            let have_quote = read_token_balance(ctx.accounts.quote_vault.account())?;
            if have_base < req_base {
                let deficit_base = req_base.saturating_sub(have_base);
                let est_quote_in = base_to_quote_notional_ceil(deficit_base, pre.price_raw_q64)
                    .map_err(map_math_err)?;
                // Account for AMM fee on swap (1 + amm_fee_bps)
                let fee_pad = mul_div_ceil_u64(est_quote_in, u64::from(vm.amm_fee_bps) + 2, BPS)
                    .map_err(map_math_err)?;
                let desired_swap_q = est_quote_in.saturating_add(fee_pad);
                let reserve_and_perp = alloc
                    .reserve_quote
                    .saturating_add(alloc.target_perp_equity.saturating_sub(pre.total_perp_equity_quote));
                let spendable_q = have_quote
                    .saturating_sub(req_quote)
                    .min(have_quote.saturating_sub(reserve_and_perp));
                let swap_q = desired_swap_q.min(spendable_q);
                if swap_q > 0 {
                    cpi_spot_swap(
                        ctx.accounts.venue_program.address(),
                        vault_handle,
                        ctx.accounts.venue_market.account(),
                        ctx.accounts.venue_base_vault.account(),
                        ctx.accounts.venue_quote_vault.account(),
                        ctx.accounts.base_vault.account(),
                        ctx.accounts.quote_vault.account(),
                        ctx.accounts.base_mint.account(),
                        ctx.accounts.quote_mint.account(),
                        ctx.accounts.base_token_program.account(),
                        ctx.accounts.quote_token_program.account(),
                        swap_q,
                        false,
                        0,
                        &vault_signers,
                    )?;
                }
            } else if have_base > req_base && have_quote < req_quote {
                let excess_base = have_base.saturating_sub(req_base);
                if excess_base > 0 {
                    cpi_spot_swap(
                        ctx.accounts.venue_program.address(),
                        vault_handle,
                        ctx.accounts.venue_market.account(),
                        ctx.accounts.venue_base_vault.account(),
                        ctx.accounts.venue_quote_vault.account(),
                        ctx.accounts.base_vault.account(),
                        ctx.accounts.quote_vault.account(),
                        ctx.accounts.base_mint.account(),
                        ctx.accounts.quote_mint.account(),
                        ctx.accounts.base_token_program.account(),
                        ctx.accounts.quote_token_program.account(),
                        excess_base,
                        true,
                        0,
                        &vault_signers,
                    )?;
                }
            }

            // Clamp `add_liq` safely to actual post-swap available `(base, quote)` balances
            let avail_b = read_token_balance(ctx.accounts.base_vault.account())?;
            let avail_q = read_token_balance(ctx.accounts.quote_vault.account())?;
            let mut safe_add_liq = add_liq;
            if req_base > 0 && avail_b < req_base {
                let scaled = blender_math::mul_div_floor_u128(
                    add_liq,
                    u128::from(avail_b),
                    u128::from(req_base),
                )
                .map_err(map_math_err)?;
                safe_add_liq = safe_add_liq.min(scaled);
            }
            if req_quote > 0 && avail_q < req_quote {
                let scaled = blender_math::mul_div_floor_u128(
                    add_liq,
                    u128::from(avail_q),
                    u128::from(req_quote),
                )
                .map_err(map_math_err)?;
                safe_add_liq = safe_add_liq.min(scaled);
            }
            if safe_add_liq > 0 {
                // Re-check ceil amounts for `safe_add_liq` so rounding never exceeds `avail_b`/`avail_q`
                let (chk_b, chk_q) =
                    if ctx.accounts.vault.amm_mode == AMM_MODE_CLMM && sa > 0 && sa < sb {
                        clmm_amounts_from_liquidity(safe_add_liq, vm.sqrt_price_x64, sa, sb, true)
                            .map_err(map_math_err)?
                    } else {
                        cpmm_amounts_from_liquidity(safe_add_liq, vm.sqrt_price_x64, true)
                            .map_err(map_math_err)?
                    };
                if chk_b > avail_b || chk_q > avail_q {
                    safe_add_liq = safe_add_liq.saturating_mul(999) / 1_000;
                }
                if safe_add_liq > 0 {
                    cpi_add_lp_liquidity(
                        ctx.accounts.venue_program.address(),
                        vault_handle,
                        ctx.accounts.venue_market.account(),
                        ctx.accounts.lp_position.account(),
                        ctx.accounts.venue_base_vault.account(),
                        ctx.accounts.venue_quote_vault.account(),
                        ctx.accounts.base_vault.account(),
                        ctx.accounts.quote_vault.account(),
                        ctx.accounts.base_mint.account(),
                        ctx.accounts.quote_mint.account(),
                        ctx.accounts.base_token_program.account(),
                        ctx.accounts.quote_token_program.account(),
                        safe_add_liq,
                        avail_b,
                        avail_q,
                        &vault_signers,
                    )?;
                    cur_liq = cur_liq.saturating_add(safe_add_liq);
                }
            }
        }

        // Convert any leftover idle spot dust back to quote so LP holds the sole base exposure
        let leftover_base = read_token_balance(ctx.accounts.base_vault.account())?;
        if leftover_base > 0 {
            let leftover_val =
                base_to_quote_notional_ceil(leftover_base, pre.price_raw_q64).map_err(map_math_err)?;
            // Only swap dust if meaningful (> 10 atoms)
            if leftover_val > 10 {
                let _ = cpi_spot_swap(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.venue_base_vault.account(),
                    ctx.accounts.venue_quote_vault.account(),
                    ctx.accounts.base_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.base_mint.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.base_token_program.account(),
                    ctx.accounts.quote_token_program.account(),
                    leftover_base,
                    true,
                    0,
                    &vault_signers,
                );
            }
        }

        // Step E: Match exact Short Perp / bSHORT-Lx exposure to live LP + spot base => net delta = 0!
        let vm_after_lp = VenueMarketView::load(
            ctx.accounts.venue_market.account(),
            ctx.accounts.venue_program.address(),
        )?;
        let (post_lp_base, _) = if cur_liq == 0 {
            (0u64, 0u64)
        } else if ctx.accounts.vault.amm_mode == AMM_MODE_CLMM && sa > 0 && sa < sb {
            clmm_amounts_from_liquidity(cur_liq, vm_after_lp.sqrt_price_x64, sa, sb, false)
                .map_err(map_math_err)?
        } else {
            cpmm_amounts_from_liquidity(cur_liq, vm_after_lp.sqrt_price_x64, false)
                .map_err(map_math_err)?
        };
        let post_spot_base = read_token_balance(ctx.accounts.base_vault.account())?;
        let total_long_base = post_lp_base
            .checked_add(post_spot_base)
            .ok_or(VaultError::MathOverflow)?;

        if uses_short_pool {
            require!(
                anchor_lang::address_eq(ctx.accounts.short_pool.address(), &ctx.accounts.vault.short_pool)
                    && anchor_lang::address_eq(ctx.accounts.short_receipt_vault.address(), &ctx.accounts.vault.short_receipt_vault)
                    && ctx.accounts.short_pool.owned_by(&crate::ID),
                VaultError::InvalidVenueProgram
            );
            // Lazy-init `short_receipt_vault` if still empty and keeper is writable
            if ctx.accounts.short_receipt_vault.data_len() == 0 && ctx.accounts.keeper.account().is_writable() {
                let (_, sr_bump) = Address::find_program_address(
                    &[VAULT_SHORT_RCPT_SEED, vault_key.as_ref()],
                    &crate::ID,
                );
                let sr_bump_arr = [sr_bump];
                let sr_seeds: &[&[u8]] =
                    &[VAULT_SHORT_RCPT_SEED, vault_key.as_ref(), &sr_bump_arr];
                create_pda_token_account(
                    ctx.accounts.keeper.account(),
                    ctx.accounts.short_receipt_vault.account(),
                    ctx.accounts.short_share_mint.account(),
                    ctx.accounts.share_token_program.address(),
                    &vault_key,
                    sr_seeds,
                )?;
            }

            let cur_short_shares = read_token_balance(ctx.accounts.short_receipt_vault.account())?;

            // Re-sync `short_pool`'s perp leg only when it holds active exposure (neutralizes any
            // price-driven leverage drift like 3.0x -> 3.77x before sizing vault `bSHORT-Lx` shares).
            let sp_target_lev_bps = if cur_short_shares > 0 {
                sync_short_pool_to_target_leverage(ctx, &vm_after_lp, clock.unix_timestamp)?.1
            } else {
                let sp_data = ctx.accounts.short_pool.try_borrow()?;
                require!(sp_data.len() >= 8 + 400, VaultError::InvalidVenueProgram);
                let sp: &LeveragedShortPool = bytemuck::from_bytes(&sp_data[8..8 + 400]);
                sp.target_leverage_bps
            };

            // Compute exact target quote needed in `bSHORT-Lx` to match `total_long_base` at `sp_target_lev_bps`
            let long_base_notional =
                base_to_quote_notional_ceil(total_long_base, pre.mark_price_raw_q64)
                    .map_err(map_math_err)?;
            let target_short_eq =
                mul_div_ceil_u64(long_base_notional, BPS, u64::from(sp_target_lev_bps))
                    .map_err(map_math_err)?;

            let cur_short_eq = current_vault_short_equity(
                ctx,
                &vm_after_lp,
                clock.unix_timestamp,
                cur_short_shares,
            )?;

            if target_short_eq > cur_short_eq {
                let add_q = target_short_eq
                    .saturating_sub(cur_short_eq)
                    .min(read_token_balance(ctx.accounts.quote_vault.account())?);
                if add_q > 0 {
                    // `mint_leveraged_receipt_raw` already sets `short_pool` perp to exact target_leverage_bps!
                    mint_vault_short_shares(ctx, vault_handle, &vault_key, &vault_signers, add_q)?;
                }
            } else if cur_short_eq > target_short_eq && cur_short_shares > 0 {
                let excess_q = cur_short_eq.saturating_sub(target_short_eq);
                let burn_s = compute_short_shares_for_quote(
                    ctx,
                    &vm_after_lp,
                    clock.unix_timestamp,
                    excess_q,
                    cur_short_shares,
                )?;
                if burn_s > 0 {
                    burn_vault_short_shares(ctx, vault_handle, &vault_key, &vault_signers, burn_s)?;
                    // Re-sync after burn only if leverage drifted > 5 bps from taker fee
                    let _ =
                        sync_short_pool_to_target_leverage(ctx, &vm_after_lp, clock.unix_timestamp)?;
                }
            }
        } else {
            let target_short_base = -(i64::try_from(total_long_base).map_err(|_| VaultError::MathOverflow)?);
            adjust_direct_perp_margin_and_size(
                ctx,
                vault_handle,
                &vault_key,
                &vault_signers,
                &vm_after_lp,
                pre.mark_price_raw_q64,
                alloc.target_perp_equity,
                target_short_base,
            )?;
        }

        next_is_derisked = 0;
        next_perp_dir = PERP_DIR_SHORT;
    }

    // 5. Post-Rebalance Hard Safety Assertions
    let vm_post = VenueMarketView::load(
        ctx.accounts.venue_market.account(),
        ctx.accounts.venue_program.address(),
    )?;
    let post = mark_vault_nav(
        &ctx.accounts.vault,
        &vault_key,
        ctx.accounts.quote_vault.account(),
        ctx.accounts.base_vault.account(),
        &vm_post,
        ctx.accounts.perp_position.account(),
        ctx.accounts.lp_position.account(),
        ctx.accounts.short_pool.account(),
        ctx.accounts.short_receipt_vault.account(),
        sp_pp_opt,
        sp_qv_opt,
        clock.unix_timestamp,
    )?;

    // Immutable NAV loss ceiling
    let max_nav_loss = mul_div_ceil_u64(
        pre.nav_quote,
        u64::from(ctx.accounts.vault.hard_max_rebalance_slippage_bps),
        BPS,
    )
    .map_err(map_math_err)?;
    require!(
        post.nav_quote >= pre.nav_quote.saturating_sub(max_nav_loss),
        VaultError::RebalanceSlippageExceeded
    );

    // Maintenance margin check
    require!(
        post.margin_ratio_bps >= u32::from(vm_post.maint_margin_bps),
        VaultError::PostRebalanceMarginTooLow
    );

    // Post-rebalance delta check for delta-neutral modes (CashAndCarry & DeltaNeutralLp when active)
    if !want_derisk && !want_reverse_long {
        require!(
            post.net_delta_bps <= ctx.accounts.vault.target_delta_tol_bps,
            VaultError::PostRebalanceDeltaTooHigh
        );
    }

    // 6. Pay bounded permissionless keeper bounty (strictly <= hard_max_keeper_bounty_bps <= 25 bps)
    let eff_bounty_bps = ctx
        .accounts
        .vault
        .keeper_bounty_bps
        .min(ctx.accounts.vault.hard_max_keeper_bounty_bps);
    let mut paid_bounty = 0u64;
    if eff_bounty_bps > 0
        && !anchor_lang::address_eq(
            ctx.accounts.keeper_quote_account.address(),
            ctx.accounts.quote_vault.address(),
        )
    {
        let desired =
            mul_div_floor_u64(post.nav_quote, u64::from(eff_bounty_bps), BPS).map_err(map_math_err)?;
        let avail_idle = read_token_balance(ctx.accounts.quote_vault.account())?;
        let pay = desired.min(avail_idle);
        if pay > 0 {
            paid_bounty = token_transfer_checked_delta(
                ctx.accounts.quote_token_program.address(),
                ctx.accounts.quote_vault.account(),
                ctx.accounts.quote_mint.account(),
                ctx.accounts.keeper_quote_account.account(),
                vault_handle,
                pay,
                ctx.accounts.vault.quote_decimals,
                &vault_signers,
            )?;
        }
    }

    let nav_final = post.nav_quote.saturating_sub(paid_bounty);
    let v = &mut ctx.accounts.vault;
    v.last_nav_quote = nav_final;
    v.last_rebalance_ts = clock.unix_timestamp;
    v.cumulative_rebalances = v.cumulative_rebalances.saturating_add(1);
    v.last_wb_bps = final_wb_bps;
    v.last_f_lp_bps = final_f_lp_bps;
    v.last_f_perp_bps = final_f_perp_bps;
    v.last_net_delta_bps = post.net_delta_bps;
    v.last_margin_ratio_bps = post.margin_ratio_bps;
    v.is_derisked = next_is_derisked;
    v.set_active_perp_direction(next_perp_dir);
    v.reentrancy_lock = 0;

    emit!(VaultRebalancedEvent {
        vault: vault_key,
        keeper: *ctx.accounts.keeper.address(),
        nav_before: pre.nav_quote,
        nav_after: nav_final,
        wb_bps: final_wb_bps,
        f_lp_bps: final_f_lp_bps,
        f_perp_bps: final_f_perp_bps,
        net_delta_bps: post.net_delta_bps,
        margin_ratio_bps: post.margin_ratio_bps,
        keeper_bounty_quote: paid_bounty,
        is_derisked: next_is_derisked,
    });

    Ok(())
}

// =============================================================================
// Internal Rebalance Sub-Helpers
// =============================================================================

#[allow(clippy::too_many_arguments)]
fn adjust_direct_perp_margin_and_size<'a>(
    ctx: &Context<CrankRebalance>,
    vault_handle: CpiHandle<'a>,
    vault_key: &Address,
    vault_signers: &[&[&[u8]]],
    vm: &VenueMarketView,
    mark_price_q64: u128,
    target_perp_equity: u64,
    target_base_size: i64,
) -> Result<()> {
    let pp = PerpPositionView::load_optional(
        ctx.accounts.perp_position.account(),
        ctx.accounts.venue_program.address(),
        ctx.accounts.venue_market.address(),
        vault_key,
    )?;
    let (cur_eq, cur_base) = if let Some(p) = pp {
        let eq = perp_equity_quote(
            p.margin_quote,
            p.base_size,
            p.quote_entry,
            mark_price_q64,
            vm.cum_funding_q64,
            p.last_cum_funding_q64,
        )
        .map_err(map_math_err)?;
        (eq, p.base_size)
    } else {
        (0u64, 0i64)
    };

    // Deposit margin first if increasing equity
    if target_perp_equity > cur_eq {
        let add_m = target_perp_equity
            .saturating_sub(cur_eq)
            .min(read_token_balance(ctx.accounts.quote_vault.account())?);
        if add_m > 0 {
            cpi_deposit_perp_margin(
                ctx.accounts.venue_program.address(),
                vault_handle,
                ctx.accounts.venue_market.account(),
                ctx.accounts.perp_position.account(),
                ctx.accounts.venue_perp_vault.account(),
                ctx.accounts.quote_vault.account(),
                ctx.accounts.quote_mint.account(),
                ctx.accounts.quote_token_program.account(),
                add_m,
                vault_signers,
            )?;
        }
    }

    // Adjust perp position size directly to target_base_size
    let delta_base = target_base_size
        .checked_sub(cur_base)
        .ok_or(VaultError::MathOverflow)?;
    if delta_base != 0 {
        cpi_modify_perp_position(
            ctx.accounts.venue_program.address(),
            vault_handle,
            ctx.accounts.venue_market.account(),
            ctx.accounts.perp_position.account(),
            delta_base,
            ctx.accounts.vault.hard_max_rebalance_slippage_bps,
            vault_signers,
        )?;
    }

    // Withdraw excess margin after reducing size if equity > target
    if cur_eq > target_perp_equity {
        let excess = cur_eq.saturating_sub(target_perp_equity);
        if excess > 0 {
            let _ = cpi_withdraw_perp_margin(
                ctx.accounts.venue_program.address(),
                vault_handle,
                ctx.accounts.venue_market.account(),
                ctx.accounts.perp_position.account(),
                ctx.accounts.venue_perp_vault.account(),
                ctx.accounts.quote_vault.account(),
                ctx.accounts.quote_mint.account(),
                ctx.accounts.quote_token_program.account(),
                excess,
                vault_signers,
            );
        }
    }
    Ok(())
}

fn current_vault_short_equity(
    ctx: &Context<CrankRebalance>,
    vm: &VenueMarketView,
    now_ts: i64,
    vault_short_shares: u64,
) -> Result<u64> {
    if vault_short_shares == 0 {
        return Ok(0);
    }
    let sp_data = ctx.accounts.short_pool.try_borrow()?;
    require!(sp_data.len() >= 8 + 400, VaultError::InvalidVenueProgram);
    let sp: &LeveragedShortPool = bytemuck::from_bytes(&sp_data[8..8 + 400]);
    let sp_pp = PerpPositionView::load_optional(
        ctx.accounts.short_perp_position.account(),
        &sp.venue_program,
        &sp.venue_market,
        ctx.accounts.short_pool.address(),
    )?;
    let (sp_nav, _, _, _, _, _) =
        mark_short_pool_nav(sp, ctx.accounts.short_quote_vault.account(), vm, sp_pp, now_ts)?;
    blender_math::preview_redeem(vault_short_shares, sp_nav, sp.total_shares).map_err(map_math_err)
}

fn compute_short_shares_for_quote(
    ctx: &Context<CrankRebalance>,
    vm: &VenueMarketView,
    now_ts: i64,
    quote_amount: u64,
    max_shares: u64,
) -> Result<u64> {
    let sp_data = ctx.accounts.short_pool.try_borrow()?;
    require!(sp_data.len() >= 8 + 400, VaultError::InvalidVenueProgram);
    let sp: &LeveragedShortPool = bytemuck::from_bytes(&sp_data[8..8 + 400]);
    let sp_pp = PerpPositionView::load_optional(
        ctx.accounts.short_perp_position.account(),
        &sp.venue_program,
        &sp.venue_market,
        ctx.accounts.short_pool.address(),
    )?;
    let (sp_nav, _, _, _, _, _) =
        mark_short_pool_nav(sp, ctx.accounts.short_quote_vault.account(), vm, sp_pp, now_ts)?;
    let req = preview_withdraw(quote_amount, sp_nav, sp.total_shares).map_err(map_math_err)?;
    Ok(req.min(max_shares))
}

/// Re-syncs the vault's bound `LeveragedShortPool` perp leg to its exact `target_leverage_bps`
/// (`target_base = -floor(sp_nav * target_leverage_bps / BPS / mark_price)`), refreshing
/// `last_nav_quote` and `last_margin_ratio_bps` atomically inside `crank_rebalance`.
fn sync_short_pool_to_target_leverage(
    ctx: &Context<CrankRebalance>,
    vm: &VenueMarketView,
    now_ts: i64,
) -> Result<(u64, u32)> {
    let sp_addr = *ctx.accounts.short_pool.address();
    let mut sp_copy: LeveragedShortPool = {
        let data = ctx.accounts.short_pool.try_borrow()?;
        require!(data.len() >= 8 + 400, VaultError::InvalidVenueProgram);
        *bytemuck::from_bytes::<LeveragedShortPool>(&data[8..8 + 400])
    };
    require!(sp_copy.reentrancy_lock == 0, VaultError::ReentrancyDetected);
    require!(
        anchor_lang::address_eq(ctx.accounts.short_quote_vault.address(), &sp_copy.quote_vault)
            && anchor_lang::address_eq(
                ctx.accounts.short_perp_position.address(),
                &sp_copy.perp_position
            )
            && anchor_lang::address_eq(ctx.accounts.venue_market.address(), &sp_copy.venue_market)
            && anchor_lang::address_eq(ctx.accounts.venue_program.address(), &sp_copy.venue_program),
        VaultError::InvalidVenueProgram
    );

    let sp_pp = PerpPositionView::load_optional(
        ctx.accounts.short_perp_position.account(),
        &sp_copy.venue_program,
        &sp_copy.venue_market,
        &sp_addr,
    )?;
    let (sp_nav, _, cur_base, mr_cur, _, mark_q64) = mark_short_pool_nav(
        &sp_copy,
        ctx.accounts.short_quote_vault.account(),
        vm,
        sp_pp,
        now_ts,
    )?;

    let target_base = if sp_nav == 0 {
        0i64
    } else {
        let target_notional =
            mul_div_floor_u64(sp_nav, u64::from(sp_copy.target_leverage_bps), BPS)
                .map_err(map_math_err)?;
        let abs_base = quote_to_base_atoms_floor(target_notional, mark_q64).map_err(map_math_err)?;
        -(i64::try_from(abs_base).map_err(|_| VaultError::MathOverflow)?)
    };
    let delta_base = target_base
        .checked_sub(cur_base)
        .ok_or(VaultError::MathOverflow)?;

    let mut final_nav = sp_nav;
    let mut final_mr = mr_cur;
    // Skip dust adjustments (< 2 bps of position) to save ~10k CU per crank
    let significant_delta = delta_base != 0
        && (cur_base == 0
            || u128::from(delta_base.unsigned_abs()).saturating_mul(5_000)
                > u128::from(cur_base.unsigned_abs()));
    if significant_delta {
        let pool_id_le = sp_copy.pool_id.to_le_bytes();
        let pool_bump_arr = [sp_copy.bump];
        let pool_seeds: &[&[u8]] = &[
            SHORT_POOL_SEED,
            sp_copy.quote_mint.as_ref(),
            sp_copy.base_mint.as_ref(),
            &pool_id_le,
            &pool_bump_arr,
        ];
        let pool_signers = [pool_seeds];
        let sp_view = *ctx.accounts.short_pool.account();
        cpi_modify_perp_position(
            ctx.accounts.venue_program.address(),
            CpiHandle::readonly(&sp_view),
            ctx.accounts.venue_market.account(),
            ctx.accounts.short_perp_position.account(),
            delta_base,
            sp_copy.hard_max_slippage_bps,
            &pool_signers,
        )?;
        let sp_pp_after = PerpPositionView::load_optional(
            ctx.accounts.short_perp_position.account(),
            &sp_copy.venue_program,
            &sp_copy.venue_market,
            &sp_addr,
        )?;
        let (nav_a, _, _, mr_a, _, _) = mark_short_pool_nav(
            &sp_copy,
            ctx.accounts.short_quote_vault.account(),
            vm,
            sp_pp_after,
            now_ts,
        )?;
        final_nav = nav_a;
        final_mr = mr_a;
    }

    sp_copy.last_nav_quote = final_nav;
    sp_copy.last_margin_ratio_bps = final_mr;
    let mut sp_mut = *ctx.accounts.short_pool.account();
    let mut data = sp_mut.try_borrow_mut()?;
    *bytemuck::from_bytes_mut::<LeveragedShortPool>(&mut data[8..8 + 400]) = sp_copy;

    Ok((final_nav, sp_copy.target_leverage_bps))
}

fn mint_vault_short_shares<'a>(
    ctx: &Context<CrankRebalance>,
    vault_handle: CpiHandle<'a>,
    vault_key: &Address,
    vault_signers: &[&[&[u8]]],
    quote_in: u64,
) -> Result<()> {
    let sp_addr = *ctx.accounts.short_pool.address();
    let mut sp_copy: LeveragedShortPool = {
        let data = ctx.accounts.short_pool.try_borrow()?;
        require!(data.len() >= 8 + 400, VaultError::InvalidVenueProgram);
        *bytemuck::from_bytes::<LeveragedShortPool>(&data[8..8 + 400])
    };
    let sp_view = *ctx.accounts.short_pool.account();
    let _ = mint_leveraged_receipt_raw(
        &mut sp_copy,
        CpiHandle::readonly(&sp_view),
        &sp_addr,
        vault_handle,
        vault_key,
        vault_signers,
        ctx.accounts.short_share_mint.account(),
        ctx.accounts.short_quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.short_receipt_vault.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.short_perp_position.account(),
        ctx.accounts.venue_perp_vault.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        ctx.accounts.share_token_program.account(),
        quote_in,
        1,
        false,
        false,
    )?;
    let mut sp_mut = *ctx.accounts.short_pool.account();
    let mut data = sp_mut.try_borrow_mut()?;
    *bytemuck::from_bytes_mut::<LeveragedShortPool>(&mut data[8..8 + 400]) = sp_copy;
    Ok(())
}

fn burn_vault_short_shares<'a>(
    ctx: &Context<CrankRebalance>,
    vault_handle: CpiHandle<'a>,
    vault_key: &Address,
    vault_signers: &[&[&[u8]]],
    shares_in: u64,
) -> Result<()> {
    let sp_addr = *ctx.accounts.short_pool.address();
    let mut sp_copy: LeveragedShortPool = {
        let data = ctx.accounts.short_pool.try_borrow()?;
        require!(data.len() >= 8 + 400, VaultError::InvalidVenueProgram);
        *bytemuck::from_bytes::<LeveragedShortPool>(&data[8..8 + 400])
    };
    let sp_view = *ctx.accounts.short_pool.account();
    let _ = burn_leveraged_receipt_raw(
        &mut sp_copy,
        CpiHandle::readonly(&sp_view),
        &sp_addr,
        vault_handle,
        vault_key,
        vault_signers,
        ctx.accounts.short_share_mint.account(),
        ctx.accounts.short_quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.short_receipt_vault.account(),
        ctx.accounts.venue_market.account(),
        ctx.accounts.short_perp_position.account(),
        ctx.accounts.venue_perp_vault.account(),
        ctx.accounts.venue_program.account(),
        ctx.accounts.quote_token_program.account(),
        ctx.accounts.share_token_program.account(),
        shares_in,
        0,
        false,
        false,
    )?;
    let mut sp_mut = *ctx.accounts.short_pool.account();
    let mut data = sp_mut.try_borrow_mut()?;
    *bytemuck::from_bytes_mut::<LeveragedShortPool>(&mut data[8..8 + 400]) = sp_copy;
    Ok(())
}
