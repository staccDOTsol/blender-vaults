#!/usr/bin/env bash
set -euo pipefail

# BlenderVaults - Reproducible Mainnet Demo & $PREDICT pm-AMM Traction Runner
# Supports OrbitFlare / Helius / Solana Mainnet RPC via environment variables.
# NEVER hardcodes private keys or personal paths.
#
# Usage:
#   ./scripts/mainnet-demo.sh --dry-run          # Verify RPC, PDAs, and mainnet init plan (no spend)
#   SOLANA_KEYPAIR=/path/to/wallet.json ./scripts/mainnet-demo.sh --live
#
# Environment variables (optional):
#   RPC_PROVIDER=orbitflare|helius|mainnet|localnet  (default: mainnet)
#   ORBITFLARE_RPC_URL=...
#   HELIUS_API_KEY=...
#   SOLANA_RPC_URL=...                               (explicit override)
#   SOLANA_KEYPAIR=~/.config/solana/id.json          (only required for --live)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

MODE="dry-run"
for arg in "$@"; do
  case "$arg" in
    --dry-run) MODE="dry-run" ;;
    --live) MODE="live" ;;
    -h|--help)
      sed -n '3,16p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg (expected --dry-run or --live)" >&2
      exit 1
      ;;
  esac
done

RPC_PROVIDER="${RPC_PROVIDER:-mainnet}"
if [[ -z "${SOLANA_RPC_URL:-}" ]]; then
  case "$RPC_PROVIDER" in
    orbitflare)
      SOLANA_RPC_URL="${ORBITFLARE_RPC_URL:-https://mainnet.orbitflare.com}"
      ;;
    helius)
      if [[ -n "${HELIUS_API_KEY:-}" ]]; then
        SOLANA_RPC_URL="https://mainnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}"
      else
        SOLANA_RPC_URL="https://api.mainnet-beta.solana.com"
      fi
      ;;
    localnet)
      SOLANA_RPC_URL="http://127.0.0.1:8899"
      ;;
    *)
      SOLANA_RPC_URL="https://api.mainnet-beta.solana.com"
      ;;
  esac
fi

PREDICT_PM_AMM_PROGRAM="EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV"
MAINNET_USDG="2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH"

echo "================================================================"
echo " BlenderVaults - Mainnet Demo & \$PREDICT pm-AMM Traction Runner"
echo " Mode:        ${MODE}"
echo " RPC Provider:${RPC_PROVIDER}"
echo " Endpoint:    ${SOLANA_RPC_URL%%\?*}"
echo " \$PREDICT:   ${PREDICT_PM_AMM_PROGRAM}"
echo " Mainnet USDG:${MAINNET_USDG}"
echo "================================================================"

if [[ ! -d "packages/keeper" ]]; then
  echo "ERROR: packages/keeper not found." >&2
  exit 1
fi

export SOLANA_RPC_URL
export RPC_PROVIDER

SEEDER_SCRIPT="packages/keeper/src/mainnet-seeder.ts"
if [[ ! -f "$SEEDER_SCRIPT" ]]; then
  echo "ERROR: Could not locate ${SEEDER_SCRIPT}." >&2
  exit 1
fi

if [[ "$MODE" == "live" ]]; then
  KEYPAIR_PATH="${SOLANA_KEYPAIR:-${HOME}/.config/solana/id.json}"
  if [[ ! -f "$KEYPAIR_PATH" ]]; then
    echo "ERROR: --live requires a funded mainnet keypair at SOLANA_KEYPAIR=${KEYPAIR_PATH}" >&2
    exit 1
  fi
  export SOLANA_KEYPAIR="$KEYPAIR_PATH"
  export KEEPER_KEYPAIR_PATH="${KEEPER_KEYPAIR_PATH:-$KEYPAIR_PATH}"
fi

echo "---> Running keeper/seeder (${SEEDER_SCRIPT}) in --${MODE} mode..."
if command -v bun >/dev/null 2>&1; then
  bun run "$SEEDER_SCRIPT" "--${MODE}"
else
  npx tsx "$SEEDER_SCRIPT" "--${MODE}"
fi

echo "PASS: Mainnet demo runner (${MODE}) completed."
