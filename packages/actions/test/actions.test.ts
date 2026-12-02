import { describe, expect, test } from "bun:test";
import { Keypair, Transaction } from "@solana/web3.js";
import type {
  ActionGetResponse,
  ActionPostResponse,
  ActionsJson,
} from "@solana/actions";
import {
  BINARY_IX_DISCRIM,
  BLENDER_BINARY_PROGRAM_ID,
  BLENDER_VAULTS_PROGRAM_ID,
  PREDICT_DISCRIMINATORS,
  PREDICT_PM_AMM_PROGRAM_ID,
  toHex,
  VAULTS_IX_DISCRIM,
} from "@blender-vaults/sdk";
import {
  BLENDER_ACTION_VERSION,
  BLENDER_BLOCKCHAIN_ID,
  createActionsServer,
  dispatchActionRequest,
  type ActionsRuntimeConfig,
} from "../src/server.js";

const TEST_CONFIG: ActionsRuntimeConfig = {
  rpcUrl: "http://127.0.0.1:8899",
  baseUrl: "http://127.0.0.1:3001",
  iconUrl: "http://127.0.0.1:3001/icon.svg",
  recentBlockhashOverride: "11111111111111111111111111111111",
};

describe("@blender-vaults/actions — Solana Blinks v2.2 Spec & CORS", () => {
  test("GET /actions.json & OPTIONS preflight return valid spec v2.2 CORS headers", async () => {
    const opt = await dispatchActionRequest({
      method: "OPTIONS",
      url: "/api/actions/deposit",
      config: TEST_CONFIG,
    });
    expect(opt.status).toBe(204);
    expect(opt.headers["Access-Control-Allow-Origin"]).toBe("*");
    expect(opt.headers["X-Action-Version"]).toBe(BLENDER_ACTION_VERSION);
    expect(opt.headers["X-Blockchain-Ids"]).toBe(BLENDER_BLOCKCHAIN_ID);

    const res = await dispatchActionRequest({
      method: "GET",
      url: "/actions.json",
      config: TEST_CONFIG,
    });
    expect(res.status).toBe(200);
    const json = JSON.parse(res.body) as ActionsJson;
    expect(json.rules.length).toBeGreaterThanOrEqual(4);
    expect(json.rules.some((r) => r.apiPath === "/api/actions/deposit")).toBe(true);
    expect(json.rules.some((r) => r.apiPath === "/api/actions/short")).toBe(true);
    expect(json.rules.some((r) => r.apiPath === "/api/actions/long")).toBe(true);
    expect(json.rules.some((r) => r.apiPath === "/api/actions/hedge")).toBe(true);
  });

  test("GET metadata endpoints for deposit, short, long, and hedge return valid ActionGetResponse", async () => {
    for (const path of [
      "/api/actions/deposit",
      "/api/actions/short",
      "/api/actions/long",
      "/api/actions/hedge",
    ]) {
      const res = await dispatchActionRequest({
        method: "GET",
        url: path,
        config: TEST_CONFIG,
      });
      expect(res.status).toBe(200);
      expect(res.headers["Access-Control-Allow-Origin"]).toBe("*");
      const body = JSON.parse(res.body) as ActionGetResponse;
      expect(body.type).toBe("action");
      expect(body.title.length).toBeGreaterThan(5);
      expect(body.label.length).toBeGreaterThan(3);
      expect(body.links?.actions.length).toBeGreaterThanOrEqual(3);
    }
  });

  test("POST /api/actions/deposit serializes valid permissionless deposit tx for ANY mint pair", async () => {
    const signer = Keypair.generate().publicKey;
    const anyBaseMint = Keypair.generate().publicKey;
    const anyQuoteMint = Keypair.generate().publicKey;

    const res = await dispatchActionRequest({
      method: "POST",
      url: `/api/actions/deposit?amount=125&vaultId=7&baseMint=${anyBaseMint.toBase58()}&quoteMint=${anyQuoteMint.toBase58()}`,
      bodyText: JSON.stringify({ account: signer.toBase58() }),
      config: TEST_CONFIG,
    });
    expect(res.status).toBe(200);
    const payload = JSON.parse(res.body) as ActionPostResponse;
    expect(payload.type).toBe("transaction");

    const tx = Transaction.from(Buffer.from(payload.transaction, "base64"));
    expect(tx.feePayer?.equals(signer)).toBe(true);
    expect(tx.instructions.length).toBe(1);
    const ix = tx.instructions[0]!;
    expect(ix.programId.equals(BLENDER_VAULTS_PROGRAM_ID)).toBe(true);
    expect(ix.data[0]).toBe(VAULTS_IX_DISCRIM.deposit);
    expect(ix.keys[5]!.pubkey.equals(anyQuoteMint)).toBe(true);
  });

  test("POST /api/actions/short & /api/actions/long serialize valid bSHORT-Lx and bLONG-Lx txs", async () => {
    const signer = Keypair.generate().publicKey;
    const anyBaseMint = Keypair.generate().publicKey;
    const anyQuoteMint = Keypair.generate().publicKey;

    const shortRes = await dispatchActionRequest({
      method: "POST",
      url: `/api/actions/short?amount=50&poolId=3&baseMint=${anyBaseMint.toBase58()}&quoteMint=${anyQuoteMint.toBase58()}`,
      bodyText: JSON.stringify({ account: signer.toBase58() }),
      config: TEST_CONFIG,
    });
    expect(shortRes.status).toBe(200);
    const shortTx = Transaction.from(
      Buffer.from((JSON.parse(shortRes.body) as ActionPostResponse).transaction, "base64"),
    );
    expect(shortTx.instructions[0]!.programId.equals(BLENDER_VAULTS_PROGRAM_ID)).toBe(true);
    expect(shortTx.instructions[0]!.data[0]).toBe(VAULTS_IX_DISCRIM.mintShortReceipt);

    const longRes = await dispatchActionRequest({
      method: "POST",
      url: `/api/actions/long?amount=75&poolId=4&baseMint=${anyBaseMint.toBase58()}&quoteMint=${anyQuoteMint.toBase58()}`,
      bodyText: JSON.stringify({ account: signer.toBase58() }),
      config: TEST_CONFIG,
    });
    expect(longRes.status).toBe(200);
    const longTx = Transaction.from(
      Buffer.from((JSON.parse(longRes.body) as ActionPostResponse).transaction, "base64"),
    );
    expect(longTx.instructions[0]!.programId.equals(BLENDER_VAULTS_PROGRAM_ID)).toBe(true);
    expect(longTx.instructions[0]!.data[0]).toBe(VAULTS_IX_DISCRIM.mintLongReceipt);
  });

  test("POST /api/actions/hedge routes cleanly to BOTH blender_binary AND $PREDICT pm-AMM", async () => {
    const signer = Keypair.generate().publicKey;
    const anyCollateral = Keypair.generate().publicKey;

    // 1. Default route: blender_binary buy_outcome_amm (FUNDING_NEG -> buyPass=false)
    const binRes = await dispatchActionRequest({
      method: "POST",
      url: `/api/actions/hedge?side=FUNDING_NEG&amount=25&marketId=101&collateralMint=${anyCollateral.toBase58()}`,
      bodyText: JSON.stringify({ account: signer.toBase58() }),
      config: TEST_CONFIG,
    });
    expect(binRes.status).toBe(200);
    const binTx = Transaction.from(
      Buffer.from((JSON.parse(binRes.body) as ActionPostResponse).transaction, "base64"),
    );
    expect(binTx.instructions[0]!.programId.equals(BLENDER_BINARY_PROGRAM_ID)).toBe(true);
    expect(binTx.instructions[0]!.data[0]).toBe(BINARY_IX_DISCRIM.buyOutcomeAmm);
    expect(binTx.instructions[0]!.data[9]).toBe(0); // buyPass = false (FUNDING_NEG)

    // 2. Direct $PREDICT pm-AMM route (EvWE8L... buy_outcome_tokens)
    const predictRes = await dispatchActionRequest({
      method: "POST",
      url: `/api/actions/hedge?venue=predict&side=OUT_OF_RANGE&amount=40&marketId=202`,
      bodyText: JSON.stringify({ account: signer.toBase58() }),
      config: TEST_CONFIG,
    });
    expect(predictRes.status).toBe(200);
    const predictTx = Transaction.from(
      Buffer.from((JSON.parse(predictRes.body) as ActionPostResponse).transaction, "base64"),
    );
    expect(predictTx.instructions[0]!.programId.equals(PREDICT_PM_AMM_PROGRAM_ID)).toBe(true);
    expect(toHex(predictTx.instructions[0]!.data.subarray(0, 8))).toBe(
      toHex(PREDICT_DISCRIMINATORS.buy_outcome_tokens),
    );
  });

  test("rejects malformed signer/amount inputs cleanly and serves over real HTTP", async () => {
    const badAcc = await dispatchActionRequest({
      method: "POST",
      url: "/api/actions/deposit?amount=10",
      bodyText: JSON.stringify({ account: "not-a-pubkey" }),
      config: TEST_CONFIG,
    });
    expect(badAcc.status).toBe(400);

    const badAmt = await dispatchActionRequest({
      method: "POST",
      url: "/api/actions/deposit?amount=-5",
      bodyText: JSON.stringify({ account: Keypair.generate().publicKey.toBase58() }),
      config: TEST_CONFIG,
    });
    expect(badAmt.status).toBe(400);

    // Live ephemeral HTTP server smoke check
    const server = createActionsServer(TEST_CONFIG);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("unexpected server addr");
    try {
      const resp = await fetch(`http://127.0.0.1:${addr.port}/actions.json`);
      expect(resp.status).toBe(200);
      expect(resp.headers.get("access-control-allow-origin")).toBe("*");
      expect(resp.headers.get("x-action-version")).toBe(BLENDER_ACTION_VERSION);
    } finally {
      server.close();
    }
  });
});
