import {
  PublicKey,
  TransactionInstruction,
  type AccountMeta,
} from "@solana/web3.js";
import {
  PHOENIX_EMBER_MARGIN_PROGRAM_ID,
  PHOENIX_PERP_BETA_PROGRAM_ID,
  PHOENIX_PERP_GLOBAL_CONFIG,
  PHOENIX_PERP_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
} from "../constants.js";
import {
  ByteWriter,
  readI128LE,
  utf8Bytes,
  writeI128LE,
} from "../crypto.js";
import {
  previewHawkeyeMarginHealth,
  type HawkeyeMarginPreview,
} from "../math.js";

// ============================================================================
// Phoenix Perpetuals (phoenix-rise) Zero-Copy Adapter (W3)
// Mainnet: EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih
// Beta:    phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf
// Ember:   EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy
// ============================================================================

export const PHOENIX_PERP_ASSET_MAP_HEADER_SIZE = 16;
export const PHOENIX_PERP_ASSET_ENTRY_SIZE = 128;

export interface PhoenixPerpAssetEntry {
  market: PublicKey;
  oracleFeed: PublicKey;
  markPriceE6: bigint;
  indexPriceE6: bigint;
  fundingRateBpsPerDay: bigint;
  lastFundingTs: bigint;
  cumFundingQ64: bigint;
  initMarginBps: number;
  maintMarginBps: number;
  takerFeeBps: number;
  makerRebateBps: number;
  assetId: number;
  baseDecimals: number;
  quoteDecimals: number;
  active: boolean;
}

export interface PhoenixPerpAssetMap {
  version: number;
  count: number;
  lastUpdatedSlot: bigint;
  entries: PhoenixPerpAssetEntry[];
}

export function decodePhoenixPerpAssetEntry(
  data: Uint8Array,
  offset = 0,
): PhoenixPerpAssetEntry {
  if (data.byteLength < offset + PHOENIX_PERP_ASSET_ENTRY_SIZE) {
    throw new RangeError(
      `Phoenix PerpAssetEntry truncated at offset ${offset}: need ${PHOENIX_PERP_ASSET_ENTRY_SIZE}B`,
    );
  }
  const slice = data.subarray(offset, offset + PHOENIX_PERP_ASSET_ENTRY_SIZE);
  const view = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);

  return {
    market: new PublicKey(slice.subarray(0, 32)),
    oracleFeed: new PublicKey(slice.subarray(32, 64)),
    markPriceE6: view.getBigUint64(64, true),
    indexPriceE6: view.getBigUint64(72, true),
    fundingRateBpsPerDay: view.getBigInt64(80, true),
    lastFundingTs: view.getBigInt64(88, true),
    cumFundingQ64: readI128LE(view, 96),
    initMarginBps: view.getUint16(112, true),
    maintMarginBps: view.getUint16(114, true),
    takerFeeBps: view.getUint16(116, true),
    makerRebateBps: view.getUint16(118, true),
    assetId: view.getUint16(120, true),
    baseDecimals: view.getUint8(122),
    quoteDecimals: view.getUint8(123),
    active: view.getUint8(124) !== 0,
  };
}

export function decodePhoenixPerpAssetMap(data: Uint8Array): PhoenixPerpAssetMap {
  if (data.byteLength < PHOENIX_PERP_ASSET_MAP_HEADER_SIZE) {
    throw new RangeError(
      `Phoenix PerpAssetMap header too small: ${data.byteLength}B`,
    );
  }
  const view = new DataView(
    data.buffer,
    data.byteOffset,
    PHOENIX_PERP_ASSET_MAP_HEADER_SIZE,
  );
  const version = view.getUint32(0, true);
  const count = view.getUint32(4, true);
  const lastUpdatedSlot = view.getBigUint64(8, true);

  const requiredLen =
    PHOENIX_PERP_ASSET_MAP_HEADER_SIZE + count * PHOENIX_PERP_ASSET_ENTRY_SIZE;
  if (data.byteLength < requiredLen) {
    throw new RangeError(
      `Phoenix PerpAssetMap truncated: expected ${requiredLen}B for ${count} entries, got ${data.byteLength}B`,
    );
  }

  const entries: PhoenixPerpAssetEntry[] = [];
  for (let i = 0; i < count; i++) {
    entries.push(
      decodePhoenixPerpAssetEntry(
        data,
        PHOENIX_PERP_ASSET_MAP_HEADER_SIZE + i * PHOENIX_PERP_ASSET_ENTRY_SIZE,
      ),
    );
  }

  return { version, count, lastUpdatedSlot, entries };
}

export function encodePhoenixPerpAssetMap(map: PhoenixPerpAssetMap): Uint8Array {
  const totalLen =
    PHOENIX_PERP_ASSET_MAP_HEADER_SIZE +
    map.entries.length * PHOENIX_PERP_ASSET_ENTRY_SIZE;
  const out = new Uint8Array(totalLen);
  const headerView = new DataView(out.buffer, 0, PHOENIX_PERP_ASSET_MAP_HEADER_SIZE);
  headerView.setUint32(0, map.version, true);
  headerView.setUint32(4, map.entries.length, true);
  headerView.setBigUint64(8, map.lastUpdatedSlot, true);

  for (let i = 0; i < map.entries.length; i++) {
    const e = map.entries[i]!;
    const base =
      PHOENIX_PERP_ASSET_MAP_HEADER_SIZE + i * PHOENIX_PERP_ASSET_ENTRY_SIZE;
    const slice = out.subarray(base, base + PHOENIX_PERP_ASSET_ENTRY_SIZE);
    const view = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);
    slice.set(e.market.toBytes(), 0);
    slice.set(e.oracleFeed.toBytes(), 32);
    view.setBigUint64(64, e.markPriceE6, true);
    view.setBigUint64(72, e.indexPriceE6, true);
    view.setBigInt64(80, e.fundingRateBpsPerDay, true);
    view.setBigInt64(88, e.lastFundingTs, true);
    writeI128LE(view, 96, e.cumFundingQ64);
    view.setUint16(112, e.initMarginBps, true);
    view.setUint16(114, e.maintMarginBps, true);
    view.setUint16(116, e.takerFeeBps, true);
    view.setUint16(118, e.makerRebateBps, true);
    view.setUint16(120, e.assetId, true);
    view.setUint8(122, e.baseDecimals);
    view.setUint8(123, e.quoteDecimals);
    view.setUint8(124, e.active ? 1 : 0);
  }
  return out;
}

// ============================================================================
// Flight Builder-Code Attribution Tag (Phoenix Rise Flight Fee Routing)
// ============================================================================

export const FLIGHT_TAG_MAGIC = 0x464c4754; // "FLGT"
export const FLIGHT_TAG_SIZE = 44;

export interface PhoenixFlightBuilderTag {
  builder: PublicKey;
  builderFeeBps: number;
  builderCode: string;
}

export function encodeFlightBuilderTag(tag: PhoenixFlightBuilderTag): Uint8Array {
  if (tag.builderFeeBps < 0 || tag.builderFeeBps > 50) {
    throw new RangeError(
      `Flight builderFeeBps must be in [0, 50], got ${tag.builderFeeBps}`,
    );
  }
  const codeBytes = utf8Bytes(tag.builderCode.slice(0, 6));
  const paddedCode = new Uint8Array(6);
  paddedCode.set(codeBytes.subarray(0, 6), 0);

  return new ByteWriter()
    .u32(FLIGHT_TAG_MAGIC)
    .pubkey(tag.builder)
    .u16(tag.builderFeeBps)
    .fixedBytes(paddedCode, 6)
    .toUint8Array();
}

export function decodeFlightBuilderTag(bytes: Uint8Array): PhoenixFlightBuilderTag {
  if (bytes.byteLength < FLIGHT_TAG_SIZE) {
    throw new RangeError(
      `Flight builder tag too small: expected ${FLIGHT_TAG_SIZE}B, got ${bytes.byteLength}B`,
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, FLIGHT_TAG_SIZE);
  const magic = view.getUint32(0, true);
  if (magic !== FLIGHT_TAG_MAGIC) {
    throw new Error(
      `Invalid Flight tag magic: expected 0x${FLIGHT_TAG_MAGIC.toString(16)}, got 0x${magic.toString(16)}`,
    );
  }
  const builder = new PublicKey(bytes.subarray(4, 36));
  const builderFeeBps = view.getUint16(36, true);
  const rawCode = bytes.subarray(38, 44);
  let end = 6;
  while (end > 0 && rawCode[end - 1] === 0) end--;
  const builderCode = new TextDecoder().decode(rawCode.subarray(0, end));
  return { builder, builderFeeBps, builderCode };
}

export function computeFlightBuilderFeeQuote(
  notionalQuote: bigint,
  builderFeeBps: number,
): bigint {
  if (notionalQuote <= 0n || builderFeeBps <= 0) return 0n;
  return (notionalQuote * BigInt(builderFeeBps)) / 10_000n;
}

// ============================================================================
// Hawkeye Pre-Trade Margin Health Estimator for Phoenix Perps
// ============================================================================

export interface PhoenixHawkeyeEstimate extends HawkeyeMarginPreview {
  market: string;
  assetId: number;
  markPriceUsd: number;
  indexPriceUsd: number;
  basisBps: number;
  fundingRateAprPct: number;
  estimatedTakerFeeQuote: number;
  estimatedFlightFeeQuote: number;
}

export function estimatePhoenixHawkeyeMargin(args: {
  asset: PhoenixPerpAssetEntry;
  collateralQuote: number;
  signedBaseSize: number;
  entryPrice?: number;
  unrealizedFundingQuote?: number;
  flightBuilderFeeBps?: number;
}): PhoenixHawkeyeEstimate {
  const markPriceUsd = Number(args.asset.markPriceE6) / 1e6;
  const indexPriceUsd = Number(args.asset.indexPriceE6) / 1e6;
  const entryPrice = args.entryPrice ?? markPriceUsd;

  const baseHealth = previewHawkeyeMarginHealth({
    collateralQuote: args.collateralQuote,
    signedBaseSize: args.signedBaseSize,
    entryPrice,
    markPrice: markPriceUsd,
    initMarginBps: args.asset.initMarginBps,
    maintMarginBps: args.asset.maintMarginBps,
    unrealizedFundingQuote: args.unrealizedFundingQuote,
  });

  const basisBps =
    indexPriceUsd > 0
      ? Math.round(((markPriceUsd - indexPriceUsd) / indexPriceUsd) * 10_000)
      : 0;
  const fundingRateAprPct = Number(
    ((Number(args.asset.fundingRateBpsPerDay) / 10_000) * 365 * 100).toFixed(2),
  );
  const estimatedTakerFeeQuote = Number(
    ((baseHealth.notionalQuote * args.asset.takerFeeBps) / 10_000).toFixed(6),
  );
  const flightBps = args.flightBuilderFeeBps ?? 0;
  const estimatedFlightFeeQuote = Number(
    ((baseHealth.notionalQuote * flightBps) / 10_000).toFixed(6),
  );

  return {
    ...baseHealth,
    market: args.asset.market.toBase58(),
    assetId: args.asset.assetId,
    markPriceUsd,
    indexPriceUsd,
    basisBps,
    fundingRateAprPct,
    estimatedTakerFeeQuote,
    estimatedFlightFeeQuote,
  };
}

// ============================================================================
// Phoenix Perpetuals & Ember Margin Raw Wire Instruction Builders
// ============================================================================

export const PHOENIX_RISE_IX_TAG = {
  placePerpOrder: 0x01,
  cancelAllOrders: 0x02,
  emberDepositMargin: 0x10,
  emberWithdrawMargin: 0x11,
} as const;

export function buildPhoenixPlacePerpOrderIx(args: {
  trader: PublicKey;
  market: PublicKey;
  marginAccount: PublicKey;
  assetMap: PublicKey;
  isShort: boolean;
  baseLots: bigint;
  limitPriceE6: bigint;
  reduceOnly?: boolean;
  clientOrderId?: bigint;
  flightTag?: PhoenixFlightBuilderTag;
  useBeta?: boolean;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId =
    args.programId ??
    (args.useBeta ? PHOENIX_PERP_BETA_PROGRAM_ID : PHOENIX_PERP_PROGRAM_ID);

  const w = new ByteWriter()
    .u8(PHOENIX_RISE_IX_TAG.placePerpOrder)
    .u8(args.isShort ? 1 : 0)
    .u64(args.baseLots)
    .u64(args.limitPriceE6)
    .bool(args.reduceOnly ?? false)
    .u64(args.clientOrderId ?? 0n);

  if (args.flightTag) {
    w.bool(true).fixedBytes(encodeFlightBuilderTag(args.flightTag), FLIGHT_TAG_SIZE);
  } else {
    w.bool(false);
  }

  const keys: AccountMeta[] = [
    { pubkey: args.trader, isSigner: true, isWritable: true },
    { pubkey: PHOENIX_PERP_GLOBAL_CONFIG, isSigner: false, isWritable: false },
    { pubkey: args.market, isSigner: false, isWritable: true },
    { pubkey: args.marginAccount, isSigner: false, isWritable: true },
    { pubkey: args.assetMap, isSigner: false, isWritable: false },
    { pubkey: PHOENIX_EMBER_MARGIN_PROGRAM_ID, isSigner: false, isWritable: false },
  ];
  if (args.flightTag) {
    keys.push({
      pubkey: args.flightTag.builder,
      isSigner: false,
      isWritable: true,
    });
  }

  return new TransactionInstruction({
    programId,
    keys,
    data: w.toBuffer(),
  });
}

export function buildPhoenixEmberDepositMarginIx(args: {
  owner: PublicKey;
  marginAccount: PublicKey;
  collateralMint: PublicKey;
  ownerCollateralAccount: PublicKey;
  emberVault: PublicKey;
  amount: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PHOENIX_EMBER_MARGIN_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(PHOENIX_RISE_IX_TAG.emberDepositMargin)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.marginAccount, isSigner: false, isWritable: true },
      { pubkey: args.collateralMint, isSigner: false, isWritable: false },
      { pubkey: args.ownerCollateralAccount, isSigner: false, isWritable: true },
      { pubkey: args.emberVault, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildPhoenixEmberWithdrawMarginIx(args: {
  owner: PublicKey;
  marginAccount: PublicKey;
  collateralMint: PublicKey;
  ownerCollateralAccount: PublicKey;
  emberVault: PublicKey;
  amount: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PHOENIX_EMBER_MARGIN_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(PHOENIX_RISE_IX_TAG.emberWithdrawMargin)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.marginAccount, isSigner: false, isWritable: true },
      { pubkey: args.collateralMint, isSigner: false, isWritable: false },
      { pubkey: args.ownerCollateralAccount, isSigner: false, isWritable: true },
      { pubkey: args.emberVault, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}
