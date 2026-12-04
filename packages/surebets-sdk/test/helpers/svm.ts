// LiteSVM (npm litesvm 1.x, @solana/kit shapes) behind a small web3.js v1 facade, so transactions
// the SDK builds run unchanged against the deployed blender_binary bytes. Test-only.
import { FailedTransactionMetadata, LiteSVM } from 'litesvm';
import { type Keypair, PublicKey, type TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js';

export interface RunResult {
  ok: boolean;
  err: unknown;
  /** `{ InstructionError: [index, { Custom: code }] }` when the failure is a custom program error */
  rpcErr: unknown;
  logs: string[];
  cu: bigint;
}

export class Svm {
  readonly vm: LiteSVM;

  constructor(programId: PublicKey, programBytes: Uint8Array) {
    this.vm = new LiteSVM();
    this.vm.withBlockhashCheck(false);
    this.vm.withTransactionHistory(0n);
    this.vm.addProgram(programId.toBase58() as never, programBytes);
  }

  setAccount(pubkey: PublicKey, a: { lamports: bigint; data: Uint8Array; owner: PublicKey; executable?: boolean }): void {
    this.vm.setAccount({
      address: pubkey.toBase58(), lamports: a.lamports, data: new Uint8Array(a.data), programAddress: a.owner.toBase58(),
      executable: a.executable ?? false, space: BigInt(a.data.length),
    } as never);
  }

  data(pubkey: PublicKey): Uint8Array | null {
    const a = this.vm.getAccount(pubkey.toBase58() as never) as unknown as { exists: boolean; data: Uint8Array };
    return a && a.exists ? new Uint8Array(a.data) : null;
  }

  owner(pubkey: PublicKey): string | null {
    const a = this.vm.getAccount(pubkey.toBase58() as never) as unknown as { exists: boolean; programAddress: string };
    return a && a.exists ? String(a.programAddress) : null;
  }

  airdrop(pubkey: PublicKey, lamports: bigint): void {
    this.setAccount(pubkey, { lamports, data: new Uint8Array(0), owner: new PublicKey('11111111111111111111111111111111') });
  }

  clock(): { slot: bigint; unix: bigint } {
    const c = this.vm.getClock();
    return { slot: c.slot, unix: c.unixTimestamp };
  }

  setClock(slot: bigint, unix: bigint): void {
    const c = this.vm.getClock();
    c.slot = slot;
    c.unixTimestamp = unix;
    this.vm.setClock(c);
  }

  /** Executes (or simulates) an already serialized transaction, as an RPC node would. */
  execute(tx: VersionedTransaction, o: { sigverify: boolean; simulate: boolean }): RunResult {
    const msg = tx.message;
    const signatures: Record<string, Uint8Array | null> = {};
    for (let i = 0; i < msg.header.numRequiredSignatures; i++) {
      const s = tx.signatures[i];
      signatures[msg.staticAccountKeys[i].toBase58()] = s && s.some((b) => b !== 0) ? s : null;
    }
    this.vm.withSigverify(o.sigverify);
    const kitTx = { messageBytes: msg.serialize(), signatures } as never;
    const res = o.simulate ? (this.vm.simulateTransaction(kitTx) as unknown) : (this.vm.sendTransaction(kitTx) as unknown);
    return this.describe(res instanceof FailedTransactionMetadata ? res : o.simulate ? (res as { meta(): unknown }).meta() : res);
  }

  private describe(res: unknown): RunResult {
    if (res instanceof FailedTransactionMetadata) {
      const e = res.err() as unknown as { index?: number; err?: () => unknown; toString(): string };
      let rpcErr: unknown = e?.toString();
      if (e && typeof e === 'object' && 'index' in e && typeof e.err === 'function') {
        const inner = e.err() as { code?: number; toString(): string };
        rpcErr = inner && typeof inner.code === 'number' ? { InstructionError: [e.index, { Custom: inner.code }] } : { InstructionError: [e.index, inner?.toString()] };
      }
      const meta = res.meta();
      return { ok: false, err: e?.toString(), rpcErr, logs: meta.logs(), cu: meta.computeUnitsConsumed() };
    }
    const r = res as { logs(): string[]; computeUnitsConsumed(): bigint };
    return { ok: true, err: null, rpcErr: null, logs: r.logs(), cu: r.computeUnitsConsumed() };
  }

  /** Compiles a v0 transaction with `payer` and signs it with `signers` (fresh test keypairs). */
  run(payer: Keypair, ixs: TransactionInstruction[], extraSigners: Keypair[] = []): RunResult {
    const msg = new TransactionMessage({ payerKey: payer.publicKey, recentBlockhash: PublicKey.default.toBase58(), instructions: ixs }).compileToV0Message();
    const tx = new VersionedTransaction(msg);
    tx.sign([payer, ...extraSigners]);
    const signatures: Record<string, Uint8Array> = {};
    for (let i = 0; i < msg.header.numRequiredSignatures; i++) signatures[msg.staticAccountKeys[i].toBase58()] = tx.signatures[i];
    this.vm.withSigverify(true);
    return this.describe(this.vm.sendTransaction({ messageBytes: msg.serialize(), signatures } as never));
  }
}
