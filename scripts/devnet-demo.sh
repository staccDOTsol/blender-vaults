#!/usr/bin/env bash
set -euo pipefail

# BlenderVaults — Reproducible Devnet Demo & $PREDICT pm-AMM Traction Seeder
# Supports OrbitFlare / Helius / Solana Public Devnet RPC via environment variables.
# NEVER hardcodes private keys or personal paths.
#
# Usage:
#   ./scripts/devnet-demo.sh --dry-run          # Verify RPC, PDAs, and $PREDICT pm-AMM simulation (no spend)
#   SOLANA_KEYPAIR=/path/to/anon.json ./scripts/devnet-demo.sh --live
#
# Environment variables (optional):
#   RPC_PROVIDER=orbitflare|helius|devnet|localnet   (default: devnet)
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

RPC_PROVIDER="${RPC_PROVIDER:-devnet}"
if [[ -z "${SOLANA_RPC_URL:-}" ]]; then
  case "$RPC_PROVIDER" in
    orbitflare)
      SOLANA_RPC_URL="${ORBITFLARE_RPC_URL:-https://devnet.orbitflare.com}"
      ;;
    helius)
      if [[ -n "${HELIUS_API_KEY:-}" ]]; then
        SOLANA_RPC_URL="https://devnet.helius-rpc.com/?api-key=${HELIUS_API_KEY}"
      else
        SOLANA_RPC_URL="https://api.devnet.solana.com"
      fi
      ;;
    localnet)
      SOLANA_RPC_URL="http://127.0.0.1:8899"
      ;;
    *)
      SOLANA_RPC_URL="https://api.devnet.solana.com"
      ;;
  esac
fi

PREDICT_PM_AMM_PROGRAM="EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV"
PREDICT_DEVNET_USDG="4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7"

echo "================================================================"
echo " BlenderVaults — Devnet Demo & \$PREDICT pm-AMM Traction Runner"
echo " Mode:        ${MODE}"
echo " RPC Provider:${RPC_PROVIDER}"
echo " Endpoint:    ${SOLANA_RPC_URL%%\?*}"
echo " \$PREDICT:   ${PREDICT_PM_AMM_PROGRAM}"
echo " Devnet USDG: ${PREDICT_DEVNET_USDG}"
echo "================================================================"

if [[ ! -d "packages/keeper" ]]; then
  echo "ERROR: packages/keeper not found." >&2
  exit 1
fi

export SOLANA_RPC_URL
export RPC_PROVIDER

# Locate keeper seeder entrypoint
SEEDER_SCRIPT=""
for candidate in \
  "packages/keeper/src/devnet-seeder.ts" \
  "packages/keeper/src/seeder.ts" \
  "packages/keeper/src/index.ts"; do
  if [[ -f "$candidate" ]]; then
    SEEDER_SCRIPT="$candidate"
    break
  fi
done

if [[ -z "$SEEDER_SCRIPT" ]]; then
  echo "ERROR: Could not locate keeper seeder script under packages/keeper/src/." >&2
  exit 1
fi

if [[ "$MODE" == "live" ]]; then
  KEYPAIR_PATH="${SOLANA_KEYPAIR:-${HOME}/.config/solana/id.json}"
  if [[ ! -f "$KEYPAIR_PATH" ]]; then
    echo "ERROR: --live requires a funded devnet keypair at SOLANA_KEYPAIR=${KEYPAIR_PATH}" >&2
    exit 1
  fi
  export SOLANA_KEYPAIR="$KEYPAIR_PATH"
  export KEEPER_KEYPAIR_PATH="${KEEPER_KEYPAIR_PATH:-$KEYPAIR_PATH}"
  echo "---> Verifying devnet deployment artifacts..."
  bash ./scripts/build-all.sh
fi

echo "---> Running keeper/seeder (${SEEDER_SCRIPT}) in --${MODE} mode..."
if command -v bun >/dev/null 2>&1; then
  bun run "$SEEDER_SCRIPT" "--${MODE}"
else
  npx tsx "$SEEDER_SCRIPT" "--${MODE}"
fi

echo "PASS: Devnet demo runner (${MODE}) completed."
