// Chain reads and derived numbers shared by `markets` and `pool`: status, pool price (the
// program's own formula), synced reserves, exact depth, LP supply and inventory.
import type { Connection, PublicKey } from '@solana/web3.js';
import {
  type BinaryMarket, LOCK_BASE_MINTS, type MarketEntry, type MarketExt, PREDICATE_NAMES, type PoolDepth, type PoolReserves, decodeMint, decodeTokenAccount,
  isMarketSettled, lpInventory, poolDepth, poolPriceWad, reservesOf, syncReserves,
} from 'surebets-sdk';

export type MarketStatus = 'live' | 'closed' | 'settled';

export interface MarketView {
  address: PublicKey;
  market: BinaryMarket;
  ext: MarketExt | null;
  version: 'v2' | 'v1';
  kind: string;
  status: MarketStatus;
  collateralSymbol: string;
  /** reserves the next swap would see (synced to L(t) for v2 markets) */
  reserves: PoolReserves;
  priceWad: bigint | null;
  depth: PoolDepth;
  vaultPass: bigint | null;
  vaultFail: bigint | null;
  lpSupply: bigint | null;
  inventory: [bigint, bigint] | null;
}

export function statusOf(m: BinaryMarket, slot: bigint): MarketStatus {
  if (isMarketSettled(m)) return 'settled';
  return slot >= m.mintEndSlot ? 'closed' : 'live';
}

export const collateralSymbol = (mint: PublicKey): string => LOCK_BASE_MINTS[mint.toBase58()]?.symbol ?? `${mint.toBase58().slice(0, 4)}..`;

async function multi(connection: Connection, keys: PublicKey[]) {
  const out = [];
  for (let i = 0; i < keys.length; i += 100) out.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + 100), 'confirmed')));
  return out;
}

/** Reads vaults and LP mints for the given markets and derives everything shown. */
export async function viewMarkets(connection: Connection, entries: MarketEntry[], slot: bigint, nowUnix: bigint): Promise<MarketView[]> {
  const keys: PublicKey[] = [];
  for (const e of entries) {
    keys.push(e.market.ammPassVault, e.market.ammFailVault);
    if (e.ext) keys.push(e.ext.lpMint);
  }
  const accts = keys.length ? await multi(connection, keys) : [];
  let k = 0;
  return entries.map((e) => {
    const m = e.market;
    const tok = (a: (typeof accts)[number]) => {
      try {
        return a ? decodeTokenAccount(a.data).amount : null;
      } catch {
        return null;
      }
    };
    const vaultPass = tok(accts[k++]);
    const vaultFail = tok(accts[k++]);
    let lpSupply: bigint | null = null;
    if (e.ext) {
      const a = accts[k++];
      try {
        lpSupply = a ? decodeMint(a.data).supply : null;
      } catch {
        lpSupply = null;
      }
    }
    const reserves = e.ext && m.ammLiquidityL > 0n ? syncReserves(m, e.ext, nowUnix) : reservesOf(m);
    let inventory: [bigint, bigint] | null = null;
    if (e.ext && vaultPass !== null && vaultFail !== null) {
      try {
        inventory = lpInventory(vaultPass, vaultFail, e.ext);
      } catch {
        inventory = null;
      }
    }
    return {
      address: e.address, market: m, ext: e.ext, version: e.ext && m.hasExt ? 'v2' : 'v1',
      kind: `${PREDICATE_NAMES[m.predicateKind] ?? `kind ${m.predicateKind}`}`, status: statusOf(m, slot), collateralSymbol: collateralSymbol(m.collateralMint),
      reserves, priceWad: m.ammCurve === 2 ? poolPriceWad(reserves) : null, depth: m.ammCurve === 2 ? poolDepth(reserves, m.ammFeeBps) : { moveWad: 20_000_000n, up: null, down: null },
      vaultPass, vaultFail, lpSupply, inventory,
    };
  });
}

/** Collateral value (display units) of a depth side: tokens in at the pre-trade price of that side. */
export function depthValue(v: MarketView, side: 'up' | 'down'): number | null {
  const d = v.depth[side];
  if (!d || v.priceWad === null) return null;
  const p = Number(v.priceWad) / 1e9;
  const sidePrice = side === 'up' ? 1 - p : p;
  return (Number(d.amountIn) * sidePrice * Number(v.market.unitCollateral)) / 10 ** v.market.collateralDecimals;
}
