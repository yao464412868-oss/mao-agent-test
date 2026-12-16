#!/usr/bin/env bash
# 在 GitHub Actions 的 Ubuntu runner 上构建猫语手记测试 APK
# 执行目录是 app_dir（src/app-new），所以用 GITHUB_WORKSPACE 绝对定位
set -euo pipefail
ROOT="$GITHUB_WORKSPACE"
echo "=== 构建猫语手记 H5 ==="
cd "$ROOT/src/app-new"
npm ci --no-audit --no-fund || npm install --no-audit --no-fund
npm run build:h5
echo "=== 打 Android 测试 APK ==="
cd "$ROOT/src/android-shell"
SKIP_SO=1 NO_MODEL=1 bash "$ROOT/src/android-shell/build-apk.sh"
ls -lh "$ROOT/src/android-shell/out/mao-app-test.apk"
