package com.maoyan.maoyu;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.webkit.ConsoleMessage;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.JavascriptInterface;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;

/**
 * 测试壳：把 uni-app 的 H5 产物装进 assets，用 WebView 当容器跑起来。
 *
 * 为什么不用 file:// 直接打开 index.html：
 *   Vite 打出来的资源路径是绝对的（/assets/index-xxx.js），file:// 下会解析到
 *   文件系统根目录，直接白屏；而且 file:// 的 origin 是 null，localStorage 受限，
 *   引擎配置和记忆都会丢。所以这里注册一个虚拟域名 http://app.local/，
 *   在 shouldInterceptRequest 里从 assets 读盘——绝对路径能解析，origin 也正常。
 *
 * 这个壳只用于在模拟器/真机上验证界面与交互，不是上架包；
 * 正式包仍需走 HBuilderX（App-Plus 运行时 + 原生插件）。
 */
public class MainActivity extends Activity {

    private static final String TAG = "MaoApp";
    /** 正式包（debuggable=false）静默全部日志与 WebView 远程调试，只在调试包里打开 */
    private static boolean DBG = false;
    private static final String HOST = "app.local";
    private static final String BASE = "http://" + HOST + "/";
    /** 前置相机拍的照片走这条同源路径回给页面，见 shouldInterceptRequest */
    private static final String SHOT_PREFIX = "__shot/";
    /** 系统相机刚录的那段视频：单独前缀，MIME 要按 video/mp4 回 */
    private static final String VIDEO_PREFIX = "__vid/";
    private static final int REQ_SELFIE = 4002;
    private static final int REQ_CAMERA = 1002;
    /** H5 里 <input type="file"> 打开的选择器 */
    private static final int REQ_FILE = 4003;
    /** 注意：不能再用 4004 —— 它和 BackupStore.REQ_TREE(4004) 撞了：
     *  选完备份文件夹回来会被这里当录像结果吃掉，__maoTreePicked 永远不回调，
     *  「导出备份」卡死无提示（2026-12-19 真机实测）。 */
    private static final int REQ_VIDEO_CAPTURE = 4005;
    private static final int REQ_VIDEO_PERM = 1004;
    /* ===== 系统相机直调（84/85 号方案）===== */
    private static final String CAM_PREF = "mao_cam_prefs";
    private static final String K_SYS_PHOTO = "sys_photo";       // 默认 true
    private static final String K_SYS_VIDEO = "sys_video";       // 默认 true
    private static final String K_PEND_PHOTO = "pending_photo_uri";
    private static final String K_PEND_VIDEO = "pending_video_uri";
    /** 系统相机期间本进程被系统回收、回来时页面是全新的一次启动：结果先存这里，由首页启动后来取 */
    private static final String K_CAM_RESULT = "cam_result";
    /** 系统相机返回“取消”但占位里其实有内容（未点 ✓ 就返回）：不删，存这里等用户选 保存/不要了 */
    private static final String K_CAM_RECOVER = "cam_recover";
    private static final int SYS_VIDEO_MAX_SEC = 60;
    private static final long SYS_VIDEO_MAX_BYTES = 80L * 1024 * 1024;
    private static final int SYS_PHOTO_MAX_EDGE = 2048;
    private static final int SYS_PHOTO_JPEG_QUALITY = 90;
    /**
     * 系统相机直调要的权限请求码（Android 文档：本应用 manifest 声明了 CAMERA 却没授权时，
     * 起 ACTION_IMAGE_CAPTURE / VIDEO_CAPTURE 会直接 SecurityException → 所以先要自己的 CAMERA；
     * 实测 VIDEO_CAPTURE 只要 CAMERA，不要 RECORD_AUDIO（模拟器 API36 验证））。
     */
    private static final int REQ_SYS_PERM_PHOTO = 1006;
    private static final int REQ_SYS_PERM_VIDEO = 1007;
    /** 与 tokens.css 的 --paper 一致，避免状态栏出现一条突兀的白边 */
    private static final int PAPER = 0xFFF3EEE4;
    /**
     * 状态栏单独用一个色。
     * 对话页去掉了导航栏（navigationStyle: custom），页面最顶上就是取景画面，
     * 它在最顶端的实际颜色是 #f6f1e6（纸色 + 一层窗光），比 --paper 亮三级。
     * 状态栏仍刷 PAPER 的话，屏幕最顶上会留一条深一点的横带 —— 正是用户说的"白框"。
     */
    private static final int STATUS = 0xFFF6F1E6;

    private WebView web;
    /** H5 发起的摄像头/麦克风请求，等系统权限授完再放行 */
    private PermissionRequest pendingRequest;
    /** 本机备份：写文档目录 + 选文件读回 */
    private BackupStore backup;
    /** 面对面传备份：同 Wi-Fi 下 UDP 发现 + TCP 加密传 zip（只监听本地，不要任何新权限） */
    private NativeNearby nearby;
    private VoiceBridge voiceBridge;
    private ReminderBridge reminderBridge;
    /** 「完全不联网」总开关（NativeApp.setOffline）：开着时 WebView 层拦掉一切非本地请求 */
    private volatile boolean offlineLock = false;
    /**
     * H5 的 <input type="file"> 回调。
     *
     * WebView 默认**不支持**文件选择：不重写 onShowFileChooser 的话，
     * 页面里 input.click() 什么都不会发生——实测医嘱页「拍下医嘱」点了没反应，
     * 这条路一直是死的。这里补上，并把「拍照」放进同一张选择器。
     */
    private android.webkit.ValueCallback<android.net.Uri[]> fileCb;
    /** 拍照先插一条空的 MediaStore 记录拿输出 Uri，拍完再从回调里认领 */
    private android.net.Uri pendingCapture;
    /** 系统相机录视频的输出目标：有些 ROM 录完不回 data Uri，只能靠它 */
    private android.net.Uri pendingVideoCapture;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);

        Window win = getWindow();
        // ADJUST_RESIZE 只对 Android 10 及以下有效，新系统靠下面的 insets 手动让位
        win.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        if (Build.VERSION.SDK_INT >= 21) {
            win.setStatusBarColor(STATUS);
            win.setNavigationBarColor(PAPER);
            // 浅色状态栏 → 图标要用深色
            win.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        }

        // 调试包才打开 WebView 远程调试（adb forward 后可用 CDP 定位元素）；
        // 正式包 debuggable=false → DBG=false，远程调试关闭，任何人插 USB 都读不到 App 数据。
        DBG = (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (Build.VERSION.SDK_INT >= 19) {
            WebView.setWebContentsDebuggingEnabled(DBG);
        }

        final FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(PAPER);
        web = new WebView(this);
        web.setBackgroundColor(PAPER);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        /**
         * 键盘让位。
         *
         * Android 15 起系统强制 edge-to-edge，Android 16（本机模拟器 API 36）
         * 连 opt-out 都取消了 —— 结果就是 adjustResize 完全不生效，
         * 实测键盘弹出后输入框被整个盖住，连页面都不动一下。
         *
         * 所以这里自己读 WindowInsets：拿到键盘高度，把 WebView 的底边距顶上去。
         * WebView 真的变矮，页面才会触发重排、把输入框挪到键盘上方。
         */
        if (Build.VERSION.SDK_INT >= 30) {
            win.setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                private int lastTop = -1;
                private int lastBottom = -1;

                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                    int ime = insets.getInsets(WindowInsets.Type.ime()).bottom;
                    int top = bars.top;
                    int bottom = Math.max(ime, bars.bottom);
                    if (top != lastTop || bottom != lastBottom) {
                        lastTop = top;
                        lastBottom = bottom;
                        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) web.getLayoutParams();
                        lp.topMargin = top;
                        lp.bottomMargin = bottom;
                        web.setLayoutParams(lp);
                        if (DBG) Log.i(TAG, "insets top=" + top + " bottom=" + bottom);
                    }
                    return insets;
                }
            });
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        // uni-app 的引擎设置、猫记忆、聊天记录全在 localStorage / IndexedDB 里
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        // 语音点播是用户点气泡触发的，个别机型仍会判定为"非手势"，这里放开
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setUserAgentString(s.getUserAgentString() + " MaoAppShell/0.9");
        // 本地服务（localhost:8788 走 adb reverse）是 http，需要允许明文
        s.setSupportZoom(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                String url = req.getUrl().toString();
                // 「完全不联网」：app.local 以外的请求一律 403，不给 WebView 发起外连的机会（本地资源/前置相机照常）。
                // 口径是「App 自身不发起联网」：点官网/地图由系统浏览器打开（NativeApp.openUrl/openMap），不在此列。
                if (offlineLock && !url.startsWith(BASE)) {
                    return new WebResourceResponse("text/plain", "utf-8", 403, "Offline", null,
                            new java.io.ByteArrayInputStream(new byte[0]));
                }
                if (!url.startsWith(BASE)) return null;   // 外网/本地服务放行
                String path = url.substring(BASE.length());
                int cut = path.length();
                int q = path.indexOf('?');
                if (q >= 0 && q < cut) cut = q;
                int h = path.indexOf('#');
                if (h >= 0 && h < cut) cut = h;
                path = path.substring(0, cut);
                if (path.isEmpty()) path = "index.html";

                // 前置相机刚拍的那张：从 cache 直接吐流，页面拿到的是同源 URL，
                // 既能给 <image> 显示，也能被 moments 的 compress/fetch 读走。
                if (path.startsWith(SHOT_PREFIX)) {
                    String name = path.substring(SHOT_PREFIX.length());
                    if (name.matches("[A-Za-z0-9_.-]+")) {
                        File f = new File(new File(getCacheDir(), "shots"), name);
                        if (f.isFile()) {
                            try {
                                return new WebResourceResponse("image/jpeg", null,
                                        200, "OK", null, new FileInputStream(f));
                            } catch (IOException e) {
                                if (DBG) Log.w(TAG, "shot read fail " + name);
                            }
                        }
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
                }
                if (path.startsWith(VIDEO_PREFIX)) {
                    String name = path.substring(VIDEO_PREFIX.length());
                    if (name.matches("[A-Za-z0-9_.-]+")) {
                        File f = new File(new File(getCacheDir(), "shots"), name);
                        if (f.isFile()) {
                            try {
                                return new WebResourceResponse("video/mp4", null,
                                        200, "OK", null, new FileInputStream(f));
                            } catch (IOException e) {
                                if (DBG) Log.w(TAG, "video read fail " + name);
                            }
                        }
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
                }

                try {
                    return asset("www/" + path, path);
                } catch (IOException e) {
                    // hash 路由下刷新子页面时磁盘上没有对应文件，回落首页
                    try {
                        return asset("www/index.html", "index.html");
                    } catch (IOException e2) {
                        if (DBG) Log.w(TAG, "miss " + path);
                        return null;
                    }
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u.toString().startsWith(BASE)) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception e) {
                    if (DBG) Log.w(TAG, "no handler for " + u);
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, android.webkit.WebResourceError err) {
                if (DBG) Log.e(TAG, "weberror " + req.getUrl() + " -> " + err.getDescription());
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                // getUserMedia（摄像头对准猫）在 WebView 里不会自动弹窗，必须显式 grant。
                // 但如果系统权限还没给，光 grant 是空的 —— 先存起来，等用户授完再放行。
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (hasCameraAudio()) {
                            request.grant(request.getResources());
                        } else {
                            pendingRequest = request;
                            askRuntimePermissions();
                        }
                    }
                });
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                if (DBG) Log.i(TAG, "[js] " + m.message() + "  @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }

            /**
             * H5 里 <input type="file"> 被点击。
             *
             * 默认实现什么都不做，所以页面上表现为「点了没反应」。
             * 这里做两件事：
             *   1) 用 params.createIntent() 给出「选文件/选相册」
             *   2) API 29+ 再塞一个「拍照」候选，拍完直接写进 MediaStore
             *      —— 医嘱页第一屏就是拍照，不能让用户先退出 App 拍再回来选
             */
            @Override
            public boolean onShowFileChooser(WebView view,
                                             android.webkit.ValueCallback<android.net.Uri[]> cb,
                                             android.webkit.WebChromeClient.FileChooserParams params) {
                if (fileCb != null) {
                    fileCb.onReceiveValue(null);
                    fileCb = null;
                }
                fileCb = cb;
                try {
                    Intent pick = params.createIntent();
                    // 顺便整理成单选：后端只接一张原图
                    pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, false);

                    pendingCapture = null;
                    if (Build.VERSION.SDK_INT >= 29) {
                        pendingCapture = newCaptureTarget();
                        if (pendingCapture != null) {
                            Intent cap = new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE);
                            cap.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, pendingCapture);
                            cap.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                            pick.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cap});
                        }
                    }
                    startActivityForResult(pick, REQ_FILE);
                    return true;
                } catch (Throwable t) {
                    if (DBG) Log.e(TAG, "filechooser failed: " + t);
                    fileCb = null;
                    pendingCapture = null;
                    return false;
                }
            }
        });

        // 注意：这里不预先申请相机/麦克风。一启动就弹"允许拍照"很吓人，
        // 而且绝大多数聊天并不用摄像头。等 H5 真调 getUserMedia 时再申请。

        /**
         * 备份桥：把整份 localStorage 快照存到手机公共文档目录。
         * 必须赶在 loadUrl 之前挂上——首启那一次 restore 是同步发生的，
         * 页面脚本一跑起来就要能读到 NativeBackup。
         */
        backup = new BackupStore(this, web);
        web.addJavascriptInterface(backup, "NativeBackup");
        // 面对面传备份：只让 JS 动 start/stop，真正的收发在后台线程；负载就是「下载」里那份备份 zip
        nearby = new NativeNearby(this, web, backup);
        web.addJavascriptInterface(nearby, "NativeNearby");
        web.addJavascriptInterface(new CamBridge(), "NativeCam");
        // 存图到相册：H5 的 <a download> 在 WebView 里不生效，医嘱周报只能走原生落盘
        web.addJavascriptInterface(new SaveBridge(this), "NativeSave");
        // 分享给医生：WebView 里没有 navigator.share，必须调系统分享面板
        web.addJavascriptInterface(new ShareBridge(this), "NativeShare");
        // 一键拨号：医院电话要能直接拨，ACTION_DIAL 零权限
        web.addJavascriptInterface(new PhoneBridge(this), "NativePhone");
        // 导出 PDF：健康摘要给医生打印归档，原生 PdfDocument 合成 A4，不引第三方库
        web.addJavascriptInterface(new PdfBridge(this), "NativePdf");
        // 念一句：WebView 里没有 speechSynthesis，必须用系统 TextToSpeech。
        // 没有这个桥，"点气泡朗读"在默认安装包里是静默的。
        voiceBridge = new VoiceBridge(this, web);
        web.addJavascriptInterface(voiceBridge, "NativeVoice");
        // 到点提醒：系统闹钟 + 通知。没有它，锁屏时提醒永远不响（1.0.0 的致命缺陷）
        reminderBridge = new ReminderBridge(this);
        web.addJavascriptInterface(reminderBridge, "NativeReminder");
        // 后台存活引导：各家 ROM 的自启动/后台运行页面跳转（没有统一 API，只能按品牌试）
        web.addJavascriptInterface(new PowerHelper(this), "NativePower");
        // WebView 的 navigator.language 不跟随系统 locale（实测恒为 zh-CN），
        // 用这个桥把系统语言传给 H5，前端作为第一候选读取
        web.addJavascriptInterface(new LocaleBridge(this), "NativeLocale");
        // 应用自身操作：跳系统卸载确认。Android 没有"卸载前回调"，
        // 所以真正的数据处置必须在跳出去之前做完（见设置页"卸载前处理"）
        web.addJavascriptInterface(new AppBridge(), "NativeApp");
        /**
         * 端侧大模型桥：llama.cpp 跑 GGUF。
         * 只挂接口，不加载模型——模型要用户点"下载"或我们从备份恢复路径，
         * 启动就加载 1GB 会让冷启动多等十几秒。
         */
        // 只有推理引擎真的装进来了才向 H5 暴露 NativeLLM。
        // 纯台词库版（7MB，不带 libmaollm.so）不注入，H5 侧 hasNativeRuntime() 为 false，
        // 会老老实实走台词库，而不是以为有模型然后一路报错。
        if (LlamaBridge.ENGINE_OK) {
            web.addJavascriptInterface(new LlamaBridge(this, web), "NativeLLM");
        }

        web.loadUrl(BASE);
    }

    /**
     * 前置相机桥。
     * 页面跑在 http://app.local，不是安全上下文，navigator.mediaDevices 实测为 undefined，
     * 所以「和猫同框」只能原生做：open() 起 SelfieCamera，拍完把同源 URL 回调给页面。
     * open() 返回 false 表示这台设备没有摄像头，页面据此回退到系统相机。
     */
    public class CamBridge {
        @android.webkit.JavascriptInterface
        public boolean open() {
            return openWithHint(null);
        }

        /**
         * 带提示语的拍照。
         * 系统相机开（默认开、Android 10+、能轮到系统相机）→ 走手机自带相机（85 号方案「入口即模式」）；
         * 关掉 / 低版本 / 无系统相机 → 回自研 SelfieCamera（带提示语、无确认页）。
         */
        @android.webkit.JavascriptInterface
        public boolean openWithHint(String hint) {
            if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) return false;
            if (useSystemPhoto()) {
                runOnUiThread(new Runnable() {
                    @Override public void run() { startSystemPhoto(); }
                });
                return true;
            }
            pendingShotHint = hint;
            runOnUiThread(new Runnable() {
                @Override public void run() { startSelfieWithPerm(); }
            });
            return true;
        }

        /** 权限状态：0=已允许（系统相机模式不用我们 App 的相机/麦克风权限），1=可弹系统授权框，2=被永久拒绝 */
        @android.webkit.JavascriptInterface
        public int permState(String kind) {
            boolean video = "video".equals(kind);
            if (video ? useSystemVideo() : useSystemPhoto()) return 0;
            if (Build.VERSION.SDK_INT < 23) return 0;
            boolean mic = video;
            boolean camOk = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
            boolean micOk = !mic || checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (camOk && micOk) return 0;
            boolean rationale = shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
                    || (mic && shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO));
            return rationale ? 1 : 2;
        }

        /** 跳到本应用的系统设置页，让用户手动允许相机 / 麦克风（仅自研相机回退时需要） */
        @android.webkit.JavascriptInterface
        public void openSettings() {
            try {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception e) {
                if (DBG) Log.w(TAG, "open settings fail", e);
            }
        }

        @android.webkit.JavascriptInterface
        public boolean openVideo() {
            if (useSystemVideo()) {
                runOnUiThread(new Runnable() {
                    @Override public void run() { startSystemVideo(); }
                });
                return true;
            }
            runOnUiThread(new Runnable() {
                @Override public void run() { startVideoWithPerm(); }
            });
            return true;
        }

        /** 设置里「拍照用系统相机 / 录像用系统相机」两个开关（H5 localStorage → 原生持久化） */
        @android.webkit.JavascriptInterface
        public void setSystemCam(boolean photoOn, boolean videoOn) {
            try {
                camPrefs().edit().putBoolean(K_SYS_PHOTO, photoOn).putBoolean(K_SYS_VIDEO, videoOn).apply();
            } catch (Throwable ignored) { }
        }

        /** Android 10+ 才有免权限的 MediaStore 自建条目；低版本自动用自研相机 */
        @android.webkit.JavascriptInterface
        public boolean sysCameraOk() {
            return Build.VERSION.SDK_INT >= 29;
        }

        /** 把系统相机期间页面不在场的结果交回来（首页启动时取一次；取走即清） */
        @android.webkit.JavascriptInterface
        public String takeCamResult() {
            try {
                String r = camPrefs().getString(K_CAM_RESULT, "");
                if (r != null && r.length() > 0) camPrefs().edit().remove(K_CAM_RESULT).apply();
                return r == null ? "" : r;
            } catch (Throwable t) {
                return "";
            }
        }

        /** 取消未点 ✓ 但占位里有内容时的恢复类型："photo" / "video" / ""；占位已不在则顺手清掉 */
        @android.webkit.JavascriptInterface
        public String camRecoverKind() {
            try {
                String r = camPrefs().getString(K_CAM_RECOVER, "");
                if (r == null || r.length() == 0) return "";
                org.json.JSONObject o = new org.json.JSONObject(r);
                String k = o.optString("k", "");
                Uri uri = Uri.parse(o.optString("uri", ""));
                if (uri == null || !probeNonEmpty(uri)) {
                    clearCamRecover();
                    deleteUriQuiet(uri);
                    return "";
                }
                return k;
            } catch (Throwable t) {
                return "";
            }
        }

        /**
         * 用户选择「保存」：把占位里的内容按与点 ✓ 完全相同的处理收下。
         * mode=live：页面还在，处理完回调原 __onSelfie/__onVideo/__onVideoErr；
         * mode=late：进程被回收后的新页面，处理完存 cam_result 并通知 __onCamRecoverReady 取走补录。
         */
        @android.webkit.JavascriptInterface
        public void keepCamUnsaved(final String mode, final String kindArg) {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (camRecoverBusy) return;
                    camRecoverBusy = true;
                    boolean live = "live".equals(mode);
                    String k = kindArg == null ? "" : kindArg;
                    try {
                        String r = camPrefs().getString(K_CAM_RECOVER, "");
                        org.json.JSONObject o = new org.json.JSONObject(r);
                        Uri uri = Uri.parse(o.optString("uri", ""));
                        if (k.length() == 0) k = o.optString("k", "");
                        if (DBG) Log.i(TAG, "keepCamUnsaved mode=" + mode + " k=" + k + " uri=" + uri);
                        if ("photo".equals(k)) {
                            processSystemPhoto(uri, live);
                        } else if ("video".equals(k)) {
                            processSystemVideo(uri, live);
                        } else if (live) {
                            deliverKeepFailCancel(k);
                        }
                        if (!live) jsCallback("window.__onCamRecoverReady && window.__onCamRecoverReady()");
                    } catch (Throwable t) {
                        if (DBG) Log.w(TAG, "keepCamUnsaved fail", t);
                        if (live) deliverKeepFailCancel(k);
                    } finally {
                        clearCamRecover();
                        camRecoverBusy = false;
                    }
                }
            });
        }

        /** 用户选择「不要了」：删占位（连带相册文件）并清恢复状态 */
        @android.webkit.JavascriptInterface
        public void dropCamUnsaved() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    try {
                        Uri uri = camRecoverUri();
                        clearCamRecover();
                        deleteUriQuiet(uri);
                    } catch (Throwable ignored) { }
                }
            });
        }
    }

    /** 待生效的拍照提示语，权限回调后才真正起相机，所以要先存着 */
    private String pendingShotHint = null;
    /**
     * 这次系统相机是在"当前这个 Activity 实例 / 页面"里发起的（open 之后置 true，回来取结果时清掉）。
     * 系统相机占内存，华为会把后台的我们整个进程回收：回来是新进程/新 Activity，此值为 false。
     * 那时页面是重新加载的，旧的 __onVideo / __onSelfie 回调已经不在——直接把结果回调过去会丢，
     * 所以改存到 prefs，由首页启动后 takeCamResult() 取走补录（真机实测踩过：录完 3 秒视频没进瞬间）。
     */
    private boolean camArmed = false;
    /** keepCamUnsaved 防重入（JS 桥可能被连点） */
    private boolean camRecoverBusy = false;

    /* ==================== 系统相机直调（84/85 号方案） ==================== */

    private SharedPreferences camPrefs() {
        return getSharedPreferences(CAM_PREF, MODE_PRIVATE);
    }

    private boolean sysCameraApiOk() {
        return Build.VERSION.SDK_INT >= 29;
    }

    /** 拍照走系统相机？Android 10+、开关开（默认开）、系统相机能轮到（Intent 可解析） */
    private boolean useSystemPhoto() {
        try {
            if (!sysCameraApiOk()) return false;
            if (!camPrefs().getBoolean(K_SYS_PHOTO, true)) return false;
            return new Intent(MediaStore.ACTION_IMAGE_CAPTURE).resolveActivity(getPackageManager()) != null;
        } catch (Throwable t) {
            return false;
        }
    }

    /** 录像走系统相机？ */
    private boolean useSystemVideo() {
        try {
            if (!sysCameraApiOk()) return false;
            if (!camPrefs().getBoolean(K_SYS_VIDEO, true)) return false;
            return new Intent(MediaStore.ACTION_VIDEO_CAPTURE).resolveActivity(getPackageManager()) != null;
        } catch (Throwable t) {
            return false;
        }
    }

    private void startSelfieWithPerm() {
        if (Build.VERSION.SDK_INT >= 23
                && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
        } else {
            startSelfie();
        }
    }

    private void startVideoWithPerm() {
        if (Build.VERSION.SDK_INT >= 23
                && (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)) {
            requestPermissions(new String[]{Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO}, REQ_VIDEO_PERM);
        } else {
            startVideo();
        }
    }

    private void deleteUriQuiet(Uri uri) {
        if (uri == null) return;
        try { getContentResolver().delete(uri, null, null); } catch (Throwable ignored) { }
    }

    private void dropPending(String key, Uri uri) {
        try { camPrefs().edit().remove(key).apply(); } catch (Throwable ignored) { }
        deleteUriQuiet(uri);
    }

    /** 系统拍照：先插一条 MediaStore 图片占位拿 URI，拍完由相机写进这条记录 */
    private void startSystemPhoto() {
        // manifest 声明了 CAMERA 就必须自己先拿到，否则起系统相机会 SecurityException（模拟器 API36 实测）+ 文档明示
        if (Build.VERSION.SDK_INT >= 23
                && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_SYS_PERM_PHOTO);
            return;
        }
        Uri out = null;
        try {
            out = newCaptureTarget();
            if (out == null) { startSelfieWithPerm(); return; }
            camPrefs().edit().putString(K_PEND_PHOTO, out.toString()).apply();
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(MediaStore.EXTRA_OUTPUT, out);
            i.putExtra("android.intent.extra.quickCapture", true);
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (i.resolveActivity(getPackageManager()) == null) {
                dropPending(K_PEND_PHOTO, out);
                startSelfieWithPerm();
                return;
            }
            try { camPrefs().edit().remove(K_CAM_RESULT).apply(); } catch (Throwable ignored) { }
            camArmed = true;
            startActivityForResult(i, REQ_SELFIE);
        } catch (Exception e) {
            if (DBG) Log.w(TAG, "system photo start fail", e);
            dropPending(K_PEND_PHOTO, out);
            startSelfieWithPerm();
        }
    }

    /** 系统录像：占位 URI + 60 秒时长上限（华为实测 DURATION_LIMIT 有效；SIZE_LIMIT 华为不认，仅例行传） */
    private void startSystemVideo() {
        if (Build.VERSION.SDK_INT >= 23
                && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_SYS_PERM_VIDEO);
            return;
        }
        Uri out = null;
        try {
            out = newVideoTarget();
            if (out == null) { startVideoWithPerm(); return; }
            camPrefs().edit().putString(K_PEND_VIDEO, out.toString()).apply();
            Intent i = new Intent(MediaStore.ACTION_VIDEO_CAPTURE);
            i.putExtra(MediaStore.EXTRA_OUTPUT, out);
            i.putExtra(MediaStore.EXTRA_DURATION_LIMIT, SYS_VIDEO_MAX_SEC);
            i.putExtra(MediaStore.EXTRA_SIZE_LIMIT, SYS_VIDEO_MAX_BYTES);
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            if (i.resolveActivity(getPackageManager()) == null) {
                dropPending(K_PEND_VIDEO, out);
                startVideoWithPerm();
                return;
            }
            try { camPrefs().edit().remove(K_CAM_RESULT).apply(); } catch (Throwable ignored) { }
            camArmed = true;
            startActivityForResult(i, REQ_VIDEO_CAPTURE);
        } catch (Exception e) {
            if (DBG) Log.w(TAG, "system video start fail", e);
            dropPending(K_PEND_VIDEO, out);
            startVideoWithPerm();
        }
    }

    /** 页面已随进程回收而不在：把结果按 JSON 存起来，首页启动后 takeCamResult() 取走补录 */
    private void stashCamResult(String k, String p, long d, String c) {
        try {
            org.json.JSONObject o = new org.json.JSONObject();
            o.put("k", k);
            if (p != null) o.put("p", p);
            if (d > 0) o.put("d", d);
            if (c != null) o.put("c", c);
            camPrefs().edit().putString(K_CAM_RESULT, o.toString()).apply();
            if (DBG) Log.i(TAG, "stashCamResult " + o);
        } catch (Throwable ignored) { }
    }

    /** 占位 URI 里是否真有内容：只信读流（华为返回结果时 MediaStore 的 SIZE 恒为 NULL/0） */
    private boolean probeNonEmpty(Uri uri) {
        if (uri == null) return false;
        InputStream in = null;
        try {
            in = getContentResolver().openInputStream(uri);
            if (in == null) return false;
            byte[] b = new byte[16];
            return in.read(b) > 0;
        } catch (Throwable t) {
            return false;
        } finally {
            try { if (in != null) in.close(); } catch (Throwable ignored) { }
        }
    }

    /** 取消但占位有内容：先不删，存下恢复状态（live=当前页面/Activity 还在） */
    private void saveCamRecover(String kind, Uri uri, boolean live) {
        try {
            org.json.JSONObject o = new org.json.JSONObject();
            o.put("k", kind);
            o.put("uri", uri.toString());
            o.put("live", live);
            o.put("at", System.currentTimeMillis());
            camPrefs().edit().putString(K_CAM_RECOVER, o.toString()).apply();
            if (DBG) Log.i(TAG, "saveCamRecover " + kind + " live=" + live);
        } catch (Throwable ignored) { }
    }

    private Uri camRecoverUri() {
        try {
            String r = camPrefs().getString(K_CAM_RECOVER, "");
            if (r == null || r.length() == 0) return null;
            return Uri.parse(new org.json.JSONObject(r).optString("uri", ""));
        } catch (Throwable t) {
            return null;
        }
    }

    private void clearCamRecover() {
        try { camPrefs().edit().remove(K_CAM_RECOVER).apply(); } catch (Throwable ignored) { }
    }

    /** keep 处理意外失败时，live 的原 Promise 也要有回调收尾（不能挂死） */
    private void deliverKeepFailCancel(String kind) {
        if ("photo".equals(kind)) jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
        else jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
    }

    /** 系统相机拍照返回（取消但占位有内容时保留占位、交给保存/不要了弹窗） */
    private void finishSystemPhoto(int res, Uri uri) {
        final boolean armed = camArmed;
        camArmed = false;
        try { camPrefs().edit().remove(K_PEND_PHOTO).apply(); } catch (Throwable ignored) { }
        if (DBG) Log.i(TAG, "sysPhoto res=" + res + " uri=" + uri + " armed=" + armed);
        try {
            if (res == RESULT_OK) { processSystemPhoto(uri, armed); return; }
            if (probeNonEmpty(uri)) {
                saveCamRecover("photo", uri, armed);
                if (armed) jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
            } else {
                deleteUriQuiet(uri);
                if (armed) jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
            }
        } catch (Throwable t) {
            if (DBG) Log.w(TAG, "system photo finish fail", t);
            if (armed) jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
        }
    }

    /** 占位 → EXIF 转正 → 采样到长边 2048 / JPEG90 写 cache/shots → 同源 __shot 回调（live）或存 cam_result（late） */
    private void processSystemPhoto(Uri uri, boolean live) {
        try {
            if (uri == null) {
                if (live) jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
                return;
            }
            InputStream in = getContentResolver().openInputStream(uri);
            if (in == null) {
                deleteUriQuiet(uri);
                if (live) jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
                return;
            }
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            try {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            } finally { try { in.close(); } catch (Throwable ignored) { } }
            byte[] data = bos.toByteArray();
            if (data.length == 0) {
                deleteUriQuiet(uri);
                if (live) jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
                return;
            }
            int orientation = ExifInterface.ORIENTATION_NORMAL;
            try {
                ExifInterface ex = new ExifInterface(new ByteArrayInputStream(data));
                orientation = ex.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            } catch (Throwable ignored) { }
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(data, 0, data.length, o);
            int sample = 1;
            int longSide = Math.max(o.outWidth, o.outHeight);
            while (longSide / sample > SYS_PHOTO_MAX_EDGE) sample *= 2;
            BitmapFactory.Options o2 = new BitmapFactory.Options();
            o2.inSampleSize = sample;
            Bitmap bmp = BitmapFactory.decodeByteArray(data, 0, data.length, o2);
            File dir = new File(getCacheDir(), "shots");
            if (!dir.exists()) dir.mkdirs();
            File out = new File(dir, "shot-" + System.currentTimeMillis() + ".jpg");
            if (bmp != null) {
                Bitmap fixed = applyExifOrientation(bmp, orientation);
                FileOutputStream fos = new FileOutputStream(out);
                try { fixed.compress(Bitmap.CompressFormat.JPEG, SYS_PHOTO_JPEG_QUALITY, fos); } finally { fos.close(); }
                if (fixed != bmp) fixed.recycle();
                bmp.recycle();
            } else {
                FileOutputStream fos = new FileOutputStream(out);
                try { fos.write(data); } finally { fos.close(); }
            }
            // 相册里的占位记录保留（原片多一份备份），和自研相机"只进 App"不同
            String shotUrl = BASE + SHOT_PREFIX + out.getName();
            if (live) jsCallback("window.__onSelfie && window.__onSelfie('" + shotUrl + "')");
            else stashCamResult("photo", shotUrl, 0, null);
        } catch (Throwable t) {
            if (DBG) Log.w(TAG, "system photo process fail", t);
            if (live) jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
        }
    }

    private Bitmap applyExifOrientation(Bitmap src, int o) {
        Matrix m = new Matrix();
        switch (o) {
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: m.setScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_180: m.setRotate(180); break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL: m.setScale(1, -1); break;
            case ExifInterface.ORIENTATION_TRANSPOSE: m.setRotate(90); m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_90: m.setRotate(90); break;
            case ExifInterface.ORIENTATION_TRANSVERSE: m.setRotate(270); m.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_270: m.setRotate(270); break;
            default: return src;
        }
        try {
            Bitmap r = Bitmap.createBitmap(src, 0, 0, src.getWidth(), src.getHeight(), m, true);
            if (r != src) src.recycle();
            return r;
        } catch (Throwable t) {
            return src;
        }
    }

    /** 系统相机录像返回（取消但占位有内容时保留占位、交给保存/不要了弹窗） */
    private void finishSystemVideo(int res, Uri uri) {
        final boolean armed = camArmed;
        camArmed = false;
        try { camPrefs().edit().remove(K_PEND_VIDEO).apply(); } catch (Throwable ignored) { }
        if (DBG) Log.i(TAG, "sysVideo res=" + res + " uri=" + uri + " armed=" + armed);
        try {
            if (res == RESULT_OK) { processSystemVideo(uri, armed); return; }
            if (probeNonEmpty(uri)) {
                saveCamRecover("video", uri, armed);
                if (armed) jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
            } else {
                deleteUriQuiet(uri);
                if (armed) jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
            }
        } catch (Throwable t) {
            if (DBG) Log.w(TAG, "system video finish fail", t);
            if (armed) jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
        }
    }

    /** 占位视频校验：时长 >60s / 体积 >80MB 拒收（保留相册原片）；durMs<=0 损坏拒收并删占位；正常拷 cache/shots → 回调或 stash */
    private void processSystemVideo(Uri uri, boolean live) {
        try {
            if (uri == null) {
                if (live) jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
                return;
            }
            long size = -1;
            Cursor c = null;
            try {
                c = getContentResolver().query(uri, new String[]{OpenableColumns.SIZE}, null, null, null);
                if (c != null && c.moveToFirst()) size = c.getLong(0);
            } catch (Throwable ignored) { } finally { try { if (c != null) c.close(); } catch (Throwable ignored) { } }
            if (DBG) Log.i(TAG, "sysVideo size=" + size + " live=" + live);
            if (size == 0) {
                // 有的 ROM 返回结果时 MediaStore 的 SIZE 还没回填，先真读一遍，读不到才当空文件删
                long probe = 0;
                try (InputStream pi = getContentResolver().openInputStream(uri)) {
                    if (pi != null) { byte[] pb = new byte[8192]; int pn; while ((pn = pi.read(pb)) > 0) probe += pn; }
                } catch (Throwable ignored) { }
                if (DBG) Log.i(TAG, "sysVideo size0 probe=" + probe);
                if (probe == 0) {
                    deleteUriQuiet(uri);
                    if (live) jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
                    return;
                }
                size = probe;
            }
            long durMs = 0;
            MediaMetadataRetriever mmr = new MediaMetadataRetriever();
            try {
                mmr.setDataSource(this, uri);
                String d = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
                if (d != null) durMs = Long.parseLong(d);
            } catch (Throwable ignored) { } finally { try { mmr.release(); } catch (Throwable ignored) { } }
            if (DBG) Log.i(TAG, "sysVideo durMs=" + durMs);
            if (durMs <= 0) {
                // 没录完整/损坏的视频（如未 finalize 的 mp4）不能收进瞬间
                deleteUriQuiet(uri);
                if (live) jsCallback("window.__onVideoErr && window.__onVideoErr('broken')");
                else stashCamResult("err", null, 0, "broken");
                return;
            }
            if (durMs > (SYS_VIDEO_MAX_SEC + 1L) * 1000L) {
                if (live) jsCallback("window.__onVideoErr && window.__onVideoErr('too-long')");
                else stashCamResult("err", null, 0, "too-long");
                return;
            }
            if (size > SYS_VIDEO_MAX_BYTES) {
                if (live) jsCallback("window.__onVideoErr && window.__onVideoErr('too-large')");
                else stashCamResult("err", null, 0, "too-large");
                return;
            }
            InputStream in = getContentResolver().openInputStream(uri);
            if (in == null) {
                if (live) jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
                return;
            }
            File dir = new File(getCacheDir(), "shots");
            if (!dir.exists()) dir.mkdirs();
            File out = new File(dir, "vid_" + System.currentTimeMillis() + ".mp4");
            long copied = 0;
            boolean tooBig = false;
            FileOutputStream fos = new FileOutputStream(out);
            try {
                byte[] buf = new byte[131072];
                int n;
                while ((n = in.read(buf)) > 0) {
                    copied += n;
                    if (copied > SYS_VIDEO_MAX_BYTES) { tooBig = true; break; }
                    fos.write(buf, 0, n);
                }
            } finally {
                try { in.close(); } catch (Throwable ignored) { }
                try { fos.close(); } catch (Throwable ignored) { }
            }
            if (DBG) Log.i(TAG, "sysVideo copied=" + copied + " tooBig=" + tooBig);
            if (tooBig || copied == 0) {
                try { out.delete(); } catch (Throwable ignored) { }
                if (copied == 0) deleteUriQuiet(uri);
                if (live) jsCallback(tooBig ? "window.__onVideoErr && window.__onVideoErr('too-large')"
                        : "window.__onVideoCancel && window.__onVideoCancel()");
                else if (tooBig) stashCamResult("err", null, 0, "too-large");
                return;
            }
            long durSec = Math.round(durMs / 1000.0);
            String vidUrl = BASE + VIDEO_PREFIX + out.getName();
            if (live) jsCallback("window.__onVideo && window.__onVideo('" + vidUrl + "'," + durSec + ")");
            else stashCamResult("video", vidUrl, durSec, null);
        } catch (Throwable t) {
            if (DBG) Log.w(TAG, "system video process fail", t);
            if (live) jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
        }
    }

    private void startSelfie() {
        try {
            Intent i = new Intent(this, SelfieCamera.class);
            if (pendingShotHint != null && !pendingShotHint.isEmpty()) {
                i.putExtra("hint", pendingShotHint);
            }
            pendingShotHint = null;
            startActivityForResult(i, REQ_SELFIE);
        } catch (Exception e) {
            if (DBG) Log.w(TAG, "selfie start fail", e);
            jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
        }
    }

    private void startVideo() {
        try {
            /* 自己录：系统相机在华为上录完停在确认页，用户不点 ✓ 就被当取消，
               还会误导成「权限问题」。App 内录完点停止即保存，一步到位。 */
            startActivityForResult(new Intent(this, VideoRecordActivity.class), REQ_VIDEO_CAPTURE);
        } catch (Exception e) {
            if (DBG) Log.w(TAG, "video start fail", e);
            jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
        }
    }

    /** 在 UI 线程把结果丢回页面（WebView.evaluateJavascript 只能在 UI 线程调） */
    private void jsCallback(final String code) {
        if (web == null) return;
        web.post(new Runnable() {
            @Override public void run() {
                if (web != null) web.evaluateJavascript(code, null);
            }
        });
    }

    private boolean hasCameraAudio() {
        if (Build.VERSION.SDK_INT < 23) return true;
        return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    private WebResourceResponse asset(String assetPath, String logical) throws IOException {
        InputStream in = getAssets().open(assetPath);
        String m = mime(logical);
        // 文本必须声明编码，否则中文会变乱码；二进制传 null
        String enc = (m.startsWith("text/") || m.endsWith("javascript") || m.endsWith("json"))
                ? "utf-8" : null;
        // 本地壳资源一律 no-store：WebView 的 HTTP 缓存可能在装新包后仍吐旧 index.html（引用旧 chunk），
        // 用户看着"升级了还是旧版"（12-21 模拟器实测复现）。每次从 APK assets 现读最稳。
        java.util.Map<String, String> hdrs = new java.util.HashMap<>();
        hdrs.put("Cache-Control", "no-store, no-cache, must-revalidate");
        hdrs.put("Pragma", "no-cache");
        return new WebResourceResponse(m, enc, 200, "OK", hdrs, in);
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".gif")) return "image/gif";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".wav")) return "audio/wav";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".m4a")) return "audio/mp4";
        if (p.endsWith(".mp4")) return "video/mp4";
        if (p.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    /** 系统权限：不申请的话即使 WebView 里 grant 了，getUserMedia 仍拿不到设备 */
    private void askRuntimePermissions() {
        if (Build.VERSION.SDK_INT < 23) return;
        java.util.List<String> need = new java.util.ArrayList<String>();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
            need.add(Manifest.permission.CAMERA);
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
            need.add(Manifest.permission.RECORD_AUDIO);
        if (!need.isEmpty()) {
            requestPermissions(need.toArray(new String[0]), 1001);
        }
    }

    /**
     * 给摄像头准备一个输出位置：先插一条空的 MediaStore 记录拿到 Uri。
     * API 29+ 写自己刚插入的记录不需要运行时权限。
     */
    private android.net.Uri newCaptureTarget() {
        try {
            android.content.ContentValues v = new android.content.ContentValues();
            v.put(android.provider.MediaStore.Images.Media.DISPLAY_NAME,
                    Brand.dir() + "_" + System.currentTimeMillis() + ".jpg");
            v.put(android.provider.MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            v.put(android.provider.MediaStore.Images.Media.RELATIVE_PATH,
                    android.os.Environment.DIRECTORY_PICTURES + "/" + Brand.dir());
            return getContentResolver().insert(
                    android.provider.MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
        } catch (Throwable t) {
            return null;
        }
    }

    /** 把选择器/拍照的结果交还给 H5 的那个 <input> */
    private void deliverFileChoice(int res, Intent data) {
        if (fileCb == null) {
            if (DBG) Log.w(TAG, "filecb gone, drop result");
            return;
        }
        android.net.Uri picked = null;
        if (res == RESULT_OK && data != null) {
            if (data.getData() != null) {
                picked = data.getData();
            } else if (data.getClipData() != null && data.getClipData().getItemCount() > 0) {
                picked = data.getClipData().getItemAt(0).getUri();
            }
        }
        // 用相机拍完回来时 data 是空的，认领预先插入的那条记录
        if (picked == null && res == RESULT_OK) picked = pendingCapture;

        // 没被用上的空记录要删掉，否则图库里会留一张打不开的空图
        if (pendingCapture != null && !pendingCapture.equals(picked)) {
            try { getContentResolver().delete(pendingCapture, null, null); } catch (Throwable ignored) { }
        }
        pendingCapture = null;

        fileCb.onReceiveValue(picked == null ? null : new android.net.Uri[]{picked});
        fileCb = null;
    }

    private android.net.Uri newVideoTarget() {
        try {
            android.content.ContentValues v = new android.content.ContentValues();
            v.put(android.provider.MediaStore.Video.Media.DISPLAY_NAME,
                    Brand.dir() + "_" + System.currentTimeMillis() + ".mp4");
            v.put(android.provider.MediaStore.Video.Media.MIME_TYPE, "video/mp4");
            v.put(android.provider.MediaStore.Video.Media.RELATIVE_PATH,
                    android.os.Environment.DIRECTORY_MOVIES + "/" + Brand.dir());
            return getContentResolver().insert(
                    android.provider.MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v);
        } catch (Throwable t) {
            return null;
        }
    }

    /** 选备份文件的系统选择器回来的结果，交给备份桥读文本、再回传给 H5 */
    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_FILE) {
            deliverFileChoice(res, data);
            return;
        }
        if (req == REQ_VIDEO_CAPTURE || req == REQ_SELFIE) {
            if (DBG) Log.i(TAG, "camResult req=" + req + " res=" + res + " data=" + (data == null ? "null" : String.valueOf(data.getData())) + " pendV=" + camPrefs().getString(K_PEND_VIDEO, null) + " pendP=" + camPrefs().getString(K_PEND_PHOTO, null));
        }
        if (req == REQ_VIDEO_CAPTURE) {
            // 系统相机录像回来的（占位 URI 在 prefs 里）；没占位才是自研录像页的结果
            String pendV = null;
            try { pendV = camPrefs().getString(K_PEND_VIDEO, null); } catch (Throwable ignored) { }
            if (pendV != null) { finishSystemVideo(res, Uri.parse(pendV)); return; }
            String path = (res == RESULT_OK && data != null) ? data.getStringExtra(VideoRecordActivity.EXTRA_PATH) : null;
            if (path == null || !(new File(path)).isFile()) {
                jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
                return;
            }
            /* 文件已由录像页写进同一个 cache/shots，直接按同源 URL 回给页面，不再复制 */
            String name = new File(path).getName();
            long dur = (res == RESULT_OK && data != null) ? data.getLongExtra("duration", 0) : 0;
            jsCallback("window.__onVideo && window.__onVideo('" + BASE + VIDEO_PREFIX + name + "'," + dur + ")");
            return;
        }
        if (req == REQ_SELFIE) {
            // 系统相机拍照回来的（占位 URI 在 prefs 里）；没占位才是自研 SelfieCamera 的结果
            String pendP = null;
            try { pendP = camPrefs().getString(K_PEND_PHOTO, null); } catch (Throwable ignored) { }
            if (pendP != null) { finishSystemPhoto(res, Uri.parse(pendP)); return; }
            if (res == RESULT_OK && data != null) {
                String path = data.getStringExtra("path");
                if (path != null) {
                    // 只把文件名交出去：前半段由壳按 __shot/ 自己解析，页面拿到的永远是同源 URL
                    String name = new File(path).getName();
                    jsCallback("window.__onSelfie && window.__onSelfie('" + BASE + SHOT_PREFIX + name + "')");
                    return;
                }
            }
            jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
            return;
        }
        if (backup != null) backup.onActivityResult(req, res, data);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_SYS_PERM_PHOTO) {
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (ok) startSystemPhoto();
            else {
                Toast.makeText(this, "没给相机权限，拍不了", Toast.LENGTH_SHORT).show();
                jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
            }
            return;
        }
        if (code == REQ_SYS_PERM_VIDEO) {
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (ok) startSystemVideo();
            else {
                Toast.makeText(this, "没给相机权限，录不了", Toast.LENGTH_SHORT).show();
                jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
            }
            return;
        }
        if (code == REQ_CAMERA) {
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (ok) startSelfie();
            else jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
            return;
        }
        if (code == REQ_VIDEO_PERM) {
            boolean ok = true;
            for (int r : results) ok = ok && r == PackageManager.PERMISSION_GRANTED;
            if (ok) startVideo();
            else jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
            return;
        }
        if (code == 1001) {
            boolean allOk = true;
            for (int i = 0; i < results.length; i++) {
                boolean ok = results[i] == PackageManager.PERMISSION_GRANTED;
                allOk = allOk && ok;
                if (DBG) Log.i(TAG, "perm " + perms[i] + " -> " + (ok ? "granted" : "denied"));
            }
            // 把挂起的 getUserMedia 请求结掉：拒了就 deny，别让页面一直转圈
            if (pendingRequest != null) {
                if (allOk) pendingRequest.grant(pendingRequest.getResources());
                else pendingRequest.deny();
                pendingRequest = null;
            }
        }
    }

    /**
     * 返回键 / 系统返回手势的统一入口。
     *
     * 用户手势左右滑 = KEYCODE_BACK，和物理返回键走同一条路。
     * 优先级（必须先弹层、再页面、最后才退出）：
     *   1) 有弹层 → 关弹层
     *   2) 二级页 → uni.navigateBack
     *   3) 有 WebView history → goBack
     *   4) 一级页 → 第一次给"再滑一次退出"提示，2 秒内第二次才真退出
     */
    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        try {
            web.evaluateJavascript(
                "window.__backAction ? window.__backAction() : 'TAB'", value -> {
                // evaluateJavascript 回调拿到的是带引号的字符串字面量，
                // 用 trim + 去引号后严格 equals，比 contains 可靠（之前 contains 误判导致弹层直接退出）
                String act = value == null ? "" : value.trim().replace("\"", "").trim();
                if (DBG) android.util.Log.d("MaoBack", "action=" + act + " raw=" + value);

                runOnUiThread(() -> {
                    // 1) 弹层优先：关掉最上层，绝不退出
                    if ("SHEET".equals(act)) {
                        try {
                            web.evaluateJavascript(
                                "window.__closeSheet ? window.__closeSheet() : false", null);
                        } catch (Throwable ignored) { }
                        return;
                    }
                    // 2) 二级页：让 H5 退页面
                    //
                    // 必须调 window.__navBack，不能在这里直接写 uni.navigateBack：
                    // 真机上 window.uni 是个空壳（Object.keys 为空），navigateBack 是
                    // undefined，所以 `typeof uni!=='undefined' && uni.navigateBack` 恒为
                    // false —— 结果就是按返回键/边缘滑动什么都没发生，用户感觉"滑了没反应"。
                    // App.vue 里的 __navBack 在模块闭包内，能拿到真正的 uni 实例。
                    if ("PAGE".equals(act)) {
                        try {
                            web.evaluateJavascript(
                                "(function(){try{if(window.__navBack){window.__navBack();return true}"
                                    + "return false}catch(e){return false}})()", null);
                            return;
                        } catch (Throwable ignored) { }
                    }
                    // 3) WebView 自身历史
                    if (web.canGoBack()) { web.goBack(); return; }
                    // 4) 一级页：双击才退出
                    long now = System.currentTimeMillis();
                    if (now - lastBackAt < 2000) {
                        super.onBackPressed();
                    } else {
                        lastBackAt = now;
                        try {
                            web.evaluateJavascript(
                                "window.__backHint ? window.__backHint() : null", null);
                        } catch (Throwable ignored) { }
                    }
                });
            });
        } catch (Throwable t) {
            super.onBackPressed();
        }
    }

    // 上次返回键时间（双击退出窗口）
    private long lastBackAt = 0;

    /**
     * 应用自身的系统级操作。
     *
     * 只做一件事：把用户送到系统的卸载确认框前。
     * Android 没有"即将卸载"回调，所以数据处置必须在调用它之前完成——
     * 设置页的「卸载前处理」就是为此存在的，不是装饰。
     */
    private class AppBridge {
        /** 系统浏览器直达 http/https（仅这两类，防 file:/javascript: 注入）；true=已拉起 */
        @JavascriptInterface
        public boolean openUrl(final String url) {
            if (url == null) return false;
            final String u = url.trim();
            if (!(u.startsWith("http://") || u.startsWith("https://"))) return false;
            try {
                Intent it = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
                it.addCategory(Intent.CATEGORY_BROWSABLE);
                it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(it);
                return true;
            } catch (Exception e) {
                if (DBG) Log.w("AppBridge", "openUrl failed", e);
                return false;
            }
        }

        /** 调起地图找地点：先 geo: 交给系统地图 App（国内一般弹高德/百度/Petal），没有地图 App 再落网页地图 */
        @JavascriptInterface
        public boolean openMap(final String query) {
            final String q = query == null ? "" : query.trim();
            if (q.isEmpty()) return false;
            try {
                Intent geo = new Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=" + Uri.encode(q)));
                geo.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(geo);
                return true;
            } catch (Exception e) {
                if (DBG) Log.w("AppBridge", "geo failed, fallback to web map", e);
            }
            return openUrl("https://uri.amap.com/search?keyword=" + Uri.encode(q));
        }

        /** 「完全不联网」总开关（H5 offline-lock.syncOfflineToNative 每次启动/切换时同步过来） */
        @JavascriptInterface
        public boolean setOffline(final boolean on) {
            offlineLock = on;
            return true;
        }

        @JavascriptInterface
        public boolean uninstallSelf() {
            try {
                startActivity(new Intent(Intent.ACTION_DELETE,
                        Uri.parse("package:" + getPackageName())));
                return true;
            } catch (Exception e) {
                if (DBG) Log.w("AppBridge", "ACTION_DELETE failed, fallback to app details", e);
                try {
                    startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:" + getPackageName())));
                    return true;
                } catch (Exception ignored) {
                    return false;
                }
            }
        }
    }

    @Override
    protected void onDestroy() {
        try { if (nearby != null) nearby.shutdown(); } catch (Throwable ignored) { }
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
