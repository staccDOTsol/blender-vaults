#!/usr/bin/env bash
# Publishes surebets-sdk and surebets-cli to npm in one command, from the repository root:
#   scripts/publish-surebets-npm.sh            # after `npm login` (or a token in ~/.npmrc)
#   DRY_RUN=1 scripts/publish-surebets-npm.sh  # everything except the upload
#   NPM_OTP=123456 scripts/publish-surebets-npm.sh   # accounts with 2FA on publish
# Installs, typechecks, tests and builds both packages first; skips a version already on npm.
set -euo pipefail
cd "$(dirname "$0")/.."

for p in surebets-sdk surebets-cli; do
  echo "== $p: install, typecheck, test, build"
  (cd "packages/$p" && npm ci && npm run typecheck && npm test && npm run build)
done

flags=(--access public --ignore-scripts)
if [ -n "${DRY_RUN:-}" ]; then flags+=(--dry-run); fi
if [ -n "${NPM_OTP:-}" ]; then flags+=("--otp=$NPM_OTP"); fi

for p in surebets-sdk surebets-cli; do
  v=$(node -p "require('./packages/$p/package.json').version")
  if [ -z "${DRY_RUN:-}" ] && npm view "$p@$v" version >/dev/null 2>&1; then
    echo "== $p@$v is already on npm, skipping"
    continue
  fi
  echo "== publishing $p@$v"
  (cd "packages/$p" && npm publish "${flags[@]}")
done
