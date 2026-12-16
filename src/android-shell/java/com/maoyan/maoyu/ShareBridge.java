package com.maoyan.maoyu;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;

/**
 * 分享图片给医生 / 发给朋友。
 *
 * 为什么必须走原生：
 *   这套壳是自建 WebView（不是 uni 的 plus 运行时），navigator.share 在
 *   http://app.local 下不可用，uni.share 也不存在。用户要"把摘要发给医生"，
 *   只有调系统分享面板（微信 / QQ / 邮件）这一条真路。
 *
 * 为什么接收的是 content:// URI 而不是 dataURL：
 *   Android 7+ 直接传 file:// 会抛 FileUriExposedException；项目没有 gradle
 *   依赖，用不了 androidx 的 FileProvider。所以流程是：
 *     先 NativeSave.savePng() 写进相册（它返回 MediaStore 的 content:// URI），
 *     再把这个 URI 交给系统分享面板 —— 不需要 FileProvider，也不用写缓存。
 *   副作用是相册里会留一份，但用户本来就要存给医生看，正好。
 *
 * 返回 "ok" 表示分享面板已拉起，空串表示失败（前端据此提示，不假装成功）。
 */
public class ShareBridge {

    private final Activity act;

    public ShareBridge(Activity a) { this.act = a; }

    @android.webkit.JavascriptInterface
    public String shareUri(String uriStr, String title, String text) {
        try {
            if (uriStr == null || uriStr.isEmpty()) return "";
            Uri uri = Uri.parse(uriStr);
            if (!"content".equals(uri.getScheme())) return "";

            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("image/png");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(send, title == null || title.isEmpty() ? "分享" : title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(chooser);
            return "ok";
        } catch (Throwable t) {
            return "";
        }
    }

    /**
     * 分享一段纯文本（备份 JSON）。
     *
     * 为什么不发文件：项目没有 gradle 依赖，用不了 FileProvider；
     * 而 SAF 的 content:// 交给微信不一定认。text/plain 是所有分享目标
     * （微信、QQ、备忘录、邮件）都接得住的公共格式，虽然长，但一定送得到。
     *
     * 返回 "ok" 表示面板已拉起，空串表示失败。
     */
    @android.webkit.JavascriptInterface
    public String shareText(String text, String title) {
        try {
            if (text == null || text.isEmpty()) return "";
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("text/plain");
            send.putExtra(Intent.EXTRA_TEXT, text);
            if (title != null && !title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);

            Intent chooser = Intent.createChooser(send, title == null || title.isEmpty() ? "分享" : title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(chooser);
            return "ok";
        } catch (Throwable t) {
            return "";
        }
    }
}
