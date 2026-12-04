// Earn plans and instruction lists (the on-chain outcome is checked in e2e.litesvm.test.ts).
import { Keypair, PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  type BinaryMarket, type EarnPool, type MarketExt, IX, TOKEN_PROGRAM_ID, USDC_MINT, buildEarnDeposit, buildEarnWithdraw, depositBlocker, earnUserAccounts,
  gaussianSeedReserves, lpDepositInKind, lpWithdrawInKind, marketAddresses, mergeOpen, planEarnDeposit, planEarnWithdraw,
} from '../src';

const A = marketAddresses(5n);
const owner = Keypair.generate().publicKey;
const seed = gaussianSeedReserves(10_000n, 6_200);

function pool(over: Partial<BinaryMarket> = {}, extOver: Partial<MarketExt> = {}): EarnPool {
  const market = {
    collateralMint: USDC_MINT, collateralEscrow: A.escrow, passMint: A.passMint, failMint: A.failMint, ammPassVault: A.ammPassVault,
    ammFailVault: A.ammFailVault, tokenProgram: TOKEN_PROGRAM_ID, oracleAccount: PublicKey.default, marketId: 5n, unitCollateral: 1_000_000n,
    mintEndSlot: 2_000n, decideEndSlot: 3_000n, expiryTs: 1_800_000_000n, ammPassReserve: seed.rPass, ammFailReserve: seed.rFail,
    ammLiquidityL: seed.liquidity, ammFeeBps: 100, predicateKind: 3, decision: 0, ammCurve: 2, collateralDecimals: 6, settled: 0, hasExt: true,
    payoutPassBps: 0, ...over,
  } as BinaryMarket;
  const ext = {
    market: A.market, lpMint: A.lpMint, l0: seed.liquidity, decaySpanSecs: 86_400n, protocolFeePass: 3n, protocolFeeFail: 4n, pendingPass: 5n,
    pendingFail: 6n, protocolFeeShareBps: 2_000, ...extOver,
  } as MarketExt;
  return { address: A.market, market, ext, vaultPass: 10_008n, vaultFail: 10_010n, lpSupply: 10_000n, slot: 1_000n };
}

describe('Earn deposit', () => {
  it('plans whole pairs against LP inventory (vaults minus pending and protocol fees)', () => {
    const p = planEarnDeposit(pool(), 25_500_000n, 100);
    const [shares, pin, fin] = lpDepositInKind(10_000n, 10_000n, 10_000n, 25n, 25n);
    expect(p).toEqual({ pairs: 25n, collateral: 25_000_000n, shares, minShares: shares - (shares * 100n) / 10_000n, passIn: pin, failIn: fin, keepPass: 25n - pin, keepFail: 25n - fin });
  });

  it('builds budget, missing ATAs, split_mint then deposit_liquidity with max = pairs', () => {
    const p = pool();
    const { instructions, plan, accounts } = buildEarnDeposit(p, owner, 25_000_000n, {
      balances: { collateral: 30_000_000n, pass: 1n, fail: null, lp: null }, computeUnitPriceMicroLamports: 1_000,
    });
    const tags = instructions.map((i) => `${i.programId.toBase58().slice(0, 6)}:${i.data[0]}`);
    expect(tags).toEqual(['Comput:2', 'Comput:3', 'ATokenGP:1'.slice(0, 6) + ':1', 'ATokenGP:1'.slice(0, 6) + ':1', `55U6wi:${IX.splitMint}`, `55U6wi:${IX.depositLiquidity}`]);
    const created = instructions.filter((i) => i.programId.toBase58().startsWith('ATokenGP')).map((i) => i.keys[1].pubkey.toBase58());
    expect(created).toEqual([accounts.fail.toBase58(), accounts.lp.toBase58()]);
    const dep = instructions[instructions.length - 1];
    expect(dep.keys[0].pubkey.equals(owner)).toBe(true);
    expect(dep.keys[7].pubkey.equals(accounts.pass)).toBe(true);
    expect(Buffer.from(dep.data).readBigUInt64LE(1)).toBe(plan.pairs);
    expect(Buffer.from(dep.data).readBigUInt64LE(17)).toBe(plan.minShares);
    expect(earnUserAccounts(owner, p).collateral.equals(accounts.collateral)).toBe(true);
  });

  it('refuses closed, settled, unseeded and World-backed pools, and short balances', () => {
    expect(depositBlocker(pool())).toBeNull();
    expect(depositBlocker({ ...pool(), slot: 2_000n })).toMatch(/window closed/);
    expect(depositBlocker(pool({ decision: 1, settled: 1 }))).toMatch(/settled/);
    expect(depositBlocker(pool({ ammLiquidityL: 0n }))).toMatch(/not seeded/);
    expect(depositBlocker(pool({ predicateKind: 5 }))).toMatch(/World-backed/);
    expect(() => planEarnDeposit(pool(), 999_999n)).toThrow(/below one pair/);
    expect(() => buildEarnDeposit(pool(), owner, 5_000_000n, { balances: { collateral: 4_000_000n, pass: null, fail: null, lp: null } })).toThrow(/insufficient collateral/);
  });
});

describe('Earn withdraw', () => {
  it('merges the guaranteed minimums plus wallet balances while merging is open', () => {
    const p = pool();
    const plan = planEarnWithdraw(p, 1_000n, { slot: 1_000n, slippageBps: 50, walletPass: 3n, walletFail: 0n });
    const [po, fo] = lpWithdrawInKind(10_000n, 10_000n, 10_000n, 1_000n);
    const minPass = po - (po * 50n) / 10_000n;
    const minFail = fo - (fo * 50n) / 10_000n;
    expect(plan).toEqual({
      shares: 1_000n, passOut: po, failOut: fo, minPass, minFail, mergePairs: minPass + 3n < minFail ? minPass + 3n : minFail,
      collateralOut: (minPass + 3n < minFail ? minPass + 3n : minFail) * 1_000_000n, mergeOpen: true,
    });
  });

  it('keeps PASS/FAIL when merging is closed (between mint end and decide end) or not wanted', () => {
    const p = pool();
    expect(mergeOpen(p.market, 2_500n)).toBe(false);
    expect(mergeOpen(p.market, 3_001n)).toBe(true);
    const closed = buildEarnWithdraw(p, owner, 100n, { slot: 2_500n });
    expect(closed.plan.mergePairs).toBe(0n);
    expect(closed.instructions.map((i) => i.data[0]).slice(-1)).toEqual([IX.withdrawLiquidity]);
    const kept = planEarnWithdraw(p, 100n, { slot: 1_000n, merge: false });
    expect(kept.mergePairs).toBe(0n);
  });

  it('builds withdraw_liquidity then merge_burn and creates the collateral ATA when merging', () => {
    const { instructions, plan } = buildEarnWithdraw(pool(), owner, 500n, { slot: 1_000n, balances: { collateral: null, pass: 0n, fail: 0n, lp: 500n }, computeUnitLimit: 0 });
    expect(instructions.map((i) => i.data[0])).toEqual([1, IX.withdrawLiquidity, IX.mergeBurn]);
    expect(Buffer.from(instructions[2].data).readBigUInt64LE(1)).toBe(plan.mergePairs);
    expect(() => buildEarnWithdraw(pool(), owner, 501n, { slot: 1_000n, balances: { collateral: 0n, pass: 0n, fail: 0n, lp: 500n } })).toThrow(/insufficient LP/);
  });
});
