package com.maoyan.maoyu;

import android.app.Activity;
import android.os.Build;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import java.util.Locale;

/**
 * 原生朗读桥（TextToSpeech）。
 *
 * 为什么必须有这个：Android WebView 里 **没有** window.speechSynthesis ——
 * 实测 typeof window.speechSynthesis === 'undefined'。而 tts-server 是可选件
 * （用户要自己填地址），所以默认安装的包里"点气泡朗读"是一条死路：
 * 服务连不上 → 系统语音也不存在 → 静默。
 *
 * 所以把「念一句」这件事交回系统：WebView 里点一下气泡，走 TextToSpeech，
 * 有 Google TTS 就有声，没有引擎会把状态如实返回给页面，由页面决定说什么。
 *
 * 几个坑：
 *   ① addJavascriptInterface 暴露的方法跑在 JavaBridge 线程，不是主线程。
 *      TextToSpeech 必须在有 Looper 的线程创建/调用，所以一律 runOnUiThread。
 *   ② 初始化是异步的（onInit 回调），用户第一次点的时候往往还没就绪。
 *      这里把待念的句子先存下来，onInit 成功后补念 —— 不让用户"点第二下才有声"。
 *   ③ 播完要通知页面，否则波形一直转。用 evaluateJavascript 回调
 *      window.__nativeVoiceDone()，页面那边挂 Promise。
 */
public class VoiceBridge {

    private final Activity act;
    private final WebView web;

    private TextToSpeech tts;
    private volatile boolean ready = false;
    private volatile boolean failed = false;

    /** onInit 之前用户就点了：先存着，就绪后补念一次 */
    private String pendingText;
    private float pendingRate = 1f;
    private float pendingPitch = 1f;
    private String pendingLang = "zh-CN";

    private int seq = 0;

    public VoiceBridge(Activity a, WebView w) {
        this.act = a;
        this.web = w;
    }

    private void ensureInit() {
        if (tts != null) return;
        act.runOnUiThread(() -> {
            if (tts != null) return;
            tts = new TextToSpeech(act.getApplicationContext(), status -> {
                if (status == TextToSpeech.SUCCESS) {
                    ready = true;
                    try {
                        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            @Override public void onStart(String id) { }
                            @Override public void onDone(String id) { notifyPage("done"); }
                            @Override public void onError(String id) { notifyPage("error"); }
                        });
                    } catch (Throwable ignore) { }
                    String back = pendingText;
                    if (back != null) {
                        pendingText = null;
                        speakNow(back, pendingRate, pendingPitch, pendingLang);
                    }
                } else {
                    failed = true;
                    notifyPage("noengine");
                }
            });
        });
    }

    /** 通知页面：播完了 / 出错了 / 没有引擎 */
    private void notifyPage(String what) {
        try {
            web.post(() -> {
                try {
                    web.evaluateJavascript(
                        "window.__nativeVoiceDone&&window.__nativeVoiceDone('" + what + "')", null);
                } catch (Throwable ignore) { }
            });
        } catch (Throwable ignore) { }
    }

    private Locale pickLocale(String langTag) {
        String tag = langTag == null ? "" : langTag.toLowerCase(Locale.ROOT);
        // 繁体优先 zh-TW，其次 zh-HK；简体 zh-CN。系统装了哪个就用哪个，
        // 都没装就返回 null —— 由 speakNow 判断，不硬塞一个会读错音调的 locale
        if (tag.startsWith("zh-tw") || tag.startsWith("zh-hant") || tag.startsWith("zh-hk")) {
            Locale[] order = { Locale.TRADITIONAL_CHINESE, Locale.SIMPLIFIED_CHINESE, Locale.CHINESE };
            for (Locale l : order) if (ok(l)) return l;
            return null;
        }
        Locale[] order = { Locale.SIMPLIFIED_CHINESE, Locale.TRADITIONAL_CHINESE, Locale.CHINESE };
        for (Locale l : order) if (ok(l)) return l;
        return null;
    }

    private boolean ok(Locale l) {
        try {
            return tts != null && tts.isLanguageAvailable(l) >= TextToSpeech.LANG_AVAILABLE;
        } catch (Throwable e) {
            return false;
        }
    }

    private void speakNow(String text, float rate, float pitch, String langTag) {
        act.runOnUiThread(() -> {
            if (tts == null || !ready) {
                pendingText = text;
                pendingRate = rate;
                pendingPitch = pitch;
                pendingLang = langTag;
                return;
            }
            try {
                Locale loc = pickLocale(langTag);
                if (loc == null) {
                    notifyPage("nolanguage");
                    return;
                }
                tts.setLanguage(loc);
                tts.setSpeechRate(clamp(rate, 0.5f, 2.0f));
                tts.setPitch(clamp(pitch, 0.5f, 2.0f));
                String id = "u" + (++seq);
                if (Build.VERSION.SDK_INT >= 21) {
                    tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
                } else {
                    tts.speak(text, TextToSpeech.QUEUE_FLUSH, null);
                }
            } catch (Throwable e) {
                notifyPage("error");
            }
        });
    }

    private static float clamp(float v, float lo, float hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    /** 'ready' / 'init' / 'noengine' */
    @JavascriptInterface
    public String state() {
        if (failed) return "noengine";
        if (ready) return "ready";
        ensureInit();
        return "init";
    }

    /** 返回 'ok' / 'init' / 'noengine' / 'nolanguage' / 'error' */
    @JavascriptInterface
    public String speak(String text, float rate, float pitch, String langTag) {
        if (text == null || text.trim().isEmpty()) return "error";
        if (failed) return "noengine";
        ensureInit();
        if (!ready) {
            pendingText = text;
            pendingRate = rate;
            pendingPitch = pitch;
            pendingLang = langTag;
            return "init";
        }
        speakNow(text, rate, pitch, langTag);
        return "ok";
    }

    @JavascriptInterface
    public String stop() {
        act.runOnUiThread(() -> {
            pendingText = null;
            try { if (tts != null) tts.stop(); } catch (Throwable ignore) { }
        });
        return "ok";
    }

    /** 调试用：当前引擎与可用中文语言，出问题时能一眼看出是"没引擎"还是"没中文" */
    @JavascriptInterface
    public String info() {
        StringBuilder sb = new StringBuilder();
        sb.append("engine=").append(tts != null ? "yes" : "no");
        sb.append(";ready=").append(ready);
        sb.append(";failed=").append(failed);
        try {
            if (tts != null) {
                sb.append(";cn=").append(ok(Locale.SIMPLIFIED_CHINESE));
                sb.append(";tw=").append(ok(Locale.TRADITIONAL_CHINESE));
            }
        } catch (Throwable ignore) { }
        return sb.toString();
    }

    /** 页面销毁时释放，避免引擎泄漏 */
    public void release() {
        try {
            if (tts != null) { tts.stop(); tts.shutdown(); }
        } catch (Throwable ignore) { }
        tts = null;
        ready = false;
    }
}
