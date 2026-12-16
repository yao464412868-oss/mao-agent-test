package com.maoyan.maoyu;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.RectF;
import android.graphics.SurfaceTexture;
import android.graphics.drawable.GradientDrawable;
import android.hardware.Camera;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.Surface;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.view.WindowManager;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.io.File;
import java.io.FileOutputStream;
import java.util.List;

/**
 * 前置相机：给人「和猫同框」用。
 *
 * 为什么不用 H5 的 getUserMedia：
 *   页面跑在 http://app.local 上，不是安全上下文（isSecureContext=false），
 *   WebView 直接不给 navigator.mediaDevices —— 实测 undefined，没法调。
 *   uni.chooseImage 走的是系统相机，默认后置，也没法指定前置。
 *   所以预览、快门、前后切换都在原生做，拍完把 JPEG 放进 cache，
 *   H5 再通过 http://app.local/__shot/<名字> 读回去（同源，可 img 可 fetch）。
 *
 * 用 Camera1（android.hardware.Camera）而不是 Camera2：
 *   壳是手写 javac + d8 编译，没有 gradle 依赖，Camera2 的 session/request
 *   样板太多；Camera1 虽被标 deprecated 但至今仍在，代码量只有四分之一。
 *   真有设备把它彻底移除时，会走 open 失败 → JS 回退系统相机，不会白屏。
 */
public class SelfieCamera extends Activity implements TextureView.SurfaceTextureListener,
        Camera.PictureCallback {

    private static final String TAG = "MaoSelfie";
    /** 长边压到 1600：够全屏看，又不至于让 H5 的 canvas 压缩时爆内存 */
    private static final int MAX_EDGE = 1600;
    private static final int JPEG_QUALITY = 88;

    private TextureView preview;
    private TextView tip;
    /** 调用方指定的顶部提示语；null 表示按前后摄用默认文案 */
    private String customHint = null;
    private View shutter;
    private FrameLayout topBar;
    private FrameLayout bottomBar;

    private Camera cam;
    private Camera.CameraInfo info;
    // 默认后置：拍主子才是主场景，前置只用于自拍（点右上角可切）
    private int facing = Camera.CameraInfo.CAMERA_FACING_BACK;
    private Camera.Size previewSize;
    private boolean taking;
    private boolean resumed;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // 顺序很重要：窗口要铺满，得在 setContentView 之前说；
        // 放到 buildUi 之后再说，系统已经按"内容从状态栏下开始"排过一遍版了。
        setupEdgeToEdge();
        buildUi();
    }

    /** 取景铺到屏幕边：内容画到状态栏/手势条后面，再用 inset 把控件让开 */
    private void setupEdgeToEdge() {
        Window w = getWindow();
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
        } else {
            w.getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        if (android.os.Build.VERSION.SDK_INT >= 29) {
            w.setStatusBarContrastEnforced(false);
            w.setNavigationBarContrastEnforced(false);
        }
    }

    /* ==================== 界面（纯代码搭，不引 layout xml） ==================== */

    private void buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        preview = new TextureView(this);
        preview.setSurfaceTextureListener(this);
        root.addView(preview, new FrameLayout.LayoutParams(-1, -1));

        // 顶部：一条渐隐的暗部，不是一条灰带。
        // 原来铺的是 0x66000000 实色，横贯全屏、上下硬边，像给相机贴了张灰纸条；
        // 现在只在顶端压暗，往下化开，和取景画面没有分界线。
        FrameLayout top = new FrameLayout(this);
        top.setBackground(gradient(GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{ 0xD9000000, 0x73000000, 0x00000000 }));

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(dp(14), dp(10), dp(14), dp(44));
        top.addView(row, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));

        TextView close = roundBtn("✕", 38, 15);
        close.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { cancel(); }
        });
        row.addView(close, new LinearLayout.LayoutParams(dp(38), dp(38)));

        // 中间：一枚半透明小胶囊，比裸文字在亮画面里更站得住
        FrameLayout mid = new FrameLayout(this);
        LinearLayout.LayoutParams midLp = new LinearLayout.LayoutParams(0, -2, 1f);
        row.addView(mid, midLp);

        tip = new TextView(this);
        // 提示语可由调用方指定：自拍是"一起入框"，健康记录里拍便便/伤口则用别的
        try {
            String h = getIntent().getStringExtra("hint");
            if (h != null && !h.isEmpty()) customHint = h;
        } catch (Throwable ignored) { }
        tip.setText(customHint != null ? customHint : "一起入框");
        tip.setTextColor(0xF2FFFFFF);
        tip.setTextSize(12);
        tip.setLetterSpacing(0.06f);
        tip.setGravity(Gravity.CENTER);
        tip.setPadding(dp(14), dp(7), dp(14), dp(7));
        GradientDrawable chip = new GradientDrawable();
        chip.setShape(GradientDrawable.RECTANGLE);
        chip.setCornerRadius(dp(99));
        chip.setColor(0x2EFFFFFF);
        chip.setStroke(dp(1), 0x33FFFFFF);
        tip.setBackground(chip);
        mid.addView(tip, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));

        TextView flip = roundBtn("⇄", 38, 17);
        flip.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { switchFacing(); }
        });
        row.addView(flip, new LinearLayout.LayoutParams(dp(38), dp(38)));

        FrameLayout.LayoutParams topLp = new FrameLayout.LayoutParams(-1, -2, Gravity.TOP);
        root.addView(top, topLp);
        topBar = top;

        // 底部：同样是渐隐暗部 + 一枚大快门，旁边一句极轻的提示
        FrameLayout bottom = new FrameLayout(this);
        bottom.setBackground(gradient(GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{ 0xE0000000, 0x8C000000, 0x00000000 }));

        LinearLayout dock = new LinearLayout(this);
        dock.setOrientation(LinearLayout.VERTICAL);
        dock.setGravity(Gravity.CENTER_HORIZONTAL);
        dock.setPadding(0, dp(30), 0, dp(18));
        bottom.addView(dock, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));

        shutter = shutterView();
        dock.addView(shutter, new LinearLayout.LayoutParams(dp(74), dp(74)));

        TextView shootHint = new TextView(this);
        shootHint.setText("轻点拍摄");
        shootHint.setTextColor(0x99FFFFFF);
        shootHint.setTextSize(11);
        shootHint.setLetterSpacing(0.12f);
        shootHint.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams hl = new LinearLayout.LayoutParams(-2, -2);
        hl.topMargin = dp(10);
        dock.addView(shootHint, hl);

        shutter.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { shoot(); }
        });
        FrameLayout.LayoutParams botLp = new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM);
        root.addView(bottom, botLp);
        bottomBar = bottom;

        setContentView(root);
        applySystemBarInsets(root);
    }

    /**
     * 取景铺到屏幕边。
     * 这个壳的 targetSdk 是 34，Android 15/16 不会替它开 edge-to-edge，
     * 实测 LAYOUT_FULLSCREEN 也压不动（内容区仍从状态栏下开始）。
     * 与其硬顶，不如把状态栏/导航条刷成黑色 —— 黑底相机里这就是它该有的样子，
     * 黑条和顶部条、底部条连成一片，看不出"没铺满"。
     *
     * padding 只在真的 edge-to-edge 时补：用 root 在屏幕上的位置判断，
     * 否则会把已经在状态栏下面的内容又往下推一百多像素。
     */
    private void applySystemBarInsets(final View root) {
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                int top = 0, bottom = 0;
                if (android.os.Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                    top = bars.top;
                    bottom = bars.bottom;
                } else {
                    top = insets.getSystemWindowInsetTop();
                    bottom = insets.getSystemWindowInsetBottom();
                }
                int[] loc = new int[2];
                root.getLocationOnScreen(loc);
                boolean edge = loc[1] == 0;   // 只有内容真铺到屏幕顶才需要让位
                if (topBar != null) topBar.setPadding(0, edge ? top : 0, 0, 0);
                if (bottomBar != null) bottomBar.setPadding(0, 0, 0, edge ? bottom : 0);
                return insets;
            }
        });
        root.requestApplyInsets();
    }

    /** 顶栏那两颗按钮：圆形玻璃底 + 细白描边，压在画面上不显脏 */
    private TextView roundBtn(String s, int sizeDp, float textSp) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextColor(Color.WHITE);
        t.setTextSize(textSp);
        t.setGravity(Gravity.CENTER);
        t.setAlpha(0.94f);
        GradientDrawable bg = new GradientDrawable();
        bg.setShape(GradientDrawable.OVAL);
        bg.setColor(0x30000000);
        bg.setStroke(dp(1), 0x38FFFFFF);
        t.setBackground(bg);
        // 按下去要有一点回应：取景画面本身在动，没有反馈会以为没按到
        t.setOnTouchListener(new View.OnTouchListener() {
            @Override public boolean onTouch(View v, MotionEvent e) {
                v.setAlpha(e.getAction() == MotionEvent.ACTION_DOWN ? 0.55f : 0.94f);
                return false;
            }
        });
        return t;
    }

    private GradientDrawable gradient(GradientDrawable.Orientation o, int[] colors) {
        return new GradientDrawable(o, colors);
    }

    /** 白色圆环快门：外圈描边 + 内圈实心，中间留一道缝 */
    private View shutterView() {
        FrameLayout f = new FrameLayout(this);
        GradientDrawable ring = new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setColor(Color.TRANSPARENT);
        ring.setStroke(dp(3), 0xF2FFFFFF);
        f.setBackground(ring);
        f.setElevation(dp(4));

        final View dot = new View(this);
        GradientDrawable inner = new GradientDrawable();
        inner.setShape(GradientDrawable.OVAL);
        inner.setColor(Color.WHITE);
        dot.setBackground(inner);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(dp(56), dp(56), Gravity.CENTER);
        f.addView(dot, lp);

        // 按下去内圈缩一点，像真的按了机械快门
        f.setOnTouchListener(new View.OnTouchListener() {
            @Override public boolean onTouch(View v, MotionEvent e) {
                float s = e.getAction() == MotionEvent.ACTION_DOWN ? 0.88f : 1f;
                dot.animate().scaleX(s).scaleY(s).setDuration(90).start();
                return false;
            }
        });
        return f;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    /* ==================== 相机生命周期 ==================== */

    @Override
    public void onSurfaceTextureAvailable(SurfaceTexture st, int w, int h) {
        open();
    }

    @Override
    public void onSurfaceTextureSizeChanged(SurfaceTexture st, int w, int h) {
        configureTransform();
    }

    @Override
    public boolean onSurfaceTextureDestroyed(SurfaceTexture st) {
        release();
        return true;
    }

    @Override
    public void onSurfaceTextureUpdated(SurfaceTexture st) { }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        if (preview != null && preview.isAvailable() && cam == null) open();
    }

    @Override
    protected void onPause() {
        resumed = false;
        release();
        super.onPause();
    }

    private void open() {
        if (!resumed || cam != null) return;
        try {
            Camera.CameraInfo ci = new Camera.CameraInfo();
            int id = -1;
            for (int i = 0; i < Camera.getNumberOfCameras(); i++) {
                Camera.getCameraInfo(i, ci);
                if (ci.facing == facing) { id = i; break; }
            }
            // 默认要后置；个别设备只有前置时退回去，别让用户点了没反应
            if (id < 0) {
                for (int i = 0; i < Camera.getNumberOfCameras(); i++) {
                    Camera.getCameraInfo(i, ci);
                    if (ci.facing == Camera.CameraInfo.CAMERA_FACING_FRONT) { id = i; facing = ci.facing; break; }
                }
            }
            if (id < 0) { fail("这台设备没有可用摄像头"); return; }

            info = ci;
            cam = Camera.open(id);
            if (cam == null) { fail("相机被其它程序占用"); return; }

            Camera.Parameters p = cam.getParameters();
            previewSize = pickSize(p.getSupportedPreviewSizes(), 1280, 1920);
            if (previewSize != null) p.setPreviewSize(previewSize.width, previewSize.height);
            Camera.Size pic = pickSize(p.getSupportedPictureSizes(), 1920, 4096);
            if (pic != null) p.setPictureSize(pic.width, pic.height);
            p.setFocusMode(pickFocus(p.getSupportedFocusModes()));
            cam.setParameters(p);

            cam.setDisplayOrientation(displayOrientation());
            cam.setPreviewTexture(preview.getSurfaceTexture());
            cam.startPreview();
            configureTransform();
            // 有自定义提示就尊重它：健康记录拍便便/伤口时，"对准主子"会莫名其妙
            setTip(customHint != null
                    ? customHint
                    : (facing == Camera.CameraInfo.CAMERA_FACING_FRONT ? "一起入框" : "对准主子"));
        } catch (Exception e) {
            Log.w(TAG, "open fail", e);
            fail("相机打不开：" + e.getClass().getSimpleName());
        }
    }

    private void release() {
        if (cam != null) {
            try { cam.stopPreview(); } catch (Exception ignored) { }
            try { cam.release(); } catch (Exception ignored) { }
            cam = null;
        }
    }

    private String pickFocus(List<String> modes) {
        if (modes == null) return Camera.Parameters.FOCUS_MODE_AUTO;
        if (modes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
            return Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE;
        if (modes.contains(Camera.Parameters.FOCUS_MODE_AUTO))
            return Camera.Parameters.FOCUS_MODE_AUTO;
        return modes.get(0);
    }

    /** 预览尺寸：优先 4:3 里最接近目标宽度的；挑不到就取最大的 */
    private Camera.Size pickSize(List<Camera.Size> sizes, int wantW, int maxW) {
        if (sizes == null || sizes.isEmpty()) return null;
        Camera.Size best = null;
        for (Camera.Size s : sizes) {
            int longSide = Math.max(s.width, s.height);
            if (longSide > maxW) continue;
            if (best == null || longSide > Math.max(best.width, best.height)) best = s;
        }
        if (best == null) best = sizes.get(0);
        return best;
    }

    /** 预览画面相对屏幕该转多少度 */
    private int displayOrientation() {
        int rot = getWindowManager().getDefaultDisplay().getRotation();
        int degrees = 0;
        switch (rot) {
            case Surface.ROTATION_0: degrees = 0; break;
            case Surface.ROTATION_90: degrees = 90; break;
            case Surface.ROTATION_180: degrees = 180; break;
            case Surface.ROTATION_270: degrees = 270; break;
        }
        if (info.facing == Camera.CameraInfo.CAMERA_FACING_FRONT) {
            return (360 - ((info.orientation + degrees) % 360)) % 360;
        }
        return (info.orientation - degrees + 360) % 360;
    }

    /**
     * TextureView 默认把预览 buffer 拉伸铺满，竖屏下会被拉长两倍多。
     * setDisplayOrientation 已经把画面转正了，这里只需要按「转正后」的宽高比
     * 做一次 center-crop：够大的那一维顶满，另一维溢出被父布局裁掉，
     * 于是既不变形也不留黑边。前置最后补一次水平镜像，自拍看到的就是镜子里那样。
     */
    private void configureTransform() {
        if (preview == null || previewSize == null) return;
        int vw = preview.getWidth(), vh = preview.getHeight();
        if (vw == 0 || vh == 0) return;

        int rot = getWindowManager().getDefaultDisplay().getRotation();
        boolean portrait = (rot == Surface.ROTATION_0 || rot == Surface.ROTATION_180);
        // 转正之后画面的宽高与 previewSize 相反（相机出的是横图）
        float bw = portrait ? previewSize.height : previewSize.width;
        float bh = portrait ? previewSize.width : previewSize.height;

        float scale = Math.max(vw / bw, vh / bh);
        float cx = vw / 2f, cy = vh / 2f;
        Matrix m = new Matrix();
        m.postScale(scale, scale, cx, cy);
        if (facing == Camera.CameraInfo.CAMERA_FACING_FRONT) {
            m.postScale(-1, 1, cx, cy);
        }
        preview.setTransform(m);
    }

    /* ==================== 快门 ==================== */

    private void shoot() {
        if (cam == null || taking) return;
        taking = true;
        setTip("正拍着…");
        try {
            cam.takePicture(null, null, this);
        } catch (Exception e) {
            taking = false;
            setTip("这一下没拍成，再按一次");
        }
    }

    private void switchFacing() {
        if (taking) return;
        facing = facing == Camera.CameraInfo.CAMERA_FACING_FRONT
                ? Camera.CameraInfo.CAMERA_FACING_BACK
                : Camera.CameraInfo.CAMERA_FACING_FRONT;
        release();
        preview.postDelayed(new Runnable() {
            @Override public void run() { open(); }
        }, 120);
    }

    @Override
    public void onPictureTaken(byte[] data, Camera camera) {
        try {
            File dir = new File(getCacheDir(), "shots");
            if (!dir.exists()) dir.mkdirs();
            // 顺手清掉两小时前的临时件：这些都是拍完就搬进 IndexedDB 的中间物
            cleanOld(dir);

            File out = new File(dir, "shot-" + System.currentTimeMillis() + ".jpg");
            Bitmap bmp = decodeSampled(data, MAX_EDGE);
            if (bmp != null) {
                Bitmap fixed = rotateAndMirror(bmp);
                FileOutputStream fos = new FileOutputStream(out);
                fixed.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, fos);
                fos.close();
                if (fixed != bmp) fixed.recycle();
                bmp.recycle();
            } else {
                FileOutputStream fos = new FileOutputStream(out);
                fos.write(data);
                fos.close();
            }

            Intent r = new Intent();
            r.putExtra("path", out.getAbsolutePath());
            setResult(RESULT_OK, r);
            finish();
        } catch (Exception e) {
            Log.w(TAG, "save fail", e);
            taking = false;
            try { cam.startPreview(); } catch (Exception ignored) { }
            setTip("存不下来，再拍一次试试");
        }
    }

    /** JPEG 的方向要和预览一致：按传感器角度转，前置再镜像一次 */
    private Bitmap rotateAndMirror(Bitmap src) {
        int deg = 0;
        int rot = getWindowManager().getDefaultDisplay().getRotation();
        if (info != null) {
            if (info.facing == Camera.CameraInfo.CAMERA_FACING_FRONT) {
                deg = (info.orientation + rotationDegrees(rot)) % 360;
            } else {
                deg = (info.orientation - rotationDegrees(rot) + 360) % 360;
            }
        }
        if (deg == 0 && facing != Camera.CameraInfo.CAMERA_FACING_FRONT) return src;
        Matrix m = new Matrix();
        m.postRotate(deg);
        if (facing == Camera.CameraInfo.CAMERA_FACING_FRONT) m.postScale(-1, 1);
        try {
            return Bitmap.createBitmap(src, 0, 0, src.getWidth(), src.getHeight(), m, true);
        } catch (Exception e) {
            return src;
        }
    }

    private int rotationDegrees(int rot) {
        switch (rot) {
            case Surface.ROTATION_90: return 90;
            case Surface.ROTATION_180: return 180;
            case Surface.ROTATION_270: return 270;
            default: return 0;
        }
    }

    private Bitmap decodeSampled(byte[] data, int maxEdge) {
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(data, 0, data.length, opts);
        int sample = 1;
        int longSide = Math.max(opts.outWidth, opts.outHeight);
        while (longSide / sample > maxEdge) sample *= 2;
        BitmapFactory.Options o2 = new BitmapFactory.Options();
        o2.inSampleSize = sample;
        return BitmapFactory.decodeByteArray(data, 0, data.length, o2);
    }

    private void cleanOld(File dir) {
        File[] files = dir.listFiles();
        if (files == null) return;
        // 留七天而不是两小时：档案页的身份卡头像读的是 cat_last_photo_v1，
        // 那个键存的就是这里的 URL（页面拿不到文件句柄，只能记地址）。
        // 清太早的话，用户第二天打开档案页会看到一张破图。
        long cut = System.currentTimeMillis() - 7L * 24 * 60 * 60 * 1000L;
        for (File f : files) {
            if (f.isFile() && f.lastModified() < cut) f.delete();
        }
    }

    /* ==================== 收尾 ==================== */

    private void setTip(String s) {
        if (tip != null) tip.setText(s);
    }

    private void fail(String msg) {
        Log.w(TAG, msg);
        setTip(msg);
        preview.postDelayed(new Runnable() {
            @Override public void run() {
                setResult(RESULT_CANCELED);
                finish();
            }
        }, 900);
    }

    private void cancel() {
        setResult(RESULT_CANCELED);
        finish();
    }

    @Override
    public void onBackPressed() {
        cancel();
    }
}
