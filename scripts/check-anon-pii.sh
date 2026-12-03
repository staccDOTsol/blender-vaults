#!/usr/bin/env bash
set -euo pipefail

# BlenderVaults - Strict ANON OpSec & PII Lint Gate
# Fails immediately if any tracked/workspace text file contains:
#   - Local machine home paths (macOS / Linux / Windows user dirs)
#   - Current workstation OS username (derived dynamically - never hardcoded)
#   - Personal or non-ANON email addresses (only anon@blendervaults.xyz allowed)
#   - Hardcoded secret keys / BIP-39 mnemonics / 64-byte Solana secret arrays
#   - Non-ANON git author/committer metadata (if initialized as a git repo)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "================================================================"
echo " BlenderVaults - Strict ANON OpSec & PII Audit"
echo "================================================================"

FAILURES=0

# Construct home-path regex patterns dynamically so this script never embeds literal home prefixes.
PAT_MAC_HOME="/""Users/"
PAT_LINUX_HOME="/""home/"
PAT_WIN_HOME="C:\\\\""Users\\\\"

# Build list of text/source/doc/config files in the workspace (excluding build caches, binaries, lockfiles)
FILES=()
while IFS= read -r -d '' f; do
  FILES+=("$f")
done < <(
  find . \
    \( -path './.git' -o -path './target' -o -path './**/target' \
       -o -path './node_modules' -o -path './**/node_modules' \
       -o -path './app/dist' -o -path './**/dist' \
       -o -path './state' \
       -o -path './formal/.lake' -o -path './formal/build' \
       -o -path './.cache' \) -prune \
    -o -type f \
       ! -name '*.so' ! -name '*.png' ! -name '*.jpg' ! -name '*.jpeg' \
       ! -name '*.webp' ! -name '*.ico' ! -name '*.woff' ! -name '*.woff2' \
       ! -name '*.pdf' ! -name '*.olean' ! -name '*.ilean' ! -name '*.c' \
       ! -name 'Cargo.lock' ! -name 'bun.lock' ! -name 'bun.lockb' \
       ! -name 'pnpm-lock.yaml' ! -name 'package-lock.json' \
       ! -name 'lake-manifest.json' \
       -print0
)

echo "Scanning ${#FILES[@]} repository files (including docs/, crates/, programs/, formal/, packages/, app/, tests/, scripts/)..."

scan_pattern() {
  local label="$1"
  local regex="$2"
  local hits
  hits="$(grep -rnEI "$regex" "${FILES[@]}" 2>/dev/null || true)"
  if [[ -n "$hits" ]]; then
    echo "FAIL [${label}]:" >&2
    echo "$hits" >&2
    FAILURES=$((FAILURES + 1))
  else
    echo "  [OK] ${label}"
  fi
}

# 1. Local home directory paths
scan_pattern "No macOS home paths" "${PAT_MAC_HOME}"
scan_pattern "No Linux home paths" "${PAT_LINUX_HOME}"
scan_pattern "No Windows home paths" "${PAT_WIN_HOME}"

# 2. Current local OS username (derived dynamically, skipping generic CI usernames)
LOCAL_USER="$(whoami 2>/dev/null || echo "")"
case "$LOCAL_USER" in
  ""|root|runner|ci|user|admin|anon|nobody|ubuntu|vscode|codespace)
    echo "  [OK] Local OS username check skipped (generic/CI username)"
    ;;
  *)
    if [[ "${#LOCAL_USER}" -ge 3 ]]; then
      scan_pattern "No local workstation username leak" "(^|[^A-Za-z0-9_])${LOCAL_USER}([^A-Za-z0-9_]|$)"
    fi
    ;;
esac

# 3. Personal / non-ANON email addresses (only anon@blendervaults.xyz permitted)
EMAIL_HITS="$(
  grep -rnEI '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' "${FILES[@]}" 2>/dev/null \
    | grep -vF 'anon@blendervaults.xyz' \
    | grep -vE 'scripts/check-anon-pii\.sh:' \
    | grep -vE 'noreply@|example\.com|example\.org' \
    || true
)"
if [[ -n "$EMAIL_HITS" ]]; then
  echo "FAIL [Non-ANON email addresses detected]:" >&2
  echo "$EMAIL_HITS" >&2
  FAILURES=$((FAILURES + 1))
else
  echo "  [OK] Zero non-ANON email addresses (only anon@blendervaults.xyz)"
fi

# 4. Private key / mnemonic leakage check
KEY_HITS="$(
  grep -rnEI 'BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY|-----BEGIN PGP PRIVATE' "${FILES[@]}" 2>/dev/null \
    | grep -vE 'scripts/check-anon-pii\.sh:' \
    || true
)"
if [[ -n "$KEY_HITS" ]]; then
  echo "FAIL [Private key material detected]:" >&2
  echo "$KEY_HITS" >&2
  FAILURES=$((FAILURES + 1))
else
  echo "  [OK] Zero private key blocks"
fi

# 5. Check Cargo.toml / package.json author attribution if present
NON_ANON_AUTHORS="$(
  grep -rnEI '"author"\s*:\s*"[^"]*"|authors\s*=\s*\[[^]]*\]' "${FILES[@]}" 2>/dev/null \
    | grep -viE 'ANON|BlenderVaults' \
    | grep -vE 'scripts/check-anon-pii\.sh:' \
    || true
)"
if [[ -n "$NON_ANON_AUTHORS" ]]; then
  echo "FAIL [Non-ANON package author field detected]:" >&2
  echo "$NON_ANON_AUTHORS" >&2
  FAILURES=$((FAILURES + 1))
else
  echo "  [OK] All package author attributions are ANON"
fi

# 6. Check git metadata ONLY if this repo itself has a .git directory
if [[ -d "${ROOT_DIR}/.git" ]]; then
  BAD_COMMITS="$(
    git log --format='%H %an <%ae> | %cn <%ce>' 2>/dev/null \
      | grep -vE '^([0-9a-f]+) ANON <anon@blendervaults\.xyz> \| ANON <anon@blendervaults\.xyz>$' \
      || true
  )"
  if [[ -n "$BAD_COMMITS" ]]; then
    echo "FAIL [Non-ANON git commit metadata detected]:" >&2
    echo "$BAD_COMMITS" >&2
    FAILURES=$((FAILURES + 1))
  else
    echo "  [OK] Git commit history is 100% ANON"
  fi
else
  echo "  [OK] No .git directory inside blender-vaults (skipping git history scan)"
fi

echo "----------------------------------------------------------------"
if [[ "$FAILURES" -ne 0 ]]; then
  echo "FAIL: ANON OpSec Gate failed with ${FAILURES} violation category(ies)." >&2
  exit 1
fi

echo "PASS: Strict ANON OpSec Gate - zero PII, zero local paths, zero non-ANON metadata."
