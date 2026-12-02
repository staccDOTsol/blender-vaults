import {
  PublicKey,
  TransactionInstruction,
  type AccountMeta,
} from "@solana/web3.js";
import {
  BINARY_IX_DISCRIM,
  BLENDER_BINARY_PROGRAM_ID,
  PREDICT_PM_AMM_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  type BinaryAmmCurve,
  type PredicateKind,
} from "../constants.js";
import { ByteWriter } from "../crypto.js";
import { deriveBinaryMarketAddresses } from "../pdas.js";

// ============================================================================
// Program 2: blender_binary Instruction Builders (#[discrim = 0..10])
// ============================================================================

export interface InitBinaryMarketArgs {
  creator: PublicKey;
  decider: PublicKey;
  oracleAccount: PublicKey;
  collateralMint: PublicKey;
  marketId: bigint;
  predicateKind: PredicateKind;
  ammCurve: BinaryAmmCurve;
  unitCollateral: bigint;
  mintEndSlot: bigint;
  decideEndSlot: bigint;
  expiryTs: bigint;
  thresholdI64: bigint;
  upperBoundU64: bigint;
  ammFeeBps: number;
  externalPmAmmPool: PublicKey;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}

export function buildInitBinaryMarketIx(
  args: InitBinaryMarketArgs,
): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const tokenProgram = args.tokenProgram ?? TOKEN_2022_PROGRAM_ID;
  const addrs = deriveBinaryMarketAddresses(args.marketId, programId);

  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.initBinaryMarket)
    .u64(args.marketId)
    .u8(args.predicateKind)
    .u8(args.ammCurve)
    .u64(args.unitCollateral)
    .u64(args.mintEndSlot)
    .u64(args.decideEndSlot)
    .i64(args.expiryTs)
    .i64(args.thresholdI64)
    .u64(args.upperBoundU64)
    .u16(args.ammFeeBps)
    .pubkey(args.externalPmAmmPool)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.creator, isSigner: true, isWritable: true },
    { pubkey: args.decider, isSigner: false, isWritable: false },
    { pubkey: args.oracleAccount, isSigner: false, isWritable: false },
    { pubkey: args.collateralMint, isSigner: false, isWritable: false },
    { pubkey: addrs.binaryMarket, isSigner: false, isWritable: true },
    { pubkey: addrs.collateralEscrow, isSigner: false, isWritable: true },
    { pubkey: addrs.passMint, isSigner: false, isWritable: true },
    { pubkey: addrs.failMint, isSigner: false, isWritable: true },
    { pubkey: addrs.ammPassVault, isSigner: false, isWritable: true },
    { pubkey: addrs.ammFailVault, isSigner: false, isWritable: true },
    { pubkey: tokenProgram, isSigner: false, isWritable: false },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildSplitMintIx(args: {
  user: PublicKey;
  binaryMarket: PublicKey;
  collateralMint: PublicKey;
  collateralEscrow: PublicKey;
  passMint: PublicKey;
  failMint: PublicKey;
  userCollateralAccount: PublicKey;
  userPassAccount: PublicKey;
  userFailAccount: PublicKey;
  pairs: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.splitMint)
    .u64(args.pairs)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.user, isSigner: true, isWritable: false },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.collateralMint, isSigner: false, isWritable: false },
      { pubkey: args.collateralEscrow, isSigner: false, isWritable: true },
      { pubkey: args.passMint, isSigner: false, isWritable: true },
      { pubkey: args.failMint, isSigner: false, isWritable: true },
      { pubkey: args.userCollateralAccount, isSigner: false, isWritable: true },
      { pubkey: args.userPassAccount, isSigner: false, isWritable: true },
      { pubkey: args.userFailAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildMergeBurnIx(args: {
  user: PublicKey;
  binaryMarket: PublicKey;
  collateralMint: PublicKey;
  collateralEscrow: PublicKey;
  passMint: PublicKey;
  failMint: PublicKey;
  userCollateralAccount: PublicKey;
  userPassAccount: PublicKey;
  userFailAccount: PublicKey;
  pairs: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.mergeBurn)
    .u64(args.pairs)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.user, isSigner: true, isWritable: false },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.collateralMint, isSigner: false, isWritable: false },
      { pubkey: args.collateralEscrow, isSigner: false, isWritable: true },
      { pubkey: args.passMint, isSigner: false, isWritable: true },
      { pubkey: args.failMint, isSigner: false, isWritable: true },
      { pubkey: args.userCollateralAccount, isSigner: false, isWritable: true },
      { pubkey: args.userPassAccount, isSigner: false, isWritable: true },
      { pubkey: args.userFailAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildTradeBinaryIx(args: {
  buyer: PublicKey;
  seller: PublicKey;
  binaryMarket: PublicKey;
  collateralMint: PublicKey;
  collateralEscrow: PublicKey;
  passMint: PublicKey;
  failMint: PublicKey;
  buyerCollateralAccount: PublicKey;
  sellerCollateralAccount: PublicKey;
  buyerPassAccount: PublicKey;
  buyerFailAccount: PublicKey;
  sellerPassAccount: PublicKey;
  sellerFailAccount: PublicKey;
  size: bigint;
  buyPrice: bigint;
  sellPrice: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.tradeBinary)
    .u64(args.size)
    .u64(args.buyPrice)
    .u64(args.sellPrice)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.buyer, isSigner: true, isWritable: false },
      { pubkey: args.seller, isSigner: true, isWritable: false },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.collateralMint, isSigner: false, isWritable: false },
      { pubkey: args.collateralEscrow, isSigner: false, isWritable: true },
      { pubkey: args.passMint, isSigner: false, isWritable: true },
      { pubkey: args.failMint, isSigner: false, isWritable: true },
      { pubkey: args.buyerCollateralAccount, isSigner: false, isWritable: true },
      { pubkey: args.sellerCollateralAccount, isSigner: false, isWritable: true },
      { pubkey: args.buyerPassAccount, isSigner: false, isWritable: true },
      { pubkey: args.buyerFailAccount, isSigner: false, isWritable: true },
      { pubkey: args.sellerPassAccount, isSigner: false, isWritable: true },
      { pubkey: args.sellerFailAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildSeedBinaryAmmIx(args: {
  provider: PublicKey;
  binaryMarket: PublicKey;
  collateralMint: PublicKey;
  collateralEscrow: PublicKey;
  passMint: PublicKey;
  failMint: PublicKey;
  ammPassVault: PublicKey;
  ammFailVault: PublicKey;
  providerCollateralAccount: PublicKey;
  collateralAmount: bigint;
  initialProbPassBps: number;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.seedBinaryAmm)
    .u64(args.collateralAmount)
    .u16(args.initialProbPassBps)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.provider, isSigner: true, isWritable: false },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.collateralMint, isSigner: false, isWritable: false },
      { pubkey: args.collateralEscrow, isSigner: false, isWritable: true },
      { pubkey: args.passMint, isSigner: false, isWritable: true },
      { pubkey: args.failMint, isSigner: false, isWritable: true },
      { pubkey: args.ammPassVault, isSigner: false, isWritable: true },
      { pubkey: args.ammFailVault, isSigner: false, isWritable: true },
      { pubkey: args.providerCollateralAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildBuyOutcomeAmmIx(args: {
  trader: PublicKey;
  binaryMarket: PublicKey;
  collateralMint: PublicKey;
  collateralEscrow: PublicKey;
  passMint: PublicKey;
  failMint: PublicKey;
  ammPassVault: PublicKey;
  ammFailVault: PublicKey;
  traderCollateralAccount: PublicKey;
  traderOutcomeAccount: PublicKey;
  collateralIn: bigint;
  buyPass: boolean;
  minOutcomeOut: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.buyOutcomeAmm)
    .u64(args.collateralIn)
    .bool(args.buyPass)
    .u64(args.minOutcomeOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.trader, isSigner: true, isWritable: false },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.collateralMint, isSigner: false, isWritable: false },
      { pubkey: args.collateralEscrow, isSigner: false, isWritable: true },
      { pubkey: args.passMint, isSigner: false, isWritable: true },
      { pubkey: args.failMint, isSigner: false, isWritable: true },
      { pubkey: args.ammPassVault, isSigner: false, isWritable: true },
      { pubkey: args.ammFailVault, isSigner: false, isWritable: true },
      { pubkey: args.traderCollateralAccount, isSigner: false, isWritable: true },
      { pubkey: args.traderOutcomeAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildSellOutcomeAmmIx(args: {
  trader: PublicKey;
  binaryMarket: PublicKey;
  collateralMint: PublicKey;
  collateralEscrow: PublicKey;
  passMint: PublicKey;
  failMint: PublicKey;
  ammPassVault: PublicKey;
  ammFailVault: PublicKey;
  traderCollateralAccount: PublicKey;
  traderOutcomeAccount: PublicKey;
  outcomeIn: bigint;
  sellPass: boolean;
  minCollateralOut: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.sellOutcomeAmm)
    .u64(args.outcomeIn)
    .bool(args.sellPass)
    .u64(args.minCollateralOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.trader, isSigner: true, isWritable: false },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.collateralMint, isSigner: false, isWritable: false },
      { pubkey: args.collateralEscrow, isSigner: false, isWritable: true },
      { pubkey: args.passMint, isSigner: false, isWritable: true },
      { pubkey: args.failMint, isSigner: false, isWritable: true },
      { pubkey: args.ammPassVault, isSigner: false, isWritable: true },
      { pubkey: args.ammFailVault, isSigner: false, isWritable: true },
      { pubkey: args.traderCollateralAccount, isSigner: false, isWritable: true },
      { pubkey: args.traderOutcomeAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildSettleFromOracleIx(args: {
  binaryMarket: PublicKey;
  oracleAccount: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.settleFromOracle)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.oracleAccount, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function buildDecideAuthorityIx(args: {
  decider: PublicKey;
  binaryMarket: PublicKey;
  pass: boolean;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.decideAuthority)
    .bool(args.pass)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.decider, isSigner: true, isWritable: false },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function buildRedeemSettledIx(args: {
  holder: PublicKey;
  binaryMarket: PublicKey;
  collateralMint: PublicKey;
  collateralEscrow: PublicKey;
  winningMint: PublicKey;
  holderWinningAccount: PublicKey;
  holderCollateralAccount: PublicKey;
  amount: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.redeemSettled)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.holder, isSigner: true, isWritable: false },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.collateralMint, isSigner: false, isWritable: false },
      { pubkey: args.collateralEscrow, isSigner: false, isWritable: true },
      { pubkey: args.winningMint, isSigner: false, isWritable: true },
      { pubkey: args.holderWinningAccount, isSigner: false, isWritable: true },
      { pubkey: args.holderCollateralAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildRoutePredictPmAmmIx(args: {
  trader: PublicKey;
  binaryMarket: PublicKey;
  externalPmAmmPool: PublicKey;
  predictRemainingAccounts: AccountMeta[];
  amountIn: bigint;
  buyYes: boolean;
  minOut: bigint;
  predictProgramId?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_BINARY_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(BINARY_IX_DISCRIM.routePredictPmAmm)
    .u64(args.amountIn)
    .bool(args.buyYes)
    .u64(args.minOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.trader, isSigner: true, isWritable: true },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.externalPmAmmPool, isSigner: false, isWritable: true },
      {
        pubkey: args.predictProgramId ?? PREDICT_PM_AMM_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      ...args.predictRemainingAccounts,
    ],
    data,
  });
}
