import {
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import { JITO_TIP_ACCOUNTS } from "@blender-vaults/sdk";

// ============================================================================
// Jito MEV-Safe Atomic Rebalance Bundle Submitter & Tip Builder (W8)
// ============================================================================

export const DEFAULT_JITO_BLOCK_ENGINE_URL =
  "https://mainnet.block-engine.jito.wtf/api/v1/bundles";

export interface JitoBundleConfig {
  enabled: boolean;
  blockEngineUrl: string;
  tipLamports: number;
  computeUnitLimit: number;
  priorityMicroLamports: number;
}

export function resolveJitoConfig(
  env: Record<string, string | undefined> = process.env,
): JitoBundleConfig {
  return {
    enabled: env.JITO_ENABLED === "true" || env.JITO_ENABLED === "1",
    blockEngineUrl: env.JITO_BLOCK_ENGINE_URL ?? DEFAULT_JITO_BLOCK_ENGINE_URL,
    tipLamports: Number(env.JITO_TIP_LAMPORTS ?? "10000"),
    computeUnitLimit: Number(env.KEEPER_CU_LIMIT ?? "400000"),
    priorityMicroLamports: Number(env.KEEPER_PRIORITY_MICROLAMPORTS ?? "5000"),
  };
}

let tipRotationCursor = 0;

export function selectJitoTipAccount(index?: number): PublicKey {
  const idx =
    index !== undefined
      ? Math.abs(index) % JITO_TIP_ACCOUNTS.length
      : tipRotationCursor++ % JITO_TIP_ACCOUNTS.length;
  return JITO_TIP_ACCOUNTS[idx]!;
}

export function buildJitoTipInstruction(
  payer: PublicKey,
  tipLamports: number,
  tipAccountIndex?: number,
): TransactionInstruction {
  if (!Number.isInteger(tipLamports) || tipLamports <= 0) {
    throw new RangeError(`Jito tipLamports must be a positive integer, got ${tipLamports}`);
  }
  const tipAccount = selectJitoTipAccount(tipAccountIndex);
  return SystemProgram.transfer({
    fromPubkey: payer,
    toPubkey: tipAccount,
    lamports: tipLamports,
  });
}

export function buildComputeBudgetInstructions(
  computeUnitLimit: number,
  microLamportsPerCu: number,
): TransactionInstruction[] {
  const ixs: TransactionInstruction[] = [];
  if (computeUnitLimit > 0) {
    ixs.push(
      ComputeBudgetProgram.setComputeUnitLimit({ units: computeUnitLimit }),
    );
  }
  if (microLamportsPerCu > 0) {
    ixs.push(
      ComputeBudgetProgram.setComputeUnitPrice({
        microLamports: microLamportsPerCu,
      }),
    );
  }
  return ixs;
}

export interface KeeperProfitabilityEstimate {
  estimatedBountyQuoteUsd: number;
  estimatedCostUsd: number;
  estimatedNetProfitUsd: number;
  estimatedNetProfitLamports: number;
  profitable: boolean;
}

export function estimateKeeperProfitability(args: {
  bountyQuoteAtoms: bigint;
  quoteDecimals: number;
  quoteUsdPrice: number;
  solUsdPrice: number;
  baseTxFeeLamports?: number;
  priorityFeeLamports?: number;
  jitoTipLamports?: number;
}): KeeperProfitabilityEstimate {
  const bountyQuoteUnits = Number(args.bountyQuoteAtoms) / 10 ** args.quoteDecimals;
  const estimatedBountyQuoteUsd = bountyQuoteUnits * args.quoteUsdPrice;
  const totalFeeLamports =
    (args.baseTxFeeLamports ?? 5_000) +
    (args.priorityFeeLamports ?? 2_000) +
    (args.jitoTipLamports ?? 0);
  const estimatedCostUsd = (totalFeeLamports / 1e9) * args.solUsdPrice;
  const estimatedNetProfitUsd = estimatedBountyQuoteUsd - estimatedCostUsd;
  const estimatedNetProfitLamports =
    args.solUsdPrice > 0
      ? Math.round((estimatedNetProfitUsd / args.solUsdPrice) * 1e9)
      : 0;

  return {
    estimatedBountyQuoteUsd: Number(estimatedBountyQuoteUsd.toFixed(6)),
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
    estimatedNetProfitUsd: Number(estimatedNetProfitUsd.toFixed(6)),
    estimatedNetProfitLamports,
    profitable: estimatedNetProfitUsd > 0,
  };
}

export interface JitoBundleSubmissionResult {
  bundleId: string;
  dryRun: boolean;
  blockEngineUrl: string;
  txCount: number;
}

export async function submitJitoBundle(
  serializedTxsBase58: string[],
  config: JitoBundleConfig,
  dryRun = true,
): Promise<JitoBundleSubmissionResult> {
  if (serializedTxsBase58.length === 0) {
    throw new Error("Cannot submit empty Jito bundle");
  }
  if (dryRun) {
    return {
      bundleId: `dryrun-bundle-${Date.now()}`,
      dryRun: true,
      blockEngineUrl: config.blockEngineUrl,
      txCount: serializedTxsBase58.length,
    };
  }

  const resp = await fetch(config.blockEngineUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "sendBundle",
      params: [serializedTxsBase58],
    }),
  });
  if (!resp.ok) {
    throw new Error(`Jito block engine HTTP ${resp.status}: ${await resp.text()}`);
  }
  const json = (await resp.json()) as {
    result?: string;
    error?: { message?: string };
  };
  if (json.error || !json.result) {
    throw new Error(
      `Jito sendBundle rejected: ${json.error?.message ?? "unknown error"}`,
    );
  }
  return {
    bundleId: json.result,
    dryRun: false,
    blockEngineUrl: config.blockEngineUrl,
    txCount: serializedTxsBase58.length,
  };
}
