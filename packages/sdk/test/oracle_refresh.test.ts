import { describe, expect, test } from "bun:test";
import { Connection } from "@solana/web3.js";
import {
  decodeStakePoolNavSol,
  decodeWhirlpoolSolUsd,
  fetchLiveToroPriceE6,
  medianPriceAndSpreadBps,
} from "../../../scripts/mainnet-oracle-refresh.ts";

describe("Mainnet On-Chain Oracle Refresh (toroSOL StakePool x 3-Pool Orca Median)", () => {
  test("decodeStakePoolNavSol decodes exact u64 LE offsets 258/266 and rejects invalid data", () => {
    const buf = new Uint8Array(280);
    const dv = new DataView(buf.buffer);
    dv.setBigUint64(258, 23_187_479_512n, true);
    dv.setBigUint64(266, 7_986_711_739n, true);
    expect(decodeStakePoolNavSol(buf)).toBeCloseTo(2.903257344, 7);

    expect(() => decodeStakePoolNavSol(new Uint8Array(100))).toThrow();
    dv.setBigUint64(266, 0n, true);
    expect(() => decodeStakePoolNavSol(buf)).toThrow();
  });

  test("decodeWhirlpoolSolUsd decodes u128 sqrtPriceX64 at offset 65 accurately", () => {
    const targetSolUsd = 66.304293;
    const sqrtPrice = Math.sqrt(targetSolUsd / 1000);
    const sqrtX64 = BigInt(Math.round(sqrtPrice * 2 ** 64));
    const buf = new Uint8Array(100);
    const dv = new DataView(buf.buffer);
    dv.setBigUint64(65, sqrtX64 & ((1n << 64n) - 1n), true);
    dv.setBigUint64(73, sqrtX64 >> 64n, true);
    expect(decodeWhirlpoolSolUsd(buf)).toBeCloseTo(targetSolUsd, 4);

    expect(() => decodeWhirlpoolSolUsd(new Uint8Array(40))).toThrow();
  });

  test("medianPriceAndSpreadBps resists a single-pool outlier and requires >= 2 valid feeds", () => {
    // 2 agreeing pools + 1 flash-spoofed outlier: median remains anchored at 66.31
    const res = medianPriceAndSpreadBps([66.3, 66.31, 80.0]);
    expect(res.median).toBeCloseTo(66.31, 4);
    expect(res.spreadBps).toBeGreaterThan(2000);

    // 3 tight mainnet pools -> tight spread
    const tight = medianPriceAndSpreadBps([66.3029, 66.3043, 66.3127]);
    expect(tight.median).toBeCloseTo(66.3043, 4);
    expect(tight.spreadBps).toBeLessThan(5);

    expect(() => medianPriceAndSpreadBps([66.3])).toThrow();
  });

  test("fetchLiveToroPriceE6 reads live mainnet StakePool + 3 Orca pools directly", async () => {
    const rpc = process.env.SOLANA_RPC_URL || process.env.RPC_URL;
    if (!rpc) return;
    const conn = new Connection(rpc, "confirmed");
    const quote = await fetchLiveToroPriceE6(conn);
    expect(quote.source).toBe("onchain-3pool-median");
    expect(quote.navSol).toBeGreaterThan(2.5);
    expect(quote.solUsd).toBeGreaterThan(10);
    expect(quote.spreadBps).toBeLessThan(100);
    expect(quote.confBps).toBeGreaterThanOrEqual(5);
    expect(quote.confBps).toBeLessThanOrEqual(50);
    // Exact product consistency (never a stale hardcoded constant)
    const expectedE6 = Math.round(quote.navSol * quote.solUsd * 1_000_000);
    expect(Math.abs(Number(quote.priceE6) - expectedE6)).toBeLessThanOrEqual(2);
  });
});
