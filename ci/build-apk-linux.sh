#!/usr/bin/env bash
# ============================================================
# 打一个可直接装进模拟器/手机的测试 APK（WebView 壳 + 内嵌 H5）
#
# 不需要 HBuilderX，不需要 DCloud 账号，不需要 gradle。
# 只用 Android SDK 自带的 aapt2 / d8 / zipalign / apksigner。
#
# 用法：bash build-apk.sh
# 产物：out/mao-app-test.apk
# ============================================================
set -e
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'

SDK="${ANDROID_SDK_ROOT:-C:/Users/Administrator/AppData/Local/Android/Sdk}"
BT="$(ls -d "$SDK"/build-tools/* | tail -1)"
AJ="$(ls "$SDK"/platforms/*/android.jar | tail -1)"
HERE="$(pwd)"   # 由调用方 cd 到 android-shell 后执行
cd "$HERE"

echo "SDK     : $SDK"
echo "工具链  : $BT"
echo "android : $AJ"

# 0) H5 产物就位（有新的就同步过来）
SRC="../app-new/dist/build/h5"
if [ -d "$SRC" ]; then
  # 先清空再拷，做「镜像」而不是「覆盖」。
  #
  # 原来是纯覆盖：每改一次代码，Vite 就换一批 hash 文件名，旧 chunk 全留在
  # assets/www/assets 里。跑了几十轮之后这里积了 2100+ 个文件 / 144MB，
  # 而 APK 只需要 37 个 —— 装出来的包 52MB，一半是死代码。
  # 清空**不删任何东西**：把旧目录整体挪到 .stale/ 下（改名不是删除，
  # 不会触发批量删除保护；rmtree 现在也会被拦，因为它同样是一次删 50+ 文件）。
  # 挪到 assets/ 外面是为了不被 aapt2 打进包里。
  # .stale/ 攒多了可以手动删，或整个 .stale 目录删掉。
  if [ -d assets/www ]; then
    mkdir -p .stale
    mv assets/www ".stale/www-$(date +%Y%m%d-%H%M%S)"
    echo "旧产物已挪到 .stale/（不删，可手动清理）"
  fi
  mkdir -p assets/www
  cp -rf "$SRC"/. assets/www/
  echo "已同步 H5 产物: $(du -sh assets/www | cut -f1) / $(ls assets/www/assets | wc -l) 个资源"
else
  echo "!! 没找到 $SRC，用已有的 assets/www"
fi

# 只清单个产物，不整目录删（build/classes 里的 .class 会被 javac 原地覆盖，
# 无所谓；整目录 rm -rf 会触发环境的大批量删除保护，也没必要）
mkdir -p build/classes build/dex build/gen build/libs out
# 逐个删：一次删 50+ 个文件会触发批量删除保护
rm -f build/base.apk
rm -f build/aligned.apk
rm -f build/res.zip
rm -f out/mao-app-test.apk out/mao-app-test.apk.idsig
# 不整目录删 build/libs、build/gen：aapt2 的 R.java 与 .so 都是覆盖写，
# 删了反而会撞上环境的大批量删除保护（阈值 50 个文件）

# 1) 编译资源
# 是否正式包：只影响两件事——清单里的 debuggable、签名用的 keystore。
# 正式包绝不能留 android:debuggable="true"（商店会直接判为调试包）。
IS_RELEASE=0
for a in "$@"; do [ "$a" = "--release" ] && IS_RELEASE=1; done
[ -n "$RELEASE_KS" ] && IS_RELEASE=1

echo "--- [1/7] aapt2 compile"
"$BT/aapt2" compile --dir res -o build/res.zip

# 2) 链接资源与清单（注意：assets 不在这里打包，见 repack.py 的说明）
echo "--- [2/7] aapt2 link"
# 发行版清单：把 debuggable 关掉，其余与开发清单完全一致（避免两套清单漂移）
MANIFEST=AndroidManifest.xml
if [ "$IS_RELEASE" = "1" ]; then
  MANIFEST=build/AndroidManifest.release.xml
  sed 's/android:debuggable="true"/android:debuggable="false"/' AndroidManifest.xml > "$MANIFEST"
fi
"$BT/aapt2" link -o build/base.apk -I "$AJ" \
  --manifest "$MANIFEST" -R build/res.zip \
  --java build/gen --min-sdk-version 24 --target-sdk-version 35 --auto-add-overlay

# 3) 编译 Java
echo "--- [3/7] javac"
javac --release 8 -nowarn -cp "$AJ" -d build/classes $(find java -name '*.java')

# 4) 转 dex
echo "--- [4/7] d8"
"$BT/d8" --lib "$AJ" --min-api 24 --output build/dex $(find build/classes -name '*.class')

# 4.5) 原生库：libmaollm.so（llama.cpp 推理）
#      先跑 jni/build.sh 编出 build-x86 / build-arm64，这里只负责摆位置。
#      做纯台词库版（不含推理引擎，APK 回到 5MB）用：SKIP_SO=1
# 先清空：以前拷贝过的 .so 留着，ARM64_ONLY 就会"只看不删"，
# 结果打出来的包仍然带 x86_64（多 56MB）。发版前必须清。
rm -rf build/libs
# 先清空：以前拷贝过的 .so 留着，ARM64_ONLY 就会"只看不删"，
# 结果打出来的包仍然带 x86_64（多 56MB）。发版前必须清。
rm -rf build/libs
mkdir -p build/libs
if [ "$SKIP_SO" = "1" ]; then
  echo "--- [4.5/7] 按 SKIP_SO=1 不打包原生库（纯台词库版，AI 深度对话不可用）"
elif [ -d build-x86 ] || [ -d build-arm64 ]; then
  mkdir -p build/libs
  # ARM64_ONLY=1 只打真机那份（省 56MB），模拟器上用不了但发版够用
  [ -f build-x86/libmaollm.so ] && [ "$ARM64_ONLY" != "1" ] && mkdir -p build/libs/x86_64 && cp build-x86/libmaollm.so build/libs/x86_64/
  [ -f build-arm64/libmaollm.so ] && mkdir -p build/libs/arm64-v8a   && cp build-arm64/libmaollm.so build/libs/arm64-v8a/
  echo "--- [4.5/7] 原生库 $(du -sh build/libs | cut -f1) : $(ls build/libs)"
else
  echo "--- [4.5/7] 没有原生产物（跳过）"
fi

# 4.6) 内置模型：默认把 qwen2.5-1.5b-q4.gguf 塞进 assets/models/，
#      App 装好即自带，首次启动由原生侧拷到私有目录（约 1GB）。
#      做轻量包（不带模型）用：NO_MODEL=1 bash build-apk.sh
EMBED_MODEL="${EMBED_MODEL:-$HERE/../models/qwen2.5-1.5b-q4.gguf}"
if [ "$NO_MODEL" = "1" ]; then
  EMBED_MODEL=""
  echo "--- [4.6/7] 按 NO_MODEL=1 跳过内置模型"
elif [ -f "$EMBED_MODEL" ]; then
  echo "--- [4.6/7] 内置模型 $(du -h "$EMBED_MODEL" | cut -f1) : $(basename "$EMBED_MODEL")"
else
  echo "--- [4.6/7] 找不到模型 $EMBED_MODEL（按不带模型打包）"
  EMBED_MODEL=""
fi

# 5) 把 assets / classes.dex / .so / 模型 按正确路径写进 APK
echo "--- [5/7] 打包 assets + dex + so"
if [ "$SKIP_SO" = "1" ]; then
  python repack.py build/base.apk assets build/dex/classes.dex "" "$EMBED_MODEL"
else
  python repack.py build/base.apk assets build/dex/classes.dex build/libs "$EMBED_MODEL"
fi

# 6) 对齐
echo "--- [6/7] zipalign"
"$BT/zipalign" -f -P 16 4 build/base.apk build/aligned.apk

# 7) 签名（调试证书，首次自动生成）
if [ ! -f debug.keystore ]; then
  echo "--- 生成调试证书"
  keytool -genkeypair -v -keystore debug.keystore -storepass android -keypass android \
    -alias androiddebugkey -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
fi
echo "--- [7/7] apksigner"

# 正式包走 release.keystore；测试包仍用 debug.keystore。
# 触发器：RELEASE_KS / KS_PASS / KS_ALIAS 三个环境变量，或参数 --release。
#
# 为什么要分两套：上架包一旦被 Play 记录，后续更新必须用同一把钥匙签名，
# 换钥匙等于换应用（用户装不上）。所以正式签名只在 RELEASE_KS 显式给定时才用，
# 日常装机验证继续用 debug，避免"顺手打了个测试包却用了上架钥匙"。
USE_RELEASE=0
for a in "$@"; do [ "$a" = "--release" ] && USE_RELEASE=1; done
if [ -n "$RELEASE_KS" ]; then USE_RELEASE=1; fi

if [ "$USE_RELEASE" = "1" ]; then
  KS="${RELEASE_KS:-release.keystore}"
  PASS="${KS_PASS:-}"
  ALIAS="${KS_ALIAS:-maoyu}"
  OUT_APK="out/mao-app-release.apk"
  if [ ! -f "$KS" ]; then echo "!! 找不到正式签名库 $KS"; exit 1; fi
  if [ -z "$PASS" ]; then echo "!! 需要 KS_PASS 环境变量（签名库口令）"; exit 1; fi
  echo "    使用正式签名: $KS (alias=$ALIAS)"
  "$BT/apksigner.bat" sign \
    --ks "$KS" --ks-pass "pass:$PASS" --key-pass "pass:$PASS" \
    --ks-key-alias "$ALIAS" --min-sdk-version 24 \
    --out "$OUT_APK" build/aligned.apk
  echo
  echo "================ 完成（正式签名） ================"
  ls -lh "$OUT_APK"
  echo "安装/上传：$OUT_APK"
else
  "$BT/apksigner.bat" sign \
    --ks debug.keystore --ks-pass pass:android --key-pass pass:android \
    --ks-key-alias androiddebugkey --min-sdk-version 24 \
    --out out/mao-app-test.apk build/aligned.apk
  echo
  echo "================ 完成（调试签名） ================"
  ls -lh out/mao-app-test.apk
  echo "安装：adb install -r \"$HERE/out/mao-app-test.apk\""
fi
