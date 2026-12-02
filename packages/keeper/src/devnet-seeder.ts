import {
  PublicKey,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  AmmMode,
  BinaryAmmCurve,
  buildInitBankIx,
  buildInitBinaryMarketIx,
  buildInitLongPoolIx,
  buildInitShortPoolIx,
  buildInitVaultIx,
  buildInitVenueMarketIx,
  buildPredictBuyOutcomeTokensIx,
  buildPredictCreateMarketIx,
  buildPredictInitializePoolIx,
  buildPredictSwapIx,
  deriveBinaryMarketAddresses,
  deriveLongPoolAddresses,
  derivePredictMarketAddresses,
  deriveShortPoolAddresses,
  deriveVaultAddresses,
  deriveVenueBankAddresses,
  deriveVenueMarketAddresses,
  DEVNET_USDC_MINT,
  fetchPredictDeploymentStatus,
  FundingMode,
  PREDICT_DEVNET_USDG_MINT,
  PREDICT_PM_AMM_PROGRAM_ID,
  PredicateKind,
  StrategyKind,
  TOKEN_2022_PROGRAM_ID,
  VenueAmmKind,
  VenueKind,
  WRAPPED_SOL_MINT,
} from "@blender-vaults/sdk";
import {
  createRpcConnection,
  loadKeeperKeypair,
  resolveRpcConfig,
} from "./rpc.js";

// ============================================================================
// Permissionless Devnet Traction & Telemetry Seeder (W1, W15)
// Accepts ANY baseMint & quoteMint; seeds BlenderVaults (CashAndCarry,
// DeltaNeutralLp, bSHORT-Lx, bLONG-Lx, VenueBank, BinaryMarket) AND builds
// live $PREDICT pm-AMM (EvWE8L...) devnet trades with Devnet USDG!
// ============================================================================

export interface DevnetSeedConfig {
  baseMint: PublicKey;
  quoteMint: PublicKey;
  predictCollateralMint: PublicKey;
  vaultId: bigint;
  shortPoolId: bigint;
  longPoolId: bigint;
  binaryMarketId: bigint;
  predictMarketSeed: bigint;
  dryRun: boolean;
}

export interface DevnetSeedPlan {
  authority: string;
  baseMint: string;
  quoteMint: string;
  predictProgramId: string;
  predictCollateralMint: string;
  derivedAddresses: {
    venueMarket: string;
    venueBankBase: string;
    shortPool: string;
    shortShareMint: string;
    longPool: string;
    longShareMint: string;
    cashAndCarryVault: string;
    deltaNeutralLpVault: string;
    binaryMarket: string;
    predictMarket: string;
    predictPool: string;
  };
  steps: Array<{
    name: string;
    programId: string;
    instruction: TransactionInstruction;
  }>;
}

export function buildDevnetSeedPlan(
  authority: PublicKey,
  config: Partial<DevnetSeedConfig> = {},
): DevnetSeedPlan {
  const baseMint = config.baseMint ?? WRAPPED_SOL_MINT;
  const quoteMint = config.quoteMint ?? DEVNET_USDC_MINT;
  const predictCollateralMint =
    config.predictCollateralMint ?? PREDICT_DEVNET_USDG_MINT;
  const vaultId = config.vaultId ?? 1n;
  const shortPoolId = config.shortPoolId ?? 1n;
  const longPoolId = config.longPoolId ?? 2n;
  const binaryMarketId = config.binaryMarketId ?? 101n;
  const predictMarketSeed = config.predictMarketSeed ?? 20261202n;

  const venue = deriveVenueMarketAddresses(baseMint, quoteMint);
  const bankBase = deriveVenueBankAddresses(baseMint);
  const shortPool = deriveShortPoolAddresses(quoteMint, baseMint, shortPoolId);
  const longPool = deriveLongPoolAddresses(quoteMint, baseMint, longPoolId);
  const binary = deriveBinaryMarketAddresses(binaryMarketId);
  const predict = derivePredictMarketAddresses(predictMarketSeed);
  const ccVault = deriveVaultAddresses(quoteMint, baseMint, vaultId, binary.binaryMarket);
  const dnVault = deriveVaultAddresses(
    quoteMint,
    baseMint,
    vaultId + 1n,
    binary.binaryMarket,
  );

  const nowTs = BigInt(Math.floor(Date.now() / 1000));
  const steps: DevnetSeedPlan["steps"] = [
    {
      name: "1. Init Permissionless VenueMarket (Perp + CLMM AMM)",
      programId: venue.venueMarket.toBase58(),
      instruction: buildInitVenueMarketIx({
        authority,
        baseMint,
        quoteMint,
        authorityBaseAta: authority,
        authorityQuoteAta: authority,
        oracleFeed: venue.venueMarket,
        oraclePriceE6: 180_000_000n,
        markPriceE6: 180_120_000n,
        fundingRateBpsPerDay: 6n,
        maintMarginBps: 500,
        initMarginBps: 1000,
        perpTakerFeeBps: 5,
        ammFeeBps: 30,
        ammKind: VenueAmmKind.Clmm,
        initialBaseDeposit: 10_000_000_000n,
        initialQuoteDeposit: 1_800_000_000n,
      }),
    },
    {
      name: "2. Init Permissionless Any-Mint Lending Bank (VenueBank)",
      programId: bankBase.venueBank.toBase58(),
      instruction: buildInitBankIx({
        payer: authority,
        mint: baseMint,
        baseRateBps: 200,
        slopeRateBps: 800,
        maxUtilizationBps: 9_000,
        collateralWeightBps: 8_000,
      }),
    },
    {
      name: "3. Init Token-2022 Leveraged SHORT Pool (bSHORT-Lx)",
      programId: shortPool.shortPool.toBase58(),
      instruction: buildInitShortPoolIx({
        authority,
        venueMarket: venue.venueMarket,
        quoteMint,
        baseMint,
        poolId: shortPoolId,
        venueKind: VenueKind.BlenderVenue,
        targetLeverageBps: 30_000,
        hardMaxLeverageBps: 200_000,
        rebalanceDriftBps: 5_000,
        hardMaxSlippageBps: 50,
        hardMaxKeeperBountyBps: 25,
        keeperBountyBps: 10,
        minRebalanceIntervalSecs: 30,
        maxOracleStalenessSecs: 60,
        maxOracleConfBps: 100,
      }),
    },
    {
      name: "4. Init Token-2022 Leveraged LONG Pool (bLONG-Lx)",
      programId: longPool.longPool.toBase58(),
      instruction: buildInitLongPoolIx({
        authority,
        venueMarket: venue.venueMarket,
        quoteMint,
        baseMint,
        poolId: longPoolId,
        venueKind: VenueKind.BlenderVenue,
        targetLeverageBps: 30_000,
        hardMaxLeverageBps: 200_000,
        rebalanceDriftBps: 5_000,
        hardMaxSlippageBps: 50,
        hardMaxKeeperBountyBps: 25,
        keeperBountyBps: 10,
        minRebalanceIntervalSecs: 30,
        maxOracleStalenessSecs: 60,
        maxOracleConfBps: 100,
      }),
    },
    {
      name: "5. Init Funding-Regime BinaryMarket (FUNDING_POS / FUNDING_NEG, Gaussian pm-AMM)",
      programId: binary.binaryMarket.toBase58(),
      instruction: buildInitBinaryMarketIx({
        creator: authority,
        decider: authority,
        oracleAccount: venue.venueMarket,
        collateralMint: quoteMint,
        marketId: binaryMarketId,
        predicateKind: PredicateKind.FundingRegime,
        ammCurve: BinaryAmmCurve.GaussianPmAmm,
        unitCollateral: 1_000_000n,
        mintEndSlot: 400_000_000n,
        decideEndSlot: 400_100_000n,
        expiryTs: nowTs + 86_400n,
        thresholdI64: 0n,
        upperBoundU64: 0n,
        ammFeeBps: 30,
        externalPmAmmPool: predict.pool,
      }),
    },
    {
      name: "6. Init Bidirectional Cash-and-Carry BlenderVault",
      programId: ccVault.vault.toBase58(),
      instruction: buildInitVaultIx({
        authority,
        feeRecipient: authority,
        venueMarket: venue.venueMarket,
        quoteMint,
        baseMint,
        shortPool: shortPool.shortPool,
        activeHedgeMarket: binary.binaryMarket,
        params: {
          vaultId,
          strategyKind: StrategyKind.CashAndCarry,
          ammMode: AmmMode.Cpmm,
          venueKind: VenueKind.BlenderVenue,
          fundingMode: FundingMode.AutoFlipBidirectional,
          hardMaxLeverageBps: 200_000,
          targetLeverageBps: 30_000,
          maxLeverageDriftBps: 5_000,
          fundingExitBpsPerDay: -5,
          fundingEnterBpsPerDay: 2,
          maxOracleStalenessSecs: 60,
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
      }),
    },
    {
      name: "7. Init Delta-Neutral CLMM LP x 3x Short BlenderVault",
      programId: dnVault.vault.toBase58(),
      instruction: buildInitVaultIx({
        authority,
        feeRecipient: authority,
        venueMarket: venue.venueMarket,
        quoteMint,
        baseMint,
        shortPool: shortPool.shortPool,
        activeHedgeMarket: binary.binaryMarket,
        params: {
          vaultId: vaultId + 1n,
          strategyKind: StrategyKind.DeltaNeutralLp,
          ammMode: AmmMode.Clmm,
          venueKind: VenueKind.BlenderVenue,
          fundingMode: FundingMode.BinaryHedged,
          hardMaxLeverageBps: 200_000,
          targetLeverageBps: 30_000,
          maxLeverageDriftBps: 5_000,
          fundingExitBpsPerDay: -5,
          fundingEnterBpsPerDay: 2,
          maxOracleStalenessSecs: 60,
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
      }),
    },
    {
      name: "8. $PREDICT pm-AMM: create_market (FUNDING_POS/FUNDING_NEG Epoch)",
      programId: PREDICT_PM_AMM_PROGRAM_ID.toBase58(),
      instruction: buildPredictCreateMarketIx({
        creator: authority,
        market: predict.market,
        collateralMint: predictCollateralMint,
        collateralVault: predict.collateralVault,
        yesMint: predict.yesMint,
        noMint: predict.noMint,
        resolver: authority,
        marketId: predictMarketSeed,
        question: "BlenderVaults 24h Cumulative Perp Funding >= 0 bps?",
        expiryTs: nowTs + 86_400n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      }),
    },
    {
      name: "9. $PREDICT pm-AMM: initialize_pool (Dynamic Gaussian L(t))",
      programId: PREDICT_PM_AMM_PROGRAM_ID.toBase58(),
      instruction: buildPredictInitializePoolIx({
        payer: authority,
        market: predict.market,
        pool: predict.pool,
        yesMint: predict.yesMint,
        noMint: predict.noMint,
        poolYesVault: predict.yesMint,
        poolNoVault: predict.noMint,
        lpMint: predict.lpMint,
        initialLiquidityL: 10_000_000n,
        feeBps: 30,
        isDynamic: true,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      }),
    },
    {
      name: "10. $PREDICT pm-AMM: buy_outcome_tokens (Acquire FUNDING_NEG Hedge)",
      programId: PREDICT_PM_AMM_PROGRAM_ID.toBase58(),
      instruction: buildPredictBuyOutcomeTokensIx({
        trader: authority,
        market: predict.market,
        pool: predict.pool,
        collateralMint: predictCollateralMint,
        collateralVault: predict.collateralVault,
        yesMint: predict.yesMint,
        noMint: predict.noMint,
        poolYesVault: predict.yesMint,
        poolNoVault: predict.noMint,
        traderCollateralAccount: authority,
        traderOutcomeAccount: authority,
        collateralIn: 25_000_000n,
        buyYes: false,
        minOutcomeOut: 1n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      }),
    },
    {
      name: "11. $PREDICT pm-AMM: swap (Rebalance Outcome Inventory)",
      programId: PREDICT_PM_AMM_PROGRAM_ID.toBase58(),
      instruction: buildPredictSwapIx({
        trader: authority,
        market: predict.market,
        pool: predict.pool,
        yesMint: predict.yesMint,
        noMint: predict.noMint,
        poolYesVault: predict.yesMint,
        poolNoVault: predict.noMint,
        traderYesAccount: authority,
        traderNoAccount: authority,
        amountIn: 5_000_000n,
        yesToNo: false,
        minAmountOut: 1n,
        tokenProgram: TOKEN_2022_PROGRAM_ID,
      }),
    },
  ];

  return {
    authority: authority.toBase58(),
    baseMint: baseMint.toBase58(),
    quoteMint: quoteMint.toBase58(),
    predictProgramId: PREDICT_PM_AMM_PROGRAM_ID.toBase58(),
    predictCollateralMint: predictCollateralMint.toBase58(),
    derivedAddresses: {
      venueMarket: venue.venueMarket.toBase58(),
      venueBankBase: bankBase.venueBank.toBase58(),
      shortPool: shortPool.shortPool.toBase58(),
      shortShareMint: shortPool.shortShareMint.toBase58(),
      longPool: longPool.longPool.toBase58(),
      longShareMint: longPool.longShareMint.toBase58(),
      cashAndCarryVault: ccVault.vault.toBase58(),
      deltaNeutralLpVault: dnVault.vault.toBase58(),
      binaryMarket: binary.binaryMarket.toBase58(),
      predictMarket: predict.market.toBase58(),
      predictPool: predict.pool.toBase58(),
    },
    steps,
  };
}

export async function runDevnetSeeder(options?: {
  dryRun?: boolean;
  baseMint?: PublicKey;
  quoteMint?: PublicKey;
}): Promise<{
  dryRun: boolean;
  cluster: string;
  predictDeployment: Awaited<ReturnType<typeof fetchPredictDeploymentStatus>> | null;
  plan: DevnetSeedPlan;
  signatures: string[];
}> {
  const dryRun = options?.dryRun ?? true;
  const rpcCfg = resolveRpcConfig();
  const connection = createRpcConnection(rpcCfg);
  const { keypair } = loadKeeperKeypair(dryRun);
  const plan = buildDevnetSeedPlan(keypair.publicKey, {
    baseMint: options?.baseMint,
    quoteMint: options?.quoteMint,
    dryRun,
  });

  const predictDeployment = await fetchPredictDeploymentStatus(connection).catch(
    () => null,
  );
  const signatures: string[] = [];

  if (!dryRun) {
    const balance = await connection.getBalance(keypair.publicKey);
    if (balance < 50_000_000) {
      throw new Error(
        `Insufficient devnet SOL balance (${balance} lamports) for ${keypair.publicKey.toBase58()}. Fund via faucet first.`,
      );
    }
    for (const step of plan.steps) {
      const tx = new Transaction().add(step.instruction);
      const { blockhash } = await connection.getLatestBlockhash();
      tx.recentBlockhash = blockhash;
      tx.feePayer = keypair.publicKey;
      tx.sign(keypair);
      const sig = await connection.sendRawTransaction(tx.serialize(), {
        skipPreflight: false,
      });
      signatures.push(sig);
    }
  }

  return {
    dryRun,
    cluster: rpcCfg.clusterLabel,
    predictDeployment,
    plan,
    signatures,
  };
}

const isDirectSeeder =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("devnet-seeder.ts") ||
    process.argv[1].endsWith("devnet-seeder.js"));

if (isDirectSeeder) {
  const isLive = process.argv.includes("--live");
  const baseIdx = process.argv.indexOf("--base-mint");
  const quoteIdx = process.argv.indexOf("--quote-mint");
  const baseMint =
    baseIdx >= 0 && process.argv[baseIdx + 1]
      ? new PublicKey(process.argv[baseIdx + 1]!)
      : undefined;
  const quoteMint =
    quoteIdx >= 0 && process.argv[quoteIdx + 1]
      ? new PublicKey(process.argv[quoteIdx + 1]!)
      : undefined;

  const result = await runDevnetSeeder({
    dryRun: !isLive,
    baseMint,
    quoteMint,
  });
  console.log(
    JSON.stringify(
      {
        event: "devnet_seeder_complete",
        contributor: "ANON",
        dryRun: result.dryRun,
        cluster: result.cluster,
        predictDeployment: result.predictDeployment,
        derivedAddresses: result.plan.derivedAddresses,
        stepCount: result.plan.steps.length,
        steps: result.plan.steps.map((s) => ({
          name: s.name,
          programId: s.programId,
          dataBytes: s.instruction.data.byteLength,
          accountCount: s.instruction.keys.length,
        })),
        signatures: result.signatures,
        solscanLinks: result.signatures.map(
          (s) => `https://solscan.io/tx/${s}?cluster=devnet`,
        ),
      },
      null,
      2,
    ),
  );
}
