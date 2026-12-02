//! Solvent split+swap CPMM and Paradigm Gaussian `pm-AMM` binary outcome pricing engine
//! (100% `#![no_std]`, zero floats, deterministic WAD `10^9` Gaussian PDF/CDF & invariant solver),
//! matching `docs/architecture.md` §4.7 and `formal/BlenderFormal/BinaryMarkets.lean` (T25).

use crate::u256::{isqrt_u128, mul_div_ceil_u64, mul_div_floor_u128, mul_div_floor_u64};
use crate::{MathError, MathResult, BPS, WAD, WAD_U128};

const WAD_I128: i128 = WAD as i128;
const LN2_WAD: u128 = 693_147_181; // ln(2) * 10^9
const INV_SQRT_2PI_WAD: u128 = 398_942_280; // 1 / sqrt(2 * pi) * 10^9

// Abramowitz & Stegun 7.1.26 constants scaled by 10^9 (max |err| <= 1.5e-7).
const AS_P: u128 = 231_641_900;
const AS_B1: i128 = 319_381_530;
const AS_B2: i128 = -356_563_782;
const AS_B3: i128 = 1_781_477_937;
const AS_B4: i128 = -1_821_255_978;
const AS_B5: i128 = 1_330_274_429;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PmAmmBuyQuote {
    pub pairs_minted: u64,
    pub swap_out: u64,
    pub total_outcome_out: u64,
    pub fee_tokens: u64,
    pub new_r_target: u64,
    pub new_r_other: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PmAmmSellQuote {
    pub pairs_merged: u64,
    pub collateral_out: u64,
    pub fee_tokens: u64,
    pub new_r_in: u64,
    pub new_r_other: u64,
}

/// Complete-set unconditional solvency invariant (`T25`):
/// `escrow_balance >= max(pass_circ, fail_circ) * unit_collateral`.
#[inline]
pub fn check_pm_amm_solvency(
    escrow_balance: u64,
    pass_circ: u64,
    fail_circ: u64,
    unit_collateral: u64,
) -> MathResult<()> {
    let max_circ = pass_circ.max(fail_circ) as u128;
    let required = max_circ
        .checked_mul(unit_collateral as u128)
        .ok_or(MathError::Overflow)?;
    if (escrow_balance as u128) < required {
        return Err(MathError::SolvencyViolation);
    }
    Ok(())
}

/// Exact integer `exp(-u)` where `u >= 0` is scaled by `WAD = 10^9`.
/// Returns value in `[0, WAD]`, monotone non-increasing, accuracy `< 10^-7`.
pub fn exp_neg_wad(u_wad: u128) -> u64 {
    if u_wad == 0 {
        return WAD;
    }
    // e^-21 < 10^-9 -> strictly 0 in WAD.
    if u_wad >= 21u128.wrapping_mul(WAD_U128) {
        return 0;
    }
    let k = u_wad.wrapping_div(LN2_WAD);
    if k >= 31 {
        return 0;
    }
    let r = u_wad.wrapping_rem(LN2_WAD);
    // 7-term alternating Taylor on r in [0, ln(2) ~= 0.693147]:
    // exp(-r) ~= 1 - r + r^2/2 - r^3/6 + r^4/24 - r^5/120 + r^6/720 - r^7/5040
    let r2 = r.wrapping_mul(r).wrapping_div(WAD_U128);
    let r3 = r2.wrapping_mul(r).wrapping_div(WAD_U128);
    let r4 = r3.wrapping_mul(r).wrapping_div(WAD_U128);
    let r5 = r4.wrapping_mul(r).wrapping_div(WAD_U128);
    let r6 = r5.wrapping_mul(r).wrapping_div(WAD_U128);
    let r7 = r6.wrapping_mul(r).wrapping_div(WAD_U128);

    let pos = WAD_U128
        .wrapping_add(r2.wrapping_div(2))
        .wrapping_add(r4.wrapping_div(24))
        .wrapping_add(r6.wrapping_div(720));
    let neg = r
        .wrapping_add(r3.wrapping_div(6))
        .wrapping_add(r5.wrapping_div(120))
        .wrapping_add(r7.wrapping_div(5040));

    let exp_r = pos.saturating_sub(neg);
    (exp_r >> (k as u32)) as u64
}

/// Deterministic integer Standard Normal PDF `phi(z)` scaled by `WAD = 10^9`,
/// taking `z_wad = z * 10^9`.
pub fn normal_pdf_wad(z_wad: i128) -> u64 {
    let abs_z = z_wad.unsigned_abs();
    // |z| >= 6.5 => z^2 / 2 > 21 => phi(z) = 0 in WAD.
    if abs_z >= 6_500_000_000 {
        return 0;
    }
    let z2_half = abs_z
        .wrapping_mul(abs_z)
        .wrapping_div(WAD_U128.wrapping_mul(2));
    let e = exp_neg_wad(z2_half) as u128;
    e.wrapping_mul(INV_SQRT_2PI_WAD).wrapping_div(WAD_U128) as u64
}

/// Deterministic integer Standard Normal CDF `Phi(z)` scaled by `WAD = 10^9`,
/// taking `z_wad = z * 10^9`. Monotone over all `i128`, clamped to `[0, WAD]`.
pub fn normal_cdf_wad(z_wad: i128) -> u64 {
    if z_wad == 0 {
        return WAD / 2;
    }
    let is_neg = z_wad < 0;
    let abs_z = z_wad.unsigned_abs();
    if abs_z >= 6_500_000_000 {
        return if is_neg { 0 } else { WAD };
    }
    // t = WAD^2 / (WAD + p * |z| / WAD)
    let pz = abs_z.wrapping_mul(AS_P).wrapping_div(WAD_U128);
    let denom = WAD_U128.wrapping_add(pz);
    let t = (WAD_U128.wrapping_mul(WAD_U128)).wrapping_div(denom) as i128;

    // Horner evaluation in WAD: poly = t*(b1 + t*(b2 + t*(b3 + t*(b4 + t*b5))))
    let mut acc = AS_B5;
    acc = AS_B4.wrapping_add(acc.wrapping_mul(t) / WAD_I128);
    acc = AS_B3.wrapping_add(acc.wrapping_mul(t) / WAD_I128);
    acc = AS_B2.wrapping_add(acc.wrapping_mul(t) / WAD_I128);
    acc = AS_B1.wrapping_add(acc.wrapping_mul(t) / WAD_I128);
    let poly = acc.wrapping_mul(t) / WAD_I128;

    let pdf = normal_pdf_wad(abs_z as i128) as i128;
    let tail = (pdf.wrapping_mul(poly) / WAD_I128).clamp(0, WAD_I128 / 2) as u64;
    let phi_pos = WAD.saturating_sub(tail);
    if is_neg {
        WAD.saturating_sub(phi_pos)
    } else {
        phi_pos
    }
}

/// Dynamic Paradigm `pm-AMM` liquidity `L(t) = max(L_min, floor(L_0 * sqrt(max(1, T - t) / T_0)))`.
pub fn dynamic_pm_amm_liquidity(
    l0: u64,
    remaining_secs: u64,
    initial_span_secs: u64,
    l_min: u64,
) -> MathResult<u64> {
    if l0 == 0 {
        return Err(MathError::InvalidInput);
    }
    let span = initial_span_secs.max(1) as u128;
    let rem = remaining_secs.clamp(1, span as u64) as u128;
    // Scale ratio by 10^12 so sqrt has 10^6 precision.
    const SCALE_12: u128 = 1_000_000_000_000;
    const SCALE_6: u128 = 1_000_000;
    let ratio_12 = rem.wrapping_mul(SCALE_12).wrapping_div(span);
    let sqrt_6 = isqrt_u128(ratio_12);
    let l_t = (l0 as u128)
        .wrapping_mul(sqrt_6)
        .wrapping_div(SCALE_6) as u64;
    Ok(l_t.max(l_min.min(l0)).max(1))
}

/// Paradigm Gaussian `pm-AMM` invariant value scaled by `WAD`:
/// `F_wad(x, y; L) = (y - x) * Phi((y - x)/L) + L * phi((y - x)/L) - y * WAD`.
/// Notice:
/// - `dF/dx = -Phi(z) < 0`
/// - `dF/dy = -(1 - Phi(z)) < 0`
/// - `F(x - k, y - k; L) = F(x, y; L) + k * WAD` (exact linear shift along complete-set axis!).
pub fn gaussian_pm_amm_invariant_wad(x: u64, y: u64, liquidity_l: u64) -> MathResult<i128> {
    if liquidity_l == 0 {
        return Err(MathError::InvalidInput);
    }
    let diff: i128 = (y as i128).wrapping_sub(x as i128);
    let l = liquidity_l as i128;
    let z_wad = diff
        .checked_mul(WAD_I128)
        .ok_or(MathError::Overflow)?
        / l;
    let cdf = normal_cdf_wad(z_wad) as i128;
    let pdf = normal_pdf_wad(z_wad) as i128;
    let term1 = diff.checked_mul(cdf).ok_or(MathError::Overflow)?;
    let term2 = l.checked_mul(pdf).ok_or(MathError::Overflow)?;
    let term3 = (y as i128)
        .checked_mul(WAD_I128)
        .ok_or(MathError::Overflow)?;
    term1
        .checked_add(term2)
        .and_then(|v| v.checked_sub(term3))
        .ok_or(MathError::Overflow)
}

/// Spot implied probability of PASS (`x = r_pass`, `y = r_fail`) in WAD (`[0, 10^9]`):
/// `P_PASS = Phi((r_fail - r_pass) / L)`.
pub fn gaussian_pm_amm_prob_pass_wad(
    r_pass: u64,
    r_fail: u64,
    liquidity_l: u64,
) -> MathResult<u64> {
    if liquidity_l == 0 {
        return Err(MathError::InvalidInput);
    }
    let diff = (r_fail as i128).wrapping_sub(r_pass as i128);
    let z_wad = diff
        .checked_mul(WAD_I128)
        .ok_or(MathError::Overflow)?
        / (liquidity_l as i128);
    Ok(normal_cdf_wad(z_wad))
}

/// CPMM spot implied probability of PASS in WAD: `floor(r_fail * 10^9 / (r_pass + r_fail))`.
pub fn cpmm_prob_pass_wad(r_pass: u64, r_fail: u64) -> MathResult<u64> {
    let denom = (r_pass as u128)
        .checked_add(r_fail as u128)
        .ok_or(MathError::Overflow)?;
    if denom == 0 {
        return Err(MathError::InsufficientLiquidity);
    }
    Ok(mul_div_floor_u128(r_fail as u128, WAD_U128, denom)? as u64)
}

/// Solvent CPMM split+swap outcome buy (`amm_curve = 1`).
/// Locks `pairs = floor(collateral_in / unit_collateral)` complete sets, swaps the unwanted side
/// against `(r_target, r_other)` with fee `fee_bps`, and returns `pairs + swap_out` target tokens.
pub fn cpmm_buy_outcome(
    collateral_in: u64,
    unit_collateral: u64,
    r_target: u64,
    r_other: u64,
    fee_bps: u16,
) -> MathResult<PmAmmBuyQuote> {
    if unit_collateral == 0 || fee_bps as u64 >= BPS {
        return Err(MathError::InvalidInput);
    }
    if r_target == 0 || r_other == 0 {
        return Err(MathError::InsufficientLiquidity);
    }
    let pairs = collateral_in.wrapping_div(unit_collateral);
    if pairs == 0 {
        return Err(MathError::InvalidInput);
    }
    let fee_tokens = mul_div_ceil_u64(pairs, fee_bps as u64, BPS)?;
    let d_eff = pairs.checked_sub(fee_tokens).ok_or(MathError::Underflow)?;
    let denom = (r_other as u128)
        .checked_add(d_eff as u128)
        .ok_or(MathError::Overflow)?;
    let swap_out_u128 = mul_div_floor_u128(r_target as u128, d_eff as u128, denom)?;
    let swap_out = u64::try_from(swap_out_u128).map_err(|_| MathError::Overflow)?;
    let total_outcome_out = pairs.checked_add(swap_out).ok_or(MathError::Overflow)?;
    let new_r_target = r_target
        .checked_sub(swap_out)
        .ok_or(MathError::Underflow)?;
    let new_r_other = r_other.checked_add(pairs).ok_or(MathError::Overflow)?;

    Ok(PmAmmBuyQuote {
        pairs_minted: pairs,
        swap_out,
        total_outcome_out,
        fee_tokens,
        new_r_target,
        new_r_other,
    })
}

/// Solvent CPMM outcome sell (`amm_curve = 1`): swaps part of `outcome_in` into `r_in` to pull
/// `k` of `r_other`, merges `k` complete pairs, and releases `k * unit_collateral`.
pub fn cpmm_sell_outcome(
    outcome_in: u64,
    unit_collateral: u64,
    r_in: u64,
    r_other: u64,
    fee_bps: u16,
) -> MathResult<PmAmmSellQuote> {
    if outcome_in == 0 || unit_collateral == 0 || fee_bps as u64 >= BPS {
        return Err(MathError::InvalidInput);
    }
    if r_in == 0 || r_other == 0 {
        return Err(MathError::InsufficientLiquidity);
    }
    let fee_tokens = mul_div_ceil_u64(outcome_in, fee_bps as u64, BPS)?;
    let d_eff = outcome_in
        .checked_sub(fee_tokens)
        .ok_or(MathError::Underflow)?;
    if d_eff == 0 {
        return Ok(PmAmmSellQuote {
            pairs_merged: 0,
            collateral_out: 0,
            fee_tokens,
            new_r_in: r_in.checked_add(outcome_in).ok_or(MathError::Overflow)?,
            new_r_other: r_other,
        });
    }
    // Solve k^2 - B*k + C >= 0 where B = r_in + r_other + d_eff, C = d_eff * r_other:
    // k = floor((B - ceil(sqrt(B^2 - 4*C))) / 2) so invariant k_pool >= r_in * r_other holds strictly.
    let b = (r_in as u128)
        .checked_add(r_other as u128)
        .and_then(|v| v.checked_add(d_eff as u128))
        .ok_or(MathError::Overflow)?;
    let c = (d_eff as u128)
        .checked_mul(r_other as u128)
        .ok_or(MathError::Overflow)?;
    let b2 = b.checked_mul(b).ok_or(MathError::Overflow)?;
    let four_c = c.checked_mul(4).ok_or(MathError::Overflow)?;
    let disc = b2.checked_sub(four_c).ok_or(MathError::Underflow)?;
    let sqrt_floor = isqrt_u128(disc);
    let sqrt_ceil = if sqrt_floor.wrapping_mul(sqrt_floor) == disc {
        sqrt_floor
    } else {
        sqrt_floor.checked_add(1).ok_or(MathError::Overflow)?
    };
    let mut k = (b.saturating_sub(sqrt_ceil) / 2).min(r_other as u128).min(outcome_in as u128) as u64;

    // Guarantee exact non-decreasing CPMM invariant `(r_in + d_eff - k) * (r_other - k) >= r_in * r_other`.
    let k_orig = (r_in as u128).wrapping_mul(r_other as u128);
    while k > 0 {
        let lhs = ((r_in as u128).wrapping_add(d_eff as u128).wrapping_sub(k as u128))
            .wrapping_mul((r_other as u128).wrapping_sub(k as u128));
        if lhs >= k_orig {
            break;
        }
        k = k.wrapping_sub(1);
    }

    let collateral_out = mul_div_floor_u64(k, unit_collateral, 1)?;
    let new_r_in = r_in
        .checked_add(outcome_in)
        .and_then(|v| v.checked_sub(k))
        .ok_or(MathError::Overflow)?;
    let new_r_other = r_other.checked_sub(k).ok_or(MathError::Underflow)?;

    Ok(PmAmmSellQuote {
        pairs_merged: k,
        collateral_out,
        fee_tokens,
        new_r_in,
        new_r_other,
    })
}

/// Solvent Paradigm Gaussian `pm-AMM` split+swap outcome buy (`amm_curve = 2`).
/// Finds the exact largest integer `swap_out in [0, r_target]` preserving
/// `F(r_target - swap_out, r_other + d_eff; L(t)) <= F(r_target, r_other; L(t))`
/// via bracketed Newton-Raphson + binary refinement (rounds DOWN in favor of pool solvency).
pub fn gaussian_pm_amm_buy_outcome(
    collateral_in: u64,
    unit_collateral: u64,
    r_target: u64,
    r_other: u64,
    liquidity_l: u64,
    fee_bps: u16,
) -> MathResult<PmAmmBuyQuote> {
    if unit_collateral == 0 || liquidity_l == 0 || fee_bps as u64 >= BPS {
        return Err(MathError::InvalidInput);
    }
    if r_target == 0 || r_other == 0 {
        return Err(MathError::InsufficientLiquidity);
    }
    let pairs = collateral_in.wrapping_div(unit_collateral);
    if pairs == 0 {
        return Err(MathError::InvalidInput);
    }
    let fee_tokens = mul_div_ceil_u64(pairs, fee_bps as u64, BPS)?;
    let d_eff = pairs.checked_sub(fee_tokens).ok_or(MathError::Underflow)?;

    let f_init = gaussian_pm_amm_invariant_wad(r_target, r_other, liquidity_l)?;
    let y_new = r_other.checked_add(d_eff).ok_or(MathError::Overflow)?;

    // Bracketed search on `swap_out in [0, r_target]` since `F(r_target - s, y_new; L)` is strictly increasing in `s`.
    let mut lo: u64 = 0;
    let mut hi: u64 = r_target;

    // Fast check if even full reserve drain stays <= f_init.
    if gaussian_pm_amm_invariant_wad(0, y_new, liquidity_l)? <= f_init {
        lo = r_target;
    } else {
        // Hybrid Newton-bisection: up to 8 safeguarded Newton steps, then binary finish to exact integer floor.
        let mut iter = 0u8;
        while lo.wrapping_add(1) < hi && iter < 8 {
            iter = iter.wrapping_add(1);
            let mid = lo.wrapping_add(hi.wrapping_sub(lo) / 2);
            let x_mid = r_target.wrapping_sub(mid);
            let f_mid = gaussian_pm_amm_invariant_wad(x_mid, y_new, liquidity_l)?;
            if f_mid <= f_init {
                lo = mid;
                // Newton step upward using dF/ds = Phi((y_new - x_mid) / L).
                let diff = (y_new as i128).wrapping_sub(x_mid as i128);
                let z = diff.saturating_mul(WAD_I128) / (liquidity_l as i128);
                let slope = (normal_cdf_wad(z) as i128).max(1);
                let gap = f_init.wrapping_sub(f_mid);
                let step = (gap / slope) as u64;
                let cand = mid.saturating_add(step).min(hi.wrapping_sub(1));
                if cand > lo {
                    let f_cand =
                        gaussian_pm_amm_invariant_wad(r_target.wrapping_sub(cand), y_new, liquidity_l)?;
                    if f_cand <= f_init {
                        lo = cand;
                    } else {
                        hi = cand;
                    }
                }
            } else {
                hi = mid;
            }
        }
        // Exact integer binary refinement so `lo` is the exact floor root.
        while lo.wrapping_add(1) < hi {
            let mid = lo.wrapping_add(hi.wrapping_sub(lo) / 2);
            let f_mid =
                gaussian_pm_amm_invariant_wad(r_target.wrapping_sub(mid), y_new, liquidity_l)?;
            if f_mid <= f_init {
                lo = mid;
            } else {
                hi = mid;
            }
        }
    }

    let swap_out = lo;
    let total_outcome_out = pairs.checked_add(swap_out).ok_or(MathError::Overflow)?;
    let new_r_target = r_target
        .checked_sub(swap_out)
        .ok_or(MathError::Underflow)?;
    let new_r_other = r_other.checked_add(pairs).ok_or(MathError::Overflow)?;

    Ok(PmAmmBuyQuote {
        pairs_minted: pairs,
        swap_out,
        total_outcome_out,
        fee_tokens,
        new_r_target,
        new_r_other,
    })
}

/// Solvent Paradigm Gaussian `pm-AMM` outcome sell (`amm_curve = 2`).
/// Uses the exact closed-form complete-set translation identity:
/// `F(r_in + d_eff - k, r_other - k; L) = F(r_in + d_eff, r_other; L) + k * WAD`,
/// yielding exact `k = floor((F(r_in, r_other; L) - F(r_in + d_eff, r_other; L)) / WAD)`.
pub fn gaussian_pm_amm_sell_outcome(
    outcome_in: u64,
    unit_collateral: u64,
    r_in: u64,
    r_other: u64,
    liquidity_l: u64,
    fee_bps: u16,
) -> MathResult<PmAmmSellQuote> {
    if outcome_in == 0 || unit_collateral == 0 || liquidity_l == 0 || fee_bps as u64 >= BPS {
        return Err(MathError::InvalidInput);
    }
    if r_in == 0 || r_other == 0 {
        return Err(MathError::InsufficientLiquidity);
    }
    let fee_tokens = mul_div_ceil_u64(outcome_in, fee_bps as u64, BPS)?;
    let d_eff = outcome_in
        .checked_sub(fee_tokens)
        .ok_or(MathError::Underflow)?;

    let f_init = gaussian_pm_amm_invariant_wad(r_in, r_other, liquidity_l)?;
    let x_after_in = r_in.checked_add(d_eff).ok_or(MathError::Overflow)?;
    let f_after_in = gaussian_pm_amm_invariant_wad(x_after_in, r_other, liquidity_l)?;

    let delta_f = f_init.saturating_sub(f_after_in);
    let k = if delta_f <= 0 {
        0u64
    } else {
        ((delta_f / WAD_I128) as u64)
            .min(r_other)
            .min(outcome_in)
    };

    let collateral_out = mul_div_floor_u64(k, unit_collateral, 1)?;
    let new_r_in = r_in
        .checked_add(outcome_in)
        .and_then(|v| v.checked_sub(k))
        .ok_or(MathError::Overflow)?;
    let new_r_other = r_other.checked_sub(k).ok_or(MathError::Underflow)?;

    Ok(PmAmmSellQuote {
        pairs_merged: k,
        collateral_out,
        fee_tokens,
        new_r_in,
        new_r_other,
    })
}
