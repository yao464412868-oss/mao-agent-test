package com.maoyan.maoyu;

import android.annotation.SuppressLint;
import android.content.Context;
import android.webkit.JavascriptInterface;

import java.util.Locale;

/**
 * 把 Android 系统语言传给 WebView 里的 H5。
 *
 * 为什么需要这个桥：
 *   Android WebView 的 navigator.language / navigator.languages 是 WebView 自己维护的，
 *   不会跟随系统 locale。实测系统切成 zh-TW 后，WebView 里拿到的仍是 ["zh-CN","en-US"]，
 *   于是 H5 的 guessFromSystem() 误判为简体。
 *
 *   Chrome --lang=zh-TW 的浏览器测试通过，但那不等于真机 WebView 环境——这个坑只有装机才暴露。
 *
 * 前端在 guessFromSystem() 里把 getSystemLocale() 作为第一候选读取。
 */
public class LocaleBridge {
    private final Context ctx;

    public LocaleBridge(Context ctx) {
        this.ctx = ctx;
    }

    @SuppressLint("DefaultLocale")
    @JavascriptInterface
    public String getSystemLocale() {
        try {
            // Configuration 的 locale 是系统当前设置；API 24+ 用 getLocales().get(0)
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.N) {
                Locale l = ctx.getResources().getConfiguration().getLocales().get(0);
                return tag(l);
            }
            return tag(ctx.getResources().getConfiguration().locale);
        } catch (Throwable t) {
            return "";
        }
    }

    private static String tag(Locale l) {
        if (l == null) return "";
        String lang = l.getLanguage();
        if (lang == null || lang.isEmpty()) return "";
        // script 必须带上：系统设成 zh-Hant（无地区码）时 getCountry() 为空，
        // 旧写法只拼 language-region 会返回裸 "zh"，繁体信息丢失 →
        // H5 guessFromSystem() 判成简体，17 台真机里 3 台繁体设备报「首次启动仍简体」。
        String script = "";
        if (android.os.Build.VERSION.SDK_INT >= 21) {
            try {
                script = l.getScript();
            } catch (Throwable ignored) {
                /* 个别 ROM 不支持，退回 language-region */
            }
        }
        String region = l.getCountry();
        StringBuilder sb = new StringBuilder(lang);
        if (script != null && !script.isEmpty()) sb.append('-').append(script);
        if (region != null && !region.isEmpty()) sb.append('-').append(region);
        return sb.toString();
    }
}
