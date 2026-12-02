use anchor_lang::prelude::*;
use blender_math::{
    accrue_cum_funding_delta_q64, funding_pnl_quote, mul_div_floor_u128, price_e6_to_price_raw_q64,
    BPS_U128, Q64_ONE, SECONDS_PER_YEAR,
};

use crate::errors::{map_math_err, VenueError};

pub const AMM_KIND_CPMM: u8 = 0;
pub const AMM_KIND_CLMM: u8 = 1;

pub const BANK_ACTION_DEPOSIT: u8 = 0;
pub const BANK_ACTION_BORROW: u8 = 1;
pub const BANK_ACTION_REPAY: u8 = 2;
pub const BANK_ACTION_WITHDRAW: u8 = 3;

/// Deterministic Perp + CPMM/CLMM AMM + Oracle clearinghouse market state.
/// Exact frozen payload size: 456 bytes (464 bytes with 8B Anchor v2 discriminator), align <= 8.
#[account]
pub struct VenueMarket {
    pub authority: Address,
    pub base_mint: Address,
    pub quote_mint: Address,
    pub base_vault: Address,
    pub quote_vault: Address,
    pub perp_vault: Address,
    pub base_token_program: Address,
    pub quote_token_program: Address,
    pub oracle_feed: Address,
    pub oracle_price_e6: u64,
    pub mark_price_e6: u64,
    pub last_oracle_ts: i64,
    pub last_funding_ts: i64,
    pub funding_rate_bps_per_day: i64,
    pub long_oi_base: u64,
    pub short_oi_base: u64,
    pub amm_base_reserve: u64,
    pub amm_quote_reserve: u64,
    pub sqrt_price_x64_le: [u8; 16],
    pub cum_funding_q64_le: [u8; 16],
    pub amm_liquidity_le: [u8; 16],
    pub fee_growth_base_q64_le: [u8; 16],
    pub fee_growth_quote_q64_le: [u8; 16],
    pub oracle_conf_bps: u16,
    pub maint_margin_bps: u16,
    pub init_margin_bps: u16,
    pub perp_taker_fee_bps: u16,
    pub amm_fee_bps: u16,
    pub amm_kind: u8,
    pub base_decimals: u8,
    pub quote_decimals: u8,
    pub bump: u8,
    pub _pad: [u8; 2],
}

/// Cross-margin perpetual position owned by an EOA, Short/Long Pool PDA, or Vault PDA.
/// Exact frozen payload size: 128 bytes (136 bytes with 8B Anchor v2 discriminator), align <= 8.
#[account]
pub struct PerpPosition {
    pub venue_market: Address,
    pub owner: Address,
    pub margin_quote: i64,
    pub base_size: i64,
    pub realized_pnl_quote: i64,
    pub quote_entry_le: [u8; 16],
    pub last_cum_funding_q64_le: [u8; 16],
    pub bump: u8,
    pub _pad: [u8; 7],
}

/// CPMM or concentrated-liquidity CLMM LP position owned by an EOA or Vault PDA.
/// Exact frozen payload size: 168 bytes (176 bytes with 8B Anchor v2 discriminator), align <= 8.
#[account]
pub struct LpPosition {
    pub venue_market: Address,
    pub owner: Address,
    pub fee_owed_base: u64,
    pub fee_owed_quote: u64,
    pub liquidity_le: [u8; 16],
    pub sqrt_price_lower_x64_le: [u8; 16],
    pub sqrt_price_upper_x64_le: [u8; 16],
    pub last_fee_growth_base_le: [u8; 16],
    pub last_fee_growth_quote_le: [u8; 16],
    pub bump: u8,
    pub _pad: [u8; 7],
}

/// Permissionless any-mint lending bank (Marginfi-v2-style share/index accounting).
/// Supports any SPL Token or Token-2022 mint with zero whitelist.
/// Exact payload size: 200 bytes (208 bytes with 8B Anchor v2 discriminator), align <= 8.
#[account]
pub struct VenueBank {
    pub creator: Address,
    pub mint: Address,
    pub vault: Address,
    pub token_program: Address,
    pub total_deposits: u64,
    pub total_borrows: u64,
    pub last_accrual_ts: i64,
    pub deposit_index_q64_le: [u8; 16],
    pub borrow_index_q64_le: [u8; 16],
    pub base_rate_bps: u16,
    pub slope_rate_bps: u16,
    pub max_utilization_bps: u16,
    pub collateral_weight_bps: u16,
    pub decimals: u8,
    pub bump: u8,
    pub vault_bump: u8,
    pub _pad: [u8; 5],
}

/// Per-owner deposit/borrow position in a permissionless `VenueBank`.
/// Exact payload size: 128 bytes (136 bytes with 8B Anchor v2 discriminator), align <= 8.
#[account]
pub struct BankPosition {
    pub venue_bank: Address,
    pub owner: Address,
    pub deposit_shares: u64,
    pub borrow_shares: u64,
    pub last_deposit_index_q64_le: [u8; 16],
    pub last_borrow_index_q64_le: [u8; 16],
    pub last_update_ts: i64,
    pub bump: u8,
    pub _pad: [u8; 7],
}

// Compile-time cross-architecture layout & alignment invariants (SBF + ARM64 host).
const _: () = {
    assert!(core::mem::size_of::<VenueMarket>() == 456);
    assert!(core::mem::align_of::<VenueMarket>() <= 8);
    assert!(core::mem::size_of::<PerpPosition>() == 128);
    assert!(core::mem::align_of::<PerpPosition>() <= 8);
    assert!(core::mem::size_of::<LpPosition>() == 168);
    assert!(core::mem::align_of::<LpPosition>() <= 8);
    assert!(core::mem::size_of::<VenueBank>() == 200);
    assert!(core::mem::align_of::<VenueBank>() <= 8);
    assert!(core::mem::size_of::<BankPosition>() == 128);
    assert!(core::mem::align_of::<BankPosition>() <= 8);
};

impl VenueMarket {
    #[inline]
    pub fn sqrt_price_x64(&self) -> u128 {
        u128::from_le_bytes(self.sqrt_price_x64_le)
    }

    #[inline]
    pub fn set_sqrt_price_x64(&mut self, v: u128) {
        self.sqrt_price_x64_le = v.to_le_bytes();
    }

    #[inline]
    pub fn cum_funding_q64(&self) -> i128 {
        i128::from_le_bytes(self.cum_funding_q64_le)
    }

    #[inline]
    pub fn set_cum_funding_q64(&mut self, v: i128) {
        self.cum_funding_q64_le = v.to_le_bytes();
    }

    #[inline]
    pub fn amm_liquidity(&self) -> u128 {
        u128::from_le_bytes(self.amm_liquidity_le)
    }

    #[inline]
    pub fn set_amm_liquidity(&mut self, v: u128) {
        self.amm_liquidity_le = v.to_le_bytes();
    }

    #[inline]
    pub fn fee_growth_base_q64(&self) -> u128 {
        u128::from_le_bytes(self.fee_growth_base_q64_le)
    }

    #[inline]
    pub fn set_fee_growth_base_q64(&mut self, v: u128) {
        self.fee_growth_base_q64_le = v.to_le_bytes();
    }

    #[inline]
    pub fn fee_growth_quote_q64(&self) -> u128 {
        u128::from_le_bytes(self.fee_growth_quote_q64_le)
    }

    #[inline]
    pub fn set_fee_growth_quote_q64(&mut self, v: u128) {
        self.fee_growth_quote_q64_le = v.to_le_bytes();
    }

    #[inline]
    pub fn oracle_price_raw_q64(&self) -> Result<u128> {
        price_e6_to_price_raw_q64(self.oracle_price_e6, self.base_decimals, self.quote_decimals)
            .map_err(map_math_err)
    }

    #[inline]
    pub fn mark_price_raw_q64(&self) -> Result<u128> {
        price_e6_to_price_raw_q64(self.mark_price_e6, self.base_decimals, self.quote_decimals)
            .map_err(map_math_err)
    }

    /// Accrues cumulative funding up to `now_ts` deterministically.
    pub fn accrue_funding_to(&mut self, now_ts: i64) -> Result<()> {
        if now_ts <= self.last_funding_ts {
            return Ok(());
        }
        let dt = now_ts
            .checked_sub(self.last_funding_ts)
            .ok_or(VenueError::MathOverflow)? as u64;
        if dt == 0 {
            return Ok(());
        }
        let mark_raw_q64 = self.mark_price_raw_q64()?;
        let delta_c =
            accrue_cum_funding_delta_q64(mark_raw_q64, self.funding_rate_bps_per_day, dt)
                .map_err(map_math_err)?;
        let next_cum = self
            .cum_funding_q64()
            .checked_add(delta_c)
            .ok_or(VenueError::MathOverflow)?;
        self.set_cum_funding_q64(next_cum);
        self.last_funding_ts = now_ts;
        Ok(())
    }
}

impl PerpPosition {
    #[inline]
    pub fn quote_entry(&self) -> i128 {
        i128::from_le_bytes(self.quote_entry_le)
    }

    #[inline]
    pub fn set_quote_entry(&mut self, v: i128) {
        self.quote_entry_le = v.to_le_bytes();
    }

    #[inline]
    pub fn last_cum_funding_q64(&self) -> i128 {
        i128::from_le_bytes(self.last_cum_funding_q64_le)
    }

    #[inline]
    pub fn set_last_cum_funding_q64(&mut self, v: i128) {
        self.last_cum_funding_q64_le = v.to_le_bytes();
    }

    /// Settles pending funding PnL against `market.cum_funding_q64` into `margin_quote` & `realized_pnl_quote`.
    pub fn settle_funding(&mut self, market: &VenueMarket) -> Result<i64> {
        let market_cum = market.cum_funding_q64();
        let pos_cum = self.last_cum_funding_q64();
        if market_cum == pos_cum {
            return Ok(0);
        }
        let fpnl_i128 =
            funding_pnl_quote(self.base_size, market_cum, pos_cum).map_err(map_math_err)?;
        let fpnl = i64::try_from(fpnl_i128).map_err(|_| VenueError::MathOverflow)?;
        self.margin_quote = self
            .margin_quote
            .checked_add(fpnl)
            .ok_or(VenueError::MathOverflow)?;
        self.realized_pnl_quote = self
            .realized_pnl_quote
            .checked_add(fpnl)
            .ok_or(VenueError::MathOverflow)?;
        self.set_last_cum_funding_q64(market_cum);
        Ok(fpnl)
    }
}

impl LpPosition {
    #[inline]
    pub fn liquidity(&self) -> u128 {
        u128::from_le_bytes(self.liquidity_le)
    }

    #[inline]
    pub fn set_liquidity(&mut self, v: u128) {
        self.liquidity_le = v.to_le_bytes();
    }

    #[inline]
    pub fn sqrt_price_lower_x64(&self) -> u128 {
        u128::from_le_bytes(self.sqrt_price_lower_x64_le)
    }

    #[inline]
    pub fn set_sqrt_price_lower_x64(&mut self, v: u128) {
        self.sqrt_price_lower_x64_le = v.to_le_bytes();
    }

    #[inline]
    pub fn sqrt_price_upper_x64(&self) -> u128 {
        u128::from_le_bytes(self.sqrt_price_upper_x64_le)
    }

    #[inline]
    pub fn set_sqrt_price_upper_x64(&mut self, v: u128) {
        self.sqrt_price_upper_x64_le = v.to_le_bytes();
    }

    #[inline]
    pub fn last_fee_growth_base(&self) -> u128 {
        u128::from_le_bytes(self.last_fee_growth_base_le)
    }

    #[inline]
    pub fn set_last_fee_growth_base(&mut self, v: u128) {
        self.last_fee_growth_base_le = v.to_le_bytes();
    }

    #[inline]
    pub fn last_fee_growth_quote(&self) -> u128 {
        u128::from_le_bytes(self.last_fee_growth_quote_le)
    }

    #[inline]
    pub fn set_last_fee_growth_quote(&mut self, v: u128) {
        self.last_fee_growth_quote_le = v.to_le_bytes();
    }

    /// Accrues pro-rata swap fees earned while LP liquidity is active.
    pub fn accrue_fees(&mut self, market: &VenueMarket) -> Result<()> {
        let liq = self.liquidity();
        let fg_base = market.fee_growth_base_q64();
        let fg_quote = market.fee_growth_quote_q64();
        if liq > 0 {
            let db = fg_base.wrapping_sub(self.last_fee_growth_base());
            let dq = fg_quote.wrapping_sub(self.last_fee_growth_quote());
            let owed_b = mul_div_floor_u128(liq, db, Q64_ONE).map_err(map_math_err)?;
            let owed_q = mul_div_floor_u128(liq, dq, Q64_ONE).map_err(map_math_err)?;
            let owed_b64 = u64::try_from(owed_b).map_err(|_| VenueError::MathOverflow)?;
            let owed_q64 = u64::try_from(owed_q).map_err(|_| VenueError::MathOverflow)?;
            self.fee_owed_base = self
                .fee_owed_base
                .checked_add(owed_b64)
                .ok_or(VenueError::MathOverflow)?;
            self.fee_owed_quote = self
                .fee_owed_quote
                .checked_add(owed_q64)
                .ok_or(VenueError::MathOverflow)?;
        }
        self.set_last_fee_growth_base(fg_base);
        self.set_last_fee_growth_quote(fg_quote);
        Ok(())
    }
}

impl VenueBank {
    #[inline]
    pub fn deposit_index_q64(&self) -> u128 {
        u128::from_le_bytes(self.deposit_index_q64_le)
    }

    #[inline]
    pub fn set_deposit_index_q64(&mut self, v: u128) {
        self.deposit_index_q64_le = v.to_le_bytes();
    }

    #[inline]
    pub fn borrow_index_q64(&self) -> u128 {
        u128::from_le_bytes(self.borrow_index_q64_le)
    }

    #[inline]
    pub fn set_borrow_index_q64(&mut self, v: u128) {
        self.borrow_index_q64_le = v.to_le_bytes();
    }

    /// Accrues utilization-driven borrow and supply interest over `now_ts - last_accrual_ts`.
    pub fn accrue_interest_to(&mut self, now_ts: i64) -> Result<()> {
        if now_ts <= self.last_accrual_ts {
            return Ok(());
        }
        let dt = now_ts
            .checked_sub(self.last_accrual_ts)
            .ok_or(VenueError::MathOverflow)? as u64;
        if dt == 0 || self.total_deposits == 0 || self.total_borrows == 0 {
            self.last_accrual_ts = now_ts;
            return Ok(());
        }
        let util_bps = mul_div_floor_u128(
            self.total_borrows as u128,
            BPS_U128,
            self.total_deposits as u128,
        )
        .map_err(map_math_err)?
        .min(BPS_U128);

        let slope_part = mul_div_floor_u128(util_bps, self.slope_rate_bps as u128, BPS_U128)
            .map_err(map_math_err)?;
        let borrow_apr_bps = (self.base_rate_bps as u128)
            .checked_add(slope_part)
            .ok_or(VenueError::MathOverflow)?;
        let supply_apr_bps = mul_div_floor_u128(borrow_apr_bps, util_bps, BPS_U128)
            .map_err(map_math_err)?;

        let year_bps = BPS_U128
            .checked_mul(SECONDS_PER_YEAR as u128)
            .ok_or(VenueError::MathOverflow)?;

        let old_b_idx = self.borrow_index_q64();
        let b_rate_dt = borrow_apr_bps
            .checked_mul(dt as u128)
            .ok_or(VenueError::MathOverflow)?;
        let b_delta =
            mul_div_floor_u128(old_b_idx, b_rate_dt, year_bps).map_err(map_math_err)?;
        self.set_borrow_index_q64(
            old_b_idx
                .checked_add(b_delta)
                .ok_or(VenueError::MathOverflow)?,
        );

        let old_d_idx = self.deposit_index_q64();
        let d_rate_dt = supply_apr_bps
            .checked_mul(dt as u128)
            .ok_or(VenueError::MathOverflow)?;
        let d_delta =
            mul_div_floor_u128(old_d_idx, d_rate_dt, year_bps).map_err(map_math_err)?;
        self.set_deposit_index_q64(
            old_d_idx
                .checked_add(d_delta)
                .ok_or(VenueError::MathOverflow)?,
        );

        let borrow_interest =
            mul_div_floor_u128(self.total_borrows as u128, b_rate_dt, year_bps)
                .map_err(map_math_err)?;
        let interest_u64 = u64::try_from(borrow_interest).map_err(|_| VenueError::MathOverflow)?;
        self.total_borrows = self
            .total_borrows
            .checked_add(interest_u64)
            .ok_or(VenueError::MathOverflow)?;
        self.total_deposits = self
            .total_deposits
            .checked_add(interest_u64)
            .ok_or(VenueError::MathOverflow)?;
        self.last_accrual_ts = now_ts;
        Ok(())
    }
}

impl BankPosition {
    #[inline]
    pub fn last_deposit_index_q64(&self) -> u128 {
        u128::from_le_bytes(self.last_deposit_index_q64_le)
    }

    #[inline]
    pub fn set_last_deposit_index_q64(&mut self, v: u128) {
        self.last_deposit_index_q64_le = v.to_le_bytes();
    }

    #[inline]
    pub fn last_borrow_index_q64(&self) -> u128 {
        u128::from_le_bytes(self.last_borrow_index_q64_le)
    }

    #[inline]
    pub fn set_last_borrow_index_q64(&mut self, v: u128) {
        self.last_borrow_index_q64_le = v.to_le_bytes();
    }

    /// Current deposit asset balance in base units (rounded DOWN favoring bank solvency).
    pub fn deposit_assets(&self, bank: &VenueBank) -> Result<u64> {
        let val = mul_div_floor_u128(
            self.deposit_shares as u128,
            bank.deposit_index_q64(),
            Q64_ONE,
        )
        .map_err(map_math_err)?;
        u64::try_from(val).map_err(|_| VenueError::MathOverflow.into())
    }

    /// Current borrow liability in base units (rounded UP favoring bank solvency).
    pub fn borrow_assets(&self, bank: &VenueBank) -> Result<u64> {
        let val = blender_math::mul_div_ceil_u128(
            self.borrow_shares as u128,
            bank.borrow_index_q64(),
            Q64_ONE,
        )
        .map_err(map_math_err)?;
        u64::try_from(val).map_err(|_| VenueError::MathOverflow.into())
    }
}
