// ProgramData parsing and hash checks. With the release build present (target/deploy or .cache),
// also checks it against PROGRAM_RELEASE.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { PROGRAM_RELEASE, concat, parseProgramAccount, parseProgramDataAccount, sha256Hex, u64, verifyProgramBytes } from '../src';

const HERE = dirname(fileURLToPath(import.meta.url));
const SO = [join(HERE, '..', '.cache', 'blender_binary.so'), join(HERE, '..', '..', '..', 'target', 'deploy', 'blender_binary.so')].find((p) => existsSync(p));

const auth = new PublicKey(new Uint8Array(32).fill(7));
const header = (slot: bigint, authority: PublicKey | null) =>
  concat([Uint8Array.of(3, 0, 0, 0), u64(slot), authority ? Uint8Array.of(1) : Uint8Array.of(0), authority ? authority.toBytes() : new Uint8Array(32)]);

describe('upgradeable loader accounts', () => {
  it('parses Program and ProgramData', () => {
    const pd = new PublicKey(new Uint8Array(32).fill(9));
    expect(parseProgramAccount(concat([Uint8Array.of(2, 0, 0, 0), pd.toBytes()])).equals(pd)).toBe(true);
    const elf = Uint8Array.from([0x7f, 0x45, 0x4c, 0x46, 1, 2, 3, 0]);
    const p = parseProgramDataAccount(concat([header(477_507_020n, auth), elf, new Uint8Array(16)]));
    expect(p.deploySlot).toBe(477_507_020n);
    expect(p.upgradeAuthority!.equals(auth)).toBe(true);
    expect(p.programBytes.length).toBe(24);
    expect(parseProgramDataAccount(header(1n, null)).upgradeAuthority).toBeNull();
    expect(() => parseProgramAccount(new Uint8Array(36))).toThrow();
    expect(() => parseProgramDataAccount(new Uint8Array(45))).toThrow();
  });
});

describe('verifyProgramBytes', () => {
  const elf = Uint8Array.from({ length: 1000 }, (_, i) => (i * 7 + 3) & 0xff);
  const expected = { sha256: sha256Hex(elf), length: elf.length };
  it('matches the exact bytes followed by zero padding', () => {
    const r = verifyProgramBytes(concat([elf, new Uint8Array(4096)]), expected);
    expect([r.match, r.paddingIsZero, r.onChainLength]).toEqual([true, true, 5096]);
  });
  it('fails on any other byte, non-zero padding or a short account', () => {
    const tampered = elf.slice();
    tampered[500] ^= 1;
    expect(verifyProgramBytes(tampered, expected).match).toBe(false);
    expect(verifyProgramBytes(concat([elf, Uint8Array.of(0, 1)]), expected).match).toBe(false);
    expect(verifyProgramBytes(elf.subarray(0, 999), expected).match).toBe(false);
  });
  it('reports the solana-verify style hash (trailing zeros trimmed)', () => {
    const withZeros = concat([elf.subarray(0, 998), Uint8Array.of(0, 0)]);
    const r = verifyProgramBytes(withZeros, { sha256: sha256Hex(withZeros), length: 1000 });
    expect(r.match).toBe(true);
    expect(r.trimmedSha256).toBe(sha256Hex(elf.subarray(0, 998)));
  });
  it.skipIf(!SO)('the local build is the mainnet release', () => {
    const bytes = readFileSync(SO!);
    expect(verifyProgramBytes(concat([bytes, new Uint8Array(45)])).match).toBe(true);
    expect([bytes.length, sha256Hex(bytes)]).toEqual([PROGRAM_RELEASE.length, PROGRAM_RELEASE.sha256]);
  });
});
