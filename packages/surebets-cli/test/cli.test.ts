// Commands through `run()` with the real web3.js Connection and read-only fetch wrapper, fed by a
// fake JSON-RPC endpoint (mainnet fixture accounts) and recorded API responses.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { run } from '../src/main';
import { accountHandler, mainnetFixture, rpcServer, testCtx } from './helpers/fakeRpc';

const REC = JSON.parse(readFileSync(new URL('../../surebets-sdk/test/fixtures/api_responses.json', import.meta.url), 'utf8')).responses;

function api(routes: Record<string, unknown>): typeof fetch {
  return (async (u: RequestInfo | URL, init?: RequestInit) => {
    expect(init?.method ?? 'GET').toBe('GET');
    const path = new URL(String(u)).pathname.replace('/api/', '');
    return routes[path] ? new Response(JSON.stringify(routes[path])) : new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
  }) as typeof fetch;
}

describe('usage', () => {
  it('help, version and usage errors', async () => {
    let t = testCtx({});
    expect(await run([], t.ctx)).toBe(2);
    expect(t.text()).toMatch(/Usage: surebets <command>/);
    t = testCtx({});
    expect(await run(['--version'], t.ctx)).toBe(0);
    expect(t.text()).toBe('0.1.0');
    t = testCtx({});
    expect(await run(['nope'], t.ctx)).toBe(2);
    expect(await run(['feed', '--bogus'], t.ctx)).toBe(2);
    expect(await run(['earn', 'stake'], t.ctx)).toBe(2);
    expect(await run(['leaderboard', '--period', 'year'], t.ctx)).toBe(2);
    expect(await run(['earn', 'deposit', '1', '--owner', PublicKey.default.toBase58(), '--amount', '1', '--send'], t.ctx)).toBe(1);
    expect(t.err.join('\n')).toMatch(/--send needs --keypair/);
  });
});

describe('feed and leaderboard (API)', () => {
  it('empty feed says so', async () => {
    const t = testCtx({ api: api({ surebets: REC.surebets }) });
    expect(await run(['feed'], t.ctx)).toBe(0);
    expect(t.text()).toMatch(/No surebets right now \(last one seen/);
  });

  it('renders rows and strips terminal escapes from remote text (synthetic test input)', async () => {
    const now = 1_796_416_018_187;
    const body = {
      ...REC.surebets, serverNowMs: now, stats: { open: 1, atomicOpen: 1, avgLifeS: 30, lockedTodayCents: 0 },
      surebets: [{
        id: 'at_synthetic0000000000000000', idHash: '00'.repeat(32), kind: 'ATOMIC', source: 'atomic', sport: 'soccer', event: 'Home v Away\u001b[2J\u001b]0;pwn\u0007',
        live: false, surface: 'x', profitUsd: 1.25, roi: 0.0125, outlayUsd: 100, startsAtMs: null, settlesAtMs: null,
        legs: [{ venue: 'World', pick: 'Home‮', odds: 2.1, stakeUsd: 50 }], simOk: true, warnings: [], flags: [], firstSeenMs: now - 5_000,
        lastSeenMs: now, expiresAtMs: now + 20_000, base: null,
      }],
    };
    const t = testCtx({ api: api({ surebets: body }) });
    expect(await run(['feed'], t.ctx)).toBe(0);
    const out = t.text();
    expect(out).toMatch(/ATOMIC\s+soccer\s+Home v Away\[2J\]0;pwn\s+\$1\.25\s+1\.25%\s+\$100\.00\s+1\s+in tx\s+20s/);
    expect(out).not.toMatch(/[\u0000-\u0008\u001b\u007f‮]/);
    const j = testCtx({ api: api({ surebets: body }) });
    expect(await run(['feed', '--json'], j.ctx)).toBe(0);
    expect(JSON.parse(j.text()).surebets[0].id).toBe('at_synthetic0000000000000000');
  });

  it('leaderboard table (synthetic rows)', async () => {
    const lb = { ...REC.leaderboard, rows: [{ rank: 1, wallet: '331nEBz4i3XjyaUHVyHnpw9xBoW7D6P1qMPnUPd76Mth', lockedCents: 12_345, locks: 3, avgRoi: 0.012, atomicShare: 1, streakDays: 2, bestCents: 9_000 }] };
    const t = testCtx({ api: api({ leaderboard: lb }) });
    expect(await run(['leaderboard', '--period', 'all'], t.ctx)).toBe(0);
    expect(t.text()).toMatch(/1\s+331n\.\.6Mth\s+\$123\.45\s+3\s+1\.20%\s+100%\s+2d\s+\$90\.00/);
  });
});

describe('chain commands on mainnet fixture accounts', () => {
  const fx = mainnetFixture();
  const server = () => rpcServer(accountHandler(fx, { getProgramAccounts: (p) => fx.gpa(p[0], p[1].filters) }));

  it('markets lists market 1 with price, depth and status', async () => {
    const s = server();
    const t = testCtx({ rpc: s.fetch, now: 1_796_416_000_000 });
    expect(await run(['markets', '--rpc', 'http://fake'], t.ctx)).toBe(0);
    expect(t.text()).toMatch(/ 1\s+HnmD\.\.sdDJ\s+v1\s+funding_regime\s+closed\s+0\.5000\s+2\/2\s+2\s+30bp\s+\$1\.00 USDC/);
    expect(s.calls.filter((c) => c === 'getProgramAccounts').length).toBe(2);
    const j = testCtx({ rpc: server().fetch });
    expect(await run(['markets', '--json', '--rpc', 'http://fake'], j.ctx)).toBe(0);
    const parsed = JSON.parse(j.text());
    expect(parsed.markets[0].marketId).toBe('1');
    expect(parsed.markets[0].priceWad).toBe('500000000');
  });

  it('pool by id and by address', async () => {
    for (const arg of ['1', 'HnmDxSe9Bmn1cw6LkEhPa46w3avycMMVxjRVjLqCsdDJ']) {
      const t = testCtx({ rpc: server().fetch });
      expect(await run(['pool', arg, '--rpc', 'http://fake', '--sizes', '1,2'], t.ctx)).toBe(0);
      expect(t.text()).toMatch(/version\s+v1 \(no MarketExt/);
      expect(t.text()).toMatch(/collateral\s+EPjF\S+ \(USDC, 6 decimals\), 1 USDC per complete pair/);
    }
  });

  it('earn on a v1 market fails cleanly', async () => {
    const t = testCtx({ rpc: server().fetch });
    expect(await run(['earn', 'deposit', '1', '--owner', '331nEBz4i3XjyaUHVyHnpw9xBoW7D6P1qMPnUPd76Mth', '--amount', '1', '--rpc', 'http://fake'], t.ctx)).toBe(1);
    expect(t.err.join('\n')).toMatch(/no MarketExt/);
  });
});

describe('verify-program', () => {
  const elf = Uint8Array.from({ length: 4096 }, (_, i) => (i * 31 + 7) & 0xff);
  const pdKey = new PublicKey(new Uint8Array(32).fill(0x42));
  function chain(body: Uint8Array) {
    const program = new Uint8Array(36);
    program.set([2, 0, 0, 0]);
    program.set(pdKey.toBytes(), 4);
    const pd = new Uint8Array(45 + body.length);
    pd.set([3, 0, 0, 0]);
    pd.set([0xcc, 0x07, 0x76, 0x1c, 0, 0, 0, 0], 4);
    pd[12] = 1;
    pd.set(new Uint8Array(32).fill(9), 13);
    pd.set(body, 45);
    const loader = 'BPFLoaderUpgradeab1e11111111111111111111111';
    const accounts: Record<string, { lamports: number; owner: string; data: Uint8Array; executable: boolean }> = {
      '55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen': { lamports: 1, owner: loader, data: program, executable: true },
      [pdKey.toBase58()]: { lamports: 1, owner: loader, data: pd, executable: false },
    };
    return rpcServer(accountHandler({ slot: () => 1, get: (k) => accounts[k] ?? null })).fetch;
  }
  const sha = createHash('sha256').update(elf).digest('hex');

  it('MATCH against --file and --sha256, MISMATCH (exit 1) otherwise', async () => {
    const padded = new Uint8Array(elf.length + 100);
    padded.set(elf);
    let t = testCtx({ rpc: chain(padded), files: { '/build/blender_binary.so': elf } });
    expect(await run(['verify-program', '--file', '/build/blender_binary.so', '--rpc', 'http://fake'], t.ctx)).toBe(0);
    expect(t.text()).toMatch(/MATCH: the deployed program is byte-identical/);
    expect(t.text()).toMatch(new RegExp(`sha256 on chain\\s+${sha}`));
    expect(t.text()).toMatch(/last deploy slot\s+477497292/);
    t = testCtx({ rpc: chain(padded) });
    expect(await run(['verify-program', '--sha256', sha, '--length', String(elf.length), '--json', '--rpc', 'http://fake'], t.ctx)).toBe(0);
    expect(JSON.parse(t.text()).match).toBe(true);
    t = testCtx({ rpc: chain(padded) });
    expect(await run(['verify-program', '--rpc', 'http://fake'], t.ctx)).toBe(1);
    expect(t.text()).toMatch(/MISMATCH/);
    const tampered = padded.slice();
    tampered[10] ^= 1;
    t = testCtx({ rpc: chain(tampered), files: { f: elf } });
    expect(await run(['verify-program', '--file', 'f', '--rpc', 'http://fake'], t.ctx)).toBe(1);
  });
});
