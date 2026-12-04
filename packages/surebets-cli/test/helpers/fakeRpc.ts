// A JSON-RPC endpoint in a function: `fetch`-compatible, answering from a handler. Used to feed the
// CLI's real web3.js Connection (and its read-only fetch wrapper) with fixture or LiteSVM state.
import { Buffer } from 'buffer';
import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import { readFileSync } from 'node:fs';
import { ACCOUNT_DISCRIMINATOR, ACCOUNT_DISCRIMINATOR_BASE58, SurebetsApiClient } from 'surebets-sdk';
import type { Ctx } from '../../src/context';
import { readOnlyConnection, sendingConnection } from '../../src/rpc';

export type Handler = (method: string, params: any[]) => unknown;

export function rpcServer(handler: Handler): { fetch: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetchImpl = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    const one = (req: any) => {
      calls.push(req.method);
      try {
        return { jsonrpc: '2.0', id: req.id, result: handler(req.method, req.params ?? []) };
      } catch (e) {
        return { jsonrpc: '2.0', id: req.id, error: { code: -32000, message: (e as Error).message } };
      }
    };
    const out = Array.isArray(body) ? body.map(one) : one(body);
    return new Response(JSON.stringify(out), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { fetch: fetchImpl, calls };
}

export interface AccountSource {
  slot: () => number;
  get: (pubkey: string) => { lamports: number; owner: string; data: Uint8Array; executable: boolean } | null;
}

/** Read methods over an account source; extra methods via `more`. */
export function accountHandler(src: AccountSource, more: Record<string, (params: any[]) => unknown> = {}): Handler {
  const info = (k: string, slice?: { offset: number; length: number }) => {
    const a = src.get(k);
    if (!a) return null;
    const d = slice ? a.data.subarray(slice.offset, slice.offset + slice.length) : a.data;
    return { data: [Buffer.from(d).toString('base64'), 'base64'], executable: a.executable, lamports: a.lamports, owner: a.owner, rentEpoch: 0, space: a.data.length };
  };
  return (method, params) => {
    if (more[method]) return more[method](params);
    const ctx = { slot: src.slot() };
    switch (method) {
      case 'getAccountInfo':
        return { context: ctx, value: info(params[0], params[1]?.dataSlice) };
      case 'getMultipleAccounts':
        return { context: ctx, value: (params[0] as string[]).map((k) => info(k, params[1]?.dataSlice)) };
      case 'getSlot':
        return src.slot();
      case 'getLatestBlockhash':
        return { context: ctx, value: { blockhash: new PublicKey(new Uint8Array(32).fill(src.slot() % 251)).toBase58(), lastValidBlockHeight: src.slot() + 150 } };
      case 'getBlockHeight':
        return src.slot();
      default:
        throw new Error(`method not handled by the fake RPC: ${method}`);
    }
  };
}

/** The discriminator bytes behind a base58 memcmp filter (only the SDK's own filters are used). */
function discOf(b58: string): Uint8Array {
  const name = (Object.keys(ACCOUNT_DISCRIMINATOR_BASE58) as Array<keyof typeof ACCOUNT_DISCRIMINATOR_BASE58>).find((n) => ACCOUNT_DISCRIMINATOR_BASE58[n] === b58);
  if (!name) throw new Error(`unexpected memcmp filter ${b58}`);
  return ACCOUNT_DISCRIMINATOR[name];
}

/** Accounts from the SDK's mainnet fixture (test input), served as of its snapshot slot. */
export function mainnetFixture(): AccountSource & { gpa: (program: string, filters: any[]) => unknown } {
  const f = JSON.parse(readFileSync(new URL('../../../surebets-sdk/test/fixtures/mainnet_accounts.json', import.meta.url), 'utf8'));
  const acc = (k: string) => {
    const a = f.accounts[k];
    return a ? { lamports: a.lamports, owner: a.owner, data: new Uint8Array(Buffer.from(a.data, 'base64')), executable: a.executable } : null;
  };
  return {
    slot: () => f.slot,
    get: acc,
    gpa: (program, filters) => Object.keys(f.accounts)
      .map((k) => [k, acc(k)!] as const)
      .filter(([, a]) => a.owner === program)
      .filter(([, a]) => filters.every((flt: any) => ('dataSize' in flt ? a.data.length === flt.dataSize
        : Buffer.from(a.data.subarray(flt.memcmp.offset, flt.memcmp.offset + 8)).equals(Buffer.from(discOf(flt.memcmp.bytes))))))
      .map(([k, a]) => ({ pubkey: k, account: { data: [Buffer.from(a.data).toString('base64'), 'base64'], executable: a.executable, lamports: a.lamports, owner: a.owner, rentEpoch: 0, space: a.data.length } })),
  };
}

export const decodeTx = (b64: string) => VersionedTransaction.deserialize(Buffer.from(b64, 'base64'));
export const pk = (s: string) => new PublicKey(s);

/** A test context: captured output, scripted prompt, injected RPC and API fetch. */
export function testCtx(o: { rpc?: typeof fetch; api?: typeof fetch; tty?: boolean; answer?: string; files?: Record<string, Uint8Array>; now?: number }) {
  const out: string[] = [];
  const err: string[] = [];
  const prompts: string[] = [];
  const ctx: Ctx = {
    env: {},
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    fetch: o.api ?? (async () => new Response('{}', { status: 500 })),
    connection: (url) => readOnlyConnection(url, { fetchImpl: o.rpc, sleep: async () => {} }),
    sendConnection: (url) => sendingConnection(url, { fetchImpl: o.rpc, sleep: async () => {} }),
    api: (baseUrl) => new SurebetsApiClient({ baseUrl, fetch: o.api }),
    now: () => o.now ?? Date.now(),
    stdinIsTTY: o.tty ?? false,
    prompt: async (q) => {
      prompts.push(q);
      return o.answer ?? '';
    },
    readFile: (path) => {
      const f = o.files?.[path];
      if (!f) throw new Error(`ENOENT: ${path}`);
      return f;
    },
  };
  return { ctx, out, err, prompts, text: () => out.join('\n') };
}
