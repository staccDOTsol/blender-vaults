//! Exact Q64.64 CLMM & CPMM valuation, factored unsigned base weight `w_b(s)`,
//! reserve/liquidity conversions, and envelope delta matching `BlenderFormal/ClmmRebalance.lean` (T6–T7).

use crate::u256::{
    isqrt_u128, isqrt_u256, mul_div_ceil_u128, mul_div_floor_u128, mul_div_u256_u64_floor,
    mul_shl64_div_u256, U256,
};
use crate::{MathError, MathResult, BPS, PRICE_PRECISION, Q64_ONE, SPLIT_SCALE};

/// Constant base weight for full-range constant-product AMM (CPMM): `50.00%`.
pub const CPMM_BASE_WEIGHT_BPS: u64 = 5_000;
pub const CPMM_BASE_WEIGHT_WAD: u64 = 500_000_000;

/// Constant base weight for Cash-and-Carry (100% spot base leg).
pub const CASH_AND_CARRY_BASE_WEIGHT_BPS: u64 = 10_000;
pub const CASH_AND_CARRY_BASE_WEIGHT_WAD: u64 = 1_000_000_000;

#[inline]
pub fn pow10_u128(exp: u8) -> MathResult<u128> {
    if exp > 18 {
        return Err(MathError::Overflow);
    }
    let mut acc = 1u128;
    let mut i = 0u8;
    while i < exp {
        acc = acc.checked_mul(10).ok_or(MathError::Overflow)?;
        i = i.wrapping_add(1);
    }
    Ok(acc)
}

/// Converts human `price_e6` (`quote / base * 10^6`) into raw atom price in Q64.64:
/// `P_raw_q64 = floor((price_e6 * 2^64 * 10^quote_decimals) / (10^6 * 10^base_decimals))`.
pub fn price_e6_to_price_raw_q64(
    price_e6: u64,
    base_decimals: u8,
    quote_decimals: u8,
) -> MathResult<u128> {
    if price_e6 == 0 {
        return Err(MathError::InvalidInput);
    }
    // Cancel common power of 10 between base and quote decimals so u128 fast path triggers
    // (100x faster on sBPF while bit-for-bit identical!).
    let common = if base_decimals < quote_decimals {
        base_decimals
    } else {
        quote_decimals
    };
    let dq = quote_decimals.wrapping_sub(common);
    let db = base_decimals.wrapping_sub(common);
    let scale_q = pow10_u128(dq)?;
    let scale_b = pow10_u128(db)?;
    let num_factor = (price_e6 as u128)
        .checked_mul(scale_q)
        .ok_or(MathError::Overflow)?;
    let denom = (PRICE_PRECISION as u128)
        .checked_mul(scale_b)
        .ok_or(MathError::Overflow)?;
    let val = mul_div_floor_u128(num_factor, Q64_ONE, denom)?;
    if val == 0 {
        return Err(MathError::InvalidInput);
    }
    Ok(val)
}

/// Converts human `price_e6` into Q64.64 `sqrt(P_raw)` via `isqrt_u256(price_raw_q64 << 64)`.
pub fn price_e6_to_sqrt_x64(
    price_e6: u64,
    base_decimals: u8,
    quote_decimals: u8,
) -> MathResult<u128> {
    let price_raw_q64 = price_e6_to_price_raw_q64(price_e6, base_decimals, quote_decimals)?;
    let shifted = U256::from_u128(price_raw_q64).checked_shl(64)?;
    let s = isqrt_u256(shifted);
    if s == 0 {
        return Err(MathError::InvalidInput);
    }
    Ok(s)
}

/// Converts Q64.64 `sqrt_price_x64` into raw atom price in Q64.64: `floor(s^2 / 2^64)`.
#[inline]
pub fn sqrt_x64_to_price_raw_q64(sqrt_x64: u128) -> MathResult<u128> {
    if sqrt_x64 == 0 {
        return Err(MathError::InvalidInput);
    }
    let sq = U256::mul_u128_u128(sqrt_x64, sqrt_x64);
    sq.shr(64).to_u128_checked()
}

/// Pure factored unsigned Q64.64 CLMM base weight in BPS (`[0, 10_000]`):
/// `w_b(s; s_a, s_b) = floor(A * 10_000 / (A + B))` where `A = s * (s_b - s)`, `B = s_b * (s - s_a)`.
/// Matches `BlenderFormal.ClmmRebalance.clmmBaseWeightBps` bit-for-bit.
pub fn clmm_base_weight_bps(
    sqrt_x64: u128,
    sqrt_lower_x64: u128,
    sqrt_upper_x64: u128,
) -> MathResult<u64> {
    if sqrt_lower_x64 == 0 || sqrt_lower_x64 >= sqrt_upper_x64 {
        return Err(MathError::InvalidRange);
    }
    if sqrt_x64 <= sqrt_lower_x64 {
        return Ok(BPS);
    }
    if sqrt_x64 >= sqrt_upper_x64 {
        return Ok(0);
    }
    let ds_hi = sqrt_upper_x64
        .checked_sub(sqrt_x64)
        .ok_or(MathError::Underflow)?;
    let ds_lo = sqrt_x64
        .checked_sub(sqrt_lower_x64)
        .ok_or(MathError::Underflow)?;
    let a = U256::mul_u128_u128(sqrt_x64, ds_hi);
    let b = U256::mul_u128_u128(sqrt_upper_x64, ds_lo);
    let total = a.checked_add(b)?;
    mul_div_u256_u64_floor(a, BPS, total)
}

/// Pure factored unsigned Q64.64 CLMM base weight in WAD (`[0, 1_000_000_000]`):
/// `w_b(s; s_a, s_b) = floor(A * 10^9 / (A + B))` where `A = s * (s_b - s)`, `B = s_b * (s - s_a)`.
pub fn compute_clmm_base_weight_wad(
    sqrt_x64: u128,
    sqrt_lower_x64: u128,
    sqrt_upper_x64: u128,
) -> MathResult<u64> {
    if sqrt_lower_x64 == 0 || sqrt_lower_x64 >= sqrt_upper_x64 {
        return Err(MathError::InvalidRange);
    }
    if sqrt_x64 <= sqrt_lower_x64 {
        return Ok(SPLIT_SCALE);
    }
    if sqrt_x64 >= sqrt_upper_x64 {
        return Ok(0);
    }
    let ds_hi = sqrt_upper_x64
        .checked_sub(sqrt_x64)
        .ok_or(MathError::Underflow)?;
    let ds_lo = sqrt_x64
        .checked_sub(sqrt_lower_x64)
        .ok_or(MathError::Underflow)?;
    let a = U256::mul_u128_u128(sqrt_x64, ds_hi);
    let b = U256::mul_u128_u128(sqrt_upper_x64, ds_lo);
    let total = a.checked_add(b)?;
    mul_div_u256_u64_floor(a, SPLIT_SCALE, total)
}

/// Computes exact `(base_atoms, quote_atoms)` for CLMM liquidity `L` over `[s_a, s_b]` at spot `s`.
/// Set `round_up = true` for deposits into AMM (favors pool), `false` for valuation & withdrawals.
pub fn clmm_amounts_from_liquidity(
    liquidity: u128,
    sqrt_x64: u128,
    sqrt_lower_x64: u128,
    sqrt_upper_x64: u128,
    round_up: bool,
) -> MathResult<(u64, u64)> {
    if sqrt_lower_x64 == 0 || sqrt_lower_x64 >= sqrt_upper_x64 || sqrt_x64 == 0 {
        return Err(MathError::InvalidRange);
    }
    if liquidity == 0 {
        return Ok((0, 0));
    }

    if sqrt_x64 <= sqrt_lower_x64 {
        let diff = sqrt_upper_x64
            .checked_sub(sqrt_lower_x64)
            .ok_or(MathError::Underflow)?;
        let denom = U256::mul_u128_u128(sqrt_lower_x64, sqrt_upper_x64);
        let x = mul_shl64_div_u256(liquidity, diff, denom, round_up)?;
        let x64 = u64::try_from(x).map_err(|_| MathError::Overflow)?;
        Ok((x64, 0))
    } else if sqrt_x64 >= sqrt_upper_x64 {
        let diff = sqrt_upper_x64
            .checked_sub(sqrt_lower_x64)
            .ok_or(MathError::Underflow)?;
        let y = if round_up {
            mul_div_ceil_u128(liquidity, diff, Q64_ONE)?
        } else {
            mul_div_floor_u128(liquidity, diff, Q64_ONE)?
        };
        let y64 = u64::try_from(y).map_err(|_| MathError::Overflow)?;
        Ok((0, y64))
    } else {
        let ds_hi = sqrt_upper_x64
            .checked_sub(sqrt_x64)
            .ok_or(MathError::Underflow)?;
        let ds_lo = sqrt_x64
            .checked_sub(sqrt_lower_x64)
            .ok_or(MathError::Underflow)?;
        let denom = U256::mul_u128_u128(sqrt_x64, sqrt_upper_x64);
        let x = mul_shl64_div_u256(liquidity, ds_hi, denom, round_up)?;
        let y = if round_up {
            mul_div_ceil_u128(liquidity, ds_lo, Q64_ONE)?
        } else {
            mul_div_floor_u128(liquidity, ds_lo, Q64_ONE)?
        };
        let x64 = u64::try_from(x).map_err(|_| MathError::Overflow)?;
        let y64 = u64::try_from(y).map_err(|_| MathError::Overflow)?;
        Ok((x64, y64))
    }
}

/// Computes exact `(base_atoms, quote_atoms)` for full-range CPMM liquidity `L` at `sqrt_price_x64`.
pub fn cpmm_amounts_from_liquidity(
    liquidity: u128,
    sqrt_x64: u128,
    round_up: bool,
) -> MathResult<(u64, u64)> {
    if sqrt_x64 == 0 {
        return Err(MathError::InvalidInput);
    }
    if liquidity == 0 {
        return Ok((0, 0));
    }
    let x = if round_up {
        mul_div_ceil_u128(liquidity, Q64_ONE, sqrt_x64)?
    } else {
        mul_div_floor_u128(liquidity, Q64_ONE, sqrt_x64)?
    };
    let y = if round_up {
        mul_div_ceil_u128(liquidity, sqrt_x64, Q64_ONE)?
    } else {
        mul_div_floor_u128(liquidity, sqrt_x64, Q64_ONE)?
    };
    let x64 = u64::try_from(x).map_err(|_| MathError::Overflow)?;
    let y64 = u64::try_from(y).map_err(|_| MathError::Overflow)?;
    Ok((x64, y64))
}

/// Computes total LP position value in quote atoms: `y + floor(x * P_raw_q64 / 2^64)`.
#[inline]
pub fn lp_value_quote(base_atoms: u64, quote_atoms: u64, price_raw_q64: u128) -> MathResult<u64> {
    let base_val = mul_div_floor_u128(base_atoms as u128, price_raw_q64, Q64_ONE)?;
    let base_val_u64 = u64::try_from(base_val).map_err(|_| MathError::Overflow)?;
    quote_atoms
        .checked_add(base_val_u64)
        .ok_or(MathError::Overflow)
}

/// Computes target CLMM liquidity `L` deployable with `budget_quote` at `sqrt_x64` over `[s_a, s_b]`.
pub fn clmm_liquidity_from_quote_budget(
    budget_quote: u64,
    sqrt_x64: u128,
    sqrt_lower_x64: u128,
    sqrt_upper_x64: u128,
) -> MathResult<u128> {
    if sqrt_lower_x64 == 0 || sqrt_lower_x64 >= sqrt_upper_x64 || sqrt_x64 == 0 {
        return Err(MathError::InvalidRange);
    }
    if budget_quote == 0 {
        return Ok(0);
    }
    if sqrt_x64 <= sqrt_lower_x64 {
        // y = 0, V = L * (sb - sa) * s^2 / (sa * sb * 2^64)
        // => L = floor(budget * sa * sb * 2^64 / ((sb - sa) * s^2))
        let diff = sqrt_upper_x64
            .checked_sub(sqrt_lower_x64)
            .ok_or(MathError::Underflow)?;
        let price_q64 = sqrt_x64_to_price_raw_q64(sqrt_x64)?;
        // V = x * P_raw = (L * diff * 2^64 / (sa * sb)) * (price_q64 / 2^64) = L * diff * price_q64 / (sa * sb)
        // => L = floor(budget_quote * sa * sb / (diff * price_q64))
        let sa_sb = U256::mul_u128_u128(sqrt_lower_x64, sqrt_upper_x64);
        let denom = U256::mul_u128_u128(diff, price_q64);
        if denom.is_zero() {
            return Err(MathError::DivisionByZero);
        }
        // Compute (sa_sb * budget_quote) / denom via U320 helper (returns u64? L can exceed u64!).
        // Use checked_mul_u64 when it fits in U256, else shift safely.
        if let Ok(num) = sa_sb.checked_mul_u64(budget_quote) {
            let (q, _) = num.div_rem(denom)?;
            return q.to_u128_checked();
        }
        let sa_sb_shr = sa_sb.shr(32);
        let denom_shr = denom.shr(32);
        let num = sa_sb_shr.checked_mul_u64(budget_quote)?;
        let (q, _) = num.div_rem(denom_shr)?;
        q.to_u128_checked()
    } else if sqrt_x64 >= sqrt_upper_x64 {
        // x = 0, V = y = L * (sb - sa) / 2^64 => L = floor(budget * 2^64 / (sb - sa))
        let diff = sqrt_upper_x64
            .checked_sub(sqrt_lower_x64)
            .ok_or(MathError::Underflow)?;
        mul_div_floor_u128(budget_quote as u128, Q64_ONE, diff)
    } else {
        // Exact closed-form in-range formula:
        // V = L * (s*(sb - s) + sb*(s - sa)) / (sb * 2^64)
        // => L = floor(budget_quote * sb * 2^64 / (s*(sb - s) + sb*(s - sa)))
        let ds_hi = sqrt_upper_x64
            .checked_sub(sqrt_x64)
            .ok_or(MathError::Underflow)?;
        let ds_lo = sqrt_x64
            .checked_sub(sqrt_lower_x64)
            .ok_or(MathError::Underflow)?;
        let a = U256::mul_u128_u128(sqrt_x64, ds_hi);
        let b = U256::mul_u128_u128(sqrt_upper_x64, ds_lo);
        let denom = a.checked_add(b)?;
        mul_shl64_div_u256(budget_quote as u128, sqrt_upper_x64, denom, false)
    }
}

/// Computes target full-range CPMM liquidity `L` deployable with `budget_quote` at `sqrt_x64`:
/// `V = 2 * L * s / 2^64 => L = floor(budget_quote * 2^64 / (2 * s))`.
#[inline]
pub fn cpmm_liquidity_from_quote_budget(budget_quote: u64, sqrt_x64: u128) -> MathResult<u128> {
    if sqrt_x64 == 0 {
        return Err(MathError::InvalidInput);
    }
    if budget_quote == 0 {
        return Ok(0);
    }
    let denom = sqrt_x64.checked_mul(2).ok_or(MathError::Overflow)?;
    mul_div_floor_u128(budget_quote as u128, Q64_ONE, denom)
}

/// Derives a geometrically symmetric CLMM range `[s_a, s_b]` around `sqrt_x64` for a given
/// half-width in price BPS (`half_width_bps`, e.g., `1_000` => `P_b / P = P / P_a = 1.10`),
/// centering `w_b(sqrt_x64) ~= 5_000` (50/50 geometric midpoint).
pub fn compute_symmetric_clmm_range(
    sqrt_x64: u128,
    half_width_bps: u16,
) -> MathResult<(u128, u128)> {
    if sqrt_x64 == 0 || half_width_bps == 0 || half_width_bps >= BPS as u16 {
        return Err(MathError::InvalidRange);
    }
    // factor = floor(sqrt((10_000 + half_width_bps) * 10^12)) ~= sqrt(1 + w) * 10^8
    const SCALE_8: u128 = 100_000_000;
    const SCALE_12: u128 = 1_000_000_000_000;
    let rad = bps_u128_plus(half_width_bps)?
        .checked_mul(SCALE_12)
        .ok_or(MathError::Overflow)?;
    let factor = isqrt_u128(rad);
    if factor <= SCALE_8 {
        return Err(MathError::InvalidRange);
    }
    let sa = mul_div_floor_u128(sqrt_x64, SCALE_8, factor)?;
    let sb = mul_div_ceil_u128(sqrt_x64, factor, SCALE_8)?;
    if sa == 0 || sa >= sqrt_x64 || sqrt_x64 >= sb {
        return Err(MathError::InvalidRange);
    }
    Ok((sa, sb))
}

#[inline]
fn bps_u128_plus(half_width_bps: u16) -> MathResult<u128> {
    (BPS as u128)
        .checked_add(half_width_bps as u128)
        .ok_or(MathError::Overflow)
}
