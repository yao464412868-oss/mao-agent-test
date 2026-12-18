package com.maoyan.maoyu;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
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

import java.io.File;
import java.io.FileInputStream;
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
    private static final String HOST = "app.local";
    private static final String BASE = "http://" + HOST + "/";
    /** 前置相机拍的照片走这条同源路径回给页面，见 shouldInterceptRequest */
    private static final String SHOT_PREFIX = "__shot/";
    /** 系统相机刚录的那段视频：单独前缀，MIME 要按 video/mp4 回 */
    private static final String VIDEO_PREFIX = "__vid/";
    private static final int REQ_SELFIE = 4002;
    private static final int REQ_CAMERA = 1002;
    private static final int REQ_MIC = 1003;
    /** H5 里 <input type="file"> 打开的选择器 */
    private static final int REQ_FILE = 4003;
    private static final int REQ_VIDEO_CAPTURE = 4004;
    private static final int REQ_VIDEO_PERM = 1004;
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
    private VoiceBridge voiceBridge;
    private ReminderBridge reminderBridge;
    /** 语音识别：H5 按住说话时用，见 AsrBridge */
    private SpeechRecognizer asr;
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
    /** 权限还没授完时，等结果回来要不要接着开麦 */
    private boolean asrWanted;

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

        // 打开 WebView 远程调试：adb forward 之后可用 CDP 精确定位元素，
        // 免去"按截图猜坐标"点到隔壁 tab。
        // TODO 上架前关掉：正式包开着等于任何人插 USB 都能读 App 数据。
        if (Build.VERSION.SDK_INT >= 19) {
            WebView.setWebContentsDebuggingEnabled(true);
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
                        Log.i(TAG, "insets top=" + top + " bottom=" + bottom);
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
                                Log.w(TAG, "shot read fail " + name);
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
                                Log.w(TAG, "video read fail " + name);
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
                        Log.w(TAG, "miss " + path);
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
                    Log.w(TAG, "no handler for " + u);
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest req, android.webkit.WebResourceError err) {
                Log.e(TAG, "weberror " + req.getUrl() + " -> " + err.getDescription());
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
                Log.i(TAG, "[js] " + m.message() + "  @" + m.sourceId() + ":" + m.lineNumber());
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
                    Log.e(TAG, "filechooser failed: " + t);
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
        web.addJavascriptInterface(new CamBridge(), "NativeCam");
        web.addJavascriptInterface(new AsrBridge(), "NativeAsr");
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
         *
         * 自拍页顶部原本固定写"一起入框"，那是给"和猫同框"用的；
         * 健康记录里拍便便、伤口时看到这句会莫名其妙。
         * 提示语由调用方给，这里只负责带过去。
         */
        @android.webkit.JavascriptInterface
        public boolean openWithHint(String hint) {
            if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) return false;
            pendingShotHint = hint;
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (Build.VERSION.SDK_INT >= 23
                            && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                    } else {
                        startSelfie();
                    }
                }
            });
            return true;
        }

        /**
         * 录一段：WebView 里 <input type=file> 在部分国产 ROM 上直接没反应（华为实测），
         * 所以走系统相机 ACTION_VIDEO_CAPTURE，录完把文件复制进 cache 以同源 URL 回给页面。
         */
        /** 权限状态：0=已允许，1=可弹系统授权框，2=被永久拒绝（只能去系统设置开） */
        @android.webkit.JavascriptInterface
        public int permState(String kind) {
            if (Build.VERSION.SDK_INT < 23) return 0;
            boolean mic = "video".equals(kind);
            boolean camOk = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
            boolean micOk = !mic || checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
            if (camOk && micOk) return 0;
            boolean rationale = shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
                    || (mic && shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO));
            return rationale ? 1 : 2;
        }

        /** 跳到本应用的系统设置页，让用户手动允许相机 / 麦克风 */
        @android.webkit.JavascriptInterface
        public void openSettings() {
            try {
                Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception e) {
                Log.w(TAG, "open settings fail", e);
            }
        }

        @android.webkit.JavascriptInterface
        public boolean openVideo() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (Build.VERSION.SDK_INT >= 23
                            && (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
                            || checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)) {
                        requestPermissions(new String[]{Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO}, REQ_VIDEO_PERM);
                    } else {
                        startVideo();
                    }
                }
            });
            return true;
        }
    }

    /** 待生效的拍照提示语，权限回调后才真正起相机，所以要先存着 */
    private String pendingShotHint = null;

    private void startSelfie() {
        try {
            Intent i = new Intent(this, SelfieCamera.class);
            if (pendingShotHint != null && !pendingShotHint.isEmpty()) {
                i.putExtra("hint", pendingShotHint);
            }
            pendingShotHint = null;
            startActivityForResult(i, REQ_SELFIE);
        } catch (Exception e) {
            Log.w(TAG, "selfie start fail", e);
            jsCallback("window.__onSelfieCancel && window.__onSelfieCancel()");
        }
    }

    private void startVideo() {
        try {
            Intent i = new Intent(android.provider.MediaStore.ACTION_VIDEO_CAPTURE);
            i.putExtra(android.provider.MediaStore.EXTRA_VIDEO_QUALITY, 1);
            i.putExtra(android.provider.MediaStore.EXTRA_DURATION_LIMIT, 60);
            /* 华为等 ROM 录完返回 RESULT_OK 但 data.getData() 为空 —— 预插一条视频记录当输出目标 */
            pendingVideoCapture = newVideoTarget();
            if (pendingVideoCapture != null) i.putExtra(android.provider.MediaStore.EXTRA_OUTPUT, pendingVideoCapture);
            startActivityForResult(i, REQ_VIDEO_CAPTURE);
        } catch (Exception e) {
            Log.w(TAG, "video start fail", e);
            jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
        }
    }

    /**
     * 语音识别桥。
     *
     * 为什么不在 H5 里用 Web Speech API：页面跑在 http://app.local，不是安全上下文，
     * WebView 里没有 getUserMedia，也没有 webkitSpeechRecognition（实测都是 undefined）。
     * 所以「按住说话」只能走原生 SpeechRecognizer，识别完把纯文本丢回页面，
     * 后面的记忆 / 待办 / 模型链路和打字发送完全同一条。
     *
     * 失败不装死：没有识别服务、没听清、没网都会回一个 error，
     * 页面据此提示"再说一次 / 先打字"，绝不发一条假装录到了的语音条。
     */
    public class AsrBridge {
        @android.webkit.JavascriptInterface
        public boolean available() {
            try {
                return SpeechRecognizer.isRecognitionAvailable(MainActivity.this);
            } catch (Throwable t) {
                return false;
            }
        }

        @android.webkit.JavascriptInterface
        public void start() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (!available()) {
                        jsCallback("window.__asrError && window.__asrError('noservice')");
                        return;
                    }
                    if (Build.VERSION.SDK_INT >= 23
                            && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                        asrWanted = true;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                        return;
                    }
                    beginListen();
                }
            });
        }

        @android.webkit.JavascriptInterface
        public void stop() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (asr != null) { try { asr.stopListening(); } catch (Throwable ignored) { } }
                }
            });
        }

        @android.webkit.JavascriptInterface
        public void cancel() {
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    if (asr != null) { try { asr.cancel(); } catch (Throwable ignored) { } }
                }
            });
        }
    }

    private void beginListen() {
        try {
            if (asr == null) {
                asr = SpeechRecognizer.createSpeechRecognizer(this);
                asr.setRecognitionListener(new RecognitionListener() {
                    @Override public void onReadyForSpeech(Bundle p) {
                        jsCallback("window.__asrReady && window.__asrReady()");
                    }
                    @Override public void onBeginningOfSpeech() { }
                    @Override public void onRmsChanged(float v) { }
                    @Override public void onBufferReceived(byte[] b) { }
                    @Override public void onEndOfSpeech() { }
                    @Override public void onEvent(int type, Bundle p) { }
                    @Override public void onError(int code) {
                        jsCallback("window.__asrError && window.__asrError('" + asrErrorName(code) + "')");
                    }
                    @Override public void onResults(Bundle b) {
                        jsCallback("window.__asrFinal && window.__asrFinal(\"" + escJs(firstResult(b)) + "\")");
                    }
                    @Override public void onPartialResults(Bundle b) {
                        jsCallback("window.__asrPartial && window.__asrPartial(\"" + escJs(firstResult(b)) + "\")");
                    }
                });
            }
            Intent it = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            it.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            it.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-CN");
            it.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            it.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            asr.startListening(it);
        } catch (Throwable t) {
            Log.w(TAG, "asr start fail", t);
            jsCallback("window.__asrError && window.__asrError('startfail')");
        }
    }

    private String firstResult(Bundle b) {
        if (b == null) return "";
        java.util.ArrayList<String> list = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        return (list != null && !list.isEmpty() && list.get(0) != null) ? list.get(0) : "";
    }

    /** 识别器错误码翻成页面认得的几个词 */
    private String asrErrorName(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_NO_MATCH: return "nomatch";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT: return "timeout";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT: return "network";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS: return "perm";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY: return "busy";
            case SpeechRecognizer.ERROR_CLIENT: return "client";
            default: return "e" + code;
        }
    }

    /** 拼给 evaluateJavascript 的字符串：引号、反斜杠、换行不转义会直接把整段 JS 弄成语法错 */
    private static String escJs(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"")
                .replace("\n", " ").replace("\r", " ").replace("\t", " ");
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
        return new WebResourceResponse(m, enc, 200, "OK", null, in);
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
                    "rx_" + System.currentTimeMillis() + ".jpg");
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
            Log.w(TAG, "filecb gone, drop result");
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
                    "vid_" + System.currentTimeMillis() + ".mp4");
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
        if (req == REQ_VIDEO_CAPTURE) {
            Uri src = (res == RESULT_OK && data != null) ? data.getData() : null;
            if (src == null && res == RESULT_OK) src = pendingVideoCapture;
            if (src == null) {
                jsCallback("window.__onVideoCancel && window.__onVideoCancel()");
                return;
            }
            if (res != RESULT_OK && pendingVideoCapture != null) {
                try { getContentResolver().delete(pendingVideoCapture, null, null); } catch (Throwable ignored) { }
            }
            pendingVideoCapture = null;
            String name = "vid_" + System.currentTimeMillis() + ".mp4";
            long dur = 0;
            try {
                File dir = new File(getCacheDir(), "shots");
                if (!dir.isDirectory()) dir.mkdirs();
                InputStream in = getContentResolver().openInputStream(src);
                if (in != null) {
                    java.io.FileOutputStream out = new java.io.FileOutputStream(new File(dir, name));
                    byte[] buf = new byte[16384]; int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    out.close(); in.close();
                }
                android.database.Cursor c = getContentResolver().query(src,
                        new String[]{android.provider.MediaStore.Video.Media.DURATION}, null, null, null);
                if (c != null && c.moveToFirst()) {
                    try { dur = c.getLong(0) / 1000L; } catch (Throwable ignored) { }
                    c.close();
                }
            } catch (Exception e) {
                Log.w(TAG, "video copy fail", e);
            }
            jsCallback("window.__onVideo && window.__onVideo('" + BASE + VIDEO_PREFIX + name + "'," + dur + ")");
            return;
        }
        if (req == REQ_SELFIE) {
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
        if (code == REQ_MIC) {
            boolean ok = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
            if (asrWanted && ok) beginListen();
            else if (asrWanted) jsCallback("window.__asrError && window.__asrError('perm')");
            asrWanted = false;
            return;
        }
        if (code == 1001) {
            boolean allOk = true;
            for (int i = 0; i < results.length; i++) {
                boolean ok = results[i] == PackageManager.PERMISSION_GRANTED;
                allOk = allOk && ok;
                Log.i(TAG, "perm " + perms[i] + " -> " + (ok ? "granted" : "denied"));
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
                android.util.Log.d("MaoBack", "action=" + act + " raw=" + value);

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
        @JavascriptInterface
        public boolean uninstallSelf() {
            try {
                startActivity(new Intent(Intent.ACTION_DELETE,
                        Uri.parse("package:" + getPackageName())));
                return true;
            } catch (Exception e) {
                Log.w("AppBridge", "ACTION_DELETE failed, fallback to app details", e);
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
        if (asr != null) {
            try { asr.cancel(); asr.destroy(); } catch (Throwable ignored) { }
            asr = null;
        }
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
