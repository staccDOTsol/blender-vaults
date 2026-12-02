import { PublicKey, Transaction } from "@solana/web3.js";
import {
  absBigInt,
  accrueCumFundingDeltaQ64,
  allocateDeployableEquity,
  AmmMode,
  BPS,
  buildAccrueFundingIx,
  buildCrankRebalanceIx,
  buildCrankRebalanceLongIx,
  buildCrankRebalanceShortIx,
  buildSettleFromOracleIx,
  clmmAmountsFromLiquidity,
  clmmBaseWeightBps,
  computeNetVaultDeltaBps,
  cpmmAmountsFromLiquidity,
  FundingMode,
  perpEquityAndMarginRatioBps,
  PredicateKind,
  priceE6ToPriceRawQ64,
  routeOptimalDeltaNeutralStack,
  StrategyKind,
  type BinaryMarketAccount,
  type BlenderVaultAccount,
  type EcoRouteRecommendation,
  type LeveragedLongPoolAccount,
  type LeveragedShortPoolAccount,
  type LpPositionAccount,
  type PerpPositionAccount,
  type VenueMarketAccount,
} from "@blender-vaults/sdk";
import {
  buildComputeBudgetInstructions,
  buildJitoTipInstruction,
  estimateKeeperProfitability,
  type JitoBundleConfig,
  type KeeperProfitabilityEstimate,
} from "./jito.js";

// ============================================================================
// Autonomous Permissionless Crank Evaluator & Atomic Transaction Builder
// Supports ANY baseMint / quoteMint, CashAndCarry, ReverseCashAndCarry,
// DeltaNeutralLp (CPMM/CLMM), HybridBorrowLpGamma, bSHORT-Lx, bLONG-Lx,
// and BinaryMarket permissionless oracle settlement!
// ============================================================================

export type RebalanceTriggerReason =
  | "DELTA_DRIFT"
  | "LEVERAGE_DRIFT"
  | "CLMM_RANGE_BREACH"
  | "IDLE_DRIFT"
  | "FUNDING_REGIME_FLIP"
  | "EMERGENCY_MARGIN_RESCUE";

export interface VaultEvaluationInput {
  vaultAddress: PublicKey;
  vault: BlenderVaultAccount;
  venueMarket: VenueMarketAccount;
  perpPosition: PerpPositionAccount | null;
  lpPosition: LpPositionAccount | null;
  quoteVaultBalance: bigint;
  baseVaultBalance: bigint;
  nowTs: bigint;
  quoteUsdPrice?: number;
  solUsdPrice?: number;
  jitoTipLamports?: number;
}

export interface VaultEvaluationResult {
  vaultAddress: string;
  baseMint: string;
  quoteMint: string;
  shouldCrank: boolean;
  emergencyBypassCooldown: boolean;
  blockedReason: string | null;
  triggers: RebalanceTriggerReason[];
  navQuote: bigint;
  netDeltaBps: bigint;
  actualLeverageBps: bigint;
  marginRatioBps: bigint;
  wbBps: bigint;
  estimatedBountyQuote: bigint;
  profitability: KeeperProfitabilityEstimate;
  ecoRoute: EcoRouteRecommendation;
}

export function evaluateVaultRebalance(
  input: VaultEvaluationInput,
): VaultEvaluationResult {
  const { vault, venueMarket, perpPosition, lpPosition, nowTs } = input;
  const priceRawQ64 = priceE6ToPriceRawQ64(
    venueMarket.oraclePriceE6,
    venueMarket.baseDecimals,
    venueMarket.quoteDecimals,
  );
  const markRawQ64 = priceE6ToPriceRawQ64(
    venueMarket.markPriceE6,
    venueMarket.baseDecimals,
    venueMarket.quoteDecimals,
  );

  // Project live cumulative funding up to nowTs
  const dtFunding =
    nowTs > venueMarket.lastFundingTs ? nowTs - venueMarket.lastFundingTs : 0n;
  const pendingCumDelta = accrueCumFundingDeltaQ64(
    priceRawQ64,
    venueMarket.fundingRateBpsPerDay,
    dtFunding,
  );
  const projectedCumFunding = venueMarket.cumFundingQ64 + pendingCumDelta;

  // Compute live perp equity, leverage & margin ratio
  const perpHealth = perpPosition
    ? perpEquityAndMarginRatioBps(
        perpPosition.marginQuote,
        perpPosition.baseSize,
        perpPosition.quoteEntry,
        projectedCumFunding,
        perpPosition.lastCumFundingQ64,
        markRawQ64,
      )
    : {
        uPnlPrice: 0n,
        fundingPnl: 0n,
        rawEquityQuote: 0n,
        equityQuote: 0n,
        notionalQuote: 0n,
        marginRatioBps: 0xffffffffn,
        leverageBps: 0n,
      };

  // Compute live LP reserves & base weight w_b
  let lpBase = 0n;
  let lpQuote = 0n;
  let wbBps = 10_000n;
  let clmmRangeBreached = false;

  if (
    vault.strategyKind === StrategyKind.DeltaNeutralLp ||
    vault.strategyKind === StrategyKind.HybridBorrowLpGamma
  ) {
    if (vault.ammMode === AmmMode.Clmm && lpPosition && lpPosition.sqrtPriceUpperX64 > lpPosition.sqrtPriceLowerX64) {
      const s = venueMarket.sqrtPriceX64;
      const sa = lpPosition.sqrtPriceLowerX64;
      const sb = lpPosition.sqrtPriceUpperX64;
      wbBps = clmmBaseWeightBps(s, sa, sb);
      clmmRangeBreached = lpPosition.liquidity > 0n && (s <= sa || s >= sb);
      if (lpPosition.liquidity > 0n) {
        const amts = clmmAmountsFromLiquidity(lpPosition.liquidity, s, sa, sb);
        lpBase = amts.baseAmount + lpPosition.feeOwedBase;
        lpQuote = amts.quoteAmount + lpPosition.feeOwedQuote;
      }
    } else {
      wbBps = 5_000n;
      if (lpPosition && lpPosition.liquidity > 0n && venueMarket.sqrtPriceX64 > 0n) {
        const amts = cpmmAmountsFromLiquidity(
          lpPosition.liquidity,
          venueMarket.sqrtPriceX64,
        );
        lpBase = amts.baseAmount + lpPosition.feeOwedBase;
        lpQuote = amts.quoteAmount + lpPosition.feeOwedQuote;
      }
    }
  }

  const spotBaseValueQuote = (input.baseVaultBalance * priceRawQ64) / (1n << 64n);
  const lpBaseValueQuote = (lpBase * priceRawQ64) / (1n << 64n);
  const navQuote =
    input.quoteVaultBalance +
    spotBaseValueQuote +
    lpQuote +
    lpBaseValueQuote +
    perpHealth.equityQuote;

  const { netDeltaBps } = computeNetVaultDeltaBps(
    input.baseVaultBalance,
    lpBase,
    perpPosition ? perpPosition.baseSize : 0n,
    priceRawQ64,
    navQuote,
  );

  // Oracle & band safety checks
  let blockedReason: string | null = null;
  const oracleAge = nowTs - venueMarket.lastOracleTs;
  if (oracleAge > BigInt(vault.maxOracleStalenessSecs)) {
    blockedReason = `StaleOracle: age=${oracleAge}s > max=${vault.maxOracleStalenessSecs}s`;
  } else if (venueMarket.oracleConfBps > vault.maxOracleConfBps) {
    blockedReason = `WideOracleConfidence: conf=${venueMarket.oracleConfBps}bps > max=${vault.maxOracleConfBps}bps`;
  } else if (venueMarket.oraclePriceE6 > 0n) {
    const markDevBps =
      (absBigInt(venueMarket.markPriceE6 - venueMarket.oraclePriceE6) * BPS) /
      venueMarket.oraclePriceE6;
    if (markDevBps > BigInt(vault.maxMarkDeviationBps)) {
      blockedReason = `MarkPriceDeviation: dev=${markDevBps}bps > max=${vault.maxMarkDeviationBps}bps`;
    }
  }

  // Evaluate triggers
  const triggers: RebalanceTriggerReason[] = [];
  const emergencyMarginThreshold = BigInt(
    Math.ceil(venueMarket.maintMarginBps * 1.25),
  );
  const emergencyBypassCooldown =
    perpHealth.notionalQuote > 0n &&
    perpHealth.marginRatioBps < emergencyMarginThreshold;

  if (emergencyBypassCooldown) {
    triggers.push("EMERGENCY_MARGIN_RESCUE");
  }
  if (navQuote > 0n && netDeltaBps > BigInt(vault.maxDeltaDriftBps)) {
    triggers.push("DELTA_DRIFT");
  }
  if (
    perpHealth.notionalQuote > 0n &&
    absBigInt(perpHealth.leverageBps - BigInt(vault.targetLeverageBps)) >
      BigInt(vault.maxLeverageDriftBps)
  ) {
    triggers.push("LEVERAGE_DRIFT");
  }
  if (clmmRangeBreached) {
    triggers.push("CLMM_RANGE_BREACH");
  }

  // Idle drift trigger (excess undeployed quote above reserve buffer)
  if (navQuote > 0n) {
    const alloc = allocateDeployableEquity(
      navQuote,
      vault.reserveBufferBps,
      vault.targetLeverageBps,
      wbBps,
    );
    const excessIdle =
      input.quoteVaultBalance > alloc.reserveQuote
        ? input.quoteVaultBalance - alloc.reserveQuote
        : 0n;
    const idleRatioBps = (excessIdle * BPS) / navQuote;
    if (idleRatioBps > BigInt(vault.idleDriftBps)) {
      triggers.push("IDLE_DRIFT");
    }
  }

  // Funding-regime flip trigger (DeRiskOnNegative OR AutoFlipBidirectional!)
  const fundingRate = Number(venueMarket.fundingRateBpsPerDay);
  if (
    vault.fundingMode === FundingMode.DeRiskOnNegative ||
    vault.fundingMode === FundingMode.AutoFlipBidirectional
  ) {
    const shouldExitShort =
      !vault.isDerisked && fundingRate < vault.fundingExitBpsPerDay;
    const shouldReenterShort =
      vault.isDerisked && fundingRate >= vault.fundingEnterBpsPerDay;
    if (shouldExitShort || shouldReenterShort) {
      triggers.push("FUNDING_REGIME_FLIP");
    }
  }

  // Cooldown gate (bypassed on emergency margin rescue!)
  const sinceLastRebal = nowTs - vault.lastRebalanceTs;
  if (
    !blockedReason &&
    !emergencyBypassCooldown &&
    sinceLastRebal < BigInt(vault.minRebalanceIntervalSecs)
  ) {
    blockedReason = `RebalanceCooldown: elapsed=${sinceLastRebal}s < min=${vault.minRebalanceIntervalSecs}s`;
  }

  // Keeper bounty estimation (bounded by vault.keeperBountyBps <= hardMaxKeeperBountyBps)
  const estimatedBountyQuote =
    (navQuote * BigInt(Math.min(vault.keeperBountyBps, vault.hardMaxKeeperBountyBps))) /
    BPS;

  const profitability = estimateKeeperProfitability({
    bountyQuoteAtoms: estimatedBountyQuote,
    quoteDecimals: vault.quoteDecimals,
    quoteUsdPrice: input.quoteUsdPrice ?? 1.0,
    solUsdPrice: input.solUsdPrice ?? 180.0,
    jitoTipLamports: input.jitoTipLamports ?? 0,
  });

  const ecoRoute = routeOptimalDeltaNeutralStack({
    baseMint: vault.baseMint,
    quoteMint: vault.quoteMint,
    equityQuote: navQuote,
    wbBps: Number(wbBps),
    targetLeverageBps: vault.targetLeverageBps,
    fundingRateBpsPerDay: fundingRate,
    lpFeeAprBps:
      vault.strategyKind === StrategyKind.DeltaNeutralLp ||
      vault.strategyKind === StrategyKind.HybridBorrowLpGamma
        ? 3500
        : 0,
    enableHybridBorrowLp: vault.strategyKind === StrategyKind.HybridBorrowLpGamma,
  });

  const shouldCrank =
    blockedReason === null &&
    triggers.length > 0 &&
    (emergencyBypassCooldown || profitability.profitable);

  return {
    vaultAddress: input.vaultAddress.toBase58(),
    baseMint: vault.baseMint.toBase58(),
    quoteMint: vault.quoteMint.toBase58(),
    shouldCrank,
    emergencyBypassCooldown,
    blockedReason,
    triggers,
    navQuote,
    netDeltaBps,
    actualLeverageBps: perpHealth.leverageBps,
    marginRatioBps: perpHealth.marginRatioBps,
    wbBps,
    estimatedBountyQuote,
    profitability,
    ecoRoute,
  };
}

// ============================================================================
// Bidirectional Leveraged Short (bSHORT-Lx) & Long (bLONG-Lx) Pool Evaluator
// ============================================================================

export interface PoolEvaluationInput {
  poolAddress: PublicKey;
  direction: "SHORT" | "LONG";
  pool: LeveragedShortPoolAccount | LeveragedLongPoolAccount;
  venueMarket: VenueMarketAccount;
  perpPosition: PerpPositionAccount;
  quoteVaultBalance: bigint;
  nowTs: bigint;
  quoteUsdPrice?: number;
  solUsdPrice?: number;
  jitoTipLamports?: number;
}

export interface PoolEvaluationResult {
  poolAddress: string;
  direction: "SHORT" | "LONG";
  tokenSymbol: "bSHORT-Lx" | "bLONG-Lx";
  shouldCrank: boolean;
  blockedReason: string | null;
  actualLeverageBps: bigint;
  targetLeverageBps: number;
  leverageDriftBps: bigint;
  marginRatioBps: bigint;
  estimatedBountyQuote: bigint;
  profitability: KeeperProfitabilityEstimate;
}

export function evaluateLeveragedPoolRebalance(
  input: PoolEvaluationInput,
): PoolEvaluationResult {
  const { pool, venueMarket, perpPosition, nowTs } = input;
  const markRawQ64 = priceE6ToPriceRawQ64(
    venueMarket.markPriceE6,
    venueMarket.baseDecimals,
    venueMarket.quoteDecimals,
  );
  const priceRawQ64 = priceE6ToPriceRawQ64(
    venueMarket.oraclePriceE6,
    venueMarket.baseDecimals,
    venueMarket.quoteDecimals,
  );
  const dtFunding =
    nowTs > venueMarket.lastFundingTs ? nowTs - venueMarket.lastFundingTs : 0n;
  const projectedCum =
    venueMarket.cumFundingQ64 +
    accrueCumFundingDeltaQ64(priceRawQ64, venueMarket.fundingRateBpsPerDay, dtFunding);

  const health = perpEquityAndMarginRatioBps(
    perpPosition.marginQuote,
    perpPosition.baseSize,
    perpPosition.quoteEntry,
    projectedCum,
    perpPosition.lastCumFundingQ64,
    markRawQ64,
  );

  const navQuote = input.quoteVaultBalance + health.equityQuote;
  const leverageDriftBps = absBigInt(
    health.leverageBps - BigInt(pool.targetLeverageBps),
  );

  let blockedReason: string | null = null;
  if (nowTs - venueMarket.lastOracleTs > BigInt(pool.maxOracleStalenessSecs)) {
    blockedReason = "StaleOracle";
  } else if (venueMarket.oracleConfBps > pool.maxOracleConfBps) {
    blockedReason = "WideOracleConfidence";
  } else if (nowTs - pool.lastRebalanceTs < BigInt(pool.minRebalanceIntervalSecs)) {
    blockedReason = "RebalanceCooldown";
  }

  const estimatedBountyQuote =
    (navQuote * BigInt(Math.min(pool.keeperBountyBps, pool.hardMaxKeeperBountyBps))) /
    BPS;

  const profitability = estimateKeeperProfitability({
    bountyQuoteAtoms: estimatedBountyQuote,
    quoteDecimals: pool.quoteDecimals,
    quoteUsdPrice: input.quoteUsdPrice ?? 1.0,
    solUsdPrice: input.solUsdPrice ?? 180.0,
    jitoTipLamports: input.jitoTipLamports ?? 0,
  });

  const needsRebalance =
    navQuote > 0n &&
    (leverageDriftBps > BigInt(pool.rebalanceDriftBps) ||
      (health.notionalQuote === 0n && navQuote > 0n));

  return {
    poolAddress: input.poolAddress.toBase58(),
    direction: input.direction,
    tokenSymbol: input.direction === "SHORT" ? "bSHORT-Lx" : "bLONG-Lx",
    shouldCrank: blockedReason === null && needsRebalance && profitability.profitable,
    blockedReason,
    actualLeverageBps: health.leverageBps,
    targetLeverageBps: pool.targetLeverageBps,
    leverageDriftBps,
    marginRatioBps: health.marginRatioBps,
    estimatedBountyQuote,
    profitability,
  };
}

// ============================================================================
// BinaryMarket Permissionless Settlement Evaluator
// ============================================================================

export interface BinarySettlementEvaluation {
  marketAddress: string;
  marketId: bigint;
  predicateKind: PredicateKind;
  shouldSettle: boolean;
  reason: string;
}

export function evaluateBinaryMarketSettlement(args: {
  marketAddress: PublicKey;
  market: BinaryMarketAccount;
  currentSlot: bigint;
  nowTs: bigint;
}): BinarySettlementEvaluation {
  const { market, currentSlot, nowTs } = args;
  if (market.settled) {
    return {
      marketAddress: args.marketAddress.toBase58(),
      marketId: market.marketId,
      predicateKind: market.predicateKind,
      shouldSettle: false,
      reason: "AlreadySettled",
    };
  }
  if (market.predicateKind === PredicateKind.AuthorityDecider) {
    return {
      marketAddress: args.marketAddress.toBase58(),
      marketId: market.marketId,
      predicateKind: market.predicateKind,
      shouldSettle: false,
      reason: "AuthorityDeciderOnly",
    };
  }
  if (currentSlot < market.mintEndSlot) {
    return {
      marketAddress: args.marketAddress.toBase58(),
      marketId: market.marketId,
      predicateKind: market.predicateKind,
      shouldSettle: false,
      reason: "MintWindowActive",
    };
  }
  if (currentSlot > market.decideEndSlot) {
    return {
      marketAddress: args.marketAddress.toBase58(),
      marketId: market.marketId,
      predicateKind: market.predicateKind,
      shouldSettle: false,
      reason: "DecideWindowClosed",
    };
  }
  if (nowTs < market.expiryTs) {
    return {
      marketAddress: args.marketAddress.toBase58(),
      marketId: market.marketId,
      predicateKind: market.predicateKind,
      shouldSettle: false,
      reason: "ExpiryNotReached",
    };
  }

  return {
    marketAddress: args.marketAddress.toBase58(),
    marketId: market.marketId,
    predicateKind: market.predicateKind,
    shouldSettle: true,
    reason: "ReadyForPermissionlessOracleSettlement",
  };
}

// ============================================================================
// Atomic Transaction Builders (ComputeBudget + Accrue + Crank + Optional Jito Tip)
// ============================================================================

export function buildVaultCrankTransaction(args: {
  keeper: PublicKey;
  keeperQuoteAccount: PublicKey;
  vaultAddress: PublicKey;
  vault: BlenderVaultAccount;
  venueMarket: VenueMarketAccount;
  shortShareMint: PublicKey;
  shortQuoteVault: PublicKey;
  shortPerpPosition: PublicKey;
  jito?: JitoBundleConfig;
}): Transaction {
  const tx = new Transaction();
  if (args.jito) {
    tx.add(
      ...buildComputeBudgetInstructions(
        args.jito.computeUnitLimit,
        args.jito.priorityMicroLamports,
      ),
    );
  }
  tx.add(
    buildAccrueFundingIx({
      venueMarket: args.vault.venueMarket,
      programId: args.vault.venueProgram,
    }),
  );
  tx.add(
    buildCrankRebalanceIx({
      keeper: args.keeper,
      keeperQuoteAccount: args.keeperQuoteAccount,
      vault: args.vaultAddress,
      quoteVault: args.vault.quoteVault,
      baseVault: args.vault.baseVault,
      quoteMint: args.vault.quoteMint,
      baseMint: args.vault.baseMint,
      venueMarket: args.vault.venueMarket,
      venueBaseVault: args.venueMarket.baseVault,
      venueQuoteVault: args.venueMarket.quoteVault,
      venuePerpVault: args.venueMarket.perpVault,
      perpPosition: args.vault.perpPosition,
      lpPosition: args.vault.lpPosition,
      shortPool: args.vault.shortPool,
      shortShareMint: args.shortShareMint,
      shortQuoteVault: args.shortQuoteVault,
      shortPerpPosition: args.shortPerpPosition,
      shortReceiptVault: args.vault.shortReceiptVault,
      venueProgram: args.vault.venueProgram,
      quoteTokenProgram: args.vault.quoteTokenProgram,
      baseTokenProgram: args.vault.baseTokenProgram,
      shareTokenProgram: args.vault.shareTokenProgram,
    }),
  );
  if (args.jito?.enabled && args.jito.tipLamports > 0) {
    tx.add(buildJitoTipInstruction(args.keeper, args.jito.tipLamports));
  }
  return tx;
}

export function buildLeveragedPoolCrankTransaction(args: {
  keeper: PublicKey;
  keeperQuoteAccount: PublicKey;
  poolAddress: PublicKey;
  direction: "SHORT" | "LONG";
  pool: LeveragedShortPoolAccount;
  venuePerpVault: PublicKey;
  jito?: JitoBundleConfig;
}): Transaction {
  const tx = new Transaction();
  if (args.jito) {
    tx.add(
      ...buildComputeBudgetInstructions(
        args.jito.computeUnitLimit,
        args.jito.priorityMicroLamports,
      ),
    );
  }
  tx.add(
    buildAccrueFundingIx({
      venueMarket: args.pool.venueMarket,
      programId: args.pool.venueProgram,
    }),
  );
  if (args.direction === "SHORT") {
    tx.add(
      buildCrankRebalanceShortIx({
        keeper: args.keeper,
        keeperQuoteAccount: args.keeperQuoteAccount,
        shortPool: args.poolAddress,
        quoteVault: args.pool.quoteVault,
        quoteMint: args.pool.quoteMint,
        venueMarket: args.pool.venueMarket,
        perpPosition: args.pool.perpPosition,
        venuePerpVault: args.venuePerpVault,
        venueProgram: args.pool.venueProgram,
        quoteTokenProgram: args.pool.quoteTokenProgram,
      }),
    );
  } else {
    tx.add(
      buildCrankRebalanceLongIx({
        keeper: args.keeper,
        keeperQuoteAccount: args.keeperQuoteAccount,
        longPool: args.poolAddress,
        quoteVault: args.pool.quoteVault,
        quoteMint: args.pool.quoteMint,
        venueMarket: args.pool.venueMarket,
        perpPosition: args.pool.perpPosition,
        venuePerpVault: args.venuePerpVault,
        venueProgram: args.pool.venueProgram,
        quoteTokenProgram: args.pool.quoteTokenProgram,
      }),
    );
  }
  if (args.jito?.enabled && args.jito.tipLamports > 0) {
    tx.add(buildJitoTipInstruction(args.keeper, args.jito.tipLamports));
  }
  return tx;
}

export function buildBinarySettleTransaction(args: {
  payer: PublicKey;
  marketAddress: PublicKey;
  market: BinaryMarketAccount;
  jito?: JitoBundleConfig;
}): Transaction {
  const tx = new Transaction();
  if (args.jito) {
    tx.add(
      ...buildComputeBudgetInstructions(
        Math.min(args.jito.computeUnitLimit, 200_000),
        args.jito.priorityMicroLamports,
      ),
    );
  }
  tx.add(
    buildSettleFromOracleIx({
      binaryMarket: args.marketAddress,
      oracleAccount: args.market.oracleAccount,
    }),
  );
  if (args.jito?.enabled && args.jito.tipLamports > 0) {
    tx.add(buildJitoTipInstruction(args.payer, args.jito.tipLamports));
  }
  return tx;
}
