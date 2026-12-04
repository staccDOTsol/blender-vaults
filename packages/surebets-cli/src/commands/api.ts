// `feed` and `leaderboard`: surebets.fun API (GET only). Every remote string goes through `clean`.
import type { Period, Surebet, SurebetsResponse } from 'surebets-sdk';
import type { Ctx, GlobalOptions } from '../context';
import { cents, clean, duration, pct, short, table, toJson, usd } from '../format';

export interface FeedOptions {
  limit: number;
  kind?: 'ATOMIC' | 'RACE';
}

function feedRows(r: SurebetsResponse, o: FeedOptions, nowMs: number): string[][] {
  const list = r.surebets.filter((s: Surebet) => !o.kind || s.kind === o.kind).slice(0, o.limit);
  return list.map((s) => [
    clean(s.kind, 6), clean(s.sport, 12), clean(s.event, 40), usd(s.profitUsd), pct(s.roi), usd(s.outlayUsd), String(Array.isArray(s.legs) ? s.legs.length : 0),
    s.settlesAtMs === null ? 'in tx' : duration((s.settlesAtMs - nowMs) / 1000), duration((s.expiresAtMs - nowMs) / 1000), clean(s.id, 28),
  ]);
}

export async function feed(ctx: Ctx, g: GlobalOptions, o: FeedOptions): Promise<number> {
  const r = await ctx.api(g.api).getSurebets();
  if (g.json) {
    ctx.out(toJson(r));
    return 0;
  }
  const now = typeof r.serverNowMs === 'number' ? r.serverNowMs : ctx.now();
  const src = r.sources.map((s) => `${clean(s.source, 10)} ${s.fresh ? 'fresh' : 'stale'} (${s.count}, ${duration((now - s.generatedAtMs) / 1000)} ago)`).join(', ');
  ctx.out(`surebets.fun feed: ${r.stats.open} open, ${r.stats.atomicOpen} atomic; sources: ${src || 'none'}; window ${r.ttlS}s`);
  const rows = feedRows(r, o, now);
  if (!rows.length) {
    const last = r.lastSurebetAtMs ? `last one seen ${duration((now - r.lastSurebetAtMs) / 1000)} ago` : 'none seen yet';
    ctx.out(`No surebets right now (${last}).`);
    return 0;
  }
  ctx.out(table(['KIND', 'SPORT', 'EVENT', 'PROFIT', 'ROI', 'OUTLAY', 'LEGS', 'SETTLES', 'EXPIRES', 'ID'], rows));
  for (const s of r.surebets.filter((x) => !o.kind || x.kind === o.kind).slice(0, o.limit)) {
    const legs = (Array.isArray(s.legs) ? s.legs : []).map((l) => `${clean(l.venue, 16)}: ${clean(l.pick, 30)}${l.odds ? ` @ ${l.odds}` : ''}${l.stakeUsd ? ` ${usd(l.stakeUsd)}` : ''}`);
    ctx.out(`  ${clean(s.id, 28)}  ${legs.join(' | ')}${s.warnings?.length ? `  [${s.warnings.map((w) => clean(w, 40)).join('; ')}]` : ''}`);
  }
  return 0;
}

export async function leaderboard(ctx: Ctx, g: GlobalOptions, o: { period: Period; wallet?: string }): Promise<number> {
  const r = await ctx.api(g.api).getLeaderboard({ period: o.period, wallet: o.wallet });
  if (g.json) {
    ctx.out(toJson(r));
    return 0;
  }
  ctx.out(`SUREBET leaderboard (${clean(r.period, 8)})${r.configured ? '' : ': lock indexing is not configured on the site'}`);
  if (!r.rows.length) ctx.out('No locks recorded for this period.');
  else {
    ctx.out(table(['RANK', 'WALLET', 'LOCKED', 'LOCKS', 'AVG ROI', 'ATOMIC', 'STREAK', 'BEST'], r.rows.map((row) => [
      String(row.rank), short(clean(row.wallet, 44)), cents(row.lockedCents), String(row.locks), pct(row.avgRoi), pct(row.atomicShare, 0),
      `${row.streakDays}d`, cents(row.bestCents),
    ])));
  }
  if (r.me) ctx.out(`you: rank ${r.me.rank ?? '-'} (${clean(r.me.delta?.dir, 6)} ${r.me.delta?.n ?? 0})`);
  return 0;
}
