import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import {
  BINARY_MARKET_ACCOUNT_SIZE,
  BLENDER_BINARY_PROGRAM_ID,
  BLENDER_VAULT_ACCOUNT_SIZE,
  BLENDER_VAULTS_PROGRAM_ID,
  BLENDER_VENUE_PROGRAM_ID,
  decodeBinaryMarket,
  decodeBlenderVault,
  decodeLeveragedShortPool,
  decodeLpPosition,
  decodePerpPosition,
  decodeTokenAccountAmount,
  decodeVenueMarket,
  LEVERAGED_SHORT_POOL_ACCOUNT_SIZE,
  VENUE_MARKET_ACCOUNT_SIZE,
} from "@blender-vaults/sdk";
import {
  resolveJitoConfig,
  submitJitoBundle,
  type JitoBundleConfig,
} from "./jito.js";
import {
  buildBinarySettleTransaction,
  buildVaultCrankTransaction,
  evaluateBinaryMarketSettlement,
  evaluateLeveragedPoolRebalance,
  evaluateVaultRebalance,
  type BinarySettlementEvaluation,
  type PoolEvaluationResult,
  type VaultEvaluationResult,
} from "./rebalancer.js";
import {
  createRpcConnection,
  loadKeeperKeypair,
  probeRpcHealth,
  resolveRpcConfig,
} from "./rpc.js";

// ============================================================================
// Autonomous Permissionless Keeper Crank Daemon
// Discovers ALL vaults, short/long pools, venue markets, and binary markets
// across ANY baseMint / quoteMint permissionlessly!
// ============================================================================

export interface KeeperCliOptions {
  dryRun: boolean;
  once: boolean;
  intervalMs: number;
  useJito: boolean;
  filterBaseMint?: PublicKey;
  filterQuoteMint?: PublicKey;
}

export function parseKeeperCliArgs(argv: string[]): KeeperCliOptions {
  let dryRun = true;
  let once = false;
  let intervalMs = 5_000;
  let useJito = false;
  let filterBaseMint: PublicKey | undefined;
  let filterQuoteMint: PublicKey | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--live") dryRun = false;
    else if (arg === "--dry-run") dryRun = true;
    else if (arg === "--once") once = true;
    else if (arg === "--jito" || arg === "--use-jito") useJito = true;
    else if (arg === "--interval-ms" && argv[i + 1]) {
      intervalMs = Math.max(500, Number(argv[++i]));
    } else if (arg === "--base-mint" && argv[i + 1]) {
      filterBaseMint = new PublicKey(argv[++i]!);
    } else if (arg === "--quote-mint" && argv[i + 1]) {
      filterQuoteMint = new PublicKey(argv[++i]!);
    }
  }

  return { dryRun, once, intervalMs, useJito, filterBaseMint, filterQuoteMint };
}

export interface KeeperTickReport {
  slot: number;
  nowTs: bigint;
  rpcCluster: string;
  dryRun: boolean;
  vaultsScanned: number;
  poolsScanned: number;
  binaryMarketsScanned: number;
  vaultEvaluations: VaultEvaluationResult[];
  poolEvaluations: PoolEvaluationResult[];
  binaryEvaluations: BinarySettlementEvaluation[];
  submittedSignatures: string[];
  submittedBundles: string[];
}

export async function runKeeperTick(args: {
  connection: Connection;
  keeper: Keypair;
  clusterLabel: string;
  options: KeeperCliOptions;
  jitoConfig: JitoBundleConfig;
}): Promise<KeeperTickReport> {
  const { connection, keeper, options, jitoConfig } = args;
  const slot = await connection.getSlot();
  const blockTime = await connection.getBlockTime(slot).catch(() => null);
  const nowTs = BigInt(blockTime ?? Math.floor(Date.now() / 1000));

  const [rawVaults, rawPools, rawVenues, rawBinaries] = await Promise.all([
    connection
      .getProgramAccounts(BLENDER_VAULTS_PROGRAM_ID, {
        filters: [{ dataSize: BLENDER_VAULT_ACCOUNT_SIZE }],
      })
      .catch(() => []),
    connection
      .getProgramAccounts(BLENDER_VAULTS_PROGRAM_ID, {
        filters: [{ dataSize: LEVERAGED_SHORT_POOL_ACCOUNT_SIZE }],
      })
      .catch(() => []),
    connection
      .getProgramAccounts(BLENDER_VENUE_PROGRAM_ID, {
        filters: [{ dataSize: VENUE_MARKET_ACCOUNT_SIZE }],
      })
      .catch(() => []),
    connection
      .getProgramAccounts(BLENDER_BINARY_PROGRAM_ID, {
        filters: [{ dataSize: BINARY_MARKET_ACCOUNT_SIZE }],
      })
      .catch(() => []),
  ]);

  const venueMap = new Map(
    rawVenues.map((a) => [a.pubkey.toBase58(), decodeVenueMarket(a.account.data)]),
  );

  const vaultEvaluations: VaultEvaluationResult[] = [];
  const poolEvaluations: PoolEvaluationResult[] = [];
  const binaryEvaluations: BinarySettlementEvaluation[] = [];
  const submittedSignatures: string[] = [];
  const submittedBundles: string[] = [];

  // 1. Evaluate all BlenderVault accounts (permissionless any-mint)
  for (const item of rawVaults) {
    const vault = decodeBlenderVault(item.account.data);
    if (options.filterBaseMint && !vault.baseMint.equals(options.filterBaseMint)) continue;
    if (options.filterQuoteMint && !vault.quoteMint.equals(options.filterQuoteMint)) continue;

    const venueMarket = venueMap.get(vault.venueMarket.toBase58());
    if (!venueMarket) continue;

    const [perpInfo, lpInfo, qVaultInfo, bVaultInfo, shortPoolInfo] =
      await connection.getMultipleAccountsInfo([
        vault.perpPosition,
        vault.lpPosition,
        vault.quoteVault,
        vault.baseVault,
        vault.shortPool,
      ]);

    const perpPosition = perpInfo ? decodePerpPosition(perpInfo.data) : null;
    const lpPosition = lpInfo ? decodeLpPosition(lpInfo.data) : null;
    const quoteVaultBalance = qVaultInfo ? decodeTokenAccountAmount(qVaultInfo.data) : 0n;
    const baseVaultBalance = bVaultInfo ? decodeTokenAccountAmount(bVaultInfo.data) : 0n;

    const evalRes = evaluateVaultRebalance({
      vaultAddress: item.pubkey,
      vault,
      venueMarket,
      perpPosition,
      lpPosition,
      quoteVaultBalance,
      baseVaultBalance,
      nowTs,
      jitoTipLamports: jitoConfig.enabled ? jitoConfig.tipLamports : 0,
    });
    vaultEvaluations.push(evalRes);

    if (evalRes.shouldCrank && shortPoolInfo) {
      const sp = decodeLeveragedShortPool(shortPoolInfo.data);
      const tx = buildVaultCrankTransaction({
        keeper: keeper.publicKey,
        keeperQuoteAccount: vault.quoteVault,
        vaultAddress: item.pubkey,
        vault,
        venueMarket,
        shortShareMint: sp.shortShareMint,
        shortQuoteVault: sp.quoteVault,
        shortPerpPosition: sp.perpPosition,
        jito: jitoConfig,
      });

      const { blockhash } = await connection.getLatestBlockhash();
      tx.recentBlockhash = blockhash;
      tx.feePayer = keeper.publicKey;
      tx.sign(keeper);

      if (jitoConfig.enabled) {
        const res = await submitJitoBundle(
          [bs58.encode(tx.serialize())],
          jitoConfig,
          options.dryRun,
        );
        submittedBundles.push(res.bundleId);
      } else if (!options.dryRun) {
        const sig = await connection.sendRawTransaction(tx.serialize(), {
          skipPreflight: false,
        });
        submittedSignatures.push(sig);
      }
    }
  }

  // 2. Evaluate all LeveragedShortPool (bSHORT-Lx) & LeveragedLongPool (bLONG-Lx) accounts
  for (const item of rawPools) {
    const pool = decodeLeveragedShortPool(item.account.data);
    if (options.filterBaseMint && !pool.baseMint.equals(options.filterBaseMint)) continue;
    if (options.filterQuoteMint && !pool.quoteMint.equals(options.filterQuoteMint)) continue;

    const venueMarket = venueMap.get(pool.venueMarket.toBase58());
    if (!venueMarket) continue;

    const [perpInfo, qVaultInfo] = await connection.getMultipleAccountsInfo([
      pool.perpPosition,
      pool.quoteVault,
    ]);
    if (!perpInfo) continue;

    const perpPosition = decodePerpPosition(perpInfo.data);
    const direction = perpPosition.baseSize > 0n ? "LONG" : "SHORT";
    const quoteVaultBalance = qVaultInfo ? decodeTokenAccountAmount(qVaultInfo.data) : 0n;

    poolEvaluations.push(
      evaluateLeveragedPoolRebalance({
        poolAddress: item.pubkey,
        direction,
        pool,
        venueMarket,
        perpPosition,
        quoteVaultBalance,
        nowTs,
        jitoTipLamports: jitoConfig.enabled ? jitoConfig.tipLamports : 0,
      }),
    );
  }

  // 3. Evaluate all BinaryMarket accounts for permissionless oracle settlement
  for (const item of rawBinaries) {
    const market = decodeBinaryMarket(item.account.data);
    const evalRes = evaluateBinaryMarketSettlement({
      marketAddress: item.pubkey,
      market,
      currentSlot: BigInt(slot),
      nowTs,
    });
    binaryEvaluations.push(evalRes);

    if (evalRes.shouldSettle && !options.dryRun) {
      const tx = buildBinarySettleTransaction({
        payer: keeper.publicKey,
        marketAddress: item.pubkey,
        market,
        jito: jitoConfig,
      });
      const { blockhash } = await connection.getLatestBlockhash();
      tx.recentBlockhash = blockhash;
      tx.feePayer = keeper.publicKey;
      tx.sign(keeper);
      const sig = await connection.sendRawTransaction(tx.serialize());
      submittedSignatures.push(sig);
    }
  }

  return {
    slot,
    nowTs,
    rpcCluster: args.clusterLabel,
    dryRun: options.dryRun,
    vaultsScanned: rawVaults.length,
    poolsScanned: rawPools.length,
    binaryMarketsScanned: rawBinaries.length,
    vaultEvaluations,
    poolEvaluations,
    binaryEvaluations,
    submittedSignatures,
    submittedBundles,
  };
}

export * from "./rpc.js";
export * from "./jito.js";
export * from "./rebalancer.js";
export * from "./mainnet-seeder.js";

// CLI entrypoint (runs only when executed directly)
const isDirectMain =
  typeof process !== "undefined" &&
  process.argv[1] !== undefined &&
  (process.argv[1].endsWith("index.ts") || process.argv[1].endsWith("index.js"));

if (isDirectMain) {
  const options = parseKeeperCliArgs(process.argv.slice(2));
  const rpcCfg = resolveRpcConfig();
  const connection = createRpcConnection(rpcCfg);
  const jitoCfg = resolveJitoConfig();
  if (options.useJito) jitoCfg.enabled = true;

  const { keypair } = loadKeeperKeypair(options.dryRun);
  const modeLabel = options.dryRun ? "DRY-RUN (simulation)" : "LIVE";

  console.log(
    JSON.stringify({
      event: "keeper_boot",
      contributor: "ANON",
      mode: modeLabel,
      rpcProvider: rpcCfg.provider,
      cluster: rpcCfg.clusterLabel,
      keeperPubkey: keypair.publicKey.toBase58(),
      jitoEnabled: jitoCfg.enabled,
      intervalMs: options.intervalMs,
    }),
  );

  const runLoop = async () => {
    try {
      const health = await probeRpcHealth(connection);
      const report = await runKeeperTick({
        connection,
        keeper: keypair,
        clusterLabel: rpcCfg.clusterLabel,
        options,
        jitoConfig: jitoCfg,
      });
      console.log(
        JSON.stringify({
          event: "keeper_tick",
          rpcLatencyMs: health.latencyMs,
          ...report,
          nowTs: report.nowTs.toString(),
          vaultEvaluations: report.vaultEvaluations.map((v) => ({
            vaultAddress: v.vaultAddress,
            shouldCrank: v.shouldCrank,
            triggers: v.triggers,
            netDeltaBps: v.netDeltaBps.toString(),
            recommendedStrategy: v.ecoRoute.recommendedStrategy,
            recommendedPerpToken: v.ecoRoute.recommendedPerpToken,
          })),
          poolEvaluations: report.poolEvaluations.map((p) => ({
            poolAddress: p.poolAddress,
            tokenSymbol: p.tokenSymbol,
            shouldCrank: p.shouldCrank,
            leverageDriftBps: p.leverageDriftBps.toString(),
          })),
          binaryEvaluations: report.binaryEvaluations.map((b) => ({
            marketAddress: b.marketAddress,
            marketId: b.marketId.toString(),
            shouldSettle: b.shouldSettle,
            reason: b.reason,
          })),
        }),
      );
    } catch (err) {
      console.error(
        JSON.stringify({
          event: "keeper_error",
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  };

  await runLoop();
  if (!options.once) {
    setInterval(runLoop, options.intervalMs);
  }
}
