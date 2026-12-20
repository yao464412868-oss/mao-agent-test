package com.maoyan.maoyu;

import android.app.Activity;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.StatFs;
import android.os.SystemClock;
import android.util.Log;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.crypto.Cipher;
import javax.crypto.CipherInputStream;
import javax.crypto.SecretKey;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * NativeNearby —— 两台手机「面对面传备份」的传输层。
 *
 * 设计约束（见 81 号方案）：
 *   · 只用 JDK 自带 UDP/TCP 套接字：不碰 Wi-Fi Direct / 热点 / BLE，运行时权限 0 新增；
 *   · 发现：双方都往 255.255.255.255 + 各网卡广播地址的 UDP 45678 广播；接收方也发 probe，
 *     发送方对 probe 单播回 announce —— 热点宿主（旧手机开热点）也能被找到；
 *   · 配对：接收方生成 4 位数字，发送方弹卡人工核对 → 发送方 confirmSend 才放行；
 *   · 负载：现有备份 zip 原始字节（格式零改动），AES-GCM 加密（密钥由 4 位码 + 双方随机数派生）；
 *   · 传完接收方回 ack{shaOk}；所有状态通过 window.__nearbyEvent(JSON串) 回给 H5。
 */
public class NativeNearby {

    private static final String TAG = "MaoNearby";
    /** 正式包关闭 nearby_dbg.log 与全部 Log，仅调试包写 */
    private static boolean DBG = false;
    private static final int UDP_PORT = 45678;
    private static final int PROTO = 1;
    private static final int WAIT_REQ_MS = 120000;   // 发送方核对卡 120 秒没人确认就作废
    private static final int ACCEPT_MS = 45000;      // 确认后等接收方连进来的时间

    private final Activity activity;
    private final WebView web;
    private final BackupStore backup;
    private final Context ctx;
    private final SecureRandom rnd = new SecureRandom();
    private final Object lock = new Object();
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final AtomicBoolean awake = new AtomicBoolean(false);
    /** Wi-Fi 组播/广播锁：不拿它，很多机型在省电模式下收不到对方发的 UDP 广播/组播（发现全靠广播） */
    private WifiManager.MulticastLock mcast;
    private int bcCount, sRecvN, rRecvN;

    /* ---------- 发送方状态 ---------- */
    private DatagramSocket sUdp;      // 只收（绑 45678）
    private DatagramSocket sTx;       // 只发（临时端口）：不能和 sUdp 混用一个 socket —— 接收线程阻塞在 receive() 持锁期间，发送会卡死在同一个锁上（真机实测两机都卡在 futex）
    private ServerSocket sSrv;
    private volatile boolean sRun;
    private String sId;
    private String sDevice;
    private long sBytes;
    private String sSha;
    private JSONObject sSummary;
    private volatile Pending sPending;
    private volatile Socket sClient;
    private volatile boolean sSending;

    private static class Pending {
        String reqId, code, nonceR, nonceS, ip, peerName;
        int port;
        boolean allowed;
        long createdAt, allowedAt;
    }

    /* ---------- 接收方状态 ---------- */
    private DatagramSocket rUdp;      // 只收（绑 45678）
    private DatagramSocket rTx;       // 只发（临时端口），理由同上
    private volatile boolean rRun;
    private String rId;
    private final Map<String, JSONObject> rRaw = new LinkedHashMap<String, JSONObject>();
    private final Map<String, Long> rSeen = new HashMap<String, Long>();
    private volatile Req rReq;
    private volatile Socket rClient;
    private volatile long rLastDevicesEmit = 0;
    private volatile boolean rScanning;
    private volatile boolean rReceived;
    private File rTmp;

    private static class Req {
        String reqId, code, nonceR, nonceS, deviceKey, ip;
        int tcp, udpPort;
        long createdAt;
        volatile int state; // 0=等旧手机确认 1=已允许，正在/准备连
        JSONObject dev;
    }

    public NativeNearby(Activity a, WebView w, BackupStore b) {
        this.activity = a;
        this.web = w;
        this.backup = b;
        this.ctx = a.getApplicationContext();
        // NativeNearby DBG init
        DBG = (ctx.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    /* ==================== 给 H5 的桥 ==================== */

    @JavascriptInterface
    public boolean available() {
        return true;
    }

    /** 当前网络：wifi / cell（流量）/ none */
    @JavascriptInterface
    public String netKind() {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return "none";
            Network n = cm.getActiveNetwork();
            if (n == null) return "none";
            NetworkCapabilities c = cm.getNetworkCapabilities(n);
            if (c == null) return "none";
            if (c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "wifi";
            if (c.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) return "wifi";
            if (c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "cell";
            if (c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) {
                // VPN 下看有没有 Wi-Fi 底层网络；有就算 wifi
                try {
                    for (Network x : cm.getAllNetworks()) {
                        NetworkCapabilities cc = cm.getNetworkCapabilities(x);
                        if (cc != null && cc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "wifi";
                    }
                } catch (Throwable ignored) { }
                return "cell";
            }
            return "none";
        } catch (Throwable t) {
            return "none";
        }
    }

    /** 本机对外显示名：品牌 + 型号（不读任何权限） */
    @JavascriptInterface
    public String deviceName() {
        return devName();
    }

    /** 面板打开/关闭时的屏幕常亮（只影响本窗口，结束即清） */
    @JavascriptInterface
    public void setAwake(final boolean on) {
        awake.set(on);
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try {
                    Window w = activity.getWindow();
                    if (on) w.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else w.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } catch (Throwable ignored) { }
            }
        });
    }

    /** 发送：summaryJson = {pets:[], count, moments}。zip 由「导出备份」那套逻辑先打好放在「下载」里 */
    @JavascriptInterface
    public String startSend(final String summaryJson) {
        JSONObject sum;
        try { sum = new JSONObject(summaryJson == null ? "{}" : summaryJson); }
        catch (Throwable t) { return "ERR"; }
        pool.execute(new Runnable() { @Override public void run() { doStartSend(sum); } });
        return "ok";
    }

    @JavascriptInterface
    public void confirmSend() {
        final Pending pd;
        synchronized (lock) {
            pd = sPending;
            if (pd == null || pd.allowed) return;
            pd.allowed = true;
            pd.allowedAt = SystemClock.elapsedRealtime();
            pd.nonceS = randHex(16);
        }
        sendAllow(pd);
        pool.execute(new Runnable() { @Override public void run() { acceptAndSend(pd); } });
    }

    @JavascriptInterface
    public void rejectSend() {
        Pending pd;
        synchronized (lock) {
            pd = sPending;
            if (pd == null) return;
            sPending = null;
        }
        if (!pd.allowed) sendReject(pd, "denied");
        if (sRun) emitWaitingNote("denied");
    }

    /** 取消当前这次（确认卡 / 传输中）：回到等待，不关整个发送会话 */
    @JavascriptInterface
    public void cancelSend() {
        Pending pd;
        Socket c;
        synchronized (lock) {
            pd = sPending;
            sPending = null;
            c = sClient;
        }
        try { if (c != null) c.close(); } catch (Throwable ignored) { }
        sClient = null;
        if (pd != null && !pd.allowed) sendReject(pd, "cancelled");
        sSending = false;
        if (sRun) emitWaitingNote("cancelled");
    }

    @JavascriptInterface
    public void stopSend() {
        sRun = false;
        Pending pd;
        Socket c;
        synchronized (lock) { pd = sPending; sPending = null; c = sClient; sClient = null; }
        sSending = false;
        try { if (c != null) c.close(); } catch (Throwable ignored) { }
        try { if (sSrv != null) sSrv.close(); } catch (Throwable ignored) { }
        sSrv = null;
        try { if (sUdp != null) sUdp.close(); } catch (Throwable ignored) { }
        sUdp = null;
        try { if (sTx != null) sTx.close(); } catch (Throwable ignored) { }
        sTx = null;
        unlockMcast();
    }

    private synchronized void lockMcast() {
        try {
            if (mcast == null) {
                WifiManager wm = (WifiManager) ctx.getSystemService(Context.WIFI_SERVICE);
                if (wm == null) return;
                mcast = wm.createMulticastLock("maoyu-nearby");
                mcast.setReferenceCounted(false);
            }
            if (!mcast.isHeld()) mcast.acquire();
        } catch (Throwable t) { if (DBG) Log.w(TAG, "mcast lock fail", t); }
    }

    private synchronized void unlockMcast() {
        try { if (mcast != null && mcast.isHeld()) mcast.release(); } catch (Throwable ignored) { }
    }

    /** 接收：开始找附近的旧手机 */
    @JavascriptInterface
    public String startScan() {
        pool.execute(new Runnable() { @Override public void run() { doStartScan(); } });
        return "ok";
    }

    /** 接收：选了某台旧手机 → 发 want，屏幕显示 4 位码等旧手机确认 */
    @JavascriptInterface
    public void requestReceive(final String deviceKey) {
        pool.execute(new Runnable() { @Override public void run() { doRequestReceive(deviceKey); } });
    }

    /** 接收：取消当前这次（等确认 / 传输中）→ 回到找设备 */
    @JavascriptInterface
    public void cancelRequest() {
        Req rq = rReq;
        Socket c = rClient;
        rReq = null; rClient = null;
        try { if (c != null) c.close(); } catch (Throwable ignored) { }
        if (rq != null) {
            try {
                DatagramSocket s = rTx;
                if (s != null) {
                    JSONObject cj = new JSONObject();
                    cj.put("t", "cancel"); cj.put("reqId", rq.reqId);
                    sendJson(s, cj, InetAddress.getByName(rq.ip), UDP_PORT);
                }
            } catch (Throwable ignored) { }
        }
        if (rRun) {
            JSONObject ev = new JSONObject();
            try { ev.put("dir", "recv"); ev.put("state", "scanning"); ev.put("note", "cancelled"); } catch (Throwable ignored) { }
            emit(ev);
        }
    }

    @JavascriptInterface
    public void stopScan() {
        stopReceiverInternal();
        if (rTmp != null) { try { rTmp.delete(); } catch (Throwable ignored) { } rTmp = null; }
        rReceived = false;
    }

    /** 收完并校验通过后：把收到的 zip 解成信封（text + photos 清单），交给现有恢复流程 */
    @JavascriptInterface
    public String takeReceived() {
        if (backup == null || !rReceived) return "";
        File f = rTmp;
        if (f == null) f = new File(ctx.getCacheDir(), "nearby_in.zip");
        String env = backup.loadReceivedZip(f);
        try { f.delete(); } catch (Throwable ignored) { }
        if (rTmp == f) rTmp = null;
        rReceived = false;
        return env == null ? "" : env;
    }

    @JavascriptInterface
    public void stopAll() {
        stopSend();
        stopReceiverInternal();
        if (rTmp != null) { try { rTmp.delete(); } catch (Throwable ignored) { } rTmp = null; }
        rReceived = false;
        setAwake(false);
    }

    /** Activity 销毁时调用 */
    public void shutdown() {
        stopAll();
        try { pool.shutdownNow(); } catch (Throwable ignored) { }
    }

    /* ==================== 发送方实现 ==================== */

    private void doStartSend(JSONObject sum) {
        // 换角色前先停掉接收那套（会关掉它占的 UDP 45678）
        stopReceiverInternal();
        stopSend();
        try {
            InputStream zin = backup == null ? null : backup.openOwnZip();
            if (zin == null) { emitErr("send", "NOZIP"); return; }
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long total = 0;
            byte[] buf = new byte[65536];
            int n;
            try {
                while ((n = zin.read(buf)) > 0) { md.update(buf, 0, n); total += n; }
            } finally { try { zin.close(); } catch (Throwable ignored) { } }
            if (total <= 0) { emitErr("send", "EMPTY"); return; }

            sBytes = total;
            sSha = hex(md.digest());
            sSummary = sum;
            sDevice = devName();
            sId = randHex(6);
            sUdp = openUdp();
            sTx = openTx();
            sSrv = openTcp();
            synchronized (lock) { sPending = null; }
            sClient = null;
            sSending = false;
            sRun = true;
            bcCount = 0; sRecvN = 0;
            lockMcast();
            if (DBG) Log.i(TAG, "startSend ok id=" + sId + " bytes=" + sBytes + " tcp=" + (sSrv != null ? sSrv.getLocalPort() : 0) + " mcast=" + (mcast != null && mcast.isHeld()));
            dbg("== startSend ok id=" + sId + " bytes=" + sBytes + " tcp=" + (sSrv != null ? sSrv.getLocalPort() : 0));

            Thread ann = new Thread(new Runnable() { @Override public void run() { senderAnnounceLoop(); } }, "nearby-ann");
            ann.setDaemon(true); ann.start();
            Thread lis = new Thread(new Runnable() { @Override public void run() { senderListenLoop(); } }, "nearby-snd");
            lis.setDaemon(true); lis.start();

            JSONObject ev = new JSONObject();
            ev.put("dir", "send");
            ev.put("state", "waiting");
            ev.put("name", sDevice);
            ev.put("bytes", sBytes);
            ev.put("count", sum.optInt("count", 0));
            ev.put("moments", sum.optInt("moments", 0));
            ev.put("pets", sum.optJSONArray("pets") != null ? sum.optJSONArray("pets") : new JSONArray());
            emit(ev);
        } catch (Throwable t) {
            if (DBG) Log.w(TAG, "startSend failed", t);
            stopSend();
            emitErr("send", "START");
        }
    }

    private JSONObject announceObj() throws Exception {
        JSONObject a = new JSONObject();
        a.put("t", "announce");
        a.put("v", PROTO);
        a.put("id", sId);
        a.put("role", "send");
        a.put("name", sDevice);
        a.put("bytes", sBytes);
        a.put("tcp", sSrv != null ? sSrv.getLocalPort() : 0);
        a.put("count", sSummary != null ? sSummary.optInt("count", 0) : 0);
        a.put("moments", sSummary != null ? sSummary.optInt("moments", 0) : 0);
        a.put("pets", sSummary != null && sSummary.optJSONArray("pets") != null ? sSummary.optJSONArray("pets") : new JSONArray());
        a.put("ts", System.currentTimeMillis());
        return a;
    }

    private void senderAnnounceLoop() {
        dbg("ann thread enter sRun=" + sRun + " sTx=" + (sTx != null));
        while (sRun) {
            try {
                DatagramSocket s = sTx;
                if (s != null) broadcast(s, announceObj());
            } catch (Throwable ignored) { }
            Pending pd = sPending;
            if (pd != null && !pd.allowed && SystemClock.elapsedRealtime() - pd.createdAt > WAIT_REQ_MS) {
                boolean cleared = false;
                synchronized (lock) { if (sPending == pd) { sPending = null; cleared = true; } }
                if (cleared) emitWaitingNote("expired");
            }
            try { Thread.sleep(1200); } catch (InterruptedException e) { break; }
        }
    }

    private void senderListenLoop() {
        byte[] buf = new byte[8192];
        while (sRun) {
            DatagramSocket s = sUdp;
            if (s == null) break;
            try {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                s.receive(p);
                String txt = new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8);
                JSONObject o = new JSONObject(txt);
                String t = o.optString("t");
                InetAddress from = p.getAddress();
                int fport = p.getPort();
                if (sRecvN < 6) { sRecvN++; if (DBG) Log.i(TAG, "snd recv " + t + " from " + from.getHostAddress() + ":" + fport); }
                dbg("snd recv " + t + " from " + from.getHostAddress() + ":" + fport);
                if ("probe".equals(t)) {
                    DatagramSocket tx = sTx;
                    if (sRun && tx != null) sendJson(tx, announceObj(), from, UDP_PORT);
                } else if ("want".equals(t)) {
                    handleWant(o, from, fport);
                } else if ("cancel".equals(t)) {
                    Pending pd = sPending;
                    if (pd != null && !pd.allowed && pd.reqId.equals(o.optString("reqId"))) {
                        boolean cleared = false;
                        synchronized (lock) { if (sPending == pd) { sPending = null; cleared = true; } }
                        if (cleared) emitWaitingNote("cancelled");
                    }
                }
            } catch (Throwable t) {
                if (!sRun) break;
                try { Thread.sleep(80); } catch (InterruptedException ie) { break; }
            }
        }
    }

    private void handleWant(JSONObject o, InetAddress from, int fport) {
        String to = o.optString("to");
        // to 为空 = 手动 IP/测试对端（走人类核对 4 位码确认才放行，安全闸门仍在）；非空必须是我这次会话
        if (to.length() > 0 && !sId.equals(to)) return;
        String reqId = o.optString("reqId");
        String code = o.optString("code");
        if (reqId.length() == 0 || !code.matches("\\d{4}")) return;
        synchronized (lock) {
            if (!sRun) return;
            Pending cur = sPending;
            if (cur != null) {
                if (cur.reqId.equals(reqId)) {
                    cur.ip = from.getHostAddress();
                    cur.port = UDP_PORT;
                    if (cur.allowed) sendAllow(cur);
                    return;
                }
                // 另一台在核对中：告诉新来的稍等
                try {
                    JSONObject b = new JSONObject();
                    b.put("t", "busy"); b.put("reqId", reqId);
                    if (sTx != null) sendJson(sTx, b, from, UDP_PORT);
                } catch (Throwable ignored) { }
                return;
            }
            Pending pd = new Pending();
            pd.reqId = reqId;
            pd.code = code;
            pd.nonceR = o.optString("nonce");
            pd.ip = from.getHostAddress();
            pd.port = UDP_PORT;
            pd.peerName = o.optString("name");
            pd.createdAt = SystemClock.elapsedRealtime();
            sPending = pd;
            JSONObject ev = new JSONObject();
            try {
                ev.put("dir", "send");
                ev.put("state", "request");
                ev.put("code", code);
                ev.put("peer", pd.peerName);
                ev.put("reqId", reqId);
            } catch (Throwable ignored) { }
            emit(ev);
        }
    }

    private void sendAllow(Pending pd) {
        try {
            DatagramSocket s = sTx;
            if (s == null || pd.nonceS == null) return;
            JSONObject a = new JSONObject();
            a.put("t", "allow");
            a.put("v", PROTO);
            a.put("reqId", pd.reqId);
            a.put("code", pd.code);
            a.put("nonce", pd.nonceS);
            a.put("tcp", sSrv != null ? sSrv.getLocalPort() : 0);
            a.put("name", sDevice);
            sendJson(s, a, InetAddress.getByName(pd.ip), UDP_PORT);
            sendJson(s, a, InetAddress.getByName(pd.ip), UDP_PORT);
        } catch (Throwable ignored) { }
    }

    private void sendReject(Pending pd, String reason) {
        try {
            DatagramSocket s = sTx;
            if (s == null) return;
            JSONObject r = new JSONObject();
            r.put("t", "reject");
            r.put("reqId", pd.reqId);
            r.put("reason", reason);
            sendJson(s, r, InetAddress.getByName(pd.ip), UDP_PORT);
            sendJson(s, r, InetAddress.getByName(pd.ip), UDP_PORT);
        } catch (Throwable ignored) { }
    }

    private void acceptAndSend(final Pending pd) {
        Socket c = null;
        try {
            ServerSocket srv = sSrv;
            if (srv == null) return;
            srv.setSoTimeout(ACCEPT_MS);
            c = srv.accept();
            sSrv.setSoTimeout(0);
            sClient = c;
            sSending = true;
            c.setTcpNoDelay(true);
            c.setSoTimeout(30000);
            InputStream in = c.getInputStream();
            OutputStream out = c.getOutputStream();

            String line = readLine(in, 4096);
            if (line == null) throw new IOException("no hello");
            JSONObject put = new JSONObject(line);
            if (!"put".equals(put.optString("t")) || !pd.reqId.equals(put.optString("reqId")) || !pd.code.equals(put.optString("code"))) {
                writeLine(out, "{\"t\":\"err\",\"code\":\"bad\"}");
                throw new IOException("bad put");
            }
            JSONObject go = new JSONObject();
            go.put("t", "go");
            go.put("v", PROTO);
            go.put("bytes", sBytes);
            go.put("sha", sSha);
            go.put("name", sDevice);
            writeLine(out, go.toString());

            SecretKey key = deriveKey(pd.code, pd.nonceR, pd.nonceS);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, new byte[12]));

            InputStream src = backup == null ? null : backup.openOwnZip();
            if (src == null) throw new IOException("zip gone");
            byte[] buf = new byte[65536];
            int n;
            long sent = 0, lastEm = 0;
            try {
                while ((n = src.read(buf)) > 0) {
                    byte[] enc = cipher.update(buf, 0, n);
                    if (enc != null && enc.length > 0) out.write(enc);
                    sent += n;
                    long now = SystemClock.elapsedRealtime();
                    if (now - lastEm > 200 || sent >= sBytes) {
                        lastEm = now;
                        emitProgress("send", "sending", sent, sBytes);
                    }
                }
                byte[] fin = cipher.doFinal();
                if (fin != null && fin.length > 0) out.write(fin);
                out.flush();
            } finally {
                try { src.close(); } catch (Throwable ignored) { }
            }

            c.setSoTimeout(20000);
            String ackLine = readLine(in, 4096);
            boolean okAck = false;
            if (ackLine != null) {
                try {
                    JSONObject ack = new JSONObject(ackLine);
                    okAck = "ack".equals(ack.optString("t")) && ack.optBoolean("shaOk", false);
                } catch (Throwable ignored) { }
            }
            if (!okAck) throw new IOException("ack bad");

            synchronized (lock) { if (sPending == pd) sPending = null; }
            sRun = false;
            sSending = false;
            JSONObject ev = new JSONObject();
            ev.put("dir", "send");
            ev.put("state", "done");
            ev.put("bytes", sBytes);
            emit(ev);
            try { c.close(); } catch (Throwable ignored) { }
            sClient = null;
            try { if (sSrv != null) sSrv.close(); } catch (Throwable ignored) { }
            sSrv = null;
            try { if (sUdp != null) sUdp.close(); } catch (Throwable ignored) { }
            sUdp = null;
        } catch (Throwable t) {
            if (DBG) Log.w(TAG, "acceptAndSend end", t);
            boolean mine;
            synchronized (lock) {
                mine = (sPending == pd);
                if (mine) sPending = null;
            }
            sSending = false;
            sClient = null;
            try { if (c != null) c.close(); } catch (Throwable ignored) { }
            if (mine && sRun) {
                if (t instanceof SocketTimeoutException) emitWaitingNote("timeout");
                else if (t instanceof java.net.SocketException && sRun) emitWaitingNote("peerLost");
                else emitWaitingNote("interrupted");
            }
        }
    }

    /* ==================== 接收方实现 ==================== */

    private void doStartScan() {
        stopSend();
        stopReceiverInternal();
        try {
            rId = randHex(6);
            rUdp = openUdp();
            rTx = openTx();
            rRaw.clear();
            rSeen.clear();
            rLastDevicesEmit = 0;
            rReceived = false;
            rRun = true;
            rScanning = true;
            rRecvN = 0;
            bcCount = 0;
            lockMcast();
            if (DBG) Log.i(TAG, "startScan ok id=" + rId + " mcast=" + (mcast != null && mcast.isHeld()));
            dbg("== startScan ok id=" + rId);
            Thread pr = new Thread(new Runnable() { @Override public void run() { receiverProbeLoop(); } }, "nearby-prb");
            pr.setDaemon(true); pr.start();
            Thread li = new Thread(new Runnable() { @Override public void run() { receiverListenLoop(); } }, "nearby-rcv");
            li.setDaemon(true); li.start();
            JSONObject ev = new JSONObject();
            ev.put("dir", "recv");
            ev.put("state", "scanning");
            emit(ev);
        } catch (Throwable t) {
            if (DBG) Log.w(TAG, "startScan failed", t);
            stopReceiverInternal();
            emitErr("recv", "START");
        }
    }

    private void receiverProbeLoop() {
        dbg("probe thread enter rRun=" + rRun + " rTx=" + (rTx != null));
        while (rRun) {
            try {
                DatagramSocket s = rTx;
                if (s != null) {
                    JSONObject q = new JSONObject();
                    q.put("t", "probe");
                    q.put("v", PROTO);
                    q.put("id", rId);
                    q.put("name", devName());
                    broadcast(s, q);
                }
            } catch (Throwable ignored) { }
            try {
                long now = SystemClock.elapsedRealtime();
                boolean changed = false;
                Iterator<Map.Entry<String, Long>> it = rSeen.entrySet().iterator();
                while (it.hasNext()) {
                    Map.Entry<String, Long> e = it.next();
                    if (now - e.getValue() > 5500) {
                        it.remove();
                        rRaw.remove(e.getKey());
                        changed = true;
                    }
                }
                if (rScanning && rReq == null && (changed || now - rLastDevicesEmit > 2000)) emitDevices();
            } catch (Throwable ignored) { }
            try { Thread.sleep(1500); } catch (InterruptedException e) { break; }
        }
    }

    private void emitDevices() {
        JSONArray arr = new JSONArray();
        for (JSONObject d : rRaw.values()) {
            try {
                JSONObject pub = new JSONObject();
                pub.put("id", d.optString("id"));
                pub.put("name", d.optString("name"));
                pub.put("pets", d.optJSONArray("pets") != null ? d.optJSONArray("pets") : new JSONArray());
                pub.put("count", d.optInt("count", 0));
                pub.put("bytes", d.optLong("bytes", 0));
                pub.put("moments", d.optInt("moments", 0));
                arr.put(pub);
            } catch (Throwable ignored) { }
        }
        rLastDevicesEmit = SystemClock.elapsedRealtime();
        try {
            JSONObject ev = new JSONObject();
            ev.put("dir", "recv");
            ev.put("state", "devices");
            ev.put("devices", arr);
            emit(ev);
        } catch (Throwable ignored) { }
    }

    private void receiverListenLoop() {
        byte[] buf = new byte[8192];
        while (rRun) {
            DatagramSocket s = rUdp;
            if (s == null) break;
            try {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                s.receive(p);
                String txt = new String(p.getData(), 0, p.getLength(), StandardCharsets.UTF_8);
                JSONObject o = new JSONObject(txt);
                String t = o.optString("t");
                InetAddress from = p.getAddress();
                int fport = p.getPort();
                if (rRecvN < 6) { rRecvN++; if (DBG) Log.i(TAG, "rcv recv " + t + " from " + from.getHostAddress() + ":" + fport); }
                dbg("rcv recv " + t + " from " + from.getHostAddress() + ":" + fport);
                if ("announce".equals(t)) {
                    String sid = o.optString("id");
                    if (sid.length() == 0) continue;
                    String ip = from.getHostAddress();
                    String key = sid + "@" + ip;
                    int tcp = o.optInt("tcp", 0);
                    if (tcp <= 0) continue;
                    JSONObject d = new JSONObject();
                    d.put("id", key);
                    d.put("_sid", sid);
                    d.put("_ip", ip);
                    d.put("_tcp", tcp);
                    d.put("_port", fport);
                    d.put("name", o.optString("name"));
                    d.put("pets", o.optJSONArray("pets") != null ? o.optJSONArray("pets") : new JSONArray());
                    d.put("count", o.optInt("count", 0));
                    d.put("bytes", o.optLong("bytes", 0));
                    d.put("moments", o.optInt("moments", 0));
                    boolean isNew = !rRaw.containsKey(key);
                    rRaw.put(key, d);
                    rSeen.put(key, SystemClock.elapsedRealtime());
                    if (rScanning && rReq == null && isNew) emitDevices();
                } else if ("allow".equals(t)) {
                    handleAllow(o);
                } else if ("reject".equals(t)) {
                    handleReject(o);
                }
            } catch (Throwable t) {
                if (!rRun) break;
                try { Thread.sleep(80); } catch (InterruptedException ie) { break; }
            }
        }
    }

    private void handleAllow(JSONObject o) {
        Req rq = rReq;
        if (rq == null || rq.state != 0) return;
        if (!rq.reqId.equals(o.optString("reqId"))) return;
        if (!rq.code.equals(o.optString("code"))) return;
        rq.nonceS = o.optString("nonce");
        if (o.optInt("tcp", 0) > 0) rq.tcp = o.optInt("tcp", 0);
        rq.state = 1;
        final Req fr = rq;
        pool.execute(new Runnable() { @Override public void run() { connectAndReceive(fr); } });
    }

    private void handleReject(JSONObject o) {
        Req rq = rReq;
        if (rq == null || !rq.reqId.equals(o.optString("reqId"))) return;
        boolean mine;
        synchronized (lock) { mine = (rReq == rq); if (mine) rReq = null; }
        if (!mine || !rRun) return;
        JSONObject ev = new JSONObject();
        try {
            ev.put("dir", "recv");
            ev.put("state", "scanning");
            ev.put("note", "denied".equals(o.optString("reason")) ? "denied" : "cancelled");
        } catch (Throwable ignored) { }
        emit(ev);
    }

    private void doRequestReceive(String key) {
        JSONObject d = rRaw.get(key);
        if (d == null || !rRun) { emitErr("recv", "GONE"); return; }
        if (rReq != null) return;
        long need = d.optLong("bytes", 0);
        if (need <= 0) { emitErr("recv", "GONE"); return; }
        try {
            StatFs sf = new StatFs(ctx.getFilesDir().getAbsolutePath());
            if (sf.getAvailableBytes() < need + need / 5 + 30L * 1024 * 1024) {
                emitErr("recv", "NOSPACE");
                return;
            }
        } catch (Throwable ignored) { }

        Req rq = new Req();
        rq.reqId = randHex(8);
        rq.code = String.valueOf(1000 + rnd.nextInt(9000));
        rq.nonceR = randHex(16);
        rq.deviceKey = key;
        rq.ip = d.optString("_ip");
        rq.udpPort = UDP_PORT;
        rq.tcp = d.optInt("_tcp", 0);
        rq.createdAt = SystemClock.elapsedRealtime();
        rq.dev = d;
        rq.state = 0;
        rReq = rq;
        rScanning = true;
        JSONObject ev = new JSONObject();
        try {
            ev.put("dir", "recv");
            ev.put("state", "code");
            ev.put("code", rq.code);
            ev.put("peer", d.optString("name"));
            ev.put("reqId", rq.reqId);
        } catch (Throwable ignored) { }
        emit(ev);
        final Req fr = rq;
        pool.execute(new Runnable() { @Override public void run() { wantRetryLoop(fr); } });
    }

    private void wantRetryLoop(Req rq) {
        try {
            String sid = rq.dev != null ? rq.dev.optString("_sid") : "";
            InetAddress ip = InetAddress.getByName(rq.ip);
            JSONObject want = new JSONObject();
            want.put("t", "want");
            want.put("v", PROTO);
            want.put("to", sid);
            want.put("reqId", rq.reqId);
            want.put("code", rq.code);
            want.put("nonce", rq.nonceR);
            want.put("name", devName());
            while (rRun && rReq == rq && rq.state == 0) {
                try {
                    DatagramSocket s = rTx;
                    if (s != null) { sendJson(s, want, ip, UDP_PORT); sendJson(s, want, ip, UDP_PORT); }
                } catch (Throwable ignored) { }
                long waited = SystemClock.elapsedRealtime() - rq.createdAt;
                if (waited > WAIT_REQ_MS + 5000L) {
                    boolean mine;
                    synchronized (lock) { mine = (rReq == rq); if (mine) rReq = null; }
                    if (mine) {
                        JSONObject ev = new JSONObject();
                        try { ev.put("dir", "recv"); ev.put("state", "scanning"); ev.put("note", "timeout"); } catch (Throwable ignored) { }
                        emit(ev);
                    }
                    return;
                }
                try { Thread.sleep(2000); } catch (InterruptedException e) { return; }
            }
        } catch (Throwable ignored) { }
    }

    private void connectAndReceive(final Req rq) {
        Socket c = null;
        FileOutputStream fos = null;
        try {
            c = new Socket();
            c.connect(new InetSocketAddress(rq.ip, rq.tcp), 10000);
            rClient = c;
            c.setTcpNoDelay(true);
            c.setSoTimeout(30000);
            InputStream in = c.getInputStream();
            OutputStream out = c.getOutputStream();

            JSONObject put = new JSONObject();
            put.put("t", "put");
            put.put("v", PROTO);
            put.put("reqId", rq.reqId);
            put.put("code", rq.code);
            put.put("name", devName());
            writeLine(out, put.toString());

            String goLine = readLine(in, 4096);
            if (goLine == null) throw new IOException("no go");
            JSONObject go = new JSONObject(goLine);
            if (!"go".equals(go.optString("t"))) throw new IOException("bad go");
            long total = go.optLong("bytes", 0);
            String shaWant = go.optString("sha", "");
            if (total <= 0) throw new IOException("bad bytes");

            SecretKey key = deriveKey(rq.code, rq.nonceR, rq.nonceS);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, new byte[12]));
            // 不用 CipherInputStream：GCM 解密要读到 EOF 才校验 tag，而发送方发完在等 ack（不关连接）→ 互等死锁（模拟器实测）。
            // 按 go.bytes 精确读「密文 total 字节 + 16 字节 tag」，流式 update 出明文，最后 doFinal(tag) 校验。
            File tmp = rTmp != null ? rTmp : new File(ctx.getCacheDir(), "nearby_in.zip");
            rTmp = tmp;
            fos = new FileOutputStream(tmp);
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[65536];
            byte[] tag = new byte[16];
            long cipherFed = 0, readEnc = 0, got = 0, tagGot = 0, lastEm = 0;
            long encTotal = total + 16;
            while (readEnc < encTotal) {
                int want = (int) Math.min(buf.length, encTotal - readEnc);
                int r = in.read(buf, 0, want);
                if (r < 0) throw new IOException("partial");
                readEnc += r;
                int off = 0;
                if (cipherFed < total) {
                    int dataLen = (int) Math.min(r, total - cipherFed);
                    byte[] plain = cipher.update(buf, 0, dataLen);
                    cipherFed += dataLen;
                    off = dataLen;
                    if (plain != null && plain.length > 0) {
                        fos.write(plain);
                        md.update(plain);
                        got += plain.length;
                        if (got > total) throw new IOException("too much");
                        long now = SystemClock.elapsedRealtime();
                        if (now - lastEm > 200 || got >= total) {
                            lastEm = now;
                            emitProgress("recv", "receiving", got, total);
                        }
                    }
                }
                if (off < r) {
                    int nTag = r - off;
                    if (tagGot + nTag > 16) throw new IOException("too much");
                    System.arraycopy(buf, off, tag, (int) tagGot, nTag);
                    tagGot += nTag;
                }
            }
            if (cipherFed != total || tagGot != 16) throw new IOException("partial");
            byte[] fin = cipher.doFinal(tag);
            if (fin != null && fin.length > 0) {
                fos.write(fin);
                md.update(fin);
                got += fin.length;
            }
            if (got != total) throw new IOException("partial");
            long nowEnd = SystemClock.elapsedRealtime();
            if (nowEnd - lastEm > 200 || got >= total) emitProgress("recv", "receiving", got, total);
            fos.flush();
            fos.close();
            fos = null;
            boolean shaOk = hex(md.digest()).equalsIgnoreCase(shaWant);
            try {
                JSONObject ack = new JSONObject();
                ack.put("t", "ack");
                ack.put("shaOk", shaOk);
                writeLine(out, ack.toString());
            } catch (Throwable ignored) { }
            if (!shaOk) throw new IOException("sha bad");

            rRun = false;
            rScanning = false;
            synchronized (lock) { if (rReq == rq) rReq = null; }
            rReceived = true;
            try { c.close(); } catch (Throwable ignored) { }
            rClient = null;
            try { if (rUdp != null) rUdp.close(); } catch (Throwable ignored) { }
            rUdp = null;
            JSONObject ev = new JSONObject();
            ev.put("dir", "recv");
            ev.put("state", "received");
            ev.put("bytes", total);
            emit(ev);
        } catch (Throwable t) {
            if (DBG) Log.w(TAG, "connectAndReceive end", t);
            try { if (fos != null) fos.close(); } catch (Throwable ignored) { }
            try { if (c != null) c.close(); } catch (Throwable ignored) { }
            rClient = null;
            boolean mine;
            synchronized (lock) { mine = (rReq == rq); if (mine) rReq = null; }
            try { if (rTmp != null) rTmp.delete(); } catch (Throwable ignored) { }
            if (mine && rRun) {
                String msg = String.valueOf(t.getMessage());
                String code;
                if (t instanceof javax.crypto.AEADBadTagException || msg.contains("AEAD") || msg.contains("sha")) code = "badtag";
                else if (msg.contains("partial") || msg.contains("too much") || msg.contains("bad go") || msg.contains("no go")) code = "interrupted";
                else if (t instanceof java.net.ConnectException || t instanceof SocketTimeoutException) code = "connect";
                else code = "interrupted";
                emitErr("recv", code);
            }
        }
    }

    /* ==================== 公用小工具 ==================== */

    private void stopReceiverInternal() {
        rRun = false;
        Req rq = rReq; rReq = null;
        Socket c = rClient; rClient = null;
        try { if (c != null) c.close(); } catch (Throwable ignored) { }
        try { if (rUdp != null) rUdp.close(); } catch (Throwable ignored) { }
        rUdp = null;
        try { if (rTx != null) rTx.close(); } catch (Throwable ignored) { }
        rTx = null;
        rScanning = false;
        rRaw.clear();
        rSeen.clear();
        unlockMcast();
    }

    private String devName() {
        try {
            String m = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.trim();
            String md = Build.MODEL == null ? "" : Build.MODEL.trim();
            if (m.length() > 0) m = Character.toUpperCase(m.charAt(0)) + m.substring(1);
            String all = (m + " " + md).trim();
            if (all.length() == 0) return "安卓手机";
            return all.length() > 28 ? all.substring(0, 28) : all;
        } catch (Throwable t) {
            return "安卓手机";
        }
    }

    /**
     * TCP 监听端口：优先固定 45679（adb forward / 以后"手动输 IP 兜底"都能直连），被占用再退回随机端口。
     * 单发会话只开一个；端口随 announce 里的 tcp 字段走，不写死在协议里。
     */
    private ServerSocket openTcp() throws Exception {
        try {
            ServerSocket s = new ServerSocket();
            s.setReuseAddress(true);
            s.bind(new InetSocketAddress(45679));
            return s;
        } catch (Throwable t) {
            ServerSocket s = new ServerSocket(0);
            s.setReuseAddress(true);
            return s;
        }
    }

    private DatagramSocket openUdp() throws Exception {
        Exception last = null;
        for (int i = 0; i < 8; i++) {
            try {
                DatagramSocket s = new DatagramSocket(null);
                s.setReuseAddress(true);
                s.setBroadcast(true);
                s.bind(new InetSocketAddress(UDP_PORT));
                return s;
            } catch (Exception e) {
                last = e;
                try { Thread.sleep(150); } catch (InterruptedException ie) { break; }
            }
        }
        throw last != null ? last : new Exception("udp bind failed");
    }

    private void sendJson(DatagramSocket s, JSONObject o, InetAddress addr, int port) {
        try {
            byte[] b = o.toString().getBytes(StandardCharsets.UTF_8);
            if (b.length > 8000) return;
            DatagramPacket p = new DatagramPacket(b, b.length, addr, port);
            synchronized (s) { s.send(p); }
        } catch (Throwable ignored) { }
    }

    private void dbg(String s) {
        if (!DBG) return;
        try {
            File f = new File(ctx.getCacheDir(), "nearby_dbg.log");
            if (f.length() > 150000) f.delete();
            FileOutputStream fo = new FileOutputStream(f, true);
            try {
                String ln = (System.currentTimeMillis() % 1000000) + " " + Thread.currentThread().getName() + " " + s + "\n";
                fo.write(ln.getBytes(StandardCharsets.UTF_8));
            } finally { fo.close(); }
        } catch (Throwable ignored) { }
    }

    // 只发不收的 UDP 口（临时端口，开着广播）。所有对外发包都走它，收到包只走 sUdp/rUdp
    private DatagramSocket openTx() throws Exception {
        DatagramSocket s = new DatagramSocket();
        s.setBroadcast(true);
        return s;
    }

    /** 发现/应答统一发到对方监听的 UDP_PORT（不再用包里的源端口——对方 probe 是从发送口发出的） */
    private void broadcast(DatagramSocket s, JSONObject o) {
        try {
            byte[] b = o.toString().getBytes(StandardCharsets.UTF_8);
            if (b.length > 8000) return;
            List<InetAddress> addrs = new ArrayList<InetAddress>();
            try { addrs.add(InetAddress.getByName("255.255.255.255")); } catch (Throwable ignored) { }
            try {
                for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!ni.isUp() || ni.isLoopback()) continue;
                    for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                        InetAddress bc = ia != null ? ia.getBroadcast() : null;
                        if (bc != null) addrs.add(bc);
                    }
                }
            } catch (Throwable ignored) { }
            int ok = 0;
            dbg("bcast enter " + addrs.size() + " bytes=" + b.length);
            for (InetAddress a : addrs) {
                try {
                    DatagramPacket p = new DatagramPacket(b, b.length, a, UDP_PORT);
                    synchronized (s) { s.send(p); }
                    ok++;
                    dbg("sent " + a + " ok");
                } catch (Throwable t) {
                    dbg("send fail " + a + " " + t);
                    if (bcCount < 3) if (DBG) Log.w(TAG, "bcast to " + a + " fail", t);
                }
            }
            bcCount++;
            dbg("bcast done ok=" + ok + "/" + addrs.size() + " n=" + bcCount);
            if (bcCount <= 3 || bcCount % 60 == 0) if (DBG) Log.i(TAG, "bcast n=" + bcCount + " ok=" + ok + "/" + addrs.size() + " addrs=" + addrs);
        } catch (Throwable t) {
            if (bcCount < 3) if (DBG) Log.w(TAG, "bcast fail", t);
        }
    }

    private static String readLine(InputStream in, int max) throws IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        int b;
        while ((b = in.read()) != -1) {
            if (b == '\n') break;
            if (b == '\r') continue;
            if (bos.size() >= max) throw new IOException("line too long");
            bos.write(b);
        }
        if (b == -1 && bos.size() == 0) return null;
        return new String(bos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void writeLine(OutputStream out, String s) throws IOException {
        out.write((s == null ? "" : s).getBytes(StandardCharsets.UTF_8));
        out.write('\n');
        out.flush();
    }

    private SecretKey deriveKey(String code, String nonceR, String nonceS) throws Exception {
        String nr = nonceR == null ? "" : nonceR;
        String ns = nonceS == null ? "" : nonceS;
        byte[] salt = (nr + ":" + ns).getBytes(StandardCharsets.UTF_8);
        PBEKeySpec spec = new PBEKeySpec((code + "|" + nr + "|" + ns).toCharArray(), salt, 4096, 256);
        SecretKeyFactory f = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA1");
        byte[] raw = f.generateSecret(spec).getEncoded();
        return new SecretKeySpec(raw, "AES");
    }

    private String randHex(int bytes) {
        byte[] b = new byte[bytes];
        rnd.nextBytes(b);
        return hex(b);
    }

    private static String hex(byte[] b) {
        char[] map = "0123456789abcdef".toCharArray();
        char[] out = new char[b.length * 2];
        for (int i = 0; i < b.length; i++) {
            int v = b[i] & 0xFF;
            out[i * 2] = map[v >>> 4];
            out[i * 2 + 1] = map[v & 0x0F];
        }
        return new String(out);
    }

    private static String shortMsg(Throwable t) {
        if (t == null) return "";
        String m = String.valueOf(t.getMessage());
        if (m.length() > 80) m = m.substring(0, 80);
        return m.length() == 0 ? t.getClass().getSimpleName() : m;
    }

    private void emit(JSONObject ev) {
        if (web == null || ev == null) return;
        final String js = "window.__nearbyEvent&&window.__nearbyEvent(" + JSONObject.quote(ev.toString()) + ")";
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                try { WebView w = web; if (w != null) w.evaluateJavascript(js, null); } catch (Throwable ignored) { }
            }
        });
    }

    private void emitErr(String dir, String code) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("dir", dir);
            ev.put("state", "error");
            ev.put("code", code);
            emit(ev);
        } catch (Throwable ignored) { }
    }

    private void emitWaitingNote(String note) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("dir", "send");
            ev.put("state", "waiting");
            ev.put("note", note);
            ev.put("bytes", sBytes);
            ev.put("name", sDevice);
            emit(ev);
        } catch (Throwable ignored) { }
    }

    private void emitProgress(String dir, String state, long done, long total) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("dir", dir);
            ev.put("state", state);
            ev.put("done", done);
            ev.put("total", total);
            emit(ev);
        } catch (Throwable ignored) { }
    }
}
