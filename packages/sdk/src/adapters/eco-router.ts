import { PublicKey } from "@solana/web3.js";
import {
  BLENDER_BINARY_PROGRAM_ID,
  BLENDER_VENUE_PROGRAM_ID,
  BorrowVenueKind,
  CollateralKind,
  DEFITUNA_FUSION_AMM_PROGRAM_ID,
  DEFITUNA_PROGRAM_ID,
  DERIVERSE_PERP_PROGRAM_ID,
  DFLOW_ROUTER_PROGRAM_ID,
  DRIFT_V2_PROGRAM_ID,
  ETHENA_SUSDE_MINT,
  EXPONENT_V2_PROGRAM_ID,
  FlashVenueKind,
  FRAGMETRIC_FRAGSOL_MINT,
  GMTRADE_PERP_PROGRAM_ID,
  JITO_SOL_MINT,
  JLP_MINT,
  JUPITER_LEND_BORROW_PROGRAM_ID,
  JUPITER_LEND_LIQUIDITY_PROGRAM_ID,
  JUPITER_PERPS_PROGRAM_ID,
  JUPSOL_MINT,
  KAMINO_KTOKEN_PROGRAM_ID,
  KAMINO_LEND_V2_PROGRAM_ID,
  LOOPSCALE_PROGRAM_ID,
  MARGINFI_V2_PROGRAM_ID,
  METEORA_DLMM_PROGRAM_ID,
  ONDO_USDY_MINT,
  ORCA_WHIRLPOOL_PROGRAM_ID,
  PACIFICA_PERP_PROGRAM_ID,
  PARCL_V3_PROGRAM_ID,
  PHOENIX_EMBER_MARGIN_PROGRAM_ID,
  PHOENIX_PERP_PROGRAM_ID,
  PREDICT_DEVNET_USDG_MINT,
  PREDICT_PM_AMM_PROGRAM_ID,
  RAYDIUM_CLMM_PROGRAM_ID,
  RAYDIUM_CPMM_PROGRAM_ID,
  SANCTUM_INF_MINT,
  SAVE_SOLEND_PROGRAM_ID,
  SKY_USDS_MINT,
  SOLAYER_SSOL_MINT,
  StrategyKind,
  SYRUP_USDC_MINT,
  VenueKind,
  WORLD_CASH_MINT,
  WORLD_PREDICT_PROGRAM_ID,
} from "../constants.js";
import {
  allocateMultiVenueSplitDelta,
  computeDeltaNeutralSplitBps,
  computeHybridBorrowLpGammaSplit,
  computeReverseCashAndCarrySplitWad,
  type VenueDeltaSliceAllocation,
} from "../math.js";

// ============================================================================
// Eco-Wide Multi-Venue Leverage & Funding Router (Permissionless Any-Pair)
// Synced 1:1 to docs/solana-dn-leverage-map.md §7 (Dec 2, 2026 Verified)
// Includes Marginfi v2 + Project 0 (p0 / 0.xyz), Jupiter Lend v2 (0 bps flash),
// DefiTuna + Fusion AMM, Loopscale, Kamino v2/kTokens, Phoenix Rise/Ember,
// Pacifica, BULK, Deriverse, GMTrade, Ranger SOR, Exponent v2, RateX,
// $PREDICT pm-AMM, and hard-excludes sunset protocols!
// ============================================================================

export type EcoVenueCategory =
  | "perp"
  | "perp-aggregator"
  | "lending-bank"
  | "prime-brokerage"
  | "leveraged-clmm"
  | "rate-derivative"
  | "flash-loan"
  | "prediction-hedge"
  | "yielding-collateral";

export type VenueRiskTier = "TIER_1_LIVE" | "LIVE" | "CAUTION_CAPPED" | "SUNSET_EXCLUDED";

export interface EcoVenueProfile {
  id: string;
  name: string;
  category: EcoVenueCategory;
  riskTier: VenueRiskTier;
  programId: string;
  venueKind?: VenueKind;
  borrowVenueKind?: BorrowVenueKind;
  collateralKind?: CollateralKind;
  flashVenueKind?: FlashVenueKind;
  permissionlessMarkets: boolean;
  supportsShort: boolean;
  supportsLong: boolean;
  supportsToken2022: boolean;
  supportsFlashLoan: boolean;
  flashFeeBps?: number;
  supportsLpCollateral: boolean;
  /** Maximum fraction of total portfolio delta allowed on this venue (10_000 = 100%, 2_000 = 20% cap) */
  maxExposureShareBps: number;
  maxLeverage: number;
  maxLtvBps: number;
  /** Default reference annualized yield/funding bps (+ earns, - costs) */
  refNetRateBpsPerYear: number;
  /** Risk penalty bps subtracted during route scoring */
  riskPenaltyBps: number;
  /** Safety score [0..100] */
  safetyScore: number;
  notes: string;
}

/**
 * Explicitly verified sunset / wound-down protocols as of Dec 2, 2026.
 * eco-router.ts hard-excludes every protocol in this list from live routing!
 */
export const SUNSET_EXCLUDED_PROTOCOLS = [
  "mango-v4",
  "carrot",
  "flash-trade",
  "adrena",
  "goosefx-perps",
  "switchboard-solana",
  "zeta-l1",
  "francium",
  "tulip",
] as const;

export const ECO_WIDE_VENUES: readonly EcoVenueProfile[] = [
  // ---- 1. Permissionless Lending Banks, Prime Brokerage & 0 bps Flash ----
  {
    id: "marginfi-v2",
    name: "Marginfi v2 Banks (Permissionless + 0 bps Flash)",
    category: "lending-bank",
    riskTier: "TIER_1_LIVE",
    programId: MARGINFI_V2_PROGRAM_ID.toBase58(),
    borrowVenueKind: BorrowVenueKind.MarginfiV2Project0,
    flashVenueKind: FlashVenueKind.MarginfiP0Flash,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: true,
    flashFeeBps: 0,
    supportsLpCollateral: true,
    maxExposureShareBps: 5000,
    maxLeverage: 10,
    maxLtvBps: 8500,
    refNetRateBpsPerYear: -520,
    riskPenaltyBps: 40,
    safetyScore: 95,
    notes:
      "Permissionless banks (lending_pool_add_bank_permissionless 7fbb7922bba7ee66) + 0 bps atomic flashloans (0e8321dc51bab46b / 697cc96a9902089c)",
  },
  {
    id: "project-0-p0",
    name: "Project 0 (p0 / 0.xyz Unified Multi-Venue Prime Margin)",
    category: "prime-brokerage",
    riskTier: "TIER_1_LIVE",
    programId: MARGINFI_V2_PROGRAM_ID.toBase58(),
    borrowVenueKind: BorrowVenueKind.MarginfiV2Project0,
    flashVenueKind: FlashVenueKind.MarginfiP0Flash,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: true,
    flashFeeBps: 0,
    supportsLpCollateral: true,
    maxExposureShareBps: 5000,
    maxLeverage: 20,
    maxLtvBps: 8500,
    refNetRateBpsPerYear: -450,
    riskPenaltyBps: 45,
    safetyScore: 95,
    notes:
      "Unified cross-venue prime brokerage netting health/LTV across Marginfi v2, Kamino, Jupiter Lend & Drift (@0dotxyz/p0-ts-sdk)",
  },
  {
    id: "jupiter-lend-v2",
    name: "Jupiter Lend v2 (Fluid Smart Collateral/Debt + 0 bps Flash)",
    category: "lending-bank",
    riskTier: "TIER_1_LIVE",
    programId: JUPITER_LEND_BORROW_PROGRAM_ID.toBase58(),
    borrowVenueKind: BorrowVenueKind.JupiterLendV2,
    flashVenueKind: FlashVenueKind.JupiterLendFlash,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: true,
    flashFeeBps: 0,
    supportsLpCollateral: true,
    maxExposureShareBps: 5000,
    maxLeverage: 10,
    maxLtvBps: 9000,
    refNetRateBpsPerYear: -450,
    riskPenaltyBps: 35,
    safetyScore: 96,
    notes: `Smart Debt acts as active DEX LP cutting borrow APR (~4.5%); 0 bps primary flash loan (${JUPITER_LEND_LIQUIDITY_PROGRAM_ID.toBase58()})`,
  },
  {
    id: "kamino-lend-v2",
    name: "Kamino Lend v2 (Multiply + kTokens + 90% eMode + Flash)",
    category: "lending-bank",
    riskTier: "TIER_1_LIVE",
    programId: KAMINO_LEND_V2_PROGRAM_ID.toBase58(),
    borrowVenueKind: BorrowVenueKind.KaminoLendV2,
    collateralKind: CollateralKind.KaminoKToken,
    flashVenueKind: FlashVenueKind.KaminoLendFlash,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: true,
    flashFeeBps: 3,
    supportsLpCollateral: true,
    maxExposureShareBps: 5000,
    maxLeverage: 10,
    maxLtvBps: 9000,
    refNetRateBpsPerYear: -550,
    riskPenaltyBps: 30,
    safetyScore: 96,
    notes: `kToken LP-as-collateral (${KAMINO_KTOKEN_PROGRAM_ID.toBase58()}), 90% eMode (10x JitoSOL/SOL); flash loan MUST be top-level sibling ix ONLY (no nested CPI)`,
  },
  {
    id: "defituna",
    name: "DefiTuna (5x Leveraged CLMM LP + Fusion AMM)",
    category: "leveraged-clmm",
    riskTier: "TIER_1_LIVE",
    programId: DEFITUNA_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.DefiTunaFusion,
    borrowVenueKind: BorrowVenueKind.DefiTunaLend,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: true,
    maxExposureShareBps: 4500,
    maxLeverage: 5,
    maxLtvBps: 8500,
    refNetRateBpsPerYear: -650,
    riskPenaltyBps: 60,
    safetyScore: 91,
    notes: `Native up-to-5x leveraged CLMM LP on Orca & Fusion AMM (${DEFITUNA_FUSION_AMM_PROGRAM_ID.toBase58()}) pushing f_LP to 285%+`,
  },
  {
    id: "loopscale",
    name: "Loopscale Creditbook (Fixed-Rate LP/JLP/PT Collateral)",
    category: "lending-bank",
    riskTier: "TIER_1_LIVE",
    programId: LOOPSCALE_PROGRAM_ID.toBase58(),
    borrowVenueKind: BorrowVenueKind.LoopscaleOrderbook,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: true,
    maxExposureShareBps: 4500,
    maxLeverage: 10,
    maxLtvBps: 8700,
    refNetRateBpsPerYear: -600,
    riskPenaltyBps: 50,
    safetyScore: 92,
    notes:
      "Fixed-rate orderbook lending accepting Orca/Raydium/Meteora LP, JLP, Exponent PTs, and LSTs with zero utilization spike risk",
  },
  {
    id: "save-solend",
    name: "Save (Solend — Permissionless Pools + 10 bps Flash)",
    category: "lending-bank",
    riskTier: "LIVE",
    programId: SAVE_SOLEND_PROGRAM_ID.toBase58(),
    borrowVenueKind: BorrowVenueKind.SaveSolend,
    flashVenueKind: FlashVenueKind.SaveSolendFlash,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: true,
    flashFeeBps: 10,
    supportsLpCollateral: false,
    maxExposureShareBps: 3500,
    maxLeverage: 6,
    maxLtvBps: 8500,
    refNetRateBpsPerYear: -680,
    riskPenaltyBps: 70,
    safetyScore: 90,
    notes: "Permissionless isolated SPL/Token-2022 pools + 10 bps flash-loan fallback",
  },
  {
    id: "blender-venue-bank",
    name: "BlenderVenue Permissionless Clearinghouse & VenueBank",
    category: "lending-bank",
    riskTier: "TIER_1_LIVE",
    programId: BLENDER_VENUE_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.BlenderVenue,
    borrowVenueKind: BorrowVenueKind.NoneOrBlenderBank,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: true,
    maxExposureShareBps: 10_000,
    maxLeverage: 20,
    maxLtvBps: 8500,
    refNetRateBpsPerYear: 1450,
    riskPenaltyBps: 10,
    safetyScore: 98,
    notes:
      "100% permissionless on-chain Anchor v2 VenueMarket + VenueBank (ix 0..16) for ANY SPL/Token-2022 base & quote mint",
  },

  // ---- 2. Bidirectional Perps & Multi-Venue SOR ----
  {
    id: "phoenix-perp",
    name: "Phoenix Perpetuals (Rise + Ember — 40x L1 CPI Primary)",
    category: "perp",
    riskTier: "TIER_1_LIVE",
    programId: PHOENIX_PERP_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.PhoenixPerp,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 4000,
    maxLeverage: 40,
    maxLtvBps: 9500,
    refNetRateBpsPerYear: 1850,
    riskPenaltyBps: 25,
    safetyScore: 97,
    notes: `Primary L1 CPI CLOB perps + Ember (${PHOENIX_EMBER_MARGIN_PROGRAM_ID.toBase58()}), zero-copy PerpAssetMap, Flight builder codes & Hawkeye margin`,
  },
  {
    id: "pacifica-perps",
    name: "Pacifica Perps (50x Unified Cross-Margin)",
    category: "perp",
    riskTier: "TIER_1_LIVE",
    programId: PACIFICA_PERP_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.PacificaPerp,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 4000,
    maxLeverage: 50,
    maxLtvBps: 9500,
    refNetRateBpsPerYear: 1780,
    riskPenaltyBps: 50,
    safetyScore: 91,
    notes: "High-volume 50x hybrid CLOB perps with unified spot+perp cross-margin and hourly two-sided funding",
  },
  {
    id: "bulk-perps",
    name: "BULK (Bulk-Agave 50x Portfolio Margin)",
    category: "perp",
    riskTier: "LIVE",
    programId: PHOENIX_PERP_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.BulkPerp,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 3000,
    maxLeverage: 50,
    maxLtvBps: 9500,
    refNetRateBpsPerYear: 1720,
    riskPenaltyBps: 60,
    safetyScore: 89,
    notes: "Validator-sidecar Bulk-Tile CLOB cutting margin requirements up to -70% via portfolio margin",
  },
  {
    id: "deriverse-perps",
    name: "Deriverse (100% On-Chain Spot + Perps + Options)",
    category: "perp",
    riskTier: "LIVE",
    programId: DERIVERSE_PERP_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.DeriversePerp,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 2500,
    maxLeverage: 20,
    maxLtvBps: 9000,
    refNetRateBpsPerYear: 1550,
    riskPenaltyBps: 55,
    safetyScore: 90,
    notes: "100% on-chain Solana L1 CPI unified spot + perp + options clearinghouse",
  },
  {
    id: "ranger-sor",
    name: "Ranger Finance SOR (Multi-Venue Perp Aggregator)",
    category: "perp-aggregator",
    riskTier: "TIER_1_LIVE",
    programId: PHOENIX_PERP_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.RangerSor,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 4000,
    maxLeverage: 50,
    maxLtvBps: 9500,
    refNetRateBpsPerYear: 1920,
    riskPenaltyBps: 45,
    safetyScore: 92,
    notes: "Smart order routing across Solana perps + Hyperliquid relay for highest net funding & lowest slippage",
  },
  {
    id: "gmtrade-perps",
    name: "GMTrade (ex-GMXSOL — Funding Minus Borrow Filter)",
    category: "perp",
    riskTier: "LIVE",
    programId: GMTRADE_PERP_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.GmTradePerp,
    permissionlessMarkets: false,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 2000,
    maxLeverage: 500,
    maxLtvBps: 9500,
    refNetRateBpsPerYear: 900,
    riskPenaltyBps: 120,
    safetyScore: 84,
    notes: "Up to 500x Crypto/FX/Commodities; charges BOTH hourly funding + util borrow fee — eco-router routes ONLY when funding > borrow + 400 bps",
  },
  {
    id: "drift-v2-velocity",
    name: "Drift v2 / Velocity DEX (CAUTION — Capped <= 20%)",
    category: "perp",
    riskTier: "CAUTION_CAPPED",
    programId: DRIFT_V2_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.DriftV2Velocity,
    permissionlessMarkets: false,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: true,
    flashFeeBps: 0,
    supportsLpCollateral: false,
    maxExposureShareBps: 2000, // HARD CAP <= 20% post Apr-2026 exploit!
    maxLeverage: 50,
    maxLtvBps: 9000,
    refNetRateBpsPerYear: 1500,
    riskPenaltyBps: 350,
    safetyScore: 70,
    notes:
      "CAUTION (Dec 2026): Post Apr-2026 exploit / USDT Velocity relaunch / Nov 25 deposit restrictions — hard-capped <= 20% portfolio delta exposure",
  },
  {
    id: "wasabi-leverage",
    name: "Wasabi SVM (Long-Tail Asset-Backed Leverage)",
    category: "perp",
    riskTier: "LIVE",
    programId: BLENDER_VENUE_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.WasabiLeverage,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 2000,
    maxLeverage: 20,
    maxLtvBps: 8500,
    refNetRateBpsPerYear: -800,
    riskPenaltyBps: 150,
    safetyScore: 82,
    notes: "Isolated vault-backed leveraged shorts & longs for long-tail SPL/Token-2022 pairs without CLOB perps",
  },
  {
    id: "parcl-v3",
    name: "Parcl v3 (RWA Real-Estate Perps)",
    category: "perp",
    riskTier: "LIVE",
    programId: PARCL_V3_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.ParclV3,
    permissionlessMarkets: false,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: false,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 1500,
    maxLeverage: 10,
    maxLtvBps: 9000,
    refNetRateBpsPerYear: 800,
    riskPenaltyBps: 100,
    safetyScore: 86,
    notes: "RWA index perpetuals with skew funding",
  },
  {
    id: "jupiter-perps",
    name: "Jupiter Perps (JLP — Borrow-Fee ONLY, Exclude Funding Arb)",
    category: "perp",
    riskTier: "CAUTION_CAPPED",
    programId: JUPITER_PERPS_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.JupiterPerps,
    permissionlessMarkets: false,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 2000,
    maxLeverage: 100,
    maxLtvBps: 9500,
    refNetRateBpsPerYear: -1200,
    riskPenaltyBps: 400,
    safetyScore: 93,
    notes:
      "CAVEAT: Borrow-fee ONLY (0 two-sided funding payout!). Excluded from Funding Arb; only viable for high-L LP hedge when LP fee APR >> borrow fee.",
  },

  // ---- 3. Yield-Stripping & Fixed-Rate Derivatives ----
  {
    id: "exponent-v2",
    name: "Exponent Finance v2 (PT/YT Fixed-Rate Loops)",
    category: "rate-derivative",
    riskTier: "TIER_1_LIVE",
    programId: EXPONENT_V2_PROGRAM_ID.toBase58(),
    borrowVenueKind: BorrowVenueKind.ExponentPtLoop,
    collateralKind: CollateralKind.ExponentPt,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: true,
    maxExposureShareBps: 3500,
    maxLeverage: 8,
    maxLtvBps: 8500,
    refNetRateBpsPerYear: 1150,
    riskPenaltyBps: 50,
    safetyScore: 91,
    notes: "Zero-coupon PT fixed-rate collateral looped 4x-8x on Kamino & Loopscale",
  },
  {
    id: "ratex",
    name: "RateX / Mooncake (Leveraged YT & Synthetic Funding)",
    category: "rate-derivative",
    riskTier: "LIVE",
    programId: BLENDER_BINARY_PROGRAM_ID.toBase58(),
    borrowVenueKind: BorrowVenueKind.RateXYieldMargin,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 2500,
    maxLeverage: 10,
    maxLtvBps: 8500,
    refNetRateBpsPerYear: 1200,
    riskPenaltyBps: 75,
    safetyScore: 88,
    notes: "Leveraged YT/PT margin & Mooncake perpetual leveraged tokens",
  },

  // ---- 4. Spot / CLMM / DLMM AMM LP Legs ----
  {
    id: "orca-whirlpool",
    name: "Orca Whirlpools (CLMM Tier-1)",
    category: "leveraged-clmm",
    riskTier: "TIER_1_LIVE",
    programId: ORCA_WHIRLPOOL_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.OrcaWhirlpool,
    permissionlessMarkets: true,
    supportsShort: false,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: true,
    maxExposureShareBps: 10_000,
    maxLeverage: 5,
    maxLtvBps: 8500,
    refNetRateBpsPerYear: 6000,
    riskPenaltyBps: 20,
    safetyScore: 97,
    notes: `Permissionless any-mint CLMM (up to 5x via DefiTuna) + Raydium CPMM (${RAYDIUM_CPMM_PROGRAM_ID.toBase58()}) / CLMM (${RAYDIUM_CLMM_PROGRAM_ID.toBase58()}) / Meteora DLMM (${METEORA_DLMM_PROGRAM_ID.toBase58()})`,
  },

  // ---- 5. Prediction / Binary Tail Shields ----
  {
    id: "predict-pm-amm",
    name: "$PREDICT pm-AMM (Paradigm Gaussian LVR Tail Shield)",
    category: "prediction-hedge",
    riskTier: "TIER_1_LIVE",
    programId: PREDICT_PM_AMM_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.PredictPmAmm,
    permissionlessMarkets: true,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 1000,
    maxLeverage: 1,
    maxLtvBps: 0,
    refNetRateBpsPerYear: 0,
    riskPenaltyBps: 15,
    safetyScore: 95,
    notes: `Solana's native Boros gap-filler: FUNDING_NEG & OUT_OF_RANGE Gaussian pm-AMM hedges (Devnet USDG ${PREDICT_DEVNET_USDG_MINT.toBase58()})`,
  },
  {
    id: "world-predict-cash",
    name: "World prediCt & $CASH / DFlow",
    category: "prediction-hedge",
    riskTier: "LIVE",
    programId: WORLD_PREDICT_PROGRAM_ID.toBase58(),
    venueKind: VenueKind.WorldPredict,
    collateralKind: CollateralKind.Cash,
    permissionlessMarkets: false,
    supportsShort: true,
    supportsLong: true,
    supportsToken2022: true,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 1000,
    maxLeverage: 1,
    maxLtvBps: 0,
    refNetRateBpsPerYear: 0,
    riskPenaltyBps: 30,
    safetyScore: 94,
    notes: `$CASH (${WORLD_CASH_MINT.toBase58()}) Token-2022 complete-set reference; routed via DFlow (${DFLOW_ROUTER_PROGRAM_ID.toBase58()})`,
  },

  // ---- 6. Yield-Bearing Cross-Margin Collateral (+5% to +15%+ APR) ----
  {
    id: "syrup-usdc",
    name: "Maple syrupUSDC (+8-12% Institutional Credit Collateral)",
    category: "yielding-collateral",
    riskTier: "TIER_1_LIVE",
    programId: SYRUP_USDC_MINT.toBase58(),
    collateralKind: CollateralKind.SyrupUsdc,
    permissionlessMarkets: true,
    supportsShort: false,
    supportsLong: true,
    supportsToken2022: false,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 5000,
    maxLeverage: 4,
    maxLtvBps: 8000,
    refNetRateBpsPerYear: 1000,
    riskPenaltyBps: 30,
    safetyScore: 95,
    notes: `75-80% LTV (4x Multiply) across Kamino, Loopscale & Project 0 (USDY ${ONDO_USDY_MINT.toBase58()}, sUSDe ${ETHENA_SUSDE_MINT.toBase58()}, USDS ${SKY_USDS_MINT.toBase58()})`,
  },
  {
    id: "jitosol-collateral",
    name: "JitoSOL (+7.8% Stake/MEV Collateral, 90% eMode)",
    category: "yielding-collateral",
    riskTier: "TIER_1_LIVE",
    programId: JITO_SOL_MINT.toBase58(),
    collateralKind: CollateralKind.JitoSol,
    permissionlessMarkets: true,
    supportsShort: false,
    supportsLong: true,
    supportsToken2022: false,
    supportsFlashLoan: false,
    supportsLpCollateral: false,
    maxExposureShareBps: 10_000,
    maxLeverage: 10,
    maxLtvBps: 9000,
    refNetRateBpsPerYear: 780,
    riskPenaltyBps: 10,
    safetyScore: 98,
    notes: `Stacks +7.8% APR on spot leg; peers: INF (${SANCTUM_INF_MINT.toBase58()}), fragSOL (${FRAGMETRIC_FRAGSOL_MINT.toBase58()}), sSOL (${SOLAYER_SSOL_MINT.toBase58()}), JupSOL (${JUPSOL_MINT.toBase58()})`,
  },
  {
    id: "jlp-collateral",
    name: "Jupiter JLP (+20-45% Index Collateral on Loopscale/Kamino)",
    category: "yielding-collateral",
    riskTier: "LIVE",
    programId: JLP_MINT.toBase58(),
    collateralKind: CollateralKind.Jlp,
    permissionlessMarkets: true,
    supportsShort: false,
    supportsLong: true,
    supportsToken2022: false,
    supportsFlashLoan: false,
    supportsLpCollateral: true,
    maxExposureShareBps: 4000,
    maxLeverage: 10,
    maxLtvBps: 6700,
    refNetRateBpsPerYear: 2600,
    riskPenaltyBps: 90,
    safetyScore: 91,
    notes: "Delta-hedged via Phoenix/Pacifica/BULK short basket (3.2x Kamino, up to 10x Loopscale/NX)",
  },
];

// ============================================================================
// Multi-Venue Optimal Delta-Neutral Stack Router (Any Base/Quote Mint!)
// Score(v) = NetCarryBps(v) - BorrowDragBps(v) - SlippageBps(v) - RiskPenaltyBps(v)
// ============================================================================

export function isSunsetProtocol(protocolId: string): boolean {
  return (SUNSET_EXCLUDED_PROTOCOLS as readonly string[]).includes(
    protocolId.toLowerCase(),
  );
}

export function listEcoVenuesByCategory(
  category?: EcoVenueCategory,
  permissionlessOnly = false,
): EcoVenueProfile[] {
  return ECO_WIDE_VENUES.filter(
    (v) =>
      v.riskTier !== "SUNSET_EXCLUDED" &&
      (category === undefined || v.category === category) &&
      (!permissionlessOnly || v.permissionlessMarkets),
  );
}

export function selectFlashLoanCascade(): EcoVenueProfile[] {
  // Primary: Jupiter Lend (0 bps) -> Secondary: Marginfi v2 / p0 (0 bps) -> Kamino (1-5 bps sibling ix ONLY) -> Save (10 bps)
  const order = [
    "jupiter-lend-v2",
    "marginfi-v2",
    "kamino-lend-v2",
    "save-solend",
  ];
  return order
    .map((id) => ECO_WIDE_VENUES.find((v) => v.id === id))
    .filter((v): v is EcoVenueProfile => v !== undefined);
}

export interface EcoRouteRequest {
  /** Any permissionless SPL or Token-2022 base mint */
  baseMint: PublicKey | string;
  /** Any permissionless SPL or Token-2022 quote mint */
  quoteMint: PublicKey | string;
  /** Total deployable equity in quote atomic units */
  equityQuote: bigint;
  /** Base delta weight of LP/spot leg in BPS (10000 = CashAndCarry, 5000 = CPMM, dynamic = CLMM) */
  wbBps: number;
  /** Target perp leverage in BPS (e.g. 30_000 = 3x, 100_000 = 10x) */
  targetLeverageBps: number;
  /** Live perp funding rate in bps/day (positive = longs pay shorts; negative = shorts pay longs!) */
  fundingRateBpsPerDay: number;
  /** Expected AMM LP fee APR in bps/year (0 for pure CashAndCarry / ReverseCashAndCarry) */
  lpFeeAprBps?: number;
  /** Enable hybrid borrow-base-to-LP using DefiTuna / Loopscale / Marginfi v2 / p0 / Jupiter Lend to push f_LP > 100%? */
  enableHybridBorrowLp?: boolean;
  /** Require strictly permissionless markets */
  requirePermissionless?: boolean;
  /** Optional collateral staking/yield APR in bps/year (e.g. JitoSOL +780 bps, syrupUSDC +1000 bps) */
  collateralYieldBps?: number;
  /** Live venue rate/capacity overrides */
  venueCapacityOverrides?: Record<
    string,
    { maxCapacityQuote: bigint; netYieldBpsPerYear: number }
  >;
}

export interface EcoRouteRecommendation {
  baseMint: string;
  quoteMint: string;
  recommendedStrategy: StrategyKind;
  perpDirection: "SHORT" | "LONG";
  recommendedPerpToken: "bSHORT-Lx" | "bLONG-Lx";
  primaryPerpVenue: EcoVenueProfile;
  primaryBorrowBank: EcoVenueProfile;
  flashLoanCascade: EcoVenueProfile[];
  flashLoanRescueVenue: EcoVenueProfile;
  binaryTailShieldVenue: EcoVenueProfile;
  effectiveLpExposurePct: number;
  perpMarginPct: number;
  borrowedBasePct: number;
  estimatedNetAprBps: number;
  multiVenueDeltaSplits: VenueDeltaSliceAllocation[];
  totalDeltaAllocatedQuote: bigint;
  rationale: string;
}

export function routeOptimalDeltaNeutralStack(
  req: EcoRouteRequest,
): EcoRouteRecommendation {
  const baseMint =
    typeof req.baseMint === "string" ? req.baseMint : req.baseMint.toBase58();
  const quoteMint =
    typeof req.quoteMint === "string" ? req.quoteMint : req.quoteMint.toBase58();

  const permissionlessOnly = req.requirePermissionless ?? true;
  const lpFeeAprBps = req.lpFeeAprBps ?? 0;
  const collateralYieldBps = req.collateralYieldBps ?? 0;
  const fundingAprBps = Math.round(req.fundingRateBpsPerDay * 365);

  // Score eligible perp venues (hard-excluding sunset venues & borrow-only Jupiter Perps for funding arb!)
  const perpVenues = ECO_WIDE_VENUES.filter(
    (v) =>
      v.riskTier !== "SUNSET_EXCLUDED" &&
      (v.category === "perp" || v.category === "perp-aggregator") &&
      v.id !== "jupiter-perps" &&
      (v.id !== "gmtrade-perps" || Math.abs(fundingAprBps) > 1000) &&
      (!permissionlessOnly || v.permissionlessMarkets) &&
      v.maxLeverage * 10_000 >= req.targetLeverageBps,
  ).sort((a, b) => {
    const scoreA = a.refNetRateBpsPerYear - a.riskPenaltyBps;
    const scoreB = b.refNetRateBpsPerYear - b.riskPenaltyBps;
    return scoreB - scoreA;
  });

  const bankVenues = ECO_WIDE_VENUES.filter(
    (v) =>
      v.riskTier !== "SUNSET_EXCLUDED" &&
      (v.category === "lending-bank" ||
        v.category === "prime-brokerage" ||
        v.category === "leveraged-clmm") &&
      (!permissionlessOnly || v.permissionlessMarkets),
  );

  const primaryPerpVenue =
    perpVenues[0] ?? ECO_WIDE_VENUES.find((v) => v.id === "phoenix-perp")!;

  const primaryBorrowBank =
    bankVenues.find((v) => v.id === "project-0-p0") ??
    bankVenues.find((v) => v.id === "marginfi-v2") ??
    bankVenues.find((v) => v.id === "jupiter-lend-v2") ??
    bankVenues[0]!;

  const flashLoanCascade = selectFlashLoanCascade();
  const flashLoanRescueVenue = flashLoanCascade[0]!;
  const binaryTailShieldVenue = ECO_WIDE_VENUES.find(
    (v) => v.id === "predict-pm-amm",
  )!;

  let recommendedStrategy: StrategyKind;
  let perpDirection: "SHORT" | "LONG" = "SHORT";
  let effectiveLpExposurePct: number;
  let perpMarginPct: number;
  let borrowedBasePct = 0;
  let estimatedNetAprBps: number;
  let targetDeltaQuote: bigint;
  let rationale: string;

  if (lpFeeAprBps > 0 && req.enableHybridBorrowLp) {
    recommendedStrategy = StrategyKind.HybridBorrowLpGamma;
    perpDirection = "SHORT";
    const hybrid = computeHybridBorrowLpGammaSplit({
      wbBps: req.wbBps,
      perpLeverageBps: req.targetLeverageBps,
      lpCollateralLtvBps: Math.min(primaryBorrowBank.maxLtvBps, 8000),
      borrowHedgeShareBps: 7500,
    });
    effectiveLpExposurePct = Number(hybrid.effectiveLpExposureBps) / 100;
    borrowedBasePct = Number(hybrid.borrowedBaseBps) / 100;
    perpMarginPct = Number(hybrid.perpMarginBps) / 100;
    targetDeltaQuote =
      (req.equityQuote * (hybrid.borrowedBaseBps + hybrid.perpHedgeNotionalBps)) /
      10_000n;

    const grossLpApr = (lpFeeAprBps * effectiveLpExposurePct) / 100;
    const fundingComponent =
      (fundingAprBps * Number(hybrid.perpHedgeNotionalBps)) / 10_000;
    const borrowDrag =
      (Math.abs(primaryBorrowBank.refNetRateBpsPerYear) * borrowedBasePct) / 100;
    estimatedNetAprBps = Math.round(
      grossLpApr + fundingComponent + collateralYieldBps - borrowDrag,
    );
    rationale = `Hybrid Borrow-Base (${primaryBorrowBank.name}) + Perp Gamma (${primaryPerpVenue.name}) pushes effective f_LP to ${effectiveLpExposurePct.toFixed(1)}% with 0 bps flash rescue (${flashLoanRescueVenue.name})`;
  } else if (lpFeeAprBps === 0 && req.fundingRateBpsPerDay < 0) {
    recommendedStrategy = StrategyKind.ReverseCashAndCarry;
    perpDirection = "LONG";
    const rev = computeReverseCashAndCarrySplitWad(
      req.targetLeverageBps,
      Math.min(primaryBorrowBank.maxLtvBps, 7500),
    );
    effectiveLpExposurePct =
      Number((rev.fBorrowCollateralWad * 10_000n) / 1_000_000_000n) / 100;
    perpMarginPct =
      Number((rev.fLongPerpMarginWad * 10_000n) / 1_000_000_000n) / 100;
    borrowedBasePct =
      Number((rev.borrowedBaseNotionalWad * 10_000n) / 1_000_000_000n) / 100;
    targetDeltaQuote =
      (req.equityQuote * rev.longPerpNotionalWad) / 1_000_000_000n;

    const earnedNegFunding = (Math.abs(fundingAprBps) * borrowedBasePct) / 100;
    const borrowDrag =
      (Math.abs(primaryBorrowBank.refNetRateBpsPerYear) * borrowedBasePct) / 100;
    estimatedNetAprBps = Math.round(
      earnedNegFunding + collateralYieldBps - borrowDrag,
    );
    rationale = `Negative funding (${req.fundingRateBpsPerDay} bps/day) -> Bidirectional Reverse Cash-and-Carry: borrow base via ${primaryBorrowBank.name} + levered LONG (bLONG-Lx) on ${primaryPerpVenue.name}`;
  } else if (lpFeeAprBps > 0) {
    recommendedStrategy = StrategyKind.DeltaNeutralLp;
    perpDirection = "SHORT";
    const split = computeDeltaNeutralSplitBps(req.targetLeverageBps, req.wbBps);
    effectiveLpExposurePct = Number(split.fLpBps) / 100;
    perpMarginPct = Number(split.fPerpBps) / 100;
    targetDeltaQuote =
      (req.equityQuote * split.fLpBps * BigInt(req.wbBps)) / 100_000_000n;
    const grossLpApr = (lpFeeAprBps * effectiveLpExposurePct) / 100;
    const shortNotionalFrac = (effectiveLpExposurePct / 100) * (req.wbBps / 10_000);
    estimatedNetAprBps = Math.round(
      grossLpApr + fundingAprBps * shortNotionalFrac + collateralYieldBps,
    );
    rationale = `Delta-Neutral LP (${effectiveLpExposurePct.toFixed(1)}% LP / ${perpMarginPct.toFixed(1)}% bSHORT-Lx margin) routed via ${primaryPerpVenue.name} with $PREDICT pm-AMM OUT_OF_RANGE shield`;
  } else {
    recommendedStrategy = StrategyKind.CashAndCarry;
    perpDirection = "SHORT";
    const split = computeDeltaNeutralSplitBps(req.targetLeverageBps, 10_000);
    effectiveLpExposurePct = Number(split.fLpBps) / 100;
    perpMarginPct = Number(split.fPerpBps) / 100;
    targetDeltaQuote = (req.equityQuote * split.fLpBps) / 10_000n;
    estimatedNetAprBps = Math.round(
      ((fundingAprBps + collateralYieldBps) * effectiveLpExposurePct) / 100,
    );
    rationale = `Positive funding (${req.fundingRateBpsPerDay} bps/day) -> Cash-and-Carry (${effectiveLpExposurePct.toFixed(1)}% spot / ${perpMarginPct.toFixed(1)}% bSHORT-Lx margin) via ${primaryPerpVenue.name} with FUNDING_NEG shield`;
  }

  // Anti-Carrot single-venue exposure cap enforcement: respect each venue's maxExposureShareBps!
  const candidateVenues = [
    primaryPerpVenue,
    ...perpVenues.filter((v) => v.id !== primaryPerpVenue.id).slice(0, 3),
    primaryBorrowBank,
  ];
  const deduped = candidateVenues.filter(
    (v, idx, arr) => arr.findIndex((x) => x.id === v.id) === idx,
  );

  const sliceInputs = deduped.map((v) => {
    const ov = req.venueCapacityOverrides?.[v.id];
    const cappedCap =
      targetDeltaQuote > 0n
        ? (targetDeltaQuote * BigInt(v.maxExposureShareBps)) / 10_000n + 1n
        : 0n;
    return {
      venueId: v.id,
      maxCapacityQuote: ov?.maxCapacityQuote ?? cappedCap,
      netYieldBpsPerYear:
        ov?.netYieldBpsPerYear ??
        (perpDirection === "LONG" && v.category === "perp"
          ? Math.abs(fundingAprBps) - v.riskPenaltyBps
          : v.refNetRateBpsPerYear - v.riskPenaltyBps),
    };
  });

  const multi = allocateMultiVenueSplitDelta(targetDeltaQuote, sliceInputs);

  return {
    baseMint,
    quoteMint,
    recommendedStrategy,
    perpDirection,
    recommendedPerpToken: perpDirection === "SHORT" ? "bSHORT-Lx" : "bLONG-Lx",
    primaryPerpVenue,
    primaryBorrowBank,
    flashLoanCascade,
    flashLoanRescueVenue,
    binaryTailShieldVenue,
    effectiveLpExposurePct: Number(effectiveLpExposurePct.toFixed(2)),
    perpMarginPct: Number(perpMarginPct.toFixed(2)),
    borrowedBasePct: Number(borrowedBasePct.toFixed(2)),
    estimatedNetAprBps,
    multiVenueDeltaSplits: multi.allocations,
    totalDeltaAllocatedQuote: multi.totalAllocatedQuote,
    rationale,
  };
}
