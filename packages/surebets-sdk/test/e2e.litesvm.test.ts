// End to end on the deployed program: every instruction the SDK builds (0, 1, 2, 9, 14, 16..24, 32,
// 33), the Earn deposit/withdraw helpers and the lock bracket run in LiteSVM against the exact
// bytes that are live on mainnet (sha256 checked against PROGRAM_RELEASE), and the results are
// compared with the SDK's own quotes and decoders. All keys are fresh in-memory test keypairs.
// Program bytes: $BLENDER_BINARY_SO, .cache/blender_binary.so (`npm run program:dump`, read from
// mainnet ProgramData) or <repo>/target/deploy/blender_binary.so. Skipped when none matches.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'buffer';
import { Keypair, type PublicKey, TransactionInstruction } from '@solana/web3.js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type EarnBalances, type EarnPool, PROGRAM_ID, PROGRAM_RELEASE, TOKEN_PROGRAM_ID, USDC_MINT, associatedTokenAddress, buildEarnDeposit,
  buildEarnWithdraw, buildLockInstructions, cancelSwapInstruction, commitSwapInstruction, createAssociatedTokenAccountIdempotentInstruction,
  customErrorOf, decodeBinaryMarket, decodeLockCursor, decodeLpMint, decodeMarketExt, decodeMint, decodePendingOrder, decodeTokenAccount,
  executeSwapInstruction, gaussianSeedReserves, initBinaryMarketInstruction, initMarketExtInstruction, lockCursorAddress, marketAddresses,
  opportunityHash, orderAddress, parseLockEvents, plainMarketExtParams, programError, quoteSwapV2, redeemSettledInstruction, seedAmmV2Instruction,
  sha256Hex, splitMintInstruction, swapV2Instruction, sweepFeesInstruction, syncLiquidityInstruction, syncReserves, transferCheckedInstruction,
  bytesToHex,
} from '../src';
import { type RunResult, Svm } from './helpers/svm';
import { approveIx, mintImage, mintToIx } from './helpers/token';

const HERE = dirname(fileURLToPath(import.meta.url));
const candidates = [process.env.BLENDER_BINARY_SO, join(HERE, '..', '.cache', 'blender_binary.so'), join(HERE, '..', '..', '..', 'target', 'deploy', 'blender_binary.so')]
  .filter((p): p is string => !!p);
const SO = candidates.find((p) => existsSync(p) && sha256Hex(readFileSync(p)) === PROGRAM_RELEASE.sha256) ?? null;

const USD = 1_000_000n;
const T0 = 1_700_000_000n;
const TP = TOKEN_PROGRAM_ID;

describe.skipIf(!SO)(`SDK transactions on the deployed program bytes (${SO ?? 'no matching .so'})`, () => {
  let svm: Svm;
  const admin = Keypair.generate();
  const lp = Keypair.generate();
  const trader = Keypair.generate();
  const maker = Keypair.generate();
  const m77 = marketAddresses(77n);
  const m78 = marketAddresses(78n);

  const ok = (r: RunResult, what: string) => {
    if (!r.ok) throw new Error(`${what}: ${String(r.err)}\n${r.logs.join('\n')}`);
    return r;
  };
  const acct = (k: PublicKey) => {
    const d = svm.data(k);
    if (!d) throw new Error(`missing account ${k.toBase58()}`);
    return d;
  };
  const tokens = (k: PublicKey): bigint => decodeTokenAccount(acct(k)).amount;
  const ata = (owner: PublicKey, mint: PublicKey) => associatedTokenAddress(owner, mint, TP);
  const createAtas = (payer: Keypair, owner: PublicKey, mints: PublicKey[]) =>
    ok(svm.run(payer, mints.map((m) => createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, owner, m, TP))), 'create ATAs');
  const fundUsdc = (owner: PublicKey, amount: bigint) => {
    createAtas(admin, owner, [USDC_MINT]);
    ok(svm.run(admin, [mintToIx(TP, USDC_MINT, ata(owner, USDC_MINT), admin.publicKey, amount)]), 'mint USDC');
  };
  const pool = (m: typeof m77): EarnPool => {
    const market = decodeBinaryMarket(acct(m.market));
    const ext = decodeMarketExt(acct(m.ext));
    return {
      address: m.market, market, ext, vaultPass: tokens(market.ammPassVault), vaultFail: tokens(market.ammFailVault),
      lpSupply: decodeMint(acct(ext.lpMint)).supply, slot: svm.clock().slot,
    };
  };
  const balances = (owner: PublicKey, p: EarnPool): EarnBalances => {
    const read = (mint: PublicKey) => (svm.data(ata(owner, mint)) ? tokens(ata(owner, mint)) : null);
    return { collateral: read(p.market.collateralMint), pass: read(p.market.passMint), fail: read(p.market.failMint), lp: read(p.ext.lpMint) };
  };
  const split = (who: Keypair, m: typeof m77, pairs: bigint) =>
    ok(svm.run(who, [splitMintInstruction({
      user: who.publicKey, market: m.market, collateralMint: USDC_MINT, userCollateral: ata(who.publicKey, USDC_MINT),
      userPass: ata(who.publicKey, m.passMint), userFail: ata(who.publicKey, m.failMint), tokenProgram: TP,
    }, pairs)]), 'split_mint');

  function newMarket(m: typeof m77, bumpSlots: number) {
    const { slot } = svm.clock();
    ok(svm.run(admin, [initBinaryMarketInstruction({
      creator: admin.publicKey, decider: admin.publicKey, oracleAccount: admin.publicKey, collateralMint: USDC_MINT, tokenProgram: TP,
      marketId: m.marketId, predicateKind: 3, ammCurve: 2, unitCollateral: USD, mintEndSlot: slot + 10_000n, decideEndSlot: slot + 20_000n,
      expiryTs: T0 + 2n * 86_400n, ammFeeBps: 100,
    })]), 'init_binary_market');
    const params = { ...plainMarketExtParams(admin.publicKey), protocolFeeShareBps: 2_000, bumpSlots, orderTtlSlots: bumpSlots ? 10 : 0 };
    ok(svm.run(admin, [initMarketExtInstruction({ creator: admin.publicKey, market: m.market, tokenProgram: TP }, params)]), 'init_market_ext');
    createAtas(admin, admin.publicKey, [m.passMint, m.failMint, m.lpMint]);
    split(admin, m, 10_000n);
    ok(svm.run(admin, [seedAmmV2Instruction({
      owner: admin.publicKey, market: m.market, ownerPass: ata(admin.publicKey, m.passMint), ownerFail: ata(admin.publicKey, m.failMint),
      ownerLp: ata(admin.publicKey, m.lpMint), tokenProgram: TP,
    }, 10_000n, 6_200)]), 'seed_amm_v2');
  }

  beforeAll(() => {
    svm = new Svm(PROGRAM_ID, readFileSync(SO!));
    svm.setClock(1_000n, T0);
    for (const k of [admin, lp, trader, maker]) svm.airdrop(k.publicKey, 50_000_000_000n);
    // an SPL mint at the USDC address (only the address matters to the program), admin may mint
    svm.setAccount(USDC_MINT, { lamports: 1_461_600n, data: mintImage(admin.publicKey, 6), owner: TP });
    fundUsdc(admin.publicKey, 1_000_000n * USD);
  });

  it('init_binary_market (0), init_market_ext (14), split_mint (1), seed_amm_v2 (16): pool opens where the SDK says', () => {
    newMarket(m77, 0);
    const p = pool(m77);
    expect(p.market.marketId).toBe(77n);
    expect(p.market.creator.equals(admin.publicKey)).toBe(true);
    expect(p.market.hasExt).toBe(true);
    const seed = gaussianSeedReserves(10_000n, 6_200);
    expect([p.market.ammPassReserve, p.market.ammFailReserve, p.market.ammLiquidityL]).toEqual([seed.rPass, seed.rFail, seed.liquidity]);
    expect(p.ext.market.equals(m77.market)).toBe(true);
    expect(p.ext.l0).toBe(seed.liquidity);
    expect(p.ext.decaySpanSecs).toBe(2n * 86_400n);
    const lpMint = decodeLpMint(acct(m77.lpMint), m77.market);
    expect([lpMint.supply, lpMint.decimals]).toEqual([10_000n, 0]);
    expect(p.ext.lpMint.equals(m77.lpMint)).toBe(true);
  });

  it('Earn deposit (ATAs + split_mint + deposit_liquidity 17) lands exactly on the plan', () => {
    fundUsdc(lp.publicKey, 500n * USD);
    const p = pool(m77);
    const bal = balances(lp.publicKey, p);
    expect(bal).toEqual({ collateral: 500n * USD, pass: null, fail: null, lp: null });
    const { instructions, plan } = buildEarnDeposit(p, lp.publicKey, 100n * USD + 123n, { balances: bal });
    expect(instructions.filter((i) => i.programId.toBase58() === 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL').length).toBe(3);
    ok(svm.run(lp, instructions), 'earn deposit');
    const after = balances(lp.publicKey, pool(m77));
    expect(plan.pairs).toBe(100n);
    expect(after.lp).toBe(plan.shares);
    expect(after.pass).toBe(plan.keepPass);
    expect(after.fail).toBe(plan.keepFail);
    expect(after.collateral).toBe(500n * USD - plan.collateral);
    expect(pool(m77).lpSupply).toBe(10_000n + plan.shares);
  });

  it('swap_v2 (21) pays exactly the SDK quote and books the fee split', () => {
    fundUsdc(trader.publicKey, 2_000n * USD);
    createAtas(trader, trader.publicKey, [m77.passMint, m77.failMint]);
    split(trader, m77, 1_000n);
    const before = pool(m77);
    const q = quoteSwapV2(before.market, before.ext, svm.clock().unix, 500n, false);
    ok(svm.run(trader, [swapV2Instruction({
      trader: trader.publicKey, market: m77.market, traderIn: ata(trader.publicKey, m77.failMint), traderOut: ata(trader.publicKey, m77.passMint),
      tokenProgram: TP, worldMarket: before.market.oracleAccount,
    }, 500n, false, q.amountOut)]), 'swap_v2');
    const after = pool(m77);
    expect(tokens(ata(trader.publicKey, m77.passMint))).toBe(1_000n + q.amountOut);
    expect(tokens(ata(trader.publicKey, m77.failMint))).toBe(500n);
    expect([after.market.ammFailReserve, after.market.ammPassReserve]).toEqual([q.newRIn, q.newROut]);
    expect([after.ext.protocolFeeFail, after.ext.lpFeesFail]).toEqual([q.protocolFee, q.lpFee]);
    expect(q.feeTokens).toBe(5n);
  });

  it('sweep_fees (20) pays the protocol buckets to the fee recipient', () => {
    const before = pool(m77);
    const failBefore = tokens(ata(admin.publicKey, m77.failMint));
    ok(svm.run(trader, [sweepFeesInstruction({
      market: m77.market, recipientPass: ata(admin.publicKey, m77.passMint), recipientFail: ata(admin.publicKey, m77.failMint), tokenProgram: TP,
    })]), 'sweep_fees');
    expect(tokens(ata(admin.publicKey, m77.failMint))).toBe(failBefore + before.ext.protocolFeeFail);
    expect(pool(m77).ext.protocolFeeFail).toBe(0n);
  });

  it('sync_liquidity (19) scales the reserves exactly like syncReserves', () => {
    const { slot, unix } = svm.clock();
    svm.setClock(slot + 5n, unix + 86_400n);
    const before = pool(m77);
    const expected = syncReserves(before.market, before.ext, unix + 86_400n);
    expect(expected.liquidity < before.market.ammLiquidityL).toBe(true);
    ok(svm.run(trader, [syncLiquidityInstruction(m77.market)]), 'sync_liquidity');
    const after = pool(m77).market;
    expect([after.ammPassReserve, after.ammFailReserve, after.ammLiquidityL]).toEqual([expected.rPass, expected.rFail, expected.liquidity]);
  });

  it('Earn withdraw (withdraw_liquidity 18 + merge_burn 2) returns what the plan says', () => {
    const p = pool(m77);
    const bal = balances(lp.publicKey, p);
    const { instructions, plan } = buildEarnWithdraw(p, lp.publicKey, bal.lp!, {
      balances: bal, slot: svm.clock().slot, walletPass: bal.pass!, walletFail: bal.fail!, slippageBps: 0,
    });
    expect(plan.mergeOpen).toBe(true);
    ok(svm.run(lp, instructions), 'earn withdraw');
    const after = balances(lp.publicKey, pool(m77));
    expect(after.lp).toBe(0n);
    expect(after.collateral).toBe(bal.collateral! + plan.collateralOut);
    expect(after.pass).toBe(bal.pass! + plan.passOut - plan.mergePairs);
    expect(after.fail).toBe(bal.fail! + plan.failOut - plan.mergePairs);
    expect((after.pass === 0n) || (after.fail === 0n)).toBe(true);
  });

  it('commit_swap (22), execute_swap (23) and cancel_swap (24) under the speed bump', () => {
    newMarket(m78, 2);
    createAtas(trader, trader.publicKey, [m78.passMint, m78.failMint]);
    split(trader, m78, 300n);
    const accounts = (nonce: bigint) => ({
      taker: trader.publicKey, market: m78.market, nonce, takerIn: ata(trader.publicKey, m78.failMint), dest: ata(trader.publicKey, m78.passMint),
      tokenProgram: TP, worldMarket: admin.publicKey,
    });
    const { slot } = svm.clock();
    ok(svm.run(trader, [commitSwapInstruction(accounts(1n), 100n, false, 1n)]), 'commit_swap');
    const order = decodePendingOrder(acct(orderAddress(m78.market, trader.publicKey, 1n)));
    expect([order.nonce, order.amountIn, order.minOut, order.passIn, order.execSlot, order.expireSlot]).toEqual([1n, 100n, 1n, false, slot + 2n, slot + 12n]);
    expect(order.dest.equals(ata(trader.publicKey, m78.passMint))).toBe(true);
    const settle = (actor: PublicKey, nonce: bigint) => ({
      actor, market: m78.market, taker: trader.publicKey, nonce, source: ata(trader.publicKey, m78.failMint),
      dest: ata(trader.publicKey, m78.passMint), tokenProgram: TP, worldMarket: admin.publicKey,
    });
    expect(svm.run(trader, [executeSwapInstruction(settle(trader.publicKey, 1n))]).ok).toBe(false); // before exec_slot
    svm.setClock(slot + 2n, svm.clock().unix);
    const p = pool(m78);
    const q = quoteSwapV2(p.market, p.ext, svm.clock().unix, 100n, false);
    ok(svm.run(trader, [executeSwapInstruction(settle(trader.publicKey, 1n))]), 'execute_swap');
    expect(tokens(ata(trader.publicKey, m78.passMint))).toBe(300n + q.amountOut);
    expect(svm.data(orderAddress(m78.market, trader.publicKey, 1n))).toBeNull();

    ok(svm.run(trader, [commitSwapInstruction(accounts(2n), 50n, false, 1n)]), 'commit_swap 2');
    expect(tokens(ata(trader.publicKey, m78.failMint))).toBe(150n);
    const refused = svm.run(trader, [cancelSwapInstruction(settle(trader.publicKey, 2n))]); // the taker alone cannot cancel in the window
    expect(programError(customErrorOf(refused.rpcErr, refused.logs)!.code)?.name).toBe('OrderNotCancellable');
    ok(svm.run(admin, [cancelSwapInstruction(settle(admin.publicKey, 2n))]), 'cancel_swap by the quoter');
    expect(tokens(ata(trader.publicKey, m78.failMint))).toBe(200n);
  });

  it('begin_lock (32) + legs + record_lock (33): LockEvent decodes from the logs with the measured profit', () => {
    fundUsdc(maker.publicKey, 10_000n * USD);
    ok(svm.run(maker, [approveIx(TP, ata(maker.publicKey, USDC_MINT), trader.publicKey, maker.publicKey, 1n << 63n)]), 'approve');
    const base = ata(trader.publicKey, USDC_MINT);
    const pre = tokens(base);
    const profit = 3_141_592n;
    const opportunity = opportunityHash('at_0123456789abcdef01234567');
    const leg = transferCheckedInstruction(TP, ata(maker.publicKey, USDC_MINT), USDC_MINT, base, trader.publicKey, profit, 6);
    const ixs = buildLockInstructions({
      user: trader.publicKey, baseMint: USDC_MINT, opportunity, notional: 250n * USD, kind: 0, legs: [leg], minBalanceAfter: pre + profit,
    });
    expect(ixs.map((i) => i.data[0])).toEqual([32, 12, 33, 12]);
    const r = ok(svm.run(trader, ixs), 'lock');
    const events = parseLockEvents(r.logs);
    expect(events.length).toBe(1);
    const e = events[0];
    expect(e.user.equals(trader.publicKey)).toBe(true);
    expect(e.baseMint.equals(USDC_MINT)).toBe(true);
    expect([e.profit, e.notional, e.kind, e.kindName]).toEqual([profit, 250n * USD, 0, 'ATOMIC']);
    expect(e.opportunityHex).toBe(bytesToHex(opportunity));
    expect(e.opportunityHex).toBe(sha256Hex(new TextEncoder().encode('at_0123456789abcdef01234567')));
    expect(tokens(base)).toBe(pre + profit);
    const cursor = decodeLockCursor(acct(lockCursorAddress(trader.publicKey)));
    expect([cursor.active, cursor.preBalance, cursor.notional]).toEqual([0, 0n, 0n]);
    expect(cursor.user.equals(trader.publicKey)).toBe(true);
    expect(svm.owner(lockCursorAddress(trader.publicKey))).toBe(PROGRAM_ID.toBase58());
  });

  it('a lock without a balance rise fails with LockNoProfit (6142) and logs no LockEvent', () => {
    const ixs = buildLockInstructions({ user: trader.publicKey, baseMint: USDC_MINT, opportunity: new Uint8Array(32), notional: USD, legs: [] });
    const r = svm.run(trader, ixs);
    expect(r.ok).toBe(false);
    const ce = customErrorOf(r.rpcErr, r.logs)!;
    expect([ce.code, ce.instruction, programError(ce.code)?.name]).toEqual([6142, 1, 'LockNoProfit']);
    expect(parseLockEvents(r.logs)).toEqual([]);
  });

  it('redeem_settled (9) after the decider settles PASS', () => {
    const p = pool(m77);
    svm.setClock(p.market.mintEndSlot, svm.clock().unix);
    // decide_authority (8) is not part of the SDK; built here from tests/src/ix.rs ix_binary_decide_authority
    const decide = new TransactionInstruction({
      programId: PROGRAM_ID, data: Buffer.from([8, 1]),
      keys: [{ pubkey: admin.publicKey, isSigner: true, isWritable: false }, { pubkey: m77.market, isSigner: false, isWritable: true }],
    });
    ok(svm.run(admin, [decide]), 'decide_authority');
    const settled = decodeBinaryMarket(acct(m77.market));
    expect([settled.decision, settled.settled]).toEqual([1, 1]);
    const passBal = tokens(ata(trader.publicKey, m77.passMint));
    const usdcBefore = tokens(ata(trader.publicKey, USDC_MINT));
    ok(svm.run(trader, [redeemSettledInstruction({
      holder: trader.publicKey, market: m77.market, collateralMint: USDC_MINT, redeemedMint: m77.passMint,
      holderOutcome: ata(trader.publicKey, m77.passMint), holderCollateral: ata(trader.publicKey, USDC_MINT), tokenProgram: TP,
    }, passBal)]), 'redeem_settled');
    expect(tokens(ata(trader.publicKey, m77.passMint))).toBe(0n);
    expect(tokens(ata(trader.publicKey, USDC_MINT))).toBe(usdcBefore + passBal * USD);
  });
});
