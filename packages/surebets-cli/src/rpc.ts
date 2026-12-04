// JSON-RPC access for the CLI. The default connection is read-only: its fetch refuses any method
// that is not on READ_METHODS, so nothing built on it can send a transaction. Only the send path
// (send.ts, after --keypair, --send and a typed confirmation) creates a connection that may call
// sendTransaction. Both retry HTTP 429 and 503 with exponential backoff (Retry-After honoured).
import { Connection } from '@solana/web3.js';

export const DEFAULT_RPC_URL = 'https://api.mainnet-beta.solana.com';

export const READ_METHODS: ReadonlySet<string> = new Set([
  'getAccountInfo', 'getMultipleAccounts', 'getProgramAccounts', 'getSlot', 'getLatestBlockhash', 'simulateTransaction', 'getBalance',
  'getMinimumBalanceForRentExemption', 'getBlockTime', 'getBlockHeight', 'getEpochInfo', 'getSignatureStatuses', 'getVersion',
  'getGenesisHash', 'getFeeForMessage', 'getRecentPrioritizationFees', 'getTokenAccountBalance',
]);
export const SEND_METHODS: ReadonlySet<string> = new Set(['sendTransaction']);

export class RpcMethodRefused extends Error {
  override readonly name = 'RpcMethodRefused';
}

export interface RpcFetchOptions {
  allowSend?: boolean;
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
}

function methodsOf(body: unknown): string[] {
  if (typeof body !== 'string') return [];
  try {
    const j = JSON.parse(body) as unknown;
    const list = Array.isArray(j) ? j : [j];
    return list.map((x) => (x && typeof x === 'object' ? String((x as { method?: unknown }).method) : 'invalid'));
  } catch {
    return ['invalid'];
  }
}

/** A fetch for web3.js `Connection`: method allowlist plus backoff on 429/503. */
export function rpcFetch(o: RpcFetchOptions = {}): typeof fetch {
  const f = o.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const maxRetries = o.maxRetries ?? 6;
  const base = o.baseDelayMs ?? 500;
  const cap = o.maxDelayMs ?? 30_000;
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    for (const m of methodsOf(init?.body)) {
      if (!READ_METHODS.has(m) && !(o.allowSend && SEND_METHODS.has(m))) throw new RpcMethodRefused(`RPC method ${m} refused: this connection is read-only`);
    }
    for (let attempt = 0; ; attempt++) {
      const res = await f(input, init);
      if ((res.status !== 429 && res.status !== 503) || attempt >= maxRetries) return res;
      const retryAfter = Number(res.headers.get('retry-after'));
      const wait = Math.min(cap, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : base * 2 ** attempt + Math.floor(Math.random() * base));
      o.log?.(`RPC HTTP ${res.status}, retrying in ${wait} ms (${attempt + 1}/${maxRetries})`);
      await sleep(wait);
    }
  }) as typeof fetch;
}

export function rpcUrlFrom(flag: string | undefined, env: Record<string, string | undefined>): string {
  return flag || env.SOLANA_RPC_URL || DEFAULT_RPC_URL;
}

export function readOnlyConnection(url: string, o: Omit<RpcFetchOptions, 'allowSend'> = {}): Connection {
  return new Connection(url, { commitment: 'confirmed', fetch: rpcFetch({ ...o, allowSend: false }), disableRetryOnRateLimit: true });
}

export function sendingConnection(url: string, o: Omit<RpcFetchOptions, 'allowSend'> = {}): Connection {
  return new Connection(url, { commitment: 'confirmed', fetch: rpcFetch({ ...o, allowSend: true }), disableRetryOnRateLimit: true });
}

/** URL without query string or credentials, for display. */
export function displayUrl(url: string): string {
  try {
    const u = new URL(url);
    // providers put API keys in the path or the query: show the host only
    return `${u.protocol}//${u.host}${u.pathname !== '/' || u.search ? '/...' : ''}`;
  } catch {
    return '(invalid url)';
  }
}
