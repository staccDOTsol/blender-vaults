// Formatting, sanitizing, amount parsing and the read-only RPC fetch (allowlist, backoff).
import { describe, expect, it } from 'vitest';
import { clean, duration, formatUnits, parseUnits, table, toJson } from '../src/format';
import { RpcMethodRefused, displayUrl, rpcFetch } from '../src/rpc';

describe('format', () => {
  it('clean removes control characters, escape sequences and bidi overrides', () => {
    expect(clean('\u001b[2J\u001b[31mRed\u001b[0m team‮ evil\u0007')).toBe('[2J[31mRed[0m team evil');
    expect(clean('a\n\tb\r\nc')).toBe('a b c');
    expect(clean('x'.repeat(100), 10)).toBe('xxxxxxx...');
    expect(clean(null)).toBe('');
  });

  it('parseUnits and formatUnits are exact', () => {
    expect(parseUnits('12.5', 6)).toBe(12_500_000n);
    expect(parseUnits('0.000001', 6)).toBe(1n);
    expect(parseUnits('1_000', 0)).toBe(1000n);
    expect(() => parseUnits('0.0000001', 6)).toThrow(/decimals/);
    expect(() => parseUnits('-1', 6)).toThrow();
    expect(() => parseUnits('1e6', 6)).toThrow();
    expect(formatUnits(12_500_000n, 6)).toBe('12.5');
    expect(formatUnits(1_234_567_890_000n, 6)).toBe('1,234,567.89');
    expect(formatUnits(42n, 0)).toBe('42');
  });

  it('table aligns numbers right, text left', () => {
    expect(table(['A', 'NUM'], [['x', '1'], ['yy', '100']])).toBe('A   NUM\n--  ---\nx     1\nyy  100');
  });

  it('duration and toJson', () => {
    expect([duration(5), duration(65), duration(3_700), duration(90_000)]).toEqual(['5s', '1m 05s', '1h 01m', '1d 1h']);
    expect(JSON.parse(toJson({ a: 1n, b: new Uint8Array([1, 255]) }))).toEqual({ a: '1', b: '01ff' });
  });
});

describe('read-only RPC fetch', () => {
  const ok = () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: 1 }), { status: 200 });
  const body = (method: string) => ({ method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: [] }) });

  it('refuses sendTransaction (single and batched) unless sending is allowed', async () => {
    let calls = 0;
    const f = rpcFetch({ fetchImpl: (async () => { calls++; return ok(); }) as typeof fetch });
    await expect(f('http://rpc', body('sendTransaction'))).rejects.toBeInstanceOf(RpcMethodRefused);
    const batch = { method: 'POST', body: JSON.stringify([{ method: 'getSlot' }, { method: 'sendTransaction' }]) };
    await expect(f('http://rpc', batch)).rejects.toThrow(/sendTransaction refused/);
    await expect(f('http://rpc', body('requestAirdrop'))).rejects.toThrow(/refused/);
    expect(calls).toBe(0);
    expect((await f('http://rpc', body('getAccountInfo'))).status).toBe(200);
    const s = rpcFetch({ allowSend: true, fetchImpl: (async () => ok()) as typeof fetch });
    expect((await s('http://rpc', body('sendTransaction'))).status).toBe(200);
  });

  it('backs off on 429 (Retry-After honoured, exponential otherwise) and gives up after maxRetries', async () => {
    const waits: number[] = [];
    let n = 0;
    const f = rpcFetch({
      baseDelayMs: 100, sleep: async (ms) => { waits.push(ms); },
      fetchImpl: (async () => {
        n++;
        if (n === 1) return new Response('', { status: 429, headers: { 'retry-after': '2' } });
        if (n <= 3) return new Response('', { status: 429 });
        return ok();
      }) as typeof fetch,
    });
    expect((await f('http://rpc', body('getSlot'))).status).toBe(200);
    expect(n).toBe(4);
    expect(waits[0]).toBe(2_000);
    expect(waits[1] >= 200 && waits[1] < 300).toBe(true);
    expect(waits[2] >= 400 && waits[2] < 500).toBe(true);
    let m = 0;
    const g = rpcFetch({ maxRetries: 2, sleep: async () => {}, fetchImpl: (async () => { m++; return new Response('', { status: 429 }); }) as typeof fetch });
    expect((await g('http://rpc', body('getSlot'))).status).toBe(429);
    expect(m).toBe(3);
  });

  it('displayUrl hides API keys in paths and queries', () => {
    expect(displayUrl('https://api.mainnet-beta.solana.com')).toBe('https://api.mainnet-beta.solana.com');
    expect(displayUrl('https://mainnet.helius-rpc.com/?api-key=SECRET')).toBe('https://mainnet.helius-rpc.com/...');
    expect(displayUrl('https://x.quiknode.pro/SECRET/')).toBe('https://x.quiknode.pro/...');
  });
});
