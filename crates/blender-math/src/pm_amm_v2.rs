//! Gaussian `pm-AMM` v2 helpers (design doc build items 2, 3 and 4):
//!
//! * exact-price seeding: reserves with `y - x = L * Phi^-1(p)`, so the pool opens at `p`
//!   (the v1 seed used the CPMM ratio: a requested 0.62 opened at 0.651);
//! * constant-price liquidity scaling: reserves follow `L(t)` so time alone never moves the
//!   price; the released tokens stay in the vaults as LP-owned inventory;
//! * in-kind LP shares: deposits and withdrawals are pro rata on the LP-owned PASS and FAIL
//!   inventory, so no price oracle is needed and a manipulated pool price cannot dilute LPs;
//! * outcome-for-outcome swaps (`PASS <-> FAIL`) with the fee kept outside the reserves.
//!
//! All integer, `no_std`, rounding in favour of the pool. Prices are WAD (`10^9`).

use crate::pm_amm::{
    gaussian_pm_amm_invariant_wad, gaussian_pm_amm_prob_pass_wad, normal_cdf_wad, normal_pdf_wad,
};
use crate::u256::{mul_div_ceil_u128, mul_div_ceil_u64, mul_div_floor_u128};
use crate::{MathError, MathResult, BPS, WAD, WAD_U128};

const WAD_I128: i128 = WAD as i128;
/// `|z| >= 6.5` saturates `normal_cdf_wad`.
pub const Z_LIMIT_WAD: i128 = 6_500_000_000;
/// `L(t)` never falls below `L0 / 10` (same floor as v1).
pub const DECAY_FLOOR_DIVISOR: u64 = 10;

/// Inverse of [`normal_cdf_wad`] by bisection on the program's own CDF, so that the price
/// the program reports for the seeded reserves is the requested one to within one WAD step
/// plus integer reserve rounding. About 34 CDF evaluations.
pub fn normal_inv_cdf_wad(p_wad: u64) -> MathResult<i128> {
    if p_wad == 0 || p_wad >= WAD {
        return Err(MathError::InvalidInput);
    }
    if p_wad == WAD / 2 {
        return Ok(0);
    }
    let (mut lo, mut hi) = (-Z_LIMIT_WAD, Z_LIMIT_WAD);
    // Invariant: cdf(lo) < p <= cdf(hi).
    while hi - lo > 1 {
        let mid = lo + (hi - lo) / 2;
        if normal_cdf_wad(mid) < p_wad {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let d_lo = p_wad - normal_cdf_wad(lo);
    let d_hi = normal_cdf_wad(hi) - p_wad;
    Ok(if d_lo < d_hi { lo } else { hi })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GaussianSeed {
    pub r_pass: u64,
    pub r_fail: u64,
    pub liquidity_l: u64,
}

/// Reserves for a fresh Gaussian pool holding `pairs` PASS and `pairs` FAIL that opens at
/// `prob_pass_bps`: `y - x = L * Phi^-1(p)`, the long side keeps all `pairs`, the short side
/// `pairs - round(L |z|)`. `L = pairs` (the v1 convention `L0 = pairs`) whenever that keeps the
/// pool on or above the zero-invariant curve (`|z| Phi(|z|) + phi(z) <= 1`, i.e. about
/// `0.184 <= p <= 0.816`); beyond that `L = pairs / (|z| Phi(|z|) + phi(z))`, which puts the
/// pool exactly on `F = 0`, so the whole price range stays reachable and the short side never
/// collapses to a token or two.
pub fn gaussian_seed_reserves(pairs: u64, prob_pass_bps: u16) -> MathResult<GaussianSeed> {
    if pairs < 2 || prob_pass_bps == 0 || prob_pass_bps as u64 >= BPS {
        return Err(MathError::InvalidInput);
    }
    let p_wad = (prob_pass_bps as u64) * (WAD / BPS);
    let z = normal_inv_cdf_wad(p_wad)?;
    if z == 0 {
        return Ok(GaussianSeed {
            r_pass: pairs,
            r_fail: pairs,
            liquidity_l: pairs,
        });
    }
    let a = z.unsigned_abs();
    let n = pairs as u128;
    // g = |z| Phi(|z|) + phi(z), WAD.
    let g = a * normal_cdf_wad(a as i128) as u128 / WAD_U128 + normal_pdf_wad(z) as u128;
    let l = if g <= WAD_U128 { n } else { n * WAD_U128 / g };
    if l == 0 {
        return Err(MathError::InsufficientLiquidity);
    }
    let d = ((l * a + WAD_U128 / 2) / WAD_U128).min(n - 1);
    let short = (n - d) as u64;
    let (r_pass, r_fail) = if z > 0 { (short, pairs) } else { (pairs, short) };
    Ok(GaussianSeed {
        r_pass,
        r_fail,
        liquidity_l: l as u64,
    })
}

/// `L(t)` target for v2 pools: `max(L0 / 10, L0 * sqrt(remaining / span))`, never above `L0`.
pub fn decayed_liquidity(l0: u64, remaining_secs: u64, span_secs: u64) -> MathResult<u64> {
    crate::pm_amm::dynamic_pm_amm_liquidity(
        l0,
        remaining_secs,
        span_secs,
        (l0 / DECAY_FLOOR_DIVISOR).max(1),
    )
}

/// Scales `(x, y)` from liquidity `l_cur` to `l_new` at constant `z = (y - x) / L` (floors,
/// so reserves only shrink and stay covered by the vaults).
pub fn scale_reserves(r_pass: u64, r_fail: u64, l_cur: u64, l_new: u64) -> MathResult<(u64, u64)> {
    if l_cur == 0 {
        return Err(MathError::InvalidInput);
    }
    if l_new >= l_cur {
        return Ok((r_pass, r_fail));
    }
    let x = mul_div_floor_u128(r_pass as u128, l_new as u128, l_cur as u128)? as u64;
    let y = mul_div_floor_u128(r_fail as u128, l_new as u128, l_cur as u128)? as u64;
    Ok((x, y))
}

/// Largest `out` in `[0, r_target]` with `F(r_target - out, y_new; L) <= f_init`
/// (bracketed Newton plus bisection, rounding toward the pool; same search as the v1 buy).
/// `F` is symmetric in its two reserves, so either side may be the target.
pub(crate) fn gaussian_max_out(
    r_target: u64,
    y_new: u64,
    liquidity_l: u64,
    f_init: i128,
) -> MathResult<u64> {
    let mut lo: u64 = 0;
    let mut hi: u64 = r_target;
    if gaussian_pm_amm_invariant_wad(0, y_new, liquidity_l)? <= f_init {
        return Ok(r_target);
    }
    let mut iter = 0u8;
    while lo.wrapping_add(1) < hi && iter < 8 {
        iter = iter.wrapping_add(1);
        let mid = lo.wrapping_add(hi.wrapping_sub(lo) / 2);
        let x_mid = r_target.wrapping_sub(mid);
        let f_mid = gaussian_pm_amm_invariant_wad(x_mid, y_new, liquidity_l)?;
        if f_mid <= f_init {
            lo = mid;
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
    while lo.wrapping_add(1) < hi {
        let mid = lo.wrapping_add(hi.wrapping_sub(lo) / 2);
        let f_mid = gaussian_pm_amm_invariant_wad(r_target.wrapping_sub(mid), y_new, liquidity_l)?;
        if f_mid <= f_init {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    Ok(lo)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SwapQuote {
    pub amount_out: u64,
    pub fee_tokens: u64,
    pub new_r_in: u64,
    pub new_r_out: u64,
}

/// Exact-in outcome swap: `amount_in` of one outcome in, the other out. `fee_tokens =
/// ceil(amount_in * fee_bps / 1e4)` stays in the vault outside the reserves; only
/// `amount_in - fee_tokens` enters the curve.
pub fn gaussian_pm_amm_swap_exact_in(
    amount_in: u64,
    r_in: u64,
    r_out: u64,
    liquidity_l: u64,
    fee_bps: u16,
) -> MathResult<SwapQuote> {
    if amount_in == 0 || liquidity_l == 0 || fee_bps as u64 >= BPS {
        return Err(MathError::InvalidInput);
    }
    if r_in == 0 || r_out == 0 {
        return Err(MathError::InsufficientLiquidity);
    }
    let fee_tokens = mul_div_ceil_u64(amount_in, fee_bps as u64, BPS)?;
    let d_eff = amount_in.checked_sub(fee_tokens).ok_or(MathError::Underflow)?;
    let f_init = gaussian_pm_amm_invariant_wad(r_out, r_in, liquidity_l)?;
    let y_new = r_in.checked_add(d_eff).ok_or(MathError::Overflow)?;
    let out = gaussian_max_out(r_out, y_new, liquidity_l, f_init)?;
    Ok(SwapQuote {
        amount_out: out,
        fee_tokens,
        new_r_in: y_new,
        new_r_out: r_out - out,
    })
}

/// Pool PASS price after a hypothetical swap (WAD), for slippage checks and tests.
pub fn price_after_swap_wad(
    pass_in: bool,
    q: &SwapQuote,
    liquidity_l: u64,
) -> MathResult<u64> {
    let (x, y) = if pass_in {
        (q.new_r_in, q.new_r_out)
    } else {
        (q.new_r_out, q.new_r_in)
    };
    gaussian_pm_amm_prob_pass_wad(x, y, liquidity_l)
}

/// For a holder of `amount` of one outcome who wants collateral: the split `(swap_in, pairs)`
/// that maximises complete pairs, i.e. swap `swap_in` for the other side and merge `pairs`.
/// Off-chain engines use it to build `swap_v2 + merge` bundles.
pub fn gaussian_sell_for_pairs(
    amount: u64,
    r_in: u64,
    r_out: u64,
    liquidity_l: u64,
    fee_bps: u16,
) -> MathResult<(u64, u64)> {
    let (mut lo, mut hi) = (1u64, amount);
    let mut best = (0u64, 0u64);
    // pairs(s) = min(out(s), amount - s): out increasing, amount - s decreasing.
    while lo <= hi {
        let mid = lo + (hi - lo) / 2;
        let out = gaussian_pm_amm_swap_exact_in(mid, r_in, r_out, liquidity_l, fee_bps)?.amount_out;
        let keep = amount - mid;
        let pairs = out.min(keep);
        if pairs > best.1 {
            best = (mid, pairs);
        }
        if out < keep {
            lo = mid + 1;
        } else {
            if mid == 0 {
                break;
            }
            hi = mid - 1;
        }
    }
    Ok(best)
}

// ------------------------------------------------------------------- LP shares ----

/// In-kind deposit against LP-owned inventory `(vp, vf)` with `supply` shares outstanding:
/// `shares = min(floor(S * max_pass / vp), floor(S * max_fail / vf))`, pulled amounts round up.
/// Returns `(shares, pass_in, fail_in)`.
pub fn lp_deposit_in_kind(
    vp: u64,
    vf: u64,
    supply: u64,
    max_pass: u64,
    max_fail: u64,
) -> MathResult<(u64, u64, u64)> {
    if supply == 0 || vp == 0 || vf == 0 {
        return Err(MathError::InsufficientLiquidity);
    }
    let s_p = mul_div_floor_u128(supply as u128, max_pass as u128, vp as u128)?;
    let s_f = mul_div_floor_u128(supply as u128, max_fail as u128, vf as u128)?;
    let shares = u64::try_from(s_p.min(s_f)).map_err(|_| MathError::Overflow)?;
    if shares == 0 {
        return Err(MathError::InvalidInput);
    }
    let dp = mul_div_ceil_u128(vp as u128, shares as u128, supply as u128)? as u64;
    let df = mul_div_ceil_u128(vf as u128, shares as u128, supply as u128)? as u64;
    Ok((shares, dp, df))
}

/// In-kind withdrawal: `floor(v * shares / supply)` of each side.
pub fn lp_withdraw_in_kind(vp: u64, vf: u64, supply: u64, shares: u64) -> MathResult<(u64, u64)> {
    if supply == 0 || shares == 0 || shares > supply {
        return Err(MathError::InvalidInput);
    }
    let p = mul_div_floor_u128(vp as u128, shares as u128, supply as u128)? as u64;
    let f = mul_div_floor_u128(vf as u128, shares as u128, supply as u128)? as u64;
    Ok((p, f))
}

/// `v + floor(v * num / den)`: grows reserves and liquidity with a deposit at constant price.
pub fn grow_pro_rata(v: u64, num: u64, den: u64) -> MathResult<u64> {
    let add = mul_div_floor_u128(v as u128, num as u128, den as u128)?;
    u64::try_from(v as u128 + add).map_err(|_| MathError::Overflow)
}

/// `floor(v * (den - num) / den)`: shrinks reserves and liquidity with a withdrawal.
pub fn shrink_pro_rata(v: u64, num: u64, den: u64) -> MathResult<u64> {
    if num > den || den == 0 {
        return Err(MathError::InvalidInput);
    }
    Ok(mul_div_floor_u128(v as u128, (den - num) as u128, den as u128)? as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn price_bps_f(x: u64, y: u64, l: u64) -> f64 {
        gaussian_pm_amm_prob_pass_wad(x, y, l).unwrap() as f64 / 1e5
    }

    #[test]
    fn inverse_cdf_round_trips() {
        for bps in [50u64, 500, 1_587, 3_000, 5_000, 6_200, 7_500, 9_500, 9_950] {
            let p = bps * 100_000;
            let z = normal_inv_cdf_wad(p).unwrap();
            let back = normal_cdf_wad(z);
            assert!((back as i128 - p as i128).abs() <= 2, "bps {bps}: {back} vs {p}");
        }
        // 0.62 -> z ~ 0.30548
        let z = normal_inv_cdf_wad(620_000_000).unwrap();
        assert!((z - 305_480_000).abs() < 200_000, "{z}");
        assert!(normal_inv_cdf_wad(0).is_err() && normal_inv_cdf_wad(WAD).is_err());
    }

    #[test]
    fn seed_opens_at_target_price() {
        for &pairs in &[1_000u64, 10_000, 250_000, 10_000_000_000] {
            for &bps in &[500u16, 1_000, 2_500, 3_800, 5_000, 5_500, 6_200, 7_500, 9_000, 9_500] {
                let s = gaussian_seed_reserves(pairs, bps).unwrap();
                assert!(s.r_pass <= pairs && s.r_fail <= pairs && s.r_pass >= 1 && s.r_fail >= 1);
                let got = price_bps_f(s.r_pass, s.r_fail, s.liquidity_l);
                // |dp| <= phi / L + CDF step: under 1 bp for L >= 1000 here.
                let tol = 0.5 + 4_000.0 / s.liquidity_l as f64;
                assert!((got - bps as f64).abs() <= tol, "pairs {pairs} bps {bps}: opened at {got}");
                if (2_000..=8_000).contains(&bps) {
                    assert_eq!(s.liquidity_l, pairs, "L0 = pairs when it fits");
                } else {
                    // on the zero-invariant curve: the short side keeps real inventory
                    let short = s.r_pass.min(s.r_fail);
                    assert!(short * 100 >= pairs, "pairs {pairs} bps {bps}: short side {short}");
                    let f = gaussian_pm_amm_invariant_wad(s.r_pass, s.r_fail, s.liquidity_l).unwrap();
                    assert!(f.unsigned_abs() <= 2 * WAD_U128 + s.liquidity_l as u128 * 10, "F = {f}");
                }
            }
        }
        // the v1 calibration opened 0.62 at 0.651; v2 opens at 0.6200
        let s = gaussian_seed_reserves(10_000, 6_200).unwrap();
        assert_eq!((s.r_pass, s.r_fail, s.liquidity_l), (6_945, 10_000, 10_000));
        let got = price_bps_f(s.r_pass, s.r_fail, s.liquidity_l);
        assert!((got - 6_200.0).abs() < 1.0, "{got}");
    }

    #[test]
    fn scaling_keeps_price() {
        let s = gaussian_seed_reserves(10_000, 6_200).unwrap();
        let p0 = price_bps_f(s.r_pass, s.r_fail, s.liquidity_l);
        let mut l = s.liquidity_l;
        let (mut x, mut y) = (s.r_pass, s.r_fail);
        for rem_h in [23u64, 12, 6, 1] {
            let l_new = decayed_liquidity(10_000, rem_h * 3600, 24 * 3600).unwrap();
            let (x2, y2) = scale_reserves(x, y, l, l_new).unwrap();
            assert!(x2 <= x && y2 <= y);
            x = x2;
            y = y2;
            l = l_new;
            let p = price_bps_f(x, y, l);
            assert!((p - p0).abs() < 3.0, "rem {rem_h}h: {p} vs {p0} (L {l})");
        }
        // without scaling the v1 price drifts toward 1 as L shrinks
        let drift = price_bps_f(s.r_pass, s.r_fail, l);
        assert!(drift > 7_000.0, "{drift}");
    }

    #[test]
    fn swap_is_symmetric_and_pool_favoured() {
        let s = gaussian_seed_reserves(10_000, 5_000).unwrap();
        let a = gaussian_pm_amm_swap_exact_in(100, s.r_fail, s.r_pass, s.liquidity_l, 0).unwrap();
        let b = gaussian_pm_amm_swap_exact_in(100, s.r_pass, s.r_fail, s.liquidity_l, 0).unwrap();
        assert_eq!(a.amount_out, b.amount_out);
        // at p = 0.5 one FAIL buys a bit less than one PASS
        assert!(a.amount_out < 100 && a.amount_out > 95, "{}", a.amount_out);
        // invariant never decreases (pool solvency)
        let f0 = gaussian_pm_amm_invariant_wad(s.r_pass, s.r_fail, s.liquidity_l).unwrap();
        let f1 = gaussian_pm_amm_invariant_wad(a.new_r_out, a.new_r_in, s.liquidity_l).unwrap();
        assert!(f1 <= f0);
        // fees: kept outside reserves
        let c = gaussian_pm_amm_swap_exact_in(1_000, s.r_fail, s.r_pass, s.liquidity_l, 200).unwrap();
        assert_eq!(c.fee_tokens, 20);
        assert_eq!(c.new_r_in, s.r_fail + 980);
        // round trip loses value
        let back = gaussian_pm_amm_swap_exact_in(c.amount_out, c.new_r_out, c.new_r_in, s.liquidity_l, 200).unwrap();
        assert!(back.amount_out < 1_000);
    }

    #[test]
    fn sell_for_pairs_balances_both_legs() {
        let s = gaussian_seed_reserves(100_000, 6_200).unwrap();
        let (swap_in, pairs) = gaussian_sell_for_pairs(1_000, s.r_pass, s.r_fail, s.liquidity_l, 100).unwrap();
        let q = gaussian_pm_amm_swap_exact_in(swap_in, s.r_pass, s.r_fail, s.liquidity_l, 100).unwrap();
        assert!(q.amount_out >= pairs && 1_000 - swap_in >= pairs);
        // value received ~ p * amount minus fee and impact
        assert!(pairs > 600 && pairs < 625, "{pairs}");
    }

    #[test]
    fn lp_in_kind_round_trip_never_profits() {
        let (vp, vf, supply) = (7_000u64, 10_000u64, 10_000u64);
        let (sh, dp, df) = lp_deposit_in_kind(vp, vf, supply, 701, 10_000).unwrap();
        assert_eq!(sh, 1_001);
        assert!(dp <= 701 && df <= 10_000);
        let (op, of) = lp_withdraw_in_kind(vp + dp, vf + df, supply + sh, sh).unwrap();
        assert!(op <= dp && of <= df);
        assert!(lp_deposit_in_kind(vp, vf, supply, 0, 5).is_err());
        assert!(lp_withdraw_in_kind(vp, vf, supply, supply + 1).is_err());
        assert_eq!(shrink_pro_rata(1_000, 250, 1_000).unwrap(), 750);
        assert_eq!(grow_pro_rata(1_000, 1, 3).unwrap(), 1_333);
    }

    /// Speed-bump economics on the real curve (the LiteSVM version needs the SBF build):
    /// fair value jumps 0.62 -> 0.70 at slot s, the taker sees it at s, the quoter re-centers
    /// at s + D. A committed order executes at s + d against the state of that slot.
    #[test]
    fn informed_taker_edge_vanishes_when_bump_covers_latency() {
        let s = gaussian_seed_reserves(100_000, 6_200).unwrap();
        let (fee, fair) = (100u16, 0.70f64);
        let pnl = |x: u64, y: u64, fail_in: u64| -> f64 {
            let q = gaussian_pm_amm_swap_exact_in(fail_in, y, x, s.liquidity_l, fee).unwrap();
            q.amount_out as f64 * fair - fail_in as f64 * (1.0 - fair)
        };
        // quoter re-centering: sell FAIL until the pool shows 0.70
        let (mut lo, mut hi) = (1u64, 200_000u64);
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            let q = gaussian_pm_amm_swap_exact_in(mid, s.r_fail, s.r_pass, s.liquidity_l, fee).unwrap();
            if price_after_swap_wad(false, &q, s.liquidity_l).unwrap() < 700_000_000 {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        let rq = gaussian_pm_amm_swap_exact_in(lo, s.r_fail, s.r_pass, s.liquidity_l, fee).unwrap();
        let (x_after, y_after) = (rq.new_r_out, rq.new_r_in);
        for d in 0u64..=4 {
            for latency in 1u64..=3 {
                // execution sees the requote iff it lands no earlier than the requote
                let (x, y) = if d >= latency { (x_after, y_after) } else { (s.r_pass, s.r_fail) };
                let edge = pnl(x, y, 2_000);
                if d >= latency {
                    assert!(edge <= 0.0, "d {d} D {latency}: {edge}");
                } else {
                    assert!(edge > 100.0, "d {d} D {latency}: stale quote should pay {edge}");
                }
            }
        }
    }
}

