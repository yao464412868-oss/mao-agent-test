package com.maoyan.maoyu;

import java.util.Locale;

/**
 * 用户可见的目录名 / 备份文件名（导出 PDF、相册、备份目录共用）。
 *
 * 繁体系统下用「貓語手記」，简体下用「猫语手记」：之前写死简体，
 * 繁体用户导出病历看到 Download/猫语手记，与 App 名「貓語手記」、隐私政策
 * 写的「檔案/貓語手記/」都不一致（复验 major）。
 */
final class Brand {
    private Brand() { }

    static boolean isHant() {
        try {
            Locale l = Locale.getDefault();
            if (l == null || !"zh".equals(l.getLanguage())) return false;
            String tag = l.toLanguageTag();
            if (tag != null && tag.contains("Hant")) return true;
            String c = l.getCountry();
            return "TW".equalsIgnoreCase(c) || "HK".equalsIgnoreCase(c) || "MO".equalsIgnoreCase(c);
        } catch (Throwable t) {
            return false;
        }
    }

    /** 目录名：繁體系統 → 貓語手記，其余 → 猫语手记 */
    static String dir() {
        return isHant() ? "貓語手記" : "猫语手记";
    }
}
