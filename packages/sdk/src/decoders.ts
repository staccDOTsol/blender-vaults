import { PublicKey } from "@solana/web3.js";
import {
  ANCHOR_DISCRIMINATOR_SIZE,
  AmmMode,
  BinaryAmmCurve,
  BinaryDecision,
  BorrowVenueKind,
  CollateralKind,
  FlashVenueKind,
  FundingMode,
  KERNEL_MAGIC_BLENDER,
  KERNEL_STATE_SIZE,
  PredicateKind,
  StrategyKind,
  VenueAmmKind,
  VenueKind,
} from "./constants.js";
import {
  readI128LE,
  readU128LE,
  writeI128LE,
  writeU128LE,
} from "./crypto.js";

// ============================================================================
// Exact Frozen Account Sizes (docs/architecture.md §5 & formal-verification.md)
// ============================================================================

export const VENUE_MARKET_PAYLOAD_SIZE = 456;
export const VENUE_MARKET_ACCOUNT_SIZE =
  ANCHOR_DISCRIMINATOR_SIZE + VENUE_MARKET_PAYLOAD_SIZE; // 464

export const PERP_POSITION_PAYLOAD_SIZE = 128;
export const PERP_POSITION_ACCOUNT_SIZE =
  ANCHOR_DISCRIMINATOR_SIZE + PERP_POSITION_PAYLOAD_SIZE; // 136

export const LP_POSITION_PAYLOAD_SIZE = 168;
export const LP_POSITION_ACCOUNT_SIZE =
  ANCHOR_DISCRIMINATOR_SIZE + LP_POSITION_PAYLOAD_SIZE; // 176

export const BINARY_MARKET_PAYLOAD_SIZE = 496;
export const BINARY_MARKET_ACCOUNT_SIZE =
  ANCHOR_DISCRIMINATOR_SIZE + BINARY_MARKET_PAYLOAD_SIZE; // 504

export const LEVERAGED_SHORT_POOL_PAYLOAD_SIZE = 400;
export const LEVERAGED_SHORT_POOL_ACCOUNT_SIZE =
  ANCHOR_DISCRIMINATOR_SIZE + LEVERAGED_SHORT_POOL_PAYLOAD_SIZE; // 408

export const BLENDER_VAULT_PAYLOAD_SIZE = 800;
export const BLENDER_VAULT_ACCOUNT_SIZE =
  ANCHOR_DISCRIMINATOR_SIZE + BLENDER_VAULT_PAYLOAD_SIZE; // 808

export const BLENDER_GUARD_STATE_SIZE = KERNEL_STATE_SIZE; // 96 (no Anchor discr)

// ============================================================================
// Exact Payload Byte Offset Tables (relative to start of Pod payload)
// ============================================================================

export const VENUE_MARKET_OFFSETS = {
  authority: 0,
  baseMint: 32,
  quoteMint: 64,
  baseVault: 96,
  quoteVault: 128,
  perpVault: 160,
  baseTokenProgram: 192,
  quoteTokenProgram: 224,
  oracleFeed: 256,
  oraclePriceE6: 288,
  markPriceE6: 296,
  lastOracleTs: 304,
  lastFundingTs: 312,
  fundingRateBpsPerDay: 320,
  longOiBase: 328,
  shortOiBase: 336,
  ammBaseReserve: 344,
  ammQuoteReserve: 352,
  sqrtPriceX64: 360,
  cumFundingQ64: 376,
  ammLiquidity: 392,
  feeGrowthBaseQ64: 408,
  feeGrowthQuoteQ64: 424,
  oracleConfBps: 440,
  maintMarginBps: 442,
  initMarginBps: 444,
  perpTakerFeeBps: 446,
  ammFeeBps: 448,
  ammKind: 450,
  baseDecimals: 451,
  quoteDecimals: 452,
  bump: 453,
  _pad: 454,
} as const;

export const PERP_POSITION_OFFSETS = {
  venueMarket: 0,
  owner: 32,
  marginQuote: 64,
  baseSize: 72,
  realizedPnlQuote: 80,
  quoteEntry: 88,
  lastCumFundingQ64: 104,
  bump: 120,
  _pad: 121,
} as const;

export const LP_POSITION_OFFSETS = {
  venueMarket: 0,
  owner: 32,
  feeOwedBase: 64,
  feeOwedQuote: 72,
  liquidity: 80,
  sqrtPriceLowerX64: 96,
  sqrtPriceUpperX64: 112,
  lastFeeGrowthBase: 128,
  lastFeeGrowthQuote: 144,
  bump: 160,
  _pad: 161,
} as const;

export const BINARY_MARKET_OFFSETS = {
  creator: 0,
  decider: 32,
  oracleAccount: 64,
  collateralMint: 96,
  collateralEscrow: 128,
  passMint: 160,
  failMint: 192,
  ammPassVault: 224,
  ammFailVault: 256,
  tokenProgram: 288,
  externalPmAmmPool: 320,
  marketId: 352,
  unitCollateral: 360,
  circulation: 368,
  mintEndSlot: 376,
  decideEndSlot: 384,
  expiryTs: 392,
  initialExpirySpanSecs: 400,
  thresholdI64: 408,
  upperBoundU64: 416,
  ammPassReserve: 424,
  ammFailReserve: 432,
  ammLiquidityL: 440,
  totalVolumeQuote: 448,
  totalFeesQuote: 456,
  snapshotCumFunding: 464,
  ammFeeBps: 480,
  predicateKind: 482,
  decision: 483,
  ammCurve: 484,
  collateralDecimals: 485,
  settled: 486,
  reentrancyLock: 487,
  bump: 488,
  passMintBump: 489,
  failMintBump: 490,
  _pad: 491,
} as const;

export const LEVERAGED_SHORT_POOL_OFFSETS = {
  authority: 0,
  venueProgram: 32,
  venueMarket: 64,
  perpPosition: 96,
  quoteMint: 128,
  baseMint: 160,
  shortShareMint: 192,
  quoteVault: 224,
  quoteTokenProgram: 256,
  shareTokenProgram: 288,
  poolId: 320,
  totalShares: 328,
  lastNavQuote: 336,
  lastRebalanceTs: 344,
  cumulativeRebalances: 352,
  targetLeverageBps: 360,
  hardMaxLeverageBps: 364,
  rebalanceDriftBps: 368,
  minRebalanceIntervalSecs: 372,
  maxOracleStalenessSecs: 376,
  lastMarginRatioBps: 380,
  hardMaxSlippageBps: 384,
  hardMaxKeeperBountyBps: 386,
  keeperBountyBps: 388,
  maxOracleConfBps: 390,
  venueKind: 392,
  quoteDecimals: 393,
  baseDecimals: 394,
  shareDecimals: 395,
  reentrancyLock: 396,
  depositsPaused: 397,
  bump: 398,
  mintBump: 399,
} as const;

export const BLENDER_VAULT_OFFSETS = {
  authority: 0,
  feeRecipient: 32,
  venueProgram: 64,
  venueMarket: 96,
  spotAmmProgram: 128,
  quoteMint: 160,
  baseMint: 192,
  shareMint: 224,
  quoteVault: 256,
  baseVault: 288,
  shortPool: 320,
  shortReceiptVault: 352,
  perpPosition: 384,
  lpPosition: 416,
  binaryProgram: 448,
  activeHedgeMarket: 480,
  hedgeTokenVault: 512,
  quoteTokenProgram: 544,
  baseTokenProgram: 576,
  shareTokenProgram: 608,
  vaultId: 640,
  totalShares: 648,
  lastNavQuote: 656,
  lastFeeTs: 664,
  lastRebalanceTs: 672,
  cumulativeYieldQuote: 680,
  cumulativeRebalances: 688,
  hwmNavPerShareQ64: 696,
  hardMaxLeverageBps: 712,
  targetLeverageBps: 716,
  maxLeverageDriftBps: 720,
  fundingExitBpsPerDay: 724,
  fundingEnterBpsPerDay: 728,
  maxOracleStalenessSecs: 732,
  minRebalanceIntervalSecs: 736,
  lastMarginRatioBps: 740,
  hardMaxRebalanceSlippageBps: 744,
  hardMaxKeeperBountyBps: 746,
  hardMaxHedgeBudgetBps: 748,
  reserveBufferBps: 750,
  maxDeltaDriftBps: 752,
  targetDeltaTolBps: 754,
  idleDriftBps: 756,
  clmmRangeWidthBps: 758,
  perfFeeBps: 760,
  mgmtFeeBps: 762,
  withdrawFeeBps: 764,
  keeperBountyBps: 766,
  hedgeBudgetBps: 768,
  maxOracleConfBps: 770,
  maxMarkDeviationBps: 772,
  lastWbBps: 774,
  lastFLpBps: 776,
  lastFPerpBps: 778,
  lastNetDeltaBps: 780,
  strategyKind: 782,
  ammMode: 783,
  venueKind: 784,
  fundingMode: 785,
  quoteDecimals: 786,
  baseDecimals: 787,
  shareDecimals: 788,
  reentrancyLock: 789,
  depositsPaused: 790,
  isDerisked: 791,
  bump: 792,
  shareMintBump: 793,
  _pad: 794,
} as const;

export const BLENDER_GUARD_STATE_OFFSETS = {
  magic: 0,
  flags: 4,
  fLpBps: 8,
  fPerpBps: 16,
  totalAssets: 24,
  totalShares: 32,
  binaryEscrow: 40,
  passSupply: 48,
  failSupply: 56,
  maxLevBps: 64,
  maxDeltaBps: 72,
  reserved: 80,
} as const;

// ============================================================================
// Decoded TypeScript Account Interfaces
// ============================================================================

export interface VenueMarketAccount {
  discriminator: Uint8Array;
  authority: PublicKey;
  baseMint: PublicKey;
  quoteMint: PublicKey;
  baseVault: PublicKey;
  quoteVault: PublicKey;
  perpVault: PublicKey;
  baseTokenProgram: PublicKey;
  quoteTokenProgram: PublicKey;
  oracleFeed: PublicKey;
  oraclePriceE6: bigint;
  markPriceE6: bigint;
  lastOracleTs: bigint;
  lastFundingTs: bigint;
  fundingRateBpsPerDay: bigint;
  longOiBase: bigint;
  shortOiBase: bigint;
  ammBaseReserve: bigint;
  ammQuoteReserve: bigint;
  sqrtPriceX64: bigint;
  cumFundingQ64: bigint;
  ammLiquidity: bigint;
  feeGrowthBaseQ64: bigint;
  feeGrowthQuoteQ64: bigint;
  oracleConfBps: number;
  maintMarginBps: number;
  initMarginBps: number;
  perpTakerFeeBps: number;
  ammFeeBps: number;
  ammKind: VenueAmmKind;
  baseDecimals: number;
  quoteDecimals: number;
  bump: number;
}

export interface PerpPositionAccount {
  discriminator: Uint8Array;
  venueMarket: PublicKey;
  owner: PublicKey;
  marginQuote: bigint;
  baseSize: bigint;
  realizedPnlQuote: bigint;
  quoteEntry: bigint;
  lastCumFundingQ64: bigint;
  bump: number;
}

export interface LpPositionAccount {
  discriminator: Uint8Array;
  venueMarket: PublicKey;
  owner: PublicKey;
  feeOwedBase: bigint;
  feeOwedQuote: bigint;
  liquidity: bigint;
  sqrtPriceLowerX64: bigint;
  sqrtPriceUpperX64: bigint;
  lastFeeGrowthBase: bigint;
  lastFeeGrowthQuote: bigint;
  bump: number;
}

export interface BinaryMarketAccount {
  discriminator: Uint8Array;
  creator: PublicKey;
  decider: PublicKey;
  oracleAccount: PublicKey;
  collateralMint: PublicKey;
  collateralEscrow: PublicKey;
  passMint: PublicKey;
  failMint: PublicKey;
  ammPassVault: PublicKey;
  ammFailVault: PublicKey;
  tokenProgram: PublicKey;
  externalPmAmmPool: PublicKey;
  marketId: bigint;
  unitCollateral: bigint;
  circulation: bigint;
  mintEndSlot: bigint;
  decideEndSlot: bigint;
  expiryTs: bigint;
  initialExpirySpanSecs: bigint;
  thresholdI64: bigint;
  upperBoundU64: bigint;
  ammPassReserve: bigint;
  ammFailReserve: bigint;
  ammLiquidityL: bigint;
  totalVolumeQuote: bigint;
  totalFeesQuote: bigint;
  snapshotCumFunding: bigint;
  ammFeeBps: number;
  predicateKind: PredicateKind;
  decision: BinaryDecision;
  ammCurve: BinaryAmmCurve;
  collateralDecimals: number;
  settled: boolean;
  reentrancyLock: boolean;
  bump: number;
  passMintBump: number;
  failMintBump: number;
}

export interface LeveragedShortPoolAccount {
  discriminator: Uint8Array;
  authority: PublicKey;
  venueProgram: PublicKey;
  venueMarket: PublicKey;
  perpPosition: PublicKey;
  quoteMint: PublicKey;
  baseMint: PublicKey;
  shortShareMint: PublicKey;
  quoteVault: PublicKey;
  quoteTokenProgram: PublicKey;
  shareTokenProgram: PublicKey;
  poolId: bigint;
  totalShares: bigint;
  lastNavQuote: bigint;
  lastRebalanceTs: bigint;
  cumulativeRebalances: bigint;
  targetLeverageBps: number;
  hardMaxLeverageBps: number;
  rebalanceDriftBps: number;
  minRebalanceIntervalSecs: number;
  maxOracleStalenessSecs: number;
  lastMarginRatioBps: number;
  hardMaxSlippageBps: number;
  hardMaxKeeperBountyBps: number;
  keeperBountyBps: number;
  maxOracleConfBps: number;
  venueKind: VenueKind;
  quoteDecimals: number;
  baseDecimals: number;
  shareDecimals: number;
  reentrancyLock: boolean;
  depositsPaused: boolean;
  bump: number;
  mintBump: number;
}

export interface BlenderVaultAccount {
  discriminator: Uint8Array;
  authority: PublicKey;
  feeRecipient: PublicKey;
  venueProgram: PublicKey;
  venueMarket: PublicKey;
  spotAmmProgram: PublicKey;
  quoteMint: PublicKey;
  baseMint: PublicKey;
  shareMint: PublicKey;
  quoteVault: PublicKey;
  baseVault: PublicKey;
  shortPool: PublicKey;
  shortReceiptVault: PublicKey;
  perpPosition: PublicKey;
  lpPosition: PublicKey;
  binaryProgram: PublicKey;
  activeHedgeMarket: PublicKey;
  hedgeTokenVault: PublicKey;
  quoteTokenProgram: PublicKey;
  baseTokenProgram: PublicKey;
  shareTokenProgram: PublicKey;
  vaultId: bigint;
  totalShares: bigint;
  lastNavQuote: bigint;
  lastFeeTs: bigint;
  lastRebalanceTs: bigint;
  cumulativeYieldQuote: bigint;
  cumulativeRebalances: bigint;
  hwmNavPerShareQ64: bigint;
  hardMaxLeverageBps: number;
  targetLeverageBps: number;
  maxLeverageDriftBps: number;
  fundingExitBpsPerDay: number;
  fundingEnterBpsPerDay: number;
  maxOracleStalenessSecs: number;
  minRebalanceIntervalSecs: number;
  lastMarginRatioBps: number;
  hardMaxRebalanceSlippageBps: number;
  hardMaxKeeperBountyBps: number;
  hardMaxHedgeBudgetBps: number;
  reserveBufferBps: number;
  maxDeltaDriftBps: number;
  targetDeltaTolBps: number;
  idleDriftBps: number;
  clmmRangeWidthBps: number;
  perfFeeBps: number;
  mgmtFeeBps: number;
  withdrawFeeBps: number;
  keeperBountyBps: number;
  hedgeBudgetBps: number;
  maxOracleConfBps: number;
  maxMarkDeviationBps: number;
  lastWbBps: number;
  lastFLpBps: number;
  lastFPerpBps: number;
  lastNetDeltaBps: number;
  strategyKind: StrategyKind;
  ammMode: AmmMode;
  venueKind: VenueKind;
  fundingMode: FundingMode;
  quoteDecimals: number;
  baseDecimals: number;
  shareDecimals: number;
  reentrancyLock: boolean;
  depositsPaused: boolean;
  isDerisked: boolean;
  bump: number;
  shareMintBump: number;
  /** Repurposed from _pad[0] (offset 794) — zero byte-offset shift! */
  borrowVenueKind?: BorrowVenueKind;
  /** Repurposed from _pad[1] (offset 795) — zero byte-offset shift! */
  collateralKind?: CollateralKind;
  /** Repurposed from _pad[2] (offset 796) — zero byte-offset shift! */
  flashVenueKind?: FlashVenueKind;
}

export interface BlenderGuardStateAccount {
  magic: number;
  flags: number;
  settled: boolean;
  outcomePass: boolean;
  locked: boolean;
  fLpBps: bigint;
  fPerpBps: bigint;
  totalAssets: bigint;
  totalShares: bigint;
  binaryEscrow: bigint;
  passSupply: bigint;
  failSupply: bigint;
  maxLevBps: bigint;
  maxDeltaBps: bigint;
}

// ============================================================================
// Internal Zero-Copy Helpers
// ============================================================================

function toPayloadSlice(
  data: Uint8Array,
  payloadSize: number,
  name: string,
  hasDiscriminator: boolean,
): { discriminator: Uint8Array; bytes: Uint8Array; view: DataView } {
  const discLen = hasDiscriminator ? ANCHOR_DISCRIMINATOR_SIZE : 0;
  const required = discLen + payloadSize;
  if (data.byteLength < required) {
    throw new RangeError(
      `${name} account too small: expected at least ${required} bytes, got ${data.byteLength}`,
    );
  }
  const discriminator = hasDiscriminator
    ? data.slice(0, ANCHOR_DISCRIMINATOR_SIZE)
    : new Uint8Array(0);
  const bytes = data.subarray(discLen, discLen + payloadSize);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { discriminator, bytes, view };
}

function readPubkey(bytes: Uint8Array, offset: number): PublicKey {
  return new PublicKey(bytes.subarray(offset, offset + 32));
}

function writePubkey(bytes: Uint8Array, offset: number, pk: PublicKey): void {
  bytes.set(pk.toBytes(), offset);
}

// ============================================================================
// 1. VenueMarket (456B payload, 464B with 8B discr)
// ============================================================================

export function decodeVenueMarket(
  data: Uint8Array,
  hasDiscriminator = true,
): VenueMarketAccount {
  const { discriminator, bytes, view } = toPayloadSlice(
    data,
    VENUE_MARKET_PAYLOAD_SIZE,
    "VenueMarket",
    hasDiscriminator,
  );
  const o = VENUE_MARKET_OFFSETS;
  return {
    discriminator,
    authority: readPubkey(bytes, o.authority),
    baseMint: readPubkey(bytes, o.baseMint),
    quoteMint: readPubkey(bytes, o.quoteMint),
    baseVault: readPubkey(bytes, o.baseVault),
    quoteVault: readPubkey(bytes, o.quoteVault),
    perpVault: readPubkey(bytes, o.perpVault),
    baseTokenProgram: readPubkey(bytes, o.baseTokenProgram),
    quoteTokenProgram: readPubkey(bytes, o.quoteTokenProgram),
    oracleFeed: readPubkey(bytes, o.oracleFeed),
    oraclePriceE6: view.getBigUint64(o.oraclePriceE6, true),
    markPriceE6: view.getBigUint64(o.markPriceE6, true),
    lastOracleTs: view.getBigInt64(o.lastOracleTs, true),
    lastFundingTs: view.getBigInt64(o.lastFundingTs, true),
    fundingRateBpsPerDay: view.getBigInt64(o.fundingRateBpsPerDay, true),
    longOiBase: view.getBigUint64(o.longOiBase, true),
    shortOiBase: view.getBigUint64(o.shortOiBase, true),
    ammBaseReserve: view.getBigUint64(o.ammBaseReserve, true),
    ammQuoteReserve: view.getBigUint64(o.ammQuoteReserve, true),
    sqrtPriceX64: readU128LE(view, o.sqrtPriceX64),
    cumFundingQ64: readI128LE(view, o.cumFundingQ64),
    ammLiquidity: readU128LE(view, o.ammLiquidity),
    feeGrowthBaseQ64: readU128LE(view, o.feeGrowthBaseQ64),
    feeGrowthQuoteQ64: readU128LE(view, o.feeGrowthQuoteQ64),
    oracleConfBps: view.getUint16(o.oracleConfBps, true),
    maintMarginBps: view.getUint16(o.maintMarginBps, true),
    initMarginBps: view.getUint16(o.initMarginBps, true),
    perpTakerFeeBps: view.getUint16(o.perpTakerFeeBps, true),
    ammFeeBps: view.getUint16(o.ammFeeBps, true),
    ammKind: view.getUint8(o.ammKind) as VenueAmmKind,
    baseDecimals: view.getUint8(o.baseDecimals),
    quoteDecimals: view.getUint8(o.quoteDecimals),
    bump: view.getUint8(o.bump),
  };
}

export function encodeVenueMarket(
  account: Omit<VenueMarketAccount, "discriminator"> & { discriminator?: Uint8Array },
  includeDiscriminator = true,
): Uint8Array {
  const discLen = includeDiscriminator ? ANCHOR_DISCRIMINATOR_SIZE : 0;
  const out = new Uint8Array(discLen + VENUE_MARKET_PAYLOAD_SIZE);
  if (includeDiscriminator && account.discriminator) {
    out.set(account.discriminator.subarray(0, ANCHOR_DISCRIMINATOR_SIZE), 0);
  }
  const bytes = out.subarray(discLen);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = VENUE_MARKET_OFFSETS;

  writePubkey(bytes, o.authority, account.authority);
  writePubkey(bytes, o.baseMint, account.baseMint);
  writePubkey(bytes, o.quoteMint, account.quoteMint);
  writePubkey(bytes, o.baseVault, account.baseVault);
  writePubkey(bytes, o.quoteVault, account.quoteVault);
  writePubkey(bytes, o.perpVault, account.perpVault);
  writePubkey(bytes, o.baseTokenProgram, account.baseTokenProgram);
  writePubkey(bytes, o.quoteTokenProgram, account.quoteTokenProgram);
  writePubkey(bytes, o.oracleFeed, account.oracleFeed);
  view.setBigUint64(o.oraclePriceE6, account.oraclePriceE6, true);
  view.setBigUint64(o.markPriceE6, account.markPriceE6, true);
  view.setBigInt64(o.lastOracleTs, account.lastOracleTs, true);
  view.setBigInt64(o.lastFundingTs, account.lastFundingTs, true);
  view.setBigInt64(o.fundingRateBpsPerDay, account.fundingRateBpsPerDay, true);
  view.setBigUint64(o.longOiBase, account.longOiBase, true);
  view.setBigUint64(o.shortOiBase, account.shortOiBase, true);
  view.setBigUint64(o.ammBaseReserve, account.ammBaseReserve, true);
  view.setBigUint64(o.ammQuoteReserve, account.ammQuoteReserve, true);
  writeU128LE(view, o.sqrtPriceX64, account.sqrtPriceX64);
  writeI128LE(view, o.cumFundingQ64, account.cumFundingQ64);
  writeU128LE(view, o.ammLiquidity, account.ammLiquidity);
  writeU128LE(view, o.feeGrowthBaseQ64, account.feeGrowthBaseQ64);
  writeU128LE(view, o.feeGrowthQuoteQ64, account.feeGrowthQuoteQ64);
  view.setUint16(o.oracleConfBps, account.oracleConfBps, true);
  view.setUint16(o.maintMarginBps, account.maintMarginBps, true);
  view.setUint16(o.initMarginBps, account.initMarginBps, true);
  view.setUint16(o.perpTakerFeeBps, account.perpTakerFeeBps, true);
  view.setUint16(o.ammFeeBps, account.ammFeeBps, true);
  view.setUint8(o.ammKind, account.ammKind);
  view.setUint8(o.baseDecimals, account.baseDecimals);
  view.setUint8(o.quoteDecimals, account.quoteDecimals);
  view.setUint8(o.bump, account.bump);
  return out;
}

// ============================================================================
// 2. PerpPosition (128B payload, 136B with 8B discr)
// ============================================================================

export function decodePerpPosition(
  data: Uint8Array,
  hasDiscriminator = true,
): PerpPositionAccount {
  const { discriminator, bytes, view } = toPayloadSlice(
    data,
    PERP_POSITION_PAYLOAD_SIZE,
    "PerpPosition",
    hasDiscriminator,
  );
  const o = PERP_POSITION_OFFSETS;
  return {
    discriminator,
    venueMarket: readPubkey(bytes, o.venueMarket),
    owner: readPubkey(bytes, o.owner),
    marginQuote: view.getBigInt64(o.marginQuote, true),
    baseSize: view.getBigInt64(o.baseSize, true),
    realizedPnlQuote: view.getBigInt64(o.realizedPnlQuote, true),
    quoteEntry: readI128LE(view, o.quoteEntry),
    lastCumFundingQ64: readI128LE(view, o.lastCumFundingQ64),
    bump: view.getUint8(o.bump),
  };
}

export function encodePerpPosition(
  account: Omit<PerpPositionAccount, "discriminator"> & { discriminator?: Uint8Array },
  includeDiscriminator = true,
): Uint8Array {
  const discLen = includeDiscriminator ? ANCHOR_DISCRIMINATOR_SIZE : 0;
  const out = new Uint8Array(discLen + PERP_POSITION_PAYLOAD_SIZE);
  if (includeDiscriminator && account.discriminator) {
    out.set(account.discriminator.subarray(0, ANCHOR_DISCRIMINATOR_SIZE), 0);
  }
  const bytes = out.subarray(discLen);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = PERP_POSITION_OFFSETS;

  writePubkey(bytes, o.venueMarket, account.venueMarket);
  writePubkey(bytes, o.owner, account.owner);
  view.setBigInt64(o.marginQuote, account.marginQuote, true);
  view.setBigInt64(o.baseSize, account.baseSize, true);
  view.setBigInt64(o.realizedPnlQuote, account.realizedPnlQuote, true);
  writeI128LE(view, o.quoteEntry, account.quoteEntry);
  writeI128LE(view, o.lastCumFundingQ64, account.lastCumFundingQ64);
  view.setUint8(o.bump, account.bump);
  return out;
}

// ============================================================================
// 3. LpPosition (168B payload, 176B with 8B discr)
// ============================================================================

export function decodeLpPosition(
  data: Uint8Array,
  hasDiscriminator = true,
): LpPositionAccount {
  const { discriminator, bytes, view } = toPayloadSlice(
    data,
    LP_POSITION_PAYLOAD_SIZE,
    "LpPosition",
    hasDiscriminator,
  );
  const o = LP_POSITION_OFFSETS;
  return {
    discriminator,
    venueMarket: readPubkey(bytes, o.venueMarket),
    owner: readPubkey(bytes, o.owner),
    feeOwedBase: view.getBigUint64(o.feeOwedBase, true),
    feeOwedQuote: view.getBigUint64(o.feeOwedQuote, true),
    liquidity: readU128LE(view, o.liquidity),
    sqrtPriceLowerX64: readU128LE(view, o.sqrtPriceLowerX64),
    sqrtPriceUpperX64: readU128LE(view, o.sqrtPriceUpperX64),
    lastFeeGrowthBase: readU128LE(view, o.lastFeeGrowthBase),
    lastFeeGrowthQuote: readU128LE(view, o.lastFeeGrowthQuote),
    bump: view.getUint8(o.bump),
  };
}

export function encodeLpPosition(
  account: Omit<LpPositionAccount, "discriminator"> & { discriminator?: Uint8Array },
  includeDiscriminator = true,
): Uint8Array {
  const discLen = includeDiscriminator ? ANCHOR_DISCRIMINATOR_SIZE : 0;
  const out = new Uint8Array(discLen + LP_POSITION_PAYLOAD_SIZE);
  if (includeDiscriminator && account.discriminator) {
    out.set(account.discriminator.subarray(0, ANCHOR_DISCRIMINATOR_SIZE), 0);
  }
  const bytes = out.subarray(discLen);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = LP_POSITION_OFFSETS;

  writePubkey(bytes, o.venueMarket, account.venueMarket);
  writePubkey(bytes, o.owner, account.owner);
  view.setBigUint64(o.feeOwedBase, account.feeOwedBase, true);
  view.setBigUint64(o.feeOwedQuote, account.feeOwedQuote, true);
  writeU128LE(view, o.liquidity, account.liquidity);
  writeU128LE(view, o.sqrtPriceLowerX64, account.sqrtPriceLowerX64);
  writeU128LE(view, o.sqrtPriceUpperX64, account.sqrtPriceUpperX64);
  writeU128LE(view, o.lastFeeGrowthBase, account.lastFeeGrowthBase);
  writeU128LE(view, o.lastFeeGrowthQuote, account.lastFeeGrowthQuote);
  view.setUint8(o.bump, account.bump);
  return out;
}

// ============================================================================
// 4. BinaryMarket (496B payload, 504B with 8B discr)
// ============================================================================

export function decodeBinaryMarket(
  data: Uint8Array,
  hasDiscriminator = true,
): BinaryMarketAccount {
  const { discriminator, bytes, view } = toPayloadSlice(
    data,
    BINARY_MARKET_PAYLOAD_SIZE,
    "BinaryMarket",
    hasDiscriminator,
  );
  const o = BINARY_MARKET_OFFSETS;
  return {
    discriminator,
    creator: readPubkey(bytes, o.creator),
    decider: readPubkey(bytes, o.decider),
    oracleAccount: readPubkey(bytes, o.oracleAccount),
    collateralMint: readPubkey(bytes, o.collateralMint),
    collateralEscrow: readPubkey(bytes, o.collateralEscrow),
    passMint: readPubkey(bytes, o.passMint),
    failMint: readPubkey(bytes, o.failMint),
    ammPassVault: readPubkey(bytes, o.ammPassVault),
    ammFailVault: readPubkey(bytes, o.ammFailVault),
    tokenProgram: readPubkey(bytes, o.tokenProgram),
    externalPmAmmPool: readPubkey(bytes, o.externalPmAmmPool),
    marketId: view.getBigUint64(o.marketId, true),
    unitCollateral: view.getBigUint64(o.unitCollateral, true),
    circulation: view.getBigUint64(o.circulation, true),
    mintEndSlot: view.getBigUint64(o.mintEndSlot, true),
    decideEndSlot: view.getBigUint64(o.decideEndSlot, true),
    expiryTs: view.getBigInt64(o.expiryTs, true),
    initialExpirySpanSecs: view.getBigUint64(o.initialExpirySpanSecs, true),
    thresholdI64: view.getBigInt64(o.thresholdI64, true),
    upperBoundU64: view.getBigUint64(o.upperBoundU64, true),
    ammPassReserve: view.getBigUint64(o.ammPassReserve, true),
    ammFailReserve: view.getBigUint64(o.ammFailReserve, true),
    ammLiquidityL: view.getBigUint64(o.ammLiquidityL, true),
    totalVolumeQuote: view.getBigUint64(o.totalVolumeQuote, true),
    totalFeesQuote: view.getBigUint64(o.totalFeesQuote, true),
    snapshotCumFunding: readI128LE(view, o.snapshotCumFunding),
    ammFeeBps: view.getUint16(o.ammFeeBps, true),
    predicateKind: view.getUint8(o.predicateKind) as PredicateKind,
    decision: view.getUint8(o.decision) as BinaryDecision,
    ammCurve: view.getUint8(o.ammCurve) as BinaryAmmCurve,
    collateralDecimals: view.getUint8(o.collateralDecimals),
    settled: view.getUint8(o.settled) !== 0,
    reentrancyLock: view.getUint8(o.reentrancyLock) !== 0,
    bump: view.getUint8(o.bump),
    passMintBump: view.getUint8(o.passMintBump),
    failMintBump: view.getUint8(o.failMintBump),
  };
}

export function encodeBinaryMarket(
  account: Omit<BinaryMarketAccount, "discriminator"> & { discriminator?: Uint8Array },
  includeDiscriminator = true,
): Uint8Array {
  const discLen = includeDiscriminator ? ANCHOR_DISCRIMINATOR_SIZE : 0;
  const out = new Uint8Array(discLen + BINARY_MARKET_PAYLOAD_SIZE);
  if (includeDiscriminator && account.discriminator) {
    out.set(account.discriminator.subarray(0, ANCHOR_DISCRIMINATOR_SIZE), 0);
  }
  const bytes = out.subarray(discLen);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = BINARY_MARKET_OFFSETS;

  writePubkey(bytes, o.creator, account.creator);
  writePubkey(bytes, o.decider, account.decider);
  writePubkey(bytes, o.oracleAccount, account.oracleAccount);
  writePubkey(bytes, o.collateralMint, account.collateralMint);
  writePubkey(bytes, o.collateralEscrow, account.collateralEscrow);
  writePubkey(bytes, o.passMint, account.passMint);
  writePubkey(bytes, o.failMint, account.failMint);
  writePubkey(bytes, o.ammPassVault, account.ammPassVault);
  writePubkey(bytes, o.ammFailVault, account.ammFailVault);
  writePubkey(bytes, o.tokenProgram, account.tokenProgram);
  writePubkey(bytes, o.externalPmAmmPool, account.externalPmAmmPool);
  view.setBigUint64(o.marketId, account.marketId, true);
  view.setBigUint64(o.unitCollateral, account.unitCollateral, true);
  view.setBigUint64(o.circulation, account.circulation, true);
  view.setBigUint64(o.mintEndSlot, account.mintEndSlot, true);
  view.setBigUint64(o.decideEndSlot, account.decideEndSlot, true);
  view.setBigInt64(o.expiryTs, account.expiryTs, true);
  view.setBigUint64(o.initialExpirySpanSecs, account.initialExpirySpanSecs, true);
  view.setBigInt64(o.thresholdI64, account.thresholdI64, true);
  view.setBigUint64(o.upperBoundU64, account.upperBoundU64, true);
  view.setBigUint64(o.ammPassReserve, account.ammPassReserve, true);
  view.setBigUint64(o.ammFailReserve, account.ammFailReserve, true);
  view.setBigUint64(o.ammLiquidityL, account.ammLiquidityL, true);
  view.setBigUint64(o.totalVolumeQuote, account.totalVolumeQuote, true);
  view.setBigUint64(o.totalFeesQuote, account.totalFeesQuote, true);
  writeI128LE(view, o.snapshotCumFunding, account.snapshotCumFunding);
  view.setUint16(o.ammFeeBps, account.ammFeeBps, true);
  view.setUint8(o.predicateKind, account.predicateKind);
  view.setUint8(o.decision, account.decision);
  view.setUint8(o.ammCurve, account.ammCurve);
  view.setUint8(o.collateralDecimals, account.collateralDecimals);
  view.setUint8(o.settled, account.settled ? 1 : 0);
  view.setUint8(o.reentrancyLock, account.reentrancyLock ? 1 : 0);
  view.setUint8(o.bump, account.bump);
  view.setUint8(o.passMintBump, account.passMintBump);
  view.setUint8(o.failMintBump, account.failMintBump);
  return out;
}

// ============================================================================
// 5. LeveragedShortPool (400B payload, 408B with 8B discr)
// ============================================================================

export function decodeLeveragedShortPool(
  data: Uint8Array,
  hasDiscriminator = true,
): LeveragedShortPoolAccount {
  const { discriminator, bytes, view } = toPayloadSlice(
    data,
    LEVERAGED_SHORT_POOL_PAYLOAD_SIZE,
    "LeveragedShortPool",
    hasDiscriminator,
  );
  const o = LEVERAGED_SHORT_POOL_OFFSETS;
  return {
    discriminator,
    authority: readPubkey(bytes, o.authority),
    venueProgram: readPubkey(bytes, o.venueProgram),
    venueMarket: readPubkey(bytes, o.venueMarket),
    perpPosition: readPubkey(bytes, o.perpPosition),
    quoteMint: readPubkey(bytes, o.quoteMint),
    baseMint: readPubkey(bytes, o.baseMint),
    shortShareMint: readPubkey(bytes, o.shortShareMint),
    quoteVault: readPubkey(bytes, o.quoteVault),
    quoteTokenProgram: readPubkey(bytes, o.quoteTokenProgram),
    shareTokenProgram: readPubkey(bytes, o.shareTokenProgram),
    poolId: view.getBigUint64(o.poolId, true),
    totalShares: view.getBigUint64(o.totalShares, true),
    lastNavQuote: view.getBigUint64(o.lastNavQuote, true),
    lastRebalanceTs: view.getBigInt64(o.lastRebalanceTs, true),
    cumulativeRebalances: view.getBigUint64(o.cumulativeRebalances, true),
    targetLeverageBps: view.getUint32(o.targetLeverageBps, true),
    hardMaxLeverageBps: view.getUint32(o.hardMaxLeverageBps, true),
    rebalanceDriftBps: view.getUint32(o.rebalanceDriftBps, true),
    minRebalanceIntervalSecs: view.getUint32(o.minRebalanceIntervalSecs, true),
    maxOracleStalenessSecs: view.getUint32(o.maxOracleStalenessSecs, true),
    lastMarginRatioBps: view.getUint32(o.lastMarginRatioBps, true),
    hardMaxSlippageBps: view.getUint16(o.hardMaxSlippageBps, true),
    hardMaxKeeperBountyBps: view.getUint16(o.hardMaxKeeperBountyBps, true),
    keeperBountyBps: view.getUint16(o.keeperBountyBps, true),
    maxOracleConfBps: view.getUint16(o.maxOracleConfBps, true),
    venueKind: view.getUint8(o.venueKind) as VenueKind,
    quoteDecimals: view.getUint8(o.quoteDecimals),
    baseDecimals: view.getUint8(o.baseDecimals),
    shareDecimals: view.getUint8(o.shareDecimals),
    reentrancyLock: view.getUint8(o.reentrancyLock) !== 0,
    depositsPaused: view.getUint8(o.depositsPaused) !== 0,
    bump: view.getUint8(o.bump),
    mintBump: view.getUint8(o.mintBump),
  };
}

export function encodeLeveragedShortPool(
  account: Omit<LeveragedShortPoolAccount, "discriminator"> & {
    discriminator?: Uint8Array;
  },
  includeDiscriminator = true,
): Uint8Array {
  const discLen = includeDiscriminator ? ANCHOR_DISCRIMINATOR_SIZE : 0;
  const out = new Uint8Array(discLen + LEVERAGED_SHORT_POOL_PAYLOAD_SIZE);
  if (includeDiscriminator && account.discriminator) {
    out.set(account.discriminator.subarray(0, ANCHOR_DISCRIMINATOR_SIZE), 0);
  }
  const bytes = out.subarray(discLen);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = LEVERAGED_SHORT_POOL_OFFSETS;

  writePubkey(bytes, o.authority, account.authority);
  writePubkey(bytes, o.venueProgram, account.venueProgram);
  writePubkey(bytes, o.venueMarket, account.venueMarket);
  writePubkey(bytes, o.perpPosition, account.perpPosition);
  writePubkey(bytes, o.quoteMint, account.quoteMint);
  writePubkey(bytes, o.baseMint, account.baseMint);
  writePubkey(bytes, o.shortShareMint, account.shortShareMint);
  writePubkey(bytes, o.quoteVault, account.quoteVault);
  writePubkey(bytes, o.quoteTokenProgram, account.quoteTokenProgram);
  writePubkey(bytes, o.shareTokenProgram, account.shareTokenProgram);
  view.setBigUint64(o.poolId, account.poolId, true);
  view.setBigUint64(o.totalShares, account.totalShares, true);
  view.setBigUint64(o.lastNavQuote, account.lastNavQuote, true);
  view.setBigInt64(o.lastRebalanceTs, account.lastRebalanceTs, true);
  view.setBigUint64(o.cumulativeRebalances, account.cumulativeRebalances, true);
  view.setUint32(o.targetLeverageBps, account.targetLeverageBps, true);
  view.setUint32(o.hardMaxLeverageBps, account.hardMaxLeverageBps, true);
  view.setUint32(o.rebalanceDriftBps, account.rebalanceDriftBps, true);
  view.setUint32(o.minRebalanceIntervalSecs, account.minRebalanceIntervalSecs, true);
  view.setUint32(o.maxOracleStalenessSecs, account.maxOracleStalenessSecs, true);
  view.setUint32(o.lastMarginRatioBps, account.lastMarginRatioBps, true);
  view.setUint16(o.hardMaxSlippageBps, account.hardMaxSlippageBps, true);
  view.setUint16(o.hardMaxKeeperBountyBps, account.hardMaxKeeperBountyBps, true);
  view.setUint16(o.keeperBountyBps, account.keeperBountyBps, true);
  view.setUint16(o.maxOracleConfBps, account.maxOracleConfBps, true);
  view.setUint8(o.venueKind, account.venueKind);
  view.setUint8(o.quoteDecimals, account.quoteDecimals);
  view.setUint8(o.baseDecimals, account.baseDecimals);
  view.setUint8(o.shareDecimals, account.shareDecimals);
  view.setUint8(o.reentrancyLock, account.reentrancyLock ? 1 : 0);
  view.setUint8(o.depositsPaused, account.depositsPaused ? 1 : 0);
  view.setUint8(o.bump, account.bump);
  view.setUint8(o.mintBump, account.mintBump);
  return out;
}

export type LeveragedLongPoolAccount = LeveragedShortPoolAccount;

export const LEVERAGED_LONG_POOL_PAYLOAD_SIZE = LEVERAGED_SHORT_POOL_PAYLOAD_SIZE;
export const LEVERAGED_LONG_POOL_ACCOUNT_SIZE = LEVERAGED_SHORT_POOL_ACCOUNT_SIZE;

/**
 * Decodes a 400B LeveragedLongPool (bLONG-Lx) account using the exact same
 * zero-copy Pod byte layout as LeveragedShortPool (zero offset breaking!).
 */
export function decodeLeveragedLongPool(
  data: Uint8Array,
  hasDiscriminator = true,
): LeveragedLongPoolAccount {
  return decodeLeveragedShortPool(data, hasDiscriminator);
}

export function encodeLeveragedLongPool(
  account: Omit<LeveragedLongPoolAccount, "discriminator"> & {
    discriminator?: Uint8Array;
  },
  includeDiscriminator = true,
): Uint8Array {
  return encodeLeveragedShortPool(account, includeDiscriminator);
}

// ============================================================================
// 6. BlenderVault (800B payload, 808B with 8B discr)
// ============================================================================

export function decodeBlenderVault(
  data: Uint8Array,
  hasDiscriminator = true,
): BlenderVaultAccount {
  const { discriminator, bytes, view } = toPayloadSlice(
    data,
    BLENDER_VAULT_PAYLOAD_SIZE,
    "BlenderVault",
    hasDiscriminator,
  );
  const o = BLENDER_VAULT_OFFSETS;
  return {
    discriminator,
    authority: readPubkey(bytes, o.authority),
    feeRecipient: readPubkey(bytes, o.feeRecipient),
    venueProgram: readPubkey(bytes, o.venueProgram),
    venueMarket: readPubkey(bytes, o.venueMarket),
    spotAmmProgram: readPubkey(bytes, o.spotAmmProgram),
    quoteMint: readPubkey(bytes, o.quoteMint),
    baseMint: readPubkey(bytes, o.baseMint),
    shareMint: readPubkey(bytes, o.shareMint),
    quoteVault: readPubkey(bytes, o.quoteVault),
    baseVault: readPubkey(bytes, o.baseVault),
    shortPool: readPubkey(bytes, o.shortPool),
    shortReceiptVault: readPubkey(bytes, o.shortReceiptVault),
    perpPosition: readPubkey(bytes, o.perpPosition),
    lpPosition: readPubkey(bytes, o.lpPosition),
    binaryProgram: readPubkey(bytes, o.binaryProgram),
    activeHedgeMarket: readPubkey(bytes, o.activeHedgeMarket),
    hedgeTokenVault: readPubkey(bytes, o.hedgeTokenVault),
    quoteTokenProgram: readPubkey(bytes, o.quoteTokenProgram),
    baseTokenProgram: readPubkey(bytes, o.baseTokenProgram),
    shareTokenProgram: readPubkey(bytes, o.shareTokenProgram),
    vaultId: view.getBigUint64(o.vaultId, true),
    totalShares: view.getBigUint64(o.totalShares, true),
    lastNavQuote: view.getBigUint64(o.lastNavQuote, true),
    lastFeeTs: view.getBigInt64(o.lastFeeTs, true),
    lastRebalanceTs: view.getBigInt64(o.lastRebalanceTs, true),
    cumulativeYieldQuote: view.getBigInt64(o.cumulativeYieldQuote, true),
    cumulativeRebalances: view.getBigUint64(o.cumulativeRebalances, true),
    hwmNavPerShareQ64: readU128LE(view, o.hwmNavPerShareQ64),
    hardMaxLeverageBps: view.getUint32(o.hardMaxLeverageBps, true),
    targetLeverageBps: view.getUint32(o.targetLeverageBps, true),
    maxLeverageDriftBps: view.getUint32(o.maxLeverageDriftBps, true),
    fundingExitBpsPerDay: view.getInt32(o.fundingExitBpsPerDay, true),
    fundingEnterBpsPerDay: view.getInt32(o.fundingEnterBpsPerDay, true),
    maxOracleStalenessSecs: view.getUint32(o.maxOracleStalenessSecs, true),
    minRebalanceIntervalSecs: view.getUint32(o.minRebalanceIntervalSecs, true),
    lastMarginRatioBps: view.getUint32(o.lastMarginRatioBps, true),
    hardMaxRebalanceSlippageBps: view.getUint16(o.hardMaxRebalanceSlippageBps, true),
    hardMaxKeeperBountyBps: view.getUint16(o.hardMaxKeeperBountyBps, true),
    hardMaxHedgeBudgetBps: view.getUint16(o.hardMaxHedgeBudgetBps, true),
    reserveBufferBps: view.getUint16(o.reserveBufferBps, true),
    maxDeltaDriftBps: view.getUint16(o.maxDeltaDriftBps, true),
    targetDeltaTolBps: view.getUint16(o.targetDeltaTolBps, true),
    idleDriftBps: view.getUint16(o.idleDriftBps, true),
    clmmRangeWidthBps: view.getUint16(o.clmmRangeWidthBps, true),
    perfFeeBps: view.getUint16(o.perfFeeBps, true),
    mgmtFeeBps: view.getUint16(o.mgmtFeeBps, true),
    withdrawFeeBps: view.getUint16(o.withdrawFeeBps, true),
    keeperBountyBps: view.getUint16(o.keeperBountyBps, true),
    hedgeBudgetBps: view.getUint16(o.hedgeBudgetBps, true),
    maxOracleConfBps: view.getUint16(o.maxOracleConfBps, true),
    maxMarkDeviationBps: view.getUint16(o.maxMarkDeviationBps, true),
    lastWbBps: view.getUint16(o.lastWbBps, true),
    lastFLpBps: view.getUint16(o.lastFLpBps, true),
    lastFPerpBps: view.getUint16(o.lastFPerpBps, true),
    lastNetDeltaBps: view.getUint16(o.lastNetDeltaBps, true),
    strategyKind: view.getUint8(o.strategyKind) as StrategyKind,
    ammMode: view.getUint8(o.ammMode) as AmmMode,
    venueKind: view.getUint8(o.venueKind) as VenueKind,
    fundingMode: view.getUint8(o.fundingMode) as FundingMode,
    quoteDecimals: view.getUint8(o.quoteDecimals),
    baseDecimals: view.getUint8(o.baseDecimals),
    shareDecimals: view.getUint8(o.shareDecimals),
    reentrancyLock: view.getUint8(o.reentrancyLock) !== 0,
    depositsPaused: view.getUint8(o.depositsPaused) !== 0,
    isDerisked: view.getUint8(o.isDerisked) !== 0,
    bump: view.getUint8(o.bump),
    shareMintBump: view.getUint8(o.shareMintBump),
    borrowVenueKind: view.getUint8(o._pad) as BorrowVenueKind,
    collateralKind: view.getUint8(o._pad + 1) as CollateralKind,
    flashVenueKind: view.getUint8(o._pad + 2) as FlashVenueKind,
  };
}

export function encodeBlenderVault(
  account: Omit<BlenderVaultAccount, "discriminator"> & { discriminator?: Uint8Array },
  includeDiscriminator = true,
): Uint8Array {
  const discLen = includeDiscriminator ? ANCHOR_DISCRIMINATOR_SIZE : 0;
  const out = new Uint8Array(discLen + BLENDER_VAULT_PAYLOAD_SIZE);
  if (includeDiscriminator && account.discriminator) {
    out.set(account.discriminator.subarray(0, ANCHOR_DISCRIMINATOR_SIZE), 0);
  }
  const bytes = out.subarray(discLen);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = BLENDER_VAULT_OFFSETS;

  writePubkey(bytes, o.authority, account.authority);
  writePubkey(bytes, o.feeRecipient, account.feeRecipient);
  writePubkey(bytes, o.venueProgram, account.venueProgram);
  writePubkey(bytes, o.venueMarket, account.venueMarket);
  writePubkey(bytes, o.spotAmmProgram, account.spotAmmProgram);
  writePubkey(bytes, o.quoteMint, account.quoteMint);
  writePubkey(bytes, o.baseMint, account.baseMint);
  writePubkey(bytes, o.shareMint, account.shareMint);
  writePubkey(bytes, o.quoteVault, account.quoteVault);
  writePubkey(bytes, o.baseVault, account.baseVault);
  writePubkey(bytes, o.shortPool, account.shortPool);
  writePubkey(bytes, o.shortReceiptVault, account.shortReceiptVault);
  writePubkey(bytes, o.perpPosition, account.perpPosition);
  writePubkey(bytes, o.lpPosition, account.lpPosition);
  writePubkey(bytes, o.binaryProgram, account.binaryProgram);
  writePubkey(bytes, o.activeHedgeMarket, account.activeHedgeMarket);
  writePubkey(bytes, o.hedgeTokenVault, account.hedgeTokenVault);
  writePubkey(bytes, o.quoteTokenProgram, account.quoteTokenProgram);
  writePubkey(bytes, o.baseTokenProgram, account.baseTokenProgram);
  writePubkey(bytes, o.shareTokenProgram, account.shareTokenProgram);
  view.setBigUint64(o.vaultId, account.vaultId, true);
  view.setBigUint64(o.totalShares, account.totalShares, true);
  view.setBigUint64(o.lastNavQuote, account.lastNavQuote, true);
  view.setBigInt64(o.lastFeeTs, account.lastFeeTs, true);
  view.setBigInt64(o.lastRebalanceTs, account.lastRebalanceTs, true);
  view.setBigInt64(o.cumulativeYieldQuote, account.cumulativeYieldQuote, true);
  view.setBigUint64(o.cumulativeRebalances, account.cumulativeRebalances, true);
  writeU128LE(view, o.hwmNavPerShareQ64, account.hwmNavPerShareQ64);
  view.setUint32(o.hardMaxLeverageBps, account.hardMaxLeverageBps, true);
  view.setUint32(o.targetLeverageBps, account.targetLeverageBps, true);
  view.setUint32(o.maxLeverageDriftBps, account.maxLeverageDriftBps, true);
  view.setInt32(o.fundingExitBpsPerDay, account.fundingExitBpsPerDay, true);
  view.setInt32(o.fundingEnterBpsPerDay, account.fundingEnterBpsPerDay, true);
  view.setUint32(o.maxOracleStalenessSecs, account.maxOracleStalenessSecs, true);
  view.setUint32(o.minRebalanceIntervalSecs, account.minRebalanceIntervalSecs, true);
  view.setUint32(o.lastMarginRatioBps, account.lastMarginRatioBps, true);
  view.setUint16(o.hardMaxRebalanceSlippageBps, account.hardMaxRebalanceSlippageBps, true);
  view.setUint16(o.hardMaxKeeperBountyBps, account.hardMaxKeeperBountyBps, true);
  view.setUint16(o.hardMaxHedgeBudgetBps, account.hardMaxHedgeBudgetBps, true);
  view.setUint16(o.reserveBufferBps, account.reserveBufferBps, true);
  view.setUint16(o.maxDeltaDriftBps, account.maxDeltaDriftBps, true);
  view.setUint16(o.targetDeltaTolBps, account.targetDeltaTolBps, true);
  view.setUint16(o.idleDriftBps, account.idleDriftBps, true);
  view.setUint16(o.clmmRangeWidthBps, account.clmmRangeWidthBps, true);
  view.setUint16(o.perfFeeBps, account.perfFeeBps, true);
  view.setUint16(o.mgmtFeeBps, account.mgmtFeeBps, true);
  view.setUint16(o.withdrawFeeBps, account.withdrawFeeBps, true);
  view.setUint16(o.keeperBountyBps, account.keeperBountyBps, true);
  view.setUint16(o.hedgeBudgetBps, account.hedgeBudgetBps, true);
  view.setUint16(o.maxOracleConfBps, account.maxOracleConfBps, true);
  view.setUint16(o.maxMarkDeviationBps, account.maxMarkDeviationBps, true);
  view.setUint16(o.lastWbBps, account.lastWbBps, true);
  view.setUint16(o.lastFLpBps, account.lastFLpBps, true);
  view.setUint16(o.lastFPerpBps, account.lastFPerpBps, true);
  view.setUint16(o.lastNetDeltaBps, account.lastNetDeltaBps, true);
  view.setUint8(o.strategyKind, account.strategyKind);
  view.setUint8(o.ammMode, account.ammMode);
  view.setUint8(o.venueKind, account.venueKind);
  view.setUint8(o.fundingMode, account.fundingMode);
  view.setUint8(o.quoteDecimals, account.quoteDecimals);
  view.setUint8(o.baseDecimals, account.baseDecimals);
  view.setUint8(o.shareDecimals, account.shareDecimals);
  view.setUint8(o.reentrancyLock, account.reentrancyLock ? 1 : 0);
  view.setUint8(o.depositsPaused, account.depositsPaused ? 1 : 0);
  view.setUint8(o.isDerisked, account.isDerisked ? 1 : 0);
  view.setUint8(o.bump, account.bump);
  view.setUint8(o.shareMintBump, account.shareMintBump);
  view.setUint8(o._pad, account.borrowVenueKind ?? BorrowVenueKind.NoneOrBlenderBank);
  view.setUint8(o._pad + 1, account.collateralKind ?? CollateralKind.AnyPermissionlessMint);
  view.setUint8(o._pad + 2, account.flashVenueKind ?? FlashVenueKind.None);
  return out;
}

// ============================================================================
// 7. BlenderGuardState (blender_kernel.cert.so — 96B raw, no Anchor discr)
// ============================================================================

export function decodeBlenderGuardState(data: Uint8Array): BlenderGuardStateAccount {
  if (data.byteLength < BLENDER_GUARD_STATE_SIZE) {
    throw new RangeError(
      `BlenderGuardState too small: expected ${BLENDER_GUARD_STATE_SIZE} bytes, got ${data.byteLength}`,
    );
  }
  const view = new DataView(data.buffer, data.byteOffset, BLENDER_GUARD_STATE_SIZE);
  const o = BLENDER_GUARD_STATE_OFFSETS;
  const magic = view.getUint32(o.magic, true);
  const flags = view.getUint32(o.flags, true);
  return {
    magic,
    flags,
    settled: (flags & 0b001) !== 0,
    outcomePass: (flags & 0b010) !== 0,
    locked: (flags & 0b100) !== 0,
    fLpBps: view.getBigUint64(o.fLpBps, true),
    fPerpBps: view.getBigUint64(o.fPerpBps, true),
    totalAssets: view.getBigUint64(o.totalAssets, true),
    totalShares: view.getBigUint64(o.totalShares, true),
    binaryEscrow: view.getBigUint64(o.binaryEscrow, true),
    passSupply: view.getBigUint64(o.passSupply, true),
    failSupply: view.getBigUint64(o.failSupply, true),
    maxLevBps: view.getBigUint64(o.maxLevBps, true),
    maxDeltaBps: view.getBigUint64(o.maxDeltaBps, true),
  };
}

export function encodeBlenderGuardState(
  state: Partial<BlenderGuardStateAccount> = {},
): Uint8Array {
  const out = new Uint8Array(BLENDER_GUARD_STATE_SIZE);
  const view = new DataView(out.buffer);
  const o = BLENDER_GUARD_STATE_OFFSETS;
  const flags =
    state.flags ??
    ((state.settled ? 1 : 0) | (state.outcomePass ? 2 : 0) | (state.locked ? 4 : 0));

  view.setUint32(o.magic, state.magic ?? KERNEL_MAGIC_BLENDER, true);
  view.setUint32(o.flags, flags, true);
  view.setBigUint64(o.fLpBps, state.fLpBps ?? 0n, true);
  view.setBigUint64(o.fPerpBps, state.fPerpBps ?? 0n, true);
  view.setBigUint64(o.totalAssets, state.totalAssets ?? 0n, true);
  view.setBigUint64(o.totalShares, state.totalShares ?? 0n, true);
  view.setBigUint64(o.binaryEscrow, state.binaryEscrow ?? 0n, true);
  view.setBigUint64(o.passSupply, state.passSupply ?? 0n, true);
  view.setBigUint64(o.failSupply, state.failSupply ?? 0n, true);
  view.setBigUint64(o.maxLevBps, state.maxLevBps ?? 200_000n, true);
  view.setBigUint64(o.maxDeltaBps, state.maxDeltaBps ?? 500n, true);
  return out;
}

// ============================================================================
// 8. Zero-Copy SPL Token / Token-2022 Balance Decoder (Extension-Safe)
// ============================================================================

export function decodeTokenAccountAmount(data: Uint8Array): bigint {
  if (data.byteLength < 72) {
    throw new RangeError(
      `SPL Token account too small: expected >= 72 bytes, got ${data.byteLength}`,
    );
  }
  const view = new DataView(data.buffer, data.byteOffset, 72);
  return view.getBigUint64(64, true);
}

export function decodeTokenAccountHeader(data: Uint8Array): {
  mint: PublicKey;
  owner: PublicKey;
  amount: bigint;
} {
  if (data.byteLength < 72) {
    throw new RangeError(
      `SPL Token account too small: expected >= 72 bytes, got ${data.byteLength}`,
    );
  }
  const view = new DataView(data.buffer, data.byteOffset, 72);
  return {
    mint: readPubkey(data, 0),
    owner: readPubkey(data, 32),
    amount: view.getBigUint64(64, true),
  };
}

// ============================================================================
// 9. Additive Permissionless Lending Bank Accounts (VenueBank 200B, BankPosition 128B)
// ============================================================================

export const VENUE_BANK_PAYLOAD_SIZE = 200;
export const VENUE_BANK_ACCOUNT_SIZE =
  ANCHOR_DISCRIMINATOR_SIZE + VENUE_BANK_PAYLOAD_SIZE; // 208

export const BANK_POSITION_PAYLOAD_SIZE = 128;
export const BANK_POSITION_ACCOUNT_SIZE =
  ANCHOR_DISCRIMINATOR_SIZE + BANK_POSITION_PAYLOAD_SIZE; // 136

export const VENUE_BANK_OFFSETS = {
  creator: 0,
  mint: 32,
  vault: 64,
  tokenProgram: 96,
  totalDeposits: 128,
  totalBorrows: 136,
  lastAccrualTs: 144,
  depositIndexQ64: 152,
  borrowIndexQ64: 168,
  baseRateBps: 184,
  slopeRateBps: 186,
  maxUtilizationBps: 188,
  collateralWeightBps: 190,
  decimals: 192,
  bump: 193,
  vaultBump: 194,
  _pad: 195,
} as const;

export const BANK_POSITION_OFFSETS = {
  venueBank: 0,
  owner: 32,
  depositShares: 64,
  borrowShares: 72,
  lastDepositIndexQ64: 80,
  lastBorrowIndexQ64: 96,
  lastUpdateTs: 112,
  bump: 120,
  _pad: 121,
} as const;

export interface VenueBankAccount {
  discriminator: Uint8Array;
  creator: PublicKey;
  mint: PublicKey;
  vault: PublicKey;
  tokenProgram: PublicKey;
  totalDeposits: bigint;
  totalBorrows: bigint;
  lastAccrualTs: bigint;
  depositIndexQ64: bigint;
  borrowIndexQ64: bigint;
  baseRateBps: number;
  slopeRateBps: number;
  maxUtilizationBps: number;
  collateralWeightBps: number;
  decimals: number;
  bump: number;
  vaultBump: number;
}

export interface BankPositionAccount {
  discriminator: Uint8Array;
  venueBank: PublicKey;
  owner: PublicKey;
  depositShares: bigint;
  borrowShares: bigint;
  lastDepositIndexQ64: bigint;
  lastBorrowIndexQ64: bigint;
  lastUpdateTs: bigint;
  bump: number;
}

export function decodeVenueBank(
  data: Uint8Array,
  hasDiscriminator = true,
): VenueBankAccount {
  const { discriminator, bytes, view } = toPayloadSlice(
    data,
    VENUE_BANK_PAYLOAD_SIZE,
    "VenueBank",
    hasDiscriminator,
  );
  const o = VENUE_BANK_OFFSETS;
  return {
    discriminator,
    creator: readPubkey(bytes, o.creator),
    mint: readPubkey(bytes, o.mint),
    vault: readPubkey(bytes, o.vault),
    tokenProgram: readPubkey(bytes, o.tokenProgram),
    totalDeposits: view.getBigUint64(o.totalDeposits, true),
    totalBorrows: view.getBigUint64(o.totalBorrows, true),
    lastAccrualTs: view.getBigInt64(o.lastAccrualTs, true),
    depositIndexQ64: readU128LE(view, o.depositIndexQ64),
    borrowIndexQ64: readU128LE(view, o.borrowIndexQ64),
    baseRateBps: view.getUint16(o.baseRateBps, true),
    slopeRateBps: view.getUint16(o.slopeRateBps, true),
    maxUtilizationBps: view.getUint16(o.maxUtilizationBps, true),
    collateralWeightBps: view.getUint16(o.collateralWeightBps, true),
    decimals: view.getUint8(o.decimals),
    bump: view.getUint8(o.bump),
    vaultBump: view.getUint8(o.vaultBump),
  };
}

export function encodeVenueBank(
  account: Omit<VenueBankAccount, "discriminator"> & { discriminator?: Uint8Array },
  includeDiscriminator = true,
): Uint8Array {
  const discLen = includeDiscriminator ? ANCHOR_DISCRIMINATOR_SIZE : 0;
  const out = new Uint8Array(discLen + VENUE_BANK_PAYLOAD_SIZE);
  if (includeDiscriminator && account.discriminator) {
    out.set(account.discriminator.subarray(0, ANCHOR_DISCRIMINATOR_SIZE), 0);
  }
  const bytes = out.subarray(discLen);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = VENUE_BANK_OFFSETS;

  writePubkey(bytes, o.creator, account.creator);
  writePubkey(bytes, o.mint, account.mint);
  writePubkey(bytes, o.vault, account.vault);
  writePubkey(bytes, o.tokenProgram, account.tokenProgram);
  view.setBigUint64(o.totalDeposits, account.totalDeposits, true);
  view.setBigUint64(o.totalBorrows, account.totalBorrows, true);
  view.setBigInt64(o.lastAccrualTs, account.lastAccrualTs, true);
  writeU128LE(view, o.depositIndexQ64, account.depositIndexQ64);
  writeU128LE(view, o.borrowIndexQ64, account.borrowIndexQ64);
  view.setUint16(o.baseRateBps, account.baseRateBps, true);
  view.setUint16(o.slopeRateBps, account.slopeRateBps, true);
  view.setUint16(o.maxUtilizationBps, account.maxUtilizationBps, true);
  view.setUint16(o.collateralWeightBps, account.collateralWeightBps, true);
  view.setUint8(o.decimals, account.decimals);
  view.setUint8(o.bump, account.bump);
  view.setUint8(o.vaultBump, account.vaultBump);
  return out;
}

export function decodeBankPosition(
  data: Uint8Array,
  hasDiscriminator = true,
): BankPositionAccount {
  const { discriminator, bytes, view } = toPayloadSlice(
    data,
    BANK_POSITION_PAYLOAD_SIZE,
    "BankPosition",
    hasDiscriminator,
  );
  const o = BANK_POSITION_OFFSETS;
  return {
    discriminator,
    venueBank: readPubkey(bytes, o.venueBank),
    owner: readPubkey(bytes, o.owner),
    depositShares: view.getBigUint64(o.depositShares, true),
    borrowShares: view.getBigUint64(o.borrowShares, true),
    lastDepositIndexQ64: readU128LE(view, o.lastDepositIndexQ64),
    lastBorrowIndexQ64: readU128LE(view, o.lastBorrowIndexQ64),
    lastUpdateTs: view.getBigInt64(o.lastUpdateTs, true),
    bump: view.getUint8(o.bump),
  };
}

export function encodeBankPosition(
  account: Omit<BankPositionAccount, "discriminator"> & {
    discriminator?: Uint8Array;
  },
  includeDiscriminator = true,
): Uint8Array {
  const discLen = includeDiscriminator ? ANCHOR_DISCRIMINATOR_SIZE : 0;
  const out = new Uint8Array(discLen + BANK_POSITION_PAYLOAD_SIZE);
  if (includeDiscriminator && account.discriminator) {
    out.set(account.discriminator.subarray(0, ANCHOR_DISCRIMINATOR_SIZE), 0);
  }
  const bytes = out.subarray(discLen);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = BANK_POSITION_OFFSETS;

  writePubkey(bytes, o.venueBank, account.venueBank);
  writePubkey(bytes, o.owner, account.owner);
  view.setBigUint64(o.depositShares, account.depositShares, true);
  view.setBigUint64(o.borrowShares, account.borrowShares, true);
  writeU128LE(view, o.lastDepositIndexQ64, account.lastDepositIndexQ64);
  writeU128LE(view, o.lastBorrowIndexQ64, account.lastBorrowIndexQ64);
  view.setBigInt64(o.lastUpdateTs, account.lastUpdateTs, true);
  view.setUint8(o.bump, account.bump);
  return out;
}
