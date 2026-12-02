#!/usr/bin/env bash
set -euo pipefail

# BlenderVaults — Master 8-Gate Verification Pipeline (docs/architecture.md §10)
# Exits 0 ONLY when ALL 8 gates pass with 0 errors, 0 warnings, 0 sorry, 0 PII leaks.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

PASS_COUNT=0
TOTAL_GATES=8

run_gate() {
  local num="$1"
  local title="$2"
  shift 2
  echo ""
  echo "################################################################"
  echo " GATE ${num}/${TOTAL_GATES}: ${title}"
  echo "################################################################"
  "$@"
  PASS_COUNT=$((PASS_COUNT + 1))
  echo ">>> GATE ${num}/${TOTAL_GATES} PASSED: ${title}"
}

run_ts_packages_gate() {
  local runner=""
  if command -v bun >/dev/null 2>&1; then
    runner="bun"
  elif command -v pnpm >/dev/null 2>&1; then
    runner="pnpm"
  else
    runner="npm"
  fi

  for pkg in packages/sdk packages/keeper packages/actions; do
    if [[ ! -f "${pkg}/package.json" ]]; then
      echo "ERROR: Missing ${pkg}/package.json" >&2
      exit 1
    fi
    echo ""
    echo "---> Checking ${pkg} (runner: ${runner})..."
    pushd "${pkg}" >/dev/null
    if [[ ! -d node_modules ]]; then
      if [[ "$runner" == "bun" ]]; then
        bun install
      elif [[ "$runner" == "pnpm" ]]; then
        pnpm install --frozen-lockfile || pnpm install
      else
        npm install
      fi
    fi
    # TypeScript strict check
    if [[ -x node_modules/.bin/tsc ]]; then
      ./node_modules/.bin/tsc --noEmit
    elif [[ "$runner" == "bun" ]]; then
      bunx tsc --noEmit
    else
      npx tsc --noEmit
    fi
    # Package tests
    if node -e 'const p = require("./package.json"); process.exit(p.scripts && p.scripts.test ? 0 : 1)'; then
      if [[ "$runner" == "bun" ]]; then
        bun run test
      elif [[ "$runner" == "pnpm" ]]; then
        pnpm test
      else
        npm test
      fi
    else
      echo "ERROR: No test script found in ${pkg}/package.json" >&2
      exit 1
    fi
    popd >/dev/null
  done
}

run_frontend_gate() {
  if [[ ! -f "app/package.json" ]]; then
    echo "ERROR: Missing app/package.json" >&2
    exit 1
  fi

  echo "---> Verifying proof-manifest.json sync..."
  diff -q formal/artifacts/proof-manifest.json app/src/generated/proof-manifest.json

  pushd app >/dev/null
  if [[ ! -d node_modules ]]; then
    if command -v bun >/dev/null 2>&1; then
      bun install
    elif command -v pnpm >/dev/null 2>&1; then
      pnpm install
    else
      npm install
    fi
  fi

  echo "---> Running app production build (tsc -b && vite build)..."
  if command -v bun >/dev/null 2>&1; then
    bun run build
  elif command -v pnpm >/dev/null 2>&1; then
    pnpm run build
  else
    npm run build
  fi

  if [[ ! -s dist/index.html ]]; then
    echo "ERROR: app/dist/index.html missing after build!" >&2
    exit 1
  fi
  echo "     [OK] app/dist built cleanly ($(du -sh dist | awk '{print $1}'))."
  popd >/dev/null
}

run_litesvm_e2e_gate() {
  cargo test --manifest-path tests/Cargo.toml \
    --test e2e_cash_and_carry \
    --test e2e_delta_neutral_lp \
    --test e2e_binary_markets \
    --test lean_kernel_litesvm \
    --test lean_vector_parity \
    -- --nocapture
}

run_security_gate() {
  cargo test --manifest-path tests/Cargo.toml \
    --test security_regressions \
    -- --nocapture
}

# Gate 1: SBF Build Gate
run_gate 1 "SBF Build Gate (Anchor v2 --tools-version v1.57)" \
  bash ./scripts/build-all.sh

# Gate 2: Pure Math + Property Test Gate
run_gate 2 "Pure Math + Property & Lean Vector Parity Gate (crates/blender-math)" \
  cargo test -p blender-math

# Gate 3: LiteSVM 0.18 Multi-Program E2E Gate
run_gate 3 "LiteSVM 0.18 Multi-Program E2E + Certified Lean-SVM Kernel Gate" \
  run_litesvm_e2e_gate

# Gate 4: Adversarial Security Regression Gate
run_gate 4 "Adversarial Security Regression Gate (mango-blender + SPL binary + No-Rug)" \
  run_security_gate

# Gate 5: Lean 4 & Lean-SVM Formal Gate
run_gate 5 "Lean 4.36.0 + aeyakovenko/lean-svm Formal Gate (38/38 theorems, 0 sorry)" \
  bash ./scripts/verify-formal.sh

# Gate 6: TypeScript SDK, Keeper & Actions Gate
run_gate 6 "TypeScript SDK, Keeper & Actions Gate" \
  run_ts_packages_gate

# Gate 7: Frontend Build & Manifest Sync Gate
run_gate 7 "Frontend Production Build & Manifest Sync Gate" \
  run_frontend_gate

# Gate 8: Strict ANON OpSec Gate
run_gate 8 "Strict ANON OpSec & PII Lint Gate" \
  bash ./scripts/check-anon-pii.sh

echo ""
echo "================================================================"
echo " ALL ${PASS_COUNT}/${TOTAL_GATES} VERIFICATION GATES PASSED (EXIT 0)"
echo "================================================================"
