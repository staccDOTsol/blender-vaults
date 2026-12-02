//! Signed perpetual position valuation, cumulative funding accrual, margin ratio,
//! trade accounting, and vault net-delta calculations matching `docs/architecture.md` §4.6
//! and `formal/BlenderFormal/CashAndCarry.lean` (T10–T13).

use crate::u256::{mul_div_ceil_u128, mul_div_floor_u128, U256};
use crate::{MathError, MathResult, BPS_U128, Q64_ONE, SECONDS_PER_DAY};

/// Unsigned base atoms -> quote notional (floor).
#[inline]
pub fn base_to_quote_notional_floor(base_atoms: u64, price_raw_q64: u128) -> MathResult<u64> {
    let val = mul_div_floor_u128(base_atoms as u128, price_raw_q64, Q64_ONE)?;
    u64::try_from(val).map_err(|_| MathError::Overflow)
}

/// Unsigned base atoms -> quote notional (ceil, conservative for margin checks).
#[inline]
pub fn base_to_quote_notional_ceil(base_atoms: u64, price_raw_q64: u128) -> MathResult<u64> {
    let val = mul_div_ceil_u128(base_atoms as u128, price_raw_q64, Q64_ONE)?;
    u64::try_from(val).map_err(|_| MathError::Overflow)
}

/// Unsigned quote atoms -> base atoms (floor).
#[inline]
pub fn quote_to_base_atoms_floor(quote_atoms: u64, price_raw_q64: u128) -> MathResult<u64> {
    if price_raw_q64 == 0 {
        return Err(MathError::DivisionByZero);
    }
    let val = mul_div_floor_u128(quote_atoms as u128, Q64_ONE, price_raw_q64)?;
    u64::try_from(val).map_err(|_| MathError::Overflow)
}

/// Signed base size (`i128`) -> signed quote value (`floor` towards negative infinity for conservative PnL,
/// or exact truncated quotient matching sign).
/// Specifically computes `floor(base_size * price_raw_q64 / 2^64)` using Euclidean floor for negative values
/// (conservative for shorts: short liability rounds UP in magnitude!).
#[inline]
pub fn signed_base_value_quote_i128(base_size: i128, price_raw_q64: u128) -> MathResult<i128> {
    if base_size == 0 || price_raw_q64 == 0 {
        return Ok(0);
    }
    if base_size > 0 {
        let mag = mul_div_floor_u128(base_size as u128, price_raw_q64, Q64_ONE)?;
        i128::try_from(mag).map_err(|_| MathError::Overflow)
    } else {
        // Floor of negative number = -ceil(|base_size| * price / 2^64).
        let mag = mul_div_ceil_u128(base_size.unsigned_abs(), price_raw_q64, Q64_ONE)?;
        let mag_i128 = i128::try_from(mag).map_err(|_| MathError::Overflow)?;
        mag_i128.checked_neg().ok_or(MathError::Overflow)
    }
}

#[inline]
pub fn signed_base_value_quote(base_size: i64, price_raw_q64: u128) -> MathResult<i128> {
    signed_base_value_quote_i128(base_size as i128, price_raw_q64)
}

/// Computes cumulative funding increment in Q64.64 over `dt_secs`:
/// `delta_C_q64 = (price_raw_q64 * funding_rate_bps_per_day * dt_secs) / (10_000 * 86_400)`.
/// Positive funding rate means longs pay shorts.
pub fn accrue_cum_funding_delta_q64(
    price_raw_q64: u128,
    funding_rate_bps_per_day: i64,
    dt_secs: u64,
) -> MathResult<i128> {
    if funding_rate_bps_per_day == 0 || dt_secs == 0 || price_raw_q64 == 0 {
        return Ok(0);
    }
    let denom = BPS_U128
        .checked_mul(SECONDS_PER_DAY as u128)
        .ok_or(MathError::Overflow)?;
    let rate_dt = (funding_rate_bps_per_day.unsigned_abs() as u128)
        .checked_mul(dt_secs as u128)
        .ok_or(MathError::Overflow)?;
    let mag = mul_div_floor_u128(price_raw_q64, rate_dt, denom)?;
    let signed = i128::try_from(mag).map_err(|_| MathError::Overflow)?;
    if funding_rate_bps_per_day < 0 {
        signed.checked_neg().ok_or(MathError::Overflow)
    } else {
        Ok(signed)
    }
}

/// Computes accrued funding PnL in quote atoms for a perp position:
/// `funding_pnl = -(base_size * (cum_funding_market_q64 - cum_funding_pos_q64)) / 2^64`.
/// Short (`base_size < 0`) with positive `delta_c` earns strictly positive funding PnL.
pub fn funding_pnl_quote(
    base_size: i64,
    cum_funding_market_q64: i128,
    cum_funding_pos_q64: i128,
) -> MathResult<i128> {
    if base_size == 0 {
        return Ok(0);
    }
    let delta_c = cum_funding_market_q64
        .checked_sub(cum_funding_pos_q64)
        .ok_or(MathError::Overflow)?;
    if delta_c == 0 {
        return Ok(0);
    }
    let prod = U256::mul_u128_u128(base_size.unsigned_abs() as u128, delta_c.unsigned_abs());
    let mag = prod.shr(64).to_u128_checked()?;
    let mag_i128 = i128::try_from(mag).map_err(|_| MathError::Overflow)?;
    // Negative sign from `-(base_size * delta_c)`:
    // positive iff (base_size > 0) != (delta_c > 0).
    let is_positive = (base_size > 0) != (delta_c > 0);
    if is_positive {
        Ok(mag_i128)
    } else {
        mag_i128.checked_neg().ok_or(MathError::Overflow)
    }
}

/// Unrealized price PnL in quote atoms: `quote_entry + floor(base_size * mark_price_raw_q64 / 2^64)`.
#[inline]
pub fn unrealized_price_pnl_quote(
    base_size: i64,
    quote_entry: i128,
    mark_price_raw_q64: u128,
) -> MathResult<i128> {
    let base_val = signed_base_value_quote(base_size, mark_price_raw_q64)?;
    quote_entry.checked_add(base_val).ok_or(MathError::Overflow)
}

/// Unclamped signed perp equity in quote atoms (`margin + uPnL + funding_pnl`).
pub fn perp_signed_equity_quote(
    margin_quote: i64,
    base_size: i64,
    quote_entry: i128,
    mark_price_raw_q64: u128,
    cum_funding_market_q64: i128,
    cum_funding_pos_q64: i128,
) -> MathResult<i128> {
    let upnl = unrealized_price_pnl_quote(base_size, quote_entry, mark_price_raw_q64)?;
    let fpnl = funding_pnl_quote(base_size, cum_funding_market_q64, cum_funding_pos_q64)?;
    (margin_quote as i128)
        .checked_add(upnl)
        .and_then(|v| v.checked_add(fpnl))
        .ok_or(MathError::Overflow)
}

/// Non-negative clamped perp equity in quote atoms: `max(0, margin + uPnL + funding_pnl)`.
pub fn perp_equity_quote(
    margin_quote: i64,
    base_size: i64,
    quote_entry: i128,
    mark_price_raw_q64: u128,
    cum_funding_market_q64: i128,
    cum_funding_pos_q64: i128,
) -> MathResult<u64> {
    let eq = perp_signed_equity_quote(
        margin_quote,
        base_size,
        quote_entry,
        mark_price_raw_q64,
        cum_funding_market_q64,
        cum_funding_pos_q64,
    )?;
    if eq <= 0 {
        return Ok(0);
    }
    u64::try_from(eq).map_err(|_| MathError::Overflow)
}

/// Perp margin ratio in BPS: `u32::MAX` if `base_size == 0`, else `floor(equity * 10_000 / notional_ceil)`.
pub fn perp_margin_ratio_bps(
    perp_equity: u64,
    base_size: i64,
    mark_price_raw_q64: u128,
) -> MathResult<u32> {
    if base_size == 0 {
        return Ok(u32::MAX);
    }
    let notional = base_to_quote_notional_ceil(base_size.unsigned_abs(), mark_price_raw_q64)?;
    if notional == 0 {
        return Ok(u32::MAX);
    }
    let ratio = mul_div_floor_u128(perp_equity as u128, BPS_U128, notional as u128)?;
    Ok(ratio.min(u32::MAX as u128) as u32)
}

/// Actual perp leverage in BPS (`10_000 = 1x`): `0` if flat, `u32::MAX` if `equity == 0 && base != 0`.
pub fn perp_leverage_bps(
    perp_equity: u64,
    base_size: i64,
    mark_price_raw_q64: u128,
) -> MathResult<u32> {
    if base_size == 0 {
        return Ok(0);
    }
    if perp_equity == 0 {
        return Ok(u32::MAX);
    }
    let notional = base_to_quote_notional_ceil(base_size.unsigned_abs(), mark_price_raw_q64)?;
    let lev = mul_div_floor_u128(notional as u128, BPS_U128, perp_equity as u128)?;
    Ok(lev.min(u32::MAX as u128) as u32)
}

/// Vault net directional delta: `(signed_delta_quote, abs_delta_bps)`.
pub fn net_delta_bps(
    spot_base: u64,
    lp_base: u64,
    perp_base: i64,
    price_raw_q64: u128,
    total_equity_quote: u64,
) -> MathResult<(i128, u16)> {
    let q_net = (spot_base as i128)
        .checked_add(lp_base as i128)
        .and_then(|v| v.checked_add(perp_base as i128))
        .ok_or(MathError::Overflow)?;
    let delta_quote = if q_net == 0 {
        0i128
    } else {
        let mag = mul_div_floor_u128(q_net.unsigned_abs(), price_raw_q64, Q64_ONE)?;
        let mag_i128 = i128::try_from(mag).map_err(|_| MathError::Overflow)?;
        if q_net < 0 {
            mag_i128.checked_neg().ok_or(MathError::Overflow)?
        } else {
            mag_i128
        }
    };
    if total_equity_quote == 0 {
        return Ok((delta_quote, if delta_quote == 0 { 0 } else { u16::MAX }));
    }
    let bps = mul_div_floor_u128(
        delta_quote.unsigned_abs(),
        BPS_U128,
        total_equity_quote as u128,
    )?;
    Ok((delta_quote, bps.min(u16::MAX as u128) as u16))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PerpTradeResult {
    pub new_margin_quote: i64,
    pub new_base_size: i64,
    pub new_quote_entry: i128,
    pub realized_pnl_quote: i64,
    pub fee_quote: u64,
}

/// Applies an atomic perp fill `delta_base` at `exec_price_raw_q64`, realizing pro-rata PnL on
/// reductions/flips and deducting `taker_fee_bps` from margin.
pub fn apply_perp_trade(
    margin_quote: i64,
    base_size: i64,
    quote_entry: i128,
    delta_base: i64,
    exec_price_raw_q64: u128,
    taker_fee_bps: u16,
) -> MathResult<PerpTradeResult> {
    if delta_base == 0 {
        return Err(MathError::InvalidInput);
    }
    if exec_price_raw_q64 == 0 {
        return Err(MathError::InvalidInput);
    }
    let trade_notional = base_to_quote_notional_ceil(delta_base.unsigned_abs(), exec_price_raw_q64)?;
    let fee_u128 = mul_div_ceil_u128(trade_notional as u128, taker_fee_bps as u128, BPS_U128)?;
    let fee_quote = u64::try_from(fee_u128).map_err(|_| MathError::Overflow)?;

    let new_base = base_size
        .checked_add(delta_base)
        .ok_or(MathError::Overflow)?;

    let same_dir = base_size == 0 || (base_size > 0) == (delta_base > 0);
    let (new_quote_entry, realized_pnl_i128) = if same_dir {
        // Increasing magnitude: quote_entry -= delta_base * exec_price / 2^64.
        let trade_quote = signed_base_value_quote(delta_base, exec_price_raw_q64)?;
        let entry = quote_entry
            .checked_sub(trade_quote)
            .ok_or(MathError::Overflow)?;
        (entry, 0i128)
    } else {
        let old_abs = base_size.unsigned_abs() as u128;
        let delta_abs = delta_base.unsigned_abs() as u128;
        let close_abs = old_abs.min(delta_abs);
        // Pro-rata entry cost closed:
        let closed_entry = if close_abs == old_abs {
            quote_entry
        } else {
            let mag = mul_div_floor_u128(quote_entry.unsigned_abs(), close_abs, old_abs)?;
            let mag_i128 = i128::try_from(mag).map_err(|_| MathError::Overflow)?;
            if quote_entry < 0 {
                mag_i128.checked_neg().ok_or(MathError::Overflow)?
            } else {
                mag_i128
            }
        };
        let remaining_entry = quote_entry
            .checked_sub(closed_entry)
            .ok_or(MathError::Overflow)?;

        // Signed base closed has same sign as old base_size.
        let closed_base_signed: i128 = if base_size > 0 {
            close_abs as i128
        } else {
            -(close_abs as i128)
        };
        let close_value = signed_base_value_quote_i128(closed_base_signed, exec_price_raw_q64)?;
        let realized = closed_entry
            .checked_add(close_value)
            .ok_or(MathError::Overflow)?;

        // Any leftover delta flips side and opens a fresh position.
        if delta_abs > old_abs {
            let open_abs = delta_abs.checked_sub(old_abs).ok_or(MathError::Underflow)?;
            let open_base_signed: i128 = if delta_base > 0 {
                open_abs as i128
            } else {
                -(open_abs as i128)
            };
            let open_quote = signed_base_value_quote_i128(open_base_signed, exec_price_raw_q64)?;
            let fresh_entry = open_quote.checked_neg().ok_or(MathError::Overflow)?;
            (fresh_entry, realized)
        } else {
            (remaining_entry, realized)
        }
    };

    let new_margin_i128 = (margin_quote as i128)
        .checked_add(realized_pnl_i128)
        .and_then(|v| v.checked_sub(fee_quote as i128))
        .ok_or(MathError::Overflow)?;
    let new_margin_quote = i64::try_from(new_margin_i128).map_err(|_| MathError::Overflow)?;
    let realized_pnl_quote = i64::try_from(realized_pnl_i128).map_err(|_| MathError::Overflow)?;

    Ok(PerpTradeResult {
        new_margin_quote,
        new_base_size: new_base,
        new_quote_entry,
        realized_pnl_quote,
        fee_quote,
    })
}
