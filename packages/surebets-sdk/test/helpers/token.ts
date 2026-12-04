// Minimal SPL Token instructions and a mint account image, for the LiteSVM tests only.
import { Buffer } from 'buffer';
import { type PublicKey, TransactionInstruction } from '@solana/web3.js';
import { concat, u64, u8 } from '../../src';

const meta = (pubkey: PublicKey, isWritable: boolean, isSigner = false) => ({ pubkey, isSigner, isWritable });

/** 82-byte SPL mint: authority may mint, no freeze authority. */
export function mintImage(authority: PublicKey, decimals: number, supply = 0n): Uint8Array {
  const d = new Uint8Array(82);
  d.set([1, 0, 0, 0], 0);
  d.set(authority.toBytes(), 4);
  d.set(u64(supply), 36);
  d[44] = decimals;
  d[45] = 1;
  return d;
}

export const mintToIx = (tokenProgram: PublicKey, mint: PublicKey, dest: PublicKey, authority: PublicKey, amount: bigint) =>
  new TransactionInstruction({
    programId: tokenProgram,
    keys: [meta(mint, true), meta(dest, true), meta(authority, false, true)],
    data: Buffer.from(concat([u8(7), u64(amount)])),
  });

export const approveIx = (tokenProgram: PublicKey, source: PublicKey, delegate: PublicKey, owner: PublicKey, amount: bigint) =>
  new TransactionInstruction({
    programId: tokenProgram,
    keys: [meta(source, true), meta(delegate, false), meta(owner, false, true)],
    data: Buffer.from(concat([u8(4), u64(amount)])),
  });
