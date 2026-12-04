// Little-endian integer codecs with range checks (the program takes u8/u16/u64/i64; a value out
// of range throws here instead of wrapping), plus hex helpers.
import { PublicKey } from '@solana/web3.js';

export type Address = PublicKey | string;

export const toPublicKey = (a: Address): PublicKey => (typeof a === 'string' ? new PublicKey(a) : a);

const U64_MAX = (1n << 64n) - 1n;
const I64_MIN = -(1n << 63n);
const I64_MAX = (1n << 63n) - 1n;

export type IntLike = bigint | number | string;

/** bigint from a bigint, a safe integer or a decimal string. */
export function toBigInt(v: IntLike, what = 'value'): bigint {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new RangeError(`${what} must be a safe integer, got ${v}`);
    return BigInt(v);
  }
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return BigInt(v.trim());
  throw new RangeError(`${what} must be an integer, got ${String(v)}`);
}

export function u8(v: number, what = 'u8'): Uint8Array {
  if (!Number.isInteger(v) || v < 0 || v > 0xff) throw new RangeError(`${what} out of range: ${v}`);
  return Uint8Array.of(v);
}

export function u16(v: number, what = 'u16'): Uint8Array {
  if (!Number.isInteger(v) || v < 0 || v > 0xffff) throw new RangeError(`${what} out of range: ${v}`);
  return Uint8Array.of(v & 0xff, v >>> 8);
}

export function u64(v: IntLike, what = 'u64'): Uint8Array {
  const x = toBigInt(v, what);
  if (x < 0n || x > U64_MAX) throw new RangeError(`${what} out of u64 range: ${x}`);
  const out = new Uint8Array(8);
  let y = x;
  for (let i = 0; i < 8; i++) {
    out[i] = Number(y & 0xffn);
    y >>= 8n;
  }
  return out;
}

export function i64(v: IntLike, what = 'i64'): Uint8Array {
  const x = toBigInt(v, what);
  if (x < I64_MIN || x > I64_MAX) throw new RangeError(`${what} out of i64 range: ${x}`);
  return u64(BigInt.asUintN(64, x), what);
}

export const bool = (v: boolean): Uint8Array => Uint8Array.of(v ? 1 : 0);

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function readU16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}

export function readU64(b: Uint8Array, o: number): bigint {
  let x = 0n;
  for (let i = 7; i >= 0; i--) x = (x << 8n) | BigInt(b[o + i]);
  return x;
}

export const readI64 = (b: Uint8Array, o: number): bigint => BigInt.asIntN(64, readU64(b, o));

export function readI128(b: Uint8Array, o: number): bigint {
  let x = 0n;
  for (let i = 15; i >= 0; i--) x = (x << 8n) | BigInt(b[o + i]);
  return BigInt.asIntN(128, x);
}

export const readPubkey = (b: Uint8Array, o: number): PublicKey => new PublicKey(b.subarray(o, o + 32));

export function bytesToHex(b: Uint8Array): string {
  let s = '';
  for (const x of b) s += x.toString(16).padStart(2, '0');
  return s;
}

export function hexToBytes(h: string): Uint8Array {
  const s = h.startsWith('0x') ? h.slice(2) : h;
  if (!/^(?:[0-9a-fA-F]{2})*$/.test(s)) throw new RangeError('invalid hex string');
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Standard base64 decode without relying on Buffer or atob (works in every runtime). */
export function base64ToBytes(s: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = s.replace(/=+$/, '');
  if (!/^[A-Za-z0-9+/]*$/.test(clean) || clean.length % 4 === 1) throw new RangeError('invalid base64');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let acc = 0;
  let o = 0;
  for (const ch of clean) {
    acc = ((acc << 6) | alphabet.indexOf(ch)) & 0xffffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, o);
}
