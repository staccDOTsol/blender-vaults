// Read-only client for the surebets.fun API (GET endpoints only). Response types follow the site's
// data contract (sab2 web/shared/types.ts). The API serves data pushed by the operator's scanners
// and read from chain: treat every string in it as untrusted text.

export const DEFAULT_API_URL = 'https://surebets.fun/api';

export type Kind = 'ATOMIC' | 'RACE';
export type Period = 'today' | 'week' | 'all';
export type FeedSource = 'scanner' | 'atomic';

export interface SurebetLeg {
  venue: string;
  pick: string;
  odds: number | null;
  stakeUsd: number | null;
  url?: string | null;
}

export interface BaseToken {
  mint: string;
  symbol: string;
  decimals: number;
}

export interface Surebet {
  id: string;
  /** sha256(id) as hex: the 32-byte opportunity reference written into LockEvent */
  idHash: string;
  kind: Kind;
  source: FeedSource;
  sport: string;
  event: string;
  live: boolean;
  surface: string;
  profitUsd: number;
  roi: number;
  outlayUsd: number;
  startsAtMs: number | null;
  /** null: paid inside the same transaction */
  settlesAtMs: number | null;
  legs: SurebetLeg[];
  simOk: boolean;
  warnings: string[];
  flags: string[];
  firstSeenMs: number;
  lastSeenMs: number;
  expiresAtMs: number;
  base: BaseToken | null;
}

export interface SourceStatus {
  source: FeedSource;
  generatedAtMs: number;
  fresh: boolean;
  count: number;
}

export interface SurebetsResponse {
  serverNowMs: number;
  ttlS: number;
  sources: SourceStatus[];
  lastSurebetAtMs: number | null;
  stats: { open: number; atomicOpen: number; avgLifeS: number | null; lockedTodayCents: number | null };
  surebets: Surebet[];
}

export interface ConfigResponse {
  lockProgramLive: boolean;
  programId: string | null;
  cluster: 'mainnet-beta';
  programAllowlist: string[];
  maxNetworkFeeLamports: number;
  feedTtlS: number;
  earnLive: boolean;
  earnSlippageBps: number;
}

export type RankDelta = { dir: 'up' | 'down' | 'same' | 'new' | 'none'; n: number };

export interface LeaderRow {
  rank: number;
  wallet: string;
  lockedCents: number;
  locks: number;
  avgRoi: number | null;
  atomicShare: number;
  streakDays: number;
  bestCents: number;
}

export interface LeaderboardResponse {
  configured: boolean;
  period: Period;
  serverNowMs: number;
  rows: LeaderRow[];
  me: { rank: number | null; delta: RankDelta; row: LeaderRow | null } | null;
}

export interface ActivityItem {
  signature: string;
  wallet: string;
  kind: Kind;
  profitCents: number;
  label: string;
  blockTimeMs: number;
}

export interface ActivityResponse {
  configured: boolean;
  serverNowMs: number;
  items: ActivityItem[];
}

export interface HealthResponse {
  ok: boolean;
  problems: string[];
  configured: Record<string, boolean>;
  indexer: Record<string, unknown> | null;
}

export interface MeResponse {
  configured: boolean;
  wallet: string;
  serverNowMs: number;
  level: { level: number; name: string; xp: number; intoLevel: number; perLevel: number };
  streakDays: number;
  lockedTodayCents: number;
  totalLockedCents: number;
  totalLocks: number;
  rankToday: number | null;
  rankTodayDelta: RankDelta;
  badges: Array<{ key: string; name: string; how: string; color: string; earned: boolean }>;
  locks: Array<{ signature: string; kind: Kind; label: string; profitCents: number; notionalCents: number; blockTimeMs: number }>;
}

export type PoolStatus = 'live' | 'halted' | 'closed' | 'settled';

/** One blender_binary v2 pool as the site reads it from chain (token amounts are atoms as strings). */
export interface PoolInfo {
  market: string;
  ext: string;
  marketId: string;
  predicateKind: number;
  oracle: string;
  status: PoolStatus;
  depositable: boolean;
  depositNote: string | null;
  title: string;
  outcome: string | null;
  sport: string | null;
  collateralMint: string;
  collateralSymbol: string | null;
  collateralDecimals: number;
  tokenProgram: string;
  passMint: string;
  failMint: string;
  lpMint: string;
  unitCollateral: string;
  feeBps: number;
  protocolFeeShareBps: number;
  price: number | null;
  reservePass: string;
  reserveFail: string;
  liquidity: string;
  inventoryPass: string;
  inventoryFail: string;
  lpSupply: string;
  tvlUsd: number | null;
  depthUsd: number | null;
  mintEndSlot: string;
  decideEndSlot: string;
  expiryTs: number;
  priceMovedAtMs: number | null;
  lastActivityMs: number | null;
  activityScanned: number;
  consensus: { pFair: number; desks: number; generatedAtMs: number } | null;
  gapPts: number | null;
}

export interface PoolsResponse {
  configured: boolean;
  programId: string;
  serverNowMs: number;
  slot: number | null;
  readAtMs: number | null;
  pools: PoolInfo[];
  skipped: Record<string, number>;
  consensus: { generatedAtMs: number; count: number; fresh: boolean } | null;
}

/** Non-2xx answer or a body that is not the expected JSON shape. */
export class SurebetsApiError extends Error {
  override readonly name = 'SurebetsApiError';
  constructor(message: string, readonly status: number | null, readonly code: string | null) {
    super(message);
  }
}

export interface SurebetsApiOptions {
  /** default https://surebets.fun/api */
  baseUrl?: string;
  /** default globalThis.fetch */
  fetch?: typeof fetch;
  /** per request, default 15000 ms */
  timeoutMs?: number;
}

type Shape = Record<string, 'array' | 'object' | 'boolean' | 'number' | 'string' | 'object|null'>;

function checkShape(body: unknown, shape: Shape, what: string): void {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new SurebetsApiError(`${what}: response is not a JSON object`, null, 'bad_shape');
  const o = body as Record<string, unknown>;
  for (const [k, t] of Object.entries(shape)) {
    const v = o[k];
    const ok = t === 'array' ? Array.isArray(v)
      : t === 'object' ? !!v && typeof v === 'object' && !Array.isArray(v)
        : t === 'object|null' ? v === null || (!!v && typeof v === 'object')
          : typeof v === t;
    if (!ok) throw new SurebetsApiError(`${what}: field "${k}" is not ${t}`, null, 'bad_shape');
  }
}

/** GET-only client of the surebets.fun API. Construct it per use; it holds no global state. */
export class SurebetsApiClient {
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(opts: SurebetsApiOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? DEFAULT_API_URL).replace(/\/+$/, '');
    const f = opts.fetch ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);
    if (!f) throw new Error('no fetch available: pass opts.fetch');
    this.fetchImpl = f;
    this.timeoutMs = opts.timeoutMs ?? 15_000;
  }

  /** GET `path` (relative to the base URL) and parse JSON. */
  async get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T> {
    const qs = query
      ? Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&')
      : '';
    const url = `${this.baseUrl}/${path.replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), this.timeoutMs) : null;
    try {
      const res = await this.fetchImpl(url, { method: 'GET', headers: { accept: 'application/json' }, signal: ctl?.signal });
      const text = await res.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        throw new SurebetsApiError(`GET ${path}: HTTP ${res.status}, body is not JSON`, res.status, 'not_json');
      }
      if (!res.ok) {
        const code = body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string' ? (body as { error: string }).error : null;
        throw new SurebetsApiError(`GET ${path}: HTTP ${res.status}${code ? ` (${code})` : ''}`, res.status, code);
      }
      return body as T;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Live surebets (sets still inside their validity window). */
  async getSurebets(): Promise<SurebetsResponse> {
    const b = await this.get<SurebetsResponse>('surebets');
    checkShape(b, { serverNowMs: 'number', surebets: 'array', sources: 'array', stats: 'object' }, 'surebets');
    return b;
  }

  async getConfig(): Promise<ConfigResponse> {
    const b = await this.get<ConfigResponse>('config');
    checkShape(b, { lockProgramLive: 'boolean', programAllowlist: 'array' }, 'config');
    return b;
  }

  async getLeaderboard(opts: { period?: Period; wallet?: string } = {}): Promise<LeaderboardResponse> {
    const b = await this.get<LeaderboardResponse>('leaderboard', { period: opts.period ?? 'today', wallet: opts.wallet });
    checkShape(b, { rows: 'array', period: 'string', serverNowMs: 'number' }, 'leaderboard');
    return b;
  }

  async getActivity(opts: { limit?: number } = {}): Promise<ActivityResponse> {
    const b = await this.get<ActivityResponse>('activity', { limit: opts.limit });
    checkShape(b, { items: 'array', serverNowMs: 'number' }, 'activity');
    return b;
  }

  async getMe(wallet: string): Promise<MeResponse> {
    const b = await this.get<MeResponse>('me', { wallet });
    checkShape(b, { wallet: 'string', locks: 'array' }, 'me');
    return b;
  }

  async getPools(): Promise<PoolsResponse> {
    const b = await this.get<PoolsResponse>('pools');
    checkShape(b, { pools: 'array', programId: 'string' }, 'pools');
    return b;
  }

  async getHealth(): Promise<HealthResponse> {
    const b = await this.get<HealthResponse>('health');
    checkShape(b, { ok: 'boolean', problems: 'array' }, 'health');
    return b;
  }
}
