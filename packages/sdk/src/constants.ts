import { PublicKey } from "@solana/web3.js";

// ============================================================================
// Canonical BlenderVaults Program IDs (docs/architecture.md §2)
// ============================================================================

export const BLENDER_VAULTS_PROGRAM_ID = new PublicKey(
  "8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ",
);

export const BLENDER_BINARY_PROGRAM_ID = new PublicKey(
  "55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen",
);

export const BLENDER_VENUE_PROGRAM_ID = new PublicKey(
  "9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7",
);

export const BLENDER_KERNEL_PROGRAM_ID = new PublicKey(
  "2sLAGcn8JnD3gvkQUbcAw3JrjGUgfhXuJkgR9BzALxvS",
);

// ============================================================================
// Verified External Solana Protocol IDs (docs/architecture.md §2 & §6)
// ============================================================================

export const SYSTEM_PROGRAM_ID = new PublicKey(
  "11111111111111111111111111111111",
);

export const TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
);

export const TOKEN_2022_PROGRAM_ID = new PublicKey(
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
);

export const ASSOCIATED_TOKEN_PROGRAM_ID = new PublicKey(
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
);

export const PREDICT_PM_AMM_PROGRAM_ID = new PublicKey(
  "EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV",
);

export const MAINNET_USDG_MINT = new PublicKey(
  "2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH",
);

export const TOROSOL_MINT = new PublicKey(
  "Gmd2K22WVRjhMH7eFfAWNa2y782zKSgHcgd8Gd457Mzt",
);

// Live Solana Mainnet Initialized Accounts (toroSOL / USDC)
export const MAINNET_TOROSOL_VENUE_MARKET = new PublicKey(
  "FwX2X3iFyk41A6PwQAYnBfMCf313j4YbptgWWUbiyERi",
);

export const MAINNET_TOROSOL_VENUE_BANK = new PublicKey(
  "DeNZ5P3ohEDJ4YjRKEMfTPYtDLVVF2BSyLrAYGQu3xuh",
);

export const MAINNET_TOROSOL_SHORT_POOL = new PublicKey(
  "GnsbrqxuWD2bgAow7DYxJAdnbEBFANmt2jjKBK7zWDJP",
);

export const MAINNET_TOROSOL_BINARY_MARKET = new PublicKey(
  "HnmDxSe9Bmn1cw6LkEhPa46w3avycMMVxjRVjLqCsdDJ",
);

export const MAINNET_TOROSOL_DN_VAULT = new PublicKey(
  "DjZvjPiaZKgmfmgZoypAME6xJKPware2RTb1d62bxFon",
);

export const PHOENIX_PERP_PROGRAM_ID = new PublicKey(
  "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih",
);

export const PHOENIX_PERP_BETA_PROGRAM_ID = new PublicKey(
  "phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf",
);

export const PHOENIX_PERP_GLOBAL_CONFIG = new PublicKey(
  "2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ",
);

export const PHOENIX_EMBER_MARGIN_PROGRAM_ID = new PublicKey(
  "EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy",
);

export const PHOENIX_SPOT_V1_PROGRAM_ID = new PublicKey(
  "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY",
);

export const DRIFT_V2_PROGRAM_ID = new PublicKey(
  "dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH",
);

export const DRIFT_VAULTS_PROGRAM_ID = new PublicKey(
  "vAuLTsYRvSfZRuRB3XgvkLpRGgY81MhBVXDirPuLCix",
);

export const ORCA_WHIRLPOOL_PROGRAM_ID = new PublicKey(
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
);

export const RAYDIUM_CPMM_PROGRAM_ID = new PublicKey(
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
);

export const RAYDIUM_CLMM_PROGRAM_ID = new PublicKey(
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
);

export const METEORA_DLMM_PROGRAM_ID = new PublicKey(
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
);

export const WORLD_PREDICT_PROGRAM_ID = new PublicKey(
  "prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM",
);

export const WORLD_CASH_MINT = new PublicKey(
  "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH",
);

export const DFLOW_ROUTER_PROGRAM_ID = new PublicKey(
  "DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH",
);

export const PYTH_PULL_RECEIVER_PROGRAM_ID = new PublicKey(
  "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ",
);

export const PYTH_LAZER_PROGRAM_ID = new PublicKey(
  "pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt",
);

export const CHAINLINK_VERIFIER_PROGRAM_ID = new PublicKey(
  "Gt9S41PtjR58CbG9JhJ3J6vxesqrNAswbWYbLNTMZA3c",
);

export const JITO_TIP_ACCOUNTS: readonly PublicKey[] = [
  new PublicKey("96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5"),
  new PublicKey("HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe"),
  new PublicKey("Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY"),
  new PublicKey("ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49"),
  new PublicKey("DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh"),
  new PublicKey("ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt"),
  new PublicKey("DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL"),
  new PublicKey("3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT"),
] as const;

export const MAINNET_USDC_MINT = new PublicKey(
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
);

export const WRAPPED_SOL_MINT = new PublicKey(
  "So11111111111111111111111111111111111111112",
);

// Eco-Wide Permissionless Lending Banks, Prime Brokerage, Leveraged CLMM & Yielding Collateral
// Verified Dec 2026 Registry (docs/solana-dn-leverage-map.md §7)
export const MARGINFI_V2_PROGRAM_ID = new PublicKey(
  "MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA",
);

export const KAMINO_LEND_V2_PROGRAM_ID = new PublicKey(
  "KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD",
);

export const KAMINO_KTOKEN_PROGRAM_ID = new PublicKey(
  "6LtLpnUFNByNXLyCoK9wA2MykKAmQNZKBdY8s47dehDc",
);

export const JUPITER_LEND_EARN_PROGRAM_ID = new PublicKey(
  "jup3YeL8QhtSx1e253b2FDvsMNC87fDrgQZivbrndc9",
);

export const JUPITER_LEND_LIQUIDITY_PROGRAM_ID = new PublicKey(
  "jupeiUmn818Jg1ekPURTpr4mFo29p46vygyykFJ3wZC",
);

export const JUPITER_LEND_BORROW_PROGRAM_ID = new PublicKey(
  "jupr81YtYssSyPt8jbnGuiWon5f6x9TcDEFxYe3Bdzi",
);

export const DEFITUNA_PROGRAM_ID = new PublicKey(
  "tuna4uSQZncNeeiAMKbstuxA9CUkHH6HmC64wgmnogD",
);

export const DEFITUNA_FUSION_AMM_PROGRAM_ID = new PublicKey(
  "fUSioN9YKKSa3CUC2YUc4tPkHJ5Y6XW1yz8y6F7qWz9",
);

export const LOOPSCALE_PROGRAM_ID = new PublicKey(
  "1oopBoJG58DgkUVKkEzKgyG9dvRmpgeEm1AVjoHkF78",
);

export const EXPONENT_V2_PROGRAM_ID = new PublicKey(
  "ExponentnaRg3CQbW6dqQNZKXp7gtZ9DGMp1cwC4HAS7",
);

export const SAVE_SOLEND_PROGRAM_ID = new PublicKey(
  "So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo",
);

export const PACIFICA_PERP_PROGRAM_ID = new PublicKey(
  "PCFA5iYgmqK6MqPhWNKg7Yv7auX7VZ4Cx7T1eJyrAMH",
);

export const DERIVERSE_PERP_PROGRAM_ID = new PublicKey(
  "DRVSpZ2YUYYKgZP8XtLhAGtT1zYSCKzeHfb4DgRnrgqD",
);

export const GMTRADE_PERP_PROGRAM_ID = new PublicKey(
  "Gmso1uvJnLbawvw7yezdfCDcPydwW2s2iqG3w6MDucLo",
);

export const PARCL_V3_PROGRAM_ID = new PublicKey(
  "3parcLrT7WnXAcyPfkCz49oofuuf2guUKkjuFkAhZW8Y",
);

export const JUPITER_PERPS_PROGRAM_ID = new PublicKey(
  "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu",
);

export const SYRUP_USDC_MINT = new PublicKey(
  "AvZZF1YaZDziPY2RCK4oJrRVrbN3mTD9NL24hPeaZeUj",
);

export const ONDO_USDY_MINT = new PublicKey(
  "A1KLoBrKBde8Ty9qtNQUtq3C2ortoC3u7twggz7sEto6",
);

export const ETHENA_SUSDE_MINT = new PublicKey(
  "Eh6XEPhSwoLv5wFApukmnaVSHQ6sAnoD9BmgmwQoN2sN",
);

export const SKY_USDS_MINT = new PublicKey(
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA",
);

export const JITO_SOL_MINT = new PublicKey(
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
);

export const SANCTUM_INF_MINT = new PublicKey(
  "5oVNBeEEQvYi1cX3ir8Dx5n1P7pdxydbGF2X4TxVusJm",
);

export const FRAGMETRIC_FRAGSOL_MINT = new PublicKey(
  "FRAGSEthVFL7fdqM8hxfxkfCZzUvmg21cqPJVvC1qdbo",
);

export const SOLAYER_SSOL_MINT = new PublicKey(
  "sSo14endRuUbvQaJS3dq36Q829a3A6BEfoeeRGJywEh",
);

export const JUPSOL_MINT = new PublicKey(
  "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v",
);

export const JLP_MINT = new PublicKey(
  "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4",
);

// ============================================================================
// Quantitative Precision & Immutable Hard Protocol Ceilings (§4.1)
// ============================================================================

export const BPS = 10_000n;
export const SPLIT_SCALE = 1_000_000_000n;
export const WAD = SPLIT_SCALE;
export const Q64_ONE = 1n << 64n;
export const PRICE_PRECISION = 1_000_000n;
export const VIRTUAL_ASSETS = 1n;
export const VIRTUAL_SHARES = 1_000n;

export const MIN_LEVERAGE_BPS = 10_000;
export const HARD_MAX_LEVERAGE_BPS = 200_000;
export const HARD_MAX_REBALANCE_SLIPPAGE_BPS = 50;
export const HARD_MAX_KEEPER_BOUNTY_BPS = 25;
export const HARD_MAX_HEDGE_BUDGET_BPS = 1_000;
export const HARD_MAX_WITHDRAW_FEE_BPS = 100;
export const HARD_MAX_PERF_FEE_BPS = 2_000;
export const HARD_MAX_MGMT_FEE_BPS = 500;
export const MIN_MAINT_MARGIN_BPS = 500;

export const SECONDS_PER_DAY = 86_400n;
export const SECONDS_PER_YEAR = 31_536_000n;

export const ANCHOR_DISCRIMINATOR_SIZE = 8;

// Lean-SVM Certified Kernel Constants (docs/formal-verification.md §6 Module G)
export const KERNEL_MAGIC_BLENDER = 0x424c4e44; // "BLND" LE
export const KERNEL_CLOSED_TOMBSTONE = 0x44454144; // "DEAD" LE
export const KERNEL_STATE_SIZE = 96;

// ============================================================================
// Protocol Enumerations (§5)
// ============================================================================

export enum VenueAmmKind {
  Cpmm = 0,
  Clmm = 1,
}

export enum StrategyKind {
  CashAndCarry = 0,
  DeltaNeutralLp = 1,
  ReverseCashAndCarry = 2,
  HybridBorrowLpGamma = 3,
}

export enum AmmMode {
  Cpmm = 0,
  Clmm = 1,
}

export enum VenueKind {
  BlenderVenue = 0,
  PhoenixPerp = 1,
  DriftV2 = 2,
  DriftV2Velocity = 2,
  RaydiumCpmm = 3,
  OrcaWhirlpool = 4,
  RaydiumClmm = 5,
  MeteoraDlmm = 6,
  PacificaPerp = 7,
  BulkPerp = 8,
  DeriversePerp = 9,
  GmTradePerp = 10,
  RangerSor = 11,
  JupiterPerps = 12,
  PercolatorSlab = 13,
  WasabiLeverage = 14,
  ParclV3 = 15,
  SolayerMarginTrade = 16,
  DefiTunaFusion = 17,
  PredictPmAmm = 18,
  DFlowKalshi = 19,
  WorldPredict = 20,
}

/** Stored in BlenderVault._pad[0] (zero byte-offset shift!) */
export enum BorrowVenueKind {
  NoneOrBlenderBank = 0,
  MarginfiV2Project0 = 1,
  KaminoLendV2 = 2,
  JupiterLendV2 = 3,
  DefiTunaLend = 4,
  LoopscaleOrderbook = 5,
  SaveSolend = 6,
  ExponentPtLoop = 7,
  RateXYieldMargin = 8,
  SandglassYield = 9,
  NxFinanceFulcrum = 10,
  VectisDnVault = 11,
}

/** Stored in BlenderVault._pad[1] (zero byte-offset shift!) */
export enum CollateralKind {
  AnyPermissionlessMint = 0,
  Usdc = 1,
  Usdt = 2,
  Cash = 3,
  Usdg = 4,
  SyrupUsdc = 5,
  OndoUsdy = 6,
  EthenaSUsde = 7,
  SkyUsds = 8,
  JitoSol = 9,
  SanctumInf = 10,
  FragSol = 11,
  SolayerSSol = 12,
  JupSol = 13,
  Jlp = 14,
  KaminoKToken = 15,
  ExponentPt = 16,
}

/** Stored in BlenderVault._pad[2] (zero byte-offset shift!) */
export enum FlashVenueKind {
  None = 0,
  JupiterLendFlash = 1,
  MarginfiP0Flash = 2,
  KaminoLendFlash = 3,
  SaveSolendFlash = 4,
}

export enum FundingMode {
  AlwaysActive = 0,
  DeRiskOnNegative = 1,
  BinaryHedged = 2,
  AutoFlipBidirectional = 3,
}

export enum PredicateKind {
  FundingRegime = 0,
  PriceRangeBound = 1,
  PriceAbove = 2,
  AuthorityDecider = 3,
}

export enum BinaryDecision {
  Undecided = 0,
  Pass = 1,
  Fail = 2,
}

export enum BinaryAmmCurve {
  None = 0,
  Cpmm = 1,
  GaussianPmAmm = 2,
}

// ============================================================================
// Anchor v2 Compact 1-Byte Instruction Discriminators (§5)
// ============================================================================

export const VENUE_IX_DISCRIM = {
  initVenueMarket: 0,
  updateOracleAndFunding: 1,
  accrueFunding: 2,
  initPerpPosition: 3,
  depositPerpMargin: 4,
  withdrawPerpMargin: 5,
  modifyPerpPosition: 6,
  spotSwap: 7,
  initLpPosition: 8,
  addLpLiquidity: 9,
  removeLpLiquidity: 10,
  recenterLpRange: 11,
  liquidatePerpPosition: 12,
  // Additive Permissionless Any-Mint Lending Banks (VenueBank, ix 13..18)
  initBank: 13,
  depositBank: 14,
  borrowBank: 15,
  repayBank: 16,
  withdrawBank: 17,
  initBankPosition: 18,
} as const;

export const BINARY_IX_DISCRIM = {
  initBinaryMarket: 0,
  splitMint: 1,
  mergeBurn: 2,
  tradeBinary: 3,
  seedBinaryAmm: 4,
  buyOutcomeAmm: 5,
  sellOutcomeAmm: 6,
  settleFromOracle: 7,
  decideAuthority: 8,
  redeemSettled: 9,
  routePredictPmAmm: 10,
} as const;

export const VAULTS_IX_DISCRIM = {
  initShortPool: 0,
  mintShortReceipt: 1,
  burnShortReceipt: 2,
  crankRebalanceShort: 3,
  initVault: 4,
  deposit: 5,
  withdraw: 6,
  crankRebalance: 7,
  buyBinaryHedge: 8,
  redeemBinaryHedge: 9,
  updateVaultParams: 10,
  setDepositsPaused: 11,
  harvestFees: 12,
  // Additive Tokenized Levered LONG (bLONG-Lx) Pool Instructions
  initLongPool: 13,
  mintLongReceipt: 14,
  burnLongReceipt: 15,
  crankRebalanceLong: 16,
} as const;

export const KERNEL_IX_DISCRIM = {
  computeDeltaSplit: 0,
  depositShares: 1,
  redeemShares: 2,
  binaryMintPair: 3,
} as const;
