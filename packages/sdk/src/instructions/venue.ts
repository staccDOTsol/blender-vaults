import {
  PublicKey,
  TransactionInstruction,
  type AccountMeta,
} from "@solana/web3.js";
import {
  BLENDER_VENUE_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  VENUE_IX_DISCRIM,
  type VenueAmmKind,
} from "../constants.js";
import { ByteWriter } from "../crypto.js";
import {
  deriveVenueBankAddresses,
  deriveVenueMarketAddresses,
  findBankPositionPda,
  findLpPositionPda,
  findPerpPositionPda,
} from "../pdas.js";

// ============================================================================
// Program 1: blender_venue Instruction Builders (#[discrim = 0..12])
// ============================================================================

export interface InitVenueMarketArgs {
  authority: PublicKey;
  baseMint: PublicKey;
  quoteMint: PublicKey;
  authorityBaseAta: PublicKey;
  authorityQuoteAta: PublicKey;
  oracleFeed: PublicKey;
  oraclePriceE6: bigint;
  markPriceE6: bigint;
  fundingRateBpsPerDay: bigint;
  maintMarginBps: number;
  initMarginBps: number;
  perpTakerFeeBps: number;
  ammFeeBps: number;
  ammKind: VenueAmmKind;
  initialBaseDeposit: bigint;
  initialQuoteDeposit: bigint;
  baseTokenProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  programId?: PublicKey;
}

export function buildInitVenueMarketIx(
  args: InitVenueMarketArgs,
): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const baseTokenProgram = args.baseTokenProgram ?? TOKEN_2022_PROGRAM_ID;
  const quoteTokenProgram = args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID;
  const { venueMarket, baseVault, quoteVault, perpVault } =
    deriveVenueMarketAddresses(args.baseMint, args.quoteMint, programId);

  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.initVenueMarket)
    .u64(args.oraclePriceE6)
    .u64(args.markPriceE6)
    .i64(args.fundingRateBpsPerDay)
    .u16(args.maintMarginBps)
    .u16(args.initMarginBps)
    .u16(args.perpTakerFeeBps)
    .u16(args.ammFeeBps)
    .u8(args.ammKind)
    .u64(args.initialBaseDeposit)
    .u64(args.initialQuoteDeposit)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.authority, isSigner: true, isWritable: true },
    { pubkey: venueMarket, isSigner: false, isWritable: true },
    { pubkey: args.baseMint, isSigner: false, isWritable: false },
    { pubkey: args.quoteMint, isSigner: false, isWritable: false },
    { pubkey: baseVault, isSigner: false, isWritable: true },
    { pubkey: quoteVault, isSigner: false, isWritable: true },
    { pubkey: perpVault, isSigner: false, isWritable: true },
    { pubkey: args.authorityBaseAta, isSigner: false, isWritable: true },
    { pubkey: args.authorityQuoteAta, isSigner: false, isWritable: true },
    { pubkey: args.oracleFeed, isSigner: false, isWritable: false },
    { pubkey: baseTokenProgram, isSigner: false, isWritable: false },
    { pubkey: quoteTokenProgram, isSigner: false, isWritable: false },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export interface UpdateOracleAndFundingArgs {
  authority: PublicKey;
  venueMarket: PublicKey;
  oraclePriceE6: bigint;
  confBps: number;
  markPriceE6: bigint;
  fundingRateBpsPerDay: bigint;
  oracleFeed?: PublicKey;
  programId?: PublicKey;
}

export function buildUpdateOracleAndFundingIx(
  args: UpdateOracleAndFundingArgs,
): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.updateOracleAndFunding)
    .u64(args.oraclePriceE6)
    .u16(args.confBps)
    .u64(args.markPriceE6)
    .i64(args.fundingRateBpsPerDay)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.authority, isSigner: true, isWritable: false },
    { pubkey: args.venueMarket, isSigner: false, isWritable: true },
  ];
  if (args.oracleFeed) {
    keys.push({ pubkey: args.oracleFeed, isSigner: false, isWritable: false });
  }
  return new TransactionInstruction({ programId, keys, data });
}

export function buildAccrueFundingIx(args: {
  venueMarket: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const data = new ByteWriter().u8(VENUE_IX_DISCRIM.accrueFunding).toBuffer();
  return new TransactionInstruction({
    programId,
    keys: [{ pubkey: args.venueMarket, isSigner: false, isWritable: true }],
    data,
  });
}

export function buildInitPerpPositionIx(args: {
  payer: PublicKey;
  owner: PublicKey;
  venueMarket: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const [perpPosition] = findPerpPositionPda(args.venueMarket, args.owner, programId);
  const data = new ByteWriter().u8(VENUE_IX_DISCRIM.initPerpPosition).toBuffer();
  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.payer, isSigner: true, isWritable: true },
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: false },
      { pubkey: perpPosition, isSigner: false, isWritable: true },
      { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function buildDepositPerpMarginIx(args: {
  owner: PublicKey;
  venueMarket: PublicKey;
  perpVault: PublicKey;
  ownerQuoteAccount: PublicKey;
  quoteMint: PublicKey;
  amount: bigint;
  quoteTokenProgram?: PublicKey;
  perpPosition?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const perpPosition =
    args.perpPosition ??
    findPerpPositionPda(args.venueMarket, args.owner, programId)[0];
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.depositPerpMargin)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.perpVault, isSigner: false, isWritable: true },
      { pubkey: args.ownerQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildWithdrawPerpMarginIx(args: {
  owner: PublicKey;
  venueMarket: PublicKey;
  perpVault: PublicKey;
  ownerQuoteAccount: PublicKey;
  quoteMint: PublicKey;
  amount: bigint;
  quoteTokenProgram?: PublicKey;
  perpPosition?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const perpPosition =
    args.perpPosition ??
    findPerpPositionPda(args.venueMarket, args.owner, programId)[0];
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.withdrawPerpMargin)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.perpVault, isSigner: false, isWritable: true },
      { pubkey: args.ownerQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildModifyPerpPositionIx(args: {
  owner: PublicKey;
  venueMarket: PublicKey;
  deltaBase: bigint;
  maxSlippageBps: number;
  perpPosition?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const perpPosition =
    args.perpPosition ??
    findPerpPositionPda(args.venueMarket, args.owner, programId)[0];
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.modifyPerpPosition)
    .i64(args.deltaBase)
    .u16(args.maxSlippageBps)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: perpPosition, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function buildSpotSwapIx(args: {
  trader: PublicKey;
  venueMarket: PublicKey;
  baseVault: PublicKey;
  quoteVault: PublicKey;
  traderBaseAccount: PublicKey;
  traderQuoteAccount: PublicKey;
  baseMint: PublicKey;
  quoteMint: PublicKey;
  amountIn: bigint;
  baseToQuote: boolean;
  minAmountOut: bigint;
  baseTokenProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.spotSwap)
    .u64(args.amountIn)
    .bool(args.baseToQuote)
    .u64(args.minAmountOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.trader, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.baseVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.traderBaseAccount, isSigner: false, isWritable: true },
      { pubkey: args.traderQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.baseMint, isSigner: false, isWritable: false },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      {
        pubkey: args.baseTokenProgram ?? TOKEN_2022_PROGRAM_ID,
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

export function buildInitLpPositionIx(args: {
  payer: PublicKey;
  owner: PublicKey;
  venueMarket: PublicKey;
  sqrtPriceLowerX64: bigint;
  sqrtPriceUpperX64: bigint;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const [lpPosition] = findLpPositionPda(args.venueMarket, args.owner, programId);
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.initLpPosition)
    .u128(args.sqrtPriceLowerX64)
    .u128(args.sqrtPriceUpperX64)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.payer, isSigner: true, isWritable: true },
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: false },
      { pubkey: lpPosition, isSigner: false, isWritable: true },
      { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function buildAddLpLiquidityIx(args: {
  owner: PublicKey;
  venueMarket: PublicKey;
  baseVault: PublicKey;
  quoteVault: PublicKey;
  ownerBaseAccount: PublicKey;
  ownerQuoteAccount: PublicKey;
  baseMint: PublicKey;
  quoteMint: PublicKey;
  liquidityDelta: bigint;
  maxBaseIn: bigint;
  maxQuoteIn: bigint;
  lpPosition?: PublicKey;
  baseTokenProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const lpPosition =
    args.lpPosition ?? findLpPositionPda(args.venueMarket, args.owner, programId)[0];
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.addLpLiquidity)
    .u128(args.liquidityDelta)
    .u64(args.maxBaseIn)
    .u64(args.maxQuoteIn)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: lpPosition, isSigner: false, isWritable: true },
      { pubkey: args.baseVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.ownerBaseAccount, isSigner: false, isWritable: true },
      { pubkey: args.ownerQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.baseMint, isSigner: false, isWritable: false },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      {
        pubkey: args.baseTokenProgram ?? TOKEN_2022_PROGRAM_ID,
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

export function buildRemoveLpLiquidityIx(args: {
  owner: PublicKey;
  venueMarket: PublicKey;
  baseVault: PublicKey;
  quoteVault: PublicKey;
  ownerBaseAccount: PublicKey;
  ownerQuoteAccount: PublicKey;
  baseMint: PublicKey;
  quoteMint: PublicKey;
  liquidityDelta: bigint;
  minBaseOut: bigint;
  minQuoteOut: bigint;
  lpPosition?: PublicKey;
  baseTokenProgram?: PublicKey;
  quoteTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const lpPosition =
    args.lpPosition ?? findLpPositionPda(args.venueMarket, args.owner, programId)[0];
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.removeLpLiquidity)
    .u128(args.liquidityDelta)
    .u64(args.minBaseOut)
    .u64(args.minQuoteOut)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: lpPosition, isSigner: false, isWritable: true },
      { pubkey: args.baseVault, isSigner: false, isWritable: true },
      { pubkey: args.quoteVault, isSigner: false, isWritable: true },
      { pubkey: args.ownerBaseAccount, isSigner: false, isWritable: true },
      { pubkey: args.ownerQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.baseMint, isSigner: false, isWritable: false },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      {
        pubkey: args.baseTokenProgram ?? TOKEN_2022_PROGRAM_ID,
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

export function buildRecenterLpRangeIx(args: {
  owner: PublicKey;
  venueMarket: PublicKey;
  newSqrtLowerX64: bigint;
  newSqrtUpperX64: bigint;
  lpPosition?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const lpPosition =
    args.lpPosition ?? findLpPositionPda(args.venueMarket, args.owner, programId)[0];
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.recenterLpRange)
    .u128(args.newSqrtLowerX64)
    .u128(args.newSqrtUpperX64)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: false },
      { pubkey: lpPosition, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function buildLiquidatePerpPositionIx(args: {
  liquidator: PublicKey;
  venueMarket: PublicKey;
  perpPosition: PublicKey;
  perpVault: PublicKey;
  liquidatorQuoteAccount: PublicKey;
  quoteMint: PublicKey;
  quoteTokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.liquidatePerpPosition)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.liquidator, isSigner: true, isWritable: false },
      { pubkey: args.venueMarket, isSigner: false, isWritable: true },
      { pubkey: args.perpPosition, isSigner: false, isWritable: true },
      { pubkey: args.perpVault, isSigner: false, isWritable: true },
      { pubkey: args.liquidatorQuoteAccount, isSigner: false, isWritable: true },
      { pubkey: args.quoteMint, isSigner: false, isWritable: false },
      {
        pubkey: args.quoteTokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

// ============================================================================
// Additive: Permissionless Any-Mint Lending Banks (VenueBank, #[discrim = 13..18])
// Exact match to programs/blender-venue/src/instructions/bank.rs!
// ============================================================================

export function buildInitBankIx(args: {
  payer: PublicKey;
  mint: PublicKey;
  baseRateBps: number;
  slopeRateBps: number;
  maxUtilizationBps: number;
  collateralWeightBps: number;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const { venueBank, bankVault } = deriveVenueBankAddresses(args.mint, programId);
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.initBank)
    .u16(args.baseRateBps)
    .u16(args.slopeRateBps)
    .u16(args.maxUtilizationBps)
    .u16(args.collateralWeightBps)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.payer, isSigner: true, isWritable: true },
      { pubkey: venueBank, isSigner: false, isWritable: true },
      { pubkey: args.mint, isSigner: false, isWritable: false },
      { pubkey: bankVault, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function buildInitBankPositionIx(args: {
  payer: PublicKey;
  owner: PublicKey;
  mint: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const { venueBank } = deriveVenueBankAddresses(args.mint, programId);
  const [bankPosition] = findBankPositionPda(venueBank, args.owner, programId);
  const data = new ByteWriter().u8(VENUE_IX_DISCRIM.initBankPosition).toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.payer, isSigner: true, isWritable: true },
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: venueBank, isSigner: false, isWritable: false },
      { pubkey: bankPosition, isSigner: false, isWritable: true },
      { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function buildDepositBankIx(args: {
  owner: PublicKey;
  mint: PublicKey;
  ownerTokenAccount: PublicKey;
  amount: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const { venueBank, bankVault } = deriveVenueBankAddresses(args.mint, programId);
  const [bankPosition] = findBankPositionPda(venueBank, args.owner, programId);
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.depositBank)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: venueBank, isSigner: false, isWritable: true },
      { pubkey: bankPosition, isSigner: false, isWritable: true },
      { pubkey: bankVault, isSigner: false, isWritable: true },
      { pubkey: args.ownerTokenAccount, isSigner: false, isWritable: true },
      { pubkey: args.mint, isSigner: false, isWritable: false },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildBorrowBankIx(args: {
  owner: PublicKey;
  mint: PublicKey;
  ownerTokenAccount: PublicKey;
  amount: bigint;
  tokenProgram?: PublicKey;
  /** Optional cross-bank collateral accounts: [collBank, collPos, venueMarket] */
  remainingAccounts?: AccountMeta[];
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const { venueBank, bankVault } = deriveVenueBankAddresses(args.mint, programId);
  const [bankPosition] = findBankPositionPda(venueBank, args.owner, programId);
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.borrowBank)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: venueBank, isSigner: false, isWritable: true },
      { pubkey: bankPosition, isSigner: false, isWritable: true },
      { pubkey: bankVault, isSigner: false, isWritable: true },
      { pubkey: args.ownerTokenAccount, isSigner: false, isWritable: true },
      { pubkey: args.mint, isSigner: false, isWritable: false },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      ...(args.remainingAccounts ?? []),
    ],
    data,
  });
}

export function buildRepayBankIx(args: {
  owner: PublicKey;
  mint: PublicKey;
  ownerTokenAccount: PublicKey;
  amount: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const { venueBank, bankVault } = deriveVenueBankAddresses(args.mint, programId);
  const [bankPosition] = findBankPositionPda(venueBank, args.owner, programId);
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.repayBank)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: venueBank, isSigner: false, isWritable: true },
      { pubkey: bankPosition, isSigner: false, isWritable: true },
      { pubkey: bankVault, isSigner: false, isWritable: true },
      { pubkey: args.ownerTokenAccount, isSigner: false, isWritable: true },
      { pubkey: args.mint, isSigner: false, isWritable: false },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildWithdrawBankIx(args: {
  owner: PublicKey;
  mint: PublicKey;
  ownerTokenAccount: PublicKey;
  amount: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? BLENDER_VENUE_PROGRAM_ID;
  const { venueBank, bankVault } = deriveVenueBankAddresses(args.mint, programId);
  const [bankPosition] = findBankPositionPda(venueBank, args.owner, programId);
  const data = new ByteWriter()
    .u8(VENUE_IX_DISCRIM.withdrawBank)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: venueBank, isSigner: false, isWritable: true },
      { pubkey: bankPosition, isSigner: false, isWritable: true },
      { pubkey: bankVault, isSigner: false, isWritable: true },
      { pubkey: args.ownerTokenAccount, isSigner: false, isWritable: true },
      { pubkey: args.mint, isSigner: false, isWritable: false },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}
