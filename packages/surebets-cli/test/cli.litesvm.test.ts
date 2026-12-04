// `earn deposit|withdraw` and `lock` through the real CLI against a fake JSON-RPC endpoint backed
// by LiteSVM running the deployed blender_binary bytes (sha256 = PROGRAM_RELEASE). Covers
// simulation output, the refusals of the send path, and one confirmed send. Every key is a fresh
// in-memory test keypair; the keypair "file" lives in the test context, not on disk.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Keypair, PublicKey, type TransactionInstruction } from '@solana/web3.js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  PROGRAM_ID, PROGRAM_RELEASE, TOKEN_PROGRAM_ID, USDC_MINT, associatedTokenAddress, createAssociatedTokenAccountIdempotentInstruction,
  decodeMint, decodeTokenAccount, initBinaryMarketInstruction, initMarketExtInstruction, marketAddresses, parseLockEvents, plainMarketExtParams,
  seedAmmV2Instruction, sha256Hex, splitMintInstruction, transferCheckedInstruction,
} from 'surebets-sdk';
import { run } from '../src/main';
import { accountHandler, decodeTx, rpcServer, testCtx } from './helpers/fakeRpc';

const HERE = dirname(fileURLToPath(import.meta.url));
const SDK = join(HERE, '..', '..', 'surebets-sdk');
const SO = [process.env.BLENDER_BINARY_SO, join(SDK, '.cache', 'blender_binary.so'), join(SDK, '..', '..', 'target', 'deploy', 'blender_binary.so')]
  .filter((p): p is string => !!p)
  .find((p) => existsSync(p) && sha256Hex(readFileSync(p)) === PROGRAM_RELEASE.sha256) ?? null;
const HAVE_LITESVM = existsSync(join(SDK, 'node_modules', 'litesvm'));

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = '';
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b) break;
    s = `1${s}`;
  }
  return s;
}

describe.skipIf(!SO || !HAVE_LITESVM)('CLI transactions on the deployed program bytes (LiteSVM behind a fake RPC)', () => {
  const USD = 1_000_000n;
  const TP = TOKEN_PROGRAM_ID;
  const admin = Keypair.generate();
  const user = Keypair.generate();
  const maker = Keypair.generate();
  const m = marketAddresses(91n);
  let svm: any;
  let server: ReturnType<typeof rpcServer>;
  const sent: string[] = [];
  const ata = (o: PublicKey, mint: PublicKey) => associatedTokenAddress(o, mint, TP);
  const ok = (r: { ok: boolean; err: unknown; logs: string[] }, what: string) => {
    if (!r.ok) throw new Error(`${what}: ${String(r.err)}\n${r.logs.join('\n')}`);
  };
  const tokens = (k: PublicKey) => decodeTokenAccount(svm.data(k)).amount;
  const runAs = (k: Keypair, ixs: TransactionInstruction[], what: string) => ok(svm.run(k, ixs), what);
  const keyFile = (k: Keypair) => new TextEncoder().encode(JSON.stringify(Array.from(k.secretKey)));

  beforeAll(async () => {
    const { Svm } = await import('../../surebets-sdk/test/helpers/svm');
    const { mintImage, mintToIx, approveIx } = await import('../../surebets-sdk/test/helpers/token');
    svm = new Svm(PROGRAM_ID, readFileSync(SO!));
    svm.setClock(5_000n, 1_700_000_000n);
    for (const k of [admin, user, maker]) svm.airdrop(k.publicKey, 20_000_000_000n);
    svm.setAccount(USDC_MINT, { lamports: 1_461_600n, data: mintImage(admin.publicKey, 6), owner: TP });
    const fund = (o: PublicKey, amount: bigint) => {
      runAs(admin, [createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, o, USDC_MINT, TP)], 'usdc ata');
      runAs(admin, [mintToIx(TP, USDC_MINT, ata(o, USDC_MINT), admin.publicKey, amount)], 'mint usdc');
    };
    fund(admin.publicKey, 100_000n * USD);
    fund(user.publicKey, 1_000n * USD);
    fund(maker.publicKey, 1_000n * USD);
    runAs(maker, [approveIx(TP, ata(maker.publicKey, USDC_MINT), user.publicKey, maker.publicKey, 1n << 60n)], 'approve');
    runAs(admin, [initBinaryMarketInstruction({
      creator: admin.publicKey, decider: admin.publicKey, oracleAccount: admin.publicKey, collateralMint: USDC_MINT, tokenProgram: TP, marketId: 91n,
      predicateKind: 3, ammCurve: 2, unitCollateral: USD, mintEndSlot: 50_000n, decideEndSlot: 60_000n, expiryTs: 1_700_086_400n, ammFeeBps: 50,
    })], 'init');
    runAs(admin, [initMarketExtInstruction({ creator: admin.publicKey, market: m.market, tokenProgram: TP }, plainMarketExtParams(admin.publicKey))], 'ext');
    runAs(admin, [m.passMint, m.failMint, m.lpMint].map((mint) => createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, admin.publicKey, mint, TP)), 'atas');
    runAs(admin, [splitMintInstruction({
      user: admin.publicKey, market: m.market, collateralMint: USDC_MINT, userCollateral: ata(admin.publicKey, USDC_MINT), userPass: ata(admin.publicKey, m.passMint),
      userFail: ata(admin.publicKey, m.failMint), tokenProgram: TP,
    }, 5_000n)], 'split');
    runAs(admin, [seedAmmV2Instruction({
      owner: admin.publicKey, market: m.market, ownerPass: ata(admin.publicKey, m.passMint), ownerFail: ata(admin.publicKey, m.failMint),
      ownerLp: ata(admin.publicKey, m.lpMint), tokenProgram: TP,
    }, 5_000n, 4_000)], 'seed');

    const source = {
      slot: () => Number(svm.clock().slot),
      get: (k: string) => {
        const key = new PublicKey(k);
        const d = svm.data(key);
        return d ? { lamports: 1_000_000_000, owner: svm.owner(key)!, data: d, executable: false } : null;
      },
    };
    server = rpcServer(accountHandler(source, {
      simulateTransaction: (p) => {
        const r = svm.execute(decodeTx(p[0]), { sigverify: !!p[1]?.sigVerify, simulate: true });
        return { context: { slot: source.slot() }, value: { err: r.ok ? null : r.rpcErr, logs: r.logs, accounts: null, unitsConsumed: Number(r.cu), returnData: null } };
      },
      sendTransaction: (p) => {
        const tx = decodeTx(p[0]);
        const r = svm.execute(tx, { sigverify: true, simulate: false });
        if (!r.ok) throw new Error(`transaction failed: ${String(r.err)}`);
        const sig = b58(tx.signatures[0]);
        sent.push(sig);
        return sig;
      },
      getSignatureStatuses: (p) => ({
        context: { slot: source.slot() },
        value: (p[0] as string[]).map((s) => (sent.includes(s) ? { slot: source.slot(), confirmations: null, err: null, confirmationStatus: 'confirmed' } : null)),
      }),
    }));
  });

  const args = (...a: string[]) => [...a, '--rpc', 'http://fake-rpc'];

  it('earn deposit: builds, simulates OK and prints the unsigned transaction', async () => {
    const t = testCtx({ rpc: server.fetch });
    expect(await run(args('earn', 'deposit', '91', '--owner', user.publicKey.toBase58(), '--amount', '100.5'), t.ctx)).toBe(0);
    const out = t.text();
    expect(out).toMatch(/split 100 pairs for 100 USDC, deposit for \d+ LP shares/);
    expect(out).toMatch(/simulation \(http:\/\/fake-rpc, slot 5000, sigVerify false\): OK, \d+ CU/);
    expect(out).toMatch(/blender_binary\.split_mint[\s\S]*blender_binary\.deposit_liquidity/);
    expect(out).toMatch(/Not sent\./);
    const b64 = t.out[t.out.findIndex((l) => l.startsWith('unsigned transaction')) + 1];
    const tx = decodeTx(b64);
    expect(tx.message.staticAccountKeys[0].equals(user.publicKey)).toBe(true);
    expect(tx.signatures[0].every((b) => b === 0)).toBe(true);
    expect(sent.length).toBe(0);
    expect(server.calls.includes('sendTransaction')).toBe(false);
  });

  it('the send path refuses without a terminal, aborts on a wrong word, and never touches sendTransaction', async () => {
    const files = { '/keys/user.json': keyFile(user), '/keys/other.json': keyFile(Keypair.generate()) };
    let t = testCtx({ rpc: server.fetch, files, tty: false });
    expect(await run(args('earn', 'deposit', '91', '--owner', user.publicKey.toBase58(), '--amount', '1', '--keypair', '/keys/user.json', '--send'), t.ctx)).toBe(1);
    expect(t.err.join('\n')).toMatch(/needs an interactive terminal/);
    t = testCtx({ rpc: server.fetch, files, tty: true, answer: 'yes' });
    expect(await run(args('earn', 'deposit', '91', '--owner', user.publicKey.toBase58(), '--amount', '1', '--keypair', '/keys/user.json', '--send'), t.ctx)).toBe(1);
    expect(t.prompts[0]).toMatch(/Type "send" to sign and send/);
    expect(t.err.join('\n')).toMatch(/Aborted\. Nothing was signed or sent\./);
    t = testCtx({ rpc: server.fetch, files, tty: true, answer: 'send' });
    expect(await run(args('earn', 'deposit', '91', '--owner', user.publicKey.toBase58(), '--amount', '1', '--keypair', '/keys/other.json', '--send'), t.ctx)).toBe(1);
    expect(t.err.join('\n')).toMatch(/is not the owner/);
    expect(server.calls.includes('sendTransaction')).toBe(false);
    expect(sent.length).toBe(0);
  });

  it('a typed "send" signs, re-simulates with sigVerify, sends and confirms', async () => {
    const before = svm.data(ata(user.publicKey, m.lpMint));
    expect(before).toBeNull();
    const t = testCtx({ rpc: server.fetch, files: { '/keys/user.json': keyFile(user) }, tty: true, answer: 'send' });
    expect(await run(args('earn', 'deposit', '91', '--owner', user.publicKey.toBase58(), '--atoms', '25000000', '--keypair', '/keys/user.json', '--send'), t.ctx)).toBe(0);
    expect(sent.length).toBe(1);
    expect(t.text()).toMatch(new RegExp(`confirmed: ${sent[0]}`));
    expect(t.err.join('\n')).toMatch(/signer and fee payer: /);
    expect(tokens(ata(user.publicKey, m.lpMint)) > 0n).toBe(true);
    expect(tokens(ata(user.publicKey, USDC_MINT))).toBe(1_000n * USD - 25n * USD);
    expect(t.err.join('\n')).not.toMatch(/secret|\[\d+,\d+/i);
  });

  it('earn withdraw --all simulates the full exit', async () => {
    const t = testCtx({ rpc: server.fetch });
    expect(await run(args('earn', 'withdraw', m.market.toBase58(), '--owner', user.publicKey.toBase58(), '--all', '--json'), t.ctx)).toBe(0);
    const j = JSON.parse(t.text());
    expect(j.simulation.ok).toBe(true);
    expect(BigInt(j.plan.shares)).toBe(tokens(ata(user.publicKey, m.lpMint)));
    expect(BigInt(j.plan.mergePairs) > 0n).toBe(true);
    expect(decodeMint(svm.data(m.lpMint)).supply > 5_000n).toBe(true);
  });

  it('lock with a legs file: the simulated logs carry the LockEvent the indexer will read', async () => {
    const leg = transferCheckedInstruction(TP, ata(maker.publicKey, USDC_MINT), USDC_MINT, ata(user.publicKey, USDC_MINT), user.publicKey, 2_500_000n, 6);
    const legs = { instructions: [{ programId: leg.programId.toBase58(), keys: leg.keys.map((k) => ({ pubkey: k.pubkey.toBase58(), isSigner: k.isSigner, isWritable: k.isWritable })), data: Buffer.from(leg.data).toString('base64') }] };
    const files = { '/tmp/legs.json': new TextEncoder().encode(JSON.stringify(legs)) };
    const t = testCtx({ rpc: server.fetch, files });
    expect(await run(args('lock', '--owner', user.publicKey.toBase58(), '--surebet-id', 'at_cli_test', '--notional', '50', '--legs', '/tmp/legs.json', '--min-profit', '2.5', '--json'), t.ctx)).toBe(0);
    const j = JSON.parse(t.text());
    expect(j.simulation.ok).toBe(true);
    const events = parseLockEvents(j.simulation.logs);
    expect(events.length).toBe(1);
    expect([events[0].profit, events[0].notional, events[0].kindName]).toEqual([2_500_000n, 50n * USD, 'ATOMIC']);
    expect(events[0].opportunityHex).toBe(sha256Hex(new TextEncoder().encode('at_cli_test')));
    const tooMuch = testCtx({ rpc: server.fetch, files });
    expect(await run(args('lock', '--owner', user.publicKey.toBase58(), '--surebet-id', 'x', '--notional', '50', '--legs', '/tmp/legs.json', '--min-profit', '2.500001'), tooMuch.ctx)).toBe(1);
    expect(tooMuch.text()).toMatch(/simulation .*: FAILED/);
  });

  it('lock without legs fails in simulation with LockNoProfit and says why', async () => {
    const t = testCtx({ rpc: server.fetch });
    expect(await run(args('lock', '--owner', user.publicKey.toBase58(), '--opportunity', 'ab'.repeat(32), '--notional', '1', '--kind', 'race'), t.ctx)).toBe(1);
    expect(t.text()).toMatch(/program error 6142 LockNoProfit at instruction 2/);
    const bad = testCtx({ rpc: server.fetch, files: { l: new TextEncoder().encode(JSON.stringify([{ programId: TP.toBase58(), keys: [{ pubkey: maker.publicKey.toBase58(), isSigner: true }], data: '' }])) } });
    expect(await run(args('lock', '--owner', user.publicKey.toBase58(), '--surebet-id', 'x', '--notional', '1', '--legs', 'l'), bad.ctx)).toBe(1);
    expect(bad.err.join('\n')).toMatch(/only signer/);
  });
});
