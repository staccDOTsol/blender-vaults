// Account decoders. Program accounts are the program's bytemuck repr(C) structs (state.rs) after
// the 8-byte Anchor discriminator; offsets below are into that payload. SPL mints and token
// accounts are decoded from the 82-byte and 165-byte base layouts shared by SPL Token and
// Token-2022 (extensions after them are ignored).
import type { PublicKey } from '@solana/web3.js';
import { ACCOUNT_DISCRIMINATOR, ACCOUNT_SIZE, type AccountName, FLAG_HAS_EXT } from './constants';
import { SurebetsDecodeError } from './errors';
import { type Address, bytesToHex, equalBytes, readI128, readI64, readPubkey, readU16, readU64, toPublicKey } from './encoding';
import { marketAddress } from './pda';

function checkAccount(name: AccountName, data: Uint8Array): Uint8Array {
  if (data.length !== ACCOUNT_SIZE[name]) throw new SurebetsDecodeError(`${name}: expected ${ACCOUNT_SIZE[name]} bytes, got ${data.length}`);
  if (!equalBytes(data.subarray(0, 8), ACCOUNT_DISCRIMINATOR[name])) throw new SurebetsDecodeError(`${name}: discriminator mismatch`);
  return data.subarray(8);
}

/** Which blender_binary account this is (by size and discriminator), or null. */
export function identifyAccount(data: Uint8Array): AccountName | null {
  for (const name of Object.keys(ACCOUNT_SIZE) as AccountName[]) {
    if (data.length === ACCOUNT_SIZE[name] && equalBytes(data.subarray(0, 8), ACCOUNT_DISCRIMINATOR[name])) return name;
  }
  return null;
}

// ------------------------------------------------------------------------------ BinaryMarket

/** `BinaryMarket` (state.rs), 8 + 496 bytes. */
export interface BinaryMarket {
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
  predicateKind: number;
  decision: number;
  ammCurve: number;
  collateralDecimals: number;
  settled: number;
  reentrancyLock: number;
  bump: number;
  passMintBump: number;
  failMintBump: number;
  /** `_pad[0..2]`: payout of PASS in bps once settled (DECISION_SPLIT and record_payout) */
  payoutPassBps: number;
  /** `_pad[2] & 1`: the market has a MarketExt (v2 AMM) */
  hasExt: boolean;
  /** `_pad[3]`: decide-window extensions used */
  extensionsUsed: number;
  /** the raw 5 `_pad` bytes */
  pad: Uint8Array;
}

export function decodeBinaryMarket(data: Uint8Array): BinaryMarket {
  const d = checkAccount('BinaryMarket', data);
  const q = (o: number) => readU64(d, o);
  return {
    creator: readPubkey(d, 0), decider: readPubkey(d, 32), oracleAccount: readPubkey(d, 64), collateralMint: readPubkey(d, 96),
    collateralEscrow: readPubkey(d, 128), passMint: readPubkey(d, 160), failMint: readPubkey(d, 192), ammPassVault: readPubkey(d, 224),
    ammFailVault: readPubkey(d, 256), tokenProgram: readPubkey(d, 288), externalPmAmmPool: readPubkey(d, 320),
    marketId: q(352), unitCollateral: q(360), circulation: q(368), mintEndSlot: q(376), decideEndSlot: q(384), expiryTs: readI64(d, 392),
    initialExpirySpanSecs: q(400), thresholdI64: readI64(d, 408), upperBoundU64: q(416), ammPassReserve: q(424), ammFailReserve: q(432),
    ammLiquidityL: q(440), totalVolumeQuote: q(448), totalFeesQuote: q(456), snapshotCumFunding: readI128(d, 464),
    ammFeeBps: readU16(d, 480), predicateKind: d[482], decision: d[483], ammCurve: d[484], collateralDecimals: d[485], settled: d[486],
    reentrancyLock: d[487], bump: d[488], passMintBump: d[489], failMintBump: d[490], payoutPassBps: readU16(d, 491),
    hasExt: (d[493] & FLAG_HAS_EXT) !== 0, extensionsUsed: d[494], pad: d.slice(491, 496),
  };
}

/** `BinaryMarket::is_settled`: settled flag or a decision recorded. */
export const isMarketSettled = (m: Pick<BinaryMarket, 'settled' | 'decision'>): boolean => m.settled !== 0 || m.decision !== 0;

/** PASS (`isPass`) or FAIL payout in bps per unit once settled, else null (`BinaryMarket::side_payout_bps`). */
export function sidePayoutBps(m: Pick<BinaryMarket, 'settled' | 'decision' | 'payoutPassBps'>, isPass: boolean): number | null {
  const pass = m.decision === 1 ? 10_000 : m.decision === 2 ? 0 : m.decision === 3 ? m.payoutPassBps : null;
  if (pass === null || m.settled === 0 || pass > 10_000) return null;
  return isPass ? pass : 10_000 - pass;
}

// --------------------------------------------------------------------------------- MarketExt

/** `MarketExt` (state.rs), 8 + 464 bytes, PDA `["binary_ext", market]`. */
export interface MarketExt {
  market: PublicKey;
  lpMint: PublicKey;
  quoter: PublicKey;
  feeRecipient: PublicKey;
  worldMarket: PublicKey;
  worldGroup: PublicKey;
  worldVault: PublicKey;
  worldYesMint: PublicKey;
  worldNoMint: PublicKey;
  yesEscrow: PublicKey;
  noEscrow: PublicKey;
  l0: bigint;
  decaySpanSecs: bigint;
  protocolFeePass: bigint;
  protocolFeeFail: bigint;
  pendingPass: bigint;
  pendingFail: bigint;
  takerCapPerSlot: bigint;
  capSlot: bigint;
  capUsed: bigint;
  lpFeesPass: bigint;
  lpFeesFail: bigint;
  worldFallbackSlot: bigint;
  bumpSlots: number;
  orderTtlSlots: number;
  protocolFeeShareBps: number;
  worldKind: number;
  bump: number;
  lpMintBump: number;
}

export function decodeMarketExt(data: Uint8Array): MarketExt {
  const d = checkAccount('MarketExt', data);
  const q = (o: number) => readU64(d, o);
  return {
    market: readPubkey(d, 0), lpMint: readPubkey(d, 32), quoter: readPubkey(d, 64), feeRecipient: readPubkey(d, 96),
    worldMarket: readPubkey(d, 128), worldGroup: readPubkey(d, 160), worldVault: readPubkey(d, 192), worldYesMint: readPubkey(d, 224),
    worldNoMint: readPubkey(d, 256), yesEscrow: readPubkey(d, 288), noEscrow: readPubkey(d, 320),
    l0: q(352), decaySpanSecs: q(360), protocolFeePass: q(368), protocolFeeFail: q(376), pendingPass: q(384), pendingFail: q(392),
    takerCapPerSlot: q(400), capSlot: q(408), capUsed: q(416), lpFeesPass: q(424), lpFeesFail: q(432), worldFallbackSlot: q(440),
    bumpSlots: readU16(d, 448), orderTtlSlots: readU16(d, 450), protocolFeeShareBps: readU16(d, 452), worldKind: d[454], bump: d[455],
    lpMintBump: d[456],
  };
}

// -------------------------------------------------------------------------------- LockCursor

/** `LockCursor` (state.rs), 8 + 152 bytes, PDA `["lock", user]`. */
export interface LockCursor {
  user: PublicKey;
  /** the user's canonical ATA of `baseMint` that `begin_lock` measured */
  baseAta: PublicKey;
  baseMint: PublicKey;
  opportunity: Uint8Array;
  opportunityHex: string;
  /** `baseAta` balance when `begin_lock` ran */
  preBalance: bigint;
  notional: bigint;
  /** 0 ATOMIC, 1 RACE */
  kind: number;
  /** 1 from `begin_lock` until `record_lock` clears it */
  active: number;
  bump: number;
}

export function decodeLockCursor(data: Uint8Array): LockCursor {
  const d = checkAccount('LockCursor', data);
  const opportunity = d.slice(96, 128);
  return {
    user: readPubkey(d, 0), baseAta: readPubkey(d, 32), baseMint: readPubkey(d, 64), opportunity, opportunityHex: bytesToHex(opportunity),
    preBalance: readU64(d, 128), notional: readU64(d, 136), kind: d[144], active: d[145], bump: d[146],
  };
}

// ------------------------------------------------------------------------------ PendingOrder

/** `PendingOrder` (state.rs), 8 + 184 bytes, PDA `["binary_order", market, taker, nonce]`. */
export interface PendingOrder {
  market: PublicKey;
  taker: PublicKey;
  source: PublicKey;
  dest: PublicKey;
  nonce: bigint;
  amountIn: bigint;
  minOut: bigint;
  commitSlot: bigint;
  execSlot: bigint;
  expireSlot: bigint;
  passIn: boolean;
  bump: number;
}

export function decodePendingOrder(data: Uint8Array): PendingOrder {
  const d = checkAccount('PendingOrder', data);
  const q = (o: number) => readU64(d, o);
  return {
    market: readPubkey(d, 0), taker: readPubkey(d, 32), source: readPubkey(d, 64), dest: readPubkey(d, 96), nonce: q(128),
    amountIn: q(136), minOut: q(144), commitSlot: q(152), execSlot: q(160), expireSlot: q(168), passIn: d[176] !== 0, bump: d[177],
  };
}

// ------------------------------------------------------------------------ SPL mint / account

/** SPL Token / Token-2022 mint base layout (82 bytes). */
export interface MintAccount {
  mintAuthority: PublicKey | null;
  supply: bigint;
  decimals: number;
  isInitialized: boolean;
  freezeAuthority: PublicKey | null;
}

export function decodeMint(data: Uint8Array): MintAccount {
  if (data.length < 82) throw new SurebetsDecodeError(`mint: expected at least 82 bytes, got ${data.length}`);
  // Token-2022 mints with extensions are padded to 165 bytes, then an account-type byte (1 = mint)
  if (data.length > 82 && data.length >= 166 && data[165] !== 1) throw new SurebetsDecodeError('mint: account type is not a mint');
  const coption = (o: number) => (readU32(data, o) === 1 ? readPubkey(data, o + 4) : null);
  return {
    mintAuthority: coption(0), supply: readU64(data, 36), decimals: data[44], isInitialized: data[45] === 1, freezeAuthority: coption(46),
  };
}

/** LP share mint of a v2 market: an SPL mint with 0 decimals whose mint authority is the market. */
export interface LpMint extends MintAccount {
  market: PublicKey | null;
}

/**
 * Decodes the LP mint (`["binary_lp", market]`). With `market`, checks what `init_market_ext`
 * guarantees: initialized, decimals 0, mint authority = market, no freeze authority.
 */
export function decodeLpMint(data: Uint8Array, market?: Address): LpMint {
  const m = decodeMint(data);
  if (market !== undefined) {
    const mk = toPublicKey(market);
    if (!m.isInitialized || m.decimals !== 0 || !m.mintAuthority?.equals(mk) || m.freezeAuthority !== null) {
      throw new SurebetsDecodeError('LP mint: not the LP mint of this market (decimals 0, mint authority = market expected)');
    }
    return { ...m, market: mk };
  }
  return { ...m, market: m.mintAuthority };
}

/** SPL Token / Token-2022 token account base layout (165 bytes). */
export interface TokenAccount {
  mint: PublicKey;
  owner: PublicKey;
  amount: bigint;
  delegate: PublicKey | null;
  /** 0 uninitialized, 1 initialized, 2 frozen */
  state: number;
  isNative: bigint | null;
  delegatedAmount: bigint;
  closeAuthority: PublicKey | null;
}

export function decodeTokenAccount(data: Uint8Array): TokenAccount {
  if (data.length < 165) throw new SurebetsDecodeError(`token account: expected at least 165 bytes, got ${data.length}`);
  if (data.length > 165 && data[165] !== 2) throw new SurebetsDecodeError('token account: account type is not an account');
  if (data[108] === 0) throw new SurebetsDecodeError('token account: not initialized');
  return {
    mint: readPubkey(data, 0), owner: readPubkey(data, 32), amount: readU64(data, 64),
    delegate: readU32(data, 72) === 1 ? readPubkey(data, 76) : null, state: data[108],
    isNative: readU32(data, 109) === 1 ? readU64(data, 113) : null, delegatedAmount: readU64(data, 121),
    closeAuthority: readU32(data, 129) === 1 ? readPubkey(data, 133) : null,
  };
}

function readU32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

/** Whether `market` is the canonical PDA of `m.marketId` (accounts not made by this program fail). */
export const isCanonicalMarket = (market: Address, m: Pick<BinaryMarket, 'marketId'>): boolean =>
  marketAddress(m.marketId).equals(toPublicKey(market));
