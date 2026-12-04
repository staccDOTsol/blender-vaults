// Earn: in-kind liquidity for blender_binary v2 pools, one transaction each way (the same plan as
// the surebets.fun Earn tab):
//   deposit   split_mint(pairs): collateral -> PASS + FAIL, then deposit_liquidity(max = pairs) for
//             LP shares; whatever the pool's PASS:FAIL ratio does not take stays in the wallet.
//   withdraw  withdraw_liquidity(shares): LP shares -> PASS + FAIL, then merge_burn(matched pairs)
//             -> collateral while merging is open (before mint_end_slot or after decide_end_slot).
// Token accounts are the owner's canonical ATAs under the market's token program; missing ones
// are created idempotently in the same transaction (the owner pays the rent). Nothing here signs
// or sends.
import { Buffer } from 'buffer';
import { ComputeBudgetProgram, type PublicKey, TransactionInstruction } from '@solana/web3.js';
import type { BinaryMarket, MarketExt } from './accounts';
import { isMarketSettled } from './accounts';
import { ASSOCIATED_TOKEN_PROGRAM_ID, PREDICATE, SYSTEM_PROGRAM_ID } from './constants';
import { type Address, toBigInt, type IntLike, toPublicKey } from './encoding';
import { depositLiquidityInstruction, mergeBurnInstruction, splitMintInstruction, withdrawLiquidityInstruction } from './instructions';
import { lpInventory, quoteDeposit, quoteWithdraw } from './math/quote';
import { associatedTokenAddress } from './pda';

export const EARN_DEFAULT_CU_LIMIT = 300_000;
export const EARN_DEFAULT_SLIPPAGE_BPS = 200;

/** A v2 pool as read from chain. */
export interface EarnPool {
  /** market address */
  address: PublicKey;
  market: BinaryMarket;
  ext: MarketExt;
  vaultPass: bigint;
  vaultFail: bigint;
  lpSupply: bigint;
  /** slot of the read, for window checks (optional) */
  slot?: bigint;
}

/** The owner's canonical ATAs for a pool. */
export interface EarnUserAccounts {
  collateral: PublicKey;
  pass: PublicKey;
  fail: PublicKey;
  lp: PublicKey;
}

export function earnUserAccounts(owner: Address, pool: Pick<EarnPool, 'market' | 'ext'>): EarnUserAccounts {
  const tp = pool.market.tokenProgram;
  return {
    collateral: associatedTokenAddress(owner, pool.market.collateralMint, tp),
    pass: associatedTokenAddress(owner, pool.market.passMint, tp),
    fail: associatedTokenAddress(owner, pool.market.failMint, tp),
    lp: associatedTokenAddress(owner, pool.ext.lpMint, tp),
  };
}

/** Balances of the owner's ATAs (`null` = the account does not exist). */
export interface EarnBalances {
  collateral: bigint | null;
  pass: bigint | null;
  fail: bigint | null;
  lp: bigint | null;
}

/** Idempotent ATA creation (ATA program instruction 1): payer funds, `owner`'s canonical account of `mint`. */
export function createAssociatedTokenAccountIdempotentInstruction(payer: Address, owner: Address, mint: Address, tokenProgram: Address): TransactionInstruction {
  const k = (a: Address, isWritable: boolean, isSigner = false) => ({ pubkey: toPublicKey(a), isSigner, isWritable });
  return new TransactionInstruction({
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [k(payer, true, true), k(associatedTokenAddress(owner, mint, tokenProgram), true), k(owner, false), k(mint, false), k(SYSTEM_PROGRAM_ID, false), k(tokenProgram, false)],
    data: Buffer.from([1]),
  });
}

/** Why a pool takes no deposit now, or null. */
export function depositBlocker(pool: EarnPool): string | null {
  const m = pool.market;
  if (!m.hasExt) return 'not a v2 pool (no MarketExt)';
  if (isMarketSettled(m)) return 'market is settled';
  if (pool.slot !== undefined && pool.slot >= m.mintEndSlot) return 'trading window closed (slot >= mint_end_slot)';
  if (m.predicateKind === PREDICATE.worldBacked) return 'World-backed market: split with split_mint_world';
  if (m.ammCurve !== 2 || m.ammLiquidityL === 0n || pool.lpSupply === 0n) return 'pool not seeded';
  return null;
}

/** `merge_burn` is allowed (blender-math `can_merge_undecided_at_slot`, not settled, not World-backed). */
export function mergeOpen(m: BinaryMarket, slot: bigint): boolean {
  return !isMarketSettled(m) && m.predicateKind !== PREDICATE.worldBacked && (slot < m.mintEndSlot || slot > m.decideEndSlot);
}

const less = (v: bigint, bps: number): bigint => v - (v * BigInt(bps)) / 10_000n;

export interface EarnDepositPlan {
  /** complete sets split from collateral */
  pairs: bigint;
  /** collateral paid, atoms (`pairs * unit_collateral`) */
  collateral: bigint;
  /** expected LP shares and the slippage floor sent as `min_shares` */
  shares: bigint;
  minShares: bigint;
  /** PASS and FAIL the pool takes; the rest of the `pairs` stays in the wallet */
  passIn: bigint;
  failIn: bigint;
  keepPass: bigint;
  keepFail: bigint;
}

/** Plans a deposit of `collateralAtoms` (rounded down to whole pairs). Throws when the pool takes no deposit. */
export function planEarnDeposit(pool: EarnPool, collateralAtoms: IntLike, slippageBps = EARN_DEFAULT_SLIPPAGE_BPS): EarnDepositPlan {
  const block = depositBlocker(pool);
  if (block) throw new Error(`deposit not possible: ${block}`);
  if (slippageBps < 0 || slippageBps > 10_000) throw new RangeError('slippageBps must be within 0..10000');
  const unit = pool.market.unitCollateral;
  const pairs = toBigInt(collateralAtoms, 'collateralAtoms') / unit;
  if (pairs <= 0n) throw new RangeError(`amount below one pair (${unit} atoms)`);
  const inv = lpInventory(pool.vaultPass, pool.vaultFail, pool.ext);
  const q = quoteDeposit(inv, pool.lpSupply, pairs, pairs);
  const floor = less(q.shares, slippageBps);
  return {
    pairs, collateral: pairs * unit, shares: q.shares, minShares: floor > 0n ? floor : 1n, passIn: q.passIn, failIn: q.failIn,
    keepPass: pairs - q.passIn, keepFail: pairs - q.failIn,
  };
}

export interface EarnWithdrawPlan {
  shares: bigint;
  passOut: bigint;
  failOut: bigint;
  minPass: bigint;
  minFail: bigint;
  /** pairs merged back to collateral (0 when merging is closed) */
  mergePairs: bigint;
  collateralOut: bigint;
  mergeOpen: boolean;
}

export interface WithdrawOptions {
  slippageBps?: number;
  /** current slot, for the merge window */
  slot: bigint;
  /** PASS/FAIL already in the wallet; merged together with the withdrawn amounts (default 0) */
  walletPass?: bigint;
  walletFail?: bigint;
  /** set false to keep PASS and FAIL instead of merging (default true) */
  merge?: boolean;
}

/** Plans a withdrawal of `shares` LP shares (minimums from `slippageBps`, merge from the guaranteed minimums). */
export function planEarnWithdraw(pool: EarnPool, shares: IntLike, o: WithdrawOptions): EarnWithdrawPlan {
  if (!pool.market.hasExt) throw new Error('withdraw not possible: not a v2 pool (no MarketExt)');
  const s = toBigInt(shares, 'shares');
  if (s <= 0n) throw new RangeError('shares must be positive');
  const slip = o.slippageBps ?? EARN_DEFAULT_SLIPPAGE_BPS;
  if (slip < 0 || slip > 10_000) throw new RangeError('slippageBps must be within 0..10000');
  const inv = lpInventory(pool.vaultPass, pool.vaultFail, pool.ext);
  const { passOut, failOut } = quoteWithdraw(inv, pool.lpSupply, s);
  const minPass = less(passOut, slip);
  const minFail = less(failOut, slip);
  const open = mergeOpen(pool.market, o.slot);
  const a = (o.walletPass ?? 0n) + minPass;
  const b = (o.walletFail ?? 0n) + minFail;
  const mergePairs = open && o.merge !== false ? (a < b ? a : b) : 0n;
  return { shares: s, passOut, failOut, minPass, minFail, mergePairs, collateralOut: mergePairs * pool.market.unitCollateral, mergeOpen: open };
}

export interface BuildOptions {
  /** which ATAs to create: only the ones `balances` marks missing (default when balances are given), all, or none */
  createAtas?: 'missing' | 'all' | 'none';
  balances?: EarnBalances;
  /** default 300000; 0 omits the instruction */
  computeUnitLimit?: number;
  /** priority fee in micro-lamports per CU (default none) */
  computeUnitPriceMicroLamports?: number;
}

function budget(o: BuildOptions): TransactionInstruction[] {
  const out: TransactionInstruction[] = [];
  const limit = o.computeUnitLimit ?? EARN_DEFAULT_CU_LIMIT;
  if (limit > 0) out.push(ComputeBudgetProgram.setComputeUnitLimit({ units: limit }));
  if (o.computeUnitPriceMicroLamports && o.computeUnitPriceMicroLamports > 0) {
    out.push(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: o.computeUnitPriceMicroLamports }));
  }
  return out;
}

function atas(owner: Address, pool: EarnPool, wanted: Array<keyof EarnUserAccounts>, o: BuildOptions): TransactionInstruction[] {
  const mode = o.createAtas ?? (o.balances ? 'missing' : 'all');
  if (mode === 'none') return [];
  const mints: Record<keyof EarnUserAccounts, PublicKey> = {
    collateral: pool.market.collateralMint, pass: pool.market.passMint, fail: pool.market.failMint, lp: pool.ext.lpMint,
  };
  return wanted
    .filter((k) => mode === 'all' || !o.balances || o.balances[k] === null)
    .map((k) => createAssociatedTokenAccountIdempotentInstruction(owner, owner, mints[k], pool.market.tokenProgram));
}

export interface EarnTransactionParts<P> {
  instructions: TransactionInstruction[];
  plan: P;
  accounts: EarnUserAccounts;
}

/**
 * Earn deposit: [compute budget], create missing PASS/FAIL/LP ATAs, `split_mint(pairs)`,
 * `deposit_liquidity(pairs, pairs, min_shares)`. The owner signs and pays.
 */
export function buildEarnDeposit(
  pool: EarnPool,
  owner: Address,
  collateralAtoms: IntLike,
  o: BuildOptions & { slippageBps?: number } = {},
): EarnTransactionParts<EarnDepositPlan> {
  const plan = planEarnDeposit(pool, collateralAtoms, o.slippageBps);
  if (o.balances && (o.balances.collateral === null || o.balances.collateral < plan.collateral)) {
    throw new Error(`insufficient collateral: need ${plan.collateral} atoms, wallet has ${o.balances.collateral ?? 'no token account'}`);
  }
  const u = earnUserAccounts(owner, pool);
  const m = pool.market;
  const instructions = [
    ...budget(o),
    ...atas(owner, pool, ['pass', 'fail', 'lp'], o),
    splitMintInstruction({
      user: owner, market: pool.address, collateralMint: m.collateralMint, collateralEscrow: m.collateralEscrow, passMint: m.passMint,
      failMint: m.failMint, userCollateral: u.collateral, userPass: u.pass, userFail: u.fail, tokenProgram: m.tokenProgram,
    }, plan.pairs),
    depositLiquidityInstruction({ owner, market: pool.address, ownerPass: u.pass, ownerFail: u.fail, ownerLp: u.lp, tokenProgram: m.tokenProgram },
      plan.pairs, plan.pairs, plan.minShares),
  ];
  return { instructions, plan, accounts: u };
}

/**
 * Earn withdraw: [compute budget], create missing PASS/FAIL (and collateral when merging) ATAs,
 * `withdraw_liquidity(shares, min_pass, min_fail)`, then `merge_burn(pairs)` when merging is open.
 */
export function buildEarnWithdraw(
  pool: EarnPool,
  owner: Address,
  shares: IntLike,
  o: BuildOptions & WithdrawOptions,
): EarnTransactionParts<EarnWithdrawPlan> {
  const plan = planEarnWithdraw(pool, shares, o);
  if (o.balances && (o.balances.lp === null || o.balances.lp < plan.shares)) {
    throw new Error(`insufficient LP shares: need ${plan.shares}, wallet has ${o.balances.lp ?? 'no token account'}`);
  }
  const u = earnUserAccounts(owner, pool);
  const m = pool.market;
  const instructions = [
    ...budget(o),
    ...atas(owner, pool, plan.mergePairs > 0n ? ['pass', 'fail', 'collateral'] : ['pass', 'fail'], o),
    withdrawLiquidityInstruction({ owner, market: pool.address, ownerPass: u.pass, ownerFail: u.fail, ownerLp: u.lp, tokenProgram: m.tokenProgram },
      plan.shares, plan.minPass, plan.minFail),
  ];
  if (plan.mergePairs > 0n) {
    instructions.push(mergeBurnInstruction({
      user: owner, market: pool.address, collateralMint: m.collateralMint, collateralEscrow: m.collateralEscrow, passMint: m.passMint,
      failMint: m.failMint, userCollateral: u.collateral, userPass: u.pass, userFail: u.fail, tokenProgram: m.tokenProgram,
    }, plan.mergePairs));
  }
  return { instructions, plan, accounts: u };
}
