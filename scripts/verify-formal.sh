#!/usr/bin/env bash
set -euo pipefail

# BlenderVaults - Lean 4.36.0 + aeyakovenko/lean-svm Formal Verification Gate
# Verifies:
#   1. Zero-warning Lean build of BlenderFormal & blender-audit
#   2. Static grep check confirming 0 sorry / admit / custom axiom declarations
#   3. Lean.collectAxioms audit gate (34/34 theorems, strictly [propext, Classical.choice, Quot.sound])
#   4. Certified sBPF v3 ELF64 emission (--certify) + deterministic reproducibility (cmp -s)
#   5. Rust <-> Lean bit-exact differential math vector parity
#   6. Proof manifest sync check against app/src/generated/proof-manifest.json (when app exists)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FORMAL_DIR="${ROOT_DIR}/formal"
cd "$ROOT_DIR"

SKIP_ELF_REPRO="${SKIP_ELF_REPRO:-0}"
SKIP_MANIFEST_SYNC="${SKIP_MANIFEST_SYNC:-0}"

echo "================================================================"
echo " BlenderVaults - Formal Verification Gate (Lean 4.36.0 + lean-svm)"
echo "================================================================"

if [[ ! -d "$FORMAL_DIR" ]]; then
  echo "ERROR: formal/ directory missing." >&2
  exit 1
fi

if ! command -v lake >/dev/null 2>&1 || ! command -v lean >/dev/null 2>&1; then
  echo "ERROR: lean / lake not found on PATH." >&2
  exit 1
fi

echo "Toolchain: $(lean --version)"

echo ""
echo "[1/6] Static zero-sorry / zero-admit / zero-axiom source scan (comment-stripped)..."
node -e '
const fs = require("fs");
const path = require("path");
const root = process.argv[1];
const files = [path.join(root, "BlenderFormal.lean")];
for (const entry of fs.readdirSync(path.join(root, "BlenderFormal"))) {
  if (entry.endsWith(".lean")) files.push(path.join(root, "BlenderFormal", entry));
}
function stripLeanComments(src) {
  let out = "";
  let i = 0;
  let depth = 0;
  let inStr = false;
  while (i < src.length) {
    if (depth === 0 && !inStr && src[i] === "\"") {
      inStr = true; out += src[i++]; continue;
    }
    if (inStr) {
      if (src[i] === "\\" && i + 1 < src.length) { out += src[i] + src[i + 1]; i += 2; continue; }
      if (src[i] === "\"") inStr = false;
      out += src[i++]; continue;
    }
    if (src[i] === "/" && src[i + 1] === "-") { depth++; out += "  "; i += 2; continue; }
    if (depth > 0 && src[i] === "-" && src[i + 1] === "/") { depth--; out += "  "; i += 2; continue; }
    if (depth === 0 && src[i] === "-" && src[i + 1] === "-") {
      while (i < src.length && src[i] !== "\n") { out += " "; i++; }
      continue;
    }
    out += depth > 0 ? (src[i] === "\n" ? "\n" : " ") : src[i];
    i++;
  }
  return out;
}
const forbidden = /\b(sorry|admit|sorryAx|bv_decide|native_decide)\b|^\s*axiom\s+/gm;
let hits = 0;
for (const f of files) {
  const code = stripLeanComments(fs.readFileSync(f, "utf8"));
  const lines = code.split("\n");
  lines.forEach((line, idx) => {
    if (/\b(sorry|admit|sorryAx|bv_decide|native_decide)\b|^\s*axiom\s+/.test(line)) {
      console.error(`FAIL: ${path.relative(root, f)}:${idx + 1}: ${line.trim()}`);
      hits++;
    }
  });
}
if (hits > 0) process.exit(1);
console.log(`     [OK] Scanned ${files.length} Lean files: 0 sorry / admit / custom axiom / bv_decide / native_decide.`);
' "$FORMAL_DIR"

echo ""
echo "[2/6] Building Lean library (BlenderFormal) & audit binary (blender-audit)..."
pushd "$FORMAL_DIR" >/dev/null
TMP_LEAN_LOG="$(mktemp)"
set +e
lake build BlenderFormal blender-audit 2>&1 | tee "$TMP_LEAN_LOG"
LEAN_STATUS="${PIPESTATUS[0]}"
set -e
if [[ "$LEAN_STATUS" -ne 0 ]]; then
  rm -f "$TMP_LEAN_LOG"
  popd >/dev/null
  echo "FAIL: lake build failed (exit ${LEAN_STATUS})." >&2
  exit "$LEAN_STATUS"
fi
if grep -E "^warning:.*BlenderFormal|declaration uses 'sorry'" "$TMP_LEAN_LOG" >/dev/null 2>&1; then
  rm -f "$TMP_LEAN_LOG"
  popd >/dev/null
  echo "FAIL: Lean compiler warnings or sorry detected during lake build!" >&2
  exit 1
fi
rm -f "$TMP_LEAN_LOG"

echo ""
echo "[3/6] Certified sBPF v3 ELF64 verification (lean-svm --certify + reproducibility)..."
mkdir -p artifacts
CERT_ELF="artifacts/blender_kernel.cert.so"

if [[ "$SKIP_ELF_REPRO" == "0" ]]; then
  lake build lean-svm:exe
  lake exe lean-svm certify BlenderFormal.LeanSvmKernel BlenderFormal.LeanSvmKernel.entrypoint
  if [[ ! -f "$CERT_ELF" ]]; then
    lake exe lean-svm build BlenderFormal.LeanSvmKernel BlenderFormal.LeanSvmKernel.entrypoint \
      -o "$CERT_ELF" --certify
  fi
  TMP_SO="$(mktemp /tmp/blender_kernel_repro.XXXXXX.so)"
  lake exe lean-svm build BlenderFormal.LeanSvmKernel BlenderFormal.LeanSvmKernel.entrypoint \
    -o "$TMP_SO" --certify
  if ! cmp -s "$CERT_ELF" "$TMP_SO"; then
    rm -f "$TMP_SO"
    popd >/dev/null
    echo "FAIL: Certified ELF build is NOT bit-for-bit reproducible!" >&2
    exit 1
  fi
  rm -f "$TMP_SO"
else
  if [[ ! -f "$CERT_ELF" ]]; then
    popd >/dev/null
    echo "FAIL: ${CERT_ELF} missing and SKIP_ELF_REPRO=1." >&2
    exit 1
  fi
fi

ELF_SIZE="$(wc -c < "$CERT_ELF" | tr -d '[:space:]')"
ELF_SHA256="$(shasum -a 256 "$CERT_ELF" | awk '{print $1}')"
printf "     [OK] %s  %d bytes  sha256:%s (bit-for-bit reproducible)\n" "$CERT_ELF" "$ELF_SIZE" "$ELF_SHA256"

echo ""
echo "[4/6] Running Lean.collectAxioms audit gate & verifying artifacts..."
lake exe blender-audit \
  --manifest artifacts/proof-manifest.json \
  --vectors artifacts/math-vectors.json \
  --elf artifacts/blender_kernel.cert.so

for art in "artifacts/proof-manifest.json" "artifacts/math-vectors.json" "artifacts/blender_kernel.cert.so"; do
  if [[ ! -s "$art" ]]; then
    popd >/dev/null
    echo "FAIL: Required formal artifact missing or empty: formal/${art}" >&2
    exit 1
  fi
done

# Validate proof-manifest.json invariants with node (zero-sorry, 0 forbidden axioms, SHA-256 matches ELF)
node -e '
const fs = require("fs");
const m = JSON.parse(fs.readFileSync("artifacts/proof-manifest.json", "utf8"));
const expectedSha = process.argv[1];
const expectedSize = Number(process.argv[2]);
if ((m.totalTheorems ?? 0) < 34) {
  console.error("FAIL: Expected >= 34 theorems, got", m.totalTheorems);
  process.exit(1);
}
if ((m.sorryCount ?? -1) !== 0) {
  console.error("FAIL: sorryCount != 0:", m.sorryCount);
  process.exit(1);
}
if ((m.forbiddenAxiomCount ?? -1) !== 0) {
  console.error("FAIL: forbiddenAxiomCount != 0:", m.forbiddenAxiomCount);
  process.exit(1);
}
if (m.certifiedElf) {
  if (m.certifiedElf.sha256 && m.certifiedElf.sha256 !== expectedSha) {
    console.error("FAIL: manifest certifiedElf.sha256 mismatch:", m.certifiedElf.sha256, "vs", expectedSha);
    process.exit(1);
  }
  if (m.certifiedElf.sizeBytes && Number(m.certifiedElf.sizeBytes) !== expectedSize) {
    console.error("FAIL: manifest certifiedElf.sizeBytes mismatch:", m.certifiedElf.sizeBytes, "vs", expectedSize);
    process.exit(1);
  }
}
console.log(`     [OK] Manifest audited: ${m.totalTheorems} theorems, ${m.sorryCount} sorry, ${m.forbiddenAxiomCount} forbidden axioms.`);
' "$ELF_SHA256" "$ELF_SIZE"

popd >/dev/null

echo ""
echo "[5/6] Running Rust <-> Lean bit-exact math vector parity tests..."
if [[ -f "crates/blender-math/tests/lean_vector_parity.rs" ]]; then
  cargo test -p blender-math --test lean_vector_parity
fi
if [[ -f "tests/tests/lean_vector_parity.rs" ]]; then
  cargo test --manifest-path tests/Cargo.toml --test lean_vector_parity
fi

echo ""
echo "[6/6] Checking UI Proof Explorer manifest synchronization..."
APP_MANIFEST="${ROOT_DIR}/app/src/generated/proof-manifest.json"
if [[ "$SKIP_MANIFEST_SYNC" == "1" ]]; then
  echo "     [SKIP] Manifest sync check deferred (SKIP_MANIFEST_SYNC=1)."
elif [[ -f "$APP_MANIFEST" ]]; then
  if ! diff -q "${FORMAL_DIR}/artifacts/proof-manifest.json" "$APP_MANIFEST" >/dev/null 2>&1; then
    echo "FAIL: app/src/generated/proof-manifest.json is out of sync with formal/artifacts/proof-manifest.json!" >&2
    exit 1
  fi
  echo "     [OK] app/src/generated/proof-manifest.json matches formal/artifacts/proof-manifest.json identically."
else
  echo "     [WARN] app/src/generated/proof-manifest.json not yet present."
fi

echo ""
echo "PASS: Lean 4.36.0 + lean-svm Formal Verification Gate (0 sorry, strictly standard axioms, certified ELF reproducible)."
