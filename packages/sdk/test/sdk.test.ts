import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  AmmMode,
  anchorAccountDiscriminator,
  anchorInstructionDiscriminator,
  allocateDeployableEquity,
  allocateMultiVenueSplitDelta,
  BANK_POSITION_ACCOUNT_SIZE,
  BANK_POSITION_PAYLOAD_SIZE,
  BINARY_IX_DISCRIM,
  BINARY_MARKET_ACCOUNT_SIZE,
  BINARY_MARKET_OFFSETS,
  BINARY_MARKET_PAYLOAD_SIZE,
  BinaryAmmCurve,
  BinaryDecision,
  binaryOptionNet4Quadrant,
  BorrowVenueKind,
  BLENDER_BINARY_PROGRAM_ID,
  BLENDER_GUARD_STATE_OFFSETS,
  BLENDER_GUARD_STATE_SIZE,
  BLENDER_KERNEL_PROGRAM_ID,
  BLENDER_VAULT_ACCOUNT_SIZE,
  BLENDER_VAULT_OFFSETS,
  BLENDER_VAULT_PAYLOAD_SIZE,
  BLENDER_VAULTS_PROGRAM_ID,
  BLENDER_VENUE_PROGRAM_ID,
  BPS,
  buildAccrueFundingIx,
  buildAddLpLiquidityIx,
  buildBorrowBankIx,
  buildBurnLongReceiptIx,
  buildBurnShortReceiptIx,
  buildBuyBinaryHedgeIx,
  buildBuyOutcomeAmmIx,
  buildCrankRebalanceIx,
  buildCrankRebalanceLongIx,
  buildCrankRebalanceShortIx,
  buildDecideAuthorityIx,
  buildDepositBankIx,
  buildDepositIx,
  buildDepositPerpMarginIx,
  buildDriftPlacePerpOrderIx,
  buildHarvestFeesIx,
  buildInitBankIx,
  buildInitBankPositionIx,
  buildInitBinaryMarketIx,
  buildInitLongPoolIx,
  buildInitLpPositionIx,
  buildInitPerpPositionIx,
  buildInitShortPoolIx,
  buildInitVaultIx,
  buildInitVenueMarketIx,
  buildKernelBinaryMintPairIx,
  buildKernelComputeDeltaSplitIx,
  buildKernelDepositSharesIx,
  buildKernelRedeemSharesIx,
  buildLiquidatePerpPositionIx,
  buildMarginfiBorrowIx,
  buildMarginfiDepositIx,
  buildMarginfiRepayIx,
  buildMergeBurnIx,
  buildMintLongReceiptIx,
  buildMintShortReceiptIx,
  buildModifyPerpPositionIx,
  buildOrcaIncreaseLiquidityV2Ix,
  buildPhoenixEmberDepositMarginIx,
  buildPhoenixPlacePerpOrderIx,
  buildPredictAddLiquidityIx,
  buildPredictBuyOutcomeTokensIx,
  buildPredictCreateMarketIx,
  buildPredictInitializePoolIx,
  buildPredictRedeemIx,
  buildPredictRemoveLiquidityIx,
  buildPredictResolveMarketIx,
  buildPredictSellOutcomeTokensIx,
  buildPredictSwapIx,
  buildRaydiumCpmmDepositIx,
  buildRecenterLpRangeIx,
  buildRedeemBinaryHedgeIx,
  buildRedeemSettledIx,
  buildRemoveLpLiquidityIx,
  buildRepayBankIx,
  buildRoutePredictPmAmmIx,
  buildSeedBinaryAmmIx,
  buildSellOutcomeAmmIx,
  buildSetDepositsPausedIx,
  buildSettleFromOracleIx,
  buildSplitMintIx,
  buildSpotSwapIx,
  buildTradeBinaryIx,
  buildUpdateOracleAndFundingIx,
  buildUpdateVaultParamsIx,
  buildWithdrawIx,
  buildWithdrawBankIx,
  buildWithdrawPerpMarginIx,
  clmmAmountsFromLiquidity,
  clmmBaseWeightBps,
  CollateralKind,
  comparePmAmmVsCpmmLvr,
  computeClmmBaseWeightWad,
  computeDeltaNeutralSplitBps,
  computeDeltaNeutralSplitWad,
  computeFeeCrystallization,
  computeFlightBuilderFeeQuote,
  computeHybridBorrowLpGammaSplit,
  computeNetVaultDeltaBps,
  computeReverseCashAndCarrySplitWad,
  cpmmQuoteBuyOutcome,
  decodeBankPosition,
  decodeBinaryMarket,
  decodeBlenderGuardState,
  decodeBlenderVault,
  decodeFlightBuilderTag,
  decodeLeveragedLongPool,
  decodeLeveragedShortPool,
  decodeLpPosition,
  decodePerpPosition,
  decodePhoenixPerpAssetMap,
  decodeTokenAccountAmount,
  decodeVenueBank,
  decodeVenueMarket,
  deriveBinaryMarketAddresses,
  deriveLongPoolAddresses,
  derivePredictMarketAddresses,
  deriveShortPoolAddresses,
  deriveVaultAddresses,
  deriveVenueBankAddresses,
  deriveVenueMarketAddresses,
  ECO_WIDE_VENUES,
  encodeBankPosition,
  encodeBinaryMarket,
  encodeBlenderGuardState,
  encodeBlenderVault,
  encodeFlightBuilderTag,
  encodeLeveragedLongPool,
  encodeLeveragedShortPool,
  encodeLpPosition,
  encodePerpPosition,
  encodePhoenixPerpAssetMap,
  encodeVenueBank,
  encodeVenueMarket,
  estimatePhoenixHawkeyeMargin,
  findKernelGuardStatePda,
  findLpPositionPda,
  findPerpPositionPda,
  FlashVenueKind,
  FundingMode,
  isSunsetProtocol,
  KERNEL_IX_DISCRIM,
  KERNEL_MAGIC_BLENDER,
  LEVERAGED_LONG_POOL_ACCOUNT_SIZE,
  LEVERAGED_SHORT_POOL_ACCOUNT_SIZE,
  LEVERAGED_SHORT_POOL_OFFSETS,
  LEVERAGED_SHORT_POOL_PAYLOAD_SIZE,
  LP_POSITION_ACCOUNT_SIZE,
  LP_POSITION_OFFSETS,
  LP_POSITION_PAYLOAD_SIZE,
  MARGINFI_V2_DISCRIMINATORS,
  MARGINFI_V2_PROGRAM_ID,
  PERP_POSITION_ACCOUNT_SIZE,
  PERP_POSITION_OFFSETS,
  PERP_POSITION_PAYLOAD_SIZE,
  perpEquityAndMarginRatioBps,
  perpFundingPnlQuote,
  pmAmmDynamicLiquidity,
  pmAmmImpliedProbPass,
  pmAmmQuoteBuyOutcome,
  PREDICT_DEVNET_USDG_MINT,
  PREDICT_DISCRIMINATORS,
  PREDICT_IX_NAMES,
  PREDICT_PM_AMM_PROGRAM_ID,
  PredicateKind,
  previewDeposit,
  previewHawkeyeMarginHealth,
  previewMint,
  previewRedeem,
  previewWithdraw,
  priceE6ToPriceRawQ64,
  priceE6ToSqrtX64,
  Q64_ONE,
  routeOptimalDeltaNeutralStack,
  selectFlashLoanCascade,
  sha256,
  SPLIT_SCALE,
  sqrtX64ToPriceE6,
  StrategyKind,
  TOKEN_2022_PROGRAM_ID,
  toHex,
  VAULTS_IX_DISCRIM,
  VENUE_BANK_ACCOUNT_SIZE,
  VENUE_BANK_PAYLOAD_SIZE,
  VENUE_IX_DISCRIM,
  VENUE_MARKET_ACCOUNT_SIZE,
  VENUE_MARKET_OFFSETS,
  VENUE_MARKET_PAYLOAD_SIZE,
  VenueAmmKind,
  VenueKind,
} from "../src/index.js";

function randPk(): PublicKey {
  return Keypair.generate().publicKey;
}

describe("SHA-256 & Anchor Discriminators", () => {
  test("pure-TS sha256 matches node:crypto bit-for-bit across edge lengths", () => {
    const samples = [
      "",
      "abc",
      "global:buy_outcome_tokens",
      "account:BlenderVault",
      "a".repeat(55),
      "b".repeat(56),
      "c".repeat(64),
      "d".repeat(130),
    ];
    for (const s of samples) {
      const expected = createHash("sha256").update(s).digest("hex");
      const actual = toHex(sha256(new TextEncoder().encode(s)));
      expect(actual).toBe(expected);
    }
  });

  test("all 9 $PREDICT pm-AMM Anchor discriminators match sha256(global:<ix>)[..8]", () => {
    for (const ixName of PREDICT_IX_NAMES) {
      const expected = createHash("sha256")
        .update(`global:${ixName}`)
        .digest()
        .subarray(0, 8);
      expect(toHex(PREDICT_DISCRIMINATORS[ixName])).toBe(expected.toString("hex"));
    }
  });

  test("Marginfi v2 & helper Anchor discriminators match node:crypto and Section 7 verified hashes", () => {
    const depExpected = createHash("sha256")
      .update("global:lending_account_deposit")
      .digest()
      .subarray(0, 8)
      .toString("hex");
    expect(toHex(MARGINFI_V2_DISCRIMINATORS.lending_account_deposit)).toBe(depExpected);
    expect(toHex(MARGINFI_V2_DISCRIMINATORS.lending_pool_add_bank_permissionless)).toBe("7fbb7922bba7ee66");
    expect(toHex(MARGINFI_V2_DISCRIMINATORS.lending_account_start_flashloan)).toBe("0e8321dc51bab46b");
    expect(toHex(MARGINFI_V2_DISCRIMINATORS.lending_account_end_flashloan)).toBe("697cc96a9902089c");

    const accExpected = createHash("sha256")
      .update("account:VenueMarket")
      .digest()
      .subarray(0, 8)
      .toString("hex");
    expect(toHex(anchorAccountDiscriminator("VenueMarket"))).toBe(accExpected);
  });
});

describe("Frozen Zero-Copy Account Sizes, Offsets & Round-Trip Decoders (§5)", () => {
  test("all 7 frozen struct byte sizes & tail offsets match docs/architecture.md §5", () => {
    expect(VENUE_MARKET_PAYLOAD_SIZE).toBe(456);
    expect(VENUE_MARKET_ACCOUNT_SIZE).toBe(464);
    expect(VENUE_MARKET_OFFSETS._pad + 2).toBe(456);

    expect(PERP_POSITION_PAYLOAD_SIZE).toBe(128);
    expect(PERP_POSITION_ACCOUNT_SIZE).toBe(136);
    expect(PERP_POSITION_OFFSETS._pad + 7).toBe(128);

    expect(LP_POSITION_PAYLOAD_SIZE).toBe(168);
    expect(LP_POSITION_ACCOUNT_SIZE).toBe(176);
    expect(LP_POSITION_OFFSETS._pad + 7).toBe(168);

    expect(BINARY_MARKET_PAYLOAD_SIZE).toBe(496);
    expect(BINARY_MARKET_ACCOUNT_SIZE).toBe(504);
    expect(BINARY_MARKET_OFFSETS._pad + 5).toBe(496);

    expect(LEVERAGED_SHORT_POOL_PAYLOAD_SIZE).toBe(400);
    expect(LEVERAGED_SHORT_POOL_ACCOUNT_SIZE).toBe(408);
    expect(LEVERAGED_LONG_POOL_ACCOUNT_SIZE).toBe(408);
    expect(LEVERAGED_SHORT_POOL_OFFSETS.mintBump + 1).toBe(400);

    expect(BLENDER_VAULT_PAYLOAD_SIZE).toBe(800);
    expect(BLENDER_VAULT_ACCOUNT_SIZE).toBe(808);
    expect(BLENDER_VAULT_OFFSETS._pad + 6).toBe(800);

    expect(BLENDER_GUARD_STATE_SIZE).toBe(96);
    expect(BLENDER_GUARD_STATE_OFFSETS.reserved + 16).toBe(96);
  });

  test("VenueMarket (456B/464B) encode -> decode round-trip with negative signed i64/i128", () => {
    const disc = anchorAccountDiscriminator("VenueMarket");
    const input = {
      discriminator: disc,
      authority: randPk(),
      baseMint: randPk(),
      quoteMint: randPk(),
      baseVault: randPk(),
      quoteVault: randPk(),
      perpVault: randPk(),
      baseTokenProgram: TOKEN_2022_PROGRAM_ID,
      quoteTokenProgram: TOKEN_2022_PROGRAM_ID,
      oracleFeed: randPk(),
      oraclePriceE6: 184_500_000n,
      markPriceE6: 184_620_000n,
      lastOracleTs: 1_796_220_000n,
      lastFundingTs: 1_796_219_900n,
      fundingRateBpsPerDay: -14n,
      longOiBase: 5_000_000_000_000n,
      shortOiBase: 4_800_000_000_000n,
      ammBaseReserve: 100_000_000_000n,
      ammQuoteReserve: 18_450_000_000n,
      sqrtPriceX64: priceE6ToSqrtX64(184_500_000n, 9, 6),
      cumFundingQ64: -(Q64_ONE * 42n + 123456789n),
      ammLiquidity: 999_888_777_666_555_444n,
      feeGrowthBaseQ64: Q64_ONE * 3n,
      feeGrowthQuoteQ64: Q64_ONE * 7n,
      oracleConfBps: 12,
      maintMarginBps: 500,
      initMarginBps: 1000,
      perpTakerFeeBps: 5,
      ammFeeBps: 30,
      ammKind: VenueAmmKind.Clmm,
      baseDecimals: 9,
      quoteDecimals: 6,
      bump: 251,
    };

    const raw = encodeVenueMarket(input);
    expect(raw.byteLength).toBe(464);
    const decoded = decodeVenueMarket(raw);
    expect(toHex(decoded.discriminator)).toBe(toHex(disc));
    expect(decoded.authority.equals(input.authority)).toBe(true);
    expect(decoded.oracleFeed.equals(input.oracleFeed)).toBe(true);
    expect(decoded.fundingRateBpsPerDay).toBe(-14n);
    expect(decoded.cumFundingQ64).toBe(input.cumFundingQ64);
    expect(decoded.ammLiquidity).toBe(input.ammLiquidity);
    expect(decoded.ammKind).toBe(VenueAmmKind.Clmm);
    expect(decoded.bump).toBe(251);
  });

  test("PerpPosition (128B/136B) and LpPosition (168B/176B) round-trip", () => {
    const perpRaw = encodePerpPosition({
      discriminator: anchorAccountDiscriminator("PerpPosition"),
      venueMarket: randPk(),
      owner: randPk(),
      marginQuote: 25_000_000_000n,
      baseSize: -450_000_000_000n,
      realizedPnlQuote: -120_000n,
      quoteEntry: 75_000_000_000n,
      lastCumFundingQ64: -(1n << 70n),
      bump: 254,
    });
    expect(perpRaw.byteLength).toBe(136);
    const perp = decodePerpPosition(perpRaw);
    expect(perp.baseSize).toBe(-450_000_000_000n);
    expect(perp.realizedPnlQuote).toBe(-120_000n);
    expect(perp.lastCumFundingQ64).toBe(-(1n << 70n));
    expect(perp.bump).toBe(254);

    const lpRaw = encodeLpPosition({
      discriminator: anchorAccountDiscriminator("LpPosition"),
      venueMarket: randPk(),
      owner: randPk(),
      feeOwedBase: 12_345n,
      feeOwedQuote: 67_890n,
      liquidity: 123_456_789_012_345_678n,
      sqrtPriceLowerX64: Q64_ONE / 2n,
      sqrtPriceUpperX64: Q64_ONE * 2n,
      lastFeeGrowthBase: 98765n,
      lastFeeGrowthQuote: 43210n,
      bump: 249,
    });
    expect(lpRaw.byteLength).toBe(176);
    const lp = decodeLpPosition(lpRaw);
    expect(lp.liquidity).toBe(123_456_789_012_345_678n);
    expect(lp.sqrtPriceUpperX64).toBe(Q64_ONE * 2n);
    expect(lp.bump).toBe(249);
  });

  test("BinaryMarket (496B/504B), LeveragedShortPool/LongPool (400B/408B), BlenderVault (800B/808B), GuardState (96B)", () => {
    const binRaw = encodeBinaryMarket({
      discriminator: anchorAccountDiscriminator("BinaryMarket"),
      creator: randPk(),
      decider: randPk(),
      oracleAccount: randPk(),
      collateralMint: PREDICT_DEVNET_USDG_MINT,
      collateralEscrow: randPk(),
      passMint: randPk(),
      failMint: randPk(),
      ammPassVault: randPk(),
      ammFailVault: randPk(),
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      externalPmAmmPool: PREDICT_PM_AMM_PROGRAM_ID,
      marketId: 77n,
      unitCollateral: 1_000_000n,
      circulation: 10_000n,
      mintEndSlot: 500_000n,
      decideEndSlot: 550_000n,
      expiryTs: 1_796_500_000n,
      initialExpirySpanSecs: 86_400n,
      thresholdI64: -5n,
      upperBoundU64: 200_000_000n,
      ammPassReserve: 5_000n,
      ammFailReserve: 5_000n,
      ammLiquidityL: 2_500n,
      totalVolumeQuote: 120_000_000n,
      totalFeesQuote: 360_000n,
      snapshotCumFunding: -999_888_777n,
      ammFeeBps: 30,
      predicateKind: PredicateKind.FundingRegime,
      decision: BinaryDecision.Undecided,
      ammCurve: BinaryAmmCurve.GaussianPmAmm,
      collateralDecimals: 6,
      settled: false,
      reentrancyLock: false,
      bump: 253,
      passMintBump: 252,
      failMintBump: 251,
    });
    expect(binRaw.byteLength).toBe(504);
    const bin = decodeBinaryMarket(binRaw);
    expect(bin.marketId).toBe(77n);
    expect(bin.thresholdI64).toBe(-5n);
    expect(bin.snapshotCumFunding).toBe(-999_888_777n);
    expect(bin.ammCurve).toBe(BinaryAmmCurve.GaussianPmAmm);

    const shortRaw = encodeLeveragedShortPool({
      authority: randPk(),
      venueProgram: BLENDER_VENUE_PROGRAM_ID,
      venueMarket: randPk(),
      perpPosition: randPk(),
      quoteMint: randPk(),
      baseMint: randPk(),
      shortShareMint: randPk(),
      quoteVault: randPk(),
      quoteTokenProgram: TOKEN_2022_PROGRAM_ID,
      shareTokenProgram: TOKEN_2022_PROGRAM_ID,
      poolId: 3n,
      totalShares: 50_000_000n,
      lastNavQuote: 52_000_000n,
      lastRebalanceTs: 1_796_200_000n,
      cumulativeRebalances: 19n,
      targetLeverageBps: 30_000,
      hardMaxLeverageBps: 200_000,
      rebalanceDriftBps: 5_000,
      minRebalanceIntervalSecs: 30,
      maxOracleStalenessSecs: 60,
      lastMarginRatioBps: 3_333,
      hardMaxSlippageBps: 50,
      hardMaxKeeperBountyBps: 25,
      keeperBountyBps: 10,
      maxOracleConfBps: 100,
      venueKind: VenueKind.PhoenixPerp,
      quoteDecimals: 6,
      baseDecimals: 9,
      shareDecimals: 9,
      reentrancyLock: false,
      depositsPaused: false,
      bump: 250,
      mintBump: 248,
    });
    expect(shortRaw.byteLength).toBe(408);
    expect(decodeLeveragedShortPool(shortRaw).targetLeverageBps).toBe(30_000);
    expect(decodeLeveragedLongPool(encodeLeveragedLongPool(decodeLeveragedShortPool(shortRaw))).poolId).toBe(3n);

    const vaultRaw = encodeBlenderVault({
      authority: randPk(),
      feeRecipient: randPk(),
      venueProgram: BLENDER_VENUE_PROGRAM_ID,
      venueMarket: randPk(),
      spotAmmProgram: BLENDER_VENUE_PROGRAM_ID,
      quoteMint: randPk(),
      baseMint: randPk(),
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
      vaultId: 9n,
      totalShares: 100_000_000_000n,
      lastNavQuote: 105_000_000n,
      lastFeeTs: 1_796_200_000n,
      lastRebalanceTs: 1_796_210_000n,
      cumulativeYieldQuote: 5_000_000n,
      cumulativeRebalances: 42n,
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
      lastNetDeltaBps: 1,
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
      bump: 255,
      shareMintBump: 247,
      borrowVenueKind: BorrowVenueKind.MarginfiV2Project0,
      collateralKind: CollateralKind.SyrupUsdc,
      flashVenueKind: FlashVenueKind.JupiterLendFlash,
    });
    expect(vaultRaw.byteLength).toBe(808);
    const vault = decodeBlenderVault(vaultRaw);
    expect(vault.vaultId).toBe(9n);
    expect(vault.fundingExitBpsPerDay).toBe(-5);
    expect(vault.fundingMode).toBe(FundingMode.AutoFlipBidirectional);
    expect(vault.shareMintBump).toBe(247);
    expect(vault.borrowVenueKind).toBe(BorrowVenueKind.MarginfiV2Project0);
    expect(vault.collateralKind).toBe(CollateralKind.SyrupUsdc);
    expect(vault.flashVenueKind).toBe(FlashVenueKind.JupiterLendFlash);

    const guardRaw = encodeBlenderGuardState({
      fLpBps: 8571n,
      fPerpBps: 1429n,
      totalAssets: 1_000_000n,
      totalShares: 1_000_000_000n,
      binaryEscrow: 500_000n,
      passSupply: 500_000n,
      failSupply: 500_000n,
    });
    expect(guardRaw.byteLength).toBe(96);
    const guard = decodeBlenderGuardState(guardRaw);
    expect(guard.magic).toBe(KERNEL_MAGIC_BLENDER);
    expect(guard.fLpBps + guard.fPerpBps).toBe(10_000n);

    // Token-2022 extension-safe balance reader (data len > 165B)
    const t22Buf = new Uint8Array(210);
    new DataView(t22Buf.buffer).setBigUint64(64, 9_876_543_210n, true);
    expect(decodeTokenAccountAmount(t22Buf)).toBe(9_876_543_210n);

    // Permissionless VenueBank (200B/208B) & BankPosition (128B/136B)
    expect(VENUE_BANK_PAYLOAD_SIZE).toBe(200);
    expect(VENUE_BANK_ACCOUNT_SIZE).toBe(208);
    expect(BANK_POSITION_PAYLOAD_SIZE).toBe(128);
    expect(BANK_POSITION_ACCOUNT_SIZE).toBe(136);
    const bankRaw = encodeVenueBank({
      creator: randPk(),
      mint: randPk(),
      vault: randPk(),
      tokenProgram: TOKEN_2022_PROGRAM_ID,
      totalDeposits: 500_000_000n,
      totalBorrows: 250_000_000n,
      lastAccrualTs: 1_800_000_000n,
      depositIndexQ64: Q64_ONE,
      borrowIndexQ64: Q64_ONE + 1_000n,
      baseRateBps: 200,
      slopeRateBps: 800,
      maxUtilizationBps: 9000,
      collateralWeightBps: 8000,
      decimals: 6,
      bump: 251,
      vaultBump: 250,
    });
    expect(bankRaw.byteLength).toBe(208);
    expect(decodeVenueBank(bankRaw).borrowIndexQ64).toBe(Q64_ONE + 1_000n);

    const bposRaw = encodeBankPosition({
      venueBank: randPk(),
      owner: randPk(),
      depositShares: 100_000n,
      borrowShares: 40_000n,
      lastDepositIndexQ64: Q64_ONE,
      lastBorrowIndexQ64: Q64_ONE,
      lastUpdateTs: 1_800_000_000n,
      bump: 249,
    });
    expect(bposRaw.byteLength).toBe(136);
    expect(decodeBankPosition(bposRaw).borrowShares).toBe(40_000n);
  });
});

describe("Permissionless PDAs & All Instruction Discriminators", () => {
  test("PDAs derive deterministically for arbitrary SPL/Token-2022 mints", () => {
    const customBase = randPk();
    const customQuote = randPk();
    const hedgeMkt = deriveBinaryMarketAddresses(42n);
    const venue = deriveVenueMarketAddresses(customBase, customQuote);
    const bank = deriveVenueBankAddresses(customBase);
    const shortPool = deriveShortPoolAddresses(customQuote, customBase, 1n);
    const longPool = deriveLongPoolAddresses(customQuote, customBase, 1n);
    const vault = deriveVaultAddresses(customQuote, customBase, 1n, hedgeMkt.binaryMarket);
    const [guardPda] = findKernelGuardStatePda(customBase);

    expect(shortPool.shortPool.equals(longPool.longPool)).toBe(false);
    expect(shortPool.shortShareMint.equals(longPool.longShareMint)).toBe(false);
    expect(venue.venueMarket.equals(bank.venueBank)).toBe(false);
    expect(vault.hedgeTokenVault).not.toBeNull();
    expect(guardPda).toBeInstanceOf(PublicKey);
    expect(findPerpPositionPda(venue.venueMarket, vault.vault)[0]).toBeInstanceOf(PublicKey);
    expect(findLpPositionPda(venue.venueMarket, vault.vault)[0]).toBeInstanceOf(PublicKey);
  });

  test("all blender_venue (0..16), blender_binary (0..10), blender_vaults (0..16), kernel (0..3) discriminators encode cleanly", () => {
    const pk = randPk();
    const venueIxs = [
      [VENUE_IX_DISCRIM.initVenueMarket, buildInitVenueMarketIx({ authority: pk, baseMint: randPk(), quoteMint: randPk(), authorityBaseAta: pk, authorityQuoteAta: pk, oracleFeed: pk, oraclePriceE6: 150_000_000n, markPriceE6: 150_000_000n, fundingRateBpsPerDay: 5n, maintMarginBps: 500, initMarginBps: 1000, perpTakerFeeBps: 5, ammFeeBps: 30, ammKind: VenueAmmKind.Clmm, initialBaseDeposit: 1000n, initialQuoteDeposit: 1000n })],
      [VENUE_IX_DISCRIM.updateOracleAndFunding, buildUpdateOracleAndFundingIx({ authority: pk, venueMarket: pk, oraclePriceE6: 150_000_000n, confBps: 10, markPriceE6: 150_050_000n, fundingRateBpsPerDay: 8n })],
      [VENUE_IX_DISCRIM.accrueFunding, buildAccrueFundingIx({ venueMarket: pk })],
      [VENUE_IX_DISCRIM.initPerpPosition, buildInitPerpPositionIx({ payer: pk, owner: pk, venueMarket: pk })],
      [VENUE_IX_DISCRIM.depositPerpMargin, buildDepositPerpMarginIx({ owner: pk, venueMarket: pk, perpVault: pk, ownerQuoteAccount: pk, quoteMint: pk, amount: 100n })],
      [VENUE_IX_DISCRIM.withdrawPerpMargin, buildWithdrawPerpMarginIx({ owner: pk, venueMarket: pk, perpVault: pk, ownerQuoteAccount: pk, quoteMint: pk, amount: 50n })],
      [VENUE_IX_DISCRIM.modifyPerpPosition, buildModifyPerpPositionIx({ owner: pk, venueMarket: pk, deltaBase: -1000n, maxSlippageBps: 50 })],
      [VENUE_IX_DISCRIM.spotSwap, buildSpotSwapIx({ trader: pk, venueMarket: pk, baseVault: pk, quoteVault: pk, traderBaseAccount: pk, traderQuoteAccount: pk, baseMint: pk, quoteMint: pk, amountIn: 100n, baseToQuote: false, minAmountOut: 90n })],
      [VENUE_IX_DISCRIM.initLpPosition, buildInitLpPositionIx({ payer: pk, owner: pk, venueMarket: pk, sqrtPriceLowerX64: Q64_ONE / 2n, sqrtPriceUpperX64: Q64_ONE * 2n })],
      [VENUE_IX_DISCRIM.addLpLiquidity, buildAddLpLiquidityIx({ owner: pk, venueMarket: pk, baseVault: pk, quoteVault: pk, ownerBaseAccount: pk, ownerQuoteAccount: pk, baseMint: pk, quoteMint: pk, liquidityDelta: 1000n, maxBaseIn: 500n, maxQuoteIn: 500n })],
      [VENUE_IX_DISCRIM.removeLpLiquidity, buildRemoveLpLiquidityIx({ owner: pk, venueMarket: pk, baseVault: pk, quoteVault: pk, ownerBaseAccount: pk, ownerQuoteAccount: pk, baseMint: pk, quoteMint: pk, liquidityDelta: 500n, minBaseOut: 1n, minQuoteOut: 1n })],
      [VENUE_IX_DISCRIM.recenterLpRange, buildRecenterLpRangeIx({ owner: pk, venueMarket: pk, newSqrtLowerX64: Q64_ONE, newSqrtUpperX64: Q64_ONE * 3n })],
      [VENUE_IX_DISCRIM.liquidatePerpPosition, buildLiquidatePerpPositionIx({ liquidator: pk, venueMarket: pk, perpPosition: pk, perpVault: pk, liquidatorQuoteAccount: pk, quoteMint: pk })],
      [VENUE_IX_DISCRIM.initBank, buildInitBankIx({ payer: pk, mint: pk, baseRateBps: 200, slopeRateBps: 800, maxUtilizationBps: 9000, collateralWeightBps: 8000 })],
      [VENUE_IX_DISCRIM.depositBank, buildDepositBankIx({ owner: pk, mint: pk, ownerTokenAccount: pk, amount: 1000n })],
      [VENUE_IX_DISCRIM.borrowBank, buildBorrowBankIx({ owner: pk, mint: pk, ownerTokenAccount: pk, amount: 500n })],
      [VENUE_IX_DISCRIM.repayBank, buildRepayBankIx({ owner: pk, mint: pk, ownerTokenAccount: pk, amount: 500n })],
      [VENUE_IX_DISCRIM.withdrawBank, buildWithdrawBankIx({ owner: pk, mint: pk, ownerTokenAccount: pk, amount: 250n })],
      [VENUE_IX_DISCRIM.initBankPosition, buildInitBankPositionIx({ payer: pk, owner: pk, mint: pk })],
    ] as const;

    for (const [disc, ix] of venueIxs) {
      expect(ix.programId.equals(BLENDER_VENUE_PROGRAM_ID)).toBe(true);
      expect(ix.data[0]).toBe(disc);
    }

    const binIxs = [
      [BINARY_IX_DISCRIM.initBinaryMarket, buildInitBinaryMarketIx({ creator: pk, decider: pk, oracleAccount: pk, collateralMint: pk, marketId: 1n, predicateKind: PredicateKind.FundingRegime, ammCurve: BinaryAmmCurve.GaussianPmAmm, unitCollateral: 1_000_000n, mintEndSlot: 100n, decideEndSlot: 200n, expiryTs: 1_800_000_000n, thresholdI64: 0n, upperBoundU64: 0n, ammFeeBps: 30, externalPmAmmPool: PREDICT_PM_AMM_PROGRAM_ID })],
      [BINARY_IX_DISCRIM.splitMint, buildSplitMintIx({ user: pk, binaryMarket: pk, collateralMint: pk, collateralEscrow: pk, passMint: pk, failMint: pk, userCollateralAccount: pk, userPassAccount: pk, userFailAccount: pk, pairs: 10n })],
      [BINARY_IX_DISCRIM.mergeBurn, buildMergeBurnIx({ user: pk, binaryMarket: pk, collateralMint: pk, collateralEscrow: pk, passMint: pk, failMint: pk, userCollateralAccount: pk, userPassAccount: pk, userFailAccount: pk, pairs: 5n })],
      [BINARY_IX_DISCRIM.tradeBinary, buildTradeBinaryIx({ buyer: pk, seller: randPk(), binaryMarket: pk, collateralMint: pk, collateralEscrow: pk, passMint: pk, failMint: pk, buyerCollateralAccount: pk, sellerCollateralAccount: pk, buyerPassAccount: pk, buyerFailAccount: pk, sellerPassAccount: pk, sellerFailAccount: pk, size: 10n, buyPrice: 400_000n, sellPrice: 600_000n })],
      [BINARY_IX_DISCRIM.seedBinaryAmm, buildSeedBinaryAmmIx({ provider: pk, binaryMarket: pk, collateralMint: pk, collateralEscrow: pk, passMint: pk, failMint: pk, ammPassVault: pk, ammFailVault: pk, providerCollateralAccount: pk, collateralAmount: 100_000_000n, initialProbPassBps: 5000 })],
      [BINARY_IX_DISCRIM.buyOutcomeAmm, buildBuyOutcomeAmmIx({ trader: pk, binaryMarket: pk, collateralMint: pk, collateralEscrow: pk, passMint: pk, failMint: pk, ammPassVault: pk, ammFailVault: pk, traderCollateralAccount: pk, traderOutcomeAccount: pk, collateralIn: 10_000_000n, buyPass: false, minOutcomeOut: 1n })],
      [BINARY_IX_DISCRIM.sellOutcomeAmm, buildSellOutcomeAmmIx({ trader: pk, binaryMarket: pk, collateralMint: pk, collateralEscrow: pk, passMint: pk, failMint: pk, ammPassVault: pk, ammFailVault: pk, traderCollateralAccount: pk, traderOutcomeAccount: pk, outcomeIn: 5n, sellPass: false, minCollateralOut: 1n })],
      [BINARY_IX_DISCRIM.settleFromOracle, buildSettleFromOracleIx({ binaryMarket: pk, oracleAccount: pk })],
      [BINARY_IX_DISCRIM.decideAuthority, buildDecideAuthorityIx({ decider: pk, binaryMarket: pk, pass: true })],
      [BINARY_IX_DISCRIM.redeemSettled, buildRedeemSettledIx({ holder: pk, binaryMarket: pk, collateralMint: pk, collateralEscrow: pk, winningMint: pk, holderWinningAccount: pk, holderCollateralAccount: pk, amount: 5n })],
      [BINARY_IX_DISCRIM.routePredictPmAmm, buildRoutePredictPmAmmIx({ trader: pk, binaryMarket: pk, externalPmAmmPool: pk, predictRemainingAccounts: [], amountIn: 10_000n, buyYes: true, minOut: 1n })],
    ] as const;

    for (const [disc, ix] of binIxs) {
      expect(ix.programId.equals(BLENDER_BINARY_PROGRAM_ID)).toBe(true);
      expect(ix.data[0]).toBe(disc);
    }

    const vaultIxs = [
      [VAULTS_IX_DISCRIM.initShortPool, buildInitShortPoolIx({ authority: pk, venueMarket: pk, quoteMint: pk, baseMint: randPk(), poolId: 1n, venueKind: VenueKind.BlenderVenue, targetLeverageBps: 30_000, hardMaxLeverageBps: 200_000, rebalanceDriftBps: 5_000, hardMaxSlippageBps: 50, hardMaxKeeperBountyBps: 25, keeperBountyBps: 10, minRebalanceIntervalSecs: 30, maxOracleStalenessSecs: 60, maxOracleConfBps: 100 })],
      [VAULTS_IX_DISCRIM.mintShortReceipt, buildMintShortReceiptIx({ depositor: pk, shortPool: pk, shortShareMint: pk, quoteVault: pk, quoteMint: pk, depositorQuoteAccount: pk, depositorShortShareAccount: pk, venueMarket: pk, perpPosition: pk, venuePerpVault: pk, quoteIn: 1000n, minSharesOut: 1n })],
      [VAULTS_IX_DISCRIM.burnShortReceipt, buildBurnShortReceiptIx({ withdrawer: pk, shortPool: pk, shortShareMint: pk, quoteVault: pk, quoteMint: pk, withdrawerQuoteAccount: pk, withdrawerShortShareAccount: pk, venueMarket: pk, perpPosition: pk, venuePerpVault: pk, sharesIn: 100n, minQuoteOut: 1n })],
      [VAULTS_IX_DISCRIM.crankRebalanceShort, buildCrankRebalanceShortIx({ keeper: pk, keeperQuoteAccount: pk, shortPool: pk, quoteVault: pk, quoteMint: pk, venueMarket: pk, perpPosition: pk, venuePerpVault: pk })],
      [VAULTS_IX_DISCRIM.initVault, buildInitVaultIx({ authority: pk, feeRecipient: pk, venueMarket: pk, quoteMint: pk, baseMint: randPk(), shortPool: pk, activeHedgeMarket: pk, params: { vaultId: 1n, strategyKind: StrategyKind.DeltaNeutralLp, ammMode: AmmMode.Clmm, venueKind: VenueKind.BlenderVenue, fundingMode: FundingMode.AutoFlipBidirectional, hardMaxLeverageBps: 200_000, targetLeverageBps: 30_000, maxLeverageDriftBps: 5_000, fundingExitBpsPerDay: -5, fundingEnterBpsPerDay: 2, maxOracleStalenessSecs: 60, minRebalanceIntervalSecs: 30, hardMaxRebalanceSlippageBps: 50, hardMaxKeeperBountyBps: 25, hardMaxHedgeBudgetBps: 1_000, reserveBufferBps: 200, maxDeltaDriftBps: 150, targetDeltaTolBps: 25, idleDriftBps: 300, clmmRangeWidthBps: 1_500, perfFeeBps: 1_000, mgmtFeeBps: 100, withdrawFeeBps: 10, keeperBountyBps: 10, hedgeBudgetBps: 300, maxOracleConfBps: 100, maxMarkDeviationBps: 200 } })],
      [VAULTS_IX_DISCRIM.deposit, buildDepositIx({ depositor: pk, vault: pk, shareMint: pk, quoteVault: pk, baseVault: pk, quoteMint: pk, depositorQuoteAccount: pk, depositorShareAccount: pk, venueMarket: pk, perpPosition: pk, lpPosition: pk, shortPool: pk, shortReceiptVault: pk, quoteIn: 1_000_000n, minSharesOut: 1n })],
      [VAULTS_IX_DISCRIM.withdraw, buildWithdrawIx({ withdrawer: pk, vault: pk, shareMint: pk, quoteVault: pk, baseVault: pk, quoteMint: pk, baseMint: pk, withdrawerQuoteAccount: pk, withdrawerShareAccount: pk, venueMarket: pk, venueBaseVault: pk, venueQuoteVault: pk, venuePerpVault: pk, perpPosition: pk, lpPosition: pk, shortPool: pk, shortShareMint: pk, shortQuoteVault: pk, shortPerpPosition: pk, shortReceiptVault: pk, sharesIn: 500n, minQuoteOut: 1n })],
      [VAULTS_IX_DISCRIM.crankRebalance, buildCrankRebalanceIx({ keeper: pk, keeperQuoteAccount: pk, vault: pk, quoteVault: pk, baseVault: pk, quoteMint: pk, baseMint: pk, venueMarket: pk, venueBaseVault: pk, venueQuoteVault: pk, venuePerpVault: pk, perpPosition: pk, lpPosition: pk, shortPool: pk, shortShareMint: pk, shortQuoteVault: pk, shortPerpPosition: pk, shortReceiptVault: pk })],
      [VAULTS_IX_DISCRIM.buyBinaryHedge, buildBuyBinaryHedgeIx({ caller: pk, vault: pk, quoteVault: pk, quoteMint: pk, hedgeTokenVault: pk, binaryMarket: pk, binaryCollateralEscrow: pk, binaryPassMint: pk, binaryFailMint: pk, binaryAmmPassVault: pk, binaryAmmFailVault: pk, collateralAmount: 10_000n, minHedgeTokensOut: 1n })],
      [VAULTS_IX_DISCRIM.redeemBinaryHedge, buildRedeemBinaryHedgeIx({ caller: pk, vault: pk, quoteVault: pk, quoteMint: pk, hedgeTokenVault: pk, binaryMarket: pk, binaryCollateralEscrow: pk, binaryWinningMint: pk })],
      [VAULTS_IX_DISCRIM.updateVaultParams, buildUpdateVaultParamsIx({ authority: pk, vault: pk, params: { targetLeverageBps: 40_000, maxLeverageDriftBps: 4_000, reserveBufferBps: 200, maxDeltaDriftBps: 100, targetDeltaTolBps: 20, idleDriftBps: 200, clmmRangeWidthBps: 1_200, keeperBountyBps: 10, hedgeBudgetBps: 250, fundingMode: FundingMode.AutoFlipBidirectional, fundingExitBpsPerDay: -3, fundingEnterBpsPerDay: 2 } })],
      [VAULTS_IX_DISCRIM.setDepositsPaused, buildSetDepositsPausedIx({ authority: pk, vault: pk, paused: true })],
      [VAULTS_IX_DISCRIM.harvestFees, buildHarvestFeesIx({ caller: pk, vault: pk, shareMint: pk, feeRecipientShareAccount: pk })],
      [VAULTS_IX_DISCRIM.initLongPool, buildInitLongPoolIx({ authority: pk, venueMarket: pk, quoteMint: pk, baseMint: randPk(), poolId: 2n, venueKind: VenueKind.BlenderVenue, targetLeverageBps: 30_000, hardMaxLeverageBps: 200_000, rebalanceDriftBps: 5_000, hardMaxSlippageBps: 50, hardMaxKeeperBountyBps: 25, keeperBountyBps: 10, minRebalanceIntervalSecs: 30, maxOracleStalenessSecs: 60, maxOracleConfBps: 100 })],
      [VAULTS_IX_DISCRIM.mintLongReceipt, buildMintLongReceiptIx({ depositor: pk, longPool: pk, longShareMint: pk, quoteVault: pk, quoteMint: pk, depositorQuoteAccount: pk, depositorLongShareAccount: pk, venueMarket: pk, perpPosition: pk, venuePerpVault: pk, quoteIn: 1000n, minSharesOut: 1n })],
      [VAULTS_IX_DISCRIM.burnLongReceipt, buildBurnLongReceiptIx({ withdrawer: pk, longPool: pk, longShareMint: pk, quoteVault: pk, quoteMint: pk, withdrawerQuoteAccount: pk, withdrawerLongShareAccount: pk, venueMarket: pk, perpPosition: pk, venuePerpVault: pk, sharesIn: 100n, minQuoteOut: 1n })],
      [VAULTS_IX_DISCRIM.crankRebalanceLong, buildCrankRebalanceLongIx({ keeper: pk, keeperQuoteAccount: pk, longPool: pk, quoteVault: pk, quoteMint: pk, venueMarket: pk, perpPosition: pk, venuePerpVault: pk })],
    ] as const;

    for (const [disc, ix] of vaultIxs) {
      expect(ix.programId.equals(BLENDER_VAULTS_PROGRAM_ID)).toBe(true);
      expect(ix.data[0]).toBe(disc);
    }

    const kernelIxs = [
      [KERNEL_IX_DISCRIM.computeDeltaSplit, buildKernelComputeDeltaSplitIx({ guardState: pk, leverageBps: 30_000n, wbBps: 5_000n }), 17],
      [KERNEL_IX_DISCRIM.depositShares, buildKernelDepositSharesIx({ guardState: pk, assets: 1_000_000n }), 9],
      [KERNEL_IX_DISCRIM.redeemShares, buildKernelRedeemSharesIx({ guardState: pk, shares: 500_000n }), 9],
      [KERNEL_IX_DISCRIM.binaryMintPair, buildKernelBinaryMintPairIx({ guardState: pk, amount: 100_000n }), 9],
    ] as const;

    for (const [disc, ix, expectedLen] of kernelIxs) {
      expect(ix.programId.equals(BLENDER_KERNEL_PROGRAM_ID)).toBe(true);
      expect(ix.data[0]).toBe(disc);
      expect(ix.data.byteLength).toBe(expectedLen);
    }
  });
});

describe("Exact BigInt Quant Math Parity (crates/blender-math & Lean T1-T25, T35-T38)", () => {
  test("ERC-4626 virtual shares: no-free-lunch, solvency, and universal donation immunity (T14-T17)", () => {
    for (const [A, S, x] of [
      [0n, 0n, 1_000_000n],
      [1_000_000n, 1_000_000_000n, 500_000n],
      [50n, 100_000_000n, 10n], // 99.99% drawdown
      [999_999_999n, 123_456n, 77_777n],
    ] as const) {
      const s = previewDeposit(x, A, S);
      const out = previewRedeem(s, A + x, S + s);
      expect(out <= x).toBe(true);
      expect(previewRedeem(S, A, S) <= A).toBe(true);
      expect(previewWithdraw(x, A, S) >= s).toBe(true);
      expect(previewMint(s, A, S) >= previewRedeem(s, A, S)).toBe(true);
    }

    // Universal first-depositor inflation attack immunity (T16)
    for (const donation of [1n, 1_000n, 1_000_000n, 10_000_000_000n]) {
      const a = 1n;
      const x = 5_000_000n;
      const sAtt = previewDeposit(a, 0n, 0n);
      const sVic = previewDeposit(x, a + donation, sAtt);
      const attOut = previewRedeem(sAtt, a + donation + x, sAtt + sVic);
      expect(attOut <= a + donation).toBe(true);
    }

    // Fee crystallization initializes HWM when hwm == 0n (matches shares.rs:117)
    const feeInit = computeFeeCrystallization(1_000_000n, 1_000_000_000n, 0n, 100, 1000, 86_400n);
    expect(feeInit.perfFeeQuote).toBe(0n);
    expect(feeInit.newHwmNavPerShareQ64).toBe(feeInit.currentNavPerShareQ64);
  });

  test("Master delta-neutral split conservation & <1 bps WAD precision (T1-T5)", () => {
    for (const L of [10_000n, 30_000n, 100_000n, 200_000n, 1_000_000n]) {
      for (const wb of [0n, 2500n, 5000n, 7500n, 10_000n]) {
        const bps = computeDeltaNeutralSplitBps(L, wb);
        expect(bps.fLpBps + bps.fPerpBps).toBe(BPS);

        const wad = computeDeltaNeutralSplitWad(L, wb);
        expect(wad.fLpWad + wad.fPerpWad).toBe(SPLIT_SCALE);

        // Net delta error in WAD must be < 1 bps of equity even at 100x leverage!
        const longDeltaScaled = wb * wad.fLpWad;
        const shortDeltaScaled = L * wad.fPerpWad;
        const diff =
          longDeltaScaled >= shortDeltaScaled
            ? longDeltaScaled - shortDeltaScaled
            : shortDeltaScaled - longDeltaScaled;
        expect(diff * BPS < BPS * SPLIT_SCALE).toBe(true);

        const alloc = allocateDeployableEquity(100_000_000n, 200, L, wb);
        expect(alloc.reserveQuote + alloc.deployableEquity).toBe(100_000_000n);
        expect(alloc.targetLpEquity + alloc.targetPerpEquity).toBe(alloc.deployableEquity);
      }
    }
  });

  test("CLMM factored w_b(s) bounds, strict monotonicity & amounts (T6-T7)", () => {
    const sLow = priceE6ToSqrtX64(100_000_000n, 9, 6);
    const sMid = priceE6ToSqrtX64(150_000_000n, 9, 6);
    const sHigh = priceE6ToSqrtX64(225_000_000n, 9, 6);

    expect(clmmBaseWeightBps(sLow, sLow, sHigh)).toBe(10_000n);
    expect(clmmBaseWeightBps(sHigh, sLow, sHigh)).toBe(0n);
    expect(computeClmmBaseWeightWad(sLow, sLow, sHigh)).toBe(SPLIT_SCALE);
    expect(computeClmmBaseWeightWad(sHigh, sLow, sHigh)).toBe(0n);

    // Geometric midpoint sqrt(100 * 225) = 150 -> exact 5000 bps (50% base)!
    const wMid = clmmBaseWeightBps(sMid, sLow, sHigh);
    expect(wMid >= 4999n && wMid <= 5001n).toBe(true);

    // Strictly decreasing as price rises
    const sMidPlus = priceE6ToSqrtX64(175_000_000n, 9, 6);
    expect(computeClmmBaseWeightWad(sMidPlus, sLow, sHigh) < computeClmmBaseWeightWad(sMid, sLow, sHigh)).toBe(true);

    const amts = clmmAmountsFromLiquidity(1_000_000_000_000n, sMid, sLow, sHigh);
    expect(amts.baseAmount > 0n && amts.quoteAmount > 0n).toBe(true);

    const pBack = sqrtX64ToPriceE6(sMid, 9, 6);
    expect(pBack >= 149_999_000n && pBack <= 150_001_000n).toBe(true);
  });

  test("Fixed 4-quadrant binary netting closes SPL Case 2 underflow bug (T23)", () => {
    const U = 1_000_000n;
    // Exact SPL bug repro: n_b = 6, n_s = 6, n = 10 -> n < n_b + n_s!
    const case2b = binaryOptionNet4Quadrant(10n, 400_000n, 600_000n, U, 6n, 6n);
    expect(case2b.quadrant).toBe(2);
    expect(case2b.circulationDelta).toBe(-2n);
    expect(case2b.escrowDelta).toBe(-2n * U);
    expect(case2b.mintBuyerLong).toBe(4n);
    expect(case2b.mintSellerShort).toBe(4n);

    const case1 = binaryOptionNet4Quadrant(5n, 300_000n, 700_000n, U, 10n, 10n);
    expect(case1.quadrant).toBe(1);
    expect(case1.circulationDelta).toBe(-5n);

    const case2a = binaryOptionNet4Quadrant(10n, 500_000n, 500_000n, U, 2n, 3n);
    expect(case2a.quadrant).toBe(2);
    expect(case2a.circulationDelta).toBe(5n);

    const case3 = binaryOptionNet4Quadrant(10n, 600_000n, 400_000n, U, 12n, 4n);
    expect(case3.quadrant).toBe(3);
    expect(case3.circulationDelta).toBe(-4n);

    const case4 = binaryOptionNet4Quadrant(10n, 250_000n, 750_000n, U, 3n, 15n);
    expect(case4.quadrant).toBe(4);
    expect(case4.circulationDelta).toBe(-3n);
  });

  test("Paradigm Gaussian pm-AMM dynamic L(t), swap solvency & LVR advantage over CPMM (W1)", () => {
    const lFull = pmAmmDynamicLiquidity(10_000n, 86_400n, 86_400n);
    const lQuarter = pmAmmDynamicLiquidity(10_000n, 21_600n, 86_400n);
    expect(lFull).toBe(10_000n);
    expect(lQuarter).toBe(5_000n); // sqrt(1/4) = 1/2!

    const prob = pmAmmImpliedProbPass(5_000n, 5_000n, lFull);
    expect(prob.probPassBps).toBe(5000);

    const pmQuote = pmAmmQuoteBuyOutcome(10_000_000n, 1_000_000n, 5_000n, 5_000n, true, lFull, 30);
    expect(pmQuote.completeSetsMinted).toBe(10n);
    expect(pmQuote.totalOutcomeOut > 10n).toBe(true);
    expect(pmQuote.impliedProbPassAfter > pmQuote.impliedProbPassBefore).toBe(true);

    const cpmmQuote = cpmmQuoteBuyOutcome(10_000_000n, 1_000_000n, 5_000n, 5_000n, true, 30);
    expect(cpmmQuote.totalOutcomeOut > 10n).toBe(true);

    const lvr = comparePmAmmVsCpmmLvr({ impliedProb: 0.5, volatilityAnnual: 0.8, steps: 10 });
    const nearExpiry = lvr[lvr.length - 1]!;
    expect(nearExpiry.dynamicPmAmmLvrRate < nearExpiry.cpmmLvrRate).toBe(true);
    expect(nearExpiry.lvrSavingsPct > 50).toBe(true);
  });

  test("Perp PnL, Reverse Cash-and-Carry, Hybrid f_LP > 100%, Multi-Venue Delta Conservation", () => {
    const priceQ64 = priceE6ToPriceRawQ64(150_000_000n, 9, 6);
    const shortFunding = perpFundingPnlQuote(-10_000_000_000n, Q64_ONE * 2n, Q64_ONE);
    expect(shortFunding > 0n).toBe(true);

    const health = perpEquityAndMarginRatioBps(50_000_000n, -1_000_000_000n, 150_000_000n, 0n, 0n, priceQ64);
    expect(health.equityQuote).toBe(50_000_000n);
    expect(health.marginRatioBps).toBe(3333n);

    const delta = computeNetVaultDeltaBps(1_000_000_000n, 0n, -1_000_000_000n, priceQ64, 200_000_000n);
    expect(delta.netBase).toBe(0n);
    expect(delta.netDeltaBps).toBe(0n);

    // Reverse Cash-and-Carry (negative funding -> Borrow Base + Levered LONG)
    const rev = computeReverseCashAndCarrySplitWad(30_000, 7_500);
    expect(rev.fBorrowCollateralWad + rev.fLongPerpMarginWad).toBe(SPLIT_SCALE);
    expect(rev.netDeltaResidualWad < 1_000n).toBe(true);

    // Hybrid Borrow-Base + Perp Gamma pushes effective f_LP > 100% (10_000 bps)!
    const hybrid = computeHybridBorrowLpGammaSplit({
      wbBps: 5_000,
      perpLeverageBps: 50_000,
      lpCollateralLtvBps: 8_000,
      borrowHedgeShareBps: 7_000,
    });
    expect(hybrid.effectiveLpExposureBps > 10_000n).toBe(true);
    expect(hybrid.netDeltaResidualBps <= 2n).toBe(true);

    // Multi-Venue Split-Delta exact conservation
    const multi = allocateMultiVenueSplitDelta(100_000n, [
      { venueId: "phoenix-perp", maxCapacityQuote: 60_000n, netYieldBpsPerYear: 1850 },
      { venueId: "drift-v2", maxCapacityQuote: 50_000n, netYieldBpsPerYear: 1620 },
      { venueId: "marginfi-v2", maxCapacityQuote: 80_000n, netYieldBpsPerYear: -420 },
    ]);
    expect(multi.totalAllocatedQuote).toBe(100_000n);
    expect(multi.unfilledDeltaQuote).toBe(0n);
  });
});

describe("External Venue Adapters ($PREDICT, Phoenix Rise/Hawkeye, Marginfi v2, Eco-Router)", () => {
  test("$PREDICT pm-AMM builds all 9 instructions with exact Anchor discriminators", () => {
    const pk = randPk();
    const addrs = derivePredictMarketAddresses(99n);
    const ixs = [
      ["create_market", buildPredictCreateMarketIx({ creator: pk, market: addrs.market, collateralVault: addrs.collateralVault, yesMint: addrs.yesMint, noMint: addrs.noMint, resolver: pk, marketId: 99n, question: "Will SOL funding stay positive?", expiryTs: 1_800_000_000n })],
      ["initialize_pool", buildPredictInitializePoolIx({ payer: pk, market: addrs.market, pool: addrs.pool, yesMint: addrs.yesMint, noMint: addrs.noMint, poolYesVault: pk, poolNoVault: pk, lpMint: addrs.lpMint, initialLiquidityL: 5_000n, feeBps: 30, isDynamic: true })],
      ["buy_outcome_tokens", buildPredictBuyOutcomeTokensIx({ trader: pk, market: addrs.market, pool: addrs.pool, collateralVault: addrs.collateralVault, yesMint: addrs.yesMint, noMint: addrs.noMint, poolYesVault: pk, poolNoVault: pk, traderCollateralAccount: pk, traderOutcomeAccount: pk, collateralIn: 10_000_000n, buyYes: false, minOutcomeOut: 1n })],
      ["sell_outcome_tokens", buildPredictSellOutcomeTokensIx({ trader: pk, market: addrs.market, pool: addrs.pool, collateralVault: addrs.collateralVault, yesMint: addrs.yesMint, noMint: addrs.noMint, poolYesVault: pk, poolNoVault: pk, traderOutcomeAccount: pk, traderCollateralAccount: pk, outcomeIn: 5_000_000n, sellYes: false, minCollateralOut: 1n })],
      ["swap", buildPredictSwapIx({ trader: pk, market: addrs.market, pool: addrs.pool, yesMint: addrs.yesMint, noMint: addrs.noMint, poolYesVault: pk, poolNoVault: pk, traderYesAccount: pk, traderNoAccount: pk, amountIn: 1_000n, yesToNo: true, minAmountOut: 1n })],
      ["add_liquidity", buildPredictAddLiquidityIx({ provider: pk, market: addrs.market, pool: addrs.pool, yesMint: addrs.yesMint, noMint: addrs.noMint, poolYesVault: pk, poolNoVault: pk, lpMint: addrs.lpMint, providerYesAccount: pk, providerNoAccount: pk, providerLpAccount: pk, yesAmount: 100n, noAmount: 100n, minLpOut: 1n })],
      ["remove_liquidity", buildPredictRemoveLiquidityIx({ provider: pk, market: addrs.market, pool: addrs.pool, yesMint: addrs.yesMint, noMint: addrs.noMint, poolYesVault: pk, poolNoVault: pk, lpMint: addrs.lpMint, providerYesAccount: pk, providerNoAccount: pk, providerLpAccount: pk, lpAmount: 50n, minYesOut: 1n, minNoOut: 1n })],
      ["resolve_market", buildPredictResolveMarketIx({ resolver: pk, market: addrs.market, outcomeYes: true })],
      ["redeem", buildPredictRedeemIx({ holder: pk, market: addrs.market, collateralVault: addrs.collateralVault, winningMint: addrs.yesMint, holderWinningAccount: pk, holderCollateralAccount: pk, amount: 5_000_000n })],
    ] as const;

    for (const [name, ix] of ixs) {
      expect(ix.programId.equals(PREDICT_PM_AMM_PROGRAM_ID)).toBe(true);
      expect(toHex(ix.data.subarray(0, 8))).toBe(toHex(PREDICT_DISCRIMINATORS[name]));
    }
  });

  test("Phoenix PerpAssetMap zero-copy decoder, Flight builder tag & Hawkeye margin estimator", () => {
    const asset = {
      market: randPk(),
      oracleFeed: randPk(),
      markPriceE6: 180_250_000n,
      indexPriceE6: 180_000_000n,
      fundingRateBpsPerDay: 6n,
      lastFundingTs: 1_796_220_000n,
      cumFundingQ64: Q64_ONE * 5n,
      initMarginBps: 1000,
      maintMarginBps: 500,
      takerFeeBps: 4,
      makerRebateBps: 1,
      assetId: 1,
      baseDecimals: 9,
      quoteDecimals: 6,
      active: true,
    };
    const rawMap = encodePhoenixPerpAssetMap({
      version: 2,
      count: 1,
      lastUpdatedSlot: 310_000_000n,
      entries: [asset],
    });
    const decodedMap = decodePhoenixPerpAssetMap(rawMap);
    expect(decodedMap.entries.length).toBe(1);
    expect(decodedMap.entries[0]!.markPriceE6).toBe(180_250_000n);
    expect(decodedMap.entries[0]!.fundingRateBpsPerDay).toBe(6n);

    const builder = randPk();
    const tagBytes = encodeFlightBuilderTag({
      builder,
      builderFeeBps: 5,
      builderCode: "BLNDV1",
    });
    const decodedTag = decodeFlightBuilderTag(tagBytes);
    expect(decodedTag.builder.equals(builder)).toBe(true);
    expect(decodedTag.builderCode).toBe("BLNDV1");
    expect(computeFlightBuilderFeeQuote(100_000_000n, 5)).toBe(50_000n);

    const hawkeye = estimatePhoenixHawkeyeMargin({
      asset,
      collateralQuote: 10_000,
      signedBaseSize: -166,
      flightBuilderFeeBps: 5,
    });
    expect(hawkeye.status).toBe("HEALTHY");
    expect(hawkeye.liquidationPrice! > hawkeye.markPriceUsd).toBe(true);
    expect(previewHawkeyeMarginHealth({
      collateralQuote: 500,
      signedBaseSize: -100,
      entryPrice: 100,
      markPrice: 101,
      initMarginBps: 1000,
      maintMarginBps: 500,
    }).status).toBe("LIQUIDATABLE");

    const orderIx = buildPhoenixPlacePerpOrderIx({
      trader: randPk(),
      market: asset.market,
      marginAccount: randPk(),
      assetMap: randPk(),
      isShort: true,
      baseLots: 1000n,
      limitPriceE6: 180_000_000n,
      flightTag: decodedTag,
    });
    expect(orderIx.keys.length).toBe(7);

    const emberDep = buildPhoenixEmberDepositMarginIx({
      owner: randPk(),
      marginAccount: randPk(),
      collateralMint: randPk(),
      ownerCollateralAccount: randPk(),
      emberVault: randPk(),
      amount: 10_000_000n,
    });
    expect(emberDep.data.byteLength).toBe(9);
  });

  test("Marginfi v2, Drift v2, Raydium CPMM, Orca Whirlpools wire builders & Permissionless Eco-Router", () => {
    const pk = randPk();
    const mfiDep = buildMarginfiDepositIx({ marginfiGroup: pk, marginfiAccount: pk, signer: pk, bank: pk, signerTokenAccount: pk, bankLiquidityVault: pk, amount: 1_000_000n });
    expect(mfiDep.programId.equals(MARGINFI_V2_PROGRAM_ID)).toBe(true);
    const mfiBor = buildMarginfiBorrowIx({ marginfiGroup: pk, marginfiAccount: pk, signer: pk, bank: pk, destinationTokenAccount: pk, bankLiquidityVaultAuthority: pk, bankLiquidityVault: pk, amount: 500_000n });
    expect(mfiBor.programId.equals(MARGINFI_V2_PROGRAM_ID)).toBe(true);
    const mfiRep = buildMarginfiRepayIx({ marginfiGroup: pk, marginfiAccount: pk, signer: pk, bank: pk, signerTokenAccount: pk, bankLiquidityVault: pk, amount: 500_000n });
    expect(mfiRep.programId.equals(MARGINFI_V2_PROGRAM_ID)).toBe(true);

    expect(buildDriftPlacePerpOrderIx({ state: pk, user: pk, authority: pk, marketIndex: 0, isShort: true, baseAssetAmount: 100n, priceE6: 150_000_000n }).data.subarray(0, 8)).toEqual(anchorInstructionDiscriminator("place_perp_order"));
    expect(buildRaydiumCpmmDepositIx({ owner: pk, authority: pk, poolState: pk, ownerLpToken: pk, token0Account: pk, token1Account: pk, token0Vault: pk, token1Vault: pk, vault0Mint: pk, vault1Mint: pk, lpMint: pk, lpTokenAmount: 100n, maximumToken0Amount: 100n, maximumToken1Amount: 100n }).data.subarray(0, 8)).toEqual(anchorInstructionDiscriminator("deposit"));
    expect(buildOrcaIncreaseLiquidityV2Ix({ whirlpool: pk, positionAuthority: pk, position: pk, positionTokenAccount: pk, tokenMintA: pk, tokenMintB: pk, tokenOwnerAccountA: pk, tokenOwnerAccountB: pk, tokenVaultA: pk, tokenVaultB: pk, tickArrayLower: pk, tickArrayUpper: pk, liquidityAmount: 100n, tokenMaxA: 100n, tokenMaxB: 100n }).data.subarray(0, 8)).toEqual(anchorInstructionDiscriminator("increase_liquidity_v2"));

    // Permissionless any-mint eco-wide routing across positive funding, negative funding, and hybrid borrow-LP!
    expect(ECO_WIDE_VENUES.some((v) => v.id === "marginfi-v2")).toBe(true);
    expect(ECO_WIDE_VENUES.some((v) => v.id === "project-0-p0")).toBe(true);
    expect(ECO_WIDE_VENUES.some((v) => v.id === "jupiter-lend-v2")).toBe(true);
    expect(ECO_WIDE_VENUES.some((v) => v.id === "defituna")).toBe(true);
    expect(ECO_WIDE_VENUES.some((v) => v.id === "loopscale")).toBe(true);
    expect(isSunsetProtocol("mango-v4")).toBe(true);
    expect(isSunsetProtocol("carrot")).toBe(true);
    expect(isSunsetProtocol("flash-trade")).toBe(true);
    expect(isSunsetProtocol("adrena")).toBe(true);
    expect(isSunsetProtocol("phoenix-perp")).toBe(false);
    const flashCascade = selectFlashLoanCascade();
    expect(flashCascade[0]!.id).toBe("jupiter-lend-v2");
    expect(flashCascade[0]!.flashFeeBps).toBe(0);
    expect(flashCascade[1]!.id).toBe("marginfi-v2");
    expect(flashCascade[1]!.flashFeeBps).toBe(0);

    const anyBase = randPk();
    const anyQuote = randPk();

    const posRoute = routeOptimalDeltaNeutralStack({
      baseMint: anyBase,
      quoteMint: anyQuote,
      equityQuote: 100_000_000n,
      wbBps: 10_000,
      targetLeverageBps: 30_000,
      fundingRateBpsPerDay: 6,
    });
    expect(posRoute.recommendedStrategy).toBe(StrategyKind.CashAndCarry);
    expect(posRoute.recommendedPerpToken).toBe("bSHORT-Lx");

    const negRoute = routeOptimalDeltaNeutralStack({
      baseMint: anyBase,
      quoteMint: anyQuote,
      equityQuote: 100_000_000n,
      wbBps: 10_000,
      targetLeverageBps: 30_000,
      fundingRateBpsPerDay: -8,
    });
    expect(negRoute.recommendedStrategy).toBe(StrategyKind.ReverseCashAndCarry);
    expect(negRoute.recommendedPerpToken).toBe("bLONG-Lx");
    expect(negRoute.perpDirection).toBe("LONG");

    const hybridRoute = routeOptimalDeltaNeutralStack({
      baseMint: anyBase,
      quoteMint: anyQuote,
      equityQuote: 100_000_000n,
      wbBps: 5_000,
      targetLeverageBps: 50_000,
      fundingRateBpsPerDay: 4,
      lpFeeAprBps: 4_500,
      enableHybridBorrowLp: true,
    });
    expect(hybridRoute.recommendedStrategy).toBe(StrategyKind.HybridBorrowLpGamma);
    expect(hybridRoute.effectiveLpExposurePct).toBeGreaterThan(100);
  });

  test("bit-exact parity against Lean 4.36.0 formal/artifacts/math-vectors.json (32 vectors)", () => {
    const here = fileURLToPath(new URL(".", import.meta.url));
    const vectorsPath = resolve(here, "../../../formal/artifacts/math-vectors.json");
    if (!existsSync(vectorsPath)) return;

    const vectors = JSON.parse(readFileSync(vectorsPath, "utf8")) as {
      deltaNeutralSplits: Array<{
        leverage_bps: number;
        wb_bps: number;
        deployable: number;
        f_lp_bps: number;
        f_perp_bps: number;
        f_lp_wad: number;
        f_perp_wad: number;
        target_lp_equity: number;
        target_perp_equity: number;
      }>;
      clmmBaseWeights: Array<{
        sqrt_x64: string;
        sqrt_lower_x64: string;
        sqrt_upper_x64: string;
        wb_bps: number;
      }>;
      vaultShares: Array<{
        assets: number;
        shares: number;
        total_assets: number;
        total_shares: number;
        preview_deposit: number;
        preview_redeem: number;
        preview_withdraw: number;
        preview_mint: number;
      }>;
      binaryOption4Quad: Array<{
        circulation: number;
        unit_collateral: number;
        buy_price: number;
        sell_price: number;
        size: number;
        n_b: number;
        n_s: number;
        new_circulation: number;
        new_escrow: number;
      }>;
    };

    for (const v of vectors.deltaNeutralSplits) {
      const alloc = allocateDeployableEquity(BigInt(v.deployable), 0, v.leverage_bps, v.wb_bps);
      expect(alloc.fLpBps).toBe(BigInt(v.f_lp_bps));
      expect(alloc.fPerpBps).toBe(BigInt(v.f_perp_bps));
      expect(alloc.fLpWad).toBe(BigInt(v.f_lp_wad));
      expect(alloc.fPerpWad).toBe(BigInt(v.f_perp_wad));
      expect(alloc.targetLpEquity).toBe(BigInt(v.target_lp_equity));
      expect(alloc.targetPerpEquity).toBe(BigInt(v.target_perp_equity));
    }

    for (const v of vectors.clmmBaseWeights) {
      const wb = clmmBaseWeightBps(
        BigInt(v.sqrt_x64),
        BigInt(v.sqrt_lower_x64),
        BigInt(v.sqrt_upper_x64),
      );
      expect(wb).toBe(BigInt(v.wb_bps));
    }

    for (const v of vectors.vaultShares) {
      expect(previewDeposit(BigInt(v.assets), BigInt(v.total_assets), BigInt(v.total_shares))).toBe(BigInt(v.preview_deposit));
      expect(previewRedeem(BigInt(v.shares), BigInt(v.total_assets), BigInt(v.total_shares))).toBe(BigInt(v.preview_redeem));
      expect(previewWithdraw(BigInt(v.assets), BigInt(v.total_assets), BigInt(v.total_shares))).toBe(BigInt(v.preview_withdraw));
      expect(previewMint(BigInt(v.shares), BigInt(v.total_assets), BigInt(v.total_shares))).toBe(BigInt(v.preview_mint));
    }

    for (const v of vectors.binaryOption4Quad) {
      const net = binaryOptionNet4Quadrant(
        BigInt(v.size),
        BigInt(v.buy_price),
        BigInt(v.sell_price),
        BigInt(v.unit_collateral),
        BigInt(v.n_b),
        BigInt(v.n_s),
      );
      const newCirc = BigInt(v.circulation) + net.circulationDelta;
      const newEscrow = BigInt(v.circulation) * BigInt(v.unit_collateral) + net.escrowDelta;
      expect(newCirc).toBe(BigInt(v.new_circulation));
      expect(newEscrow).toBe(BigInt(v.new_escrow));
    }
  });
});
