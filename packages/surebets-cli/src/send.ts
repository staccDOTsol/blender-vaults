// The only path that signs and sends. It runs when the user passed --keypair <path> and --send,
// on an interactive terminal, after printing a summary and reading the typed word "send". It
// re-simulates the signed transaction (sigVerify true) before broadcasting, and polls signature
// status instead of opening a websocket.
import { Keypair, type PublicKey, type TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import type { Ctx } from './context';
import { displayUrl } from './rpc';

export const CONFIRM_WORD = 'send';

/** Solana CLI keypair file: a JSON array of 64 bytes. The secret is never printed. */
export function loadKeypair(ctx: Ctx, path: string): Keypair {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(ctx.readFile(path)));
  } catch (e) {
    throw new Error(`cannot read keypair file ${path}: ${(e as Error).message.split('\n')[0]}`);
  }
  if (!Array.isArray(parsed) || parsed.length !== 64 || !parsed.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)) {
    throw new Error(`${path} is not a keypair file (expected a JSON array of 64 bytes)`);
  }
  return Keypair.fromSecretKey(Uint8Array.from(parsed as number[]));
}

export interface SendRequest {
  keypairPath: string;
  /** fee payer and signer the transaction was built for */
  owner: PublicKey;
  instructions: TransactionInstruction[];
  summary: string[];
  rpcUrl: string;
}

export async function confirmAndSend(ctx: Ctx, r: SendRequest): Promise<string | null> {
  const kp = loadKeypair(ctx, r.keypairPath);
  if (!kp.publicKey.equals(r.owner)) {
    throw new Error(`keypair ${kp.publicKey.toBase58()} is not the owner ${r.owner.toBase58()} the transaction was built for`);
  }
  if (!ctx.stdinIsTTY) throw new Error('refusing to send: the confirmation needs an interactive terminal');
  ctx.err('');
  ctx.err('About to sign and send this transaction:');
  for (const l of r.summary) ctx.err(`  ${l}`);
  ctx.err(`  signer and fee payer: ${kp.publicKey.toBase58()}`);
  ctx.err(`  RPC: ${displayUrl(r.rpcUrl)} (mainnet unless that endpoint says otherwise)`);
  const answer = (await ctx.prompt(`Type "${CONFIRM_WORD}" to sign and send, anything else aborts: `)).trim();
  if (answer !== CONFIRM_WORD) {
    ctx.err('Aborted. Nothing was signed or sent.');
    return null;
  }
  const conn = ctx.sendConnection(r.rpcUrl);
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash('confirmed');
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: kp.publicKey, recentBlockhash: blockhash, instructions: r.instructions }).compileToV0Message());
  tx.sign([kp]);
  const sim = await conn.simulateTransaction(tx, { sigVerify: true, commitment: 'confirmed' });
  if (sim.value.err) {
    ctx.err(`Signed simulation failed (${JSON.stringify(sim.value.err)}); not sent.`);
    return null;
  }
  const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false, preflightCommitment: 'confirmed', maxRetries: 3 });
  ctx.err(`sent ${sig}, waiting for confirmation...`);
  for (;;) {
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) throw new Error(`transaction ${sig} failed: ${JSON.stringify(st.err)}`);
    if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) break;
    if ((await conn.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error(`transaction ${sig} expired before confirmation`);
    await new Promise((res) => setTimeout(res, 1_000));
  }
  ctx.out(`confirmed: ${sig}`);
  ctx.out(`https://explorer.solana.com/tx/${sig}`);
  return sig;
}
