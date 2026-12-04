// SUREBET lock transactions: the user's atomic legs bracketed by `begin_lock` (32) and
// `record_lock` (33), optionally followed by the profit guard the site's inspector expects (a
// TransferChecked of the user's base ATA to itself for exactly `minBalanceAfter`, which fails
// below it). `record_lock` itself refuses a lock without a balance rise (LockNoProfit).
import { Buffer } from 'buffer';
import { sha256 } from '@noble/hashes/sha2';
import { type PublicKey, TransactionInstruction } from '@solana/web3.js';
import { LOCK_BASE_MINTS } from './constants';
import { type Address, type IntLike, concat, toPublicKey, u64, u8 } from './encoding';
import { beginLockInstruction, lockBaseTokenProgram, recordLockInstruction, type ProgramOption } from './instructions';
import { associatedTokenAddress } from './pda';

/** 32-byte opportunity reference the site uses: sha256 of the surebet id (UTF-8). */
export const opportunityHash = (surebetId: string): Uint8Array => sha256(new TextEncoder().encode(surebetId));

/** SPL Token / Token-2022 `TransferChecked` (12). */
export function transferCheckedInstruction(
  tokenProgram: Address, source: Address, mint: Address, destination: Address, owner: Address, amount: IntLike, decimals: number,
): TransactionInstruction {
  return new TransactionInstruction({
    programId: toPublicKey(tokenProgram),
    keys: [
      { pubkey: toPublicKey(source), isSigner: false, isWritable: true },
      { pubkey: toPublicKey(mint), isSigner: false, isWritable: false },
      { pubkey: toPublicKey(destination), isSigner: false, isWritable: true },
      { pubkey: toPublicKey(owner), isSigner: true, isWritable: false },
    ],
    data: Buffer.from(concat([u8(12), u64(amount, 'amount'), u8(decimals, 'decimals')])),
  });
}

/** The site's profit guard: the user's base ATA transfers `minBalanceAfter` to itself (fails below it). */
export function profitGuardInstruction(user: Address, baseMint: Address, minBalanceAfter: IntLike): TransactionInstruction {
  const mint = toPublicKey(baseMint);
  const info = LOCK_BASE_MINTS[mint.toBase58()];
  if (!info) throw new RangeError('profit guard: not a lock base mint (USDC or CASH)');
  const ata = associatedTokenAddress(user, mint, info.tokenProgram);
  return transferCheckedInstruction(info.tokenProgram, ata, mint, ata, user, minBalanceAfter, info.decimals);
}

export interface LockParams extends ProgramOption {
  user: Address;
  /** USDC or CASH */
  baseMint: Address;
  /** 32 bytes or 64 hex characters; use `opportunityHash(surebet.id)` (equals the feed's `idHash`) */
  opportunity: Uint8Array | string;
  /** notional in base-mint atoms (> 0) */
  notional: IntLike;
  /** 0 ATOMIC (default), 1 RACE */
  kind?: number;
  /** the legs: flash borrow, venue swaps, repay... (no lookup tables needed here) */
  legs: TransactionInstruction[];
  /** append the site's profit guard after record_lock */
  minBalanceAfter?: IntLike;
}

/** `[begin_lock, ...legs, record_lock, (guard)]` for one user and one base mint. */
export function buildLockInstructions(p: LockParams): TransactionInstruction[] {
  const tp = lockBaseTokenProgram(p.baseMint);
  if (!tp) throw new RangeError('lock base mint must be USDC or CASH');
  const out = [
    beginLockInstruction({ user: p.user, baseMint: p.baseMint, tokenProgram: tp, programId: p.programId }, {
      opportunity: p.opportunity, notional: p.notional, kind: p.kind ?? 0,
    }),
    ...p.legs,
    recordLockInstruction({ user: p.user, baseMint: p.baseMint, tokenProgram: tp, programId: p.programId }),
  ];
  if (p.minBalanceAfter !== undefined) out.push(profitGuardInstruction(p.user, p.baseMint, p.minBalanceAfter));
  return out;
}

/** The user's canonical base ATA for a lock base mint. */
export function lockBaseAccount(user: Address, baseMint: Address): PublicKey {
  const tp = lockBaseTokenProgram(baseMint);
  if (!tp) throw new RangeError('lock base mint must be USDC or CASH');
  return associatedTokenAddress(user, baseMint, tp);
}
