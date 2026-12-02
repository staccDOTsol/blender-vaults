import { PublicKey } from "@solana/web3.js";

// ============================================================================
// Pure-TypeScript Synchronous SHA-256 (FIPS 180-4)
// Zero Node-only dependencies — works identically in Browser, Bun, and Node.
// ============================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_INIT = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
  0x1f83d9ab, 0x5be0cd19,
]);

function rotr32(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256(input: Uint8Array): Uint8Array {
  const len = input.length;
  const bitLen = BigInt(len) * 8n;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(input, 0);
  padded[len] = 0x80;

  const dv = new DataView(padded.buffer);
  dv.setBigUint64(paddedLen - 8, bitLen, false);

  const h = new Uint32Array(SHA256_INIT);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const w15 = w[i - 15]!;
      const w2 = w[i - 2]!;
      const s0 = rotr32(w15, 7) ^ rotr32(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr32(w2, 17) ^ rotr32(w2, 19) ^ (w2 >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h[0]!;
    let b = h[1]!;
    let c = h[2]!;
    let d = h[3]!;
    let e = h[4]!;
    let f = h[5]!;
    let g = h[6]!;
    let hh = h[7]!;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0]! + a) >>> 0;
    h[1] = (h[1]! + b) >>> 0;
    h[2] = (h[2]! + c) >>> 0;
    h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0;
    h[5] = (h[5]! + f) >>> 0;
    h[6] = (h[6]! + g) >>> 0;
    h[7] = (h[7]! + hh) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) {
    outView.setUint32(i * 4, h[i]!, false);
  }
  return out;
}

const textEncoder = new TextEncoder();

export function utf8Bytes(str: string): Uint8Array {
  return textEncoder.encode(str);
}

/**
 * Computes exact 8-byte Anchor instruction discriminator: sha256("global:<ixName>")[..8]
 */
export function anchorInstructionDiscriminator(ixName: string): Uint8Array {
  return sha256(utf8Bytes(`global:${ixName}`)).slice(0, 8);
}

/**
 * Computes exact 8-byte Anchor account discriminator: sha256("account:<accountName>")[..8]
 */
export function anchorAccountDiscriminator(accountName: string): Uint8Array {
  return sha256(utf8Bytes(`account:${accountName}`)).slice(0, 8);
}

// ============================================================================
// Binary Little-Endian Primitives & ByteWriter
// ============================================================================

const U64_MASK = 0xffffffffffffffffn;
const U128_MAX = (1n << 128n) - 1n;
const I128_MIN = -(1n << 127n);
const I128_MAX = (1n << 127n) - 1n;
const U128_MOD = 1n << 128n;
const I128_SIGN_BIT = 1n << 127n;

export function u64ToLeBytes(value: bigint | number): Uint8Array {
  const v = typeof value === "bigint" ? value : BigInt(value);
  if (v < 0n || v > U64_MASK) {
    throw new RangeError(`u64 out of range: ${v}`);
  }
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setBigUint64(0, v, true);
  return buf;
}

export function i64ToLeBytes(value: bigint | number): Uint8Array {
  const v = typeof value === "bigint" ? value : BigInt(value);
  const minI64 = -(1n << 63n);
  const maxI64 = (1n << 63n) - 1n;
  if (v < minI64 || v > maxI64) {
    throw new RangeError(`i64 out of range: ${v}`);
  }
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setBigInt64(0, v, true);
  return buf;
}

export function u128ToLeBytes(value: bigint): Uint8Array {
  if (value < 0n || value > U128_MAX) {
    throw new RangeError(`u128 out of range: ${value}`);
  }
  const buf = new Uint8Array(16);
  const view = new DataView(buf.buffer);
  view.setBigUint64(0, value & U64_MASK, true);
  view.setBigUint64(8, (value >> 64n) & U64_MASK, true);
  return buf;
}

export function i128ToLeBytes(value: bigint): Uint8Array {
  if (value < I128_MIN || value > I128_MAX) {
    throw new RangeError(`i128 out of range: ${value}`);
  }
  const u = value < 0n ? value + U128_MOD : value;
  return u128ToLeBytes(u);
}

export function readU128LE(view: DataView, offset: number): bigint {
  const lo = view.getBigUint64(offset, true);
  const hi = view.getBigUint64(offset + 8, true);
  return (hi << 64n) | lo;
}

export function readI128LE(view: DataView, offset: number): bigint {
  const u = readU128LE(view, offset);
  return u >= I128_SIGN_BIT ? u - U128_MOD : u;
}

export function writeU128LE(view: DataView, offset: number, value: bigint): void {
  if (value < 0n || value > U128_MAX) {
    throw new RangeError(`u128 out of range: ${value}`);
  }
  view.setBigUint64(offset, value & U64_MASK, true);
  view.setBigUint64(offset + 8, (value >> 64n) & U64_MASK, true);
}

export function writeI128LE(view: DataView, offset: number, value: bigint): void {
  if (value < I128_MIN || value > I128_MAX) {
    throw new RangeError(`i128 out of range: ${value}`);
  }
  const u = value < 0n ? value + U128_MOD : value;
  writeU128LE(view, offset, u);
}

export function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Compact little-endian serializer for Anchor v2 (#[discrim = N]) and
 * standard 8-byte Anchor instruction payloads.
 */
export class ByteWriter {
  private readonly chunks: Uint8Array[] = [];

  u8(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 0xff) {
      throw new RangeError(`u8 out of range: ${v}`);
    }
    this.chunks.push(new Uint8Array([v]));
    return this;
  }

  bool(v: boolean): this {
    return this.u8(v ? 1 : 0);
  }

  u16(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 0xffff) {
      throw new RangeError(`u16 out of range: ${v}`);
    }
    const buf = new Uint8Array(2);
    new DataView(buf.buffer).setUint16(0, v, true);
    this.chunks.push(buf);
    return this;
  }

  i16(v: number): this {
    if (!Number.isInteger(v) || v < -0x8000 || v > 0x7fff) {
      throw new RangeError(`i16 out of range: ${v}`);
    }
    const buf = new Uint8Array(2);
    new DataView(buf.buffer).setInt16(0, v, true);
    this.chunks.push(buf);
    return this;
  }

  u32(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) {
      throw new RangeError(`u32 out of range: ${v}`);
    }
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setUint32(0, v, true);
    this.chunks.push(buf);
    return this;
  }

  i32(v: number): this {
    if (!Number.isInteger(v) || v < -0x80000000 || v > 0x7fffffff) {
      throw new RangeError(`i32 out of range: ${v}`);
    }
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setInt32(0, v, true);
    this.chunks.push(buf);
    return this;
  }

  u64(v: bigint | number): this {
    this.chunks.push(u64ToLeBytes(v));
    return this;
  }

  i64(v: bigint | number): this {
    this.chunks.push(i64ToLeBytes(v));
    return this;
  }

  u128(v: bigint): this {
    this.chunks.push(u128ToLeBytes(v));
    return this;
  }

  i128(v: bigint): this {
    this.chunks.push(i128ToLeBytes(v));
    return this;
  }

  fixedBytes(bytes: Uint8Array, expectedLen?: number): this {
    if (expectedLen !== undefined && bytes.length !== expectedLen) {
      throw new RangeError(
        `Expected ${expectedLen} bytes, got ${bytes.length}`,
      );
    }
    this.chunks.push(bytes);
    return this;
  }

  pubkey(pk: PublicKey): this {
    this.chunks.push(pk.toBytes());
    return this;
  }

  borshString(str: string): this {
    const encoded = utf8Bytes(str);
    this.u32(encoded.length);
    this.chunks.push(encoded);
    return this;
  }

  option<T>(val: T | null | undefined, write: (w: ByteWriter, v: T) => void): this {
    if (val === null || val === undefined) {
      return this.u8(0);
    }
    this.u8(1);
    write(this, val);
    return this;
  }

  toBuffer(): Buffer {
    return Buffer.from(concatBytes(...this.chunks));
  }

  toUint8Array(): Uint8Array {
    return concatBytes(...this.chunks);
  }
}
