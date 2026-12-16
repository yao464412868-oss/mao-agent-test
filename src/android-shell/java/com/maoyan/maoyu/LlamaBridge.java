package com.maoyan.maoyu;

import android.content.Context;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * 端侧大模型桥：把 llama.cpp 暴露成 window.NativeLLM。
 *
 * 为什么不是 uni 的 UTS 插件？因为这个 App 是 WebView 壳（不是 5+ App 运行时），
 * uni.requireNativePlugin 在壳里根本不存在，永远返回 null。
 * 所以照 NativeCam / NativeAsr 的做法，直接 addJavascriptInterface。
 *
 * 线程模型：加载和生成都跑在独立线程，绝不占 UI 线程；
 * 结果用 evaluateJavascript 回推 window.__onLLM({...})，H5 侧用 Promise 等。
 */
public class LlamaBridge {

    private static final String TAG = "MaoLLM";

    /** APK 内 model 目录（assets/ 前缀由 AssetManager 自动省略） */
    private static final String ASSET_DIR = "models";
    /** findModel 返回这个标记＝模型在 APK 里，但还没落盘 */
    private static final String ASSET_FLAG = "@asset";

    /**
     * 推理引擎是否可用。
     * 纯台词库版安装包不带 libmaollm.so —— 那就整个端侧推理降级掉，
     * 绝不能让 loadLibrary 在这里抛 UnsatisfiedLinkError 把 App 拖崩。
     */
    static final boolean ENGINE_OK;
    static {
        boolean ok = false;
        try {
            System.loadLibrary("maollm");
            ok = true;
        } catch (Throwable e) {
            Log.w("MaoLLM", "libmaollm.so 不存在，端侧推理关闭（纯台词库版正常现象）");
        }
        ENGINE_OK = ok;
    }

    private final WebView web;
    private final Context ctx;
    private volatile boolean ready = false;
    private volatile boolean busy = false;
    /** 正在从 APK 拷模型：重入会让两个线程同时写同一个 .part */
    private volatile boolean preparing = false;

    public LlamaBridge(Context ctx, WebView web) {
        this.ctx = ctx;
        this.web = web;
    }

    /**
     * 找可用的 GGUF，返回给 JS 的三种结果：
     *   ""         —— 这台机器上既没落盘、APK 里也没内置
     *   "@asset"   —— APK 里内置了（assets/models/*.gguf），但还没拷到私有目录，
     *                 JS 得先调 prepare() 把它落到 /data，再拿真路径加载
     *   "/data/..." —— 私有目录里已经有现成的，直接加载
     *
     * 为什么要拷一份而不是直接读 assets：llama.cpp 的 mmap 是从文件偏移 0 开始映射的，
     * 而 assets 只是 APK 这个 zip 里的一段，没法原地 mmap（映射到的会是 zip 头）。
     * 所以只能一次性拷出来，之后长期离线可用。
     */
    @JavascriptInterface
    public String findModel() {
        try {
            File best = bestLocal();
            if (best != null) return best.getAbsolutePath();
            if (bundledModelAsset() != null) return ASSET_FLAG;
            return "";
        } catch (Throwable e) {
            Log.w(TAG, "findModel", e);
            return "";
        }
    }

    /**
     * 把 APK 内置的模型拷到 files/models/。已在且大小对得上就直接返回。
     * 进度用 emit({"type":"prepare","pct":..}) 回推，H5 侧显示「首次准备模型 43%」。
     * 中途被杀只留一个 .part，下次重来，不会把半个模型当完整的用。
     */
    @JavascriptInterface
    public void prepare() {
        if (preparing) { Log.w(TAG, "prepare already running"); return; }
        preparing = true;
        new Thread(new Runnable() {
            @Override public void run() {
                long t0 = System.currentTimeMillis();
                String assetPath = null;
                File out = null;
                try {
                    assetPath = bundledModelAsset();
                    if (assetPath == null) throw new IOException("APK 里没有内置模型");

                    String name = assetPath.substring(assetPath.lastIndexOf('/') + 1);
                    File dir = new File(ctx.getFilesDir(), "models");
                    if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("建目录失败: " + dir);
                    out = new File(dir, name);

                    InputStream is = ctx.getAssets().open(assetPath);
                    long total;
                    try { total = is.available(); } catch (Throwable e) { total = 0; }

                    // 已经拷过（大小一致）就不重复拷 1GB
                    if (out.isFile() && total > 0 && out.length() == total) {
                        is.close();
                        emit("{\"type\":\"prepare\",\"ok\":true,\"ms\":0,\"path\":" + q(out.getAbsolutePath()) + "}");
                        return;
                    }

                    File part = new File(dir, name + ".part");
                    FileOutputStream os = new FileOutputStream(part);
                    byte[] buf = new byte[1024 * 1024];
                    long done = 0;
                    int lastPct = -1;
                    int n;
                    while ((n = is.read(buf)) > 0) {
                        os.write(buf, 0, n);
                        done += n;
                        if (total > 0) {
                            int pct = (int) (done * 100 / total);
                            if (pct / 5 != lastPct / 5) {
                                lastPct = pct;
                                emit("{\"type\":\"prepare\",\"pct\":" + pct
                                    + ",\"mb\":" + (done / 1048576) + ",\"totalMb\":" + (total / 1048576) + "}");
                            }
                        }
                    }
                    os.flush();
                    os.close();
                    is.close();

                    if (out.isFile() && !out.delete()) throw new IOException("旧文件删不掉");
                    if (!part.renameTo(out)) throw new IOException("改名失败");
                    if (total > 0 && out.length() != total) throw new IOException("拷贝不完整");

                    long ms = System.currentTimeMillis() - t0;
                    Log.i(TAG, "prepare ok in " + ms + "ms -> " + out.getAbsolutePath());
                    emit("{\"type\":\"prepare\",\"ok\":true,\"ms\":" + ms
                        + ",\"path\":" + q(out.getAbsolutePath()) + "}");
                } catch (Throwable e) {
                    Log.e(TAG, "prepare fail", e);
                    emit("{\"type\":\"prepare\",\"ok\":false,\"error\":" + q(String.valueOf(e.getMessage())) + "}");
                } finally {
                    preparing = false;
                }
            }
        }, "llm-prepare").start();
    }

    /** 私有目录里体积最大的那个 gguf；没有返回 null */
    private File bestLocal() {
        File dir = new File(ctx.getFilesDir(), "models");
        if (!dir.isDirectory()) return null;
        File[] fs = dir.listFiles();
        if (fs == null) return null;
        File best = null;
        for (File f : fs) {
            if (!f.isFile()) continue;
            String n = f.getName().toLowerCase();
            // .part 是没拷完的半成品，绝对不能拿去加载
            if (!n.endsWith(".gguf")) continue;
            if (best == null || f.length() > best.length()) best = f;
        }
        return best;
    }

    /** APK 内置模型在 assets 里的路径（如 models/qwen2.5-1.5b-q4.gguf）；没有返回 null */
    private String bundledModelAsset() {
        try {
            String[] names = ctx.getAssets().list(ASSET_DIR);
            if (names == null) return null;
            String pick = null;
            long pickSize = -1;
            for (String n : names) {
                if (!n.toLowerCase().endsWith(".gguf")) continue;
                long sz;
                try { sz = ctx.getAssets().openFd(ASSET_DIR + "/" + n).getLength(); }
                catch (Throwable e) { sz = 0; }
                if (sz > pickSize) { pickSize = sz; pick = n; }
            }
            return pick == null ? null : ASSET_DIR + "/" + pick;
        } catch (Throwable e) {
            Log.w(TAG, "bundledModelAsset", e);
            return null;
        }
    }

    /** H5 侧轮询用：{ready, busy} */
    @JavascriptInterface
    public String status() {
        return "{\"ready\":" + ready + ",\"busy\":" + busy + "}";
    }

    @JavascriptInterface
    public void load(final String path, final int ctx, final int threads) {
        new Thread(new Runnable() {
            @Override public void run() {
                long t0 = System.currentTimeMillis();
                try {
                    boolean ok = nativeLoad(path, ctx, threads);
                    ready = ok;
                    long ms = System.currentTimeMillis() - t0;
                    Log.i(TAG, "load " + (ok ? "ok" : "fail") + " in " + ms + "ms");
                    emit("{\"type\":\"load\",\"ok\":" + ok + ",\"ms\":" + ms + "}");
                } catch (Throwable e) {
                    Log.e(TAG, "load crash", e);
                    emit("{\"type\":\"load\",\"ok\":false,\"error\":" + q(String.valueOf(e.getMessage())) + "}");
                }
            }
        }, "llm-load").start();
    }

    /**
     * 一整段 prompt 进来，一句话出去。JS 已经套好 ChatML 模板。
     * id 由 JS 生成，用来把异步结果对回发起它的那条消息。
     */
    @JavascriptInterface
    public void chat(final String id, final String prompt, final int maxTokens, final float temp) {
        if (!ready) {
            emit("{\"type\":\"error\",\"id\":" + q(id) + ",\"error\":\"model not loaded\"}");
            return;
        }
        if (busy) {
            emit("{\"type\":\"error\",\"id\":" + q(id) + ",\"error\":\"busy\"}");
            return;
        }
        busy = true;
        new Thread(new Runnable() {
            @Override public void run() {
                long t0 = System.currentTimeMillis();
                try {
                    String text = nativeChat(prompt, maxTokens, temp);
                    long ms = System.currentTimeMillis() - t0;
                    emit("{\"type\":\"done\",\"id\":" + q(id) + ",\"ms\":" + ms + ",\"text\":" + q(text) + "}");
                } catch (Throwable e) {
                    Log.e(TAG, "chat crash", e);
                    emit("{\"type\":\"error\",\"id\":" + q(id) + ",\"error\":" + q(String.valueOf(e.getMessage())) + "}");
                } finally {
                    busy = false;
                }
            }
        }, "llm-chat").start();
    }

    @JavascriptInterface
    public void release() {
        ready = false;
        try { nativeRelease(); } catch (Throwable e) { Log.w(TAG, "release", e); }
    }

    private void emit(final String json) {
        if (web == null) return;
        web.post(new Runnable() {
            @Override public void run() {
                web.evaluateJavascript("window.__onLLM && window.__onLLM(" + json + ")", null);
            }
        });
    }

    /** 最小 JSON 字符串转义：模型输出里引号换行都很常见，不转义会直接把 JS 语句打断 */
    private static String q(String s) {
        if (s == null) return "null";
        StringBuilder b = new StringBuilder(s.length() + 16);
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"':  b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                case '\b': b.append("\\b"); break;
                case '\f': b.append("\\f"); break;
                default:
                    if (c < 0x20 || c == 0x2028 || c == 0x2029) {
                        b.append(String.format("\\u%04x", (int) c));
                    } else {
                        b.append(c);
                    }
            }
        }
        b.append('"');
        return b.toString();
    }

    private native boolean nativeLoad(String path, int nCtx, int nThreads);
    private native String nativeChat(String prompt, int maxTokens, float temp);
    private native void nativeRelease();
}
