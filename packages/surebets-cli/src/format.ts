// Output helpers. Every string that comes from the API or from chain data is passed through
// `clean` before it reaches the terminal: control characters (escape sequences included) and
// bidirectional overrides are removed, so remote text cannot move the cursor or recolor output.

const CONTROL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g;

export function clean(v: unknown, max = 80): string {
  const s = String(v ?? '').normalize('NFKC').replace(/[\t\n\r\v\f]/g, ' ').replace(CONTROL, '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 3)}...` : s;
}

export const short = (k: { toBase58(): string } | string, n = 4): string => {
  const s = typeof k === 'string' ? k : k.toBase58();
  return s.length > 2 * n + 3 ? `${s.slice(0, n)}..${s.slice(-n)}` : s;
};

/** Plain left-aligned table; numeric-looking columns are right-aligned. */
export function table(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const numeric = headers.map((_, i) => rows.length > 0 && rows.every((r) => /^[-+]?[$]?[\d.,]+%?$|^-$/.test(r[i] ?? '')));
  const line = (cells: string[]) => cells.map((c, i) => (numeric[i] ? c.padStart(widths[i]) : c.padEnd(widths[i]))).join('  ').trimEnd();
  return [line(headers), line(widths.map((w) => '-'.repeat(w))), ...rows.map(line)].join('\n');
}

/** Atoms to a decimal string with `decimals` places (exact, no floats). */
export function formatUnits(atoms: bigint, decimals: number, maxFraction = decimals): string {
  const neg = atoms < 0n;
  const a = neg ? -atoms : atoms;
  const base = 10n ** BigInt(decimals);
  const whole = a / base;
  let frac = (a % base).toString().padStart(decimals, '0').slice(0, maxFraction).replace(/0+$/, '');
  if (decimals === 0) frac = '';
  return `${neg ? '-' : ''}${whole.toLocaleString('en-US')}${frac ? `.${frac}` : ''}`;
}

/** A decimal string to atoms (exact); rejects more fraction digits than `decimals`. */
export function parseUnits(s: string, decimals: number): bigint {
  const t = s.trim().replace(/_/g, '');
  const m = /^(\d+)(?:\.(\d*))?$/.exec(t);
  if (!m) throw new Error(`not a positive decimal amount: ${s}`);
  const frac = m[2] ?? '';
  if (frac.length > decimals) throw new Error(`${s} has more than ${decimals} decimals`);
  return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt((frac + '0'.repeat(decimals)).slice(0, decimals) || '0');
}

export const usd = (v: number | null | undefined, digits = 2): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '-' : `$${v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

export const pct = (v: number | null | undefined, digits = 2): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '-' : `${(v * 100).toFixed(digits)}%`;

export const cents = (c: number | null | undefined): string => (c === null || c === undefined || !Number.isFinite(c) ? '-' : usd(c / 100));

/** Seconds as a short duration ("4m 05s", "3h 12m", "2d 4h"). */
export function duration(seconds: number): string {
  if (!Number.isFinite(seconds)) return '-';
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
  return `${Math.floor(s / 86_400)}d ${Math.floor((s % 86_400) / 3600)}h`;
}

/** JSON with bigints as strings and PublicKeys as base58. */
export function toJson(v: unknown): string {
  return JSON.stringify(v, (_k, x) => {
    if (typeof x === 'bigint') return x.toString();
    if (x && typeof x === 'object' && typeof (x as { toBase58?: unknown }).toBase58 === 'function') return (x as { toBase58(): string }).toBase58();
    if (x instanceof Uint8Array) return Buffer.from(x).toString('hex');
    return x;
  }, 2);
}

/** WAD (1e9) price as "0.6200". */
export const price = (wad: bigint | null): string => (wad === null ? '-' : (Number(wad) / 1e9).toFixed(4));
