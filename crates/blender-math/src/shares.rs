//! ERC-4626 virtual-shares vault accounting (`VIRTUAL_ASSETS = 1`, `VIRTUAL_SHARES = 1000`)
//! matching `formal/BlenderFormal/VaultShares.lean` (Theorems T14–T18) bit-for-bit.

use crate::u256::{mul_div_ceil_u128, mul_div_ceil_u64, mul_div_floor_u128};
use crate::{
    MathError, MathResult, BPS, BPS_U128, Q64_ONE, SECONDS_PER_YEAR, VIRTUAL_ASSETS,
    VIRTUAL_SHARES,
};

/// Shares minted for a deposit of `assets` into a vault holding `(total_assets, total_shares)`.
/// Rounds DOWN in favor of the vault: `floor(assets * (S + 1000) / (A + 1))`.
#[inline]
pub fn preview_deposit(assets: u64, total_assets: u64, total_shares: u64) -> MathResult<u64> {
    let eff_shares = (total_shares as u128)
        .checked_add(VIRTUAL_SHARES as u128)
        .ok_or(MathError::Overflow)?;
    let eff_assets = (total_assets as u128)
        .checked_add(VIRTUAL_ASSETS as u128)
        .ok_or(MathError::Overflow)?;
    let res = mul_div_floor_u128(assets as u128, eff_shares, eff_assets)?;
    u64::try_from(res).map_err(|_| MathError::Overflow)
}

/// Assets returned for redeeming `shares` from a vault holding `(total_assets, total_shares)`.
/// Rounds DOWN in favor of the vault: `floor(shares * (A + 1) / (S + 1000))`.
#[inline]
pub fn preview_redeem(shares: u64, total_assets: u64, total_shares: u64) -> MathResult<u64> {
    let eff_assets = (total_assets as u128)
        .checked_add(VIRTUAL_ASSETS as u128)
        .ok_or(MathError::Overflow)?;
    let eff_shares = (total_shares as u128)
        .checked_add(VIRTUAL_SHARES as u128)
        .ok_or(MathError::Overflow)?;
    let res = mul_div_floor_u128(shares as u128, eff_assets, eff_shares)?;
    u64::try_from(res).map_err(|_| MathError::Overflow)
}

/// Shares required to withdraw exact `assets` from `(total_assets, total_shares)`.
/// Rounds UP in favor of the vault: `ceil(assets * (S + 1000) / (A + 1))`.
#[inline]
pub fn preview_withdraw(assets: u64, total_assets: u64, total_shares: u64) -> MathResult<u64> {
    let eff_shares = (total_shares as u128)
        .checked_add(VIRTUAL_SHARES as u128)
        .ok_or(MathError::Overflow)?;
    let eff_assets = (total_assets as u128)
        .checked_add(VIRTUAL_ASSETS as u128)
        .ok_or(MathError::Overflow)?;
    let res = mul_div_ceil_u128(assets as u128, eff_shares, eff_assets)?;
    u64::try_from(res).map_err(|_| MathError::Overflow)
}

/// Assets required to mint exact `shares` in `(total_assets, total_shares)`.
/// Rounds UP in favor of the vault: `ceil(shares * (A + 1) / (S + 1000))`.
#[inline]
pub fn preview_mint(shares: u64, total_assets: u64, total_shares: u64) -> MathResult<u64> {
    let eff_assets = (total_assets as u128)
        .checked_add(VIRTUAL_ASSETS as u128)
        .ok_or(MathError::Overflow)?;
    let eff_shares = (total_shares as u128)
        .checked_add(VIRTUAL_SHARES as u128)
        .ok_or(MathError::Overflow)?;
    let res = mul_div_ceil_u128(shares as u128, eff_assets, eff_shares)?;
    u64::try_from(res).map_err(|_| MathError::Overflow)
}

/// Current NAV per share in Q64.64 fixed point: `floor((A + 1) * 2^64 / (S + 1000))`.
#[inline]
pub fn nav_per_share_q64(total_assets: u64, total_shares: u64) -> MathResult<u128> {
    let eff_assets = (total_assets as u128)
        .checked_add(VIRTUAL_ASSETS as u128)
        .ok_or(MathError::Overflow)?;
    let eff_shares = (total_shares as u128)
        .checked_add(VIRTUAL_SHARES as u128)
        .ok_or(MathError::Overflow)?;
    mul_div_floor_u128(eff_assets, Q64_ONE, eff_shares)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FeeAccrual {
    pub mgmt_fee_quote: u64,
    pub perf_fee_quote: u64,
    pub total_fee_quote: u64,
    pub fee_shares: u64,
    pub new_hwm_q64: u128,
}

/// Computes accrued management + high-water-mark performance fees and non-dilutive fee shares.
pub fn compute_vault_fees(
    total_assets: u64,
    total_shares: u64,
    hwm_q64: u128,
    mgmt_fee_bps: u16,
    perf_fee_bps: u16,
    dt_secs: u64,
) -> MathResult<FeeAccrual> {
    let current_pps = nav_per_share_q64(total_assets, total_shares)?;
    if total_assets == 0 || total_shares == 0 {
        let new_hwm = if hwm_q64 == 0 { current_pps } else { hwm_q64 };
        return Ok(FeeAccrual {
            mgmt_fee_quote: 0,
            perf_fee_quote: 0,
            total_fee_quote: 0,
            fee_shares: 0,
            new_hwm_q64: new_hwm,
        });
    }

    let mgmt_num = (mgmt_fee_bps as u128)
        .checked_mul(dt_secs as u128)
        .ok_or(MathError::Overflow)?;
    let mgmt_den = BPS_U128
        .checked_mul(SECONDS_PER_YEAR as u128)
        .ok_or(MathError::Overflow)?;
    let mgmt_fee_u128 = mul_div_floor_u128(total_assets as u128, mgmt_num, mgmt_den)?;
    let mgmt_fee_quote = u64::try_from(mgmt_fee_u128).map_err(|_| MathError::Overflow)?;

    let (perf_fee_quote, new_hwm_q64) = if hwm_q64 == 0 {
        (0u64, current_pps)
    } else if current_pps > hwm_q64 {
        let delta_pps = current_pps.checked_sub(hwm_q64).ok_or(MathError::Underflow)?;
        let gain_quote = mul_div_floor_u128(delta_pps, total_shares as u128, Q64_ONE)?;
        let perf_u128 = mul_div_floor_u128(gain_quote, perf_fee_bps as u128, BPS_U128)?;
        let perf = u64::try_from(perf_u128).map_err(|_| MathError::Overflow)?;
        (perf, current_pps)
    } else {
        (0u64, hwm_q64)
    };

    let raw_total = mgmt_fee_quote
        .checked_add(perf_fee_quote)
        .ok_or(MathError::Overflow)?;
    // Cap total fee strictly below total_assets so `total_assets - f_tot > 0`.
    let max_fee = total_assets.saturating_sub(1);
    let total_fee_quote = raw_total.min(max_fee);

    let fee_shares = if total_fee_quote == 0 {
        0
    } else {
        let net_assets = total_assets
            .checked_sub(total_fee_quote)
            .ok_or(MathError::Underflow)?;
        preview_deposit(total_fee_quote, net_assets, total_shares)?
    };

    Ok(FeeAccrual {
        mgmt_fee_quote,
        perf_fee_quote,
        total_fee_quote,
        fee_shares,
        new_hwm_q64,
    })
}

/// Applies exit withdrawal fee (rounding fee UP in favor of remaining vault holders).
/// Returns `(net_quote_out, fee_quote)`.
#[inline]
pub fn apply_withdraw_fee(gross_quote: u64, withdraw_fee_bps: u16) -> MathResult<(u64, u64)> {
    if withdraw_fee_bps as u64 >= BPS {
        return Err(MathError::InvalidInput);
    }
    if gross_quote == 0 || withdraw_fee_bps == 0 {
        return Ok((gross_quote, 0));
    }
    let fee = mul_div_ceil_u64(gross_quote, withdraw_fee_bps as u64, BPS)?;
    let net = gross_quote.checked_sub(fee).ok_or(MathError::Underflow)?;
    Ok((net, fee))
}
