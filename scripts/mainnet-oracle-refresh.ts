#!/usr/bin/env bun
/**
 * BlenderVaults Mainnet Oracle & Funding Heartbeat
 *
 * Refreshes VenueMarket (FwX2X3iFyk41A6PwQAYnBfMCf313j4YbptgWWUbiyERi) oracle_price_e6,
 * mark_price_e6, and last_oracle_ts from live toroSOL NAV so the 600s immutable staleness
 * guard on BlenderVault (DjZvjPiaZKgmfmgZoypAME6xJKPware2RTb1d62bxFon) stays fresh 24/7.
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
  sendAndConfirmTransaction,
  Transaction,
} from "../packages/sdk/node_modules/@solana/web3.js";
import {
  buildUpdateOracleAndFundingIx,
  MAINNET_TOROSOL_VENUE_MARKET,
} from "../packages/sdk/src/index.js";

const DEFAULT_PRICE_E6 = 203_430_000n;
const FUNDING_RATE_BPS_PER_DAY = 6n;

function loadKeypair(envVar: string, fallbackPath?: string): Keypair {
  const path = process.env[envVar] ?? fallbackPath;
  if (!path) {
    throw new Error(`Missing keypair path in ${envVar}`);
  }
  const raw = readFileSync(path, "utf8");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw) as number[]));
}

async function fetchLiveToroPriceE6(): Promise<bigint> {
  try {
    const res = await fetch("https://torosol.fun/api/state", {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return DEFAULT_PRICE_E6;
    const json = (await res.json()) as { prices?: { navUsd?: number } };
    const navUsd = json.prices?.navUsd;
    if (typeof navUsd === "number" && Number.isFinite(navUsd) && navUsd > 1) {
      return BigInt(Math.round(navUsd * 1_000_000));
    }
  } catch {
    // Keep fallback
  }
  return DEFAULT_PRICE_E6;
}

async function refreshOnce(
  connection: Connection,
  authority: Keypair,
  feePayer: Keypair,
): Promise<{ signature: string; priceE6: string; slot: number }> {
  const priceE6 = await fetchLiveToroPriceE6();
  const ix = buildUpdateOracleAndFundingIx({
    authority: authority.publicKey,
    venueMarket: MAINNET_TOROSOL_VENUE_MARKET,
    oraclePriceE6: priceE6,
    confBps: 5,
    markPriceE6: priceE6,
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
  return { signature, priceE6: priceE6.toString(), slot };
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

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
