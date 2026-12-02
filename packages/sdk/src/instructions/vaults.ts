import {
  PublicKey,
  TransactionInstruction,
  type AccountMeta,
} from "@solana/web3.js";
import {
  BLENDER_BINARY_PROGRAM_ID,
  BLENDER_VAULTS_PROGRAM_ID,
  BLENDER_VENUE_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  VAULTS_IX_DISCRIM,
  type AmmMode,
  type FundingMode,
  type StrategyKind,
  type VenueKind,
} from "../constants.js";
import { ByteWriter } from "../crypto.js";
import {
  deriveLongPoolAddresses,
  deriveShortPoolAddresses,
  deriveVaultAddresses,
  findLpPositionPda,
  findPerpPositionPda,
} from "../pdas.js";

// ============================================================================
// Program 3: blender_vaults Instruction Builders (#[discrim = 0..12])
// ============================================================================

export interface InitShortPoolArgs {
  authority: PublicKey;
  venueMarket: PublicKey;
  quoteMint: PublicKey;
  baseMint: PublicKey;
  poolId: bigint;
  venueKind: VenueKind;
  targetLeverageBps: number;
  hardMaxLeverageBps: number;
  rebalanceDriftBps: number;
  hardMaxSlippageBps: number;
  hardMaxKeeperBountyBps: number;
  keeperBountyBps: number;
  minRebalanceIntervalSecs: number;
  maxOracleStalenessSecs: number;
  maxOracleConfBps: number;
  venueProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}

export function buildInitShortPoolIx(
  args: InitShortPoolArgs,
): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const venueProgram = args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID;
  const quoteTokenProgram = args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID;
  const shareTokenProgram = args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID;
  const { shortPool, shortShareMint, quoteVault } = deriveShortPoolAddresses(
    args.quoteMint,
    args.baseMint,
    args.poolId,
    programId,
  );
  const [perpPosition] = findPerpPositionPda(
    args.venueMarket,
    shortPool,
    venueProgram,
  );

  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.initShortPool)
    .u64(args.poolId)
    .u8(args.venueKind)
    .u32(args.targetLeverageBps)
    .u32(args.hardMaxLeverageBps)
    .u32(args.rebalanceDriftBps)
    .u16(args.hardMaxSlippageBps)
    .u16(args.hardMaxKeeperBountyBps)
    .u16(args.keeperBountyBps)
    .u32(args.minRebalanceIntervalSecs)
    .u32(args.maxOracleStalenessSecs)
    .u16(args.maxOracleConfBps)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.authority, isSigner: true, isWritable: true },
    { pubkey: shortPool, isSigner: false, isWritable: true },
    { pubkey: shortShareMint, isSigner: false, isWritable: true },
    { pubkey: quoteVault, isSigner: false, isWritable: true },
    { pubkey: args.quoteMint, isSigner: false, isWritable: false },
    { pubkey: args.baseMint, isSigner: false, isWritable: false },
    { pubkey: args.venueMarket, isSigner: false, isWritable: true },
    { pubkey: perpPosition, isSigner: false, isWritable: true },
    { pubkey: venueProgram, isSigner: false, isWritable: false },
    { pubkey: quoteTokenProgram, isSigner: false, isWritable: false },
    { pubkey: shareTokenProgram, isSigner: false, isWritable: false },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildMintShortReceiptIx(args: {
  depositor: PublicKey;
  shortPool: PublicKey;
  shortShareMint: PublicKey;
  quoteVault: PublicKey;
  quoteMint: PublicKey;
  depositorQuoteAccount: PublicKey;
  depositorShortShareAccount: PublicKey;
  venueMarket: PublicKey;
  perpPosition: PublicKey;
  venuePerpVault: PublicKey;
  quoteIn: bigint;
  minSharesOut: bigint;
  venueProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.mintShortReceipt)
    .u64(args.quoteIn)
    .u64(args.minSharesOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.depositor, isSigner: true, isWritable: false },
      { pubkey: args.shortPool, isSigner: false, isWritable: true },
      { pubkey: args.shortShareMint, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.depositorQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.depositorShortShareAccount, isSigner: false, isWritable: true },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.venuePerpVault, isSigner: false, isWritable: true },
      {
        pubkey: args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildBurnShortReceiptIx(args: {
  withdrawer: PublicKey;
  shortPool: PublicKey;
  shortShareMint: PublicKey;
  quoteVault: PublicKey;
  quoteMint: PublicKey;
  withdrawerQuoteAccount: PublicKey;
  withdrawerShortShareAccount: PublicKey;
  venueMarket: PublicKey;
  perpPosition: PublicKey;
  venuePerpVault: PublicKey;
  sharesIn: bigint;
  minQuoteOut: bigint;
  venueProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.burnShortReceipt)
    .u64(args.sharesIn)
    .u64(args.minQuoteOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.withdrawer, isSigner: true, isWritable: false },
      { pubkey: args.shortPool, isSigner: false, isWritable: true },
      { pubkey: args.shortShareMint, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.withdrawerQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.withdrawerShortShareAccount, isSigner: false, isWritable: true },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.venuePerpVault, isSigner: false, isWritable: true },
      {
        pubkey: args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildCrankRebalanceShortIx(args: {
  keeper: PublicKey;
  keeperQuoteAccount: PublicKey;
  shortPool: PublicKey;
  quoteVault: PublicKey;
  quoteMint: PublicKey;
  venueMarket: PublicKey;
  perpPosition: PublicKey;
  venuePerpVault: PublicKey;
  venueProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.crankRebalanceShort)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.keeper, isSigner: true, isWritable: false },
      { pubkey: args.keeperQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.shortPool, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.venuePerpVault, isSigner: false, isWritable: true },
      {
        pubkey: args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export interface InitVaultParams {
  vaultId: bigint;
  strategyKind: StrategyKind;
  ammMode: AmmMode;
  venueKind: VenueKind;
  fundingMode: FundingMode;
  hardMaxLeverageBps: number;
  targetLeverageBps: number;
  maxLeverageDriftBps: number;
  fundingExitBpsPerDay: number;
  fundingEnterBpsPerDay: number;
  maxOracleStalenessSecs: number;
  minRebalanceIntervalSecs: number;
  hardMaxRebalanceSlippageBps: number;
  hardMaxKeeperBountyBps: number;
  hardMaxHedgeBudgetBps: number;
  reserveBufferBps: number;
  maxDeltaDriftBps: number;
  targetDeltaTolBps: number;
  idleDriftBps: number;
  clmmRangeWidthBps: number;
  perfFeeBps: number;
  mgmtFeeBps: number;
  withdrawFeeBps: number;
  keeperBountyBps: number;
  hedgeBudgetBps: number;
  maxOracleConfBps: number;
  maxMarkDeviationBps: number;
}

export function buildInitVaultIx(args: {
  authority: PublicKey;
  feeRecipient: PublicKey;
  venueMarket: PublicKey;
  quoteMint: PublicKey;
  baseMint: PublicKey;
  shortPool: PublicKey;
  activeHedgeMarket: PublicKey;
  params: InitVaultParams;
  venueProgram?: PublicKey;
  spotAmmProgram?: PublicKey;
  binaryProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  baseTokenProgram?: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const venueProgram = args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID;
  const spotAmmProgram = args.spotAmmProgram ?? venueProgram;
  const binaryProgram = args.binaryProgram ?? BLENDER_BINARY_PROGRAM_ID;
  const quoteTokenProgram = args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID;
  const baseTokenProgram = args.baseTokenProgram ?? TOKEN_2022_PROGRAM_ID;
  const shareTokenProgram = args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID;

  const derived = deriveVaultAddresses(
    args.quoteMint,
    args.baseMint,
    args.params.vaultId,
    args.activeHedgeMarket,
    programId,
  );
  const [perpPosition] = findPerpPositionPda(args.venueMarket, derived.vault, venueProgram);
  const [lpPosition] = findLpPositionPda(args.venueMarket, derived.vault, venueProgram);

  const p = args.params;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.initVault)
    .u64(p.vaultId)
    .u8(p.strategyKind)
    .u8(p.ammMode)
    .u8(p.venueKind)
    .u8(p.fundingMode)
    .u32(p.hardMaxLeverageBps)
    .u32(p.targetLeverageBps)
    .u32(p.maxLeverageDriftBps)
    .i32(p.fundingExitBpsPerDay)
    .i32(p.fundingEnterBpsPerDay)
    .u32(p.maxOracleStalenessSecs)
    .u32(p.minRebalanceIntervalSecs)
    .u16(p.hardMaxRebalanceSlippageBps)
    .u16(p.hardMaxKeeperBountyBps)
    .u16(p.hardMaxHedgeBudgetBps)
    .u16(p.reserveBufferBps)
    .u16(p.maxDeltaDriftBps)
    .u16(p.targetDeltaTolBps)
    .u16(p.idleDriftBps)
    .u16(p.clmmRangeWidthBps)
    .u16(p.perfFeeBps)
    .u16(p.mgmtFeeBps)
    .u16(p.withdrawFeeBps)
    .u16(p.keeperBountyBps)
    .u16(p.hedgeBudgetBps)
    .u16(p.maxOracleConfBps)
    .u16(p.maxMarkDeviationBps)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.authority, isSigner: true, isWritable: true },
    { pubkey: args.feeRecipient, isSigner: false, isWritable: false },
    { pubkey: derived.vault, isSigner: false, isWritable: true },
    { pubkey: derived.shareMint, isSigner: false, isWritable: true },
    { pubkey: derived.quoteVault, isSigner: false, isWritable: true },
    { pubkey: derived.baseVault, isSigner: false, isWritable: true },
    { pubkey: derived.shortReceiptVault, isSigner: false, isWritable: true },
    { pubkey: derived.hedgeTokenVault!, isSigner: false, isWritable: true },
    { pubkey: args.quoteMint, isSigner: false, isWritable: false },
    { pubkey: args.baseMint, isSigner: false, isWritable: false },
    { pubkey: args.venueMarket, isSigner: false, isWritable: true },
    { pubkey: args.shortPool, isSigner: false, isWritable: false },
    { pubkey: perpPosition, isSigner: false, isWritable: true },
    { pubkey: lpPosition, isSigner: false, isWritable: true },
    { pubkey: args.activeHedgeMarket, isSigner: false, isWritable: false },
    { pubkey: venueProgram, isSigner: false, isWritable: false },
    { pubkey: spotAmmProgram, isSigner: false, isWritable: false },
    { pubkey: binaryProgram, isSigner: false, isWritable: false },
    { pubkey: quoteTokenProgram, isSigner: false, isWritable: false },
    { pubkey: baseTokenProgram, isSigner: false, isWritable: false },
    { pubkey: shareTokenProgram, isSigner: false, isWritable: false },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildDepositIx(args: {
  depositor: PublicKey;
  vault: PublicKey;
  shareMint: PublicKey;
  quoteVault: PublicKey;
  baseVault: PublicKey;
  quoteMint: PublicKey;
  depositorQuoteAccount: PublicKey;
  depositorShareAccount: PublicKey;
  venueMarket: PublicKey;
  perpPosition: PublicKey;
  lpPosition: PublicKey;
  shortPool: PublicKey;
  shortReceiptVault: PublicKey;
  quoteIn: bigint;
  minSharesOut: bigint;
  quoteTokenProgram?: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.deposit)
    .u64(args.quoteIn)
    .u64(args.minSharesOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.depositor, isSigner: true, isWritable: false },
      { pubkey: args.vault, isSigner: false, isWritable: true },
      { pubkey: args.shareMint, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.baseVault, isSigner: false, isWritable: false },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.depositorQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.depositorShareAccount, isSigner: false, isWritable: true },
      { pubkey: args.venueMarket, isSigner: false, isWritable: false },
      { pubkey: args.perpPosition, isSigner: false, isWritable: false },
      { pubkey: args.lpPosition, isSigner: false, isWritable: false },
      { pubkey: args.shortPool, isSigner: false, isWritable: false },
      { pubkey: args.shortReceiptVault, isSigner: false, isWritable: false },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildWithdrawIx(args: {
  withdrawer: PublicKey;
  vault: PublicKey;
  shareMint: PublicKey;
  quoteVault: PublicKey;
  baseVault: PublicKey;
  quoteMint: PublicKey;
  baseMint: PublicKey;
  withdrawerQuoteAccount: PublicKey;
  withdrawerShareAccount: PublicKey;
  venueMarket: PublicKey;
  venueBaseVault: PublicKey;
  venueQuoteVault: PublicKey;
  venuePerpVault: PublicKey;
  perpPosition: PublicKey;
  lpPosition: PublicKey;
  shortPool: PublicKey;
  shortShareMint: PublicKey;
  shortQuoteVault: PublicKey;
  shortPerpPosition: PublicKey;
  shortReceiptVault: PublicKey;
  sharesIn: bigint;
  minQuoteOut: bigint;
  venueProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  baseTokenProgram?: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.withdraw)
    .u64(args.sharesIn)
    .u64(args.minQuoteOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.withdrawer, isSigner: true, isWritable: false },
      { pubkey: args.vault, isSigner: false, isWritable: true },
      { pubkey: args.shareMint, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.baseVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.baseMint, isSigner: false, isWritable: false },
      { pubkey: args.withdrawerQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.withdrawerShareAccount, isSigner: false, isWritable: true },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.venueBaseVault, isSigner: false, isWritable: true },
      { pubkey: args.venueQuoteVault, isSigner: false, isWritable: true },
      { pubkey: args.venuePerpVault, isSigner: false, isWritable: true },
      { pubkey: args.perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.lpPosition, isSigner: false, isWritable: true },
      { pubkey: args.shortPool, isSigner: false, isWritable: true },
      { pubkey: args.shortShareMint, isSigner: false, isWritable: true },
      { pubkey: args.shortQuoteVault, isSigner: false, isWritable: true },
      { pubkey: args.shortPerpPosition, isSigner: false, isWritable: true },
      { pubkey: args.shortReceiptVault, isSigner: false, isWritable: true },
      {
        pubkey: args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.baseTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildCrankRebalanceIx(args: {
  keeper: PublicKey;
  keeperQuoteAccount: PublicKey;
  vault: PublicKey;
  quoteVault: PublicKey;
  baseVault: PublicKey;
  quoteMint: PublicKey;
  baseMint: PublicKey;
  venueMarket: PublicKey;
  venueBaseVault: PublicKey;
  venueQuoteVault: PublicKey;
  venuePerpVault: PublicKey;
  perpPosition: PublicKey;
  lpPosition: PublicKey;
  shortPool: PublicKey;
  shortShareMint: PublicKey;
  shortQuoteVault: PublicKey;
  shortPerpPosition: PublicKey;
  shortReceiptVault: PublicKey;
  venueProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  baseTokenProgram?: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter().u8(VAULTS_IX_DISCRIM.crankRebalance).toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.keeper, isSigner: true, isWritable: false },
      { pubkey: args.keeperQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.vault, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.baseVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.baseMint, isSigner: false, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.venueBaseVault, isSigner: false, isWritable: true },
      { pubkey: args.venueQuoteVault, isSigner: false, isWritable: true },
      { pubkey: args.venuePerpVault, isSigner: false, isWritable: true },
      { pubkey: args.perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.lpPosition, isSigner: false, isWritable: true },
      { pubkey: args.shortPool, isSigner: false, isWritable: true },
      { pubkey: args.shortShareMint, isSigner: false, isWritable: true },
      { pubkey: args.shortQuoteVault, isSigner: false, isWritable: true },
      { pubkey: args.shortPerpPosition, isSigner: false, isWritable: true },
      { pubkey: args.shortReceiptVault, isSigner: false, isWritable: true },
      {
        pubkey: args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.baseTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildBuyBinaryHedgeIx(args: {
  caller: PublicKey;
  vault: PublicKey;
  quoteVault: PublicKey;
  quoteMint: PublicKey;
  hedgeTokenVault: PublicKey;
  binaryMarket: PublicKey;
  binaryCollateralEscrow: PublicKey;
  binaryPassMint: PublicKey;
  binaryFailMint: PublicKey;
  binaryAmmPassVault: PublicKey;
  binaryAmmFailVault: PublicKey;
  collateralAmount: bigint;
  minHedgeTokensOut: bigint;
  binaryProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.buyBinaryHedge)
    .u64(args.collateralAmount)
    .u64(args.minHedgeTokensOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.caller, isSigner: true, isWritable: false },
      { pubkey: args.vault, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.hedgeTokenVault, isSigner: false, isWritable: true },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.binaryCollateralEscrow, isSigner: false, isWritable: true },
      { pubkey: args.binaryPassMint, isSigner: false, isWritable: true },
      { pubkey: args.binaryFailMint, isSigner: false, isWritable: true },
      { pubkey: args.binaryAmmPassVault, isSigner: false, isWritable: true },
      { pubkey: args.binaryAmmFailVault, isSigner: false, isWritable: true },
      {
        pubkey: args.binaryProgram ?? BLENDER_BINARY_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildRedeemBinaryHedgeIx(args: {
  caller: PublicKey;
  vault: PublicKey;
  quoteVault: PublicKey;
  quoteMint: PublicKey;
  hedgeTokenVault: PublicKey;
  binaryMarket: PublicKey;
  binaryCollateralEscrow: PublicKey;
  binaryWinningMint: PublicKey;
  binaryProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.redeemBinaryHedge)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.caller, isSigner: true, isWritable: false },
      { pubkey: args.vault, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.hedgeTokenVault, isSigner: false, isWritable: true },
      { pubkey: args.binaryMarket, isSigner: false, isWritable: true },
      { pubkey: args.binaryCollateralEscrow, isSigner: false, isWritable: true },
      { pubkey: args.binaryWinningMint, isSigner: false, isWritable: true },
      {
        pubkey: args.binaryProgram ?? BLENDER_BINARY_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export interface UpdateVaultParams {
  targetLeverageBps: number;
  maxLeverageDriftBps: number;
  reserveBufferBps: number;
  maxDeltaDriftBps: number;
  targetDeltaTolBps: number;
  idleDriftBps: number;
  clmmRangeWidthBps: number;
  keeperBountyBps: number;
  hedgeBudgetBps: number;
  fundingMode: FundingMode;
  fundingExitBpsPerDay: number;
  fundingEnterBpsPerDay: number;
}

export function buildUpdateVaultParamsIx(args: {
  authority: PublicKey;
  vault: PublicKey;
  params: UpdateVaultParams;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const p = args.params;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.updateVaultParams)
    .u32(p.targetLeverageBps)
    .u32(p.maxLeverageDriftBps)
    .u16(p.reserveBufferBps)
    .u16(p.maxDeltaDriftBps)
    .u16(p.targetDeltaTolBps)
    .u16(p.idleDriftBps)
    .u16(p.clmmRangeWidthBps)
    .u16(p.keeperBountyBps)
    .u16(p.hedgeBudgetBps)
    .u8(p.fundingMode)
    .i32(p.fundingExitBpsPerDay)
    .i32(p.fundingEnterBpsPerDay)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.authority, isSigner: true, isWritable: false },
      { pubkey: args.vault, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function buildSetDepositsPausedIx(args: {
  authority: PublicKey;
  vault: PublicKey;
  paused: boolean;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.setDepositsPaused)
    .bool(args.paused)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.authority, isSigner: true, isWritable: false },
      { pubkey: args.vault, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function buildHarvestFeesIx(args: {
  caller: PublicKey;
  vault: PublicKey;
  shareMint: PublicKey;
  feeRecipientShareAccount: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter().u8(VAULTS_IX_DISCRIM.harvestFees).toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.caller, isSigner: true, isWritable: false },
      { pubkey: args.vault, isSigner: false, isWritable: true },
      { pubkey: args.shareMint, isSigner: false, isWritable: true },
      { pubkey: args.feeRecipientShareAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

// ============================================================================
// Additive: Tokenized Levered LONG Pool (bLONG-Lx) Instructions (#[discrim = 13..16])
// Permissionless for ANY quoteMint & ANY baseMint!
// ============================================================================

export type InitLongPoolArgs = InitShortPoolArgs;

export function buildInitLongPoolIx(
  args: InitLongPoolArgs,
): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const venueProgram = args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID;
  const quoteTokenProgram = args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID;
  const shareTokenProgram = args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID;
  const { longPool, longShareMint, quoteVault } = deriveLongPoolAddresses(
    args.quoteMint,
    args.baseMint,
    args.poolId,
    programId,
  );
  const [perpPosition] = findPerpPositionPda(
    args.venueMarket,
    longPool,
    venueProgram,
  );

  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.initLongPool)
    .u64(args.poolId)
    .u8(args.venueKind)
    .u32(args.targetLeverageBps)
    .u32(args.hardMaxLeverageBps)
    .u32(args.rebalanceDriftBps)
    .u16(args.hardMaxSlippageBps)
    .u16(args.hardMaxKeeperBountyBps)
    .u16(args.keeperBountyBps)
    .u32(args.minRebalanceIntervalSecs)
    .u32(args.maxOracleStalenessSecs)
    .u16(args.maxOracleConfBps)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.authority, isSigner: true, isWritable: true },
    { pubkey: longPool, isSigner: false, isWritable: true },
    { pubkey: longShareMint, isSigner: false, isWritable: true },
    { pubkey: quoteVault, isSigner: false, isWritable: true },
    { pubkey: args.quoteMint, isSigner: false, isWritable: false },
    { pubkey: args.baseMint, isSigner: false, isWritable: false },
    { pubkey: args.venueMarket, isSigner: false, isWritable: true },
    { pubkey: perpPosition, isSigner: false, isWritable: true },
    { pubkey: venueProgram, isSigner: false, isWritable: false },
    { pubkey: quoteTokenProgram, isSigner: false, isWritable: false },
    { pubkey: shareTokenProgram, isSigner: false, isWritable: false },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildMintLongReceiptIx(args: {
  depositor: PublicKey;
  longPool: PublicKey;
  longShareMint: PublicKey;
  quoteVault: PublicKey;
  quoteMint: PublicKey;
  depositorQuoteAccount: PublicKey;
  depositorLongShareAccount: PublicKey;
  venueMarket: PublicKey;
  perpPosition: PublicKey;
  venuePerpVault: PublicKey;
  quoteIn: bigint;
  minSharesOut: bigint;
  venueProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.mintLongReceipt)
    .u64(args.quoteIn)
    .u64(args.minSharesOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.depositor, isSigner: true, isWritable: false },
      { pubkey: args.longPool, isSigner: false, isWritable: true },
      { pubkey: args.longShareMint, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.depositorQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.depositorLongShareAccount, isSigner: false, isWritable: true },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.venuePerpVault, isSigner: false, isWritable: true },
      {
        pubkey: args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildBurnLongReceiptIx(args: {
  withdrawer: PublicKey;
  longPool: PublicKey;
  longShareMint: PublicKey;
  quoteVault: PublicKey;
  quoteMint: PublicKey;
  withdrawerQuoteAccount: PublicKey;
  withdrawerLongShareAccount: PublicKey;
  venueMarket: PublicKey;
  perpPosition: PublicKey;
  venuePerpVault: PublicKey;
  sharesIn: bigint;
  minQuoteOut: bigint;
  venueProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  shareTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.burnLongReceipt)
    .u64(args.sharesIn)
    .u64(args.minQuoteOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.withdrawer, isSigner: true, isWritable: false },
      { pubkey: args.longPool, isSigner: false, isWritable: true },
      { pubkey: args.longShareMint, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.withdrawerQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.withdrawerLongShareAccount, isSigner: false, isWritable: true },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.venuePerpVault, isSigner: false, isWritable: true },
      {
        pubkey: args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.shareTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildCrankRebalanceLongIx(args: {
  keeper: PublicKey;
  keeperQuoteAccount: PublicKey;
  longPool: PublicKey;
  quoteVault: PublicKey;
  quoteMint: PublicKey;
  venueMarket: PublicKey;
  perpPosition: PublicKey;
  venuePerpVault: PublicKey;
  venueProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VAULTS_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VAULTS_IX_DISCRIM.crankRebalanceLong)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.keeper, isSigner: true, isWritable: false },
      { pubkey: args.keeperQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.longPool, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.venuePerpVault, isSigner: false, isWritable: true },
      {
        pubkey: args.venueProgram ?? BLENDER_VENUE_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}
