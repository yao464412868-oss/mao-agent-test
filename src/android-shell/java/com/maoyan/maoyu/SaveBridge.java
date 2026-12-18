package com.maoyan.maoyu;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import java.io.OutputStream;

/**
 * 保存 PNG 到相册。
 *
 * 为什么需要这个：H5 里 `<a download>` 在 WebView 里根本不会下载
 * （壳没挂 DownloadListener，点了没反应）。而「这一周的服药记录」
 * 是要发给医生或存起来的东西，必须真的落到相册。
 *
 * 走 MediaStore：
 *   - targetSdk 34，API 29+ 用 RELATIVE_PATH 写 Pictures/AI猫记，不需要运行时权限
 *   - 老系统（24–28）退到 EXTERNAL_CONTENT_URI 直插，manifest 里已声明
 *     WRITE_EXTERNAL_STORAGE
 *
 * 返回：写入成功的 content:// URI 字符串；空串表示失败——前端据此提示，不假装成功。
 */
public class SaveBridge {

    private final Activity act;

    public SaveBridge(Activity a) { this.act = a; }

    @android.webkit.JavascriptInterface
    public String savePng(String dataUrl, String name) {        try {
            if (dataUrl == null) return "";
            int comma = dataUrl.indexOf(',');
            if (comma <= 0) return "";
            byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
            Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            if (bmp == null) return "";

            String title = (name == null || name.isEmpty()) ? "med-report" : name;
            ContentValues v = new ContentValues();
            v.put(MediaStore.Images.Media.DISPLAY_NAME, title + ".png");
            v.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            if (Build.VERSION.SDK_INT >= 29) {
                v.put(MediaStore.Images.Media.RELATIVE_PATH,
                        Environment.DIRECTORY_PICTURES + "/" + Brand.dir());
            }

            Uri uri = act.getContentResolver()
                    .insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return "";

            OutputStream os = act.getContentResolver().openOutputStream(uri);
            if (os == null) return "";
            bmp.compress(Bitmap.CompressFormat.PNG, 100, os);
            os.flush();
            os.close();
            bmp.recycle();
            return uri.toString();
        } catch (Throwable t) {
            return "";
        }
    }

    /** 视频存进系统相册：H5 侧把 blob 读成 data URL 传过来，走 MediaStore 落盘。 */
    @android.webkit.JavascriptInterface
    public String saveVideo(String dataUrl, String name) {
        try {
            if (dataUrl == null) return "";
            int comma = dataUrl.indexOf(',');
            if (comma <= 0) return "";
            byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
            if (bytes.length == 0) return "";

            String title = (name == null || name.isEmpty()) ? "maomijiang-video" : name;
            ContentValues v = new ContentValues();
            v.put(MediaStore.Video.Media.DISPLAY_NAME, title + ".mp4");
            v.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
            if (Build.VERSION.SDK_INT >= 29) {
                v.put(MediaStore.Video.Media.RELATIVE_PATH,
                        Environment.DIRECTORY_MOVIES + "/" + Brand.dir());
            }
            Uri uri = act.getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
            if (uri == null) return "";
            OutputStream os = act.getContentResolver().openOutputStream(uri);
            if (os == null) return "";
            os.write(bytes);
            os.flush();
            os.close();
            return uri.toString();
        } catch (Throwable t) {
            return "";
        }
    }

    /**
     * 复制文字到剪贴板。
     *
     * 为什么必须走原生：页面在 http://app.local，isSecureContext=false，
     * navigator.clipboard 直接被浏览器禁掉，uni.setClipboardData 的 H5 实现依赖它，
     * 实测点「复制成文字」弹的是"复制失败"。
     * execCommand('copy') 在部分 WebView 上也不稳，所以这条路兜到最后。
     *
     * 返回 "ok" 表示已写入，空串表示失败。
     */
    @android.webkit.JavascriptInterface
    public String copyText(String text) {
        try {
            if (text == null || text.isEmpty()) return "";
            ClipboardManager cm = (ClipboardManager) act.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm == null) return "";
            cm.setPrimaryClip(ClipData.newPlainText("服药记录", text));
            return "ok";
        } catch (Throwable t) {
            return "";
        }
    }

    /**
     * 把一段文本存成文件（CSV / JSON 用）。
     *
     * 为什么要存成文件而不是只复制：健康记录导给医生时，一段 CSV 粘到微信
     * 里是一坨文字，医生没法直接打开；存成 .csv 才能在 Excel / WPS 里看。
     *
     * 走 MediaStore.Files 写「文档/AI猫记」：
     *   - API 29+ 不需要任何存储权限（分区存储）
     *   - 同名文件先查再覆盖，不会每导一次就堆一份
     *   - 开头补 UTF-8 BOM：没有它，Windows Excel 打开中文是乱码
     *
     * 返回 content:// URI；空串表示失败，前端据此退回复制。
     */
    @android.webkit.JavascriptInterface
    public String saveText(String text, String name) {
        try {
            if (text == null || text.isEmpty()) return "";
            if (Build.VERSION.SDK_INT < 29) return "";   // 老系统退回复制，不去要存储权限
            String title = (name == null || name.isEmpty()) ? "export" : name;
            if (!title.toLowerCase(java.util.Locale.US).endsWith(".csv")
                    && !title.toLowerCase(java.util.Locale.US).endsWith(".json")) {
                title = title + ".csv";
            }
            // BOM：Excel 靠它判断 UTF-8，少了就乱码
            byte[] bytes = ("\ufeff" + text).getBytes(java.nio.charset.StandardCharsets.UTF_8);
            String mime = title.toLowerCase(java.util.Locale.US).endsWith(".json")
                    ? "application/json" : "text/csv";
            String rel = Environment.DIRECTORY_DOCUMENTS + "/" + Brand.dir();   // 繁體系統 → AI貓記，與 PDF 目錄一致

            android.content.ContentResolver cr = act.getContentResolver();
            Uri existing = findFile(cr, title, rel);
            Uri uri = existing;
            if (uri == null) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Files.FileColumns.DISPLAY_NAME, title);
                v.put(MediaStore.Files.FileColumns.MIME_TYPE, mime);
                v.put(MediaStore.Files.FileColumns.RELATIVE_PATH, rel);
                uri = cr.insert(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            }
            if (uri == null) return "";
            OutputStream os = null;
            try {
                os = cr.openOutputStream(uri, "wt");
                if (os == null) return "";
                os.write(bytes);
                os.flush();
            } finally {
                if (os != null) try { os.close(); } catch (Throwable ignored) { }
            }
            return uri.toString();
        } catch (Throwable t) {
            return "";
        }
    }

    private Uri findFile(android.content.ContentResolver cr, String name, String rel) {
        android.database.Cursor c = null;
        try {
            Uri col = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
            String sel = MediaStore.Files.FileColumns.DISPLAY_NAME + "=? AND "
                    + MediaStore.Files.FileColumns.RELATIVE_PATH + "=?";
            c = cr.query(col, new String[]{ MediaStore.Files.FileColumns._ID },
                    sel, new String[]{ name, rel + "/" }, null);
            if (c != null && c.moveToFirst()) {
                return android.content.ContentUris.withAppendedId(col, c.getLong(0));
            }
        } catch (Throwable ignored) {
        } finally {
            if (c != null) try { c.close(); } catch (Throwable ignored) { }
        }
        return null;
    }

    /**
     * 打开系统相册。
     *
     * 医嘱录入页做不了自动 OCR，用户得「去相册长按照片 → 提取文字」。
     * 但原来这句只是文字说明，用户要自己退出 App、翻到相册、找到那张照片——
     * 中间任何一步断了，这条录入路就废了。给一个按钮直接送过去。
     *
     * API 29+ 用 CATEGORY_APP_GALLERY 直接进图库；低版本退到 ACTION_VIEW。
     */
    @android.webkit.JavascriptInterface
    public boolean openGallery() {
        if (Build.VERSION.SDK_INT >= 29) {
            try {
                Intent i = new Intent(Intent.ACTION_MAIN);
                i.addCategory(Intent.CATEGORY_APP_GALLERY);
                i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
                return true;
            } catch (Throwable t) { /* 落到下面 */ }
        }
        try {
            Intent v = new Intent(Intent.ACTION_VIEW);
            v.setDataAndType(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "image/*");
            v.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(v);
            return true;
        } catch (Throwable t) {
            return false;
        }
    }
}
