package com.maoyan.maoyu;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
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
    /** 主备份固定文件名：一份就够，多了用户不知道选哪个 */
    private static final String MAIN_NAME = Brand.dir() + "备份.json";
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

    /** 读主备份。返回内容 / "" / "NEED_TREE" */
    @JavascriptInterface
    public String load() {
        if (!treeReady()) return "NEED_TREE";
        try {
            Uri folder = folderUri(false);
            if (folder == null) return "";
            Uri f = findChild(folder, MAIN_NAME);
            if (f == null) return "";
            String s = readFile(f);
            Log.i(TAG, "load " + s.length() + " chars");
            return s;
        } catch (Exception e) {
            Log.w(TAG, "load failed", e);
            return "";
        }
    }

    @JavascriptInterface
    public String info() {
        if (treeUri == null) return "尚未选择备份位置";
        return "文档/" + FOLDER + "/" + MAIN_NAME;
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
        if (!treeReady()) return -1;
        int n = 0;
        try {
            Uri folder = folderUri(false);
            if (folder == null) return 0;
            n += deleteJsonIn(folder);
            Uri ver = childDir(folder, VER_DIR, false);
            if (ver != null) n += deleteJsonIn(ver);
        } catch (Exception e) {
            Log.w(TAG, "clearAll failed", e);
        }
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
                            Uri start = DocumentsContract.buildDocumentUri(
                                    "com.android.externalstorage.documents",
                                    "primary:" + Environment.DIRECTORY_DOCUMENTS + "/" + FOLDER);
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
        String text = "";
        try {
            InputStream in = ctx.getContentResolver().openInputStream(data.getData());
            if (in != null) {
                try { text = readAll(in); } finally { in.close(); }
            }
        } catch (Exception e) {
            Log.w(TAG, "read picked failed", e);
        }
        reply(text);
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
        if (web == null) return;
        final String js = "window.__maoBackupPicked&&window.__maoBackupPicked("
                + JSONObject.quote(text == null ? "" : text) + ")";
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
            if (!c.name.toLowerCase(java.util.Locale.US).endsWith(".json")) continue;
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

    private static String shortMsg(Exception e) {
        String m = e.getMessage();
        if (m == null || m.isEmpty()) m = e.getClass().getSimpleName();
        return m.length() > 60 ? m.substring(0, 60) : m;
    }
}
