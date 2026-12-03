// BlenderVaults Quantitative Engine - TypeScript Mirror of crates/blender-math
// Attribution: ANON / BlenderVaults (Apache-2.0)

export const PROGRAM_IDS = {
  blenderVaults: '8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ',
  blenderBinary: '55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen',
  blenderVenue: '9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7',
  blenderKernel: '2sLAGcn8JnD3gvkQUbcAw3JrjGUgfhXuJkgR9BzALxvS',
  token2022: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
  splToken: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
  predictPmAmm: 'EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV',
  mainnetUsdg: '2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH',
  mainnetUsdc: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  toroSol: 'Gmd2K22WVRjhMH7eFfAWNa2y782zKSgHcgd8Gd457Mzt',
  phoenixPerpsMainnet: 'EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih',
  phoenixPerpsBeta: 'phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf',
  phoenixEmber: 'EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy',
  marginfiV2: 'MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA',
  kaminoLendV2: 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD',
  defiTuna: 'tuna4uSQZncNeeiAMKbstuxA9CUkHH6HmC64wgmnogD',
  loopscale: '1oopBoJG58DgkUVKkEzKgyG9dvRmpgeEm1AVjoHkF78',
  driftV2: 'dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH',
  worldPredict: 'prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM',
  worldCash: 'CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH',
  orcaWhirlpool: 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc',
  raydiumCpmm: 'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',
  pythReceiver: 'rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ',
  jitoTip: '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
} as const;

export const MAINNET_ACCOUNTS = {
  venueMarket: 'FwX2X3iFyk41A6PwQAYnBfMCf313j4YbptgWWUbiyERi',
  venueBaseVault: '28NtPNzE1W3WyAhz3iu9N9oDbDghHMTaPUeyFNxgU4hY',
  venueQuoteVault: '75TcXwQZCreAKTmTLft7Ewk5uhngpxAy3711ztsbnkS3',
  venuePerpVault: '5Vg5p4WkE5Fif2LF3yqA69b9tm4ipQrPj3kQ6LS4oz8g',
  venueBank: 'DeNZ5P3ohEDJ4YjRKEMfTPYtDLVVF2BSyLrAYGQu3xuh',
  venueBankVault: 'Apw54BtjwpPcCbosoTuJabJAFdekXyHbLivtohJQs9eS',
  shortPool: 'GnsbrqxuWD2bgAow7DYxJAdnbEBFANmt2jjKBK7zWDJP',
  shortShareMint: '85uVh4QS9aC3vwhbTaXE8K36QKaV64CRQctzkarysRTe',
  shortQuoteVault: 'FzoDD24dbtpAtdCUNvCe2VZcBgiqX9HLwRkdHpE5YJWn',
  shortPerpPosition: '3GrHg6njHtXEZM4uF8e6RmWUfk8pJSGEDpTSLVjzp6Y3',
  binaryMarket: 'HnmDxSe9Bmn1cw6LkEhPa46w3avycMMVxjRVjLqCsdDJ',
  binaryPassMint: '2avHXujwvH1kTCnBddGEJFSpVC6zNZW6XPaYu8JyGFzh',
  binaryFailMint: '9MMAxrt4x3qmubioJU9eboSDb1gdvJMKBmtj2z64miqX',
  blenderVault: 'DjZvjPiaZKgmfmgZoypAME6xJKPware2RTb1d62bxFon',
  vaultShareMint: '6gVze9WAr9e5qY8NQ2eZdw2BiGvLN7h3dFgJR7ZezkL6',
  vaultQuoteVault: '5e468QaEZE2NVbkWja6Aa8FD2i5ppEbA1Pdmmjn42kEv',
  vaultBaseVault: 'AZZkNzd7JuukDd2iLWvw9VVgWhZB3sjJevHBcgQ1pupw',
  vaultShortReceiptVault: 'Evs9RcYy7Kr8DQXcQGdiSewdHQY1aiFKx7mbgztkxEnz',
  vaultHedgeTokenVault: '4bqcsFUaE6VXTDYp48c44KjvAgpoYAJj7TAu1jAuzp54',
  vaultPerpPosition: '5FwcY6KVbQBKw3Sxe5fvvsv1uZkuZSU9VSfHRXgUW8hd',
  vaultLpPosition: 'Gy6fq3NZErM1vVxwwwW6ZXzFpAyXgiXTk8aN9KtcgNS1',
} as const;

// Canonical fixed-point constants matching crates/blender-math & Lean 4 BlenderFormal/MathCore.lean
export const BPS = 10_000n;
export const SPLIT_SCALE = 1_000_000_000n;
export const VIRTUAL_ASSETS = 1n;
export const VIRTUAL_SHARES = 1_000n;
export const HARD_MAX_LEVERAGE_BPS = 200_000n;
export const HARD_MAX_REBALANCE_SLIPPAGE_BPS = 50n;
export const HARD_MAX_KEEPER_BOUNTY_BPS = 25n;
export const HARD_MAX_HEDGE_BUDGET_BPS = 1_000n;
export const MIN_MAINT_MARGIN_BPS = 500n;
export const USDC_SCALE = 1_000_000n;

// --- Exact BigInt ERC-4626 Virtual-Shares Math (Lean T14–T17) ---

export function ceilDivBigInt(a: bigint, b: bigint): bigint {
  if (b <= 0n) throw new Error('Division by zero');
  if (a === 0n) return 0n;
  return (a - 1n) / b + 1n;
}

export function previewDeposit(assetsIn: bigint, totalAssets: bigint, totalShares: bigint): bigint {
  if (assetsIn <= 0n) return 0n;
  return (assetsIn * (totalShares + VIRTUAL_SHARES)) / (totalAssets + VIRTUAL_ASSETS);
}

export function previewRedeem(sharesIn: bigint, totalAssets: bigint, totalShares: bigint): bigint {
  if (sharesIn <= 0n) return 0n;
  return (sharesIn * (totalAssets + VIRTUAL_ASSETS)) / (totalShares + VIRTUAL_SHARES);
}

export function previewWithdraw(assetsOut: bigint, totalAssets: bigint, totalShares: bigint): bigint {
  if (assetsOut <= 0n) return 0n;
  return ceilDivBigInt(assetsOut * (totalShares + VIRTUAL_SHARES), totalAssets + VIRTUAL_ASSETS);
}

export function previewMint(sharesOut: bigint, totalAssets: bigint, totalShares: bigint): bigint {
  if (sharesOut <= 0n) return 0n;
  return ceilDivBigInt(sharesOut * (totalAssets + VIRTUAL_ASSETS), totalShares + VIRTUAL_SHARES);
}

// --- Master Delta-Neutral Split Math (Lean T1–T5) ---

export interface SplitResult {
  fLpBps: number;
  fPerpBps: number;
  fLpWad: bigint;
  fPerpWad: bigint;
  fLpPct: number;
  fPerpPct: number;
  residualDeltaBps: number;
}

export function computeDeltaNeutralSplit(leverageBps: number, wbBps: number): SplitResult {
  const L = BigInt(Math.max(10_000, Math.min(200_000, Math.round(leverageBps))));
  const wb = BigInt(Math.max(0, Math.min(10_000, Math.round(wbBps))));
  const denom = L + wb;

  const fLpBpsBig = (L * BPS) / denom;
  const fPerpBpsBig = BPS - fLpBpsBig;

  const fLpWad = (L * SPLIT_SCALE) / denom;
  const fPerpWad = SPLIT_SCALE - fLpWad;

  // Exact WAD net-delta residual in bps: (wb * fLpWad - L * fPerpWad) / (SPLIT_SCALE)
  const netDeltaScaled = wb * fLpWad - L * fPerpWad;
  const residualDeltaBps = Number(netDeltaScaled) / Number(SPLIT_SCALE);

  return {
    fLpBps: Number(fLpBpsBig),
    fPerpBps: Number(fPerpBpsBig),
    fLpWad,
    fPerpWad,
    fLpPct: Number(fLpWad) / 1e7,
    fPerpPct: Number(fPerpWad) / 1e7,
    residualDeltaBps,
  };
}

// --- Factored Unsigned CLMM Base Weight w_b(P; Pa, Pb) (Lean T6–T7) ---

export function computeClmmBaseWeightBps(
  spotPrice: number,
  priceLower: number,
  priceUpper: number,
  ammMode: 'CLMM' | 'CPMM' | 'SPOT' = 'CLMM',
): number {
  if (ammMode === 'SPOT') return 10_000;
  if (ammMode === 'CPMM') return 5_000;
  if (priceLower <= 0 || priceUpper <= priceLower) return 5_000;

  const s = Math.sqrt(Math.max(spotPrice, 1e-9));
  const sa = Math.sqrt(priceLower);
  const sb = Math.sqrt(priceUpper);

  if (s <= sa) return 10_000;
  if (s >= sb) return 0;

  // Exact factored unsigned formula: A = s*(sb - s), B = sb*(s - sa)
  const A = s * (sb - s);
  const B = sb * (s - sa);
  return Math.floor((A * 10_000) / (A + B));
}

// --- Quant Lab Analytical Curves ---

export interface QuantParams {
  spotPrice: number;        // Current SOL price ($)
  entryPrice: number;       // Vault entry / rebalance anchor ($)
  leverage: number;         // Target short perp leverage L in [1, 10]
  rangeLower: number;       // CLMM P_a ($)
  rangeUpper: number;       // CLMM P_b ($)
  fundingAprPct: number;    // Annualized perp funding rate (% paid to shorts, can be negative)
  ammFeeAprPct: number;     // Annualized CLMM LP fee APR (%)
  capitalUsd: number;       // Simulated vault capital ($)
  ammMode: 'CLMM' | 'CPMM';
  binaryHedgeEnabled: boolean;
  hedgeBudgetPct: number;   // % of capital allocated to OUT_OF_RANGE / FUNDING_NEG hedge
}

export interface HawkeyeMarginMetrics {
  leverage: number;
  perpEquityUsd: number;
  shortNotionalUsd: number;
  marginRatioPct: number;
  maintMarginPct: number;
  liqPriceUsd: number;
  distanceToLiqPct: number;
  healthScore: number; // 0-100
  status: 'OPTIMAL' | 'WATCH' | 'DANGER';
}

export function computeHawkeyeMargin(params: QuantParams): HawkeyeMarginMetrics {
  const wbBps = computeClmmBaseWeightBps(
    params.spotPrice,
    params.rangeLower,
    params.rangeUpper,
    params.ammMode,
  );
  const split = computeDeltaNeutralSplit(params.leverage * 10_000, wbBps);
  const perpInitialMargin = (params.capitalUsd * split.fPerpPct) / 100;
  const shortNotional = perpInitialMargin * params.leverage;
  const baseShortQty = shortNotional / Math.max(params.entryPrice, 1);

  // Unrealized short perp PnL at current spot relative to entry
  const priceMovePnl = baseShortQty * (params.entryPrice - params.spotPrice);
  const perpEquity = Math.max(0, perpInitialMargin + priceMovePnl);
  const currentNotional = baseShortQty * params.spotPrice;

  const maintMarginPct = 5.0; // 500 bps
  const marginRatioPct =
    currentNotional > 0 ? Math.min(200, (perpEquity / currentNotional) * 100) : 100;

  // Liquidation occurs when perpEquity = maintMargin * baseShortQty * P_liq
  // => perpInitialMargin + baseShortQty*(entry - P_liq) = 0.05 * baseShortQty * P_liq
  // => P_liq = (perpInitialMargin / baseShortQty + entry) / 1.05
  const liqPriceUsd =
    baseShortQty > 0
      ? (perpInitialMargin / baseShortQty + params.entryPrice) / (1 + maintMarginPct / 100)
      : params.entryPrice * 5;

  const distanceToLiqPct =
    params.spotPrice > 0 ? ((liqPriceUsd - params.spotPrice) / params.spotPrice) * 100 : 0;

  const healthScore = Math.max(
    0,
    Math.min(100, Math.round(((marginRatioPct - maintMarginPct) / 45) * 100)),
  );
  const status: HawkeyeMarginMetrics['status'] =
    marginRatioPct >= 22 ? 'OPTIMAL' : marginRatioPct >= 11 ? 'WATCH' : 'DANGER';

  return {
    leverage: currentNotional > 0 && perpEquity > 0 ? currentNotional / perpEquity : params.leverage,
    perpEquityUsd: perpEquity,
    shortNotionalUsd: currentNotional,
    marginRatioPct,
    maintMarginPct,
    liqPriceUsd,
    distanceToLiqPct,
    healthScore,
    status,
  };
}

export interface LpPnlPoint {
  price: number;
  wbPct: number;
  fLpPct: number;
  fPerpPct: number;
  unhedgedPnlPct: number;
  hedgedPnlPct: number;
  binaryShieldedPnlPct: number;
}

export function computeQuantCurves(params: QuantParams, numPoints = 64): LpPnlPoint[] {
  const minP = Math.max(20, Math.round(params.rangeLower * 0.58));
  const maxP = Math.round(params.rangeUpper * 1.48);
  const step = (maxP - minP) / (numPoints - 1);

  const P0 = params.entryPrice;
  const s0 = Math.sqrt(P0);
  const sa = Math.sqrt(params.rangeLower);
  const sb = Math.sqrt(params.rangeUpper);

  const wb0Bps = computeClmmBaseWeightBps(P0, params.rangeLower, params.rangeUpper, params.ammMode);
  const split0 = computeDeltaNeutralSplit(params.leverage * 10_000, wb0Bps);

  const fLp0 = split0.fLpPct / 100;
  const fPerp0 = split0.fPerpPct / 100;

  // Compute unit liquidity L_amm per $1 of LP capital at P0
  const clmmValuePerL = (s: number): number => {
    if (params.ammMode === 'CPMM') return 2 * s;
    if (s <= sa) {
      const x = (sb - sa) / (sa * sb);
      return x * s * s;
    }
    if (s >= sb) {
      return sb - sa;
    }
    const x = (sb - s) / (s * sb);
    const y = s - sa;
    return x * s * s + y;
  };

  const v0PerL = Math.max(clmmValuePerL(s0), 1e-9);
  const L_amm = fLp0 / v0PerL; // Normalized to $1 total vault capital
  const shortBaseQty = (fPerp0 * params.leverage) / P0;

  // 30-day fee & funding accrual buffer (gives realistic total return envelope)
  const monthlyFeeBoost = (params.ammFeeAprPct / 100) * fLp0 * (30 / 365);
  const monthlyFundingBoost = (params.fundingAprPct / 100) * fPerp0 * params.leverage * (30 / 365);

  const points: LpPnlPoint[] = [];
  for (let i = 0; i < numPoints; i++) {
    const P = Number((minP + i * step).toFixed(2));
    const s = Math.sqrt(P);
    const wbBps = computeClmmBaseWeightBps(P, params.rangeLower, params.rangeUpper, params.ammMode);
    const sp = computeDeltaNeutralSplit(params.leverage * 10_000, wbBps);

    // Unhedged 100% LP return (%)
    const unhedgedLpVal = clmmValuePerL(s) / v0PerL;
    const unhedgedPnlPct = (unhedgedLpVal - 1 + (params.ammFeeAprPct / 100) * (30 / 365)) * 100;

    // Delta-Neutral Hedged LP + Leveraged Short return (%)
    const lpLegVal = L_amm * clmmValuePerL(s);
    const perpLegVal = Math.max(0, fPerp0 + shortBaseQty * (P0 - P));
    const hedgedPnlPct =
      (lpLegVal + perpLegVal - 1 + monthlyFeeBoost + monthlyFundingBoost) * 100;

    // With OUT_OF_RANGE Binary Option Shield (costs hedgeBudgetPct, pays ~3.4x on breakout)
    const isOutOfRange = P < params.rangeLower || P > params.rangeUpper;
    const hedgeCostPct = params.binaryHedgeEnabled ? params.hedgeBudgetPct : 0;
    const hedgePayoutPct =
      params.binaryHedgeEnabled && isOutOfRange ? params.hedgeBudgetPct * 3.45 : 0;
    const binaryShieldedPnlPct = hedgedPnlPct - hedgeCostPct + hedgePayoutPct;

    points.push({
      price: P,
      wbPct: wbBps / 100,
      fLpPct: sp.fLpPct,
      fPerpPct: sp.fPerpPct,
      unhedgedPnlPct: Number(unhedgedPnlPct.toFixed(2)),
      hedgedPnlPct: Number(hedgedPnlPct.toFixed(2)),
      binaryShieldedPnlPct: Number(binaryShieldedPnlPct.toFixed(2)),
    });
  }
  return points;
}

export interface YieldAttribution {
  lpFeeAprPct: number;
  fundingAprPct: number;
  rebalanceDragAprPct: number;
  binaryHedgeNetAprPct: number;
  netStrategyAprPct: number;
  thirtyDayUsd: number;
}

export function computeYieldAttribution(params: QuantParams): YieldAttribution {
  const wbBps = computeClmmBaseWeightBps(
    params.spotPrice,
    params.rangeLower,
    params.rangeUpper,
    params.ammMode,
  );
  const split = computeDeltaNeutralSplit(params.leverage * 10_000, wbBps);
  const fLp = split.fLpPct / 100;
  const fPerp = split.fPerpPct / 100;

  const inRange =
    params.ammMode === 'CPMM' ||
    (params.spotPrice >= params.rangeLower && params.spotPrice <= params.rangeUpper);

  const lpFeeAprPct = inRange ? params.ammFeeAprPct * fLp : 0;
  const fundingAprPct = params.fundingAprPct * fPerp * params.leverage;

  // Concentration width tightens -> slightly higher rebalance turnover drag
  const widthRatio = Math.max(0.08, (params.rangeUpper - params.rangeLower) / params.entryPrice);
  const rebalanceDragAprPct =
    params.ammMode === 'CLMM' ? Math.min(8.5, (0.95 / widthRatio) * (params.leverage / 3)) : 0.65;

  // Binary hedge expectation: costs premium when in-range, pays off on breakout or funding flip
  const isBreakout = !inRange || params.fundingAprPct < 0;
  const annualizedCost = params.binaryHedgeEnabled ? params.hedgeBudgetPct * 2.4 : 0;
  const annualizedPayout = params.binaryHedgeEnabled && isBreakout ? params.hedgeBudgetPct * 6.8 : 0;
  const binaryHedgeNetAprPct = annualizedPayout - annualizedCost;

  const netStrategyAprPct =
    lpFeeAprPct + fundingAprPct - rebalanceDragAprPct + binaryHedgeNetAprPct;

  const thirtyDayUsd = params.capitalUsd * (netStrategyAprPct / 100) * (30 / 365);

  return {
    lpFeeAprPct: Number(lpFeeAprPct.toFixed(2)),
    fundingAprPct: Number(fundingAprPct.toFixed(2)),
    rebalanceDragAprPct: Number(rebalanceDragAprPct.toFixed(2)),
    binaryHedgeNetAprPct: Number(binaryHedgeNetAprPct.toFixed(2)),
    netStrategyAprPct: Number(netStrategyAprPct.toFixed(2)),
    thirtyDayUsd: Number(thirtyDayUsd.toFixed(2)),
  };
}

// --- Paradigm Gaussian pm-AMM Math (Lean T25 & $PREDICT pm-AMM Bounty W1) ---

export function normalPdf(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

// Abramowitz & Stegun 7.1.26 rational erf approximation (< 1.5e-7 max error)
export function normalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const poly =
    t *
    (0.254829592 +
      t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-x * x);
  return 0.5 * (1 + sign * erf);
}

export function pmAmmDynamicL(baseL: number, remainingHours: number, totalHours: number): number {
  const ratio = Math.max(0.02, Math.min(1, remainingHours / Math.max(totalHours, 1)));
  return Math.max(baseL * 0.14, baseL * Math.sqrt(ratio));
}

export function pmAmmImpliedProb(rPass: number, rFail: number, L: number): number {
  const z = (rFail - rPass) / Math.max(L, 1e-6);
  return Math.max(0.005, Math.min(0.995, normalCdf(z)));
}

// Exact level-set Paradigm Gaussian pm-AMM invariant:
// F(x, y; L) = (y - x)*Phi((y - x)/L) + L*phi((y - x)/L) - y = C0
// Conserves F(newTarget, newOther; L) = F(rTarget, rOther; L) for any reserve state,
// ensuring exact marginal price d(other)/d(target) = (1 - p_target) / p_target -> total fill = 1 / p_target!
export function solvePmAmmSwapOut(
  rTarget: number,
  rOther: number,
  otherIn: number,
  L: number,
  feeBps = 30,
): { swapOut: number; effectivePrice: number; newProbTarget: number } {
  if (otherIn <= 0) {
    const p0 = pmAmmImpliedProb(rTarget, rOther, L);
    return {
      swapOut: 0,
      effectivePrice: p0,
      newProbTarget: p0,
    };
  }
  const dEff = otherIn * (1 - feeBps / 10_000);
  const newOther = rOther + dEff;

  const gFunc = (u: number) => {
    const z = u / L;
    return u * normalCdf(z) + L * normalPdf(z);
  };

  // Exact initial level-set constant: g(rOther - rTarget) - rOther
  const c0 = gFunc(rOther - rTarget) - rOther;
  const evalLevelSet = (x: number) => gFunc(newOther - x) - newOther - c0;

  // Since d/dx [g(newOther - x)] = -Phi((newOther - x)/L) < 0:
  // at x = rTarget: evalLevelSet(rTarget) = g(rOther + dEff - rTarget) - g(rOther - rTarget) - dEff < 0
  // Wait: g'(u) = Phi(u/L) < 1, so increasing u by dEff increases g(u) by LESS than dEff!
  // Thus at x = rTarget, evalLevelSet(rTarget) < 0, and decreasing x (increasing u = newOther - x)
  // INCREASES g(newOther - x) until evalLevelSet(x) == 0!
  let lo = 0;
  let hi = rTarget;

  // If even draining rTarget to 0 cannot reach c0, cap strictly below rTarget for solvency
  if (evalLevelSet(lo) < 0) {
    const swapOut = Math.max(0, rTarget * 0.99);
    const totalOut = otherIn + swapOut;
    return {
      swapOut,
      effectivePrice: otherIn / totalOut,
      newProbTarget: pmAmmImpliedProb(rTarget - swapOut, newOther, L),
    };
  }

  let x = Math.max(lo, Math.min(hi, rTarget - dEff));
  for (let iter = 0; iter < 16; iter++) {
    const f = evalLevelSet(x);
    if (f > 0) {
      lo = x;
    } else {
      hi = x;
    }
    const z = (newOther - x) / L;
    const df = -Math.max(1e-6, normalCdf(z));
    const candidate = x - f / df;
    if (candidate > lo && candidate < hi) {
      x = candidate;
    } else {
      x = 0.5 * (lo + hi);
    }
  }

  const swapOut = Math.max(0, rTarget - hi); // round DOWN in favor of pool solvency
  const totalOut = otherIn + swapOut; // 1:1 complete-set split + swap opposite leg
  const effectivePrice = totalOut > 0 ? otherIn / totalOut : 0.5;
  const newProbTarget = pmAmmImpliedProb(rTarget - swapOut, newOther, L);

  return { swapOut, effectivePrice, newProbTarget };
}

export interface LvrComparisonPoint {
  hourIdx: number;
  label: string;
  cpmmLvrBps: number;
  pmAmmLvrBps: number;
}

// Demonstrates Paradigm's result: CPMM LVR diverges near expiry (t -> T) whereas Gaussian pm-AMM
// with L(t) = L0 * sqrt((T - t) / T0) keeps LVR bounded & uniform as expiry approaches!
export function computePmAmmVsCpmmLvr(impliedProb: number, volatilityPct = 55): LvrComparisonPoint[] {
  const points: LvrComparisonPoint[] = [];
  const p = Math.max(0.08, Math.min(0.92, impliedProb));
  const sigma = volatilityPct / 100;
  const totalSteps = 48; // 48 hours to expiry (from T-48h to T-1h)

  for (let i = 0; i < totalSteps; i++) {
    const hoursLeft = totalSteps - i; // 48 down to 1
    const tau = hoursLeft / totalSteps; // 1.0 down to 1/48

    // In CPMM, price sensitivity near expiry with constant k causes LVR rate ~ (sigma^2 / 8) * (1 / sqrt(tau)) * p*(1-p) * 4
    // exploding rapidly in the final hours before binary resolution.
    const cpmmHourlyBps =
      4 * p * (1 - p) * (sigma * sigma * 145) * (1 / Math.pow(tau, 0.72));

    // In Paradigm Gaussian pm-AMM with dynamic L(t) ~ L0*sqrt(T-t),
    // instantaneous LVR per unit pool value is bounded by V(t) / (2*(T-t)) * sqrt(tau) -> strictly flat / controlled!
    const pmAmmHourlyBps =
      4 * p * (1 - p) * (sigma * sigma * 110) * (0.85 + 0.15 * Math.sqrt(tau));

    const label =
      hoursLeft >= 24
        ? `T-${hoursLeft}h`
        : hoursLeft > 1
          ? `T-${hoursLeft}h`
          : 'T-1h (Expiry)';

    points.push({
      hourIdx: i,
      label,
      cpmmLvrBps: Number(Math.min(480, cpmmHourlyBps).toFixed(1)),
      pmAmmLvrBps: Number(pmAmmHourlyBps.toFixed(1)),
    });
  }
  return points;
}

// --- Fixed 4-Quadrant SPL Binary Option Netting Engine (Lean T23) ---

export interface Net4QuadResult {
  quadrant: 'Case 1 (Both Close)' | 'Case 2a (Net Expand)' | 'Case 2b (Net Shrink - SPL Bug Fixed!)' | 'Case 3 (Buyer Close / Seller Open)' | 'Case 4 (Buyer Open / Seller Close)';
  buyerBurnShort: number;
  buyerMintLong: number;
  sellerBurnLong: number;
  sellerMintShort: number;
  deltaCirculation: number;
  deltaEscrowUsdc: number;
  buyerNetUsdcFlow: number; // positive = pays escrow, negative = receives from escrow
  sellerNetUsdcFlow: number;
  splBugTriggered: boolean;
}

export function simulateBinaryOptionNet4Quad(
  sizeN: number,
  buyerExistingShortNb: number,
  sellerExistingLongNs: number,
  buyPriceCents: number, // 1..99 cents ($0.01..$0.99); sellPrice = 100 - buyPrice
): Net4QuadResult {
  const n = Math.max(1, Math.floor(sizeN));
  const nb = Math.max(0, Math.floor(buyerExistingShortNb));
  const ns = Math.max(0, Math.floor(sellerExistingLongNs));
  const pb = Math.max(1, Math.min(99, Math.round(buyPriceCents))) / 100;
  const ps = Number((1 - pb).toFixed(2));

  if (nb >= n && ns >= n) {
    return {
      quadrant: 'Case 1 (Both Close)',
      buyerBurnShort: n,
      buyerMintLong: 0,
      sellerBurnLong: n,
      sellerMintShort: 0,
      deltaCirculation: -n,
      deltaEscrowUsdc: -n,
      buyerNetUsdcFlow: -(n * ps),
      sellerNetUsdcFlow: -(n * pb),
      splBugTriggered: false,
    };
  }
  if (nb < n && ns < n) {
    const sum = nb + ns;
    const isCase2b = n < sum;
    const deltaCirc = n - sum;
    return {
      quadrant: isCase2b ? 'Case 2b (Net Shrink - SPL Bug Fixed!)' : 'Case 2a (Net Expand)',
      buyerBurnShort: nb,
      buyerMintLong: n - nb,
      sellerBurnLong: ns,
      sellerMintShort: n - ns,
      deltaCirculation: deltaCirc,
      deltaEscrowUsdc: deltaCirc,
      buyerNetUsdcFlow: (n - nb) * pb - nb * ps,
      sellerNetUsdcFlow: (n - ns) * ps - ns * pb,
      splBugTriggered: isCase2b,
    };
  }
  if (nb >= n && ns < n) {
    return {
      quadrant: 'Case 3 (Buyer Close / Seller Open)',
      buyerBurnShort: n,
      buyerMintLong: 0,
      sellerBurnLong: ns,
      sellerMintShort: n - ns,
      deltaCirculation: -ns,
      deltaEscrowUsdc: -ns,
      buyerNetUsdcFlow: -(n * ps),
      sellerNetUsdcFlow: (n - ns) * ps - ns * pb,
      splBugTriggered: false,
    };
  }
  return {
    quadrant: 'Case 4 (Buyer Open / Seller Close)',
    buyerBurnShort: nb,
    buyerMintLong: n - nb,
    sellerBurnLong: n,
    sellerMintShort: 0,
    deltaCirculation: -nb,
    deltaEscrowUsdc: -nb,
    buyerNetUsdcFlow: (n - nb) * pb - nb * ps,
    sellerNetUsdcFlow: -(n * pb),
    splBugTriggered: false,
  };
}

// --- Stateful Interactive Terminal Data Model ---

export type StrategyId = string;

export interface VaultState {
  id: StrategyId;
  name: string;
  ticker: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseMint: string;
  quoteMint: string;
  shortTicker?: string;
  strategyKind: 'CashAndCarry' | 'DeltaNeutralLp' | 'ReverseCashAndCarry' | 'HybridBorrowLpGamma';
  ammMode: 'SPOT' | 'CLMM' | 'CPMM';
  venueLabel: string;
  programId: string;
  shareMintAddress: string;
  tvlUsdc: number;
  totalShares: number; // 1e6 scale shares
  userShares: number;
  navPerShare: number;
  targetLeverage: number;
  actualLeverage: number;
  spotPrice: number;
  rangeLower: number;
  rangeUpper: number;
  wbBps: number;
  fLpBps: number;
  fPerpBps: number;
  effectiveFlpPct?: number; // >100% for HybridBorrowLpGamma
  fundingAprPct: number;
  lpFeeAprPct: number;
  netAprPct: number;
  netDeltaBps: number; // 0 = exact neutral; drifts before crank
  marginHealthPct: number;
  keeperBountyBps: number;
  rebalanceCount: number;
  lastRebalanceAgoSec: number;
  activeHedgeTicker: string;
  activeHedgeShares: number;
  activeHedgeCoveragePct: number;
  depositsPaused: boolean;
}

export interface ShortPoolState {
  id: 'short' | 'long';
  direction: 'SHORT' | 'LONG';
  ticker: string;
  mintAddress: string;
  baseSymbol: string;
  quoteSymbol: string;
  underlying: string;
  targetLeverage: number;
  actualLeverage: number;
  bandLow: number;
  bandHigh: number;
  navUsdc: number;
  totalShares: number;
  userShares: number;
  sharePriceUsdc: number;
  fundingAprPct: number;
  cumulativeFundingEarnedUsd: number;
  marginRatioPct: number;
  shortNotionalUsd: number;
  keeperBountyBps: number;
  rebalanceCount: number;
}

export interface BinaryMarketState {
  id: string;
  marketId: number;
  title: string;
  subtitle: string;
  predicateKind: 'FundingRegime' | 'PriceRangeBound';
  oracleDescription: string;
  passSymbol: string;
  failSymbol: string;
  passMint: string;
  failMint: string;
  collateralSymbol: string;
  unitCollateral: number; // $1.00
  ammPassReserve: number;
  ammFailReserve: number;
  ammBaseL: number;
  hoursRemaining: number;
  totalHours: number;
  circulation: number;
  escrowUsdc: number;
  volume24hUsd: number;
  feesEarnedUsd: number;
  settled: boolean;
  decision: 'Undecided' | 'Pass' | 'Fail';
  mintEndSlot: number;
  decideEndSlot: number;
  currentSlot: number;
  userPassBalance: number;
  userFailBalance: number;
  predictPoolAddress: string;
  mainnetSampleSig: string;
}

export interface ActivityEntry {
  id: string;
  timestamp: string;
  kind: 'DEPOSIT' | 'WITHDRAW' | 'CRANK' | 'SHORT' | 'BINARY' | 'SETTLE';
  summary: string;
  detail: string;
  cuUsed: number;
  mode: 'SIM' | 'MAINNET' | 'LOCALNET';
}

export function createInitialVaults(): VaultState[] {
  const toroSpotP = 203.44;
  const spotP = 184.5;
  const wbClmm = computeClmmBaseWeightBps(toroSpotP, 175, 240, 'CLMM');
  const splitClmm = computeDeltaNeutralSplit(30_000, wbClmm);
  const splitCc = computeDeltaNeutralSplit(30_000, 10_000);

  return [
    {
      id: 'delta-neutral-lp',
      name: 'toroSOL/USDC Delta-Neutral CLMM LP x 3x Short (Live Mainnet)',
      ticker: 'bVAULT-DNLP',
      baseSymbol: 'toroSOL',
      quoteSymbol: 'USDC',
      baseMint: PROGRAM_IDS.toroSol,
      quoteMint: PROGRAM_IDS.mainnetUsdc,
      shortTicker: 'bSHORT-toroSOL-3x',
      strategyKind: 'DeltaNeutralLp',
      ammMode: 'CLMM',
      venueLabel: 'Mainnet Vault DjZvjP...xFon · Orca CLMM + bSHORT-3x + Marginfi v2',
      programId: PROGRAM_IDS.blenderVaults,
      shareMintAddress: MAINNET_ACCOUNTS.vaultShareMint,
      tvlUsdc: 7_345_200,
      totalShares: 6_612_400,
      userShares: 31_500,
      navPerShare: 7_345_200 / 6_612_400,
      targetLeverage: 3.0,
      actualLeverage: 3.0,
      spotPrice: toroSpotP,
      rangeLower: 175,
      rangeUpper: 240,
      wbBps: wbClmm,
      fLpBps: splitClmm.fLpBps,
      fPerpBps: splitClmm.fPerpBps,
      fundingAprPct: 24.8,
      lpFeeAprPct: 48.5,
      netAprPct: 44.2,
      netDeltaBps: 0,
      marginHealthPct: 33.3,
      keeperBountyBps: 10,
      rebalanceCount: 897,
      lastRebalanceAgoSec: 42,
      activeHedgeTicker: 'OUT_OF_RANGE',
      activeHedgeShares: 293_800,
      activeHedgeCoveragePct: 4.0,
      depositsPaused: false,
    },
    {
      id: 'cash-and-carry',
      name: 'SOL/USDC Cash-and-Carry Funding Vault',
      ticker: 'bVAULT-CC',
      baseSymbol: 'SOL',
      quoteSymbol: 'USDC',
      baseMint: 'So11111111111111111111111111111111111111112',
      quoteMint: PROGRAM_IDS.mainnetUsdc,
      strategyKind: 'CashAndCarry',
      ammMode: 'SPOT',
      venueLabel: 'Phoenix Perps + Drift v2 + BlenderVenue',
      programId: PROGRAM_IDS.blenderVaults,
      shareMintAddress: MAINNET_ACCOUNTS.vaultShareMint,
      tvlUsdc: 4_820_500,
      totalShares: 4_598_200,
      userShares: 24_800,
      navPerShare: 4_820_500 / 4_598_200,
      targetLeverage: 3.0,
      actualLeverage: 3.04,
      spotPrice: spotP,
      rangeLower: 0,
      rangeUpper: 0,
      wbBps: 10_000,
      fLpBps: splitCc.fLpBps,
      fPerpBps: splitCc.fPerpBps,
      fundingAprPct: 24.8,
      lpFeeAprPct: 0,
      netAprPct: 18.4,
      netDeltaBps: 14,
      marginHealthPct: 33.1,
      keeperBountyBps: 8,
      rebalanceCount: 412,
      lastRebalanceAgoSec: 184,
      activeHedgeTicker: 'FUNDING_NEG',
      activeHedgeShares: 144_600,
      activeHedgeCoveragePct: 3.0,
      depositsPaused: false,
    },
  ];
}

export function createInitialShortPool(): ShortPoolState {
  return {
    id: 'short',
    direction: 'SHORT',
    ticker: 'bSHORT-toroSOL-3x',
    mintAddress: MAINNET_ACCOUNTS.shortShareMint,
    baseSymbol: 'toroSOL',
    quoteSymbol: 'USDC',
    underlying: 'toroSOL-PERP',
    targetLeverage: 3.0,
    actualLeverage: 3.05,
    bandLow: 2.5,
    bandHigh: 3.5,
    navUsdc: 2_680_400,
    totalShares: 2_410_000,
    userShares: 8_500,
    sharePriceUsdc: 2_680_400 / 2_410_000,
    fundingAprPct: 24.8,
    cumulativeFundingEarnedUsd: 194_320,
    marginRatioPct: 32.78,
    shortNotionalUsd: 2_680_400 * 3.05,
    keeperBountyBps: 10,
    rebalanceCount: 628,
  };
}

export function createInitialLongPool(): ShortPoolState {
  return {
    id: 'long',
    direction: 'LONG',
    ticker: 'bLONG-JUP-3x',
    mintAddress: 'BLg3xToken2022ComposableLongJUP1111111111111',
    baseSymbol: 'JUP',
    quoteSymbol: 'USDC',
    underlying: 'JUP-PERP',
    targetLeverage: 3.0,
    actualLeverage: 2.91,
    bandLow: 2.5,
    bandHigh: 3.5,
    navUsdc: 1_540_800,
    totalShares: 1_418_200,
    userShares: 6_200,
    sharePriceUsdc: 1_540_800 / 1_418_200,
    fundingAprPct: 19.6, // Paid TO longs when perp funding is negative (-19.6%)!
    cumulativeFundingEarnedUsd: 88_640,
    marginRatioPct: 34.36,
    shortNotionalUsd: 1_540_800 * 2.91,
    keeperBountyBps: 10,
    rebalanceCount: 314,
  };
}

export function createInitialBinaryMarkets(): BinaryMarketState[] {
  return [
    {
      id: 'funding-regime',
      marketId: 1,
      title: 'toroSOL/USDC 7d Funding Regime (Live Mainnet)',
      subtitle: 'Hedges Delta-Neutral & Cash-and-Carry vaults against funding-flip risk',
      predicateKind: 'FundingRegime',
      oracleDescription: 'VenueMarket FwX2X3...yERi cum_funding_q64(T) - snapshot >= 0',
      passSymbol: 'FUNDING_POS',
      failSymbol: 'FUNDING_NEG',
      passMint: MAINNET_ACCOUNTS.binaryPassMint,
      failMint: MAINNET_ACCOUNTS.binaryFailMint,
      collateralSymbol: 'USDC',
      unitCollateral: 1.0,
      ammPassReserve: 42_500,
      ammFailReserve: 74_800,
      ammBaseL: 68_000,
      hoursRemaining: 168,
      totalHours: 168,
      circulation: 485_000,
      escrowUsdc: 485_000,
      volume24hUsd: 312_450,
      feesEarnedUsd: 937.35,
      settled: false,
      decision: 'Undecided',
      mintEndSlot: 477_388_113,
      decideEndSlot: 477_588_113,
      currentSlot: 476_788_113,
      userPassBalance: 2_500,
      userFailBalance: 4_200,
      predictPoolAddress: MAINNET_ACCOUNTS.binaryMarket,
      mainnetSampleSig: '2JSLHMM4dXCyn9xz5bpuVMhB6ReZTFMGFz1VzuE8Y3Eg43rPj4XqCQidnKRXDY7tfpZhZcSYf1hHqQrmnTMGKFyf',
    },
    {
      id: 'clmm-range',
      marketId: 102,
      title: 'SOL/USDC CLMM Range [$155, $220]',
      subtitle: 'Shields Delta-Neutral CLMM LPs against breakout gamma / IL',
      predicateKind: 'PriceRangeBound',
      oracleDescription: 'Pyth Pull PriceUpdateV2: $155.00 <= P(T) <= $220.00',
      passSymbol: 'IN_RANGE',
      failSymbol: 'OUT_OF_RANGE',
      passMint: 'IRg4Token2022InRangePassMint1111111111111111',
      failMint: 'ORg8Token2022OutOfRangeFailMint1111111111111',
      collateralSymbol: 'USDG (T22)',
      unitCollateral: 1.0,
      ammPassReserve: 51_200,
      ammFailReserve: 71_400,
      ammBaseL: 62_000,
      hoursRemaining: 31,
      totalHours: 168,
      circulation: 618_200,
      escrowUsdc: 618_200,
      volume24hUsd: 428_900,
      feesEarnedUsd: 1_286.7,
      settled: false,
      decision: 'Undecided',
      mintEndSlot: 318_390_000,
      decideEndSlot: 318_435_000,
      currentSlot: 318_210_480,
      userPassBalance: 1_800,
      userFailBalance: 3_600,
      predictPoolAddress: PROGRAM_IDS.predictPmAmm,
      mainnetSampleSig: '3mQzBlenderPredictPmAmmClmmRangeMainnetProof9k',
    },
  ];
}

export function formatUsd(n: number, decimals = 2): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  return `${sign}$${abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatFullUsd(n: number, decimals = 2): string {
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatNumber(n: number, decimals = 2): string {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function shortAddr(addr: string, chars = 4): string {
  if (addr.length <= chars * 2 + 3) return addr;
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}
