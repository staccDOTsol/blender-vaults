// LockEvent decoding from transaction logs, with the same rule as the surebets.fun indexer
// (web/shared/lockEvent.ts): only "Program data:" lines logged while blender_binary is the
// innermost running program count, so no other program can forge one.
//
// Wire layout (events.rs, Borsh, 121 bytes): sha256("event:LockEvent")[0..8] | user | opportunity
// [u8; 32] | base_mint | notional u64 | profit u64 | kind u8 (0 ATOMIC, 1 RACE). `profit` is
// measured by the program: base ATA balance at record_lock minus the balance at begin_lock.
import type { PublicKey } from '@solana/web3.js';
import { EVENT_DISCRIMINATOR, PROGRAM_ID } from './constants';
import { type Address, base64ToBytes, bytesToHex, equalBytes, readPubkey, readU64, toPublicKey } from './encoding';

export const LOCK_EVENT_LENGTH = 8 + 32 + 32 + 32 + 8 + 8 + 1;

export interface LockEvent {
  user: PublicKey;
  opportunity: Uint8Array;
  /** 64 hex characters (the site's `idHash`, sha256 of the surebet id) */
  opportunityHex: string;
  baseMint: PublicKey;
  notional: bigint;
  profit: bigint;
  /** 0 ATOMIC, 1 RACE */
  kind: number;
  kindName: 'ATOMIC' | 'RACE';
}

/** Decodes one event payload; null unless it is exactly a LockEvent with a valid kind. */
export function decodeLockEvent(b: Uint8Array): LockEvent | null {
  if (b.length !== LOCK_EVENT_LENGTH || !equalBytes(b.subarray(0, 8), EVENT_DISCRIMINATOR.LockEvent)) return null;
  if (b[120] > 1) return null;
  const opportunity = b.slice(40, 72);
  return {
    user: readPubkey(b, 8), opportunity, opportunityHex: bytesToHex(opportunity), baseMint: readPubkey(b, 72),
    notional: readU64(b, 104), profit: readU64(b, 112), kind: b[120], kindName: b[120] === 0 ? 'ATOMIC' : 'RACE',
  };
}

const INVOKE = /^Program (\w{32,44}) invoke \[(\d+)\]$/;
const END = /^Program (\w{32,44}) (success|failed\b.*)$/;

export interface ProgramDataLogs {
  /** the logs were cut off, or invoke/return lines did not balance: nothing after that point is trusted */
  truncated: boolean;
  data: Uint8Array[];
}

/** "Program data:" payloads emitted while `programId` was the innermost running program. */
export function programDataLogs(logs: readonly string[], programId: Address = PROGRAM_ID): ProgramDataLogs {
  const me = toPublicKey(programId).toBase58();
  const stack: string[] = [];
  const data: Uint8Array[] = [];
  let truncated = false;
  for (const line of logs) {
    if (line === 'Log truncated') {
      truncated = true;
      break;
    }
    let m = INVOKE.exec(line);
    if (m) {
      stack.push(m[1]);
      continue;
    }
    m = END.exec(line);
    if (m) {
      if (stack[stack.length - 1] === m[1]) stack.pop();
      else {
        truncated = true;
        break;
      }
      continue;
    }
    if (line.startsWith('Program data: ') && stack[stack.length - 1] === me) {
      for (const part of line.slice(14).split(' ')) {
        try {
          data.push(base64ToBytes(part));
        } catch {
          // not base64: ignored, as the indexer does
        }
      }
    }
  }
  return { truncated, data };
}

/** Every LockEvent blender_binary logged in its own invocation (empty when the logs are truncated). */
export function parseLockEvents(logs: readonly string[], programId: Address = PROGRAM_ID): LockEvent[] {
  const { truncated, data } = programDataLogs(logs, programId);
  if (truncated) return [];
  const out: LockEvent[] = [];
  for (const d of data) {
    const e = decodeLockEvent(d);
    if (e) out.push(e);
  }
  return out;
}
