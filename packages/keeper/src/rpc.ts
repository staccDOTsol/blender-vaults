import { readFileSync } from "node:fs";
import { Connection, Keypair, type Commitment } from "@solana/web3.js";

// ============================================================================
// Multi-RPC Switcher (OrbitFlare / Helius / Devnet / Localnet / Custom)
// Zero hardcoded private keys or personal paths!
// ============================================================================

export type RpcProviderKind =
  | "orbitflare"
  | "helius"
  | "devnet"
  | "localnet"
  | "custom";

export interface RpcEndpointConfig {
  provider: RpcProviderKind;
  httpUrl: string;
  wsUrl?: string;
  commitment: Commitment;
  clusterLabel: string;
}

export function resolveRpcConfig(
  env: Record<string, string | undefined> = process.env,
): RpcEndpointConfig {
  const providerRaw = (env.BLENDER_RPC_PROVIDER ?? "devnet").toLowerCase();
  const commitment = (env.SOLANA_COMMITMENT as Commitment | undefined) ?? "confirmed";

  if (providerRaw === "orbitflare") {
    const apiKey = env.ORBITFLARE_API_KEY;
    const httpUrl =
      env.ORBITFLARE_RPC_URL ??
      (apiKey
        ? `https://devnet.orbitflare.com/?api_key=${apiKey}`
        : "https://api.devnet.solana.com");
    const wsUrl =
      env.ORBITFLARE_WS_URL ??
      (apiKey ? `wss://devnet.orbitflare.com/?api_key=${apiKey}` : undefined);
    return {
      provider: "orbitflare",
      httpUrl,
      wsUrl,
      commitment,
      clusterLabel: "orbitflare-staked",
    };
  }

  if (providerRaw === "helius") {
    const apiKey = env.HELIUS_API_KEY;
    const network = (env.HELIUS_NETWORK ?? "devnet").toLowerCase();
    const host =
      network === "mainnet"
        ? "mainnet.helius-rpc.com"
        : "devnet.helius-rpc.com";
    const httpUrl =
      env.HELIUS_RPC_URL ??
      (apiKey ? `https://${host}/?api-key=${apiKey}` : "https://api.devnet.solana.com");
    const wsUrl =
      env.HELIUS_WS_URL ??
      (apiKey ? `wss://${host}/?api-key=${apiKey}` : undefined);
    return {
      provider: "helius",
      httpUrl,
      wsUrl,
      commitment,
      clusterLabel: `helius-${network}`,
    };
  }

  if (providerRaw === "localnet") {
    return {
      provider: "localnet",
      httpUrl: env.SOLANA_RPC_URL ?? "http://127.0.0.1:8899",
      wsUrl: env.SOLANA_WS_URL ?? "ws://127.0.0.1:8900",
      commitment,
      clusterLabel: "localnet",
    };
  }

  if (providerRaw === "custom" && env.SOLANA_RPC_URL) {
    return {
      provider: "custom",
      httpUrl: env.SOLANA_RPC_URL,
      wsUrl: env.SOLANA_WS_URL,
      commitment,
      clusterLabel: "custom",
    };
  }

  return {
    provider: "devnet",
    httpUrl: env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com",
    wsUrl: env.SOLANA_WS_URL ?? "wss://api.devnet.solana.com",
    commitment,
    clusterLabel: "devnet",
  };
}

export function createRpcConnection(
  config: RpcEndpointConfig = resolveRpcConfig(),
): Connection {
  return new Connection(config.httpUrl, {
    commitment: config.commitment,
    wsEndpoint: config.wsUrl,
  });
}

/**
 * Loads keeper keypair ONLY from explicit env vars (`KEEPER_KEYPAIR_JSON` or `KEEPER_KEYPAIR_PATH`).
 * In dry-run mode without env credentials, returns a fresh ephemeral throwaway Keypair.
 */
export function loadKeeperKeypair(
  dryRun: boolean,
  env: Record<string, string | undefined> = process.env,
): { keypair: Keypair; isEphemeral: boolean } {
  if (env.KEEPER_KEYPAIR_JSON) {
    const parsed = JSON.parse(env.KEEPER_KEYPAIR_JSON) as number[];
    return {
      keypair: Keypair.fromSecretKey(Uint8Array.from(parsed)),
      isEphemeral: false,
    };
  }

  if (env.KEEPER_KEYPAIR_PATH) {
    const raw = readFileSync(env.KEEPER_KEYPAIR_PATH, "utf8");
    const parsed = JSON.parse(raw) as number[];
    return {
      keypair: Keypair.fromSecretKey(Uint8Array.from(parsed)),
      isEphemeral: false,
    };
  }

  if (dryRun) {
    return { keypair: Keypair.generate(), isEphemeral: true };
  }

  throw new Error(
    "Live execution requires KEEPER_KEYPAIR_PATH or KEEPER_KEYPAIR_JSON (never hardcode private keys).",
  );
}

export async function probeRpcHealth(connection: Connection): Promise<{
  slot: number;
  blockTime: number | null;
  latencyMs: number;
}> {
  const start = Date.now();
  const slot = await connection.getSlot();
  const blockTime = await connection.getBlockTime(slot).catch(() => null);
  return {
    slot,
    blockTime,
    latencyMs: Date.now() - start,
  };
}
