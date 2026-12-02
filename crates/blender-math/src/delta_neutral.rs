//! Unified master delta-neutral capital split across Cash-and-Carry (`w_b = 10_000`),
//! CPMM LP (`w_b = 5_000`), and CLMM LP (`w_b(s) in [0, 10_000]`), matching
//! `formal/BlenderFormal/DeltaNeutral.lean` (T1–T5) and `ClmmRebalance.lean` (T8–T9) bit-for-bit.

use crate::u256::{mul_div_ceil_u64, mul_div_floor_u128, mul_div_floor_u64};
use crate::{MathError, MathResult, BPS, BPS_U128, SPLIT_SCALE, WAD_U128};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DeltaNeutralSplitBps {
    pub f_lp_bps: u64,
    pub f_perp_bps: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DeltaNeutralSplitWad {
    pub f_lp_wad: u64,
    pub f_perp_wad: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EquityAllocation {
    pub reserve_quote: u64,
    pub deployable_equity: u64,
    pub target_lp_equity: u64,
    pub target_perp_equity: u64,
    pub target_short_notional: u64,
    pub f_lp_wad: u64,
    pub f_perp_wad: u64,
    pub f_lp_bps: u64,
    pub f_perp_bps: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RebalanceStepResult {
    pub post_equity: u64,
    pub fee_quote: u64,
    pub e_lp: u64,
    pub e_perp: u64,
    pub f_lp_wad: u64,
    pub f_perp_wad: u64,
}

/// Display BPS split:
/// `f_LP_bps = floor(L_bps * 10_000 / (L_bps + w_b_bps))`, `f_perp_bps = 10_000 - f_LP_bps`.
#[inline]
pub fn compute_delta_neutral_split_bps(
    leverage_bps: u32,
    wb_bps: u64,
) -> MathResult<DeltaNeutralSplitBps> {
    if leverage_bps == 0 || wb_bps > BPS {
        return Err(MathError::InvalidInput);
    }
    let l = leverage_bps as u128;
    let wb = wb_bps as u128;
    let denom = l.checked_add(wb).ok_or(MathError::Overflow)?;
    let f_lp = mul_div_floor_u128(l, BPS_U128, denom)? as u64;
    let f_perp = BPS.checked_sub(f_lp).ok_or(MathError::Underflow)?;
    Ok(DeltaNeutralSplitBps {
        f_lp_bps: f_lp,
        f_perp_bps: f_perp,
    })
}

/// Execution WAD (`10^9`) split guaranteeing `< 1 bps` net-delta quantization error for all `L <= 100x`:
/// `f_LP_wad = floor(L_bps * 10^9 / (L_bps + w_b_bps))`, `f_perp_wad = 10^9 - f_LP_wad`.
#[inline]
pub fn compute_delta_neutral_split_wad(
    leverage_bps: u32,
    wb_bps: u64,
) -> MathResult<DeltaNeutralSplitWad> {
    if leverage_bps == 0 || wb_bps > BPS {
        return Err(MathError::InvalidInput);
    }
    let l = leverage_bps as u128;
    let wb = wb_bps as u128;
    let denom = l.checked_add(wb).ok_or(MathError::Overflow)?;
    let f_lp = mul_div_floor_u128(l, WAD_U128, denom)? as u64;
    let f_perp = SPLIT_SCALE.checked_sub(f_lp).ok_or(MathError::Underflow)?;
    Ok(DeltaNeutralSplitWad {
        f_lp_wad: f_lp,
        f_perp_wad: f_perp,
    })
}

/// High-precision WAD split accepting a WAD-scaled base weight `wb_wad in [0, 10^9]`.
/// When `wb_wad == wb_bps * 100_000`, this agrees bit-for-bit with `compute_delta_neutral_split_wad`.
#[inline]
pub fn compute_delta_neutral_split_from_wb_wad(
    leverage_bps: u32,
    wb_wad: u64,
) -> MathResult<DeltaNeutralSplitWad> {
    if leverage_bps == 0 || wb_wad > SPLIT_SCALE {
        return Err(MathError::InvalidInput);
    }
    const WAD_PER_BPS: u128 = WAD_U128 / BPS_U128;
    let l_wad = (leverage_bps as u128)
        .checked_mul(WAD_PER_BPS)
        .ok_or(MathError::Overflow)?;
    let denom = l_wad
        .checked_add(wb_wad as u128)
        .ok_or(MathError::Overflow)?;
    let f_lp = mul_div_floor_u128(l_wad, WAD_U128, denom)? as u64;
    let f_perp = SPLIT_SCALE.checked_sub(f_lp).ok_or(MathError::Underflow)?;
    Ok(DeltaNeutralSplitWad {
        f_lp_wad: f_lp,
        f_perp_wad: f_perp,
    })
}

/// Allocates total vault equity into reserve buffer + exact conservation LP/spot & perp margin legs.
/// Guarantees `reserve_quote + target_lp_equity + target_perp_equity == total_equity` (zero dust leak).
pub fn allocate_deployable_equity(
    total_equity: u64,
    reserve_buffer_bps: u16,
    leverage_bps: u32,
    wb_bps: u64,
) -> MathResult<EquityAllocation> {
    if reserve_buffer_bps as u64 > BPS {
        return Err(MathError::InvalidInput);
    }
    let split_wad = compute_delta_neutral_split_wad(leverage_bps, wb_bps)?;
    let split_bps = compute_delta_neutral_split_bps(leverage_bps, wb_bps)?;

    let reserve_quote = mul_div_ceil_u64(total_equity, reserve_buffer_bps as u64, BPS)?;
    let deployable_equity = total_equity.saturating_sub(reserve_quote);
    let target_lp_equity = mul_div_floor_u64(deployable_equity, split_wad.f_lp_wad, SPLIT_SCALE)?;
    let target_perp_equity = deployable_equity
        .checked_sub(target_lp_equity)
        .ok_or(MathError::Underflow)?;
    let target_short_notional = mul_div_floor_u64(target_lp_equity, wb_bps, BPS)?;

    Ok(EquityAllocation {
        reserve_quote,
        deployable_equity,
        target_lp_equity,
        target_perp_equity,
        target_short_notional,
        f_lp_wad: split_wad.f_lp_wad,
        f_perp_wad: split_wad.f_perp_wad,
        f_lp_bps: split_bps.f_lp_bps,
        f_perp_bps: split_bps.f_perp_bps,
    })
}

/// Pure rebalance transition step matching `BlenderFormal.ClmmRebalance.rebalanceStep` (T8 & T9).
pub fn rebalance_step(
    total_equity: u64,
    leverage_bps: u32,
    wb_bps: u64,
    turnover: u64,
    fee_bps: u16,
) -> MathResult<RebalanceStepResult> {
    if fee_bps as u64 > BPS || turnover > total_equity {
        return Err(MathError::InvalidInput);
    }
    let split_wad = compute_delta_neutral_split_wad(leverage_bps, wb_bps)?;
    let fee_quote = mul_div_ceil_u64(turnover, fee_bps as u64, BPS)?;
    let post_equity = total_equity.saturating_sub(fee_quote);
    let e_lp = mul_div_floor_u64(post_equity, split_wad.f_lp_wad, SPLIT_SCALE)?;
    let e_perp = post_equity
        .checked_sub(e_lp)
        .ok_or(MathError::Underflow)?;
    Ok(RebalanceStepResult {
        post_equity,
        fee_quote,
        e_lp,
        e_perp,
        f_lp_wad: split_wad.f_lp_wad,
        f_perp_wad: split_wad.f_perp_wad,
    })
}
