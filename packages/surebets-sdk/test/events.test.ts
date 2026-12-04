// LockEvent wire layout (programs/blender-binary/src/instructions/lock.rs test
// `lock_event_wire_layout_matches_the_indexer`) and the indexer's innermost-program rule.
import { Buffer } from 'buffer';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { EVENT_DISCRIMINATOR, LOCK_EVENT_LENGTH, PROGRAM_ID, USDC_MINT, bytesToHex, concat, decodeLockEvent, parseLockEvents, programDataLogs, u64 } from '../src';
import { sha256 } from '@noble/hashes/sha2';

const P = PROGRAM_ID.toBase58();
const OTHER = 'KLend2g3cP87fffoy8q1mQqGKjrxjC8boSyAYavgmjD';
const user = new PublicKey(new Uint8Array(32).fill(0x11));

function event(kind = 1, profit = 0x1112131415161718n): Uint8Array {
  return concat([EVENT_DISCRIMINATOR.LockEvent, user.toBytes(), new Uint8Array(32).fill(0x22), USDC_MINT.toBytes(), u64(0x0102030405060708n), u64(profit), Uint8Array.of(kind)]);
}
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64');

describe('LockEvent', () => {
  it('discriminator is sha256("event:LockEvent")[0..8] = [76, 37, 6, 186, 14, 42, 253, 15]', () => {
    expect(Array.from(EVENT_DISCRIMINATOR.LockEvent)).toEqual([76, 37, 6, 186, 14, 42, 253, 15]);
    expect(bytesToHex(sha256(new TextEncoder().encode('event:LockEvent')).slice(0, 8))).toBe(bytesToHex(EVENT_DISCRIMINATOR.LockEvent));
  });

  it('decodes the program test vector (121 bytes)', () => {
    const b = event();
    expect(b.length).toBe(LOCK_EVENT_LENGTH);
    const e = decodeLockEvent(b)!;
    expect(e.user.equals(user)).toBe(true);
    expect(e.opportunityHex).toBe('22'.repeat(32));
    expect(e.baseMint.equals(USDC_MINT)).toBe(true);
    expect([e.notional, e.profit, e.kind, e.kindName]).toEqual([0x0102030405060708n, 0x1112131415161718n, 1, 'RACE']);
  });

  it('rejects other lengths, other discriminators and kinds above 1', () => {
    expect(decodeLockEvent(event().subarray(0, 120))).toBeNull();
    expect(decodeLockEvent(concat([event(), Uint8Array.of(0)]))).toBeNull();
    const bad = event();
    bad[0] ^= 1;
    expect(decodeLockEvent(bad)).toBeNull();
    expect(decodeLockEvent(event(2))).toBeNull();
  });
});

describe('innermost-program rule (web/shared/lockEvent.ts)', () => {
  it('counts events blender_binary logs at the top level and inside its own frame only', () => {
    const logs = [
      `Program ${OTHER} invoke [1]`,
      `Program data: ${b64(event(0, 1n))}`, // logged by another program: ignored
      `Program ${OTHER} success`,
      `Program ${P} invoke [1]`,
      'Program log: Instruction: record_lock',
      `Program data: ${b64(event(0, 7n))}`,
      `Program ${OTHER} invoke [2]`,
      `Program data: ${b64(event(0, 9n))}`, // a CPI from blender_binary into another program: not blender_binary's own line
      `Program ${OTHER} success`,
      `Program ${P} consumed 12345 of 200000 compute units`,
      `Program ${P} success`,
    ];
    expect(parseLockEvents(logs).map((e) => e.profit)).toEqual([7n]);
  });

  it('a program that CPIs into blender_binary cannot pass its own lines off as events', () => {
    const logs = [
      `Program ${OTHER} invoke [1]`,
      `Program ${P} invoke [2]`,
      `Program data: ${b64(event(0, 5n))}`,
      `Program ${P} success`,
      `Program data: ${b64(event(0, 6n))}`,
      `Program ${OTHER} success`,
    ];
    expect(parseLockEvents(logs).map((e) => e.profit)).toEqual([5n]);
  });

  it('truncated or unbalanced logs yield nothing', () => {
    const base = [`Program ${P} invoke [1]`, `Program data: ${b64(event())}`];
    expect(programDataLogs([...base, 'Log truncated']).truncated).toBe(true);
    expect(parseLockEvents([...base, 'Log truncated'])).toEqual([]);
    expect(parseLockEvents([...base, `Program ${OTHER} success`])).toEqual([]);
    expect(parseLockEvents([...base, `Program ${P} success`]).length).toBe(1);
  });

  it('ignores non-base64 parts and other events', () => {
    const logs = [`Program ${P} invoke [1]`, `Program data: !!notbase64 ${b64(event())} ${b64(new Uint8Array(40))}`, `Program ${P} success`];
    expect(programDataLogs(logs).data.length).toBe(2);
    expect(parseLockEvents(logs).length).toBe(1);
  });
});
