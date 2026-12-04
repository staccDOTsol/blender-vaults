// Upgradeable-loader accounts and program hash verification: compare the ELF bytes stored in a
// program's ProgramData account with a release (sha256 + length) or a local .so file.
//   Program account:     u32 tag 2 | programdata address (36 bytes)
//   ProgramData account: u32 tag 3 | slot u64 | Option<Pubkey> upgrade authority (1 + 32) | ELF (offset 45)
import { sha256 } from '@noble/hashes/sha2';
import type { PublicKey } from '@solana/web3.js';
import { PROGRAM_RELEASE } from './constants';
import { SurebetsDecodeError } from './errors';
import { bytesToHex, readPubkey, readU64 } from './encoding';

export const PROGRAMDATA_HEADER_LENGTH = 45;

/** The ProgramData address of an upgradeable program account. */
export function parseProgramAccount(data: Uint8Array): PublicKey {
  if (data.length < 36 || data[0] !== 2 || data[1] !== 0 || data[2] !== 0 || data[3] !== 0) {
    throw new SurebetsDecodeError('not an upgradeable-loader Program account');
  }
  return readPubkey(data, 4);
}

export interface ProgramData {
  /** slot of the last deploy or upgrade */
  deploySlot: bigint;
  /** null: the program is immutable */
  upgradeAuthority: PublicKey | null;
  /** everything after the 45-byte header: the ELF, padded with zeros to the account size */
  programBytes: Uint8Array;
}

export function parseProgramDataAccount(data: Uint8Array): ProgramData {
  if (data.length < PROGRAMDATA_HEADER_LENGTH || data[0] !== 3 || data[1] !== 0 || data[2] !== 0 || data[3] !== 0) {
    throw new SurebetsDecodeError('not an upgradeable-loader ProgramData account');
  }
  return {
    deploySlot: readU64(data, 4),
    upgradeAuthority: data[12] === 1 ? readPubkey(data, 13) : null,
    programBytes: data.subarray(PROGRAMDATA_HEADER_LENGTH),
  };
}

export const sha256Hex = (b: Uint8Array): string => bytesToHex(sha256(b));

export interface ProgramHashCheck {
  match: boolean;
  expectedSha256: string;
  expectedLength: number;
  /** sha256 of the first `expectedLength` program bytes */
  sha256: string;
  /** bytes after `expectedLength` are all zero (account padding only) */
  paddingIsZero: boolean;
  onChainLength: number;
  /** sha256 of the program bytes with trailing zeros removed (the `solana-verify` convention) */
  trimmedSha256: string;
}

/**
 * Compares on-chain program bytes with an expected build: the first `length` bytes must hash to
 * `sha256` and everything after them must be zero. Defaults to the mainnet release.
 */
export function verifyProgramBytes(programBytes: Uint8Array, expected: { sha256: string; length: number } = PROGRAM_RELEASE): ProgramHashCheck {
  const len = expected.length;
  const head = programBytes.subarray(0, Math.min(len, programBytes.length));
  const digest = sha256Hex(head);
  let paddingIsZero = true;
  for (let i = len; i < programBytes.length; i++) {
    if (programBytes[i] !== 0) {
      paddingIsZero = false;
      break;
    }
  }
  let end = programBytes.length;
  while (end > 0 && programBytes[end - 1] === 0) end--;
  const want = expected.sha256.toLowerCase();
  return {
    match: programBytes.length >= len && digest === want && paddingIsZero,
    expectedSha256: want,
    expectedLength: len,
    sha256: digest,
    paddingIsZero,
    onChainLength: programBytes.length,
    trimmedSha256: sha256Hex(programBytes.subarray(0, end)),
  };
}
