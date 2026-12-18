package com.maoyan.maoyu;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.Camera;
import android.media.MediaRecorder;
import android.os.Bundle;
import android.os.Handler;
import android.util.Log;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.util.List;

/**
 * App 内录像页：不再借系统相机，避免华为等 ROM 录完还要在相机里点一次 ✓ 的二次确认，
 * 以及返回 RESULT_CANCELED 被误判成「权限问题」。
 * 录完点停止即把文件写到 cache/shots，直接把路径回给 MainActivity。
 */
public class VideoRecordActivity extends Activity implements SurfaceHolder.Callback {
    private static final String TAG = "maoyu-video";
    public static final String EXTRA_PATH = "path";

    private SurfaceView surface;
    private Camera camera;
    private MediaRecorder recorder;
    private File outFile;
    private boolean recording = false;
    private boolean released = false;
    private TextView timer;
    private TextView action;
    private final Handler handler = new Handler();
    private long startMs;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (checkSelfPermission(android.Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            Toast.makeText(this, "需要相机和麦克风权限才能录一段", Toast.LENGTH_SHORT).show();
            setResult(RESULT_CANCELED);
            finish();
            return;
        }
        buildUi();
    }

    private void buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(24, 22, 20));

        surface = new SurfaceView(this);
        root.addView(surface, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        surface.getHolder().addCallback(this);

        TextView title = new TextView(this);
        title.setText("录一段");
        title.setTextColor(Color.WHITE);
        title.setTextSize(17);
        title.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams tp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tp.topMargin = 48;
        tp.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        root.addView(title, tp);

        TextView close = new TextView(this);
        close.setText("✕");
        close.setTextColor(Color.WHITE);
        close.setTextSize(24);
        close.setPadding(36, 24, 36, 24);
        FrameLayout.LayoutParams cp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        cp.topMargin = 28;
        cp.gravity = Gravity.TOP | Gravity.START;
        root.addView(close, cp);
        close.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { cancelAndFinish(); }
        });

        timer = new TextView(this);
        timer.setTextColor(Color.WHITE);
        timer.setTextSize(15);
        timer.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams mp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        mp.bottomMargin = 210;
        mp.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        root.addView(timer, mp);

        action = new TextView(this);
        action.setText("●  开始录制");
        action.setTextColor(Color.WHITE);
        action.setTextSize(16);
        action.setGravity(Gravity.CENTER);
        action.setBackgroundColor(Color.rgb(190, 58, 48));
        action.setPadding(56, 30, 56, 30);
        FrameLayout.LayoutParams ap = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ap.bottomMargin = 80;
        ap.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        root.addView(action, ap);
        action.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { toggleRecord(); }
        });

        setContentView(root);
    }

    @Override
    public void surfaceCreated(SurfaceHolder holder) { openCamera(holder); }

    @Override
    public void surfaceChanged(SurfaceHolder holder, int format, int w, int h) { }

    @Override
    public void surfaceDestroyed(SurfaceHolder holder) { releaseCamera(); }

    private void openCamera(SurfaceHolder holder) {
        try {
            camera = Camera.open();
            camera.setDisplayOrientation(90);
            Camera.Parameters p = camera.getParameters();
            List<Camera.Size> sizes = p.getSupportedPreviewSizes();
            if (sizes != null && !sizes.isEmpty()) {
                Camera.Size best = sizes.get(0);
                for (Camera.Size s : sizes) {
                    if (s.width <= 1280 && s.height <= 720 && s.width > best.width) best = s;
                }
                p.setPreviewSize(best.width, best.height);
            }
            camera.setParameters(p);
            camera.setPreviewDisplay(holder);
            camera.startPreview();
        } catch (Exception e) {
            Log.w(TAG, "camera preview fail", e);
            Toast.makeText(this, "打不开相机，检查一下是否被其它应用占用", Toast.LENGTH_SHORT).show();
        }
    }

    private void releaseCamera() {
        if (camera != null) {
            try { camera.stopPreview(); } catch (Throwable ignored) { }
            try { camera.release(); } catch (Throwable ignored) { }
            camera = null;
        }
    }

    private void toggleRecord() {
        if (recording) {
            stopRecord();
        } else {
            startRecord();
        }
    }

    private void startRecord() {
        if (camera == null) { openCamera(surface.getHolder()); }
        if (camera == null) { Toast.makeText(this, "相机还没准备好，稍等一下再点", Toast.LENGTH_SHORT).show(); return; }
        try {
            File dir = new File(getCacheDir(), "shots");
            if (!dir.isDirectory()) dir.mkdirs();
            outFile = new File(dir, "vid_" + System.currentTimeMillis() + ".mp4");

            recorder = new MediaRecorder();
            camera.unlock();
            recorder.setCamera(camera);
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setVideoSource(MediaRecorder.VideoSource.CAMERA);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setVideoSize(1280, 720);
            recorder.setVideoFrameRate(30);
            recorder.setOrientationHint(90);
            recorder.setOutputFile(outFile.getAbsolutePath());
            recorder.setPreviewDisplay(surface.getHolder().getSurface());
            recorder.prepare();
            recorder.start();

            recording = true;
            action.setText("■  停止并保存");
            startMs = System.currentTimeMillis();
            handler.post(tick);
        } catch (Exception e) {
            Log.w(TAG, "record start fail", e);
            releaseRecorder();
            Toast.makeText(this, "录不了，检查相机和麦克风权限", Toast.LENGTH_SHORT).show();
        }
    }

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (!recording) return;
            int sec = (int) ((System.currentTimeMillis() - startMs) / 1000);
            timer.setText(String.format("%02d:%02d", sec / 60, sec % 60));
            handler.postDelayed(this, 500);
        }
    };

    private void stopRecord() {
        handler.removeCallbacks(tick);
        recording = false;
        boolean ok = false;
        try {
            if (recorder != null) {
                recorder.stop();
                ok = outFile != null && outFile.isFile() && outFile.length() > 0;
            }
        } catch (Exception e) {
            Log.w(TAG, "record stop fail", e);
        }
        releaseRecorder();
        if (camera != null) {
            try { camera.lock(); } catch (Throwable ignored) { }
            try { camera.startPreview(); } catch (Throwable ignored) { }
        }
        if (ok) {
            Intent data = new Intent();
            data.putExtra(EXTRA_PATH, outFile.getAbsolutePath());
            data.putExtra("duration", (System.currentTimeMillis() - startMs) / 1000L);
            setResult(RESULT_OK, data);
            finish();
        } else {
            action.setText("●  开始录制");
            timer.setText("");
            Toast.makeText(this, "这段太短没保存，按住或多录几秒再停", Toast.LENGTH_SHORT).show();
        }
    }

    private void releaseRecorder() {
        if (recorder != null) {
            try { recorder.release(); } catch (Throwable ignored) { }
            recorder = null;
        }
    }

    private void cancelAndFinish() {
        handler.removeCallbacks(tick);
        recording = false;
        releaseRecorder();
        setResult(RESULT_CANCELED);
        finish();
    }

    @Override
    protected void onDestroy() {
        released = true;
        handler.removeCallbacks(tick);
        releaseRecorder();
        releaseCamera();
        super.onDestroy();
    }
}
