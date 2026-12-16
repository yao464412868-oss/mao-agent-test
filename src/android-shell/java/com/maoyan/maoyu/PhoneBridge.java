package com.maoyan.maoyu;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;

/**
 * 一键拨打医院电话。
 *
 * 为什么用 ACTION_DIAL 而不是 ACTION_CALL：
 *   ACTION_CALL 会直接拨出去，需要 CALL_PHONE 权限（运行时授权，审核也要解释）；
 *   ACTION_DIAL 只是把号码填进系统拨号盘，用户按一下绿键才真的拨。
 *   对「照着就诊记录拨个电话问问」这个场景，DIAL 更合适 —— 零权限、可撤回、
 *   用户还能看清号码是不是对。少一个敏感权限，上架就少一处解释。
 *
 * 号码清洗：用户手输的号码常带空格、横线、括号（"010-1234 5678"），
 *   系统拨号盘认不全，这里只留数字和开头的 +。
 *
 * 返回 "ok" / ""，前端据此提示，不假装成功。
 */
public class PhoneBridge {

    private final Activity act;

    public PhoneBridge(Activity a) { this.act = a; }

    @android.webkit.JavascriptInterface
    public String dial(String raw) {
        try {
            String num = clean(raw);
            if (num.isEmpty()) return "";
            Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + num));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(i);
            return "ok";
        } catch (Throwable t) {
            return "";
        }
    }

    /** 只留数字和开头的 +，其余（空格、横线、括号、分机号）全去掉 */
    private String clean(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        // 去掉分机号部分，拨号盘不认 "转 802"
        int cut = s.indexOf('转');
        if (cut > 0) s = s.substring(0, cut);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') sb.append(c);
            else if (c == '+' && sb.length() == 0) sb.append(c);
        }
        // 太短的号码基本是误触，不拨
        if (sb.length() < 5) return "";
        return sb.toString();
    }
}
