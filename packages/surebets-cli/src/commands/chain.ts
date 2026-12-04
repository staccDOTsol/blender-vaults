// `markets`, `pool` and `verify-program`: read-only chain commands.
import { createHash } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import {
  AMM_CURVE, DECISION_NAMES, PROGRAM_ID, PROGRAM_RELEASE, fetchAllMarkets, fetchMarket, fetchProgramData, marketAddress, quoteSwapV2, verifyProgramBytes,
} from 'surebets-sdk';
import type { Ctx, GlobalOptions } from '../context';
import { formatUnits, price, short, table, toJson, usd } from '../format';
import { displayUrl } from '../rpc';
import { type MarketView, depthValue, viewMarkets } from '../marketView';

const nowUnix = (ctx: Ctx) => BigInt(Math.floor(ctx.now() / 1000));

function viewJson(v: MarketView) {
  return {
    address: v.address, marketId: v.market.marketId, version: v.version, kind: v.kind, status: v.status, collateral: v.collateralSymbol,
    priceWad: v.priceWad, reserves: v.reserves, ammFeeBps: v.market.ammFeeBps, protocolFeeShareBps: v.ext?.protocolFeeShareBps ?? null,
    depth: v.depth, depthValueUp: depthValue(v, 'up'), depthValueDown: depthValue(v, 'down'), lpSupply: v.lpSupply, inventory: v.inventory,
    vaultPass: v.vaultPass, vaultFail: v.vaultFail, market: v.market, ext: v.ext,
  };
}

export async function markets(ctx: Ctx, g: GlobalOptions): Promise<number> {
  const conn = ctx.connection(g.rpc);
  const [entries, slot] = await Promise.all([fetchAllMarkets(conn), conn.getSlot('confirmed')]);
  const views = await viewMarkets(conn, entries, BigInt(slot), nowUnix(ctx));
  if (g.json) {
    ctx.out(toJson({ programId: PROGRAM_ID, slot, markets: views.map(viewJson) }));
    return 0;
  }
  ctx.out(`blender_binary ${PROGRAM_ID.toBase58()}: ${views.length} market(s) at slot ${slot} (${displayUrl(g.rpc)})`);
  if (!views.length) return 0;
  ctx.out(table(['ID', 'MARKET', 'VER', 'KIND', 'STATUS', 'PRICE', 'RESERVES P/F', 'L', 'FEE', 'DEPTH 2PT', 'LP SUPPLY', 'EXPIRES'], views.map((v) => {
    const dv = [depthValue(v, 'up'), depthValue(v, 'down')].filter((x): x is number => x !== null);
    return [
      v.market.marketId.toString(), short(v.address), v.version, v.kind, v.status, price(v.priceWad), `${v.reserves.rPass}/${v.reserves.rFail}`,
      v.reserves.liquidity.toString(), `${v.market.ammFeeBps}bp${v.ext ? `+${v.ext.protocolFeeShareBps / 100}%p` : ''}`,
      dv.length ? `${usd(Math.min(...dv))} ${v.collateralSymbol}` : '-', v.lpSupply === null ? '-' : v.lpSupply.toString(),
      new Date(Number(v.market.expiryTs) * 1000).toISOString().slice(0, 16).replace('T', ' '),
    ];
  })));
  ctx.out('PRICE: PASS price by the program formula Phi((r_fail - r_pass)/L) (v2 reserves synced to L(t) first). DEPTH 2PT: collateral');
  ctx.out('value of the smallest swap that moves the price 2 points (cheaper side, exact integer search). FEE: AMM fee + protocol share.');
  return 0;
}

export function parseMarketArg(arg: string): PublicKey {
  if (/^\d{1,20}$/.test(arg)) return marketAddress(BigInt(arg));
  try {
    return new PublicKey(arg);
  } catch {
    throw new Error(`not a market address or market id: ${arg}`);
  }
}

export async function pool(ctx: Ctx, g: GlobalOptions, o: { market: string; sizes: bigint[] }): Promise<number> {
  const conn = ctx.connection(g.rpc);
  const address = parseMarketArg(o.market);
  const [entry, slot] = await Promise.all([fetchMarket(conn, address), conn.getSlot('confirmed')]);
  if (!entry) throw new Error(`no blender_binary market at ${address.toBase58()}`);
  const [v] = await viewMarkets(conn, [entry], BigInt(slot), nowUnix(ctx));
  const m = v.market;
  const quotes = o.sizes.flatMap((size) => [false, true].map((passIn) => {
    try {
      const q = quoteSwapV2(m, v.ext, nowUnix(ctx), size, passIn);
      return { size, passIn, amountOut: q.amountOut, feeTokens: q.feeTokens, priceAfterWad: q.priceAfterWad };
    } catch (e) {
      return { size, passIn, error: (e as Error).message };
    }
  }));
  if (g.json) {
    ctx.out(toJson({ slot, ...viewJson(v), quotes }));
    return 0;
  }
  const dec = m.collateralDecimals;
  const unit = `${formatUnits(m.unitCollateral, dec)} ${v.collateralSymbol}`;
  const lines: Array<[string, string]> = [
    ['market', `${v.address.toBase58()} (id ${m.marketId})`],
    ['version', v.version === 'v2' ? 'v2 (MarketExt: LP shares, L(t) scaling, swap_v2)' : 'v1 (no MarketExt: legacy buy/sell_outcome_amm, no swap_v2 or Earn)'],
    ['kind', `${v.kind} (${m.predicateKind}), curve ${m.ammCurve === AMM_CURVE.gaussianPmAmm ? 'Gaussian pm-AMM' : m.ammCurve === AMM_CURVE.cpmm ? 'CPMM' : 'none'}`],
    ['status', `${v.status} (slot ${slot}, mint_end_slot ${m.mintEndSlot}, decide_end_slot ${m.decideEndSlot}, decision ${DECISION_NAMES[m.decision] ?? m.decision})`],
    ['expiry', new Date(Number(m.expiryTs) * 1000).toISOString()],
    ['collateral', `${m.collateralMint.toBase58()} (${v.collateralSymbol}, ${dec} decimals), ${unit} per complete pair`],
    ['price', `PASS ${price(v.priceWad)} / FAIL ${v.priceWad === null ? '-' : (1 - Number(v.priceWad) / 1e9).toFixed(4)}`],
    ['reserves', `PASS ${v.reserves.rPass} / FAIL ${v.reserves.rFail}, L ${v.reserves.liquidity}${v.ext ? ` (synced to now; stored ${m.ammPassReserve}/${m.ammFailReserve}, L ${m.ammLiquidityL}, L0 ${v.ext.l0})` : ''}`],
    ['fees', `${m.ammFeeBps} bps per swap${v.ext ? `, protocol share ${v.ext.protocolFeeShareBps} bps of it; unswept protocol PASS ${v.ext.protocolFeePass} / FAIL ${v.ext.protocolFeeFail}; LP fees PASS ${v.ext.lpFeesPass} / FAIL ${v.ext.lpFeesFail}` : ''}; volume ${m.totalVolumeQuote}, fees ${m.totalFeesQuote} (tokens)`],
    ['depth 2pt', [['up', 'FAIL in'], ['down', 'PASS in']].map(([s, what]) => {
      const d = v.depth[s as 'up' | 'down'];
      const val = depthValue(v, s as 'up' | 'down');
      return d ? `${s}: ${d.amountIn} ${what} -> ${d.amountOut} out, price ${price(d.priceAfterWad)} (${usd(val)} ${v.collateralSymbol})` : `${s}: -`;
    }).join('; ')],
    ['vaults', `PASS ${v.vaultPass ?? '-'} / FAIL ${v.vaultFail ?? '-'}${v.inventory ? `; LP-owned inventory PASS ${v.inventory[0]} / FAIL ${v.inventory[1]}` : ''}`],
    ['LP', v.ext ? `mint ${v.ext.lpMint.toBase58()}, supply ${v.lpSupply ?? '-'}` : '-'],
    ['speed bump', v.ext ? `${v.ext.bumpSlots} slots (ttl ${v.ext.orderTtlSlots}), taker cap/slot ${v.ext.takerCapPerSlot || 'off'}, quoter ${v.ext.quoter.toBase58()}` : '-'],
    ['circulation', `${m.circulation} complete pairs`],
  ];
  const w = Math.max(...lines.map(([k]) => k.length));
  for (const [k, val] of lines) ctx.out(`${k.padEnd(w)}  ${val}`);
  ctx.out('');
  ctx.out(`swap quotes (${v.ext ? 'swap_v2 at the synced reserves' : 'curve only: v1 markets trade through buy/sell_outcome_amm'}):`);
  ctx.out(table(['SIZE', 'FAIL IN -> PASS OUT', 'PASS PRICE AFTER (UP)', 'PASS IN -> FAIL OUT', 'PASS PRICE AFTER (DOWN)'], o.sizes.map((size) => {
    const up = quotes.find((q) => q.size === size && !q.passIn)!;
    const dn = quotes.find((q) => q.size === size && q.passIn)!;
    const out = (q: (typeof quotes)[number]) => ('error' in q ? '-' : `${q.amountOut} (fee ${q.feeTokens})`);
    const pa = (q: (typeof quotes)[number]) => ('error' in q ? '-' : price(q.priceAfterWad));
    return [size.toString(), out(up), pa(up), out(dn), pa(dn)];
  })));
  return 0;
}

export async function verifyProgram(ctx: Ctx, g: GlobalOptions, o: { file?: string; sha256?: string; length?: number; programId?: string }): Promise<number> {
  let expected: { sha256: string; length: number; source: string };
  if (o.file) {
    const bytes = ctx.readFile(o.file);
    expected = { sha256: createHash('sha256').update(bytes).digest('hex'), length: bytes.length, source: `file ${o.file}` };
  } else if (o.sha256) {
    if (!/^[0-9a-fA-F]{64}$/.test(o.sha256)) throw new Error('--sha256 must be 64 hex characters');
    if (!o.length) throw new Error('--sha256 needs --length (the ELF size in bytes)');
    expected = { sha256: o.sha256.toLowerCase(), length: o.length, source: 'command line' };
  } else {
    expected = { sha256: PROGRAM_RELEASE.sha256, length: PROGRAM_RELEASE.length, source: `release ${PROGRAM_RELEASE.branch}@${PROGRAM_RELEASE.commit}` };
  }
  const conn = ctx.connection(g.rpc);
  const pd = await fetchProgramData(conn, o.programId ?? PROGRAM_ID);
  const r = verifyProgramBytes(pd.programBytes, expected);
  if (g.json) {
    ctx.out(toJson({
      programId: pd.programId, programDataAddress: pd.programDataAddress, deploySlot: pd.deploySlot, upgradeAuthority: pd.upgradeAuthority,
      readAtSlot: pd.contextSlot, expectedSource: expected.source, ...r,
    }));
    return r.match ? 0 : 1;
  }
  const rows: Array<[string, string]> = [
    ['program', pd.programId.toBase58()],
    ['programdata', pd.programDataAddress.toBase58()],
    ['last deploy slot', pd.deploySlot.toString()],
    ['upgrade authority', pd.upgradeAuthority ? pd.upgradeAuthority.toBase58() : 'none (immutable)'],
    ['on-chain bytes', `${r.onChainLength} (read at slot ${pd.contextSlot} from ${displayUrl(g.rpc)})`],
    ['expected', `${expected.sha256} (${expected.length} bytes, ${expected.source})`],
    ['sha256 on chain', `${r.sha256} (first ${expected.length} bytes)`],
    ['zero padding', r.paddingIsZero ? 'yes' : 'NO: bytes after the expected length are not zero'],
    ['trimmed sha256', `${r.trimmedSha256} (trailing zeros removed, the solana-verify convention)`],
  ];
  const w = Math.max(...rows.map(([k]) => k.length));
  for (const [k, val] of rows) ctx.out(`${k.padEnd(w)}  ${val}`);
  ctx.out(r.match ? 'MATCH: the deployed program is byte-identical to the expected build.' : 'MISMATCH: the deployed program differs from the expected build.');
  return r.match ? 0 : 1;
}
