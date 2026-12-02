#!/usr/bin/env bash
set -euo pipefail

# BlenderVaults — SBF Program Build Script (Anchor v2 =2.0.0-rc.4)
# ALWAYS pins --tools-version v1.57 (rustc 1.95.0-sbpf) to satisfy Anchor v2 MSRV.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

TOOLS_VERSION="v1.57"
PROGRAMS=(
  "blender-venue:blender_venue"
  "blender-binary:blender_binary"
  "blender-vaults:blender_vaults"
)

echo "================================================================"
echo " BlenderVaults — Building Anchor v2 SBF Programs (--tools-version ${TOOLS_VERSION})"
echo "================================================================"

if ! command -v cargo-build-sbf >/dev/null 2>&1; then
  echo "ERROR: cargo-build-sbf not found on PATH. Install Solana CLI >= 3.1.10." >&2
  exit 1
fi

TOTAL_BYTES=0
WARNINGS_FOUND=0

for entry in "${PROGRAMS[@]}"; do
  dir_name="${entry%%:*}"
  so_name="${entry##*:}"
  manifest="programs/${dir_name}/Cargo.toml"

  if [[ ! -f "$manifest" ]]; then
    echo "ERROR: Missing manifest ${manifest}" >&2
    exit 1
  fi

  echo ""
  echo "---> Building ${so_name} (${manifest})..."
  TMP_LOG="$(mktemp)"
  set +e
  cargo build-sbf \
    --tools-version "${TOOLS_VERSION}" \
    --manifest-path "${manifest}" \
    2>&1 | tee "$TMP_LOG"
  BUILD_STATUS="${PIPESTATUS[0]}"
  set -e

  if [[ "$BUILD_STATUS" -ne 0 ]]; then
    rm -f "$TMP_LOG"
    echo "ERROR: cargo build-sbf failed for ${so_name} (exit ${BUILD_STATUS})" >&2
    exit "$BUILD_STATUS"
  fi

  # Check for compiler warnings inside our workspace crates
  if grep -E "^warning:.*programs/${dir_name}|^warning:.*crates/blender-math" "$TMP_LOG" >/dev/null 2>&1 \
     || grep -E "^warning: \`(${so_name}|blender-math|${dir_name})\`" "$TMP_LOG" >/dev/null 2>&1; then
    echo "ERROR: Compiler warnings detected in ${so_name}!" >&2
    WARNINGS_FOUND=1
  fi
  rm -f "$TMP_LOG"

  SO_PATH="target/deploy/${so_name}.so"
  if [[ ! -f "$SO_PATH" ]]; then
    echo "ERROR: Expected SBF artifact not found at ${SO_PATH}" >&2
    exit 1
  fi

  SIZE_BYTES="$(wc -c < "$SO_PATH" | tr -d '[:space:]')"
  SHA256="$(shasum -a 256 "$SO_PATH" | awk '{print $1}')"
  TOTAL_BYTES=$((TOTAL_BYTES + SIZE_BYTES))
  printf "     [OK] %-28s %8d bytes  sha256:%s\n" "${SO_PATH}" "${SIZE_BYTES}" "${SHA256}"
done

echo ""
echo "----------------------------------------------------------------"
printf " Total SBF deploy footprint (3 Anchor v2 programs): %d bytes\n" "${TOTAL_BYTES}"
echo "----------------------------------------------------------------"

if [[ "$WARNINGS_FOUND" -ne 0 ]]; then
  echo "FAIL: Zero-warning SBF build policy violated." >&2
  exit 1
fi

echo "PASS: All 3 Anchor v2 SBF programs compiled with 0 errors and 0 warnings."
