package com.maoyan.maoyu;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import org.json.JSONArray;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * 把前端画好的几页图合成一份 A4 PDF。
 *
 * 为什么不在前端生成 PDF：
 *   纯前端要引 jsPDF（几百 KB，还要内嵌中文字体，字体一动就是十几 MB）；
 *   而这套壳里本来就有原生 PDF 能力。前端继续用 canvas 画图（那套已经调好了），
 *   原生只负责"把图按 A4 排版"，各干各擅长的事，包体几乎不涨。
 *
 * 为什么是"图片版 PDF"而不是"文字版"：
 *   文字版要嵌中文字体子集，体积和踩坑都翻倍。给医生看的是版面（趋势、表格、
 *   照片），不是可检索文本；真要复制内容，App 里还有"导出 CSV"。图片版 A4
 *   打印出来一样清晰（前端按 2 倍像素比出图）。
 *
 * 存到 Download/AI猫记：
 *   医生拿到的是文件不是相册图，放下载目录最符合"我要打印/归档"的预期。
 *   API 29+ 走 MediaStore 免权限；24–28 直写公共下载目录（manifest 已声明权限）。
 */
public class PdfBridge {

    /** A4 纵向，单位 pt（1/72 英寸）——PdfDocument 用的就是这个单位 */
    private static final int A4_W = 595;
    private static final int A4_H = 842;

    private final Activity act;

    public PdfBridge(Activity a) { this.act = a; }

    /**
     * @param jsonPages 前端传 JSON 数组，每项是一张 PNG 的 dataURL（按页序）
     * @param name      文件名（不含扩展名）
     * @return 保存成功的 content:// URI；空串表示失败（前端据此提示，不假装成功）
     */
    @android.webkit.JavascriptInterface
    public String savePdf(String jsonPages, String name) {
        PdfDocument doc = new PdfDocument();
        try {
            if (jsonPages == null || jsonPages.isEmpty()) return "";
            JSONArray arr = new JSONArray(jsonPages);
            if (arr.length() == 0) return "";

            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
            paint.setFilterBitmap(true);
            int pageNo = 1;

            for (int i = 0; i < arr.length(); i++) {
                Bitmap bmp = decode(arr.optString(i, ""));
                if (bmp == null) continue;

                PdfDocument.PageInfo info =
                        new PdfDocument.PageInfo.Builder(A4_W, A4_H, pageNo++).create();
                PdfDocument.Page page = doc.startPage(info);
                Canvas c = page.getCanvas();
                c.drawColor(Color.WHITE);

                // 等比塞进 A4 安全区（留 24pt 边距，打印不裁切）。
                // 垂直方向顶部对齐：摘要图比 A4 矮时，居中会在上下各留一条白边，
                // 看着像"图被贴在纸中间"；顶部对齐更像正常文档。
                float pad = 24f;
                float boxW = A4_W - pad * 2;
                float boxH = A4_H - pad * 2;
                float scale = Math.min(boxW / bmp.getWidth(), boxH / bmp.getHeight());
                float w = bmp.getWidth() * scale;
                float h = bmp.getHeight() * scale;
                float left = (A4_W - w) / 2f;
                float top = pad;

                c.drawBitmap(bmp, new Rect(0, 0, bmp.getWidth(), bmp.getHeight()),
                        new Rect(Math.round(left), Math.round(top),
                                Math.round(left + w), Math.round(top + h)), paint);
                doc.finishPage(page);
                bmp.recycle();
            }
            if (pageNo == 1) return "";   // 一张都没解出来

            String title = (name == null || name.isEmpty()) ? "maoyu-health" : name;
            return write(title, doc);
        } catch (Throwable t) {
            return "";
        } finally {
            try { doc.close(); } catch (Throwable ignored) { }
        }
    }

    /** 写文件并返回可分享的 URI */
    private String write(String title, PdfDocument doc) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            String rel = Environment.DIRECTORY_DOWNLOADS + "/" + Brand.dir();
            String fileName = title + ".pdf";
            // 先查同名：同一天导第二次不能变成「xxx (1).pdf」，
            // 否则用户每导一次就多一份，下载目录里很快堆一串看不懂的文件
            Uri uri = findExisting(fileName, rel);
            if (uri == null) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                v.put(MediaStore.Downloads.MIME_TYPE, "application/pdf");
                v.put(MediaStore.Downloads.RELATIVE_PATH, rel);
                uri = act.getContentResolver()
                        .insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            }
            if (uri == null) return "";
            OutputStream os = null;
            try {
                os = act.getContentResolver().openOutputStream(uri, "wt");
                if (os == null) return "";
                doc.writeTo(os);
                os.flush();
            } finally {
                if (os != null) try { os.close(); } catch (Throwable ignored) { }
            }
            return uri.toString();
        }
        // Android 7–9：直接写公共下载目录
        File dir = new File(Environment.getExternalStoragePublicDirectory(
                Environment.DIRECTORY_DOWNLOADS), Brand.dir());
        if (!dir.exists() && !dir.mkdirs()) return "";
        File f = new File(dir, title + ".pdf");
        FileOutputStream fos = new FileOutputStream(f);
        doc.writeTo(fos);
        fos.flush();
        fos.close();
        // 低版本没有 FileProvider，分享不了 file://，只返回路径供提示
        return f.getAbsolutePath();
    }

    /** 下载目录里同名的 PDF（本应用写的），没有返回 null */
    private Uri findExisting(String fileName, String rel) {
        android.database.Cursor c = null;
        try {
            String sel = MediaStore.Downloads.DISPLAY_NAME + "=? AND "
                    + MediaStore.Downloads.RELATIVE_PATH + "=?";
            c = act.getContentResolver().query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[]{ MediaStore.Downloads._ID },
                    sel, new String[]{ fileName, rel + "/" }, null);
            if (c != null && c.moveToFirst()) {
                return android.content.ContentUris.withAppendedId(
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI, c.getLong(0));
            }
        } catch (Throwable ignored) {
        } finally {
            if (c != null) try { c.close(); } catch (Throwable ignored) { }
        }
        return null;
    }

    /**
     * 分享 PDF。低版本（file:// 路径）直接失败返回空串，让前端退化成"已保存"提示——
     * 宁可少一个按钮，也不要抛 FileUriExposedException 崩掉。
     */
    @android.webkit.JavascriptInterface
    public String sharePdf(String uriStr, String title, String text) {
        try {
            if (uriStr == null || uriStr.isEmpty()) return "";
            Uri uri = Uri.parse(uriStr);
            if (!"content".equals(uri.getScheme())) return "";

            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/pdf");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(
                    send, (title == null || title.isEmpty()) ? "发送 PDF" : title);
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(chooser);
            return "ok";
        } catch (Throwable t) {
            return "";
        }
    }

    private Bitmap decode(String dataUrl) {
        try {
            if (dataUrl == null) return null;
            int comma = dataUrl.indexOf(',');
            if (comma <= 0) return null;
            byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Throwable t) {
            return null;
        }
    }
}
