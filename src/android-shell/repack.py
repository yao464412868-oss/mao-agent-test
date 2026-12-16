#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
把 assets/ 与 classes.dex 以正确的正斜杠路径写进 APK。

为什么需要这一步：aapt2 在 Windows 上把 assets 条目名写成 `assets/www\\assets\\x.js`，
而 Android 的 AssetManager 只认 `/`，装到手机上会「文件找不到」直接白屏。
所以这里绕开 `aapt2 link -A`，自己把 assets 写进 zip。
"""
import os
import sys
import zipfile

APK = sys.argv[1]
ASSETS = sys.argv[2]
DEX = sys.argv[3] if len(sys.argv) > 3 else ''
LIBS = sys.argv[4] if len(sys.argv) > 4 else ''
# 端侧模型：直接把 .gguf 写进 assets/models/，App 装好就自带。
# 传空串则跳过（做轻量包时用）。
MODEL = sys.argv[5] if len(sys.argv) > 5 else ''

# build-apk.sh 带着 MSYS_NO_PATHCONV=1 跑，传来的可能是 Git Bash 风格
# 的 /d/AI xxx/...，Python 在 Windows 上不认这个前缀，先转成 D:/AI xxx/...
def norm_path(p):
    if len(p) > 2 and p[0] == '/' and p[1].isalpha() and p[2] == '/':
        return p[1].upper() + ':' + p[2:]
    return p

MODEL = norm_path(MODEL)

COMPRESS_EXT = ('.js', '.css', '.html', '.json', '.svg', '.wav', '.mp3', '.txt')

files = []
for root, _dirs, names in os.walk(ASSETS):
    for n in names:
        full = os.path.join(root, n)
        rel = os.path.relpath(full, ASSETS).replace('\\', '/')
        files.append((full, 'assets/' + rel))
files.sort()

with zipfile.ZipFile(APK, 'a', zipfile.ZIP_DEFLATED) as z:
    existing = set(z.namelist())
    added = 0
    for full, arc in files:
        if arc in existing:
            continue
        # 用 ZIP_STORED 存二进制资源、deflate 存文本，避免重复压缩已压缩内容
        method = zipfile.ZIP_DEFLATED if arc.lower().endswith(COMPRESS_EXT) else zipfile.ZIP_STORED
        z.write(full, arc, compress_type=method)
        added += 1
    if DEX and 'classes.dex' not in existing:
        z.write(DEX, 'classes.dex', compress_type=zipfile.ZIP_DEFLATED)
        added += 1

    # 原生库：必须 ZIP_STORED（不压缩）+ zipalign -p 页对齐，
    # 否则 targetSdk>=23 的 extractNativeLibs=false 会让 dlopen 直接失败。
    if LIBS and os.path.isdir(LIBS):
        lib_count = 0
        for abi in sorted(os.listdir(LIBS)):
            d = os.path.join(LIBS, abi)
            if not os.path.isdir(d):
                continue
            for n in sorted(os.listdir(d)):
                if not n.endswith('.so'):
                    continue
                arc = 'lib/%s/%s' % (abi, n)
                if arc in existing:
                    continue
                z.write(os.path.join(d, n), arc, compress_type=zipfile.ZIP_STORED)
                lib_count += 1
        added += lib_count

    # 内置模型：必须 ZIP_STORED。gguf 是量化权重，deflate 只能省 3~5%，
    # 却让首次落盘多花一倍 CPU；不压缩的副作用是 ZIP 里能直接顺序读，拷贝更快。
    if MODEL:
        if not os.path.isfile(MODEL):
            print('!! 模型文件不存在，跳过: %s' % MODEL)
        else:
            arc = 'assets/models/' + os.path.basename(MODEL)
            if arc in existing:
                print('   模型已在包里，跳过: %s' % arc)
            else:
                size_mb = os.path.getsize(MODEL) / 1048576.0
                print('   写入内置模型 %s -> %s (%.0f MB, 不压缩)' % (os.path.basename(MODEL), arc, size_mb))
                z.write(MODEL, arc, compress_type=zipfile.ZIP_STORED)
                added += 1

print('assets+dex+so 写入 %d 个条目' % added)
