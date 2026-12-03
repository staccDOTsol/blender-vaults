#!/usr/bin/env bun
/**
 * BlenderVaults Solana Mainnet State Initializer
 *
 * Initializes live mainnet accounts across all 3 deployed BlenderVaults programs:
 *   1. blender_venue  (9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7):
 *      - VenueMarket (toroSOL / USDC CLMM + Perp market)
 *      - VenueBank   (toroSOL permissionless Token-2022 lending bank)
 *   2. blender_vaults (8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ):
 *      - LeveragedShortPool (bSHORT-3x toroSOL / USDC, poolId = 1)
 *      - BlenderVault       (toroSOL / USDC Delta-Neutral CLMM LP x 3x Short, vaultId = 1)
 *   3. blender_binary (55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen):
 *      - BinaryMarket (toroSOL / USDC Funding-Regime Gaussian pm-AMM, marketId = 1)
 *
 * Usage:
 *   SOLANA_RPC_URL=https://api.mainnet-beta.solana.com bun run scripts/mainnet-init.ts --dry-run
 *   SOLANA_RPC_URL=<mainnet-rpc> SOLANA_KEYPAIR=<path> bun run scripts/mainnet-init.ts --live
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
  type TransactionInstruction,
} from "../packages/sdk/node_modules/@solana/web3.js";
import { getAssociatedTokenAddressSync } from "../packages/sdk/node_modules/@solana/spl-token";
import {
  AmmMode,
  BinaryAmmCurve,
  BLENDER_BINARY_PROGRAM_ID,
  BLENDER_VAULTS_PROGRAM_ID,
  BLENDER_VENUE_PROGRAM_ID,
  buildInitBankIx,
  buildInitBinaryMarketIx,
  buildInitShortPoolIx,
  buildInitVaultIx,
  buildInitVenueMarketIx,
  deriveBinaryMarketAddresses,
  deriveShortPoolAddresses,
  deriveVaultAddresses,
  deriveVenueBankAddresses,
  deriveVenueMarketAddresses,
  findLpPositionPda,
  findPerpPositionPda,
  FundingMode,
  MAINNET_USDC_MINT,
  PREDICT_PM_AMM_PROGRAM_ID,
  PredicateKind,
  StrategyKind,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TOROSOL_MINT,
  VenueAmmKind,
  VenueKind,
} from "../packages/sdk/src/index.js";

const TOROSOL_USDC_ORCA_POOL = new PublicKey(
  "559rsvoXtSiwdXZJX6rYhvanz7frfrCb7V1HHSfEXAd3",
);

const SHORT_POOL_ID = 1n;
const BINARY_MARKET_ID = 1n;
const VAULT_ID = 1n;
const DEFAULT_TORO_PRICE_E6 = 203_430_000n; // ~$203.43 fallback if API unreachable

function loadKeypair(isLive: boolean): Keypair {
  const kpPath =
    process.env.SOLANA_KEYPAIR ??
    process.env.KEEPER_KEYPAIR_PATH ??
    join(homedir(), ".config", "solana", "id.json");
  try {
    const raw = readFileSync(kpPath, "utf8");
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
  } catch (err) {
    if (!isLive) {
      return Keypair.generate();
    }
    throw new Error(`Failed to read keypair from ${kpPath}: ${String(err)}`);
  }
}

async function fetchLiveToroPriceE6(): Promise<bigint> {
  try {
    const res = await fetch("https://torosol.fun/api/state", {
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return DEFAULT_TORO_PRICE_E6;
    const json = (await res.json()) as { prices?: { navUsd?: number } };
    const navUsd = json.prices?.navUsd;
    if (typeof navUsd === "number" && Number.isFinite(navUsd) && navUsd > 1) {
      return BigInt(Math.round(navUsd * 1_000_000));
    }
  } catch {
    // Fallback to default price
  }
  return DEFAULT_TORO_PRICE_E6;
}

async function estimateInitRentLamports(connection: Connection): Promise<{
  totalLamports: number;
  breakdown: Record<string, number>;
}> {
  const sizes: Record<string, number[]> = {
    venueMarket: [464, 178, 165, 165],
    venueBank: [208, 178],
    shortPool: [408, 234, 165, 136],
    binaryMarket: [504, 165, 82, 82, 165, 165],
    blenderVault: [808, 234, 165, 178, 165, 165, 136, 176],
  };
  const breakdown: Record<string, number> = {};
  let totalLamports = 0;
  for (const [label, lens] of Object.entries(sizes)) {
    let sum = 0;
    for (const len of lens) {
      sum += await connection.getMinimumBalanceForRentExemption(len);
    }
    breakdown[label] = sum;
    totalLamports += sum;
  }
  return { totalLamports, breakdown };
}

async function main() {
  const isLive = process.argv.includes("--live");
  const rpcUrl =
    process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const connection = new Connection(rpcUrl, "confirmed");
  const authority = loadKeypair(isLive);

  const baseMint = TOROSOL_MINT;
  const quoteMint = MAINNET_USDC_MINT;
  const authorityBaseAta = getAssociatedTokenAddressSync(
    baseMint,
    authority.publicKey,
    false,
    TOKEN_2022_PROGRAM_ID,
  );
  const authorityQuoteAta = getAssociatedTokenAddressSync(
    quoteMint,
    authority.publicKey,
    false,
    TOKEN_PROGRAM_ID,
  );

  const venue = deriveVenueMarketAddresses(baseMint, quoteMint);
  const bank = deriveVenueBankAddresses(baseMint);
  const shortPool = deriveShortPoolAddresses(quoteMint, baseMint, SHORT_POOL_ID);
  const [shortPerpPos] = findPerpPositionPda(venue.venueMarket, shortPool.shortPool);
  const binary = deriveBinaryMarketAddresses(BINARY_MARKET_ID);
  const vault = deriveVaultAddresses(
    quoteMint,
    baseMint,
    VAULT_ID,
    binary.binaryMarket,
  );
  const [vaultPerpPos] = findPerpPositionPda(venue.venueMarket, vault.vault);
  const [vaultLpPos] = findLpPositionPda(venue.venueMarket, vault.vault);

  const [currentSlot, oraclePriceE6, rentEstimate, solBalance] = await Promise.all([
    connection.getSlot(),
    fetchLiveToroPriceE6(),
    estimateInitRentLamports(connection),
    connection.getBalance(authority.publicKey),
  ]);

  // Seed tiny real AMM reserves (0.0001 toroSOL + 0.02 USDC) only if authority holds both
  let initialBaseDeposit = 0n;
  let initialQuoteDeposit = 0n;
  try {
    const [baseBal, quoteBal] = await Promise.all([
      connection.getTokenAccountBalance(authorityBaseAta),
      connection.getTokenAccountBalance(authorityQuoteAta),
    ]);
    if (BigInt(baseBal.value.amount) >= 200_000n && BigInt(quoteBal.value.amount) >= 50_000n) {
      initialBaseDeposit = 100_000n; // 0.0001 toroSOL (9 decimals; 2% TransferFeeConfig delta verified on-chain)
      initialQuoteDeposit = 20_000n; // 0.02 USDC (6 decimals)
    }
  } catch {
    // Keep 0 initial deposits in dry-run if ATAs are absent
  }

  const nowTs = BigInt(Math.floor(Date.now() / 1000));
  const mintEndSlot = BigInt(currentSlot) + 600_000n; // ~2.8 days
  const decideEndSlot = BigInt(currentSlot) + 800_000n; // ~3.7 days
  const expiryTs = nowTs + 604_800n; // 7 days

  const initVaultIx = buildInitVaultIx({
    authority: authority.publicKey,
    feeRecipient: authority.publicKey,
    venueMarket: venue.venueMarket,
    quoteMint,
    baseMint,
    shortPool: shortPool.shortPool,
    activeHedgeMarket: binary.binaryMarket,
    quoteTokenProgram: TOKEN_PROGRAM_ID,
    baseTokenProgram: TOKEN_2022_PROGRAM_ID,
    shareTokenProgram: TOKEN_2022_PROGRAM_ID,
    params: {
      vaultId: VAULT_ID,
      strategyKind: StrategyKind.DeltaNeutralLp,
      ammMode: AmmMode.Clmm,
      venueKind: VenueKind.BlenderVenue,
      fundingMode: FundingMode.BinaryHedged,
      hardMaxLeverageBps: 200_000,
      targetLeverageBps: 30_000,
      maxLeverageDriftBps: 5_000,
      fundingExitBpsPerDay: -5,
      fundingEnterBpsPerDay: 2,
      maxOracleStalenessSecs: 600,
      minRebalanceIntervalSecs: 30,
      hardMaxRebalanceSlippageBps: 50,
      hardMaxKeeperBountyBps: 25,
      hardMaxHedgeBudgetBps: 1_000,
      reserveBufferBps: 200,
      maxDeltaDriftBps: 150,
      targetDeltaTolBps: 25,
      idleDriftBps: 300,
      clmmRangeWidthBps: 1_500,
      perfFeeBps: 1_000,
      mgmtFeeBps: 100,
      withdrawFeeBps: 10,
      keeperBountyBps: 10,
      hedgeBudgetBps: 300,
      maxOracleConfBps: 100,
      maxMarkDeviationBps: 200,
    },
  });
  // Append shortShareMint and binary.failMint as remaining accounts so short_receipt_vault
  // and hedge_token_vault are atomically created during init_vault.
  initVaultIx.keys.push(
    { pubkey: shortPool.shortShareMint, isSigner: false, isWritable: false },
    { pubkey: binary.failMint, isSigner: false, isWritable: false },
  );

  const steps: Array<{
    key: string;
    name: string;
    account: PublicKey;
    expectedOwner: PublicKey;
    ix: TransactionInstruction;
  }> = [
    {
      key: "venueMarket",
      name: "Init VenueMarket (toroSOL/USDC CLMM + Perp)",
      account: venue.venueMarket,
      expectedOwner: BLENDER_VENUE_PROGRAM_ID,
      ix: buildInitVenueMarketIx({
        authority: authority.publicKey,
        baseMint,
        quoteMint,
        authorityBaseAta,
        authorityQuoteAta,
        oracleFeed: TOROSOL_USDC_ORCA_POOL,
        oraclePriceE6,
        markPriceE6: oraclePriceE6,
        fundingRateBpsPerDay: 6n,
        maintMarginBps: 500,
        initMarginBps: 1000,
        perpTakerFeeBps: 5,
        ammFeeBps: 30,
        ammKind: VenueAmmKind.Clmm,
        initialBaseDeposit,
        initialQuoteDeposit,
        baseTokenProgram: TOKEN_2022_PROGRAM_ID,
        quoteTokenProgram: TOKEN_PROGRAM_ID,
      }),
    },
    {
      key: "venueBank",
      name: "Init VenueBank (toroSOL Token-2022 Lending Bank)",
      account: bank.venueBank,
      expectedOwner: BLENDER_VENUE_PROGRAM_ID,
      ix: buildInitBankIx({
        payer: authority.publicKey,
        mint: baseMint,
        baseRateBps: 200,
        slopeRateBps: 800,
        maxUtilizationBps: 9_000,
        collateralWeightBps: 8_000,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      }),
    },
    {
      key: "shortPool",
      name: "Init ShortPool (bSHORT-3x toroSOL/USDC)",
      account: shortPool.shortPool,
      expectedOwner: BLENDER_VAULTS_PROGRAM_ID,
      ix: buildInitShortPoolIx({
        authority: authority.publicKey,
        venueMarket: venue.venueMarket,
        quoteMint,
        baseMint,
        poolId: SHORT_POOL_ID,
        venueKind: VenueKind.BlenderVenue,
        targetLeverageBps: 30_000,
        hardMaxLeverageBps: 200_000,
        rebalanceDriftBps: 5_000,
        hardMaxSlippageBps: 50,
        hardMaxKeeperBountyBps: 25,
        keeperBountyBps: 10,
        minRebalanceIntervalSecs: 30,
        maxOracleStalenessSecs: 600,
        maxOracleConfBps: 100,
        quoteTokenProgram: TOKEN_PROGRAM_ID,
        shareTokenProgram: TOKEN_2022_PROGRAM_ID,
      }),
    },
    {
      key: "binaryMarket",
      name: "Init BinaryMarket (toroSOL/USDC FundingRegime Gaussian pm-AMM)",
      account: binary.binaryMarket,
      expectedOwner: BLENDER_BINARY_PROGRAM_ID,
      ix: buildInitBinaryMarketIx({
        creator: authority.publicKey,
        decider: authority.publicKey,
        oracleAccount: venue.venueMarket,
        collateralMint: quoteMint,
        marketId: BINARY_MARKET_ID,
        predicateKind: PredicateKind.FundingRegime,
        ammCurve: BinaryAmmCurve.GaussianPmAmm,
        unitCollateral: 1_000_000n,
        mintEndSlot,
        decideEndSlot,
        expiryTs,
        thresholdI64: 0n,
        upperBoundU64: 0n,
        ammFeeBps: 30,
        externalPmAmmPool: PREDICT_PM_AMM_PROGRAM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
      }),
    },
    {
      key: "blenderVault",
      name: "Init BlenderVault (toroSOL/USDC Delta-Neutral CLMM LP x 3x Short)",
      account: vault.vault,
      expectedOwner: BLENDER_VAULTS_PROGRAM_ID,
      ix: initVaultIx,
    },
  ];

  const derived = {
    programs: {
      blenderVaults: BLENDER_VAULTS_PROGRAM_ID.toBase58(),
      blenderBinary: BLENDER_BINARY_PROGRAM_ID.toBase58(),
      blenderVenue: BLENDER_VENUE_PROGRAM_ID.toBase58(),
    },
    mints: {
      baseMintToroSol: baseMint.toBase58(),
      quoteMintUsdc: quoteMint.toBase58(),
    },
    accounts: {
      venueMarket: venue.venueMarket.toBase58(),
      venueBaseVault: venue.baseVault.toBase58(),
      venueQuoteVault: venue.quoteVault.toBase58(),
      venuePerpVault: venue.perpVault.toBase58(),
      venueBank: bank.venueBank.toBase58(),
      venueBankVault: bank.bankVault.toBase58(),
      shortPool: shortPool.shortPool.toBase58(),
      shortShareMint: shortPool.shortShareMint.toBase58(),
      shortQuoteVault: shortPool.quoteVault.toBase58(),
      shortPerpPosition: shortPerpPos.toBase58(),
      binaryMarket: binary.binaryMarket.toBase58(),
      binaryCollateralEscrow: binary.collateralEscrow.toBase58(),
      binaryPassMint: binary.passMint.toBase58(),
      binaryFailMint: binary.failMint.toBase58(),
      binaryAmmPassVault: binary.ammPassVault.toBase58(),
      binaryAmmFailVault: binary.ammFailVault.toBase58(),
      blenderVault: vault.vault.toBase58(),
      vaultShareMint: vault.shareMint.toBase58(),
      vaultQuoteVault: vault.quoteVault.toBase58(),
      vaultBaseVault: vault.baseVault.toBase58(),
      vaultShortReceiptVault: vault.shortReceiptVault.toBase58(),
      vaultHedgeTokenVault: vault.hedgeTokenVault!.toBase58(),
      vaultPerpPosition: vaultPerpPos.toBase58(),
      vaultLpPosition: vaultLpPos.toBase58(),
    },
  };

  if (!isLive) {
    console.log(
      JSON.stringify(
        {
          mode: "dry-run",
          cluster: "mainnet-beta",
          authority: authority.publicKey.toBase58(),
          currentSlot,
          oraclePriceE6: oraclePriceE6.toString(),
          initialBaseDeposit: initialBaseDeposit.toString(),
          initialQuoteDeposit: initialQuoteDeposit.toString(),
          authorityBalanceSol: solBalance / 1e9,
          estimatedTotalRentSol: Number((rentEstimate.totalLamports / 1e9).toFixed(6)),
          rentBreakdownSol: Object.fromEntries(
            Object.entries(rentEstimate.breakdown).map(([k, v]) => [
              k,
              Number((v / 1e9).toFixed(6)),
            ]),
          ),
          derived,
          steps: steps.map((s) => ({
            key: s.key,
            name: s.name,
            account: s.account.toBase58(),
            expectedOwner: s.expectedOwner.toBase58(),
            keys: s.ix.keys.length,
            dataBytes: s.ix.data.byteLength,
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  // Verify all 3 programs are deployed & executable on mainnet before initializing
  for (const [label, pid] of [
    ["blender_vaults", BLENDER_VAULTS_PROGRAM_ID],
    ["blender_binary", BLENDER_BINARY_PROGRAM_ID],
    ["blender_venue", BLENDER_VENUE_PROGRAM_ID],
  ] as const) {
    const info = await connection.getAccountInfo(pid);
    if (!info || !info.executable) {
      throw new Error(
        `Program ${label} (${pid.toBase58()}) is not deployed/executable on mainnet.`,
      );
    }
  }

  const requiredMinLamports = rentEstimate.totalLamports + 250_000_000;
  if (solBalance < requiredMinLamports) {
    throw new Error(
      `Authority ${authority.publicKey.toBase58()} has ${(solBalance / 1e9).toFixed(6)} SOL; need >= ${(requiredMinLamports / 1e9).toFixed(6)} SOL (rent + 0.25 SOL floor).`,
    );
  }

  const results: Array<{
    key: string;
    name: string;
    account: string;
    owner: string;
    dataLen: number;
    signature: string;
    status: "initialized" | "already_exists";
  }> = [];

  for (const step of steps) {
    const existing = await connection.getAccountInfo(step.account);
    if (existing && existing.owner.equals(step.expectedOwner) && existing.data.length > 0) {
      results.push({
        key: step.key,
        name: step.name,
        account: step.account.toBase58(),
        owner: existing.owner.toBase58(),
        dataLen: existing.data.length,
        signature: "already_initialized",
        status: "already_exists",
      });
      continue;
    }

    const tx = new Transaction().add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 300_000 }),
      ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 25_000 }),
      step.ix,
    );
    const sig = await sendAndConfirmTransaction(connection, tx, [authority], {
      commitment: "confirmed",
      preflightCommitment: "confirmed",
    });

    const verified = await connection.getAccountInfo(step.account, "confirmed");
    if (!verified || !verified.owner.equals(step.expectedOwner)) {
      throw new Error(
        `Post-init verification failed for ${step.key} (${step.account.toBase58()})`,
      );
    }
    results.push({
      key: step.key,
      name: step.name,
      account: step.account.toBase58(),
      owner: verified.owner.toBase58(),
      dataLen: verified.data.length,
      signature: sig,
      status: "initialized",
    });
  }

  const finalBalance = await connection.getBalance(authority.publicKey, "confirmed");
  console.log(
    JSON.stringify(
      {
        mode: "live",
        cluster: "mainnet-beta",
        authority: authority.publicKey.toBase58(),
        initialBalanceSol: Number((solBalance / 1e9).toFixed(9)),
        finalBalanceSol: Number((finalBalance / 1e9).toFixed(9)),
        spentSol: Number(((solBalance - finalBalance) / 1e9).toFixed(9)),
        derived,
        results,
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error("mainnet-init error:", err);
  process.exit(1);
});
