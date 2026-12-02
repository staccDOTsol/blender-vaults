import { PublicKey, TransactionInstruction } from "@solana/web3.js";
import {
  BLENDER_KERNEL_PROGRAM_ID,
  KERNEL_IX_DISCRIM,
} from "../constants.js";
import { ByteWriter } from "../crypto.js";

// ============================================================================
// Program 4: blender_kernel.cert.so (Lean-SVM Certified sBPF v3 Kernel)
// 4 Verified Instructions operating on 96-byte BlenderGuardState account
// (docs/formal-verification.md §6 Module G)
// ============================================================================

export function buildKernelComputeDeltaSplitIx(args: {
  guardState: PublicKey;
  leverageBps: bigint | number;
  wbBps: bigint | number;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_KERNEL_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(KERNEL_IX_DISCRIM.computeDeltaSplit)
    .u64(args.leverageBps)
    .u64(args.wbBps)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [{ pubkey: args.guardState, isSigner: false, isWritable: true }],
    data,
  });
}

export function buildKernelDepositSharesIx(args: {
  guardState: PublicKey;
  assets: bigint | number;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_KERNEL_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(KERNEL_IX_DISCRIM.depositShares)
    .u64(args.assets)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [{ pubkey: args.guardState, isSigner: false, isWritable: true }],
    data,
  });
}

export function buildKernelRedeemSharesIx(args: {
  guardState: PublicKey;
  shares: bigint | number;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_KERNEL_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(KERNEL_IX_DISCRIM.redeemShares)
    .u64(args.shares)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [{ pubkey: args.guardState, isSigner: false, isWritable: true }],
    data,
  });
}

export function buildKernelBinaryMintPairIx(args: {
  guardState: PublicKey;
  amount: bigint | number;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_KERNEL_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(KERNEL_IX_DISCRIM.binaryMintPair)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [{ pubkey: args.guardState, isSigner: false, isWritable: true }],
    data,
  });
}
