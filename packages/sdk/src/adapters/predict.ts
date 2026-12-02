import {
  Connection,
  PublicKey,
  TransactionInstruction,
  type AccountMeta,
} from "@solana/web3.js";
import {
  PREDICT_DEVNET_USDG_MINT,
  PREDICT_PM_AMM_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
} from "../constants.js";
import {
  anchorInstructionDiscriminator,
  ByteWriter,
  u64ToLeBytes,
  utf8Bytes,
} from "../crypto.js";

// ============================================================================
// $PREDICT pm-AMM Adapter (EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV)
// Devnet USDG (Token-2022): 4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7
// Exact Anchor discriminators: sha256("global:<ix>")[..8]
// Permissionless: accepts any SPL / Token-2022 collateralMint!
// ============================================================================

export const PREDICT_IX_NAMES = [
  "create_market",
  "initialize_pool",
  "buy_outcome_tokens",
  "sell_outcome_tokens",
  "swap",
  "add_liquidity",
  "remove_liquidity",
  "resolve_market",
  "redeem",
] as const;

export type PredictIxName = (typeof PREDICT_IX_NAMES)[number];

export const PREDICT_DISCRIMINATORS: Record<PredictIxName, Uint8Array> = {
  create_market: anchorInstructionDiscriminator("create_market"),
  initialize_pool: anchorInstructionDiscriminator("initialize_pool"),
  buy_outcome_tokens: anchorInstructionDiscriminator("buy_outcome_tokens"),
  sell_outcome_tokens: anchorInstructionDiscriminator("sell_outcome_tokens"),
  swap: anchorInstructionDiscriminator("swap"),
  add_liquidity: anchorInstructionDiscriminator("add_liquidity"),
  remove_liquidity: anchorInstructionDiscriminator("remove_liquidity"),
  resolve_market: anchorInstructionDiscriminator("resolve_market"),
  redeem: anchorInstructionDiscriminator("redeem"),
};

// ============================================================================
// $PREDICT pm-AMM PDA Derivations
// ============================================================================

export function findPredictMarketPda(
  marketSeed: Uint8Array | bigint | number,
  programId: PublicKey = PREDICT_PM_AMM_PROGRAM_ID,
): readonly [PublicKey, number] {
  const seedBytes =
    marketSeed instanceof Uint8Array ? marketSeed : u64ToLeBytes(marketSeed);
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("market"), seedBytes],
    programId,
  );
}

export function findPredictPoolPda(
  market: PublicKey,
  programId: PublicKey = PREDICT_PM_AMM_PROGRAM_ID,
): readonly [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("pool"), market.toBytes()],
    programId,
  );
}

export function findPredictYesMintPda(
  market: PublicKey,
  programId: PublicKey = PREDICT_PM_AMM_PROGRAM_ID,
): readonly [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("yes_mint"), market.toBytes()],
    programId,
  );
}

export function findPredictNoMintPda(
  market: PublicKey,
  programId: PublicKey = PREDICT_PM_AMM_PROGRAM_ID,
): readonly [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("no_mint"), market.toBytes()],
    programId,
  );
}

export function findPredictCollateralVaultPda(
  market: PublicKey,
  programId: PublicKey = PREDICT_PM_AMM_PROGRAM_ID,
): readonly [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("collateral_vault"), market.toBytes()],
    programId,
  );
}

export function findPredictLpMintPda(
  pool: PublicKey,
  programId: PublicKey = PREDICT_PM_AMM_PROGRAM_ID,
): readonly [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [utf8Bytes("lp_mint"), pool.toBytes()],
    programId,
  );
}

export function derivePredictMarketAddresses(
  marketSeed: Uint8Array | bigint | number,
  programId: PublicKey = PREDICT_PM_AMM_PROGRAM_ID,
) {
  const [market, marketBump] = findPredictMarketPda(marketSeed, programId);
  const [pool, poolBump] = findPredictPoolPda(market, programId);
  const [yesMint, yesMintBump] = findPredictYesMintPda(market, programId);
  const [noMint, noMintBump] = findPredictNoMintPda(market, programId);
  const [collateralVault, collateralVaultBump] = findPredictCollateralVaultPda(
    market,
    programId,
  );
  const [lpMint, lpMintBump] = findPredictLpMintPda(pool, programId);
  return {
    market,
    marketBump,
    pool,
    poolBump,
    yesMint,
    yesMintBump,
    noMint,
    noMintBump,
    collateralVault,
    collateralVaultBump,
    lpMint,
    lpMintBump,
  };
}

// ============================================================================
// $PREDICT pm-AMM Instruction Builders (All 9 Instructions)
// ============================================================================

export function buildPredictCreateMarketIx(args: {
  creator: PublicKey;
  market: PublicKey;
  collateralMint?: PublicKey;
  collateralVault: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  resolver: PublicKey;
  marketId: bigint;
  question: string;
  expiryTs: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PREDICT_PM_AMM_PROGRAM_ID;
  const collateralMint = args.collateralMint ?? PREDICT_DEVNET_USDG_MINT;
  const tokenProgram = args.tokenProgram ?? TOKEN_2022_PROGRAM_ID;

  const data = new ByteWriter()
    .fixedBytes(PREDICT_DISCRIMINATORS.create_market, 8)
    .u64(args.marketId)
    .borshString(args.question)
    .i64(args.expiryTs)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.creator, isSigner: true, isWritable: true },
    { pubkey: args.market, isSigner: false, isWritable: true },
    { pubkey: collateralMint, isSigner: false, isWritable: false },
    { pubkey: args.collateralVault, isSigner: false, isWritable: true },
    { pubkey: args.yesMint, isSigner: false, isWritable: true },
    { pubkey: args.noMint, isSigner: false, isWritable: true },
    { pubkey: args.resolver, isSigner: false, isWritable: false },
    { pubkey: tokenProgram, isSigner: false, isWritable: false },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildPredictInitializePoolIx(args: {
  payer: PublicKey;
  market: PublicKey;
  pool: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  poolYesVault: PublicKey;
  poolNoVault: PublicKey;
  lpMint: PublicKey;
  initialLiquidityL: bigint;
  feeBps: number;
  isDynamic: boolean;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PREDICT_PM_AMM_PROGRAM_ID;
  const tokenProgram = args.tokenProgram ?? TOKEN_2022_PROGRAM_ID;

  const data = new ByteWriter()
    .fixedBytes(PREDICT_DISCRIMINATORS.initialize_pool, 8)
    .u64(args.initialLiquidityL)
    .u16(args.feeBps)
    .bool(args.isDynamic)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.payer, isSigner: true, isWritable: true },
    { pubkey: args.market, isSigner: false, isWritable: true },
    { pubkey: args.pool, isSigner: false, isWritable: true },
    { pubkey: args.yesMint, isSigner: false, isWritable: false },
    { pubkey: args.noMint, isSigner: false, isWritable: false },
    { pubkey: args.poolYesVault, isSigner: false, isWritable: true },
    { pubkey: args.poolNoVault, isSigner: false, isWritable: true },
    { pubkey: args.lpMint, isSigner: false, isWritable: true },
    { pubkey: tokenProgram, isSigner: false, isWritable: false },
    { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildPredictBuyOutcomeTokensIx(args: {
  trader: PublicKey;
  market: PublicKey;
  pool: PublicKey;
  collateralMint?: PublicKey;
  collateralVault: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  poolYesVault: PublicKey;
  poolNoVault: PublicKey;
  traderCollateralAccount: PublicKey;
  traderOutcomeAccount: PublicKey;
  collateralIn: bigint;
  buyYes: boolean;
  minOutcomeOut: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PREDICT_PM_AMM_PROGRAM_ID;
  const collateralMint = args.collateralMint ?? PREDICT_DEVNET_USDG_MINT;
  const tokenProgram = args.tokenProgram ?? TOKEN_2022_PROGRAM_ID;

  const data = new ByteWriter()
    .fixedBytes(PREDICT_DISCRIMINATORS.buy_outcome_tokens, 8)
    .u64(args.collateralIn)
    .bool(args.buyYes)
    .u64(args.minOutcomeOut)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.trader, isSigner: true, isWritable: true },
    { pubkey: args.market, isSigner: false, isWritable: true },
    { pubkey: args.pool, isSigner: false, isWritable: true },
    { pubkey: collateralMint, isSigner: false, isWritable: false },
    { pubkey: args.collateralVault, isSigner: false, isWritable: true },
    { pubkey: args.yesMint, isSigner: false, isWritable: true },
    { pubkey: args.noMint, isSigner: false, isWritable: true },
    { pubkey: args.poolYesVault, isSigner: false, isWritable: true },
    { pubkey: args.poolNoVault, isSigner: false, isWritable: true },
    { pubkey: args.traderCollateralAccount, isSigner: false, isWritable: true },
    { pubkey: args.traderOutcomeAccount, isSigner: false, isWritable: true },
    { pubkey: tokenProgram, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildPredictSellOutcomeTokensIx(args: {
  trader: PublicKey;
  market: PublicKey;
  pool: PublicKey;
  collateralMint?: PublicKey;
  collateralVault: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  poolYesVault: PublicKey;
  poolNoVault: PublicKey;
  traderOutcomeAccount: PublicKey;
  traderCollateralAccount: PublicKey;
  outcomeIn: bigint;
  sellYes: boolean;
  minCollateralOut: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PREDICT_PM_AMM_PROGRAM_ID;
  const collateralMint = args.collateralMint ?? PREDICT_DEVNET_USDG_MINT;
  const tokenProgram = args.tokenProgram ?? TOKEN_2022_PROGRAM_ID;

  const data = new ByteWriter()
    .fixedBytes(PREDICT_DISCRIMINATORS.sell_outcome_tokens, 8)
    .u64(args.outcomeIn)
    .bool(args.sellYes)
    .u64(args.minCollateralOut)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.trader, isSigner: true, isWritable: true },
    { pubkey: args.market, isSigner: false, isWritable: true },
    { pubkey: args.pool, isSigner: false, isWritable: true },
    { pubkey: collateralMint, isSigner: false, isWritable: false },
    { pubkey: args.collateralVault, isSigner: false, isWritable: true },
    { pubkey: args.yesMint, isSigner: false, isWritable: true },
    { pubkey: args.noMint, isSigner: false, isWritable: true },
    { pubkey: args.poolYesVault, isSigner: false, isWritable: true },
    { pubkey: args.poolNoVault, isSigner: false, isWritable: true },
    { pubkey: args.traderOutcomeAccount, isSigner: false, isWritable: true },
    { pubkey: args.traderCollateralAccount, isSigner: false, isWritable: true },
    { pubkey: tokenProgram, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildPredictSwapIx(args: {
  trader: PublicKey;
  market: PublicKey;
  pool: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  poolYesVault: PublicKey;
  poolNoVault: PublicKey;
  traderYesAccount: PublicKey;
  traderNoAccount: PublicKey;
  amountIn: bigint;
  yesToNo: boolean;
  minAmountOut: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PREDICT_PM_AMM_PROGRAM_ID;
  const tokenProgram = args.tokenProgram ?? TOKEN_2022_PROGRAM_ID;

  const data = new ByteWriter()
    .fixedBytes(PREDICT_DISCRIMINATORS.swap, 8)
    .u64(args.amountIn)
    .bool(args.yesToNo)
    .u64(args.minAmountOut)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.trader, isSigner: true, isWritable: false },
    { pubkey: args.market, isSigner: false, isWritable: false },
    { pubkey: args.pool, isSigner: false, isWritable: true },
    { pubkey: args.yesMint, isSigner: false, isWritable: false },
    { pubkey: args.noMint, isSigner: false, isWritable: false },
    { pubkey: args.poolYesVault, isSigner: false, isWritable: true },
    { pubkey: args.poolNoVault, isSigner: false, isWritable: true },
    { pubkey: args.traderYesAccount, isSigner: false, isWritable: true },
    { pubkey: args.traderNoAccount, isSigner: false, isWritable: true },
    { pubkey: tokenProgram, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildPredictAddLiquidityIx(args: {
  provider: PublicKey;
  market: PublicKey;
  pool: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  poolYesVault: PublicKey;
  poolNoVault: PublicKey;
  lpMint: PublicKey;
  providerYesAccount: PublicKey;
  providerNoAccount: PublicKey;
  providerLpAccount: PublicKey;
  yesAmount: bigint;
  noAmount: bigint;
  minLpOut: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PREDICT_PM_AMM_PROGRAM_ID;
  const tokenProgram = args.tokenProgram ?? TOKEN_2022_PROGRAM_ID;

  const data = new ByteWriter()
    .fixedBytes(PREDICT_DISCRIMINATORS.add_liquidity, 8)
    .u64(args.yesAmount)
    .u64(args.noAmount)
    .u64(args.minLpOut)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.provider, isSigner: true, isWritable: false },
    { pubkey: args.market, isSigner: false, isWritable: false },
    { pubkey: args.pool, isSigner: false, isWritable: true },
    { pubkey: args.yesMint, isSigner: false, isWritable: false },
    { pubkey: args.noMint, isSigner: false, isWritable: false },
    { pubkey: args.poolYesVault, isSigner: false, isWritable: true },
    { pubkey: args.poolNoVault, isSigner: false, isWritable: true },
    { pubkey: args.lpMint, isSigner: false, isWritable: true },
    { pubkey: args.providerYesAccount, isSigner: false, isWritable: true },
    { pubkey: args.providerNoAccount, isSigner: false, isWritable: true },
    { pubkey: args.providerLpAccount, isSigner: false, isWritable: true },
    { pubkey: tokenProgram, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildPredictRemoveLiquidityIx(args: {
  provider: PublicKey;
  market: PublicKey;
  pool: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  poolYesVault: PublicKey;
  poolNoVault: PublicKey;
  lpMint: PublicKey;
  providerYesAccount: PublicKey;
  providerNoAccount: PublicKey;
  providerLpAccount: PublicKey;
  lpAmount: bigint;
  minYesOut: bigint;
  minNoOut: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PREDICT_PM_AMM_PROGRAM_ID;
  const tokenProgram = args.tokenProgram ?? TOKEN_2022_PROGRAM_ID;

  const data = new ByteWriter()
    .fixedBytes(PREDICT_DISCRIMINATORS.remove_liquidity, 8)
    .u64(args.lpAmount)
    .u64(args.minYesOut)
    .u64(args.minNoOut)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.provider, isSigner: true, isWritable: false },
    { pubkey: args.market, isSigner: false, isWritable: false },
    { pubkey: args.pool, isSigner: false, isWritable: true },
    { pubkey: args.yesMint, isSigner: false, isWritable: false },
    { pubkey: args.noMint, isSigner: false, isWritable: false },
    { pubkey: args.poolYesVault, isSigner: false, isWritable: true },
    { pubkey: args.poolNoVault, isSigner: false, isWritable: true },
    { pubkey: args.lpMint, isSigner: false, isWritable: true },
    { pubkey: args.providerYesAccount, isSigner: false, isWritable: true },
    { pubkey: args.providerNoAccount, isSigner: false, isWritable: true },
    { pubkey: args.providerLpAccount, isSigner: false, isWritable: true },
    { pubkey: tokenProgram, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export function buildPredictResolveMarketIx(args: {
  resolver: PublicKey;
  market: PublicKey;
  outcomeYes: boolean;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PREDICT_PM_AMM_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(PREDICT_DISCRIMINATORS.resolve_market, 8)
    .bool(args.outcomeYes)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.resolver, isSigner: true, isWritable: false },
      { pubkey: args.market, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function buildPredictRedeemIx(args: {
  holder: PublicKey;
  market: PublicKey;
  collateralMint?: PublicKey;
  collateralVault: PublicKey;
  winningMint: PublicKey;
  holderWinningAccount: PublicKey;
  holderCollateralAccount: PublicKey;
  amount: bigint;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? PREDICT_PM_AMM_PROGRAM_ID;
  const collateralMint = args.collateralMint ?? PREDICT_DEVNET_USDG_MINT;
  const tokenProgram = args.tokenProgram ?? TOKEN_2022_PROGRAM_ID;

  const data = new ByteWriter()
    .fixedBytes(PREDICT_DISCRIMINATORS.redeem, 8)
    .u64(args.amount)
    .toBuffer();

  const keys: AccountMeta[] = [
    { pubkey: args.holder, isSigner: true, isWritable: false },
    { pubkey: args.market, isSigner: false, isWritable: true },
    { pubkey: collateralMint, isSigner: false, isWritable: false },
    { pubkey: args.collateralVault, isSigner: false, isWritable: true },
    { pubkey: args.winningMint, isSigner: false, isWritable: true },
    { pubkey: args.holderWinningAccount, isSigner: false, isWritable: true },
    { pubkey: args.holderCollateralAccount, isSigner: false, isWritable: true },
    { pubkey: tokenProgram, isSigner: false, isWritable: false },
  ];

  return new TransactionInstruction({ programId, keys, data });
}

export async function fetchPredictDeploymentStatus(
  connection: Connection,
  programId: PublicKey = PREDICT_PM_AMM_PROGRAM_ID,
  usdgMint: PublicKey = PREDICT_DEVNET_USDG_MINT,
): Promise<{
  programId: string;
  programExecutable: boolean;
  programDataLen: number;
  usdgMint: string;
  usdgMintExists: boolean;
  usdgOwner: string | null;
}> {
  const [progInfo, mintInfo] = await connection.getMultipleAccountsInfo([
    programId,
    usdgMint,
  ]);
  return {
    programId: programId.toBase58(),
    programExecutable: Boolean(progInfo?.executable),
    programDataLen: progInfo?.data.length ?? 0,
    usdgMint: usdgMint.toBase58(),
    usdgMintExists: Boolean(mintInfo),
    usdgOwner: mintInfo ? mintInfo.owner.toBase58() : null,
  };
}
