#!/usr/bin/env bash
# 在 GitHub Actions 的 Ubuntu runner 上构建猫语手记测试 APK
# 由 workflow 的 android_build 参数调用，产物路径 android-shell/out/mao-app-test.apk
set -euo pipefail
ROOT="$GITHUB_WORKSPACE"
echo "=== 构建猫语手记 H5 ==="
cd "$ROOT/src/app-new"
npm ci --no-audit --no-fund || npm install --no-audit --no-fund
npm run build:h5
echo "=== 打 Android 测试 APK（不含内置模型 + 不含原生 .so）==="
cd "$ROOT/src/android-shell"
SKIP_SO=1 NO_MODEL=1 bash "$ROOT/ci/build-apk-linux.sh"
ls -lh out/mao-app-test.apk
