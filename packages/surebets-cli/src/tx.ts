// Compile, simulate (sigVerify false) and print transactions. Nothing here signs or sends.
import {
  type Connection, type PublicKey, type SimulatedTransactionResponse, type TransactionInstruction, TransactionMessage, VersionedTransaction,
} from '@solana/web3.js';
import { INSTRUCTION_NAMES, PROGRAM_ID, customErrorOf, programError } from 'surebets-sdk';

const PROGRAM_NAMES: Record<string, string> = {
  [PROGRAM_ID.toBase58()]: 'blender_binary',
  ComputeBudget111111111111111111111111111111: 'compute_budget',
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: 'associated_token',
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: 'spl_token',
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: 'token_2022',
  '11111111111111111111111111111111': 'system',
};

const TOKEN_OPS: Record<number, string> = { 3: 'transfer', 4: 'approve', 7: 'mint_to', 9: 'close_account', 12: 'transfer_checked', 17: 'sync_native' };

export function instructionLabel(ix: TransactionInstruction): string {
  const p = ix.programId.toBase58();
  const name = PROGRAM_NAMES[p] ?? p;
  const tag = ix.data.length ? ix.data[0] : -1;
  if (p === PROGRAM_ID.toBase58()) return `${name}.${INSTRUCTION_NAMES[tag] ?? `ix${tag}`}`;
  if (name === 'compute_budget') return `${name}.${tag === 2 ? 'set_compute_unit_limit' : tag === 3 ? 'set_compute_unit_price' : `op${tag}`}`;
  if (name === 'associated_token') return `${name}.${tag === 1 ? 'create_idempotent' : tag === 0 || tag === -1 ? 'create' : `op${tag}`}`;
  if (name === 'spl_token' || name === 'token_2022') return `${name}.${TOKEN_OPS[tag] ?? `op${tag}`}`;
  return `${name}`;
}

export interface Built {
  tx: VersionedTransaction;
  blockhash: string;
  lastValidBlockHeight: number;
  instructions: TransactionInstruction[];
}

export async function compile(connection: Connection, payer: PublicKey, instructions: TransactionInstruction[]): Promise<Built> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions }).compileToV0Message();
  return { tx: new VersionedTransaction(msg), blockhash, lastValidBlockHeight, instructions };
}

export interface SimulationReport {
  ok: boolean;
  error: string | null;
  programError: { code: number; name: string; message: string; instruction: number | null } | null;
  unitsConsumed: number | null;
  logs: string[];
  slot: number;
}

export async function simulate(connection: Connection, tx: VersionedTransaction): Promise<SimulationReport> {
  const r = await connection.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' });
  const v: SimulatedTransactionResponse = r.value;
  const ce = v.err ? customErrorOf(v.err, v.logs) : null;
  const pe = ce ? programError(ce.code) : null;
  return {
    ok: v.err === null,
    error: v.err === null ? null : JSON.stringify(v.err),
    programError: ce && pe ? { code: ce.code, name: pe.name, message: pe.message, instruction: ce.instruction } : null,
    unitsConsumed: v.unitsConsumed ?? null,
    logs: v.logs ?? [],
    slot: r.context.slot,
  };
}

export const txBase64 = (tx: VersionedTransaction): string => Buffer.from(tx.serialize()).toString('base64');

export function printPlan(out: (s: string) => void, built: Built, sim: SimulationReport, rpcDisplay: string): void {
  out('instructions:');
  built.instructions.forEach((ix, i) => out(`  ${String(i).padStart(2)}  ${instructionLabel(ix)}  (${ix.keys.length} accounts, ${ix.data.length} data bytes)`));
  out(`simulation (${rpcDisplay}, slot ${sim.slot}, sigVerify false): ${sim.ok ? 'OK' : 'FAILED'}${sim.unitsConsumed !== null ? `, ${sim.unitsConsumed} CU` : ''}`);
  if (!sim.ok) {
    out(`  error: ${sim.error}`);
    if (sim.programError) {
      out(`  program error ${sim.programError.code} ${sim.programError.name}${sim.programError.instruction !== null ? ` at instruction ${sim.programError.instruction}` : ''}: ${sim.programError.message}`);
    }
    for (const l of sim.logs.slice(-12)) out(`  | ${l.replace(/[\u0000-\u001f\u007f-\u009f]/g, '')}`);
  }
  out(`unsigned transaction (v0, base64, blockhash ${built.blockhash}):`);
  out(txBase64(built.tx));
}
