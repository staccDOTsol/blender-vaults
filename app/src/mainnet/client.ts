import { Connection, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import {
  MAINNET_ACCOUNTS,
  MAINNET_PROGRAMS,
  previewRedeem,
} from './config';

export interface MainnetSnapshot {
  loaded: boolean;
  error: string | null;
  slot: number | null;
  tvlUsdc: number;
  totalShares: number;
  totalSharesRaw: bigint;
  totalAssetsRaw: bigint;
  sharePriceUsdc: number;
  withdrawFeeBps: number;
  depositsPaused: boolean;
  netDeltaBps: number;
  cumulativeRebalances: number;
  targetLeverageX: number;
  oraclePriceUsd: number | null;
  oracleAgeSecs: number | null;
  fundingBpsPerDay: number | null;
  liveAprPct: number | null;
  torosolT22FeeBps: number | null;
  shortPoolNavUsdc: number;
  shortPoolLeverageX: number;
  binaryUnitUsdc: number;
  binaryCirculation: number;
  binarySettled: boolean;
  walletUsdc: number;
  walletBvault: number;
  walletBvaultRaw: string;
  walletBshort: number;
  updatedAtMs: number;
}

export const INITIAL_SNAPSHOT: MainnetSnapshot = {
  loaded: false,
  error: null,
  slot: null,
  tvlUsdc: 0,
  totalShares: 0,
  totalSharesRaw: 0n,
  totalAssetsRaw: 0n,
  sharePriceUsdc: 1,
  withdrawFeeBps: 10,
  depositsPaused: false,
  netDeltaBps: 0,
  cumulativeRebalances: 0,
  targetLeverageX: 3,
  oraclePriceUsd: null,
  oracleAgeSecs: null,
  fundingBpsPerDay: null,
  liveAprPct: null,
  torosolT22FeeBps: null,
  shortPoolNavUsdc: 0,
  shortPoolLeverageX: 3,
  binaryUnitUsdc: 1,
  binaryCirculation: 0,
  binarySettled: false,
  walletUsdc: 0,
  walletBvault: 0,
  walletBvaultRaw: '0',
  walletBshort: 0,
  updatedAtMs: 0,
};

function readU64LE(buf: Uint8Array, offset: number): bigint {
  if (buf.length < offset + 8) return 0n;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return dv.getBigUint64(offset, true);
}

function readI64LE(buf: Uint8Array, offset: number): bigint {
  if (buf.length < offset + 8) return 0n;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return dv.getBigInt64(offset, true);
}

function readU32LE(buf: Uint8Array, offset: number): number {
  if (buf.length < offset + 4) return 0;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return dv.getUint32(offset, true);
}

function readU16LE(buf: Uint8Array, offset: number): number {
  if (buf.length < offset + 2) return 0;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return dv.getUint16(offset, true);
}

function readI16LE(buf: Uint8Array, offset: number): number {
  if (buf.length < offset + 2) return 0;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return dv.getInt16(offset, true);
}

function readTokenAmount(data: Uint8Array | null | undefined): bigint {
  if (!data || data.length < 72) return 0n;
  return readU64LE(data, 64);
}

interface ApiVaultResponse {
  ok?: boolean;
  totalSharesRaw?: string;
  totalShares?: number;
  totalAssetsUsdc?: number;
  sharePriceUsdc?: number;
  withdrawFeeBps?: number;
  depositsPaused?: boolean;
  netDeltaBps?: number;
  cumulativeRebalances?: number;
  targetLeverageX?: number;
  oraclePriceUsd?: number;
  oracleAgeSecs?: number;
  fundingBpsPerDay?: number;
  shortPoolNavUsdc?: number;
  shortPoolLeverageX?: number;
  binaryUnitUsdc?: number;
  binaryCirculation?: number;
  binarySettled?: boolean;
  walletUsdcBalance?: number;
  walletShareBalance?: number;
  walletShareRaw?: string;
  walletShortBalance?: number;
}

interface ApiSimResponse {
  ok?: boolean;
  projectedNetAprPct?: number;
  torosolT22FeeBps?: number;
  netDeltaBps?: number;
}

interface ApiStateResponse {
  epoch?: { slot?: number; absoluteSlot?: number };
  prices?: { navUsd?: number };
  backing?: { transferFeeBps?: number };
}

function canUseSameOriginApi(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'https:';
}

export async function fetchMainnetSnapshot(
  rpcUrl: string,
  walletAddress: string | null,
): Promise<MainnetSnapshot> {
  const origin = canUseSameOriginApi() ? window.location.origin : '';

  // Primary path on https://torosol.fun/blender/: read live mainnet endpoints in parallel
  if (origin) {
    const qs = walletAddress ? `?wallet=${encodeURIComponent(walletAddress)}` : '';
    const [vaultRes, simRes, stateRes] = await Promise.all([
      fetch(`${origin}/api/blender/vault${qs}`, { cache: 'no-store' })
        .then((r) => (r.ok ? (r.json() as Promise<ApiVaultResponse>) : null))
        .catch(() => null),
      fetch(`${origin}/api/blender/simulate`, { cache: 'no-store' })
        .then((r) => (r.ok ? (r.json() as Promise<ApiSimResponse>) : null))
        .catch(() => null),
      fetch(`${origin}/api/state`, { cache: 'no-store' })
        .then((r) => (r.ok ? (r.json() as Promise<ApiStateResponse>) : null))
        .catch(() => null),
    ]);

    if (vaultRes && vaultRes.ok) {
      const totalAssetsUsdc = Number(vaultRes.totalAssetsUsdc ?? 0);
      const totalSharesRaw = BigInt(vaultRes.totalSharesRaw ?? '0');
      const totalAssetsRaw = BigInt(Math.max(0, Math.round(totalAssetsUsdc * 1_000_000)));
      const oracleFromVenue =
        typeof vaultRes.oraclePriceUsd === 'number' && vaultRes.oraclePriceUsd > 0
          ? vaultRes.oraclePriceUsd
          : null;
      const oracleFromState =
        typeof stateRes?.prices?.navUsd === 'number' && stateRes.prices.navUsd > 0
          ? stateRes.prices.navUsd
          : null;
      const slot =
        typeof stateRes?.epoch?.slot === 'number'
          ? stateRes.epoch.slot
          : typeof stateRes?.epoch?.absoluteSlot === 'number'
            ? stateRes.epoch.absoluteSlot
            : null;

      return {
        loaded: true,
        error: null,
        slot,
        tvlUsdc: totalAssetsUsdc,
        totalShares: Number(vaultRes.totalShares ?? 0),
        totalSharesRaw,
        totalAssetsRaw,
        sharePriceUsdc: Number(vaultRes.sharePriceUsdc ?? 1),
        withdrawFeeBps: Number(vaultRes.withdrawFeeBps ?? 10),
        depositsPaused: Boolean(vaultRes.depositsPaused),
        netDeltaBps: Number(vaultRes.netDeltaBps ?? simRes?.netDeltaBps ?? 0),
        cumulativeRebalances: Number(vaultRes.cumulativeRebalances ?? 0),
        targetLeverageX: Number(vaultRes.targetLeverageX ?? 3),
        oraclePriceUsd: oracleFromVenue ?? oracleFromState,
        oracleAgeSecs: typeof vaultRes.oracleAgeSecs === 'number' ? vaultRes.oracleAgeSecs : null,
        fundingBpsPerDay: typeof vaultRes.fundingBpsPerDay === 'number' ? vaultRes.fundingBpsPerDay : null,
        liveAprPct:
          simRes?.ok && typeof simRes.projectedNetAprPct === 'number'
            ? simRes.projectedNetAprPct
            : null,
        torosolT22FeeBps:
          simRes?.ok && typeof simRes.torosolT22FeeBps === 'number'
            ? simRes.torosolT22FeeBps
            : typeof stateRes?.backing?.transferFeeBps === 'number'
              ? stateRes.backing.transferFeeBps
              : null,
        shortPoolNavUsdc: Number(vaultRes.shortPoolNavUsdc ?? 0),
        shortPoolLeverageX: Number(vaultRes.shortPoolLeverageX ?? 3),
        binaryUnitUsdc: Number(vaultRes.binaryUnitUsdc ?? 1),
        binaryCirculation: Number(vaultRes.binaryCirculation ?? 0),
        binarySettled: Boolean(vaultRes.binarySettled),
        walletUsdc: Number(vaultRes.walletUsdcBalance ?? 0),
        walletBvault: Number(vaultRes.walletShareBalance ?? 0),
        walletBvaultRaw: String(vaultRes.walletShareRaw ?? '0'),
        walletBshort: Number(vaultRes.walletShortBalance ?? 0),
        updatedAtMs: Date.now(),
      };
    }
  }

  // Fallback path: direct Solana Mainnet RPC account decoding
  const conn = new Connection(rpcUrl, 'confirmed');
  const keys: PublicKey[] = [
    new PublicKey(MAINNET_ACCOUNTS.blenderVault),
    new PublicKey(MAINNET_ACCOUNTS.vaultQuoteVault),
    new PublicKey(MAINNET_ACCOUNTS.venueMarket),
    new PublicKey(MAINNET_ACCOUNTS.shortPool),
    new PublicKey(MAINNET_ACCOUNTS.binaryMarket),
  ];

  if (walletAddress) {
    const owner = new PublicKey(walletAddress);
    keys.push(
      getAssociatedTokenAddressSync(
        new PublicKey(MAINNET_PROGRAMS.mainnetUsdc),
        owner,
        false,
        new PublicKey(MAINNET_PROGRAMS.splToken),
      ),
      getAssociatedTokenAddressSync(
        new PublicKey(MAINNET_ACCOUNTS.vaultShareMint),
        owner,
        false,
        new PublicKey(MAINNET_PROGRAMS.token2022),
      ),
      getAssociatedTokenAddressSync(
        new PublicKey(MAINNET_ACCOUNTS.shortShareMint),
        owner,
        false,
        new PublicKey(MAINNET_PROGRAMS.token2022),
      ),
    );
  }

  const [slot, accounts] = await Promise.all([
    conn.getSlot('confirmed').catch(() => null),
    conn.getMultipleAccountsInfo(keys, 'confirmed'),
  ]);

  const vaultAcc = accounts[0]?.data;
  if (!vaultAcc || vaultAcc.length < 808) {
    throw new Error('Could not read mainnet BlenderVault account');
  }
  const vp = vaultAcc.subarray(8);
  const totalSharesRaw = readU64LE(vp, 648);
  const lastNavQuote = readU64LE(vp, 656);
  const cumulativeRebalances = Number(readU64LE(vp, 688));
  const targetLeverageBps = readU32LE(vp, 716);
  const withdrawFeeBps = readU16LE(vp, 764);
  const lastNetDeltaBps = readI16LE(vp, 780);
  const quoteDecimals = vp[786] || 6;
  const shareDecimals = vp[788] || 9;
  const depositsPaused = vp[790] !== 0;

  const quoteVaultRaw = readTokenAmount(accounts[1]?.data);
  const totalAssetsRaw = lastNavQuote > quoteVaultRaw ? lastNavQuote : quoteVaultRaw;
  const quoteScale = 10 ** quoteDecimals;
  const shareScale = 10 ** shareDecimals;
  const sharePriceQuoteRaw = previewRedeem(BigInt(shareScale), totalAssetsRaw, totalSharesRaw);

  let oraclePriceUsd: number | null = null;
  let oracleAgeSecs: number | null = null;
  let fundingBpsPerDay: number | null = null;
  const venueAcc = accounts[2]?.data;
  if (venueAcc && venueAcc.length >= 464) {
    const mp = venueAcc.subarray(8);
    const oracleE6 = Number(readU64LE(mp, 288));
    if (oracleE6 > 0) oraclePriceUsd = oracleE6 / 1e6;
    const lastOracleTs = Number(readI64LE(mp, 304));
    if (lastOracleTs > 0) oracleAgeSecs = Math.max(0, Math.floor(Date.now() / 1000) - lastOracleTs);
    fundingBpsPerDay = Number(readI64LE(mp, 320));
  }

  let shortPoolNavUsdc = 0;
  let shortPoolLeverageX = 3;
  const shortAcc = accounts[3]?.data;
  if (shortAcc && shortAcc.length >= 408) {
    const sp = shortAcc.subarray(8);
    shortPoolNavUsdc = Number(readU64LE(sp, 336)) / 1e6;
    const levBps = readU32LE(sp, 360);
    if (levBps > 0) shortPoolLeverageX = levBps / 10_000;
  }

  let binaryUnitUsdc = 1;
  let binaryCirculation = 0;
  let binarySettled = false;
  const binAcc = accounts[4]?.data;
  if (binAcc && binAcc.length >= 504) {
    const bp = binAcc.subarray(8);
    const unitRaw = Number(readU64LE(bp, 360));
    if (unitRaw > 0) binaryUnitUsdc = unitRaw / 1e6;
    binaryCirculation = Number(readU64LE(bp, 368));
    binarySettled = bp[486] !== 0;
  }

  const walletUsdcRaw = walletAddress ? readTokenAmount(accounts[5]?.data) : 0n;
  const walletBvaultRaw = walletAddress ? readTokenAmount(accounts[6]?.data) : 0n;
  const walletBshortRaw = walletAddress ? readTokenAmount(accounts[7]?.data) : 0n;

  return {
    loaded: true,
    error: null,
    slot,
    tvlUsdc: Number(totalAssetsRaw) / quoteScale,
    totalShares: Number(totalSharesRaw) / shareScale,
    totalSharesRaw,
    totalAssetsRaw,
    sharePriceUsdc: Number(sharePriceQuoteRaw) / quoteScale,
    withdrawFeeBps,
    depositsPaused,
    netDeltaBps: lastNetDeltaBps,
    cumulativeRebalances,
    targetLeverageX: targetLeverageBps > 0 ? targetLeverageBps / 10_000 : 3,
    oraclePriceUsd,
    oracleAgeSecs,
    fundingBpsPerDay,
    liveAprPct: null,
    torosolT22FeeBps: null,
    shortPoolNavUsdc,
    shortPoolLeverageX,
    binaryUnitUsdc,
    binaryCirculation,
    binarySettled,
    walletUsdc: Number(walletUsdcRaw) / quoteScale,
    walletBvault: Number(walletBvaultRaw) / shareScale,
    walletBvaultRaw: walletBvaultRaw.toString(),
    walletBshort: Number(walletBshortRaw) / shareScale,
    updatedAtMs: Date.now(),
  };
}
