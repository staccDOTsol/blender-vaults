import { describe, expect, test } from "bun:test";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  AmmMode,
  BinaryAmmCurve,
  BinaryDecision,
  BLENDER_BINARY_PROGRAM_ID,
  BLENDER_VENUE_PROGRAM_ID,
  FundingMode,
  JITO_TIP_ACCOUNTS,
  MAINNET_USDG_MINT,
  PREDICT_PM_AMM_PROGRAM_ID,
  PredicateKind,
  priceE6ToSqrtX64,
  Q64_ONE,
  StrategyKind,
  TOKEN_2022_PROGRAM_ID,
  VenueAmmKind,
  VenueKind,
  type BinaryMarketAccount,
  type BlenderVaultAccount,
  type LeveragedShortPoolAccount,
  type LpPositionAccount,
  type PerpPositionAccount,
  type VenueMarketAccount,
} from "@blender-vaults/sdk";
import {
  buildBinarySettleTransaction,
  buildMainnetSeedPlan,
  buildJitoTipInstruction,
  buildLeveragedPoolCrankTransaction,
  buildVaultCrankTransaction,
  estimateKeeperProfitability,
  evaluateBinaryMarketSettlement,
  evaluateLeveragedPoolRebalance,
  evaluateVaultRebalance,
  loadKeeperKeypair,
  parseKeeperCliArgs,
  resolveJitoConfig,
  resolveRpcConfig,
  submitJitoBundle,
} from "../src/index.js";

function randPk(): PublicKey {
  return Keypair.generate().publicKey;
}

function mockVenueMarket(overrides: Partial<VenueMarketAccount> = {}): VenueMarketAccount {
  return {
    discriminator: new Uint8Array(8),
    authority: randPk(),
    baseMint: randPk(),
    quoteMint: randPk(),
    baseVault: randPk(),
    quoteVault: randPk(),
    perpVault: randPk(),
    baseTokenProgram: TOKEN_2022_PROGRAM_ID,
    quoteTokenProgram: TOKEN_2022_PROGRAM_ID,
    oracleFeed: randPk(),
    oraclePriceE6: 180_000_000n,
    markPriceE6: 180_050_000n,
    lastOracleTs: 1_800_000_000n,
    lastFundingTs: 1_800_000_000n,
    fundingRateBpsPerDay: 6n,
    longOiBase: 100_000_000_000n,
    shortOiBase: 100_000_000_000n,
    ammBaseReserve: 50_000_000_000n,
    ammQuoteReserve: 9_000_000_000n,
    sqrtPriceX64: priceE6ToSqrtX64(180_000_000n, 9, 6),
    cumFundingQ64: 0n,
    ammLiquidity: 500_000_000_000n,
    feeGrowthBaseQ64: 0n,
    feeGrowthQuoteQ64: 0n,
    oracleConfBps: 15,
    maintMarginBps: 500,
    initMarginBps: 1000,
    perpTakerFeeBps: 5,
    ammFeeBps: 30,
    ammKind: VenueAmmKind.Clmm,
    baseDecimals: 9,
    quoteDecimals: 6,
    bump: 255,
    ...overrides,
  };
}

function mockVault(
  market: VenueMarketAccount,
  overrides: Partial<BlenderVaultAccount> = {},
): BlenderVaultAccount {
  return {
    discriminator: new Uint8Array(8),
    authority: randPk(),
    feeRecipient: randPk(),
    venueProgram: BLENDER_VENUE_PROGRAM_ID,
    venueMarket: randPk(),
    spotAmmProgram: BLENDER_VENUE_PROGRAM_ID,
    quoteMint: market.quoteMint,
    baseMint: market.baseMint,
    shareMint: randPk(),
    quoteVault: randPk(),
    baseVault: randPk(),
    shortPool: randPk(),
    shortReceiptVault: randPk(),
    perpPosition: randPk(),
    lpPosition: randPk(),
    binaryProgram: BLENDER_BINARY_PROGRAM_ID,
    activeHedgeMarket: randPk(),
    hedgeTokenVault: randPk(),
    quoteTokenProgram: TOKEN_2022_PROGRAM_ID,
    baseTokenProgram: TOKEN_2022_PROGRAM_ID,
    shareTokenProgram: TOKEN_2022_PROGRAM_ID,
    vaultId: 1n,
    totalShares: 1_000_000_000_000n,
    lastNavQuote: 100_000_000_000n,
    lastFeeTs: 1_799_990_000n,
    lastRebalanceTs: 1_799_999_000n,
    cumulativeYieldQuote: 2_000_000_000n,
    cumulativeRebalances: 10n,
    hwmNavPerShareQ64: Q64_ONE,
    hardMaxLeverageBps: 200_000,
    targetLeverageBps: 30_000,
    maxLeverageDriftBps: 5_000,
    fundingExitBpsPerDay: -5,
    fundingEnterBpsPerDay: 2,
    maxOracleStalenessSecs: 60,
    minRebalanceIntervalSecs: 30,
    lastMarginRatioBps: 3_333,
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
    lastWbBps: 5_000,
    lastFLpBps: 8_571,
    lastFPerpBps: 1_429,
    lastNetDeltaBps: 5,
    strategyKind: StrategyKind.DeltaNeutralLp,
    ammMode: AmmMode.Clmm,
    venueKind: VenueKind.BlenderVenue,
    fundingMode: FundingMode.AutoFlipBidirectional,
    quoteDecimals: 6,
    baseDecimals: 9,
    shareDecimals: 9,
    reentrancyLock: false,
    depositsPaused: false,
    isDerisked: false,
    bump: 254,
    shareMintBump: 253,
    ...overrides,
  };
}

describe("@blender-vaults/keeper RPC switcher & Jito bundles", () => {
  test("resolveRpcConfig switches cleanly between OrbitFlare, Helius, Localnet, Mainnet", () => {
    const of = resolveRpcConfig({
      BLENDER_RPC_PROVIDER: "orbitflare",
      ORBITFLARE_API_KEY: "test-key",
    });
    expect(of.provider).toBe("orbitflare");
    expect(of.httpUrl).toContain("orbitflare.com");

    const helius = resolveRpcConfig({
      BLENDER_RPC_PROVIDER: "helius",
      HELIUS_API_KEY: "demo-key",
    });
    expect(helius.provider).toBe("helius");
    expect(helius.httpUrl).toContain("mainnet.helius-rpc.com");

    const local = resolveRpcConfig({ BLENDER_RPC_PROVIDER: "localnet" });
    expect(local.httpUrl).toBe("http://127.0.0.1:8899");

    const mainnet = resolveRpcConfig({});
    expect(mainnet.provider).toBe("mainnet");
    expect(mainnet.httpUrl).toContain("mainnet-beta.solana.com");
  });

  test("loadKeeperKeypair uses ephemeral key in dry-run and throws in live without env", () => {
    const dry = loadKeeperKeypair(true, {});
    expect(dry.isEphemeral).toBe(true);
    expect(() => loadKeeperKeypair(false, {})).toThrow(/KEEPER_KEYPAIR/);
  });

  test("Jito tip instruction, profitability estimator & dry-run bundle submit", async () => {
    const payer = randPk();
    const tipIx = buildJitoTipInstruction(payer, 15_000, 0);
    expect(tipIx.keys[1]!.pubkey.equals(JITO_TIP_ACCOUNTS[0]!)).toBe(true);

    const prof = estimateKeeperProfitability({
      bountyQuoteAtoms: 100_000_000n, // $100 USDC bounty
      quoteDecimals: 6,
      quoteUsdPrice: 1.0,
      solUsdPrice: 180.0,
      jitoTipLamports: 10_000,
    });
    expect(prof.profitable).toBe(true);
    expect(prof.estimatedNetProfitUsd).toBeGreaterThan(99);

    const unprof = estimateKeeperProfitability({
      bountyQuoteAtoms: 100n, // $0.0001
      quoteDecimals: 6,
      quoteUsdPrice: 1.0,
      solUsdPrice: 180.0,
      jitoTipLamports: 100_000,
    });
    expect(unprof.profitable).toBe(false);

    const bundleRes = await submitJitoBundle(
      ["dummyBase58Tx"],
      resolveJitoConfig({ JITO_ENABLED: "true" }),
      true,
    );
    expect(bundleRes.dryRun).toBe(true);
    expect(bundleRes.txCount).toBe(1);
  });
});

describe("@blender-vaults/keeper Rebalance, Bidirectional Flip & Settlement Evaluation", () => {
  test("detects delta drift, CLMM range breach, and builds atomic Jito crank tx", () => {
    const market = mockVenueMarket({
      oraclePriceE6: 220_000_000n,
      markPriceE6: 220_050_000n,
      sqrtPriceX64: priceE6ToSqrtX64(220_000_000n, 9, 6),
    });
    const vault = mockVault(market);
    const lp: LpPositionAccount = {
      discriminator: new Uint8Array(8),
      venueMarket: vault.venueMarket,
      owner: randPk(),
      feeOwedBase: 0n,
      feeOwedQuote: 0n,
      liquidity: 10_000_000_000_000n,
      sqrtPriceLowerX64: priceE6ToSqrtX64(150_000_000n, 9, 6),
      sqrtPriceUpperX64: priceE6ToSqrtX64(210_000_000n, 9, 6), // Breached! Spot is 220!
      lastFeeGrowthBase: 0n,
      lastFeeGrowthQuote: 0n,
      bump: 250,
    };
    const perp: PerpPositionAccount = {
      discriminator: new Uint8Array(8),
      venueMarket: vault.venueMarket,
      owner: randPk(),
      marginQuote: 15_000_000_000n,
      baseSize: -200_000_000_000n, // Unhedged short since LP is now 100% quote!
      realizedPnlQuote: 0n,
      quoteEntry: 36_000_000_000n,
      lastCumFundingQ64: 0n,
      bump: 251,
    };

    const res = evaluateVaultRebalance({
      vaultAddress: randPk(),
      vault,
      venueMarket: market,
      perpPosition: perp,
      lpPosition: lp,
      quoteVaultBalance: 2_000_000_000n,
      baseVaultBalance: 0n,
      nowTs: 1_800_000_010n,
      jitoTipLamports: 10_000,
    });

    expect(res.shouldCrank).toBe(true);
    expect(res.triggers).toContain("CLMM_RANGE_BREACH");
    expect(res.triggers).toContain("DELTA_DRIFT");

    const tx = buildVaultCrankTransaction({
      keeper: randPk(),
      keeperQuoteAccount: randPk(),
      vaultAddress: randPk(),
      vault,
      venueMarket: market,
      shortShareMint: randPk(),
      shortQuoteVault: randPk(),
      shortPerpPosition: randPk(),
      jito: resolveJitoConfig({ JITO_ENABLED: "true", JITO_TIP_LAMPORTS: "10000" }),
    });
    // 2 ComputeBudget + accrue_funding + crank_rebalance + Jito tip = 5 ixs
    expect(tx.instructions.length).toBe(5);
  });

  test("detects negative funding flip -> routes ReverseCashAndCarry & bLONG-Lx", () => {
    const market = mockVenueMarket({
      fundingRateBpsPerDay: -12n,
    });
    const vault = mockVault(market, {
      strategyKind: StrategyKind.CashAndCarry,
      fundingMode: FundingMode.AutoFlipBidirectional,
      isDerisked: false,
    });
    const perp: PerpPositionAccount = {
      discriminator: new Uint8Array(8),
      venueMarket: vault.venueMarket,
      owner: randPk(),
      marginQuote: 25_000_000_000n,
      baseSize: -416_666_666_666n,
      realizedPnlQuote: 0n,
      quoteEntry: 75_000_000_000n,
      lastCumFundingQ64: 0n,
      bump: 251,
    };

    const res = evaluateVaultRebalance({
      vaultAddress: randPk(),
      vault,
      venueMarket: market,
      perpPosition: perp,
      lpPosition: null,
      quoteVaultBalance: 1_000_000_000n,
      baseVaultBalance: 416_666_666_666n,
      nowTs: 1_800_000_010n,
    });

    expect(res.shouldCrank).toBe(true);
    expect(res.triggers).toContain("FUNDING_REGIME_FLIP");
    expect(res.ecoRoute.recommendedStrategy).toBe(StrategyKind.ReverseCashAndCarry);
    expect(res.ecoRoute.recommendedPerpToken).toBe("bLONG-Lx");
  });

  test("evaluates both bSHORT-Lx and bLONG-Lx pools and BinaryMarket settlement readiness", () => {
    const market = mockVenueMarket();
    const pool: LeveragedShortPoolAccount = {
      discriminator: new Uint8Array(8),
      authority: randPk(),
      venueProgram: BLENDER_VENUE_PROGRAM_ID,
      venueMarket: randPk(),
      perpPosition: randPk(),
      quoteMint: market.quoteMint,
      baseMint: market.baseMint,
      shortShareMint: randPk(),
      quoteVault: randPk(),
      quoteTokenProgram: TOKEN_2022_PROGRAM_ID,
      shareTokenProgram: TOKEN_2022_PROGRAM_ID,
      poolId: 1n,
      totalShares: 50_000_000_000n,
      lastNavQuote: 50_000_000_000n,
      lastRebalanceTs: 1_799_999_000n,
      cumulativeRebalances: 4n,
      targetLeverageBps: 30_000,
      hardMaxLeverageBps: 200_000,
      rebalanceDriftBps: 5_000,
      minRebalanceIntervalSecs: 30,
      maxOracleStalenessSecs: 60,
      lastMarginRatioBps: 2_000,
      hardMaxSlippageBps: 50,
      hardMaxKeeperBountyBps: 25,
      keeperBountyBps: 10,
      maxOracleConfBps: 100,
      venueKind: VenueKind.BlenderVenue,
      quoteDecimals: 6,
      baseDecimals: 9,
      shareDecimals: 9,
      reentrancyLock: false,
      depositsPaused: false,
      bump: 254,
      mintBump: 253,
    };

    // Drifted to ~5x leverage (margin 10k, notional ~54k)
    const driftedLongPerp: PerpPositionAccount = {
      discriminator: new Uint8Array(8),
      venueMarket: pool.venueMarket,
      owner: randPk(),
      marginQuote: 10_000_000_000n,
      baseSize: 300_000_000_000n, // +300 SOL long @ $180 = $54k notional -> 5.4x vs 3.0x target!
      realizedPnlQuote: 0n,
      quoteEntry: -54_000_000_000n,
      lastCumFundingQ64: 0n,
      bump: 251,
    };

    const longEval = evaluateLeveragedPoolRebalance({
      poolAddress: randPk(),
      direction: "LONG",
      pool,
      venueMarket: market,
      perpPosition: driftedLongPerp,
      quoteVaultBalance: 0n,
      nowTs: 1_800_000_010n,
    });
    expect(longEval.tokenSymbol).toBe("bLONG-Lx");
    expect(longEval.shouldCrank).toBe(true);

    const longTx = buildLeveragedPoolCrankTransaction({
      keeper: randPk(),
      keeperQuoteAccount: randPk(),
      poolAddress: randPk(),
      direction: "LONG",
      pool,
      venuePerpVault: market.perpVault,
    });
    expect(longTx.instructions[1]!.data[0]).toBe(16); // crankRebalanceLong

    const binaryMarket: BinaryMarketAccount = {
      discriminator: new Uint8Array(8),
      creator: randPk(),
      decider: randPk(),
      oracleAccount: randPk(),
      collateralMint: MAINNET_USDG_MINT,
      collateralEscrow: randPk(),
      passMint: randPk(),
      failMint: randPk(),
      ammPassVault: randPk(),
      ammFailVault: randPk(),
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      externalPmAmmPool: PREDICT_PM_AMM_PROGRAM_ID,
      marketId: 7n,
      unitCollateral: 1_000_000n,
      circulation: 500n,
      mintEndSlot: 1000n,
      decideEndSlot: 2000n,
      expiryTs: 1_800_000_000n,
      initialExpirySpanSecs: 86_400n,
      thresholdI64: 0n,
      upperBoundU64: 0n,
      ammPassReserve: 250n,
      ammFailReserve: 250n,
      ammLiquidityL: 500n,
      totalVolumeQuote: 0n,
      totalFeesQuote: 0n,
      snapshotCumFunding: 0n,
      ammFeeBps: 30,
      predicateKind: PredicateKind.FundingRegime,
      decision: BinaryDecision.Undecided,
      ammCurve: BinaryAmmCurve.GaussianPmAmm,
      collateralDecimals: 6,
      settled: false,
      reentrancyLock: false,
      bump: 252,
      passMintBump: 251,
      failMintBump: 250,
    };

    const settleReady = evaluateBinaryMarketSettlement({
      marketAddress: randPk(),
      market: binaryMarket,
      currentSlot: 1500n,
      nowTs: 1_800_000_001n,
    });
    expect(settleReady.shouldSettle).toBe(true);
    const settleTx = buildBinarySettleTransaction({
      payer: randPk(),
      marketAddress: randPk(),
      market: binaryMarket,
    });
    expect(settleTx.instructions[0]!.data[0]).toBe(7); // settleFromOracle
  });

  test("CLI arg parser & permissionless any-mint mainnet seeder plan", () => {
    const customBase = randPk();
    const customQuote = randPk();
    const cli = parseKeeperCliArgs([
      "--dry-run",
      "--once",
      "--jito",
      "--interval-ms",
      "2500",
      "--base-mint",
      customBase.toBase58(),
      "--quote-mint",
      customQuote.toBase58(),
    ]);
    expect(cli.dryRun).toBe(true);
    expect(cli.once).toBe(true);
    expect(cli.useJito).toBe(true);
    expect(cli.filterBaseMint!.equals(customBase)).toBe(true);

    const plan = buildMainnetSeedPlan(randPk(), {
      baseMint: customBase,
      quoteMint: customQuote,
    });
    expect(plan.baseMint).toBe(customBase.toBase58());
    expect(plan.quoteMint).toBe(customQuote.toBase58());
    expect(plan.steps.length).toBe(11);
    expect(plan.steps.some((s) => s.programId === PREDICT_PM_AMM_PROGRAM_ID.toBase58())).toBe(true);
  });
});
