import {
  BPS,
  HARD_MAX_LEVERAGE_BPS,
  MIN_LEVERAGE_BPS,
  PRICE_PRECISION,
  Q64_ONE,
  SECONDS_PER_DAY,
  SECONDS_PER_YEAR,
  SPLIT_SCALE,
  VIRTUAL_ASSETS,
  VIRTUAL_SHARES,
} from "./constants.js";

// ============================================================================
// 1. Exact Arbitrary-Precision BigInt Primitives (mirror crates/blender-math)
// ============================================================================

export function mulDivFloor(a: bigint, b: bigint, denom: bigint): bigint {
  if (a < 0n || b < 0n) {
    throw new RangeError(`mulDivFloor requires non-negative operands: a=${a}, b=${b}`);
  }
  if (denom <= 0n) {
    throw new RangeError(`mulDivFloor requires positive denom: ${denom}`);
  }
  return (a * b) / denom;
}

export function mulDivCeil(a: bigint, b: bigint, denom: bigint): bigint {
  if (a < 0n || b < 0n) {
    throw new RangeError(`mulDivCeil requires non-negative operands: a=${a}, b=${b}`);
  }
  if (denom <= 0n) {
    throw new RangeError(`mulDivCeil requires positive denom: ${denom}`);
  }
  const prod = a * b;
  if (prod === 0n) return 0n;
  return (prod - 1n) / denom + 1n;
}

export function ceilDiv(a: bigint, denom: bigint): bigint {
  if (a < 0n) {
    throw new RangeError(`ceilDiv requires non-negative numerator: ${a}`);
  }
  if (denom <= 0n) {
    throw new RangeError(`ceilDiv requires positive denom: ${denom}`);
  }
  if (a === 0n) return 0n;
  return (a - 1n) / denom + 1n;
}

export function absBigInt(x: bigint): bigint {
  return x < 0n ? -x : x;
}

/**
 * Exact integer Newton floor square root: floor(sqrt(n)) for any n >= 0n.
 */
export function isqrt(n: bigint): bigint {
  if (n < 0n) {
    throw new RangeError(`isqrt requires non-negative input: ${n}`);
  }
  if (n < 2n) return n;
  const bitLen = n.toString(2).length;
  let x = 1n << BigInt((bitLen + 1) >> 1);
  while (true) {
    const next = (x + n / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}

function pow10(exp: number): bigint {
  if (!Number.isInteger(exp) || exp < 0 || exp > 38) {
    throw new RangeError(`pow10 exponent out of range: ${exp}`);
  }
  return 10n ** BigInt(exp);
}

// ============================================================================
// 2. ERC-4626 Virtual-Shares Vault Accounting (docs/architecture.md §4.3)
//    VIRTUAL_ASSETS = 1, VIRTUAL_SHARES = 1_000 (Lean T14-T18)
// ============================================================================

export function previewDeposit(
  assets: bigint,
  totalAssets: bigint,
  totalShares: bigint,
): bigint {
  return mulDivFloor(assets, totalShares + VIRTUAL_SHARES, totalAssets + VIRTUAL_ASSETS);
}

export function previewRedeem(
  shares: bigint,
  totalAssets: bigint,
  totalShares: bigint,
): bigint {
  return mulDivFloor(shares, totalAssets + VIRTUAL_ASSETS, totalShares + VIRTUAL_SHARES);
}

export function previewWithdraw(
  assets: bigint,
  totalAssets: bigint,
  totalShares: bigint,
): bigint {
  return mulDivCeil(assets, totalShares + VIRTUAL_SHARES, totalAssets + VIRTUAL_ASSETS);
}

export function previewMint(
  shares: bigint,
  totalAssets: bigint,
  totalShares: bigint,
): bigint {
  return mulDivCeil(shares, totalAssets + VIRTUAL_ASSETS, totalShares + VIRTUAL_SHARES);
}

export interface FeeCrystallizationResult {
  mgmtFeeQuote: bigint;
  perfFeeQuote: bigint;
  totalFeeQuote: bigint;
  feeSharesToMint: bigint;
  currentNavPerShareQ64: bigint;
  newHwmNavPerShareQ64: bigint;
}

export function computeFeeCrystallization(
  totalAssets: bigint,
  totalShares: bigint,
  hwmNavPerShareQ64: bigint,
  mgmtFeeBps: bigint | number,
  perfFeeBps: bigint | number,
  dtSecs: bigint | number,
): FeeCrystallizationResult {
  const mgmtBps = BigInt(mgmtFeeBps);
  const perfBps = BigInt(perfFeeBps);
  const dt = BigInt(dtSecs);

  const mgmtFeeQuote =
    dt > 0n && totalAssets > 0n
      ? (totalAssets * mgmtBps * dt) / (BPS * SECONDS_PER_YEAR)
      : 0n;

  const currentNavPerShareQ64 =
    ((totalAssets + VIRTUAL_ASSETS) * Q64_ONE) / (totalShares + VIRTUAL_SHARES);

  let perfFeeQuote = 0n;
  let newHwmNavPerShareQ64 = hwmNavPerShareQ64;
  if (hwmNavPerShareQ64 === 0n) {
    newHwmNavPerShareQ64 = currentNavPerShareQ64;
  } else if (currentNavPerShareQ64 > hwmNavPerShareQ64 && totalShares > 0n) {
    const gainQuote = ((currentNavPerShareQ64 - hwmNavPerShareQ64) * totalShares) / Q64_ONE;
    perfFeeQuote = (gainQuote * perfBps) / BPS;
    newHwmNavPerShareQ64 = currentNavPerShareQ64;
  }

  const rawTotal = mgmtFeeQuote + perfFeeQuote;
  const maxFee = totalAssets > 0n ? totalAssets - 1n : 0n;
  const totalFeeQuote = rawTotal > maxFee ? maxFee : rawTotal;
  const feeSharesToMint =
    totalFeeQuote > 0n && totalFeeQuote < totalAssets
      ? previewDeposit(totalFeeQuote, totalAssets - totalFeeQuote, totalShares)
      : 0n;

  return {
    mgmtFeeQuote,
    perfFeeQuote,
    totalFeeQuote,
    feeSharesToMint,
    currentNavPerShareQ64,
    newHwmNavPerShareQ64,
  };
}

// ============================================================================
// 3. Unified Master Delta-Neutral Split (docs/architecture.md §4.4, Lean T1-T5)
// ============================================================================

export interface DeltaNeutralSplitBps {
  fLpBps: bigint;
  fPerpBps: bigint;
}

export interface DeltaNeutralSplitWad {
  fLpWad: bigint;
  fPerpWad: bigint;
}

export function computeDeltaNeutralSplitBps(
  leverageBps: bigint | number,
  wbBps: bigint | number,
): DeltaNeutralSplitBps {
  const L = BigInt(leverageBps);
  const wb = BigInt(wbBps);
  if (L <= 0n) {
    throw new RangeError(`leverageBps must be > 0, got ${L}`);
  }
  if (wb < 0n || wb > BPS) {
    throw new RangeError(`wbBps out of [0, 10000]: ${wb}`);
  }
  const fLpBps = (L * BPS) / (L + wb);
  const fPerpBps = BPS - fLpBps;
  return { fLpBps, fPerpBps };
}

export function computeDeltaNeutralSplitWad(
  leverageBps: bigint | number,
  wbBps: bigint | number,
): DeltaNeutralSplitWad {
  const L = BigInt(leverageBps);
  const wb = BigInt(wbBps);
  if (L <= 0n) {
    throw new RangeError(`leverageBps must be > 0, got ${L}`);
  }
  if (wb < 0n || wb > BPS) {
    throw new RangeError(`wbBps out of [0, 10000]: ${wb}`);
  }
  const fLpWad = (L * SPLIT_SCALE) / (L + wb);
  const fPerpWad = SPLIT_SCALE - fLpWad;
  return { fLpWad, fPerpWad };
}

export interface DeployableEquityAllocation {
  reserveQuote: bigint;
  deployableEquity: bigint;
  targetLpEquity: bigint;
  targetPerpEquity: bigint;
  targetShortNotional: bigint;
  fLpWad: bigint;
  fPerpWad: bigint;
  fLpBps: bigint;
  fPerpBps: bigint;
}

export function allocateDeployableEquity(
  totalEquity: bigint,
  reserveBufferBps: bigint | number,
  leverageBps: bigint | number,
  wbBps: bigint | number,
): DeployableEquityAllocation {
  if (totalEquity < 0n) {
    throw new RangeError(`totalEquity must be non-negative: ${totalEquity}`);
  }
  const resBps = BigInt(reserveBufferBps);
  if (resBps < 0n || resBps > BPS) {
    throw new RangeError(`reserveBufferBps out of [0, 10000]: ${resBps}`);
  }
  const wb = BigInt(wbBps);
  const { fLpWad, fPerpWad } = computeDeltaNeutralSplitWad(leverageBps, wb);
  const { fLpBps, fPerpBps } = computeDeltaNeutralSplitBps(leverageBps, wb);

  const reserveRaw = mulDivCeil(totalEquity, resBps, BPS);
  const reserveQuote = reserveRaw > totalEquity ? totalEquity : reserveRaw;
  const deployableEquity = totalEquity - reserveQuote;

  const targetLpEquity = (deployableEquity * fLpWad) / SPLIT_SCALE;
  const targetPerpEquity = deployableEquity - targetLpEquity;
  const targetShortNotional = (targetLpEquity * wb) / BPS;

  return {
    reserveQuote,
    deployableEquity,
    targetLpEquity,
    targetPerpEquity,
    targetShortNotional,
    fLpWad,
    fPerpWad,
    fLpBps,
    fPerpBps,
  };
}

// ============================================================================
// 4. Q64.64 CLMM & CPMM Exact Valuation, Weight & Envelope Delta (§4.5, T6-T9)
// ============================================================================

export function priceE6ToPriceRawQ64(
  priceE6: bigint,
  baseDecimals: number,
  quoteDecimals: number,
): bigint {
  if (priceE6 < 0n) throw new RangeError(`priceE6 must be >= 0: ${priceE6}`);
  const num = (priceE6 << 64n) * pow10(quoteDecimals);
  const den = PRICE_PRECISION * pow10(baseDecimals);
  return num / den;
}

export function priceE6ToSqrtX64(
  priceE6: bigint,
  baseDecimals: number,
  quoteDecimals: number,
): bigint {
  const priceRawQ64 = priceE6ToPriceRawQ64(priceE6, baseDecimals, quoteDecimals);
  return isqrt(priceRawQ64 << 64n);
}

export function sqrtX64ToPriceE6(
  sqrtX64: bigint,
  baseDecimals: number,
  quoteDecimals: number,
): bigint {
  if (sqrtX64 < 0n) throw new RangeError(`sqrtX64 must be >= 0: ${sqrtX64}`);
  const num = sqrtX64 * sqrtX64 * PRICE_PRECISION * pow10(baseDecimals);
  const den = (1n << 128n) * pow10(quoteDecimals);
  return num / den;
}

/**
 * Factored unsigned CLMM base weight in BPS [0, 10_000]:
 * A = s * (sb - s), B = sb * (s - sa), w_b = floor(A * 10_000 / (A + B))
 * Identical bit-for-bit to Lean T6/T7 and crates/blender-math.
 */
export function clmmBaseWeightBps(s: bigint, sa: bigint, sb: bigint): bigint {
  if (sa <= 0n || sb <= sa) {
    throw new RangeError(`Invalid CLMM bounds: require 0 < sa < sb (got sa=${sa}, sb=${sb})`);
  }
  if (s <= sa) return BPS;
  if (s >= sb) return 0n;
  const A = s * (sb - s);
  const B = sb * (s - sa);
  return (A * BPS) / (A + B);
}

/**
 * High-precision WAD (10^9) CLMM base weight [0, 1_000_000_000]:
 * A = s * (sb - s), B = sb * (s - sa), w_b_wad = floor(A * 10^9 / (A + B))
 */
export function computeClmmBaseWeightWad(s: bigint, sa: bigint, sb: bigint): bigint {
  if (sa <= 0n || sb <= sa) {
    throw new RangeError(`Invalid CLMM bounds: require 0 < sa < sb (got sa=${sa}, sb=${sb})`);
  }
  if (s <= sa) return SPLIT_SCALE;
  if (s >= sb) return 0n;
  const A = s * (sb - s);
  const B = sb * (s - sa);
  return (A * SPLIT_SCALE) / (A + B);
}

export interface LpAmounts {
  baseAmount: bigint;
  quoteAmount: bigint;
}

export function clmmAmountsFromLiquidity(
  liquidity: bigint,
  s: bigint,
  sa: bigint,
  sb: bigint,
  roundUp = false,
): LpAmounts {
  if (liquidity < 0n) throw new RangeError(`liquidity must be >= 0`);
  if (sa <= 0n || sb <= sa || s <= 0n) {
    throw new RangeError(`Invalid sqrt prices: s=${s}, sa=${sa}, sb=${sb}`);
  }
  const divFn = roundUp ? ceilDiv : (n: bigint, d: bigint) => n / d;

  if (s <= sa) {
    const baseAmount = divFn(liquidity * (sb - sa) * Q64_ONE, sa * sb);
    return { baseAmount, quoteAmount: 0n };
  }
  if (s >= sb) {
    const quoteAmount = divFn(liquidity * (sb - sa), Q64_ONE);
    return { baseAmount: 0n, quoteAmount };
  }
  const baseAmount = divFn(liquidity * (sb - s) * Q64_ONE, s * sb);
  const quoteAmount = divFn(liquidity * (s - sa), Q64_ONE);
  return { baseAmount, quoteAmount };
}

export function cpmmAmountsFromLiquidity(
  liquidity: bigint,
  s: bigint,
  roundUp = false,
): LpAmounts {
  if (liquidity < 0n || s <= 0n) {
    throw new RangeError(`Invalid CPMM params: liquidity=${liquidity}, s=${s}`);
  }
  const divFn = roundUp ? ceilDiv : (n: bigint, d: bigint) => n / d;
  return {
    baseAmount: divFn(liquidity * Q64_ONE, s),
    quoteAmount: divFn(liquidity * s, Q64_ONE),
  };
}

export function clmmPositionValueQuote(
  liquidity: bigint,
  s: bigint,
  sa: bigint,
  sb: bigint,
  priceRawQ64: bigint,
): { baseAmount: bigint; quoteAmount: bigint; totalValueQuote: bigint } {
  const { baseAmount, quoteAmount } = clmmAmountsFromLiquidity(liquidity, s, sa, sb, false);
  const baseValueQuote = (baseAmount * priceRawQ64) / Q64_ONE;
  return {
    baseAmount,
    quoteAmount,
    totalValueQuote: quoteAmount + baseValueQuote,
  };
}

export function clmmLiquidityFromQuoteBudget(
  targetLpQuote: bigint,
  s: bigint,
  sa: bigint,
  sb: bigint,
): bigint {
  if (targetLpQuote <= 0n) return 0n;
  if (sa <= 0n || sb <= sa || s <= 0n) {
    throw new RangeError(`Invalid sqrt prices: s=${s}, sa=${sa}, sb=${sb}`);
  }
  if (s <= sa) {
    // 100% base: V = x * P_raw = L * (sb - sa) * s^2 / (sa * sb * 2^64)
    const num = targetLpQuote * sa * sb * Q64_ONE;
    const den = (sb - sa) * s * s;
    return den > 0n ? num / den : 0n;
  }
  if (s >= sb) {
    // 100% quote: V = L * (sb - sa) / 2^64
    return (targetLpQuote * Q64_ONE) / (sb - sa);
  }
  // Exact in-range closed form: V = L * (s*(sb - s) + sb*(s - sa)) / (sb * 2^64)
  const denom = s * (sb - s) + sb * (s - sa);
  return (targetLpQuote * sb * Q64_ONE) / denom;
}

export function computeSymmetricClmmBounds(
  sqrtX64: bigint,
  rangeWidthBps: number,
): { sa: bigint; sb: bigint } {
  if (sqrtX64 <= 0n) throw new RangeError("sqrtX64 must be > 0");
  if (rangeWidthBps <= 0 || rangeWidthBps >= 10_000) {
    throw new RangeError(`rangeWidthBps must be in (0, 10000), got ${rangeWidthBps}`);
  }
  // Price bounds [P * (1 - w), P * (1 + w)] -> sqrt bounds using exact integer isqrt
  const lowerFactor = isqrt((BPS - BigInt(rangeWidthBps)) * SPLIT_SCALE * SPLIT_SCALE / BPS);
  const upperFactor = isqrt((BPS + BigInt(rangeWidthBps)) * SPLIT_SCALE * SPLIT_SCALE / BPS);
  const sa = (sqrtX64 * lowerFactor) / SPLIT_SCALE;
  const sb = (sqrtX64 * upperFactor) / SPLIT_SCALE;
  return { sa: sa > 0n ? sa : 1n, sb: sb > sa ? sb : sa + 1n };
}

// ============================================================================
// 5. Signed Perp Valuation, Cumulative Funding & Health (§4.6, Lean T10-T13)
// ============================================================================

export function accrueCumFundingDeltaQ64(
  priceRawQ64: bigint,
  fundingRateBpsPerDay: bigint,
  dtSecs: bigint,
): bigint {
  if (dtSecs <= 0n) return 0n;
  return (priceRawQ64 * fundingRateBpsPerDay * dtSecs) / (BPS * SECONDS_PER_DAY);
}

/**
 * Positive funding rate -> longs pay shorts:
 * funding_pnl_quote = -base_size * (cum_market - cum_pos) / 2^64
 */
export function perpFundingPnlQuote(
  baseSize: bigint,
  marketCumFundingQ64: bigint,
  posLastCumFundingQ64: bigint,
): bigint {
  const deltaCum = marketCumFundingQ64 - posLastCumFundingQ64;
  return (-baseSize * deltaCum) / Q64_ONE;
}

/**
 * Euclidean floor of `baseSize * priceRawQ64 / 2^64` matching `crates/blender-math/src/perp.rs`:
 * positive baseSize -> floor(baseSize * price / 2^64);
 * negative baseSize (short) -> -ceil(|baseSize| * price / 2^64) (conservative short liability!).
 */
export function signedBaseValueQuote(
  baseSize: bigint,
  priceRawQ64: bigint,
): bigint {
  if (baseSize === 0n || priceRawQ64 === 0n) return 0n;
  if (baseSize > 0n) {
    return mulDivFloor(baseSize, priceRawQ64, Q64_ONE);
  }
  return -mulDivCeil(-baseSize, priceRawQ64, Q64_ONE);
}

export function perpUnrealizedPricePnl(
  baseSize: bigint,
  quoteEntry: bigint,
  markPriceRawQ64: bigint,
): bigint {
  return quoteEntry + signedBaseValueQuote(baseSize, markPriceRawQ64);
}

export interface PerpEquityAndMargin {
  uPnlPrice: bigint;
  fundingPnl: bigint;
  rawEquityQuote: bigint;
  equityQuote: bigint;
  notionalQuote: bigint;
  marginRatioBps: bigint;
  leverageBps: bigint;
}

export function perpEquityAndMarginRatioBps(
  marginQuote: bigint,
  baseSize: bigint,
  quoteEntry: bigint,
  marketCumFundingQ64: bigint,
  posLastCumFundingQ64: bigint,
  markPriceRawQ64: bigint,
): PerpEquityAndMargin {
  const uPnlPrice = perpUnrealizedPricePnl(baseSize, quoteEntry, markPriceRawQ64);
  const fundingPnl = perpFundingPnlQuote(baseSize, marketCumFundingQ64, posLastCumFundingQ64);
  const rawEquityQuote = marginQuote + uPnlPrice + fundingPnl;
  const equityQuote = rawEquityQuote > 0n ? rawEquityQuote : 0n;

  const absBase = absBigInt(baseSize);
  if (absBase === 0n) {
    return {
      uPnlPrice,
      fundingPnl,
      rawEquityQuote,
      equityQuote,
      notionalQuote: 0n,
      marginRatioBps: 0xffffffffn,
      leverageBps: 0n,
    };
  }

  const notionalQuote = mulDivCeil(absBase, markPriceRawQ64, Q64_ONE);
  const marginRatioBps = notionalQuote > 0n ? (equityQuote * BPS) / notionalQuote : 0xffffffffn;
  const leverageBps = equityQuote > 0n ? (notionalQuote * BPS) / equityQuote : BigInt(HARD_MAX_LEVERAGE_BPS);

  return {
    uPnlPrice,
    fundingPnl,
    rawEquityQuote,
    equityQuote,
    notionalQuote,
    marginRatioBps,
    leverageBps,
  };
}

export function computeNetVaultDeltaBps(
  spotBase: bigint,
  lpBase: bigint,
  perpBaseSize: bigint,
  priceRawQ64: bigint,
  totalEquityQuote: bigint,
): { netBase: bigint; netDeltaQuote: bigint; netDeltaBps: bigint } {
  const netBase = spotBase + lpBase + perpBaseSize;
  const netDeltaQuote = (netBase * priceRawQ64) / Q64_ONE;
  const netDeltaBps =
    totalEquityQuote > 0n ? (absBigInt(netDeltaQuote) * BPS) / totalEquityQuote : 0n;
  return { netBase, netDeltaQuote, netDeltaBps };
}

// ============================================================================
// 6. Fixed 4-Quadrant SPL Binary-Option Netting (§4.7, Lean T23)
//    Explicitly closes SPL Case 2 `n - n_b - n_s` unsigned underflow panic!
// ============================================================================

export interface BinaryNettingResult {
  quadrant: 1 | 2 | 3 | 4;
  burnBuyerShort: bigint;
  burnSellerLong: bigint;
  mintBuyerLong: bigint;
  mintSellerShort: bigint;
  buyerToEscrow: bigint;
  sellerToEscrow: bigint;
  escrowToBuyer: bigint;
  escrowToSeller: bigint;
  circulationDelta: bigint;
  escrowDelta: bigint;
}

export function binaryOptionNet4Quadrant(
  size: bigint,
  buyPrice: bigint,
  sellPrice: bigint,
  unitCollateral: bigint,
  buyerShortBalance: bigint,
  sellerLongBalance: bigint,
): BinaryNettingResult {
  if (size <= 0n) throw new RangeError("size must be > 0");
  if (buyPrice <= 0n || sellPrice <= 0n || buyPrice + sellPrice !== unitCollateral) {
    throw new RangeError(
      `Invalid prices: buyPrice (${buyPrice}) + sellPrice (${sellPrice}) must equal unitCollateral (${unitCollateral})`,
    );
  }
  if (buyerShortBalance < 0n || sellerLongBalance < 0n) {
    throw new RangeError("Balances must be non-negative");
  }

  const n = size;
  const nb = buyerShortBalance;
  const ns = sellerLongBalance;

  // Case 1: nb >= n && ns >= n
  if (nb >= n && ns >= n) {
    return {
      quadrant: 1,
      burnBuyerShort: n,
      burnSellerLong: n,
      mintBuyerLong: 0n,
      mintSellerShort: 0n,
      buyerToEscrow: 0n,
      sellerToEscrow: 0n,
      escrowToBuyer: n * sellPrice,
      escrowToSeller: n * buyPrice,
      circulationDelta: -n,
      escrowDelta: -n * unitCollateral,
    };
  }

  // Case 2: nb < n && ns < n (FIXED: handles n < nb + ns via -((nb + ns) - n)!)
  if (nb < n && ns < n) {
    const mintBuyerLong = n - nb;
    const mintSellerShort = n - ns;
    const circulationDelta = n >= nb + ns ? n - (nb + ns) : -((nb + ns) - n);
    return {
      quadrant: 2,
      burnBuyerShort: nb,
      burnSellerLong: ns,
      mintBuyerLong,
      mintSellerShort,
      buyerToEscrow: mintBuyerLong * buyPrice,
      sellerToEscrow: mintSellerShort * sellPrice,
      escrowToBuyer: nb * sellPrice,
      escrowToSeller: ns * buyPrice,
      circulationDelta,
      escrowDelta: circulationDelta * unitCollateral,
    };
  }

  // Case 3: nb >= n && ns < n
  if (nb >= n && ns < n) {
    const mintSellerShort = n - ns;
    return {
      quadrant: 3,
      burnBuyerShort: n,
      burnSellerLong: ns,
      mintBuyerLong: 0n,
      mintSellerShort,
      buyerToEscrow: 0n,
      sellerToEscrow: mintSellerShort * sellPrice,
      escrowToBuyer: n * sellPrice,
      escrowToSeller: ns * buyPrice,
      circulationDelta: -ns,
      escrowDelta: -ns * unitCollateral,
    };
  }

  // Case 4: nb < n && ns >= n
  const mintBuyerLong = n - nb;
  return {
    quadrant: 4,
    burnBuyerShort: nb,
    burnSellerLong: n,
    mintBuyerLong,
    mintSellerShort: 0n,
    buyerToEscrow: mintBuyerLong * buyPrice,
    sellerToEscrow: 0n,
    escrowToBuyer: nb * sellPrice,
    escrowToSeller: n * buyPrice,
    circulationDelta: -nb,
    escrowDelta: -nb * unitCollateral,
  };
}

// ============================================================================
// 7. Paradigm Gaussian pm-AMM & CPMM Pricing + LVR Analytics (§4.7, W1)
//    Invariant: F(x, y; L) = (y - x) * Phi((y - x)/L) + L * phi((y - x)/L) - y = 0
// ============================================================================

const INV_SQRT_2PI = 0.3989422804014327;
const SQRT_2 = Math.SQRT2;

/** Standard normal PDF phi(z) = exp(-z^2/2) / sqrt(2*pi) */
export function normalPdf(z: number): number {
  if (Math.abs(z) > 10) return 0;
  return INV_SQRT_2PI * Math.exp(-0.5 * z * z);
}

/** Abramowitz & Stegun 7.1.26 high-accuracy normal CDF Phi(z) (max error < 1.5e-7) */
export function normalCdf(z: number): number {
  if (z <= -8) return 0;
  if (z >= 8) return 1;
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / SQRT_2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

/**
 * Dynamic pm-AMM liquidity L(t) = max(lMin, floor(l0 * sqrt(max(1, T - t) / T0)))
 * Bounds near-expiry LVR uniformly per unit time (Paradigm dynamic pm-AMM).
 */
export function pmAmmDynamicLiquidity(
  l0: bigint,
  remainingSecs: bigint,
  initialSpanSecs: bigint,
  lMin = 1n,
): bigint {
  if (l0 <= 0n || initialSpanSecs <= 0n) return lMin;
  const rem = remainingSecs > 1n ? remainingSecs : 1n;
  const clamped = rem > initialSpanSecs ? initialSpanSecs : rem;
  // Exact integer sqrt scaling: floor(l0 * sqrt(clamped * 10^18 / initialSpanSecs) / 10^9)
  const ratioScaled = (clamped * SPLIT_SCALE * SPLIT_SCALE) / initialSpanSecs;
  const sqrtRatio = isqrt(ratioScaled);
  const lDyn = (l0 * sqrtRatio) / SPLIT_SCALE;
  return lDyn > lMin ? lDyn : lMin;
}

/**
 * Evaluates Paradigm Gaussian pm-AMM invariant:
 * F(x, y; L) = (y - x) * Phi((y - x) / L) + L * phi((y - x) / L) - y
 * where x = rPass, y = rFail. At equilibrium, F(x, y; L) = 0.
 */
export function pmAmmInvariantValue(
  rPass: number,
  rFail: number,
  lDynamic: number,
): number {
  if (lDynamic <= 0) throw new RangeError("lDynamic must be > 0");
  const d = rFail - rPass;
  const z = d / lDynamic;
  return d * normalCdf(z) + lDynamic * normalPdf(z) - rFail;
}

export function pmAmmImpliedProbPass(
  rPass: bigint,
  rFail: bigint,
  lDynamic: bigint,
): { probPass: number; probFail: number; probPassBps: number } {
  const L = Number(lDynamic);
  if (L <= 0) {
    return { probPass: 0.5, probFail: 0.5, probPassBps: 5000 };
  }
  const z = Number(rFail - rPass) / L;
  const probPass = Math.min(0.9999, Math.max(0.0001, normalCdf(z)));
  const probFail = 1 - probPass;
  const probPassBps = Math.round(probPass * 10_000);
  return { probPass, probFail, probPassBps };
}

export interface BinaryAmmQuote {
  completeSetsMinted: bigint;
  swapOutTokens: bigint;
  totalOutcomeOut: bigint;
  feeCollateral: bigint;
  newRPass: bigint;
  newRFail: bigint;
  impliedProbPassBefore: number;
  impliedProbPassAfter: number;
}

/**
 * Solvent Split+Swap CPMM buy quote (amm_curve = 1):
 * Mints `collateralIn / unitCollateral` complete sets, swaps unwanted side into (rTarget, rOther) with fee.
 */
export function cpmmQuoteBuyOutcome(
  collateralIn: bigint,
  unitCollateral: bigint,
  rPass: bigint,
  rFail: bigint,
  buyPass: boolean,
  feeBps: number,
): BinaryAmmQuote {
  if (collateralIn <= 0n || unitCollateral <= 0n) {
    throw new RangeError("collateralIn and unitCollateral must be > 0");
  }
  if (rPass <= 0n || rFail <= 0n) {
    throw new RangeError("AMM reserves must be > 0");
  }
  const sets = collateralIn / unitCollateral;
  const feeTokens = (sets * BigInt(feeBps)) / BPS;
  const swapInEff = sets - feeTokens;
  const feeCollateral = feeTokens * unitCollateral;

  const rTarget = buyPass ? rPass : rFail;
  const rOther = buyPass ? rFail : rPass;
  const swapOut = (rTarget * swapInEff) / (rOther + swapInEff);
  const totalOutcomeOut = sets + swapOut;

  const newRPass = buyPass ? rPass - swapOut : rPass + sets;
  const newRFail = buyPass ? rFail + sets : rFail - swapOut;

  const probBefore = Number(rFail) / Number(rPass + rFail);
  const probAfter = Number(newRFail) / Number(newRPass + newRFail);

  return {
    completeSetsMinted: sets,
    swapOutTokens: swapOut,
    totalOutcomeOut,
    feeCollateral,
    newRPass,
    newRFail,
    impliedProbPassBefore: probBefore,
    impliedProbPassAfter: probAfter,
  };
}

/**
 * Solvent Split+Swap Paradigm Gaussian pm-AMM buy quote (amm_curve = 2):
 * Solves F(x', y'; L(t)) = F(x, y; L(t)) via bracketed Newton-Raphson,
 * rounding DOWN in favor of pool solvency!
 */
export function pmAmmQuoteBuyOutcome(
  collateralIn: bigint,
  unitCollateral: bigint,
  rPass: bigint,
  rFail: bigint,
  buyPass: boolean,
  lDynamic: bigint,
  feeBps: number,
): BinaryAmmQuote {
  if (collateralIn <= 0n || unitCollateral <= 0n) {
    throw new RangeError("collateralIn and unitCollateral must be > 0");
  }
  if (rPass <= 0n || rFail <= 0n || lDynamic <= 0n) {
    throw new RangeError("pm-AMM reserves and liquidity must be > 0");
  }
  const sets = collateralIn / unitCollateral;
  const feeTokens = (sets * BigInt(feeBps)) / BPS;
  const swapInEff = sets - feeTokens;
  const feeCollateral = feeTokens * unitCollateral;

  const x0 = Number(rPass);
  const y0 = Number(rFail);
  const L = Number(lDynamic);
  const din = Number(swapInEff);
  const f0 = pmAmmInvariantValue(x0, y0, L);

  // Solve for deltaOut in [0, rTarget - 1]
  // If buyPass: x' = x0 - out, y' = y0 + din; dF/dx' = -Phi((y'-x')/L) < 0, so dF/d(out) = +Phi(z') > 0
  // Wait: check sign!
  // F(x, y) = (y-x)Phi((y-x)/L) + L*phi((y-x)/L) - y
  // dF/dx = -Phi(z), dF/dy = Phi(z) - 1 = -(1 - Phi(z))
  // Adding din to y decreases F by integral (1-Phi) dy < 0.
  // Subtracting out from x increases F by integral Phi dx > 0!
  // So g(out) = F(x0 - out, y0 + din) - f0 is STRICTLY INCREASING in out, with g(0) < 0!
  // If !buyPass (buyFail): x' = x0 + din, y' = y0 - out
  // Adding din to x decreases F by integral Phi dx < 0.
  // Subtracting out from y increases F by integral (1 - Phi) dy > 0!
  // So g(out) = F(x0 + din, y0 - out) - f0 is STRICTLY INCREASING in out, with g(0) < 0!

  const rTarget = buyPass ? x0 : y0;
  let lo = 0;
  let hi = Math.max(0, rTarget - 1);

  const evalG = (out: number): number =>
    buyPass
      ? pmAmmInvariantValue(x0 - out, y0 + din, L) - f0
      : pmAmmInvariantValue(x0 + din, y0 - out, L) - f0;

  const evalGPrime = (out: number): number => {
    const z = buyPass
      ? (y0 + din - (x0 - out)) / L
      : (y0 - out - (x0 + din)) / L;
    const p = normalCdf(z);
    return buyPass ? Math.max(p, 1e-9) : Math.max(1 - p, 1e-9);
  };

  let out = Math.min(hi, din * 0.5);
  // 16 bracketed Newton-Raphson + bisection fallback iterations
  for (let i = 0; i < 16; i++) {
    const g = evalG(out);
    if (g < 0) {
      lo = Math.max(lo, out);
    } else {
      hi = Math.min(hi, out);
    }
    const gp = evalGPrime(out);
    const candidate = out - g / gp;
    if (candidate > lo && candidate < hi) {
      out = candidate;
    } else {
      out = 0.5 * (lo + hi);
    }
    if (hi - lo < 1e-6) break;
  }

  // Round DOWN strictly (floor of lo) so pool invariant never under-collateralizes!
  const swapOut = BigInt(Math.max(0, Math.min(rTarget - 1, Math.floor(lo))));
  const totalOutcomeOut = sets + swapOut;
  const newRPass = buyPass ? rPass - swapOut : rPass + sets;
  const newRFail = buyPass ? rFail + sets : rFail - swapOut;

  return {
    completeSetsMinted: sets,
    swapOutTokens: swapOut,
    totalOutcomeOut,
    feeCollateral,
    newRPass,
    newRFail,
    impliedProbPassBefore: pmAmmImpliedProbPass(rPass, rFail, lDynamic).probPass,
    impliedProbPassAfter: pmAmmImpliedProbPass(newRPass, newRFail, lDynamic).probPass,
  };
}

export interface LvrComparisonPoint {
  timeRemainingFrac: number;
  cpmmLvrRate: number;
  staticPmAmmLvrRate: number;
  dynamicPmAmmLvrRate: number;
  lvrSavingsPct: number;
}

/**
 * Quantitatively compares instantaneous LVR rate across remaining time-to-expiry (T - t)/T:
 * - Static CPMM near expiry suffers unbounded LVR blowup proportional to 1 / (T - t) as outcome converges to {0, 1}.
 * - Static pm-AMM normalizes probability-space curvature via phi(Phi^-1(P))^2.
 * - Dynamic pm-AMM with L(t) = L_0 * sqrt((T - t)/T) maintains UNIFORM bounded LVR rate = 1 / (2 * T) of pool value!
 */
export function comparePmAmmVsCpmmLvr(params?: {
  impliedProb?: number;
  volatilityAnnual?: number;
  steps?: number;
}): LvrComparisonPoint[] {
  const p = Math.min(0.95, Math.max(0.05, params?.impliedProb ?? 0.5));
  const sigma = params?.volatilityAnnual ?? 0.8;
  const steps = Math.max(4, params?.steps ?? 10);
  const points: LvrComparisonPoint[] = [];

  for (let i = 0; i < steps; i++) {
    const tau = Math.max(0.02, 1 - (i / (steps - 1)) * 0.98);
    // Binary option spot price variance scales as O(1 / tau) near expiry
    const binaryPriceVar = (sigma * sigma * p * (1 - p)) / (2 * Math.PI * tau);
    // CPMM LVR proportional to sqrt(p*(1-p)) * var -> diverges as tau -> 0
    const cpmmLvrRate = (binaryPriceVar / (4 * Math.sqrt(p * (1 - p)))) * 100;
    // Static pm-AMM scales as 1 / (2 * sqrt(tau))
    const staticPmAmmLvrRate = (sigma * sigma * 0.125 / Math.sqrt(tau)) * 100;
    // Dynamic pm-AMM with L(t) ~ sqrt(tau) holds LVR fraction bounded & uniform!
    const dynamicPmAmmLvrRate = (sigma * sigma * 0.125) * 100;
    const lvrSavingsPct =
      cpmmLvrRate > 0 ? Math.max(0, (1 - dynamicPmAmmLvrRate / cpmmLvrRate) * 100) : 0;

    points.push({
      timeRemainingFrac: Number(tau.toFixed(4)),
      cpmmLvrRate: Number(cpmmLvrRate.toFixed(4)),
      staticPmAmmLvrRate: Number(staticPmAmmLvrRate.toFixed(4)),
      dynamicPmAmmLvrRate: Number(dynamicPmAmmLvrRate.toFixed(4)),
      lvrSavingsPct: Number(lvrSavingsPct.toFixed(2)),
    });
  }
  return points;
}

// ============================================================================
// 8. Hawkeye Pre-Trade Margin Health Preview (Phoenix Perps & BlenderVenue)
// ============================================================================

export interface HawkeyeMarginInput {
  collateralQuote: number;
  signedBaseSize: number; // negative = short
  entryPrice: number;
  markPrice: number;
  initMarginBps: number;
  maintMarginBps: number;
  unrealizedFundingQuote?: number;
}

export interface HawkeyeMarginPreview {
  equityQuote: number;
  notionalQuote: number;
  effectiveLeverage: number;
  marginRatioBps: number;
  healthFactor: number;
  initialMarginRequired: number;
  maintenanceMarginRequired: number;
  freeCollateralQuote: number;
  liquidationPrice: number | null;
  distanceToLiquidationBps: number;
  status: "HEALTHY" | "WARNING" | "LIQUIDATABLE";
}

export function previewHawkeyeMarginHealth(
  input: HawkeyeMarginInput,
): HawkeyeMarginPreview {
  const funding = input.unrealizedFundingQuote ?? 0;
  const pricePnl = input.signedBaseSize * (input.markPrice - input.entryPrice);
  const equityQuote = Math.max(0, input.collateralQuote + pricePnl + funding);
  const absSize = Math.abs(input.signedBaseSize);
  const notionalQuote = absSize * input.markPrice;

  if (absSize === 0 || notionalQuote === 0) {
    return {
      equityQuote,
      notionalQuote: 0,
      effectiveLeverage: 0,
      marginRatioBps: 100_000,
      healthFactor: Infinity,
      initialMarginRequired: 0,
      maintenanceMarginRequired: 0,
      freeCollateralQuote: equityQuote,
      liquidationPrice: null,
      distanceToLiquidationBps: 100_000,
      status: "HEALTHY",
    };
  }

  const mmFrac = input.maintMarginBps / 10_000;
  const imFrac = input.initMarginBps / 10_000;
  const initialMarginRequired = notionalQuote * imFrac;
  const maintenanceMarginRequired = notionalQuote * mmFrac;
  const effectiveLeverage = equityQuote > 0 ? notionalQuote / equityQuote : HARD_MAX_LEVERAGE_BPS / MIN_LEVERAGE_BPS;
  const marginRatioBps = Math.floor((equityQuote / notionalQuote) * 10_000);
  const healthFactor = maintenanceMarginRequired > 0 ? equityQuote / maintenanceMarginRequired : Infinity;
  const freeCollateralQuote = Math.max(0, equityQuote - initialMarginRequired);

  // Solve: collateral + funding + signedSize * (P_liq - entry) = mmFrac * absSize * P_liq
  let liquidationPrice: number | null = null;
  if (input.signedBaseSize < 0) {
    // Short: collateral + funding + absSize * entry - absSize * P_liq = mmFrac * absSize * P_liq
    const numerator = input.collateralQuote + funding + absSize * input.entryPrice;
    const denom = absSize * (1 + mmFrac);
    liquidationPrice = Math.max(0, numerator / denom);
  } else {
    // Long: collateral + funding - absSize * entry + absSize * P_liq = mmFrac * absSize * P_liq
    const numerator = absSize * input.entryPrice - (input.collateralQuote + funding);
    const denom = absSize * (1 - mmFrac);
    liquidationPrice = denom > 0 ? Math.max(0, numerator / denom) : 0;
  }

  const distanceToLiquidationBps =
    liquidationPrice !== null && input.markPrice > 0
      ? Math.round((Math.abs(liquidationPrice - input.markPrice) / input.markPrice) * 10_000)
      : 0;

  let status: "HEALTHY" | "WARNING" | "LIQUIDATABLE" = "HEALTHY";
  if (marginRatioBps < input.maintMarginBps || healthFactor < 1.0) {
    status = "LIQUIDATABLE";
  } else if (marginRatioBps < input.initMarginBps || healthFactor < 1.35) {
    status = "WARNING";
  }

  return {
    equityQuote,
    notionalQuote,
    effectiveLeverage: Number(effectiveLeverage.toFixed(4)),
    marginRatioBps,
    healthFactor: Number(healthFactor.toFixed(4)),
    initialMarginRequired,
    maintenanceMarginRequired,
    freeCollateralQuote,
    liquidationPrice: liquidationPrice !== null ? Number(liquidationPrice.toFixed(4)) : null,
    distanceToLiquidationBps,
    status,
  };
}

// ============================================================================
// 9. Bidirectional Reverse Cash-and-Carry, Hybrid Borrow-LP Gamma (f_LP > 100%)
//    & Multi-Venue Split-Delta Conservation (Additive Lean T35-T38 Mirror)
// ============================================================================

export interface ReverseCashAndCarrySplit {
  /** Fraction of equity posted as borrow-bank collateral (WAD, 10^9) */
  fBorrowCollateralWad: bigint;
  /** Fraction of equity posted as LONG perp margin (WAD, 10^9) */
  fLongPerpMarginWad: bigint;
  /** Notional short-spot borrowed & sold (WAD multiple of equity) */
  borrowedBaseNotionalWad: bigint;
  /** Notional LONG perp exposure matching borrowedBaseNotionalWad */
  longPerpNotionalWad: bigint;
  /** Exact net delta residual in WAD (0 or <= 1 bps) */
  netDeltaResidualWad: bigint;
}

/**
 * Reverse Cash-and-Carry (negative funding harvest: shorts pay longs!):
 * Posts `E_col` in a permissionless bank (Marginfi v2 / VenueBank / Project 0 / Kamino)
 * at LTV `ltvBps` to borrow & sell `Q = ltv * E_col` base spot (creating -Q delta),
 * paired with `E_perp` margin in a `L`-levered LONG perp (+L * E_perp = +Q delta).
 * Exact delta neutrality: `ltv * E_col = L * E_perp` =>
 *   f_col = L / (L + ltv),   f_perp = ltv / (L + ltv).
 */
export function computeReverseCashAndCarrySplitWad(
  longLeverageBps: bigint | number,
  borrowLtvBps: bigint | number,
): ReverseCashAndCarrySplit {
  const L = BigInt(longLeverageBps);
  const ltv = BigInt(borrowLtvBps);
  if (L <= 0n) throw new RangeError(`longLeverageBps must be > 0, got ${L}`);
  if (ltv <= 0n || ltv >= BPS) {
    throw new RangeError(`borrowLtvBps must be in (0, 10000), got ${ltv}`);
  }
  const fBorrowCollateralWad = (L * SPLIT_SCALE) / (L + ltv);
  const fLongPerpMarginWad = SPLIT_SCALE - fBorrowCollateralWad;
  const borrowedBaseNotionalWad = (fBorrowCollateralWad * ltv) / BPS;
  const longPerpNotionalWad = (fLongPerpMarginWad * L) / BPS;
  const netDeltaResidualWad = absBigInt(
    longPerpNotionalWad - borrowedBaseNotionalWad,
  );

  return {
    fBorrowCollateralWad,
    fLongPerpMarginWad,
    borrowedBaseNotionalWad,
    longPerpNotionalWad,
    netDeltaResidualWad,
  };
}

export interface HybridBorrowLpGammaSplit {
  /** Effective LP exposure as multiple of equity in BPS (can exceed 10_000 = 100%!) */
  effectiveLpExposureBps: bigint;
  /** Static base borrowed from lending bank (Marginfi v2 / Kamino / VenueBank / DefiTuna) as BPS of equity */
  borrowedBaseBps: bigint;
  /** Dynamic perp hedge notional (for CLMM gamma / residual delta) as BPS of equity */
  perpHedgeNotionalBps: bigint;
  /** Perp margin allocated as BPS of equity */
  perpMarginBps: bigint;
  /** Net directional delta residual in BPS (exact 0 in continuous limit) */
  netDeltaResidualBps: bigint;
}

/**
 * Hybrid Borrow-Base + Perp Gamma Delta-Neutral Split (pushes f_LP > 100%!):
 * When an LP position can be pledged as collateral (kTokens / Loopscale / DefiTuna / Marginfi v2 / p0)
 * at effective LP LTV `lpLtvBps`, a fraction `borrowShareBps` of base weight `w_b` is borrowed directly
 * from a permissionless lending bank while the remaining gamma delta `(1 - borrowShare) * w_b` is hedged
 * via `L`-levered perp!
 *
 * Solving conservation:
 *   Equity = E_lp_own + E_perp_margin
 *   LP_total = E_lp_own + Borrowed_base  where Borrowed_base = alpha * w_b * LP_total (capped by lpLtvBps)
 *   Perp_margin = ((1 - alpha) * w_b * LP_total) / L
 *   => LP_total / Equity = 1 / (1 - alpha * w_b + (1 - alpha) * w_b / L)
 * Notice: when alpha > 0 and L > 1, denominator < 1 => effective f_LP STRICTLY EXCEEDS 100%!
 */
export function computeHybridBorrowLpGammaSplit(args: {
  wbBps: bigint | number;
  perpLeverageBps: bigint | number;
  lpCollateralLtvBps: bigint | number;
  borrowHedgeShareBps: bigint | number;
}): HybridBorrowLpGammaSplit {
  const wb = BigInt(args.wbBps);
  const L = BigInt(args.perpLeverageBps);
  const ltv = BigInt(args.lpCollateralLtvBps);
  const alpha = BigInt(args.borrowHedgeShareBps);

  if (wb < 0n || wb > BPS) throw new RangeError(`wbBps out of [0, 10000]: ${wb}`);
  if (L < BPS) throw new RangeError(`perpLeverageBps must be >= 10000: ${L}`);
  if (ltv < 0n || ltv >= BPS) throw new RangeError(`lpCollateralLtvBps out of [0, 9999]: ${ltv}`);
  if (alpha < 0n || alpha > BPS) throw new RangeError(`borrowHedgeShareBps out of [0, 10000]: ${alpha}`);

  // Cap effective borrowed base fraction at LP LTV ceiling
  const rawBorrowFracBps = (alpha * wb) / BPS;
  const borrowFracBps = rawBorrowFracBps > ltv ? ltv : rawBorrowFracBps;
  const residualDeltaFracBps = wb > borrowFracBps ? wb - borrowFracBps : 0n;

  // Denominator in WAD: (1 - borrowFrac) + residualDeltaFrac / L
  const oneMinusBorrowWad = ((BPS - borrowFracBps) * SPLIT_SCALE) / BPS;
  const perpMarginPerLpWad = (residualDeltaFracBps * SPLIT_SCALE) / L;
  const denomWad = oneMinusBorrowWad + perpMarginPerLpWad;

  const effectiveLpExposureBps = denomWad > 0n ? (BPS * SPLIT_SCALE) / denomWad : BPS;
  const borrowedBaseBps = (effectiveLpExposureBps * borrowFracBps) / BPS;
  const perpHedgeNotionalBps = (effectiveLpExposureBps * residualDeltaFracBps) / BPS;
  const perpMarginBps = (perpHedgeNotionalBps * BPS) / L;

  const longDeltaBps = (effectiveLpExposureBps * wb) / BPS;
  const shortDeltaBps = borrowedBaseBps + perpHedgeNotionalBps;
  const netDeltaResidualBps = absBigInt(longDeltaBps - shortDeltaBps);

  return {
    effectiveLpExposureBps,
    borrowedBaseBps,
    perpHedgeNotionalBps,
    perpMarginBps,
    netDeltaResidualBps,
  };
}

export interface VenueDeltaSliceInput {
  venueId: string;
  maxCapacityQuote: bigint;
  netYieldBpsPerYear: number; // positive = earned (e.g. funding received minus borrow cost)
}

export interface VenueDeltaSliceAllocation {
  venueId: string;
  allocatedDeltaQuote: bigint;
  shareBps: number;
  netYieldBpsPerYear: number;
}

/**
 * Multi-Venue Split-Delta Conservation Allocator (Lean T38 mirror):
 * Distributes `targetDeltaQuote` across venues sorted by highest `netYieldBpsPerYear`
 * subject to `maxCapacityQuote`, guaranteeing EXACT conservation:
 *   sum(allocatedDeltaQuote) == min(targetDeltaQuote, sum(maxCapacityQuote)).
 */
export function allocateMultiVenueSplitDelta(
  targetDeltaQuote: bigint,
  venues: VenueDeltaSliceInput[],
): {
  allocations: VenueDeltaSliceAllocation[];
  totalAllocatedQuote: bigint;
  unfilledDeltaQuote: bigint;
  blendedYieldBpsPerYear: number;
} {
  if (targetDeltaQuote < 0n) {
    throw new RangeError("targetDeltaQuote must be non-negative");
  }
  const sorted = [...venues].sort(
    (a, b) => b.netYieldBpsPerYear - a.netYieldBpsPerYear,
  );
  let remaining = targetDeltaQuote;
  let totalAllocatedQuote = 0n;
  let weightedYieldNum = 0n;
  const allocations: VenueDeltaSliceAllocation[] = [];

  for (const v of sorted) {
    if (remaining <= 0n || v.maxCapacityQuote <= 0n) {
      allocations.push({
        venueId: v.venueId,
        allocatedDeltaQuote: 0n,
        shareBps: 0,
        netYieldBpsPerYear: v.netYieldBpsPerYear,
      });
      continue;
    }
    const take = remaining < v.maxCapacityQuote ? remaining : v.maxCapacityQuote;
    remaining -= take;
    totalAllocatedQuote += take;
    weightedYieldNum += take * BigInt(Math.round(v.netYieldBpsPerYear));
    allocations.push({
      venueId: v.venueId,
      allocatedDeltaQuote: take,
      shareBps: 0,
      netYieldBpsPerYear: v.netYieldBpsPerYear,
    });
  }

  for (const a of allocations) {
    a.shareBps =
      totalAllocatedQuote > 0n
        ? Number((a.allocatedDeltaQuote * BPS) / totalAllocatedQuote)
        : 0;
  }

  const blendedYieldBpsPerYear =
    totalAllocatedQuote > 0n
      ? Number(weightedYieldNum / totalAllocatedQuote)
      : 0;

  return {
    allocations,
    totalAllocatedQuote,
    unfilledDeltaQuote: remaining,
    blendedYieldBpsPerYear,
  };
}
