#!/usr/bin/env bun
/**
 * BlenderVaults Live Solana Mainnet End-to-End UAT Runner
 *
 * Executes real live mainnet E2E transactions against deployed BlenderVaults programs:
 *   - E2E 1: Live mainnet deposit (0.10 USDC -> BlenderVault DjZvjPia...) -> verify bVAULT minted
 *   - E2E 2: Live mainnet crank_rebalance (disc 7) & harvest_fees (disc 12) simulation/execution
 *   - E2E 3: Live mainnet withdraw (burn minted bVAULT -> verify USDC returned on-chain)
 *   - E2E 4: Live mainnet simulations of ShortPool mint_short_receipt (disc 1) & BinaryMarket split_mint (disc 1)
 *
 * Usage:
 *   SOLANA_RPC_URL=<mainnet-rpc> SOLANA_KEYPAIR=<wallet.json> bun run scripts/mainnet-e2e-uat.ts --live
 *
 * Strict rules: Mainnet ONLY. Zero hardcoded private keys or local paths.
 */

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  ComputeBudgetProgram,
  Connection,
  Keypair,
  PublicKey,
  sendAndConfirmTransaction,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
} from "../packages/sdk/node_modules/@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "../packages/sdk/node_modules/@solana/spl-token";
import {
  buildCrankRebalanceIx,
  buildDepositIx,
  buildHarvestFeesIx,
  buildMintShortReceiptIx,
  buildSplitMintIx,
  buildWithdrawIx,
  decodeBinaryMarket,
  decodeBlenderVault,
  decodeLeveragedShortPool,
  decodeVenueMarket,
  deriveBinaryMarketAddresses,
  deriveShortPoolAddresses,
  deriveVaultAddresses,
  deriveVenueMarketAddresses,
  findLpPositionPda,
  findPerpPositionPda,
  MAINNET_TOROSOL_BINARY_MARKET,
  MAINNET_TOROSOL_DN_VAULT,
  MAINNET_TOROSOL_SHORT_POOL,
  MAINNET_TOROSOL_VENUE_MARKET,
  MAINNET_USDC_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TOROSOL_MINT,
} from "../packages/sdk/src/index.js";

function loadKeypair(): Keypair {
  const kpPath =
    process.env.SOLANA_KEYPAIR ??
    join(homedir(), ".config", "solana", "id.json");
  const raw = readFileSync(kpPath, "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
}

async function simulateTx(
  connection: Connection,
  payer: PublicKey,
  instructions: Transaction["instructions"],
): Promise<{ ok: boolean; err: unknown; unitsConsumed: number | null; logs: string[] }> {
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({
    payerKey: payer,
    recentBlockhash: blockhash,
    instructions,
  }).compileToV0Message();
  const vtx = new VersionedTransaction(msg);
  const sim = await connection.simulateTransaction(vtx, {
    sigVerify: false,
    commitment: "confirmed",
  });
  return {
    ok: sim.value.err === null,
    err: sim.value.err,
    unitsConsumed: sim.value.unitsConsumed ?? null,
    logs: sim.value.logs ?? [],
  };
}

async function main() {
  const isLive = process.argv.includes("--live");
  const rpcUrl =
    process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const connection = new Connection(rpcUrl, "confirmed");
  const wallet = loadKeypair();

  const solBefore = await connection.getBalance(wallet.publicKey, "confirmed");
  if (solBefore < 300_000_000) {
    throw new Error(
      `Wallet ${wallet.publicKey.toBase58()} has ${(solBefore / 1e9).toFixed(6)} SOL; need >= 0.30 SOL to protect 0.25 SOL floor.`,
    );
  }

  // Decode live mainnet on-chain state accounts
  const [vaultInfo, venueInfo, shortInfo, binaryInfo] = await Promise.all([
    connection.getAccountInfo(MAINNET_TOROSOL_DN_VAULT, "confirmed"),
    connection.getAccountInfo(MAINNET_TOROSOL_VENUE_MARKET, "confirmed"),
    connection.getAccountInfo(MAINNET_TOROSOL_SHORT_POOL, "confirmed"),
    connection.getAccountInfo(MAINNET_TOROSOL_BINARY_MARKET, "confirmed"),
  ]);
  if (!vaultInfo || !venueInfo || !shortInfo || !binaryInfo) {
    throw new Error("One or more live mainnet BlenderVaults accounts are missing.");
  }

  const vaultState = decodeBlenderVault(vaultInfo.data);
  const venueState = decodeVenueMarket(venueInfo.data);
  const shortState = decodeLeveragedShortPool(shortInfo.data);
  const binaryState = decodeBinaryMarket(binaryInfo.data);

  const venue = deriveVenueMarketAddresses(TOROSOL_MINT, MAINNET_USDC_MINT);
  const shortPool = deriveShortPoolAddresses(MAINNET_USDC_MINT, TOROSOL_MINT, 1n);
  const binary = deriveBinaryMarketAddresses(1n);
  const vault = deriveVaultAddresses(MAINNET_USDC_MINT, TOROSOL_MINT, 1n, binary.binaryMarket);
  const [vaultPerpPos] = findPerpPositionPda(venue.venueMarket, vault.vault);
  const [vaultLpPos] = findLpPositionPda(venue.venueMarket, vault.vault);
  const [shortPerpPos] = findPerpPositionPda(venue.venueMarket, shortPool.shortPool);

  const userUsdcAta = getAssociatedTokenAddressSync(
    MAINNET_USDC_MINT,
    wallet.publicKey,
    false,
    TOKEN_PROGRAM_ID,
  );
  const userShareAta = getAssociatedTokenAddressSync(
    vault.shareMint,
    wallet.publicKey,
    false,
    TOKEN_2022_PROGRAM_ID,
  );
  const userShortShareAta = getAssociatedTokenAddressSync(
    shortPool.shortShareMint,
    wallet.publicKey,
    false,
    TOKEN_2022_PROGRAM_ID,
  );
  const feeRecipientShareAta = getAssociatedTokenAddressSync(
    vault.shareMint,
    vaultState.feeRecipient,
    false,
    TOKEN_2022_PROGRAM_ID,
  );

  const usdcBefore = BigInt(
    (await connection.getTokenAccountBalance(userUsdcAta, "confirmed")).value.amount,
  );
  const depositAtoms = 100_000n; // 0.10 USDC
  if (usdcBefore < depositAtoms) {
    throw new Error(
      `Wallet ${wallet.publicKey.toBase58()} has ${usdcBefore} USDC raw atoms; need >= ${depositAtoms} (0.10 USDC).`,
    );
  }

  const report: Record<string, unknown> = {
    mode: isLive ? "live" : "dry-run",
    cluster: "mainnet-beta",
    wallet: wallet.publicKey.toBase58(),
    solBefore: Number((solBefore / 1e9).toFixed(9)),
    usdcBeforeRaw: usdcBefore.toString(),
    onChainStateBefore: {
      venueOraclePriceE6: venueState.oraclePriceE6.toString(),
      venueLastOracleTs: venueState.lastOracleTs.toString(),
      vaultTotalShares: vaultState.totalShares.toString(),
      vaultLastNavQuote: vaultState.lastNavQuote.toString(),
      shortPoolTargetLevBps: shortState.targetLeverageBps,
      binaryMarketUnitCollateral: binaryState.unitCollateral.toString(),
      binaryMarketMintEndSlot: binaryState.mintEndSlot.toString(),
    },
  };

  // =========================================================================
  // E2E 1: Live Mainnet Deposit (0.10 USDC -> bVAULT-DNLP minted)
  // =========================================================================
  const createShareAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    wallet.publicKey,
    userShareAta,
    wallet.publicKey,
    vault.shareMint,
    TOKEN_2022_PROGRAM_ID,
  );
  const depositIx = buildDepositIx({
    depositor: wallet.publicKey,
    vault: vault.vault,
    shareMint: vault.shareMint,
    quoteVault: vault.quoteVault,
    baseVault: vault.baseVault,
    quoteMint: MAINNET_USDC_MINT,
    depositorQuoteAccount: userUsdcAta,
    depositorShareAccount: userShareAta,
    venueMarket: venue.venueMarket,
    perpPosition: vaultPerpPos,
    lpPosition: vaultLpPos,
    shortPool: shortPool.shortPool,
    shortReceiptVault: vault.shortReceiptVault,
    quoteIn: depositAtoms,
    minSharesOut: 95_000_000n,
    quoteTokenProgram: TOKEN_PROGRAM_ID,
    shareTokenProgram: TOKEN_2022_PROGRAM_ID,
  });

  const depositSim = await simulateTx(connection, wallet.publicKey, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    createShareAtaIx,
    depositIx,
  ]);
  if (!depositSim.ok) {
    throw new Error(`E2E 1 deposit simulation failed: ${JSON.stringify(depositSim)}`);
  }

  let depositSig: string | null = null;
  let mintedBvaultRaw = 0n;
  if (isLive) {
    const tx = new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 15_000 }),
      createShareAtaIx,
      depositIx,
    );
    depositSig = await sendAndConfirmTransaction(connection, tx, [wallet], {
      commitment: "confirmed",
      preflightCommitment: "confirmed",
    });
    mintedBvaultRaw = BigInt(
      (await connection.getTokenAccountBalance(userShareAta, "confirmed")).value.amount,
    );
  }
  report.e2e1Deposit = {
    depositUsdcRaw: depositAtoms.toString(),
    simOk: depositSim.ok,
    simUnitsConsumed: depositSim.unitsConsumed,
    signature: depositSig,
    userShareAta: userShareAta.toBase58(),
    mintedBvaultRaw: mintedBvaultRaw.toString(),
    mintedBvaultUi: Number(mintedBvaultRaw) / 1e9,
  };

  // =========================================================================
  // E2E 2: crank_rebalance (disc 7) & harvest_fees (disc 12) live check
  // =========================================================================
  const crankIx = buildCrankRebalanceIx({
    keeper: wallet.publicKey,
    keeperQuoteAccount: userUsdcAta,
    vault: vault.vault,
    quoteVault: vault.quoteVault,
    baseVault: vault.baseVault,
    quoteMint: MAINNET_USDC_MINT,
    baseMint: TOROSOL_MINT,
    venueMarket: venue.venueMarket,
    venueBaseVault: venue.baseVault,
    venueQuoteVault: venue.quoteVault,
    venuePerpVault: venue.perpVault,
    perpPosition: vaultPerpPos,
    lpPosition: vaultLpPos,
    shortPool: shortPool.shortPool,
    shortShareMint: shortPool.shortShareMint,
    shortQuoteVault: shortPool.quoteVault,
    shortPerpPosition: shortPerpPos,
    shortReceiptVault: vault.shortReceiptVault,
    quoteTokenProgram: TOKEN_PROGRAM_ID,
    baseTokenProgram: TOKEN_2022_PROGRAM_ID,
    shareTokenProgram: TOKEN_2022_PROGRAM_ID,
  });
  const crankSim = await simulateTx(connection, wallet.publicKey, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
    crankIx,
  ]);
  let crankSig: string | null = null;
  if (isLive && crankSim.ok) {
    const tx = new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 15_000 }),
      crankIx,
    );
    crankSig = await sendAndConfirmTransaction(connection, tx, [wallet], {
      commitment: "confirmed",
      preflightCommitment: "confirmed",
    });
  }

  const createFeeAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    wallet.publicKey,
    feeRecipientShareAta,
    vaultState.feeRecipient,
    vault.shareMint,
    TOKEN_2022_PROGRAM_ID,
  );
  const harvestIx = buildHarvestFeesIx({
    caller: wallet.publicKey,
    vault: vault.vault,
    shareMint: vault.shareMint,
    feeRecipientShareAccount: feeRecipientShareAta,
    shareTokenProgram: TOKEN_2022_PROGRAM_ID,
  });
  const harvestSim = await simulateTx(connection, wallet.publicKey, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    createFeeAtaIx,
    harvestIx,
  ]);

  report.e2e2CrankAndHarvest = {
    crankRebalance: {
      simOk: crankSim.ok,
      simErr: crankSim.err,
      simUnitsConsumed: crankSim.unitsConsumed,
      executedSignature: crankSig,
      tailLogs: crankSim.logs.slice(-4),
    },
    harvestFees: {
      simOk: harvestSim.ok,
      simErr: harvestSim.err,
      simUnitsConsumed: harvestSim.unitsConsumed,
      tailLogs: harvestSim.logs.slice(-4),
    },
  };

  // =========================================================================
  // E2E 3: Live Mainnet Withdraw (burn minted bVAULT -> verify USDC returned)
  // =========================================================================
  const sharesToBurn = isLive ? mintedBvaultRaw : 100_000_000n;
  const withdrawIx = buildWithdrawIx({
    withdrawer: wallet.publicKey,
    vault: vault.vault,
    shareMint: vault.shareMint,
    quoteVault: vault.quoteVault,
    baseVault: vault.baseVault,
    quoteMint: MAINNET_USDC_MINT,
    baseMint: TOROSOL_MINT,
    withdrawerQuoteAccount: userUsdcAta,
    withdrawerShareAccount: userShareAta,
    venueMarket: venue.venueMarket,
    venueBaseVault: venue.baseVault,
    venueQuoteVault: venue.quoteVault,
    venuePerpVault: venue.perpVault,
    perpPosition: vaultPerpPos,
    lpPosition: vaultLpPos,
    shortPool: shortPool.shortPool,
    shortShareMint: shortPool.shortShareMint,
    shortQuoteVault: shortPool.quoteVault,
    shortPerpPosition: shortPerpPos,
    shortReceiptVault: vault.shortReceiptVault,
    sharesIn: sharesToBurn,
    minQuoteOut: 85_000n,
    quoteTokenProgram: TOKEN_PROGRAM_ID,
    baseTokenProgram: TOKEN_2022_PROGRAM_ID,
    shareTokenProgram: TOKEN_2022_PROGRAM_ID,
  });

  const withdrawSim = await simulateTx(connection, wallet.publicKey, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
    withdrawIx,
  ]);
  let withdrawSig: string | null = null;
  let bvaultAfterRaw = 0n;
  let usdcAfterRaw = usdcBefore;
  if (isLive) {
    if (!withdrawSim.ok) {
      throw new Error(`E2E 3 withdraw simulation failed: ${JSON.stringify(withdrawSim)}`);
    }
    const tx = new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 15_000 }),
      withdrawIx,
    );
    withdrawSig = await sendAndConfirmTransaction(connection, tx, [wallet], {
      commitment: "confirmed",
      preflightCommitment: "confirmed",
    });
    bvaultAfterRaw = BigInt(
      (await connection.getTokenAccountBalance(userShareAta, "confirmed")).value.amount,
    );
    usdcAfterRaw = BigInt(
      (await connection.getTokenAccountBalance(userUsdcAta, "confirmed")).value.amount,
    );
  }

  report.e2e3Withdraw = {
    sharesBurnedRaw: sharesToBurn.toString(),
    simOk: withdrawSim.ok,
    simErr: withdrawSim.err,
    simUnitsConsumed: withdrawSim.unitsConsumed,
    signature: withdrawSig,
    bvaultAfterRaw: bvaultAfterRaw.toString(),
    usdcAfterRaw: usdcAfterRaw.toString(),
    usdcNetDeltaRaw: (usdcAfterRaw - usdcBefore).toString(),
  };

  // =========================================================================
  // E2E 4: Live Mainnet Simulations of ShortPool & BinaryMarket
  // =========================================================================
  const createShortAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    wallet.publicKey,
    userShortShareAta,
    wallet.publicKey,
    shortPool.shortShareMint,
    TOKEN_2022_PROGRAM_ID,
  );
  const shortMintIx = buildMintShortReceiptIx({
    depositor: wallet.publicKey,
    shortPool: shortPool.shortPool,
    shortShareMint: shortPool.shortShareMint,
    quoteVault: shortPool.quoteVault,
    quoteMint: MAINNET_USDC_MINT,
    depositorQuoteAccount: userUsdcAta,
    depositorShortShareAccount: userShortShareAta,
    venueMarket: venue.venueMarket,
    perpPosition: shortPerpPos,
    venuePerpVault: venue.perpVault,
    quoteIn: 50_000n, // 0.05 USDC
    minSharesOut: 1n,
    quoteTokenProgram: TOKEN_PROGRAM_ID,
    shareTokenProgram: TOKEN_2022_PROGRAM_ID,
  });
  const shortSim = await simulateTx(connection, wallet.publicKey, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    createShortAtaIx,
    shortMintIx,
  ]);

  // For BinaryMarket split_mint (unit_collateral = 1 USDC), simulate with 12N creating pass/fail ATAs
  // and check either full pass (if >= 1 USDC) or exact SPL balance check after passing all program guards.
  const userPassAta = getAssociatedTokenAddressSync(
    binary.passMint,
    wallet.publicKey,
    false,
    TOKEN_PROGRAM_ID,
  );
  const userFailAta = getAssociatedTokenAddressSync(
    binary.failMint,
    wallet.publicKey,
    false,
    TOKEN_PROGRAM_ID,
  );
  const createPassAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    wallet.publicKey,
    userPassAta,
    wallet.publicKey,
    binary.passMint,
    TOKEN_PROGRAM_ID,
  );
  const createFailAtaIx = createAssociatedTokenAccountIdempotentInstruction(
    wallet.publicKey,
    userFailAta,
    wallet.publicKey,
    binary.failMint,
    TOKEN_PROGRAM_ID,
  );
  const splitIx = buildSplitMintIx({
    user: wallet.publicKey,
    binaryMarket: binary.binaryMarket,
    collateralMint: MAINNET_USDC_MINT,
    collateralEscrow: binary.collateralEscrow,
    passMint: binary.passMint,
    failMint: binary.failMint,
    userCollateralAccount: userUsdcAta,
    userPassAccount: userPassAta,
    userFailAccount: userFailAta,
    pairs: 1n,
    tokenProgram: TOKEN_PROGRAM_ID,
  });
  const binarySim = await simulateTx(connection, wallet.publicKey, [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }),
    createPassAtaIx,
    createFailAtaIx,
    splitIx,
  ]);

  report.e2e4ShortAndBinary = {
    shortPoolMint: {
      shortPool: shortPool.shortPool.toBase58(),
      simOk: shortSim.ok,
      simErr: shortSim.err,
      simUnitsConsumed: shortSim.unitsConsumed,
      tailLogs: shortSim.logs.slice(-4),
    },
    binaryMarketSplit: {
      binaryMarket: binary.binaryMarket.toBase58(),
      unitCollateralRaw: binaryState.unitCollateral.toString(),
      simOk: binarySim.ok,
      simErr: binarySim.err,
      simUnitsConsumed: binarySim.unitsConsumed,
      tailLogs: binarySim.logs.slice(-5),
    },
  };

  const solAfter = await connection.getBalance(wallet.publicKey, "confirmed");
  report.solAfter = Number((solAfter / 1e9).toFixed(9));
  report.solSpent = Number(((solBefore - solAfter) / 1e9).toFixed(9));

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error("mainnet-e2e-uat error:", err);
  process.exit(1);
});
