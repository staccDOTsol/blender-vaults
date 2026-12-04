// Pool-level quotes composed the way the program composes them (programs/blender-binary/src/
// instructions/v2.rs): every swap, deposit and withdrawal first scales the reserves to L(t)
// (`sync_liquidity`), swaps use the market's `amm_fee_bps`, the fee is split into the protocol
// share and LP inventory, and LP math runs on the vault balances minus pending taker input and
// protocol fees.
import type { BinaryMarket, MarketExt } from '../accounts';
import { BPS, MathError, WAD, decayedLiquidity, lpDepositInKind, lpWithdrawInKind, mulDivFloorU64, priceAfterSwapWad, probPassWad, scaleReserves, swapExactIn, type SwapQuote } from './pmAmm';

export interface PoolReserves {
  rPass: bigint;
  rFail: bigint;
  liquidity: bigint;
}

export const reservesOf = (m: Pick<BinaryMarket, 'ammPassReserve' | 'ammFailReserve' | 'ammLiquidityL'>): PoolReserves => ({
  rPass: m.ammPassReserve, rFail: m.ammFailReserve, liquidity: m.ammLiquidityL,
});

/** What `sync_liquidity` leaves at unix time `nowUnix` (v2.rs `sync_liquidity`). */
export function syncReserves(
  m: Pick<BinaryMarket, 'ammPassReserve' | 'ammFailReserve' | 'ammLiquidityL' | 'expiryTs'>,
  ext: Pick<MarketExt, 'l0' | 'decaySpanSecs'>,
  nowUnix: bigint,
): PoolReserves {
  const cur = reservesOf(m);
  if (ext.l0 === 0n || cur.liquidity === 0n) return cur;
  const rem = m.expiryTs > nowUnix ? m.expiryTs - nowUnix : 1n;
  const target = decayedLiquidity(ext.l0, rem, ext.decaySpanSecs);
  if (target >= cur.liquidity) return cur;
  const [rPass, rFail] = scaleReserves(cur.rPass, cur.rFail, cur.liquidity, target);
  return { rPass, rFail, liquidity: target };
}

/** Pool PASS price in WAD (1e9 = 1.0), or null for an unseeded pool. */
export const poolPriceWad = (r: PoolReserves): bigint | null => (r.liquidity === 0n ? null : probPassWad(r.rPass, r.rFail, r.liquidity));

/** WAD price as a JS number in [0, 1] (display only). */
export const wadToNumber = (w: bigint): number => Number(w) / Number(WAD);

export interface SwapV2Quote extends SwapQuote {
  passIn: boolean;
  amountIn: bigint;
  /** reserves the swap ran against (after sync) */
  reserves: PoolReserves;
  priceBeforeWad: bigint;
  priceAfterWad: bigint;
  protocolFee: bigint;
  lpFee: bigint;
}

/**
 * Quote of `swap_v2(amountIn, passIn)` at unix time `nowUnix` (sync first, then the exact-in
 * curve with `market.ammFeeBps`). Pass `ext = null` to quote the curve as stored (no sync).
 */
export function quoteSwapV2(
  m: Pick<BinaryMarket, 'ammPassReserve' | 'ammFailReserve' | 'ammLiquidityL' | 'expiryTs' | 'ammFeeBps'>,
  ext: Pick<MarketExt, 'l0' | 'decaySpanSecs' | 'protocolFeeShareBps'> | null,
  nowUnix: bigint,
  amountIn: bigint,
  passIn: boolean,
): SwapV2Quote {
  const reserves = ext ? syncReserves(m, ext, nowUnix) : reservesOf(m);
  if (reserves.liquidity === 0n) throw new MathError('InsufficientLiquidity');
  const [rIn, rOut] = passIn ? [reserves.rPass, reserves.rFail] : [reserves.rFail, reserves.rPass];
  const q = swapExactIn(amountIn, rIn, rOut, reserves.liquidity, m.ammFeeBps);
  const protocolFee = ext ? mulDivFloorU64(q.feeTokens, BigInt(ext.protocolFeeShareBps), BPS) : 0n;
  return {
    ...q, passIn, amountIn, reserves, priceBeforeWad: probPassWad(reserves.rPass, reserves.rFail, reserves.liquidity),
    priceAfterWad: priceAfterSwapWad(passIn, q, reserves.liquidity), protocolFee, lpFee: q.feeTokens - protocolFee,
  };
}

/** LP-owned inventory: vault balances minus pending taker input and protocol fees (v2.rs `lp_inventory`). */
export function lpInventory(vaultPass: bigint, vaultFail: bigint, ext: Pick<MarketExt, 'pendingPass' | 'pendingFail' | 'protocolFeePass' | 'protocolFeeFail'>): [bigint, bigint] {
  const vp = vaultPass - ext.pendingPass - ext.protocolFeePass;
  const vf = vaultFail - ext.pendingFail - ext.protocolFeeFail;
  if (vp < 0n || vf < 0n) throw new MathError('Overflow');
  return [vp, vf];
}

export interface DepositQuote {
  shares: bigint;
  passIn: bigint;
  failIn: bigint;
}

/** `deposit_liquidity(maxPass, maxFail, _)`: shares minted and PASS/FAIL pulled. */
export function quoteDeposit(inventory: [bigint, bigint], lpSupply: bigint, maxPass: bigint, maxFail: bigint): DepositQuote {
  const [shares, passIn, failIn] = lpDepositInKind(inventory[0], inventory[1], lpSupply, maxPass, maxFail);
  return { shares, passIn, failIn };
}

/** `withdraw_liquidity(shares, _, _)`: PASS and FAIL paid out. */
export function quoteWithdraw(inventory: [bigint, bigint], lpSupply: bigint, shares: bigint): { passOut: bigint; failOut: bigint } {
  const [passOut, failOut] = lpWithdrawInKind(inventory[0], inventory[1], lpSupply, shares);
  return { passOut, failOut };
}

export interface DepthSide {
  /** outcome tokens in (FAIL to move the price up, PASS to move it down) */
  amountIn: bigint;
  amountOut: bigint;
  priceAfterWad: bigint;
}

export interface PoolDepth {
  moveWad: bigint;
  /** cheapest swap that lifts the PASS price by at least `moveWad`, or null if the curve cannot get there */
  up: DepthSide | null;
  /** cheapest swap that lowers the PASS price by at least `moveWad`, or null */
  down: DepthSide | null;
}

/**
 * Exact integer depth: the smallest `swap_v2` input (FAIL in for up, PASS in for down) that moves
 * the pool price by at least `moveWad` (default 2 points = 0.02e9), searched on the same curve and
 * fee as the program, at the given (already synced) reserves.
 */
export function poolDepth(r: PoolReserves, feeBps: number, moveWad: bigint = 20_000_000n): PoolDepth {
  if (r.liquidity === 0n || r.rPass === 0n || r.rFail === 0n) return { moveWad, up: null, down: null };
  const p0 = probPassWad(r.rPass, r.rFail, r.liquidity);
  const side = (passIn: boolean): DepthSide | null => {
    const target = passIn ? p0 - moveWad : p0 + moveWad;
    if (target <= 0n || target >= WAD) return null;
    const [rIn, rOut] = passIn ? [r.rPass, r.rFail] : [r.rFail, r.rPass];
    const reached = (a: bigint): { ok: boolean; q?: SwapQuote; p?: bigint } => {
      try {
        const q = swapExactIn(a, rIn, rOut, r.liquidity, feeBps);
        const p = priceAfterSwapWad(passIn, q, r.liquidity);
        return { ok: passIn ? p <= target : p >= target, q, p };
      } catch {
        return { ok: false };
      }
    };
    let hi = 1n;
    let hit = reached(hi);
    while (!hit.ok) {
      if (hi > 1n << 62n) return null;
      hi *= 2n;
      hit = reached(hi);
      if (!hit.ok && hit.q && hit.q.amountOut === rOut) return null;
    }
    let lo = hi / 2n;
    while (lo + 1n < hi) {
      const mid = lo + (hi - lo) / 2n;
      const t = reached(mid);
      if (t.ok) {
        hi = mid;
        hit = t;
      } else lo = mid;
    }
    const best = reached(hi);
    return best.ok && best.q && best.p !== undefined ? { amountIn: hi, amountOut: best.q.amountOut, priceAfterWad: best.p } : null;
  };
  return { moveWad, up: side(false), down: side(true) };
}
