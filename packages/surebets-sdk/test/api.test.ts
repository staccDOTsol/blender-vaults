// The API client against recorded surebets.fun responses (test/fixtures/api_responses.json) and
// a scripted fetch: URLs, query strings, GET only, error mapping, shape checks.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_API_URL, SurebetsApiClient, SurebetsApiError } from '../src';

const REC = JSON.parse(readFileSync(new URL('./fixtures/api_responses.json', import.meta.url), 'utf8')).responses as Record<string, unknown>;

function scripted(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: Array<{ url: string; method: string }> = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, method: init?.method ?? 'GET' });
    const path = url.replace(DEFAULT_API_URL, '');
    const r = routes[path.split('?')[0]];
    if (!r) return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as typeof fetch;
  return { f, calls };
}

describe('SurebetsApiClient', () => {
  it('reads the recorded responses', async () => {
    const { f, calls } = scripted({
      '/surebets': { body: REC.surebets }, '/config': { body: REC.config }, '/leaderboard': { body: REC.leaderboard },
      '/activity': { body: REC.activity }, '/health': { body: REC.health },
    });
    const api = new SurebetsApiClient({ fetch: f });
    const s = await api.getSurebets();
    expect(Array.isArray(s.surebets)).toBe(true);
    expect(s.ttlS).toBe(60);
    const c = await api.getConfig();
    expect(c.programId).toBe('55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen');
    expect(c.programAllowlist).toContain('55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen');
    const l = await api.getLeaderboard({ period: 'all', wallet: 'abc' });
    expect(l.period).toBe('all');
    await api.getActivity({ limit: 5 });
    expect((await api.getHealth()).ok).toBe(true);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
    expect(calls.map((c) => c.url)).toEqual([
      'https://surebets.fun/api/surebets', 'https://surebets.fun/api/config', 'https://surebets.fun/api/leaderboard?period=all&wallet=abc',
      'https://surebets.fun/api/activity?limit=5', 'https://surebets.fun/api/health',
    ]);
  });

  it('maps HTTP errors and the {"error": code} body', async () => {
    const { f } = scripted({ '/pools': { status: 500, body: REC.pools } });
    const api = new SurebetsApiClient({ fetch: f });
    const e = await api.getPools().catch((x) => x);
    expect(e).toBeInstanceOf(SurebetsApiError);
    expect([e.status, e.code]).toEqual([500, 'internal']);
  });

  it('refuses bodies that are not the expected shape', async () => {
    const { f } = scripted({ '/surebets': { body: { surebets: 'nope' } }, '/config': { body: '<html>' } });
    const api = new SurebetsApiClient({ fetch: f });
    await expect(api.getSurebets()).rejects.toThrow(/surebets/);
    await expect(api.getConfig()).rejects.toThrow(/not JSON/);
  });

  it('honours a custom base URL', async () => {
    const calls: string[] = [];
    const api = new SurebetsApiClient({ baseUrl: 'http://localhost:8787/api/', fetch: (async (u: RequestInfo | URL) => { calls.push(String(u)); return new Response(JSON.stringify(REC.config)); }) as typeof fetch });
    await api.getConfig();
    expect(calls).toEqual(['http://localhost:8787/api/config']);
  });
});
