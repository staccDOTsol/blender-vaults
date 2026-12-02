import {
  PublicKey,
  TransactionInstruction,
  type AccountMeta,
} from "@solana/web3.js";
import {
  BLENDER_VENUE_PROGRAM_ID,
  DFLOW_ROUTER_PROGRAM_ID,
  DRIFT_V2_PROGRAM_ID,
  KAMINO_LEND_V2_PROGRAM_ID,
  MARGINFI_V2_PROGRAM_ID,
  ORCA_WHIRLPOOL_PROGRAM_ID,
  PHOENIX_PERP_BETA_PROGRAM_ID,
  PHOENIX_PERP_PROGRAM_ID,
  PREDICT_PM_AMM_PROGRAM_ID,
  RAYDIUM_CLMM_PROGRAM_ID,
  RAYDIUM_CPMM_PROGRAM_ID,
  SAVE_SOLEND_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  VenueKind,
  WORLD_CASH_MINT,
  WORLD_PREDICT_PROGRAM_ID,
} from "../constants.js";
import { anchorInstructionDiscriminator, ByteWriter } from "../crypto.js";

// ============================================================================
// External Solana Protocol Metadata & Wire Builders
// Drift v2, Raydium CPMM/CLMM, Orca Whirlpools, Marginfi v2, World prediCt
// ============================================================================

export type ExternalVenueSlug =
  | "blender-venue"
  | "phoenix-perp"
  | "drift-v2"
  | "raydium-cpmm"
  | "raydium-clmm"
  | "orca-whirlpool"
  | "predict-pm-amm"
  | "world-predict"
  | "marginfi-v2"
  | "kamino-lend";

export interface ExternalVenueMetadata {
  slug: ExternalVenueSlug;
  name: string;
  category:
    | "perp"
    | "amm-cpmm"
    | "amm-clmm"
    | "prediction-amm"
    | "lending-bank"
    | "clearinghouse";
  programId: PublicKey;
  devnetProgramId?: PublicKey;
  token2022Supported: boolean;
  permissionlessCpi: boolean;
  venueKind?: VenueKind;
  notes: string;
}

export const EXTERNAL_VENUE_REGISTRY: Record<
  ExternalVenueSlug,
  ExternalVenueMetadata
> = {
  "blender-venue": {
    slug: "blender-venue",
    name: "BlenderVenue Clearinghouse & Permissionless Banks",
    category: "clearinghouse",
    programId: BLENDER_VENUE_PROGRAM_ID,
    devnetProgramId: BLENDER_VENUE_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: true,
    venueKind: VenueKind.BlenderVenue,
    notes: "Permissionless any-mint Perp + CPMM/CLMM AMM + VenueBank lending + Funding Oracle",
  },
  "phoenix-perp": {
    slug: "phoenix-perp",
    name: "Phoenix Perpetuals (Rise + Ember)",
    category: "perp",
    programId: PHOENIX_PERP_PROGRAM_ID,
    devnetProgramId: PHOENIX_PERP_BETA_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: true,
    venueKind: VenueKind.PhoenixPerp,
    notes: "Zero-copy PerpAssetMap, Flight builder codes, Hawkeye margin engine",
  },
  "drift-v2": {
    slug: "drift-v2",
    name: "Drift Protocol v2 (Perps + Spot Borrow + High-Lev)",
    category: "perp",
    programId: DRIFT_V2_PROGRAM_ID,
    devnetProgramId: DRIFT_V2_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: true,
    venueKind: VenueKind.DriftV2,
    notes: "Two-sided continuous hourly perp funding + cross-margin spot collateral + high-leverage mode",
  },
  "raydium-cpmm": {
    slug: "raydium-cpmm",
    name: "Raydium CPMM",
    category: "amm-cpmm",
    programId: RAYDIUM_CPMM_PROGRAM_ID,
    devnetProgramId: RAYDIUM_CPMM_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: true,
    venueKind: VenueKind.RaydiumCpmm,
    notes: "Permissionless constant-product AMM (w_b = 0.5) with native Token-2022 mint support",
  },
  "raydium-clmm": {
    slug: "raydium-clmm",
    name: "Raydium CLMM",
    category: "amm-clmm",
    programId: RAYDIUM_CLMM_PROGRAM_ID,
    devnetProgramId: RAYDIUM_CLMM_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: true,
    notes: "Concentrated-liquidity AMM with dynamic base weight w_b(P) across [P_a, P_b]",
  },
  "orca-whirlpool": {
    slug: "orca-whirlpool",
    name: "Orca Whirlpools",
    category: "amm-clmm",
    programId: ORCA_WHIRLPOOL_PROGRAM_ID,
    devnetProgramId: ORCA_WHIRLPOOL_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: true,
    venueKind: VenueKind.OrcaWhirlpool,
    notes: "CLMM Whirlpools v2 with native Token-2022 transfer-hook & fee support",
  },
  "predict-pm-amm": {
    slug: "predict-pm-amm",
    name: "$PREDICT pm-AMM (Spark)",
    category: "prediction-amm",
    programId: PREDICT_PM_AMM_PROGRAM_ID,
    devnetProgramId: PREDICT_PM_AMM_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: true,
    notes: "Paradigm Gaussian pm-AMM bounding near-expiry LVR with dynamic L(t)",
  },
  "world-predict": {
    slug: "world-predict",
    name: "World prediCt & $CASH",
    category: "prediction-amm",
    programId: WORLD_PREDICT_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: false,
    notes: "Complete-set Token-2022 YES/NO UX & $CASH collateral; permissioned makers (DFlow routed)",
  },
  "marginfi-v2": {
    slug: "marginfi-v2",
    name: "Marginfi v2 Banks & Project 0 (p0 / 0.xyz)",
    category: "lending-bank",
    programId: MARGINFI_V2_PROGRAM_ID,
    devnetProgramId: MARGINFI_V2_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: true,
    notes: "Permissionless lending banks (add_bank, deposit, borrow, repay, flashloan) + Project 0 unified DeFi prime-brokerage cross-margin",
  },
  "kamino-lend": {
    slug: "kamino-lend",
    name: "Kamino Lend v2 (Multiply + kTokens + Flash Loans)",
    category: "lending-bank",
    programId: KAMINO_LEND_V2_PROGRAM_ID,
    token2022Supported: true,
    permissionlessCpi: true,
    notes: "LP-as-collateral kTokens, eMode borrow-base-to-LP loops, and atomic flash loans",
  },
};

export function getExternalVenueMetadata(
  slug: ExternalVenueSlug,
): ExternalVenueMetadata {
  return EXTERNAL_VENUE_REGISTRY[slug];
}

// ============================================================================
// Marginfi v2 Banks & Project 0 (p0) Wire Builders
// Program ID: MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA
// ============================================================================

export const MARGINFI_V2_DISCRIMINATORS = {
  lending_account_deposit: anchorInstructionDiscriminator("lending_account_deposit"),
  lending_account_withdraw: anchorInstructionDiscriminator("lending_account_withdraw"),
  lending_account_borrow: anchorInstructionDiscriminator("lending_account_borrow"),
  lending_account_repay: anchorInstructionDiscriminator("lending_account_repay"),
  lending_account_start_flashloan: anchorInstructionDiscriminator("lending_account_start_flashloan"),
  lending_account_end_flashloan: anchorInstructionDiscriminator("lending_account_end_flashloan"),
  lending_pool_add_bank: anchorInstructionDiscriminator("lending_pool_add_bank"),
  lending_pool_add_bank_permissionless: anchorInstructionDiscriminator(
    "lending_pool_add_bank_permissionless",
  ),
} as const;

export function buildMarginfiDepositIx(args: {
  marginfiGroup: PublicKey;
  marginfiAccount: PublicKey;
  signer: PublicKey;
  bank: PublicKey;
  signerTokenAccount: PublicKey;
  bankLiquidityVault: PublicKey;
  amount: bigint;
  depositUpToLimit?: boolean;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? MARGINFI_V2_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(MARGINFI_V2_DISCRIMINATORS.lending_account_deposit, 8)
    .u64(args.amount)
    .option(args.depositUpToLimit ?? null, (w, v) => w.bool(v))
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.marginfiGroup, isSigner: false, isWritable: false },
      { pubkey: args.marginfiAccount, isSigner: false, isWritable: true },
      { pubkey: args.signer, isSigner: true, isWritable: false },
      { pubkey: args.bank, isSigner: false, isWritable: true },
      { pubkey: args.signerTokenAccount, isSigner: false, isWritable: true },
      { pubkey: args.bankLiquidityVault, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

export function buildMarginfiBorrowIx(args: {
  marginfiGroup: PublicKey;
  marginfiAccount: PublicKey;
  signer: PublicKey;
  bank: PublicKey;
  destinationTokenAccount: PublicKey;
  bankLiquidityVaultAuthority: PublicKey;
  bankLiquidityVault: PublicKey;
  amount: bigint;
  tokenProgram?: PublicKey;
  remainingAccounts?: AccountMeta[];
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? MARGINFI_V2_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(MARGINFI_V2_DISCRIMINATORS.lending_account_borrow, 8)
    .u64(args.amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.marginfiGroup, isSigner: false, isWritable: false },
      { pubkey: args.marginfiAccount, isSigner: false, isWritable: true },
      { pubkey: args.signer, isSigner: true, isWritable: false },
      { pubkey: args.bank, isSigner: false, isWritable: true },
      { pubkey: args.destinationTokenAccount, isSigner: false, isWritable: true },
      { pubkey: args.bankLiquidityVaultAuthority, isSigner: false, isWritable: false },
      { pubkey: args.bankLiquidityVault, isSigner: false, isWritable: true },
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

export function buildMarginfiRepayIx(args: {
  marginfiGroup: PublicKey;
  marginfiAccount: PublicKey;
  signer: PublicKey;
  bank: PublicKey;
  signerTokenAccount: PublicKey;
  bankLiquidityVault: PublicKey;
  amount: bigint;
  repayAll?: boolean;
  tokenProgram?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? MARGINFI_V2_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(MARGINFI_V2_DISCRIMINATORS.lending_account_repay, 8)
    .u64(args.amount)
    .option(args.repayAll ?? null, (w, v) => w.bool(v))
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.marginfiGroup, isSigner: false, isWritable: false },
      { pubkey: args.marginfiAccount, isSigner: false, isWritable: true },
      { pubkey: args.signer, isSigner: true, isWritable: false },
      { pubkey: args.bank, isSigner: false, isWritable: true },
      { pubkey: args.signerTokenAccount, isSigner: false, isWritable: true },
      { pubkey: args.bankLiquidityVault, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
    ],
    data,
  });
}

// ============================================================================
// Drift v2 Wire Builders (dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH)
// ============================================================================

export const DRIFT_V2_DISCRIMINATORS = {
  deposit: anchorInstructionDiscriminator("deposit"),
  withdraw: anchorInstructionDiscriminator("withdraw"),
  place_perp_order: anchorInstructionDiscriminator("place_perp_order"),
} as const;

export function buildDriftDepositIx(args: {
  state: PublicKey;
  user: PublicKey;
  userStats: PublicKey;
  authority: PublicKey;
  spotMarketVault: PublicKey;
  userTokenAccount: PublicKey;
  marketIndex: number;
  amount: bigint;
  reduceOnly?: boolean;
  tokenProgram?: PublicKey;
  remainingAccounts?: AccountMeta[];
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? DRIFT_V2_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(DRIFT_V2_DISCRIMINATORS.deposit, 8)
    .u16(args.marketIndex)
    .u64(args.amount)
    .bool(args.reduceOnly ?? false)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.state, isSigner: false, isWritable: false },
      { pubkey: args.user, isSigner: false, isWritable: true },
      { pubkey: args.userStats, isSigner: false, isWritable: true },
      { pubkey: args.authority, isSigner: true, isWritable: false },
      { pubkey: args.spotMarketVault, isSigner: false, isWritable: true },
      { pubkey: args.userTokenAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      ...(args.remainingAccounts ?? []),
    ],
    data,
  });
}

export function buildDriftWithdrawIx(args: {
  state: PublicKey;
  user: PublicKey;
  userStats: PublicKey;
  authority: PublicKey;
  spotMarketVault: PublicKey;
  driftSigner: PublicKey;
  userTokenAccount: PublicKey;
  marketIndex: number;
  amount: bigint;
  reduceOnly?: boolean;
  tokenProgram?: PublicKey;
  remainingAccounts?: AccountMeta[];
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? DRIFT_V2_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(DRIFT_V2_DISCRIMINATORS.withdraw, 8)
    .u16(args.marketIndex)
    .u64(args.amount)
    .bool(args.reduceOnly ?? false)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.state, isSigner: false, isWritable: false },
      { pubkey: args.user, isSigner: false, isWritable: true },
      { pubkey: args.userStats, isSigner: false, isWritable: true },
      { pubkey: args.authority, isSigner: true, isWritable: false },
      { pubkey: args.spotMarketVault, isSigner: false, isWritable: true },
      { pubkey: args.driftSigner, isSigner: false, isWritable: false },
      { pubkey: args.userTokenAccount, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgram ?? TOKEN_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      ...(args.remainingAccounts ?? []),
    ],
    data,
  });
}

export function buildDriftPlacePerpOrderIx(args: {
  state: PublicKey;
  user: PublicKey;
  authority: PublicKey;
  marketIndex: number;
  isShort: boolean;
  baseAssetAmount: bigint;
  priceE6: bigint;
  reduceOnly?: boolean;
  userOrderId?: number;
  remainingAccounts?: AccountMeta[];
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? DRIFT_V2_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(DRIFT_V2_DISCRIMINATORS.place_perp_order, 8)
    .u8(1) // OrderType::Limit
    .u8(1) // MarketType::Perp
    .u8(args.isShort ? 1 : 0) // 0=Long, 1=Short
    .u8(args.userOrderId ?? 0)
    .u64(args.baseAssetAmount)
    .u64(args.priceE6)
    .u16(args.marketIndex)
    .bool(args.reduceOnly ?? false)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.state, isSigner: false, isWritable: false },
      { pubkey: args.user, isSigner: false, isWritable: true },
      { pubkey: args.authority, isSigner: true, isWritable: false },
      ...(args.remainingAccounts ?? []),
    ],
    data,
  });
}

// ============================================================================
// Raydium CPMM & CLMM Wire Builders
// ============================================================================

export const RAYDIUM_CPMM_DISCRIMINATORS = {
  deposit: anchorInstructionDiscriminator("deposit"),
  withdraw: anchorInstructionDiscriminator("withdraw"),
  swap_base_input: anchorInstructionDiscriminator("swap_base_input"),
} as const;

export const RAYDIUM_CLMM_DISCRIMINATORS = {
  increase_liquidity_v2: anchorInstructionDiscriminator("increase_liquidity_v2"),
  decrease_liquidity_v2: anchorInstructionDiscriminator("decrease_liquidity_v2"),
} as const;

export function buildRaydiumCpmmDepositIx(args: {
  owner: PublicKey;
  authority: PublicKey;
  poolState: PublicKey;
  ownerLpToken: PublicKey;
  token0Account: PublicKey;
  token1Account: PublicKey;
  token0Vault: PublicKey;
  token1Vault: PublicKey;
  vault0Mint: PublicKey;
  vault1Mint: PublicKey;
  lpMint: PublicKey;
  lpTokenAmount: bigint;
  maximumToken0Amount: bigint;
  maximumToken1Amount: bigint;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? RAYDIUM_CPMM_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(RAYDIUM_CPMM_DISCRIMINATORS.deposit, 8)
    .u64(args.lpTokenAmount)
    .u64(args.maximumToken0Amount)
    .u64(args.maximumToken1Amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.authority, isSigner: false, isWritable: false },
      { pubkey: args.poolState, isSigner: false, isWritable: true },
      { pubkey: args.ownerLpToken, isSigner: false, isWritable: true },
      { pubkey: args.token0Account, isSigner: false, isWritable: true },
      { pubkey: args.token1Account, isSigner: false, isWritable: true },
      { pubkey: args.token0Vault, isSigner: false, isWritable: true },
      { pubkey: args.token1Vault, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: args.vault0Mint, isSigner: false, isWritable: false },
      { pubkey: args.vault1Mint, isSigner: false, isWritable: false },
      { pubkey: args.lpMint, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function buildRaydiumCpmmWithdrawIx(args: {
  owner: PublicKey;
  authority: PublicKey;
  poolState: PublicKey;
  ownerLpToken: PublicKey;
  token0Account: PublicKey;
  token1Account: PublicKey;
  token0Vault: PublicKey;
  token1Vault: PublicKey;
  vault0Mint: PublicKey;
  vault1Mint: PublicKey;
  lpMint: PublicKey;
  lpTokenAmount: bigint;
  minimumToken0Amount: bigint;
  minimumToken1Amount: bigint;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? RAYDIUM_CPMM_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(RAYDIUM_CPMM_DISCRIMINATORS.withdraw, 8)
    .u64(args.lpTokenAmount)
    .u64(args.minimumToken0Amount)
    .u64(args.minimumToken1Amount)
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.owner, isSigner: true, isWritable: false },
      { pubkey: args.authority, isSigner: false, isWritable: false },
      { pubkey: args.poolState, isSigner: false, isWritable: true },
      { pubkey: args.ownerLpToken, isSigner: false, isWritable: true },
      { pubkey: args.token0Account, isSigner: false, isWritable: true },
      { pubkey: args.token1Account, isSigner: false, isWritable: true },
      { pubkey: args.token0Vault, isSigner: false, isWritable: true },
      { pubkey: args.token1Vault, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: args.vault0Mint, isSigner: false, isWritable: false },
      { pubkey: args.vault1Mint, isSigner: false, isWritable: false },
      { pubkey: args.lpMint, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function buildRaydiumClmmIncreaseLiquidityIx(args: {
  nftOwner: PublicKey;
  nftAccount: PublicKey;
  poolState: PublicKey;
  personalPosition: PublicKey;
  tokenAccount0: PublicKey;
  tokenAccount1: PublicKey;
  tokenVault0: PublicKey;
  tokenVault1: PublicKey;
  vault0Mint: PublicKey;
  vault1Mint: PublicKey;
  liquidity: bigint;
  amount0Max: bigint;
  amount1Max: bigint;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? RAYDIUM_CLMM_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(RAYDIUM_CLMM_DISCRIMINATORS.increase_liquidity_v2, 8)
    .u128(args.liquidity)
    .u64(args.amount0Max)
    .u64(args.amount1Max)
    .option(true, (w, v) => w.bool(v))
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.nftOwner, isSigner: true, isWritable: false },
      { pubkey: args.nftAccount, isSigner: false, isWritable: false },
      { pubkey: args.poolState, isSigner: false, isWritable: true },
      { pubkey: args.personalPosition, isSigner: false, isWritable: true },
      { pubkey: args.tokenAccount0, isSigner: false, isWritable: true },
      { pubkey: args.tokenAccount1, isSigner: false, isWritable: true },
      { pubkey: args.tokenVault0, isSigner: false, isWritable: true },
      { pubkey: args.tokenVault1, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: TOKEN_2022_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: args.vault0Mint, isSigner: false, isWritable: false },
      { pubkey: args.vault1Mint, isSigner: false, isWritable: false },
    ],
    data,
  });
}

// ============================================================================
// Orca Whirlpools v2 Wire Builders (whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc)
// ============================================================================

export const ORCA_WHIRLPOOL_DISCRIMINATORS = {
  increase_liquidity_v2: anchorInstructionDiscriminator("increase_liquidity_v2"),
  decrease_liquidity_v2: anchorInstructionDiscriminator("decrease_liquidity_v2"),
  swap_v2: anchorInstructionDiscriminator("swap_v2"),
} as const;

export function buildOrcaIncreaseLiquidityV2Ix(args: {
  whirlpool: PublicKey;
  positionAuthority: PublicKey;
  position: PublicKey;
  positionTokenAccount: PublicKey;
  tokenMintA: PublicKey;
  tokenMintB: PublicKey;
  tokenOwnerAccountA: PublicKey;
  tokenOwnerAccountB: PublicKey;
  tokenVaultA: PublicKey;
  tokenVaultB: PublicKey;
  tickArrayLower: PublicKey;
  tickArrayUpper: PublicKey;
  liquidityAmount: bigint;
  tokenMaxA: bigint;
  tokenMaxB: bigint;
  tokenProgramA?: PublicKey;
  tokenProgramB?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? ORCA_WHIRLPOOL_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(ORCA_WHIRLPOOL_DISCRIMINATORS.increase_liquidity_v2, 8)
    .u128(args.liquidityAmount)
    .u64(args.tokenMaxA)
    .u64(args.tokenMaxB)
    .option(null, () => {})
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.whirlpool, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgramA ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.tokenProgramB ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      { pubkey: args.positionAuthority, isSigner: true, isWritable: false },
      { pubkey: args.position, isSigner: false, isWritable: true },
      { pubkey: args.positionTokenAccount, isSigner: false, isWritable: false },
      { pubkey: args.tokenMintA, isSigner: false, isWritable: false },
      { pubkey: args.tokenMintB, isSigner: false, isWritable: false },
      { pubkey: args.tokenOwnerAccountA, isSigner: false, isWritable: true },
      { pubkey: args.tokenOwnerAccountB, isSigner: false, isWritable: true },
      { pubkey: args.tokenVaultA, isSigner: false, isWritable: true },
      { pubkey: args.tokenVaultB, isSigner: false, isWritable: true },
      { pubkey: args.tickArrayLower, isSigner: false, isWritable: true },
      { pubkey: args.tickArrayUpper, isSigner: false, isWritable: true },
    ],
    data,
  });
}

export function buildOrcaDecreaseLiquidityV2Ix(args: {
  whirlpool: PublicKey;
  positionAuthority: PublicKey;
  position: PublicKey;
  positionTokenAccount: PublicKey;
  tokenMintA: PublicKey;
  tokenMintB: PublicKey;
  tokenOwnerAccountA: PublicKey;
  tokenOwnerAccountB: PublicKey;
  tokenVaultA: PublicKey;
  tokenVaultB: PublicKey;
  tickArrayLower: PublicKey;
  tickArrayUpper: PublicKey;
  liquidityAmount: bigint;
  tokenMinA: bigint;
  tokenMinB: bigint;
  tokenProgramA?: PublicKey;
  tokenProgramB?: PublicKey;
  programId?: PublicKey;
}): TransactionInstruction {
  const programId = args.programId ?? ORCA_WHIRLPOOL_PROGRAM_ID;
  const data = new ByteWriter()
    .fixedBytes(ORCA_WHIRLPOOL_DISCRIMINATORS.decrease_liquidity_v2, 8)
    .u128(args.liquidityAmount)
    .u64(args.tokenMinA)
    .u64(args.tokenMinB)
    .option(null, () => {})
    .toBuffer();

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: args.whirlpool, isSigner: false, isWritable: true },
      {
        pubkey: args.tokenProgramA ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      {
        pubkey: args.tokenProgramB ?? TOKEN_2022_PROGRAM_ID,
        isSigner: false,
        isWritable: false,
      },
      { pubkey: args.positionAuthority, isSigner: true, isWritable: false },
      { pubkey: args.position, isSigner: false, isWritable: true },
      { pubkey: args.positionTokenAccount, isSigner: false, isWritable: false },
      { pubkey: args.tokenMintA, isSigner: false, isWritable: false },
      { pubkey: args.tokenMintB, isSigner: false, isWritable: false },
      { pubkey: args.tokenOwnerAccountA, isSigner: false, isWritable: true },
      { pubkey: args.tokenOwnerAccountB, isSigner: false, isWritable: true },
      { pubkey: args.tokenVaultA, isSigner: false, isWritable: true },
      { pubkey: args.tokenVaultB, isSigner: false, isWritable: true },
      { pubkey: args.tickArrayLower, isSigner: false, isWritable: true },
      { pubkey: args.tickArrayUpper, isSigner: false, isWritable: true },
    ],
    data,
  });
}

// ============================================================================
// World prediCt & $CASH Compatibility Spec (W5)
// ============================================================================

export const WORLD_PREDICT_SPEC = {
  programId: WORLD_PREDICT_PROGRAM_ID,
  cashMint: WORLD_CASH_MINT,
  dflowRouter: DFLOW_ROUTER_PROGRAM_ID,
  tokenProgram: TOKEN_2022_PROGRAM_ID,
  permissionlessCpi: false,
  completeSetModel: "1:1 Token-2022 YES/NO complete sets backed by $CASH/USDG",
  blenderUpgrade:
    "blender_binary brings permissionless on-chain oracle settlement (FundingRegime & PriceRangeBound) + Token-2022 TransferFee-safe accounting",
} as const;

export function isWorldCashCollateral(mint: PublicKey): boolean {
  return mint.equals(WORLD_CASH_MINT);
}
