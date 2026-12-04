// Gaussian pm-AMM math of blender_binary, ported from crates/blender-math (pm_amm.rs,
// pm_amm_v2.rs, u256.rs) to BigInt with the same integer steps: truncating division, the same
// rounding direction everywhere, and Rust's `as u64` truncation emulated where the crate uses it.
// Errors carry the crate's MathError variant name. Every function is checked against vectors the
// Rust crate printed (test/fixtures/rust_vectors.json). Prices are WAD = 1e9.

export const WAD = 1_000_000_000n;
export const BPS = 10_000n;
const U64_MAX = (1n << 64n) - 1n;
const U128_MAX = (1n << 128n) - 1n;
const I128_MIN = -(1n << 127n);
const I128_MAX = (1n << 127n) - 1n;
const LN2_WAD = 693_147_181n;
const INV_SQRT_2PI_WAD = 398_942_280n;
/** `|z| >= 6.5` saturates the CDF (pm_amm_v2.rs Z_LIMIT_WAD). */
export const Z_LIMIT_WAD = 6_500_000_000n;
/** `L(t)` never falls below `L0 / 10`. */
export const DECAY_FLOOR_DIVISOR = 10n;
// Abramowitz and Stegun 7.1.26, scaled by 1e9
const AS_P = 231_641_900n;
const AS_B1 = 319_381_530n;
const AS_B2 = -356_563_782n;
const AS_B3 = 1_781_477_937n;
const AS_B4 = -1_821_255_978n;
const AS_B5 = 1_330_274_429n;

export type MathErrorKind =
  | 'DivisionByZero' | 'Overflow' | 'Underflow' | 'InvalidInput' | 'InvalidRange' | 'InvalidPriceSum' | 'InsufficientLiquidity'
  | 'InsufficientBalance' | 'SolvencyViolation';

/** blender-math `MathError`, by variant name. */
export class MathError extends Error {
  override readonly name = 'MathError';
  constructor(readonly kind: MathErrorKind) {
    super(`blender-math: ${kind}`);
  }
}

const abs = (v: bigint): bigint => (v < 0n ? -v : v);
const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const max = (a: bigint, b: bigint): bigint => (a > b ? a : b);
/** Rust `x as u64` (low 64 bits). */
const asU64 = (v: bigint): bigint => BigInt.asUintN(64, v);
const checkedU64 = (v: bigint): bigint => {
  if (v < 0n || v > U64_MAX) throw new MathError('Overflow');
  return v;
};
const checkedI128 = (v: bigint): bigint => {
  if (v < I128_MIN || v > I128_MAX) throw new MathError('Overflow');
  return v;
};
const requireU64 = (v: bigint, what: string): void => {
  if (v < 0n || v > U64_MAX) throw new RangeError(`${what} must be a u64, got ${v}`);
};

// ------------------------------------------------------------------------------- u256.rs

/** `floor(a * b / denom)` (u128 inputs, 256-bit product). */
export function mulDivFloor(a: bigint, b: bigint, denom: bigint): bigint {
  if (denom === 0n) throw new MathError('DivisionByZero');
  if (a === 0n || b === 0n) return 0n;
  const q = (a * b) / denom;
  if (q > U128_MAX) throw new MathError('Overflow');
  return q;
}

/** `ceil(a * b / denom)` (u128 inputs, 256-bit product). */
export function mulDivCeil(a: bigint, b: bigint, denom: bigint): bigint {
  if (denom === 0n) throw new MathError('DivisionByZero');
  if (a === 0n || b === 0n) return 0n;
  const p = a * b;
  const q = p / denom + (p % denom === 0n ? 0n : 1n);
  if (q > U128_MAX) throw new MathError('Overflow');
  return q;
}

/** `mul_div_ceil_u64`: u64 result or Overflow. */
export const mulDivCeilU64 = (a: bigint, b: bigint, denom: bigint): bigint => checkedU64(mulDivCeil(a, b, denom));
/** `mul_div_floor_u64`: u64 result or Overflow. */
export const mulDivFloorU64 = (a: bigint, b: bigint, denom: bigint): bigint => {
  if (denom === 0n) throw new MathError('DivisionByZero');
  return checkedU64((a * b) / denom);
};

/** Exact `floor(sqrt(n))`. */
export function isqrt(n: bigint): bigint {
  if (n < 0n) throw new MathError('InvalidInput');
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

// ------------------------------------------------------------------------------ pm_amm.rs

/** `exp(-u)` with `u >= 0` scaled by 1e9; result in `[0, 1e9]`. */
export function expNegWad(u: bigint): bigint {
  if (u === 0n) return WAD;
  if (u >= 21n * WAD) return 0n;
  const k = u / LN2_WAD;
  if (k >= 31n) return 0n;
  const r = u % LN2_WAD;
  const r2 = (r * r) / WAD;
  const r3 = (r2 * r) / WAD;
  const r4 = (r3 * r) / WAD;
  const r5 = (r4 * r) / WAD;
  const r6 = (r5 * r) / WAD;
  const r7 = (r6 * r) / WAD;
  const pos = WAD + r2 / 2n + r4 / 24n + r6 / 720n;
  const neg = r + r3 / 6n + r5 / 120n + r7 / 5040n;
  const e = pos > neg ? pos - neg : 0n;
  return asU64(e >> k);
}

/** Standard normal pdf `phi(z)`, z and result scaled by 1e9. */
export function normalPdfWad(z: bigint): bigint {
  const a = abs(z);
  if (a >= Z_LIMIT_WAD) return 0n;
  return asU64((expNegWad((a * a) / (WAD * 2n)) * INV_SQRT_2PI_WAD) / WAD);
}

/** Standard normal cdf `Phi(z)`, z and result scaled by 1e9, clamped to `[0, 1e9]`. */
export function normalCdfWad(z: bigint): bigint {
  if (z === 0n) return WAD / 2n;
  const neg = z < 0n;
  const a = abs(z);
  if (a >= Z_LIMIT_WAD) return neg ? 0n : WAD;
  const t = (WAD * WAD) / (WAD + (a * AS_P) / WAD);
  let acc = AS_B5;
  acc = AS_B4 + (acc * t) / WAD;
  acc = AS_B3 + (acc * t) / WAD;
  acc = AS_B2 + (acc * t) / WAD;
  acc = AS_B1 + (acc * t) / WAD;
  const poly = (acc * t) / WAD;
  const tail = min(max((normalPdfWad(a) * poly) / WAD, 0n), WAD / 2n);
  const pos = WAD > tail ? WAD - tail : 0n;
  return neg ? (WAD > pos ? WAD - pos : 0n) : pos;
}

/** `L(t) = max(l_min, floor(l0 * sqrt(clamp(remaining, 1, span) / span)))`, at least 1. */
export function dynamicPmAmmLiquidity(l0: bigint, remainingSecs: bigint, initialSpanSecs: bigint, lMin: bigint): bigint {
  if (l0 === 0n) throw new MathError('InvalidInput');
  const span = max(initialSpanSecs, 1n);
  const rem = min(max(remainingSecs, 1n), span);
  const ratio12 = (rem * 1_000_000_000_000n) / span;
  const lt = asU64((l0 * isqrt(ratio12)) / 1_000_000n);
  return max(max(lt, min(lMin, l0)), 1n);
}

/** Invariant `F(x, y; L) = (y - x) Phi(z) + L phi(z) - y * WAD` with `z = (y - x) / L` (WAD-scaled). */
export function invariantWad(x: bigint, y: bigint, liquidity: bigint): bigint {
  if (liquidity === 0n) throw new MathError('InvalidInput');
  const diff = y - x;
  const z = checkedI128(diff * WAD) / liquidity;
  const cdf = normalCdfWad(z);
  const pdf = normalPdfWad(z);
  const term1 = checkedI128(diff * cdf);
  const term2 = checkedI128(liquidity * pdf);
  const term3 = checkedI128(y * WAD);
  return checkedI128(checkedI128(term1 + term2) - term3);
}

/** Pool PASS price in WAD: `Phi((r_fail - r_pass) / L)`. */
export function probPassWad(rPass: bigint, rFail: bigint, liquidity: bigint): bigint {
  if (liquidity === 0n) throw new MathError('InvalidInput');
  return normalCdfWad(checkedI128((rFail - rPass) * WAD) / liquidity);
}

// --------------------------------------------------------------------------- pm_amm_v2.rs

/** Inverse of `normalCdfWad` by bisection on the program's own CDF (about 34 evaluations). */
export function normalInvCdfWad(p: bigint): bigint {
  if (p <= 0n || p >= WAD) throw new MathError('InvalidInput');
  if (p === WAD / 2n) return 0n;
  let lo = -Z_LIMIT_WAD;
  let hi = Z_LIMIT_WAD;
  while (hi - lo > 1n) {
    const mid = lo + (hi - lo) / 2n;
    if (normalCdfWad(mid) < p) lo = mid;
    else hi = mid;
  }
  const dLo = p - normalCdfWad(lo);
  const dHi = normalCdfWad(hi) - p;
  return dLo < dHi ? lo : hi;
}

export interface GaussianSeed {
  rPass: bigint;
  rFail: bigint;
  liquidity: bigint;
}

/** Reserves of a fresh pool holding `pairs` of each side that opens at `probPassBps` (`seed_amm_v2`). */
export function gaussianSeedReserves(pairs: bigint, probPassBps: number): GaussianSeed {
  if (pairs < 2n || probPassBps <= 0 || BigInt(probPassBps) >= BPS) throw new MathError('InvalidInput');
  const z = normalInvCdfWad(BigInt(probPassBps) * (WAD / BPS));
  if (z === 0n) return { rPass: pairs, rFail: pairs, liquidity: pairs };
  const a = abs(z);
  const n = pairs;
  const g = (a * normalCdfWad(a)) / WAD + normalPdfWad(z);
  const l = g <= WAD ? n : (n * WAD) / g;
  if (l === 0n) throw new MathError('InsufficientLiquidity');
  const d = min((l * a + WAD / 2n) / WAD, n - 1n);
  const short = asU64(n - d);
  return z > 0n ? { rPass: short, rFail: pairs, liquidity: asU64(l) } : { rPass: pairs, rFail: short, liquidity: asU64(l) };
}

/** `L(t)` target of v2 pools: `max(L0 / 10, L0 * sqrt(remaining / span))`, never above `L0`. */
export const decayedLiquidity = (l0: bigint, remainingSecs: bigint, spanSecs: bigint): bigint =>
  dynamicPmAmmLiquidity(l0, remainingSecs, spanSecs, max(l0 / DECAY_FLOOR_DIVISOR, 1n));

/** Scales reserves from `lCur` to `lNew` at constant price (floors); unchanged when `lNew >= lCur`. */
export function scaleReserves(rPass: bigint, rFail: bigint, lCur: bigint, lNew: bigint): [bigint, bigint] {
  if (lCur === 0n) throw new MathError('InvalidInput');
  if (lNew >= lCur) return [rPass, rFail];
  return [asU64(mulDivFloor(rPass, lNew, lCur)), asU64(mulDivFloor(rFail, lNew, lCur))];
}

/** Largest `out` in `[0, rTarget]` with `F(rTarget - out, yNew; L) <= fInit` (pm_amm_v2.rs gaussian_max_out). */
export function gaussianMaxOut(rTarget: bigint, yNew: bigint, liquidity: bigint, fInit: bigint): bigint {
  let lo = 0n;
  let hi = rTarget;
  if (invariantWad(0n, yNew, liquidity) <= fInit) return rTarget;
  let iter = 0;
  while (lo + 1n < hi && iter < 8) {
    iter++;
    const mid = lo + (hi - lo) / 2n;
    const xMid = rTarget - mid;
    const fMid = invariantWad(xMid, yNew, liquidity);
    if (fMid <= fInit) {
      lo = mid;
      const z = ((yNew - xMid) * WAD) / liquidity;
      const slope = max(normalCdfWad(z), 1n);
      const step = asU64((fInit - fMid) / slope);
      const cand = min(min(mid + step, U64_MAX), hi - 1n);
      if (cand > lo) {
        if (invariantWad(rTarget - cand, yNew, liquidity) <= fInit) lo = cand;
        else hi = cand;
      }
    } else {
      hi = mid;
    }
  }
  while (lo + 1n < hi) {
    const mid = lo + (hi - lo) / 2n;
    if (invariantWad(rTarget - mid, yNew, liquidity) <= fInit) lo = mid;
    else hi = mid;
  }
  return lo;
}

export interface SwapQuote {
  amountOut: bigint;
  /** `ceil(amountIn * fee_bps / 1e4)`, kept in the vault outside the reserves */
  feeTokens: bigint;
  newRIn: bigint;
  newROut: bigint;
}

/** Exact-in outcome swap (`swap_v2`): `amountIn` of one outcome in, the other out. */
export function swapExactIn(amountIn: bigint, rIn: bigint, rOut: bigint, liquidity: bigint, feeBps: number): SwapQuote {
  for (const [v, n] of [[amountIn, 'amountIn'], [rIn, 'rIn'], [rOut, 'rOut'], [liquidity, 'liquidity']] as const) requireU64(v, n);
  if (amountIn === 0n || liquidity === 0n || BigInt(feeBps) >= BPS) throw new MathError('InvalidInput');
  if (rIn === 0n || rOut === 0n) throw new MathError('InsufficientLiquidity');
  const feeTokens = mulDivCeilU64(amountIn, BigInt(feeBps), BPS);
  const dEff = amountIn - feeTokens;
  if (dEff < 0n) throw new MathError('Underflow');
  const fInit = invariantWad(rOut, rIn, liquidity);
  const yNew = rIn + dEff;
  if (yNew > U64_MAX) throw new MathError('Overflow');
  const out = gaussianMaxOut(rOut, yNew, liquidity, fInit);
  return { amountOut: out, feeTokens, newRIn: yNew, newROut: rOut - out };
}

/** Pool PASS price (WAD) after a quoted swap. */
export function priceAfterSwapWad(passIn: boolean, q: SwapQuote, liquidity: bigint): bigint {
  const [x, y] = passIn ? [q.newRIn, q.newROut] : [q.newROut, q.newRIn];
  return probPassWad(x, y, liquidity);
}

/** For a holder of `amount` of one outcome: `[swapIn, pairs]` maximising complete pairs (swap then merge). */
export function sellForPairs(amount: bigint, rIn: bigint, rOut: bigint, liquidity: bigint, feeBps: number): [bigint, bigint] {
  let lo = 1n;
  let hi = amount;
  let best: [bigint, bigint] = [0n, 0n];
  while (lo <= hi) {
    const mid = lo + (hi - lo) / 2n;
    const out = swapExactIn(mid, rIn, rOut, liquidity, feeBps).amountOut;
    const keep = amount - mid;
    const pairs = min(out, keep);
    if (pairs > best[1]) best = [mid, pairs];
    if (out < keep) lo = mid + 1n;
    else {
      if (mid === 0n) break;
      hi = mid - 1n;
    }
  }
  return best;
}

/** In-kind LP deposit against LP-owned inventory `(vp, vf)`: `[shares, passIn, failIn]`. */
export function lpDepositInKind(vp: bigint, vf: bigint, supply: bigint, maxPass: bigint, maxFail: bigint): [bigint, bigint, bigint] {
  if (supply === 0n || vp === 0n || vf === 0n) throw new MathError('InsufficientLiquidity');
  const sP = mulDivFloor(supply, maxPass, vp);
  const sF = mulDivFloor(supply, maxFail, vf);
  const shares = checkedU64(min(sP, sF));
  if (shares === 0n) throw new MathError('InvalidInput');
  return [shares, asU64(mulDivCeil(vp, shares, supply)), asU64(mulDivCeil(vf, shares, supply))];
}

/** In-kind withdrawal: `floor(v * shares / supply)` of each side. */
export function lpWithdrawInKind(vp: bigint, vf: bigint, supply: bigint, shares: bigint): [bigint, bigint] {
  if (supply === 0n || shares === 0n || shares > supply) throw new MathError('InvalidInput');
  return [asU64(mulDivFloor(vp, shares, supply)), asU64(mulDivFloor(vf, shares, supply))];
}

/** `v + floor(v * num / den)` (deposits grow reserves, L and L0 pro rata). */
export const growProRata = (v: bigint, num: bigint, den: bigint): bigint => checkedU64(v + mulDivFloor(v, num, den));

/** `floor(v * (den - num) / den)` (withdrawals shrink them). */
export function shrinkProRata(v: bigint, num: bigint, den: bigint): bigint {
  if (num > den || den === 0n) throw new MathError('InvalidInput');
  return asU64(mulDivFloor(v, den - num, den));
}
