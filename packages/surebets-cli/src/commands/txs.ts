// `earn deposit|withdraw` and `lock`: build, simulate (sigVerify false) and print. Signing and
// sending happens only with --keypair <path> --send, after a typed confirmation (send.ts).
import { ComputeBudgetProgram, PublicKey, TransactionInstruction } from '@solana/web3.js';
import {
  CASH_MINT, LOCK_BASE_MINTS, LOCK_KIND, USDC_MINT, buildEarnDeposit, buildEarnWithdraw, buildLockInstructions,
  createAssociatedTokenAccountIdempotentInstruction, decodeTokenAccount, fetchEarnBalances, fetchEarnPool, hexToBytes, lockBaseAccount,
  lockBaseTokenProgram, opportunityHash,
} from 'surebets-sdk';
import type { Ctx, GlobalOptions } from '../context';
import { formatUnits, parseUnits, toJson } from '../format';
import { displayUrl } from '../rpc';
import { confirmAndSend } from '../send';
import { compile, printPlan, simulate } from '../tx';
import { parseMarketArg } from './chain';

function computeBudget(limit: number, microLamports: number): TransactionInstruction[] {
  const out: TransactionInstruction[] = [];
  if (limit > 0) out.push(ComputeBudgetProgram.setComputeUnitLimit({ units: limit }));
  if (microLamports > 0) out.push(ComputeBudgetProgram.setComputeUnitPrice({ microLamports }));
  return out;
}

export interface SendFlags {
  keypair?: string;
  send: boolean;
}

function checkSendFlags(s: SendFlags): void {
  if (s.send && !s.keypair) throw new Error('--send needs --keypair <path>');
}

const ownerKey = (owner: string | undefined): PublicKey => {
  if (!owner) throw new Error('--owner <pubkey> is required (the wallet that signs and pays)');
  try {
    return new PublicKey(owner);
  } catch {
    throw new Error(`--owner is not a valid public key: ${owner}`);
  }
};

async function finish(
  ctx: Ctx, g: GlobalOptions, owner: PublicKey, instructions: TransactionInstruction[], summary: string[], extraJson: Record<string, unknown>, s: SendFlags,
): Promise<number> {
  const conn = ctx.connection(g.rpc);
  const built = await compile(conn, owner, instructions);
  const sim = await simulate(conn, built.tx);
  if (g.json) {
    ctx.out(toJson({ ...extraJson, simulation: sim, transaction: Buffer.from(built.tx.serialize()).toString('base64'), blockhash: built.blockhash }));
  } else {
    for (const l of summary) ctx.out(l);
    printPlan(ctx.out, built, sim, displayUrl(g.rpc));
  }
  if (!s.send) {
    if (!g.json) ctx.out('Not sent. Add --keypair <path> --send to sign and send after a typed confirmation.');
    return sim.ok ? 0 : 1;
  }
  if (!sim.ok) {
    ctx.err('Simulation failed: refusing to send.');
    return 1;
  }
  const sig = await confirmAndSend(ctx, { keypairPath: s.keypair!, owner, instructions, summary, rpcUrl: g.rpc });
  return sig ? 0 : 1;
}

export interface DepositOptions extends SendFlags {
  market: string;
  owner?: string;
  amount?: string;
  atoms?: string;
  slippageBps: number;
  cuPrice: number;
}

export async function earnDeposit(ctx: Ctx, g: GlobalOptions, o: DepositOptions): Promise<number> {
  checkSendFlags(o);
  const owner = ownerKey(o.owner);
  const conn = ctx.connection(g.rpc);
  const pool = await fetchEarnPool(conn, parseMarketArg(o.market));
  const dec = pool.market.collateralDecimals;
  if (!o.amount === !o.atoms) throw new Error('give exactly one of --amount <decimal> or --atoms <integer>');
  const atoms = o.amount ? parseUnits(o.amount, dec) : BigInt(o.atoms!);
  const balances = await fetchEarnBalances(conn, pool, owner);
  const { instructions, plan } = buildEarnDeposit(pool, owner, atoms, { balances, slippageBps: o.slippageBps, computeUnitPriceMicroLamports: o.cuPrice });
  const sym = LOCK_BASE_MINTS[pool.market.collateralMint.toBase58()]?.symbol ?? 'collateral';
  const summary = [
    `Earn deposit into ${pool.address.toBase58()} (market id ${pool.market.marketId}) for ${owner.toBase58()}`,
    `  split ${plan.pairs} pairs for ${formatUnits(plan.collateral, dec)} ${sym}, deposit for ${plan.shares} LP shares (min ${plan.minShares}, slippage ${o.slippageBps} bps)`,
    `  pool takes PASS ${plan.passIn} / FAIL ${plan.failIn}; wallet keeps PASS ${plan.keepPass} / FAIL ${plan.keepFail}`,
  ];
  return finish(ctx, g, owner, instructions, summary, { action: 'deposit', market: pool.address, owner, plan, balances }, o);
}

export interface WithdrawOptions extends SendFlags {
  market: string;
  owner?: string;
  shares?: string;
  all: boolean;
  slippageBps: number;
  merge: boolean;
  cuPrice: number;
}

export async function earnWithdraw(ctx: Ctx, g: GlobalOptions, o: WithdrawOptions): Promise<number> {
  checkSendFlags(o);
  const owner = ownerKey(o.owner);
  const conn = ctx.connection(g.rpc);
  const pool = await fetchEarnPool(conn, parseMarketArg(o.market));
  const balances = await fetchEarnBalances(conn, pool, owner);
  if (!o.shares === !o.all) throw new Error('give exactly one of --shares <integer> or --all');
  const shares = o.all ? balances.lp ?? 0n : BigInt(o.shares!);
  if (shares <= 0n) throw new Error('no LP shares to withdraw');
  const { instructions, plan } = buildEarnWithdraw(pool, owner, shares, {
    balances, slot: pool.slot!, slippageBps: o.slippageBps, walletPass: balances.pass ?? 0n, walletFail: balances.fail ?? 0n, merge: o.merge,
    computeUnitPriceMicroLamports: o.cuPrice,
  });
  const dec = pool.market.collateralDecimals;
  const sym = LOCK_BASE_MINTS[pool.market.collateralMint.toBase58()]?.symbol ?? 'collateral';
  const summary = [
    `Earn withdraw from ${pool.address.toBase58()} (market id ${pool.market.marketId}) for ${owner.toBase58()}`,
    `  burn ${plan.shares} LP shares for PASS ${plan.passOut} / FAIL ${plan.failOut} (minimums ${plan.minPass} / ${plan.minFail}, slippage ${o.slippageBps} bps)`,
    plan.mergePairs > 0n
      ? `  merge ${plan.mergePairs} pairs back to ${formatUnits(plan.collateralOut, dec)} ${sym}`
      : `  no merge (${plan.mergeOpen ? 'disabled with --no-merge' : 'merging is closed between mint_end_slot and decide_end_slot, or the market is settled'})`,
  ];
  return finish(ctx, g, owner, instructions, summary, { action: 'withdraw', market: pool.address, owner, plan, balances }, o);
}

interface LegJson {
  programId: string;
  keys: Array<{ pubkey: string; isSigner?: boolean; isWritable?: boolean }>;
  data: string;
}

/** Legs file: `{"instructions": [{programId, keys: [{pubkey, isSigner, isWritable}], data: base64}]}` or the bare array. */
export function parseLegs(text: string, owner: PublicKey): TransactionInstruction[] {
  const j = JSON.parse(text) as unknown;
  const list = (Array.isArray(j) ? j : (j as { instructions?: unknown })?.instructions) as LegJson[] | undefined;
  if (!Array.isArray(list)) throw new Error('legs file: expected {"instructions": [...]} or an array of instructions');
  return list.map((l, i) => {
    if (!l || typeof l.programId !== 'string' || !Array.isArray(l.keys) || typeof l.data !== 'string') throw new Error(`legs file: instruction ${i} needs programId, keys and data (base64)`);
    const keys = l.keys.map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: !!k.isSigner, isWritable: !!k.isWritable }));
    for (const k of keys) {
      if (k.isSigner && !k.pubkey.equals(owner)) throw new Error(`legs file: instruction ${i} needs signer ${k.pubkey.toBase58()}; a lock counts only when the user is the only signer`);
    }
    return new TransactionInstruction({ programId: new PublicKey(l.programId), keys, data: Buffer.from(l.data, 'base64') });
  });
}

export interface LockOptions extends SendFlags {
  owner?: string;
  opportunity?: string;
  surebetId?: string;
  notional?: string;
  base: 'usdc' | 'cash';
  kind: 'atomic' | 'race';
  legs?: string;
  minProfit?: string;
  cuLimit: number;
  cuPrice: number;
}

export async function lock(ctx: Ctx, g: GlobalOptions, o: LockOptions): Promise<number> {
  checkSendFlags(o);
  const owner = ownerKey(o.owner);
  if (!o.opportunity === !o.surebetId) throw new Error('give exactly one of --opportunity <64 hex> or --surebet-id <id>');
  const opportunity = o.opportunity ? hexToBytes(o.opportunity) : opportunityHash(o.surebetId!);
  if (opportunity.length !== 32) throw new Error('--opportunity must be 32 bytes (64 hex characters)');
  if (!o.notional) throw new Error('--notional <decimal> is required (base-token amount the lock puts to work)');
  const baseMint = o.base === 'cash' ? CASH_MINT : USDC_MINT;
  const info = LOCK_BASE_MINTS[baseMint.toBase58()];
  const notional = parseUnits(o.notional, info.decimals);
  if (notional <= 0n) throw new Error('--notional must be positive');
  const legs = o.legs ? parseLegs(new TextDecoder().decode(ctx.readFile(o.legs)), owner) : [];
  const conn = ctx.connection(g.rpc);
  const baseAta = lockBaseAccount(owner, baseMint);
  const ataInfo = await conn.getAccountInfo(baseAta, 'confirmed');
  const pre = ataInfo ? decodeTokenAccount(ataInfo.data).amount : 0n;
  const minBalanceAfter = o.minProfit !== undefined ? pre + parseUnits(o.minProfit, info.decimals) : undefined;
  const ixs = [
    ...computeBudget(o.cuLimit, o.cuPrice),
    ...(ataInfo ? [] : [createAssociatedTokenAccountIdempotentInstruction(owner, owner, baseMint, lockBaseTokenProgram(baseMint)!)]),
    ...buildLockInstructions({ user: owner, baseMint, opportunity, notional, kind: o.kind === 'race' ? LOCK_KIND.race : LOCK_KIND.atomic, legs, minBalanceAfter }),
  ];
  const summary = [
    `SUREBET lock for ${owner.toBase58()}: ${o.kind.toUpperCase()}, notional ${formatUnits(notional, info.decimals)} ${info.symbol}`,
    `  opportunity ${Buffer.from(opportunity).toString('hex')}${o.surebetId ? ` (sha256 of surebet id ${o.surebetId})` : ''}`,
    `  base account ${baseAta.toBase58()} (${ataInfo ? `balance ${formatUnits(pre, info.decimals)} ${info.symbol}` : 'created in this transaction'})`,
    `  ${legs.length} leg instruction(s) between begin_lock and record_lock${minBalanceAfter !== undefined ? `; profit guard: base balance >= ${formatUnits(minBalanceAfter, info.decimals)}` : ''}`,
  ];
  if (!legs.length && !g.json) {
    summary.push('  no legs: record_lock requires the base balance to rise, so this simulation is expected to fail with LockNoProfit (6142)');
  }
  return finish(ctx, g, owner, ixs, summary, { action: 'lock', owner, baseMint, baseAta, preBalance: pre, notional, legs: legs.length }, o);
}
