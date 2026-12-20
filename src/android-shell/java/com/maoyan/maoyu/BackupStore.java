package com.maoyan.maoyu;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.json.JSONArray;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * 备份仓库：把 H5 的整份 localStorage 快照存到手机的公共文档目录。
 *
 * ==================== 为什么从 MediaStore 换成 SAF ====================
 *
 * 老实现用 MediaStore 往 Documents/AI猫记/ 写，靠"只返回本应用创建的条目"
 * 做归属过滤。实测撞了三堵墙（2026-12-08，Android 16 模拟器）：
 *
 *   ① 卸载重装后系统换了 uid（10197 → 10261），旧安装写的文件新安装
 *      既查不到（MediaStore 返回 0 行）也删不掉（run-as 直接 Permission denied）。
 *   ② 因此"彻底清除"只能删掉本次安装创建的那 3 份，另外 25 份永远留在手机里。
 *   ③ 每次 save 都新建文件（findOurs 匹配不到），实测堆了 28 份同名备份，
 *      用户在文件选择器里根本不知道选哪一份。
 *
 * 换成 SAF（Storage Access Framework）后，权限是**用户给这个文件夹的**，
 * 不绑定安装身份，于是三件事同时成立：
 *
 *   · 能读：重装后重新授权一次目录，App 自己找最新那份，用户不用挑文件
 *   · 能删：授权目录内的文件，不管是谁创建的，都能删干净
 *   · 只有一份：固定文件名覆盖写，不再堆积
 *
 * 代价（必须让用户知道）：卸载会收回授权，重装后要再点一次"使用此文件夹"。
 * 这是系统规则，绕不过去；换来的是"删就真删干净"。
 *
 * ==================== 目录约定 ====================
 *
 *   用户授权的是「文档」根目录（或他自己选的任意目录）
 *     └─ AI猫记/                    ← App 自己建，不跟着 App 改名走
 *          ├─ AI猫记备份.json        ← 固定名，每次覆盖，永远一份
 *          └─ 版本/                   ← 每周归档 + 恢复前快照，各自留几份
 *
 * 目录名故意保留旧名：里面是用户卸载重装后要读回的文件，改名等于让老备份失联。
 */
public class BackupStore {

    private static final String TAG = "MaoBackup";

    /** 子目录名。故意保留旧名，改目录名 = 老用户的备份全部失联 */
    private static final String FOLDER = Brand.dir();
    /** 主备份固定文件名：一份就够，多了用户不知道选哪个（文字版，自动备份/老版本兼容） */
    private static final String MAIN_NAME = Brand.dir() + "备份.json";
    /** 完整备份：zip = backup.json + media/（照片视频）。手动导出/存到手机写这份；恢复优先读它 */
    private static final String MAIN_ZIP = Brand.dir() + "备份.zip";
    /** zip 解出来的媒体放私有目录，H5 调 photoChunk 分块取回写 IndexedDB */
    private static final String RESTORE_DIR = "backup_restore_media";
    private static final int PHOTO_CHUNK = 384 * 1024;
    /** 自动备份文字版放 下载/AI猫记/，不给用户在「下载」根目录添乱 */
    private static final String AUTO_JSON = Brand.dir() + "自动备份.json";
    private static final String DL_SUBDIR = Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER + "/";
    /** 多版本子目录 */
    private static final String VER_DIR = "版本";
    private static final String WEEK_PREFIX = "周备份-";
    private static final String BEFORE_PREFIX = "恢复前-";
    private static final int KEEP_WEEK = 4;
    private static final int KEEP_BEFORE = 3;

    private static final int REQ_TREE = 4004;
    private static final int REQ_PICK = 4001;
    private static final int MAX_BYTES = 8 * 1024 * 1024;

    private static final String PREF = "mao_backup";
    private static final String PREF_TREE = "tree_uri";

    private static final String[] CHILD_PROJ = {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED
    };

    private final Activity activity;
    private final WebView web;
    private final Context ctx;
    private Uri treeUri;

    /* 完整备份（zip）打包状态：zipBegin → zipEntryBegin/zipEntryChunk* → zipFinish */
    private ZipOutputStream zipOut;
    private File zipTmp;
    private String zipErr;
    /** 当前媒体条目先落到 .part 临时文件；收齐后以 STORED（不压缩）写进 zip —— 鸿蒙端纯 ArkTS 也能解 */
    private File zipPart;
    private OutputStream zipPartOut;
    private String zipPartName;
    private long zipPartSize;
    private CRC32 zipPartCrc;
    /** 最近一次解 zip 出来的媒体条目名（media/<id>__full.jpg 等） */
    private final List<String> extractedMedia = new ArrayList<String>();

    public BackupStore(Activity a, WebView w) {
        this.activity = a;
        this.web = w;
        this.ctx = a.getApplicationContext();
        this.treeUri = loadTreeUri();
    }

    /* ==================== 对 JS 暴露 ==================== */

    /** 是否已经拿到目录授权（重装后为 false，需要用户点一次） */
    @JavascriptInterface
    public boolean treeReady() {
        if (treeUri == null) return false;
        // 授权可能被系统收回（清理缓存、撤销权限），这里做一次真实探测
        try {
            Uri folder = folderUri(false);
            return folder != null;
        } catch (Exception e) {
            Log.w(TAG, "treeReady probe failed", e);
            return false;
        }
    }

    /** 弹系统目录选择器。结果通过 window.__maoTreePicked(ok) 回传 */
    @JavascriptInterface
    public void pickTree() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
                    if (Build.VERSION.SDK_INT >= 26) {
                        // 直接把选择器定位到「文档」，用户少翻两层
                        try {
                            Uri start = DocumentsContract.buildDocumentUri(
                                    "com.android.externalstorage.documents",
                                    "primary:" + Environment.DIRECTORY_DOCUMENTS);
                            i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, start);
                        } catch (Exception ignored) { }
                    }
                    activity.startActivityForResult(i, REQ_TREE);
                } catch (Exception e) {
                    Log.w(TAG, "no tree picker", e);
                    replyTree(false);
                }
            }
        });
    }

    /** 写主备份。返回 "ok" / "NEED_TREE" / 人能看懂的原因 */
    @JavascriptInterface
    public String save(String json) {
        if (json == null) json = "";
        if (!treeReady()) return "NEED_TREE";
        try {
            Uri folder = folderUri(true);
            if (folder == null) return "NEED_TREE";
            String r = writeFile(folder, MAIN_NAME, json);
            Log.i(TAG, "save " + json.length() + " chars -> " + r);
            return r;
        } catch (Exception e) {
            Log.w(TAG, "save failed", e);
            return "写入失败：" + shortMsg(e);
        }
    }

    /** 读主备份的文字（优先完整 zip 里的 backup.json，没有再用老的文字 json）。返回内容 / "" / "NEED_TREE" */
    @JavascriptInterface
    public String load() {
        if (!treeReady()) return "NEED_TREE";
        try {
            Uri folder = folderUri(false);
            if (folder == null) return "";
            Uri z = findChild(folder, MAIN_ZIP);
            if (z != null) {
                InputStream in = null;
                try {
                    in = ctx.getContentResolver().openInputStream(z);
                    if (in != null) {
                        String t = extractZip(in, MAIN_ZIP);
                        if (t != null && !t.isEmpty()) return t;
                    }
                } catch (Exception e) {
                    Log.w(TAG, "load zip failed, fallback json", e);
                } finally {
                    if (in != null) try { in.close(); } catch (Exception ignored) { }
                }
            }
            Uri f = findChild(folder, MAIN_NAME);
            if (f == null) return "";
            String s = readFile(f);
            Log.i(TAG, "load json " + s.length() + " chars");
            return s;
        } catch (Exception e) {
            Log.w(TAG, "load failed", e);
            return "";
        }
    }

    /**
     * 读主备份的完整包（zip 里含文字+媒体；没有 zip 退回文字 json）。
     * 返回信封 JSON：{kind:"zip"|"json", name, text, photos:[条目名]}；没有备份返回 ""；没授权返回 "NEED_TREE"。
     * H5 拿到 photos 列表后调 photoChunk 分块取回写 IndexedDB。
     */
    @JavascriptInterface
    public String loadPackage() {
        if (!treeReady()) return "NEED_TREE";
        try {
            Uri folder = folderUri(false);
            if (folder == null) return downloadsOk() ? loadDownloadPackage() : "";
            Uri z = findChild(folder, MAIN_ZIP);
            if (z != null) {
                InputStream in = null;
                String text = null;
                try {
                    in = ctx.getContentResolver().openInputStream(z);
                    if (in != null) text = extractZip(in, MAIN_ZIP);
                } finally {
                    if (in != null) try { in.close(); } catch (Exception ignored) { }
                }
                if (text == null) text = "";
                JSONObject o = new JSONObject();
                o.put("kind", "zip");
                o.put("name", MAIN_ZIP);
                o.put("text", text);
                o.put("photos", new JSONArray(extractedMedia));
                Log.i(TAG, "loadPackage zip " + text.length() + " chars, media=" + extractedMedia.size());
                return o.toString();
            }
            Uri f = findChild(folder, MAIN_NAME);
            if (f == null) return downloadsOk() ? loadDownloadPackage() : "";
            JSONObject o = new JSONObject();
            o.put("kind", "json");
            o.put("name", MAIN_NAME);
            o.put("text", readFile(f));
            o.put("photos", new JSONArray());
            return o.toString();
        } catch (Exception e) {
            Log.w(TAG, "loadPackage failed", e);
            return "";
        }
    }

    /* ==================== 完整备份（zip：文字 + 照片/视频） ==================== */

    private static boolean validMediaName(String name) {
        return name != null && name.matches("media/[A-Za-z0-9_\\-]+__(full|thumb)\\.[a-z0-9]{2,5}");
    }

    private static String mediaFileOf(String name) {
        return name.substring("media/".length());
    }

    /** 开始写一份完整备份（先写文字 backup.json 这个 entry） */
    @JavascriptInterface
    public void zipBegin(String json) {
        zipErr = null;
        try {
            closeZipQuiet();
            File dir = new File(ctx.getCacheDir(), "backup_tmp");
            if (!dir.exists()) dir.mkdirs();
            zipTmp = new File(dir, "full.zip");
            zipOut = new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(zipTmp)));
            putStoredBytes("backup.json", (json == null ? "" : json).getBytes(StandardCharsets.UTF_8));
        } catch (Throwable t) {
            zipErr = shortMsg(t);
            closeZipQuiet();
            Log.w(TAG, "zipBegin failed", t);
        }
    }

    /** 开启一个媒体条目（如 media/mxt__full.jpg），随后用 zipEntryChunk 分块写 */
    @JavascriptInterface
    public String zipEntryBegin(String name) {
        if (zipOut == null) return zipErr != null ? ("打包失败：" + zipErr) : "未开始打包";
        if (!validMediaName(name)) return "文件名不合法";
        try {
            finishStoredPart();
            File dir = zipTmp != null && zipTmp.getParentFile() != null
                    ? zipTmp.getParentFile() : new File(ctx.getCacheDir(), "backup_tmp");
            if (!dir.exists()) dir.mkdirs();
            zipPart = new File(dir, "entry.part");
            zipPartOut = new BufferedOutputStream(new FileOutputStream(zipPart));
            zipPartName = name;
            zipPartSize = 0;
            zipPartCrc = new CRC32();
            return "ok";
        } catch (Throwable t) {
            zipErr = shortMsg(t);
            Log.w(TAG, "zipEntryBegin failed", t);
            return zipErr;
        }
    }

    /** 追加 base64 分块（每块长度是 4 的倍数，可独立解码）；last=true 关掉当前条目 */
    @JavascriptInterface
    public String zipEntryChunk(String b64, boolean last) {
        if (zipOut == null || zipPartOut == null) return "打包已中断";
        try {
            if (b64 != null && b64.length() > 0) {
                byte[] d = Base64.decode(b64, Base64.DEFAULT);
                zipPartOut.write(d);
                zipPartCrc.update(d);
                zipPartSize += d.length;
            }
            if (last) finishStoredPart();
            return "ok";
        } catch (Throwable t) {
            zipErr = shortMsg(t);
            Log.w(TAG, "zipEntryChunk failed", t);
            return zipErr;
        }
    }

    /** 写一个已知字节的 STORED 条目（不压缩；鸿蒙端同步解压只用 store 方法） */
    private void putStoredBytes(String name, byte[] data) throws Exception {
        CRC32 c = new CRC32();
        c.update(data);
        ZipEntry e = new ZipEntry(name);
        e.setMethod(ZipEntry.STORED);
        e.setSize(data.length);
        e.setCompressedSize(data.length);
        e.setCrc(c.getValue());
        zipOut.putNextEntry(e);
        zipOut.write(data);
        zipOut.closeEntry();
    }

    /** 把当前媒体条目的 .part 临时文件按 STORED 写进 zip，并删掉临时文件 */
    private void finishStoredPart() throws Exception {
        if (zipPartOut == null) return;
        try { zipPartOut.close(); } catch (Throwable ignored) { }
        zipPartOut = null;
        File part = zipPart;
        String nm = zipPartName;
        long sz = zipPartSize;
        long crc = zipPartCrc != null ? zipPartCrc.getValue() : 0L;
        zipPart = null; zipPartName = null; zipPartSize = 0; zipPartCrc = null;
        if (part == null || nm == null) return;
        try {
            if (zipOut == null) return;
            ZipEntry e = new ZipEntry(nm);
            e.setMethod(ZipEntry.STORED);
            e.setSize(sz);
            e.setCompressedSize(sz);
            e.setCrc(crc);
            zipOut.putNextEntry(e);
            InputStream in = new BufferedInputStream(new FileInputStream(part));
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) zipOut.write(buf, 0, n);
            in.close();
            zipOut.closeEntry();
        } finally {
            try { part.delete(); } catch (Throwable ignored) { }
        }
    }

    /**
     * 收尾：把临时 zip 存成主备份。
     *   · Android 10+（本壳主路径）：直接写进手机「下载」根目录 AI猫记备份.zip —— 不用选文件夹、不用授权；
     *   · 已经给过「文档」目录授权的老用户：顺手再存一份 文档/AI猫记/AI猫记备份.zip（版本/周备份还在用目录）；
     *   · Android 9 及以下没有 MediaStore.Downloads：仍走文档目录，需要旧授权（没有则 NEED_TREE）。
     */
    @JavascriptInterface
    public String zipFinish() {
        try {
            finishStoredPart();
            if (zipOut != null) {
                zipOut.finish();
                zipOut.close();
                zipOut = null;
            }
            if (zipTmp == null || !zipTmp.isFile()) return "打包失败：" + (zipErr != null ? zipErr : "没有内容");
            long sz = zipTmp.length();
            String r;
            if (downloadsOk()) {
                r = writeOwnDownload(MAIN_ZIP, Environment.DIRECTORY_DOWNLOADS + "/", "application/zip", zipTmp);
                Log.i(TAG, "zipFinish downloads " + sz + " bytes -> " + r);
                if ("ok".equals(r) && treeReady()) {
                    try {
                        Uri folder = folderUri(true);
                        if (folder != null) writeFileFrom(folder, MAIN_ZIP, zipTmp, "application/zip");
                    } catch (Throwable t) { Log.w(TAG, "zip mirror to tree failed", t); }
                }
            } else {
                if (!treeReady()) return "NEED_TREE";
                Uri folder = folderUri(true);
                if (folder == null) return "NEED_TREE";
                r = writeFileFrom(folder, MAIN_ZIP, zipTmp, "application/zip");
                Log.i(TAG, "zipFinish tree " + sz + " bytes -> " + r);
            }
            return r;
        } catch (Throwable t) {
            Log.w(TAG, "zipFinish failed", t);
            return "写入失败：" + shortMsg(t);
        } finally {
            closeZipQuiet();
            if (zipTmp != null) { try { zipTmp.delete(); } catch (Throwable ignored) { } zipTmp = null; }
        }
    }

    /* ==================== 手机「下载」目录（MediaStore.Downloads，Android 10+，免权限） ==================== */

    private static boolean downloadsOk() {
        return Build.VERSION.SDK_INT >= 29;
    }

    @JavascriptInterface
    public boolean downloadReady() {
        return downloadsOk();
    }

    /**
     * 找/建本应用在「下载」里的文件行。
     * 查询只返回本应用可见（自己贡献）的行；别的应用放的同名文件不会被我们覆盖，系统插入时会自动改名。
     */
    private long prefLong(String key) {
        try { return prefs().getLong(key, 0L); } catch (Throwable t) { return 0L; }
    }

    private void savePrefLong(String key, long v) {
        try { prefs().edit().putLong(key, v).apply(); } catch (Throwable ignored) { }
    }

    private String dlIdKey(String name) {
        return MAIN_ZIP.equals(name) ? "dl_id_zip" : "dl_id_auto";
    }

    /**
     * 找/建本应用在「下载」里的文件行。
     * 先按上次记下的 _ID 找（重装后系统若因同名自动改名成「AI猫记备份 (1).zip」，按 id 仍能接着覆盖，
     * 不会每导一次多出一份）；再按显示名+路径查本应用可见的行；都没有才新建并记下 id。
     * 别的应用放的同名文件不会被我们覆盖，系统插入时会自动改名。
     */
    private Uri ownDownloadUri(String name, String relPath, String mime, boolean create) {
        if (!downloadsOk()) return null;
        Uri coll = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        String idKey = dlIdKey(name);
        long saved = prefLong(idKey);
        if (saved > 0) {
            Uri u = android.content.ContentUris.withAppendedId(coll, saved);
            Cursor c = null;
            try {
                c = ctx.getContentResolver().query(u, new String[]{MediaStore.Downloads._ID}, null, null, null);
                if (c != null && c.moveToFirst()) return u;
            } catch (Throwable t) {
                Log.w(TAG, "query download by id failed", t);
            } finally {
                if (c != null) try { c.close(); } catch (Exception ignored) { }
            }
            savePrefLong(idKey, 0L);
        }
        Cursor c = null;
        try {
            c = ctx.getContentResolver().query(coll,
                    new String[]{MediaStore.Downloads._ID},
                    MediaStore.Downloads.DISPLAY_NAME + "=? AND " + MediaStore.Downloads.RELATIVE_PATH + "=?",
                    new String[]{name, relPath},
                    MediaStore.Downloads.DATE_MODIFIED + " DESC");
            if (c != null && c.moveToFirst()) {
                long id = c.getLong(0);
                savePrefLong(idKey, id);
                return android.content.ContentUris.withAppendedId(coll, id);
            }
        } catch (Throwable t) {
            Log.w(TAG, "query downloads failed", t);
        } finally {
            if (c != null) try { c.close(); } catch (Exception ignored) { }
        }
        if (!create) return null;
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.DISPLAY_NAME, name);
            v.put(MediaStore.Downloads.MIME_TYPE, mime);
            v.put(MediaStore.Downloads.RELATIVE_PATH, relPath);
            v.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri uri = ctx.getContentResolver().insert(coll, v);
            if (uri != null) {
                try { savePrefLong(idKey, Long.parseLong(String.valueOf(uri.getLastPathSegment()))); } catch (Throwable ignored) { }
            }
            return uri;
        } catch (Throwable t) {
            Log.w(TAG, "insert downloads failed", t);
            return null;
        }
    }

    private void finishPending(Uri uri) {
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.Downloads.IS_PENDING, 0);
            ctx.getContentResolver().update(uri, v, null, null);
        } catch (Throwable t) { Log.w(TAG, "finishPending failed", t); }
    }

    /** 二进制文件写进「下载」自己的那一行（有则覆盖，无则新建） */
    private String writeOwnDownload(String name, String relPath, String mime, File src) {
        Uri uri = ownDownloadUri(name, relPath, mime, true);
        if (uri == null) return "写入失败：存不进下载目录";
        OutputStream os = null;
        FileInputStream fis = null;
        try {
            os = ctx.getContentResolver().openOutputStream(uri, "wt");
            if (os == null) return "写入失败：文件打不开";
            fis = new FileInputStream(src);
            byte[] buf = new byte[65536];
            int n;
            while ((n = fis.read(buf)) > 0) os.write(buf, 0, n);
            os.flush();
            finishPending(uri);
            return "ok";
        } catch (Throwable t) {
            Log.w(TAG, "writeOwnDownload failed", t);
            return "写入失败：" + shortMsg(t);
        } finally {
            if (fis != null) try { fis.close(); } catch (Exception ignored) { }
            if (os != null) try { os.close(); } catch (Exception ignored) { }
        }
    }

    /** 自动备份文字版写进 下载/AI猫记/自动备份.json（没有目录授权也能用，免得自动备份静默失效） */
    @JavascriptInterface
    public String saveAutoText(String json) {
        if (!downloadsOk()) return "NO_MEDIA";
        if (json == null) json = "";
        Uri uri = ownDownloadUri(AUTO_JSON, DL_SUBDIR, "application/json", true);
        if (uri == null) return "写入失败：存不进下载目录";
        OutputStream os = null;
        try {
            os = ctx.getContentResolver().openOutputStream(uri, "wt");
            if (os == null) return "写入失败：文件打不开";
            os.write(json.getBytes(StandardCharsets.UTF_8));
            os.flush();
            finishPending(uri);
            return "ok";
        } catch (Throwable t) {
            Log.w(TAG, "saveAutoText failed", t);
            return "写入失败：" + shortMsg(t);
        } finally {
            if (os != null) try { os.close(); } catch (Exception ignored) { }
        }
    }

    /**
     * 读「下载」里的备份完整包：
     *   ① 自己导出的 AI猫记备份.zip（解压 → 文字 + 媒体清单）
     *   ② 没有 zip 时退回 下载/AI猫记/自动备份.json（文字版）
     * 返回信封（同 loadPackage）/ "" / "NEED_TREE"（下载不可用时）
     */
    @JavascriptInterface
    public String loadDownloadPackage() {
        if (!downloadsOk()) return "";
        try {
            Uri z = ownDownloadUri(MAIN_ZIP, Environment.DIRECTORY_DOWNLOADS + "/", "application/zip", false);
            if (z != null) {
                String text = null;
                InputStream in = null;
                try {
                    in = ctx.getContentResolver().openInputStream(z);
                    if (in != null) text = extractZip(in, MAIN_ZIP);
                } finally {
                    if (in != null) try { in.close(); } catch (Exception ignored) { }
                }
                if (text == null) text = "";
                JSONObject o = new JSONObject();
                o.put("kind", "zip");
                o.put("name", MAIN_ZIP);
                o.put("text", text);
                o.put("photos", new JSONArray(extractedMedia));
                o.put("where", "downloads");
                Log.i(TAG, "loadDownloadPackage zip " + text.length() + " chars, media=" + extractedMedia.size());
                return o.toString();
            }
            // 自动备份文字（下载/AI猫记/自动备份.json）不参与「找回」：
            // 清过数据后它可能是刚写出的空白默认猫，当备份恢复会把用户的空壳当旧数据（实测踩过）。
            return "";
        } catch (Throwable t) {
            Log.w(TAG, "loadDownloadPackage failed", t);
            return "";
        }
    }

    /* ==================== 面对面传备份（NativeNearby 用） ==================== */

    /**
     * 打开本应用的主备份 zip（优先「下载」里的，再退回已授权文档目录）。
     * 面对面发送直接读它当负载——和「导出备份」是同一个文件，格式零改动。没有返回 null，调用方负责 close。
     */
    public InputStream openOwnZip() {
        try {
            if (downloadsOk()) {
                Uri z = ownDownloadUri(MAIN_ZIP, Environment.DIRECTORY_DOWNLOADS + "/", "application/zip", false);
                if (z != null) {
                    InputStream in = ctx.getContentResolver().openInputStream(z);
                    if (in != null) return in;
                }
            }
            if (treeReady()) {
                Uri folder = folderUri(false);
                Uri z = folder != null ? findChild(folder, MAIN_ZIP) : null;
                if (z != null) return ctx.getContentResolver().openInputStream(z);
            }
        } catch (Throwable t) {
            Log.w(TAG, "openOwnZip failed", t);
        }
        return null;
    }

    /**
     * 面对面收到并校验通过的 zip：解到恢复目录并返回信封 JSON（同 loadDownloadPackage）。
     * 解完 extractedMedia 就被 photoChunk/hydrateMedia 复用，所以 H5 端恢复逻辑与「从文件找回」完全一致。
     */
    public String loadReceivedZip(File zipFile) {
        InputStream in = null;
        try {
            if (zipFile == null || !zipFile.isFile()) return "";
            in = new FileInputStream(zipFile);
            String text = extractZip(in, "AI猫记备份.zip");
            if (text == null) return "";
            JSONObject o = new JSONObject();
            o.put("kind", "zip");
            o.put("name", MAIN_ZIP);
            o.put("text", text);
            o.put("photos", new JSONArray(extractedMedia));
            return o.toString();
        } catch (Throwable t) {
            Log.w(TAG, "loadReceivedZip failed", t);
            return "";
        } finally {
            if (in != null) try { in.close(); } catch (Exception ignored) { }
        }
    }

    /** 系统分享面板直接发「下载」里的 AI猫记备份.zip 文件。返回 "ok" / "none"（还没导出过）/ "none"（不支持） */
    @JavascriptInterface
    public String shareZip() {
        if (!downloadsOk()) return "none";
        final Uri z = ownDownloadUri(MAIN_ZIP, Environment.DIRECTORY_DOWNLOADS + "/", "application/zip", false);
        if (z == null) return "none";
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("*/*");
                    send.putExtra(Intent.EXTRA_STREAM, z);
                    send.setClipData(ClipData.newRawUri("AI猫记备份", z));
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent chooser = Intent.createChooser(send, "分享备份文件");
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    activity.startActivity(chooser);
                } catch (Throwable t) {
                    Log.w(TAG, "shareZip failed", t);
                }
            }
        });
        return "ok";
    }

    /**
     * 当前导出的 zip 在「下载」里实际显示的名字。
     * 重装后旧备份还占着 AI猫记备份.zip 时，系统会把新文件自动改名成「AI猫记备份 (1).zip」——
     * 提示语必须说真实文件名，否则用户按名字找不到（实测）。
     */
    @JavascriptInterface
    public String zipName() {
        if (!downloadsOk()) return "";
        try {
            Uri z = ownDownloadUri(MAIN_ZIP, Environment.DIRECTORY_DOWNLOADS + "/", "application/zip", false);
            if (z == null) return "";
            Cursor c = null;
            try {
                c = ctx.getContentResolver().query(z, new String[]{MediaStore.Downloads.DISPLAY_NAME}, null, null, null);
                if (c != null && c.moveToFirst()) return String.valueOf(c.getString(0));
            } finally {
                if (c != null) try { c.close(); } catch (Exception ignored) { }
            }
        } catch (Throwable t) { Log.w(TAG, "zipName failed", t); }
        return "";
    }

    /** 「下载」里是否已有导出的 zip（设置页按钮文案/分享前判断用） */
    @JavascriptInterface
    public boolean hasZip() {
        if (!downloadsOk()) return false;
        return ownDownloadUri(MAIN_ZIP, Environment.DIRECTORY_DOWNLOADS + "/", "application/zip", false) != null;
    }

    @JavascriptInterface
    public void zipAbort() {
        closeZipQuiet();
        if (zipTmp != null) { try { zipTmp.delete(); } catch (Throwable ignored) { } zipTmp = null; }
    }

    private void closeZipQuiet() {
        if (zipPartOut != null) { try { zipPartOut.close(); } catch (Throwable ignored) { } zipPartOut = null; }
        if (zipPart != null) { try { zipPart.delete(); } catch (Throwable ignored) { } zipPart = null; }
        zipPartName = null; zipPartSize = 0; zipPartCrc = null;
        if (zipOut != null) {
            try { zipOut.close(); } catch (Throwable ignored) { }
            zipOut = null;
        }
    }

    /* ==================== 恢复时取回 zip 里的媒体 ==================== */

    /** 最近一次解 zip 出来的媒体条目名（JSON 数组） */
    @JavascriptInterface
    public String photoNames() {
        return new JSONArray(extractedMedia).toString();
    }

    /** 分块读一个媒体文件：返回 base64（NO_WRAP）；offset 超出返回 "" 表示读完 */
    @JavascriptInterface
    public String photoChunk(String name, int offset, int len) {
        try {
            if (!validMediaName(name) || offset < 0) return "";
            int want = len > 0 && len <= PHOTO_CHUNK ? len : PHOTO_CHUNK;
            File f = new File(new File(ctx.getFilesDir(), RESTORE_DIR), mediaFileOf(name));
            if (!f.isFile()) return "";
            long size = f.length();
            if (offset >= size) return "";
            int n = (int) Math.min(want, size - offset);
            byte[] buf = new byte[n];
            FileInputStream in = new FileInputStream(f);
            try {
                long skipped = 0;
                while (skipped < offset) {
                    long s = in.skip(offset - skipped);
                    if (s <= 0) break;
                    skipped += s;
                }
                int got = 0;
                while (got < n) {
                    int r = in.read(buf, got, n - got);
                    if (r <= 0) break;
                    got += r;
                }
                if (got <= 0) return "";
                return Base64.encodeToString(got == n ? buf : java.util.Arrays.copyOf(buf, got), Base64.NO_WRAP);
            } finally {
                try { in.close(); } catch (Exception ignored) { }
            }
        } catch (Throwable t) {
            Log.w(TAG, "photoChunk failed", t);
            return "";
        }
    }

    @JavascriptInterface
    public String info() {
        if (treeUri == null) return "尚未选择备份位置";
        return "文档/" + FOLDER + "/" + MAIN_ZIP;
    }

    /**
     * 存一份带日期的历史版本，和主备份分开放，互不覆盖。
     * kind = "week" 每周归档留 4 份；kind = "before" 恢复前快照留 3 份。
     */
    @JavascriptInterface
    public String saveVersioned(String json, String kind) {
        if (json == null) json = "";
        if (!treeReady()) return "NEED_TREE";
        boolean week = !"before".equals(kind);
        try {
            Uri folder = folderUri(true);
            if (folder == null) return "NEED_TREE";
            Uri ver = childDir(folder, VER_DIR, true);
            if (ver == null) return "写入失败：建不了版本目录";
            String name = versionName(week);
            String r = writeFile(ver, name, json);
            if ("ok".equals(r)) pruneVersions(ver, week);
            Log.i(TAG, "saveVersioned " + kind + " -> " + r);
            return r;
        } catch (Exception e) {
            Log.w(TAG, "saveVersioned failed", e);
            return "写入失败：" + shortMsg(e);
        }
    }

    @JavascriptInterface
    public boolean canSave() {
        return treeReady();
    }

    /**
     * 删掉备份目录里的全部 json（含「版本」子目录）。
     *
     * 这一步是 SAF 的核心价值：授权目录内的文件，不管是谁创建的、哪个安装写的，
     * 都能删掉。MediaStore 时代做不到这一点（只能删自己这个安装创建的）。
     *
     * 返回删掉的份数；-1 表示没有授权。
     */
    @JavascriptInterface
    public int clearAll() {
        // 新流程不需要目录授权：只要「下载」可用就清得掉（zip + 自动备份）；老用户已授权的文档目录一并清
        boolean any = downloadsOk() || treeReady();
        if (!any) return -1;
        int n = 0;
        // ① 下载目录里自己的完整备份与自动备份
        try {
            if (downloadsOk()) {
                Uri dz = ownDownloadUri(MAIN_ZIP, Environment.DIRECTORY_DOWNLOADS + "/", "application/zip", false);
                if (dz != null && ctx.getContentResolver().delete(dz, null, null) > 0) n++;
                Uri da = ownDownloadUri(AUTO_JSON, DL_SUBDIR, "application/json", false);
                if (da != null && ctx.getContentResolver().delete(da, null, null) > 0) n++;
            }
        } catch (Throwable t) { Log.w(TAG, "clear downloads failed", t); }
        savePrefLong("dl_id_zip", 0L);
        savePrefLong("dl_id_auto", 0L);
        // ② 已授权的文档目录（老用户）：主备份 + 版本目录
        try {
            if (treeReady()) {
                Uri folder = folderUri(false);
                if (folder != null) {
                    n += deleteJsonIn(folder);
                    Uri ver = childDir(folder, VER_DIR, false);
                    if (ver != null) n += deleteJsonIn(ver);
                }
            }
        } catch (Throwable e) { Log.w(TAG, "clearAll tree failed", e); }
        // ③ 私有目录里解出来的媒体
        try { deleteRecursive(new File(ctx.getFilesDir(), RESTORE_DIR)); extractedMedia.clear(); } catch (Throwable ignored) { }
        Log.i(TAG, "clearAll removed " + n);
        return n;
    }

    /** 让用户自己挑一个 json（没有目录授权时的兜底，或用户想从别处导入） */
    @JavascriptInterface
    public void pickAndLoad() {
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    if (Build.VERSION.SDK_INT >= 26) {
                        try {
                            // 新流程备份在手机「下载」里：选择器直接停在「下载」，重装/换机一眼看到 AI猫记备份.zip
                            Uri start = DocumentsContract.buildDocumentUri(
                                    "com.android.externalstorage.documents",
                                    "primary:" + Environment.DIRECTORY_DOWNLOADS);
                            i.putExtra(DocumentsContract.EXTRA_INITIAL_URI, start);
                        } catch (Exception ignored) { }
                    }
                    activity.startActivityForResult(i, REQ_PICK);
                } catch (Exception e) {
                    Log.w(TAG, "no picker", e);
                    reply("");
                }
            }
        });
    }

    /* ==================== 结果回调 ==================== */

    public void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_TREE) { onTreePicked(res, data); return; }
        if (req != REQ_PICK) return;
        if (res != Activity.RESULT_OK || data == null || data.getData() == null) {
            reply("");
            return;
        }
        Uri uri = data.getData();
        try {
            String name = displayNameOf(uri);
            byte[] head = readHead(uri, 4);
            boolean isZip = head.length >= 4 && head[0] == 'P' && head[1] == 'K'
                    && (head[2] == 3 || head[2] == 5 || head[2] == 7)
                    && (head[3] == 4 || head[3] == 6 || head[3] == 8);
            if (isZip) {
                String text = null;
                InputStream in = ctx.getContentResolver().openInputStream(uri);
                if (in != null) {
                    try { text = extractZip(in, name); } finally { try { in.close(); } catch (Exception ignored) { } }
                }
                JSONObject meta = new JSONObject();
                meta.put("kind", "zip");
                meta.put("name", name == null ? MAIN_ZIP : name);
                if (text == null) {
                    meta.put("err", "zipbad");
                    meta.put("photos", new JSONArray());
                    replyPicked("", meta.toString());
                    return;
                }
                meta.put("photos", new JSONArray(extractedMedia));
                replyPicked(text, meta.toString());
                return;
            }
            String text = "";
            InputStream in = ctx.getContentResolver().openInputStream(uri);
            if (in != null) {
                try { text = readAll(in); } finally { try { in.close(); } catch (Exception ignored) { } }
            }
            JSONObject meta = new JSONObject();
            meta.put("kind", "json");
            meta.put("name", name == null ? MAIN_NAME : name);
            meta.put("photos", new JSONArray());
            replyPicked(text, meta.toString());
        } catch (Exception e) {
            Log.w(TAG, "read picked failed", e);
            replyPicked("", null);
        }
    }

    /** 文件选择器回来的文件名（显示用，不确定时返回 null） */
    private String displayNameOf(Uri uri) {
        Cursor c = null;
        try {
            c = ctx.getContentResolver().query(uri, new String[]{android.provider.OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
        } finally {
            if (c != null) try { c.close(); } catch (Exception ignored) { }
        }
        return null;
    }

    private byte[] readHead(Uri uri, int n) {
        InputStream in = null;
        try {
            in = ctx.getContentResolver().openInputStream(uri);
            if (in == null) return new byte[0];
            byte[] buf = new byte[n];
            int got = 0;
            while (got < n) {
                int r = in.read(buf, got, n - got);
                if (r <= 0) break;
                got += r;
            }
            return got == n ? buf : java.util.Arrays.copyOf(buf, got);
        } catch (Exception e) {
            return new byte[0];
        } finally {
            if (in != null) try { in.close(); } catch (Exception ignored) { }
        }
    }

    private void onTreePicked(int res, Intent data) {
        if (res != Activity.RESULT_OK || data == null || data.getData() == null) {
            replyTree(false);
            return;
        }
        Uri uri = data.getData();
        try {
            ctx.getContentResolver().takePersistableUriPermission(uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (Exception e) {
            // 少数机型（部分国产 ROM 的"文件管理"）不支持持久授权，仍然可以本次会话使用
            Log.w(TAG, "takePersistable failed, session-only", e);
        }
        treeUri = uri;
        saveTreeUri(uri);
        boolean ok = false;
        try { ok = folderUri(true) != null; } catch (Exception e) { Log.w(TAG, "mkdir on pick failed", e); }
        Log.i(TAG, "tree picked: " + uri + " ok=" + ok);
        replyTree(ok);
    }

    private void replyTree(boolean ok) {
        if (web == null) return;
        final String js = "window.__maoTreePicked&&window.__maoTreePicked(" + ok + ")";
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try { web.evaluateJavascript(js, null); } catch (Exception ignored) { }
            }
        });
    }

    private void reply(String text) {
        replyPicked(text, null);
    }

    /** 文件选择结果：text + metaJson（{kind,name,photos,err?}）。meta 为 null 视为取消 */
    private void replyPicked(String text, String metaJson) {
        if (web == null) return;
        final String js = "window.__maoBackupPicked&&window.__maoBackupPicked("
                + JSONObject.quote(text == null ? "" : text)
                + "," + (metaJson == null ? "null" : JSONObject.quote(metaJson)) + ")";
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try { web.evaluateJavascript(js, null); } catch (Exception ignored) { }
            }
        });
    }

    /* ==================== SAF 内部 ==================== */

    private SharedPreferences prefs() {
        return ctx.getSharedPreferences(PREF, Context.MODE_PRIVATE);
    }

    private Uri loadTreeUri() {
        try {
            String s = prefs().getString(PREF_TREE, null);
            return s == null ? null : Uri.parse(s);
        } catch (Exception e) {
            return null;
        }
    }

    private void saveTreeUri(Uri u) {
        try { prefs().edit().putString(PREF_TREE, u.toString()).apply(); } catch (Exception ignored) { }
    }

    /** 授权根对应的 document uri */
    private Uri rootDoc() {
        if (treeUri == null) return null;
        return DocumentsContract.buildDocumentUriUsingTree(
                treeUri, DocumentsContract.getTreeDocumentId(treeUri));
    }

    /** 子目录「AI猫记」；create=true 时不存在就建 */
    private Uri folderUri(boolean create) {
        Uri root = rootDoc();
        if (root == null) return null;
        return childDir(root, FOLDER, create);
    }

    private Uri childDir(Uri parent, String name, boolean create) {
        Uri exist = findChild(parent, name);
        if (exist != null) return exist;
        if (!create) return null;
        try {
            return DocumentsContract.createDocument(ctx.getContentResolver(), parent,
                    DocumentsContract.Document.MIME_TYPE_DIR, name);
        } catch (Exception e) {
            Log.w(TAG, "create dir failed: " + name, e);
            return null;
        }
    }

    /** 在 parent 下按显示名找子项（文件或目录） */
    private Uri findChild(Uri parent, String name) {
        for (Child c : listChildren(parent)) {
            if (name.equals(c.name)) {
                return DocumentsContract.buildDocumentUriUsingTree(treeUri, c.id);
            }
        }
        return null;
    }

    private static class Child {
        String id;
        String name;
        String mime;
        long modified;
    }

    private List<Child> listChildren(Uri parent) {
        List<Child> out = new ArrayList<Child>();
        Cursor c = null;
        try {
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(
                    treeUri, DocumentsContract.getDocumentId(parent));
            c = ctx.getContentResolver().query(children, CHILD_PROJ, null, null, null);
            if (c == null) return out;
            while (c.moveToNext()) {
                Child x = new Child();
                x.id = c.getString(0);
                x.name = c.getString(1);
                x.mime = c.getString(2);
                x.modified = c.getLong(3);
                out.add(x);
            }
        } catch (Exception e) {
            Log.w(TAG, "listChildren failed", e);
        } finally {
            if (c != null) try { c.close(); } catch (Exception ignored) { }
        }
        return out;
    }

    /** 写文件：有则覆盖，无则新建。固定名 = 永远只有一份 */
    private String writeFile(Uri parent, String name, String json) throws Exception {
        Uri target = findChild(parent, name);
        if (target == null) {
            target = DocumentsContract.createDocument(ctx.getContentResolver(), parent,
                    "application/json", name);
        }
        if (target == null) return "写入失败：系统没给文件位置";
        OutputStream os = null;
        try {
            os = ctx.getContentResolver().openOutputStream(target, "wt");
            if (os == null) return "写入失败：文件打不开";
            os.write(json.getBytes(StandardCharsets.UTF_8));
            os.flush();
        } finally {
            if (os != null) try { os.close(); } catch (Exception ignored) { }
        }
        return "ok";
    }

    private String readFile(Uri f) throws Exception {
        InputStream in = ctx.getContentResolver().openInputStream(f);
        if (in == null) return "";
        try { return readAll(in); } finally { try { in.close(); } catch (Exception ignored) { } }
    }

    private int deleteJsonIn(Uri dir) {
        int n = 0;
        for (Child c : listChildren(dir)) {
            if (c.name == null) continue;
            if (DocumentsContract.Document.MIME_TYPE_DIR.equals(c.mime)) continue;
            String lower = c.name.toLowerCase(java.util.Locale.US);
            if (!lower.endsWith(".json") && !lower.endsWith(".zip")) continue;
            try {
                Uri u = DocumentsContract.buildDocumentUriUsingTree(treeUri, c.id);
                if (DocumentsContract.deleteDocument(ctx.getContentResolver(), u)) n++;
            } catch (Exception e) {
                Log.w(TAG, "delete failed: " + c.name, e);
            }
        }
        return n;
    }

    /** 同一周重复归档、同一分钟重复恢复，都写到同一个文件上，不堆副本 */
    private static String versionName(boolean week) {
        java.text.SimpleDateFormat f = new java.text.SimpleDateFormat(
                week ? "yyyyMMdd" : "yyyyMMdd-HHmm", java.util.Locale.US);
        return (week ? WEEK_PREFIX : BEFORE_PREFIX) + f.format(new java.util.Date()) + ".json";
    }

    private void pruneVersions(Uri ver, boolean week) {
        String prefix = week ? WEEK_PREFIX : BEFORE_PREFIX;
        int keep = week ? KEEP_WEEK : KEEP_BEFORE;
        try {
            List<Child> mine = new ArrayList<Child>();
            for (Child c : listChildren(ver)) {
                if (c.name != null && c.name.startsWith(prefix)) mine.add(c);
            }
            java.util.Collections.sort(mine, new java.util.Comparator<Child>() {
                @Override public int compare(Child a, Child b) {
                    return Long.compare(b.modified, a.modified);
                }
            });
            for (int i = keep; i < mine.size(); i++) {
                try {
                    Uri u = DocumentsContract.buildDocumentUriUsingTree(treeUri, mine.get(i).id);
                    DocumentsContract.deleteDocument(ctx.getContentResolver(), u);
                } catch (Exception e) {
                    Log.w(TAG, "prune failed", e);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "pruneVersions failed", e);
        }
    }

    /* ==================== 完整备份工具（zip 读写） ==================== */

    /** 把 zip 解到私有目录，返回 backup.json 文本（没有则 null）；媒体条目名记进 extractedMedia */
    private String extractZip(InputStream in, String displayName) throws Exception {
        File dir = new File(ctx.getFilesDir(), RESTORE_DIR);
        deleteRecursive(dir);
        if (!dir.exists()) dir.mkdirs();
        extractedMedia.clear();
        String json = null;
        ZipInputStream zis = new ZipInputStream(new BufferedInputStream(in));
        byte[] buf = new byte[16384];
        int count = 0;
        long total = 0;
        try {
            ZipEntry e;
            while ((e = zis.getNextEntry()) != null) {
                String name = e.getName();
                if (name == null) continue;
                count++;
                if (count > 800) throw new Exception("zip 条目过多");
                if ("backup.json".equals(name)) {
                    ByteArrayOutputStream bos = new ByteArrayOutputStream();
                    int n; int sz = 0;
                    while ((n = zis.read(buf)) > 0) {
                        sz += n; total += n;
                        if (sz > MAX_BYTES) throw new Exception("backup.json 过大");
                        bos.write(buf, 0, n);
                    }
                    json = new String(bos.toByteArray(), StandardCharsets.UTF_8);
                } else if (name.startsWith("media/") && validMediaName(name)) {
                    File out = new File(dir, mediaFileOf(name));
                    FileOutputStream fo = new FileOutputStream(out);
                    long sz = 0;
                    try {
                        int n;
                        while ((n = zis.read(buf)) > 0) {
                            sz += n; total += n;
                            if (sz > 300L * 1024 * 1024 || total > 1024L * 1024 * 1024) throw new Exception("媒体过大");
                            fo.write(buf, 0, n);
                        }
                    } finally {
                        try { fo.close(); } catch (Exception ignored) { }
                    }
                    extractedMedia.add(name);
                }
                zis.closeEntry();
            }
        } finally {
            try { zis.close(); } catch (Exception ignored) { }
        }
        Log.i(TAG, "extractZip " + displayName + " json=" + (json == null ? 0 : json.length()) + " media=" + extractedMedia.size() + " total=" + total);
        return json;
    }

    /** 写二进制文件（有则覆盖，无则新建）：用于 zip */
    private String writeFileFrom(Uri parent, String name, File src, String mime) throws Exception {
        Uri target = findChild(parent, name);
        if (target == null) {
            target = DocumentsContract.createDocument(ctx.getContentResolver(), parent, mime, name);
        }
        if (target == null) return "写入失败：系统没给文件位置";
        OutputStream os = null;
        FileInputStream fis = null;
        try {
            os = ctx.getContentResolver().openOutputStream(target, "wt");
            if (os == null) return "写入失败：文件打不开";
            fis = new FileInputStream(src);
            byte[] buf = new byte[65536];
            int n;
            while ((n = fis.read(buf)) > 0) os.write(buf, 0, n);
            os.flush();
        } finally {
            if (fis != null) try { fis.close(); } catch (Exception ignored) { }
            if (os != null) try { os.close(); } catch (Exception ignored) { }
        }
        return "ok";
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRecursive(k);
        }
        try { f.delete(); } catch (Throwable ignored) { }
    }

    /* ==================== 工具 ==================== */

    private static String readAll(InputStream in) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        int total = 0;
        while ((n = in.read(buf)) > 0) {
            total += n;
            if (total > MAX_BYTES) break;
            bos.write(buf, 0, n);
        }
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String shortMsg(Throwable e) {
        String m = e.getMessage();
        if (m == null || m.isEmpty()) m = e.getClass().getSimpleName();
        return m.length() > 60 ? m.substring(0, 60) : m;
    }
}
