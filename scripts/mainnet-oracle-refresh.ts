#!/usr/bin/env bun
/**
 * BlenderVaults Mainnet Oracle & Funding Heartbeat
 *
 * Refreshes VenueMarket (FwX2X3iFyk41A6PwQAYnBfMCf313j4YbptgWWUbiyERi) oracle_price_e6,
 * mark_price_e6, conf_bps, and last_oracle_ts from live on-chain Solana Mainnet state
 * (toroSOL Sanctum StakePool NAV x 3-pool Orca SOL/USDC Whirlpool median) so the 600s
 * immutable staleness guard on BlenderVault (DjZvjPiaZKgmfmgZoypAME6xJKPware2RTb1d62bxFon)
 * stays fresh 24/7 with zero dependency on third-party HTTP fallbacks.
 *
 * Usage:
 *   SOLANA_RPC_URL=<mainnet-rpc> SOLANA_KEYPAIR=<authority-kp> bun run scripts/mainnet-oracle-refresh.ts --once
 *   SOLANA_RPC_URL=<mainnet-rpc> SOLANA_KEYPAIR=<authority-kp> bun run scripts/mainnet-oracle-refresh.ts --loop --interval-secs 300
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
} from "../packages/sdk/node_modules/@solana/web3.js";
import {
  buildUpdateOracleAndFundingIx,
  MAINNET_TOROSOL_VENUE_MARKET,
} from "../packages/sdk/src/index.js";

const FUNDING_RATE_BPS_PER_DAY = 6n;
const Q64 = 2 ** 64;

export const MAINNET_TOROSOL_STAKE_POOL = new PublicKey(
  "3X1zrKG6mkWPrbKNuBckNEwUKeQkEB3FEcbSAUdzzAfp",
);

// Three independent deep Orca SOL/USDC Whirlpools (4bp, 30bp, 1bp) for median resistance
export const MAINNET_ORCA_SOL_USDC_POOLS: readonly PublicKey[] = [
  new PublicKey("Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE"),
  new PublicKey("HJPjoWUrhoZzkNfRpHuieeFk9WcZWjwy6PBjZ81ngndJ"),
  new PublicKey("FpCMFDFGYotvufJ7HrFHsWEiiQCGbkLCtwHiDnh7o28Q"),
];

export function decodeStakePoolNavSol(data: Uint8Array): number {
  if (data.length < 274) {
    throw new Error(`StakePool account too short: ${data.length}`);
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const totalLamports = view.getBigUint64(258, true);
  const poolSupply = view.getBigUint64(266, true);
  if (totalLamports <= 0n || poolSupply <= 0n) {
    throw new Error("Invalid StakePool totalLamports or poolSupply");
  }
  const navSol = Number(totalLamports) / Number(poolSupply);
  if (!Number.isFinite(navSol) || navSol < 1.0 || navSol > 100.0) {
    throw new Error(`Out-of-range toroSOL StakePool NAV: ${navSol}`);
  }
  return navSol;
}

export function decodeWhirlpoolSolUsd(data: Uint8Array): number {
  if (data.length < 81) {
    throw new Error(`Whirlpool account too short: ${data.length}`);
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const lo = view.getBigUint64(65, true);
  const hi = view.getBigUint64(73, true);
  const sqrtPriceX64 = (hi << 64n) | lo;
  if (sqrtPriceX64 <= 0n) {
    throw new Error("Invalid Whirlpool sqrtPriceX64");
  }
  const sqrtPrice = Number(sqrtPriceX64) / Q64;
  // SOL (9 dec) / USDC (6 dec) -> multiply by 10^(9 - 6) = 1000
  const solUsd = sqrtPrice * sqrtPrice * 1000;
  if (!Number.isFinite(solUsd) || solUsd < 5 || solUsd > 5000) {
    throw new Error(`Out-of-range SOL/USDC Whirlpool price: ${solUsd}`);
  }
  return solUsd;
}

export function medianPriceAndSpreadBps(prices: number[]): {
  median: number;
  spreadBps: number;
} {
  const clean = prices
    .filter((p) => Number.isFinite(p) && p > 5 && p < 5000)
    .sort((a, b) => a - b);
  if (clean.length < 2) {
    throw new Error(`Need at least 2 valid SOL/USDC feeds, got ${clean.length}`);
  }
  const mid = Math.floor(clean.length / 2);
  const median =
    clean.length % 2 === 1
      ? clean[mid]!
      : (clean[mid - 1]! + clean[mid]!) / 2;
  const spreadBps = ((clean[clean.length - 1]! - clean[0]!) / median) * 10_000;
  return { median, spreadBps };
}

function loadKeypair(envVar: string, fallbackPath?: string): Keypair {
  const path = process.env[envVar] ?? fallbackPath;
  if (!path) {
    throw new Error(`Missing keypair path in ${envVar}`);
  }
  const raw = readFileSync(path, "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
}

export async function fetchLiveToroPriceE6(connection: Connection): Promise<{
  priceE6: bigint;
  confBps: number;
  navSol: number;
  solUsd: number;
  spreadBps: number;
  source: string;
}> {
  const accounts = await connection.getMultipleAccountsInfo(
    [MAINNET_TOROSOL_STAKE_POOL, ...MAINNET_ORCA_SOL_USDC_POOLS],
    "confirmed",
  );
  const spInfo = accounts[0];
  if (!spInfo?.data) {
    throw new Error("Failed to read mainnet toroSOL StakePool account");
  }
  const navSol = decodeStakePoolNavSol(spInfo.data);
  const solPrices: number[] = [];
  for (let i = 1; i < accounts.length; i++) {
    const info = accounts[i];
    if (!info?.data) continue;
    try {
      solPrices.push(decodeWhirlpoolSolUsd(info.data));
    } catch {
      // Skip malformed pool read; require >= 2 valid pools below
    }
  }
  const { median: solUsd, spreadBps } = medianPriceAndSpreadBps(solPrices);
  if (spreadBps > 500) {
    throw new Error(
      `Excessive on-chain SOL/USDC dispersion (${spreadBps.toFixed(1)}bp > 500bp); refusing unsafe oracle write`,
    );
  }
  const navUsd = navSol * solUsd;
  const priceE6 = BigInt(Math.round(navUsd * 1_000_000));
  const confBps = Math.min(50, Math.max(5, Math.ceil(spreadBps)));
  return {
    priceE6,
    confBps,
    navSol,
    solUsd,
    spreadBps: Number(spreadBps.toFixed(2)),
    source: `onchain-${solPrices.length}pool-median`,
  };
}

async function refreshOnce(
  connection: Connection,
  authority: Keypair,
  feePayer: Keypair,
): Promise<{
  signature: string;
  priceE6: string;
  confBps: number;
  navSol: number;
  solUsd: number;
  spreadBps: number;
  source: string;
  slot: number;
}> {
  const quote = await fetchLiveToroPriceE6(connection);
  const ix = buildUpdateOracleAndFundingIx({
    authority: authority.publicKey,
    venueMarket: MAINNET_TOROSOL_VENUE_MARKET,
    oraclePriceE6: quote.priceE6,
    confBps: quote.confBps,
    markPriceE6: quote.priceE6,
    fundingRateBpsPerDay: FUNDING_RATE_BPS_PER_DAY,
  });

  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 40_000 }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000 }),
    ix,
  );
  tx.feePayer = feePayer.publicKey;
  const signers = feePayer.publicKey.equals(authority.publicKey)
    ? [authority]
    : [feePayer, authority];
  const signature = await sendAndConfirmTransaction(connection, tx, signers, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const slot = await connection.getSlot("confirmed");
  return {
    signature,
    priceE6: quote.priceE6.toString(),
    confBps: quote.confBps,
    navSol: Number(quote.navSol.toFixed(6)),
    solUsd: Number(quote.solUsd.toFixed(4)),
    spreadBps: quote.spreadBps,
    source: quote.source,
    slot,
  };
}

async function main() {
  const isLoop = process.argv.includes("--loop");
  const intervalIdx = process.argv.indexOf("--interval-secs");
  const intervalSecs =
    intervalIdx >= 0 && process.argv[intervalIdx + 1]
      ? Math.max(30, Number(process.argv[intervalIdx + 1]))
      : 300;

  const rpcUrl =
    process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const connection = new Connection(rpcUrl, "confirmed");
  const authority = loadKeypair(
    "SOLANA_KEYPAIR",
    join(homedir(), ".config", "solana", "id.json"),
  );
  const feePayer = process.env.FEE_PAYER_KEYPAIR
    ? loadKeypair("FEE_PAYER_KEYPAIR")
    : authority;

  do {
    try {
      const res = await refreshOnce(connection, authority, feePayer);
      console.log(
        JSON.stringify({
          event: "blender_oracle_refreshed",
          venueMarket: MAINNET_TOROSOL_VENUE_MARKET.toBase58(),
          priceE6: res.priceE6,
          confBps: res.confBps,
          navSol: res.navSol,
          solUsd: res.solUsd,
          spreadBps: res.spreadBps,
          source: res.source,
          slot: res.slot,
          signature: res.signature,
          ts: new Date().toISOString(),
        }),
      );
    } catch (err) {
      console.error("oracle refresh error:", err);
      if (!isLoop) process.exit(1);
    }
    if (isLoop) {
      await new Promise((r) => setTimeout(r, intervalSecs * 1000));
    }
  } while (isLoop);
}

if (import.meta.main) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
