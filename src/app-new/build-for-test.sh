#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd ../.. && pwd)"
echo "ROOT=$ROOT"
cd "$ROOT/src/app-new"
npm ci --no-audit --no-fund || npm install --no-audit --no-fund
npm run build:h5
cd "$ROOT/src/android-shell"
SKIP_SO=1 NO_MODEL=1 bash "$ROOT/ci/build-apk-linux.sh"
