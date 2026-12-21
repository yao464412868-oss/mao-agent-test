package com.maoyan.maoyu;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * 到点提醒（原生实现）。
 *
 * 为什么必须原生：H5 构建里的 uni.showLocalNotification 是空实现，
 * 插件又没装，于是"晚上八点提醒喂药"在旧版里只有 App 前台才有一句气泡——
 * 锁屏/后台什么都不发生。这在国内是差评第一条。
 *
 * 设计要点：
 *   · JS 是唯一真源：每次启动/增删提醒都调 sync(json)，Java 只负责"照着排闹钟"
 *   · Java 自己存一份 SharedPreferences 副本——开机广播时 JS 还没跑起来，
 *     只能靠这份副本把闹钟重新排上
 *   · AlarmManager.setExactAndAllowWhileIdle：Doze 下也能唤醒（前提是系统允许精确闹钟，
 *     Android 12+ 需要 SCHEDULE_EXACT_ALARM，被拒时降级为 setAndAllowWhileIdle，
 *     可能延迟几分钟，但绝不丢）
 *   · 通知走 NotificationChannel（API 26+），优先级 HIGH、响铃、震动
 */
public class ReminderBridge {

    private static final String CHANNEL_ID = "mao_reminder";
    private static final String CHANNEL_NAME = "到点提醒";
    /** 陪伴提醒（系统通知心跳）的独立渠道：默认重要度，用户可单独关掉，不影响喂药/复诊 */
    private static final String HEART_CHANNEL_ID = "mao_heartbeat";
    private static final String HEART_CHANNEL_NAME = "陪伴提醒";
    /** 与 JS 约定：sync/schedule 条目里 kind=heartbeat → 轻提醒（不走 setAlarmClock、不占闹钟图标） */
    private static final String KIND_HEARTBEAT = "heartbeat";
    private static final String PREFS = "mao_reminders_native";
    private static final int REQ_NOTIFICATION = 9001;

    private final Activity act;
    private final AlarmManager am;
    private final NotificationManager nm;

    public ReminderBridge(Activity a) {
        this.act = a;
        this.am = (AlarmManager) a.getSystemService(Context.ALARM_SERVICE);
        this.nm = (NotificationManager) a.getSystemService(Context.NOTIFICATION_SERVICE);
        ensureChannel();
    }

    /** 通知渠道只建一次；改渠道属性必须换 id，否则系统会忽略改动 */
    private void ensureChannel() {
        if (Build.VERSION.SDK_INT < 26 || nm == null) return;
        NotificationChannel ch = nm.getNotificationChannel(CHANNEL_ID);
        if (ch == null) {
            ch = new NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_HIGH);
            ch.setDescription("到点提醒：喂药、复诊、洗澡");
            ch.enableVibration(true);
            ch.setShowBadge(true);
            ch.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            try { nm.createNotificationChannel(ch); } catch (Throwable ignore) { }
        }
        NotificationChannel hc = nm.getNotificationChannel(HEART_CHANNEL_ID);
        if (hc == null) {
            hc = new NotificationChannel(HEART_CHANNEL_ID, HEART_CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT);
            hc.setDescription("陪伴提醒：昨天说不舒服，第二天问一句");
            hc.setShowBadge(true);
            hc.setLockscreenVisibility(android.app.Notification.VISIBILITY_PUBLIC);
            try { nm.createNotificationChannel(hc); } catch (Throwable ignore) { }
        }
    }

    /* ==================== 权限 ==================== */

    /** 'granted' | 'denied' | 'unavailable'（API<33 视为已授予） */
    @JavascriptInterface
    public String permission() {
        if (Build.VERSION.SDK_INT < 33) return "granted";
        try {
            int r = act.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS);
            return r == PackageManager.PERMISSION_GRANTED ? "granted" : "denied";
        } catch (Throwable e) {
            return "unavailable";
        }
    }

    /**
     * 申请通知权限。必须在 UI 线程；结果回来前 JS 不要假设已授权，
     * 页面稍后调 permission() 复查即可（不额外做回调，减少状态机）。
     */
    @JavascriptInterface
    public String requestPermission() {
        if (Build.VERSION.SDK_INT < 33) return "granted";
        act.runOnUiThread(() -> {
            try {
                act.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIFICATION);
            } catch (Throwable ignore) { }
        });
        return "asked";
    }

    /** 'allowed' | 'denied' | 'unavailable'：精确闹钟能力（Android 12+） */
    @JavascriptInterface
    public String exactAlarm() {
        if (Build.VERSION.SDK_INT < 31) return "allowed";
        try {
            return am != null && am.canScheduleExactAlarms() ? "allowed" : "denied";
        } catch (Throwable e) {
            return "unavailable";
        }
    }

    /** 跳系统"闹钟和提醒"设置页，让用户放开精确闹钟 */
    @JavascriptInterface
    public String openExactAlarmSettings() {
        if (Build.VERSION.SDK_INT < 31) return "unavailable";
        act.runOnUiThread(() -> {
            try {
                Intent i = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                i.setData(Uri.parse("package:" + act.getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
            } catch (Throwable e) {
                // 部分 ROM 没有这个页面，退到应用详情
                try {
                    Intent i2 = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    i2.setData(Uri.parse("package:" + act.getPackageName()));
                    i2.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(i2);
                } catch (Throwable ignore) { }
            }
        });
        return "ok";
    }

    /** 跳本应用的通知设置页（用户点了"去开权限"时用） */
    @JavascriptInterface
    public String openNotificationSettings() {
        act.runOnUiThread(() -> {
            try {
                Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                i.putExtra(Settings.EXTRA_APP_PACKAGE, act.getPackageName());
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
            } catch (Throwable e) {
                openExactAlarmSettings();
            }
        });
        return "ok";
    }

    /** 电池优化白名单：华为/小米尤其需要，否则 Doze 会把闹钟压掉 */
    @JavascriptInterface
    public String batteryOptimized() {
        try {
            PowerManager pm = (PowerManager) act.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(act.getPackageName()) ? "ignoring" : "optimized";
        } catch (Throwable e) {
            return "unknown";
        }
    }

    @JavascriptInterface
    public String openBatterySettings() {
        act.runOnUiThread(() -> {
            try {
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                i.setData(Uri.parse("package:" + act.getPackageName()));
                act.startActivity(i);
            } catch (Throwable e) {
                try { act.startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (Throwable ignore) { }
            }
        });
        return "ok";
    }

    /* ==================== 排 / 撤 / 同步 ==================== */

    /**
     * 排一条提醒。
     * @return 'ok' | 'noPermission' | 'error'
     */
    @JavascriptInterface
    public String schedule(String id, String title, String content, long atMs) {
        if (id == null || id.isEmpty()) return "error";
        if (!"granted".equals(permission())) return "noPermission";
        try {
            savePending(id, title, content, atMs, "");
            arm(id, title, content, atMs, "");
            return "ok";
        } catch (Throwable e) {
            return "error";
        }
    }

    @JavascriptInterface
    public String cancel(String id) {
        if (id == null || id.isEmpty()) return "error";
        try {
            disarm(id);
            removePending(id);
            return "ok";
        } catch (Throwable e) {
            return "error";
        }
    }

    /**
     * 全量同步：JS 把"当前所有未到期的提醒"推过来，Java 按这份对账。
     *
     * 为什么用全量而不是增量：增量一旦漏一条（比如页面刷新时没调到 cancel），
     * 就会留下幽灵闹钟——到点弹出已经删掉的提醒，比不弹更吓人。
     *
     * 入参形如：[{"id":"r1","title":"喂药","content":"🐈 该喂药了","at":1796556000000}]
     */
    @JavascriptInterface
    public String sync(String json) {
        try {
            JSONArray arr = new JSONArray(json == null || json.isEmpty() ? "[]" : json);
            List<String> keep = new ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                String id = o.optString("id");
                if (id.isEmpty()) continue;
                long at = o.optLong("at");
                if (at <= System.currentTimeMillis()) continue;   // 过期的不用排
                keep.add(id);
                savePending(id, o.optString("title"), o.optString("content"), at, o.optString("kind", ""));
                if ("granted".equals(permission())) arm(id, o.optString("title"), o.optString("content"), at, o.optString("kind", ""));
            }
            // 清掉不在本次列表里的（已删除/已完成）
            SharedPreferences sp = act.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            for (String stale : new ArrayList<>(sp.getAll().keySet())) {
                if (!keep.contains(stale)) {
                    disarm(stale);
                    removePending(stale);
                }
            }
            return "ok";
        } catch (Throwable e) {
            return "error";
        }
    }

    /** 调试用：现在排了几条、剩多久 */
    @JavascriptInterface
    public String info() {
        try {
            SharedPreferences sp = act.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            return "count=" + sp.getAll().size() + ";perm=" + permission() + ";exact=" + exactAlarm();
        } catch (Throwable e) {
            return "error";
        }
    }

    /* ==================== 内部 ==================== */

    private void arm(String id, String title, String content, long atMs, String kind) {
        if (am == null) return;
        PendingIntent pi = buildIntent(id, title, content, atMs, kind, PendingIntent.FLAG_UPDATE_CURRENT);
        if (pi == null) return;
        if (KIND_HEARTBEAT.equals(kind)) {
            /*
             * 陪伴提醒不是"到点必须做"的事：不占 setAlarmClock（不挂状态栏闹钟图标、不依赖精确闹钟权限），
             * 用 setAndAllowWhileIdle 就够 —— Doze 下可能晚几分钟，JS 把槽位都排在 20:30 前，留了余量。
             */
            boolean exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
            try {
                if (Build.VERSION.SDK_INT < 23) am.set(AlarmManager.RTC_WAKEUP, atMs, pi);
                else if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi);
                else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi);
            } catch (SecurityException se) {
                // 精确闹钟权限在调用瞬间被收回：退模糊，晚一点但别丢
                try { if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi); } catch (Throwable ignore2) { }
            } catch (Throwable ignore) { }
            return;
        }
        /*
         * 优先用 setAlarmClock。
         *
         * 为什么不是 setExactAndAllowWhileIdle：华为/小米在息屏后会"冻结"应用，
         * 实测 1.0.1 用 setExact 时闹钟被推迟到 5 天后（dumpsys alarm 里
         * requester=+5d23h...）。setAlarmClock 属于"用户可见的闹钟"，
         * 系统不能随意丢弃或大幅推迟，是提醒类 App 唯一可靠的类型。
         *
         * 代价：状态栏会出现闹钟图标。对"喂药提醒"这种场景，这个代价可以接受——
         * 用户宁可看到图标，也不能错过吃药。
         */
        boolean exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
        try {
            if (Build.VERSION.SDK_INT >= 21) {
                Intent show = new Intent(act, MainActivity.class);
                show.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                PendingIntent showPi = PendingIntent.getActivity(
                        act, id.hashCode(), show,
                        Build.VERSION.SDK_INT >= 23
                                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                                : PendingIntent.FLAG_UPDATE_CURRENT);
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(atMs, showPi), pi);
            } else if (exact) {
                am.setExact(AlarmManager.RTC_WAKEUP, atMs, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, atMs, pi);
            }
        } catch (SecurityException se) {
            // 精确闹钟被拒：退到允许空闲唤醒的模糊闹钟，可能晚几分钟但不丢
            try {
                if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMs, pi);
                else am.set(AlarmManager.RTC_WAKEUP, atMs, pi);
            } catch (Throwable ignore) { }
        } catch (Throwable ignore) { }
    }

    private void disarm(String id) {
        if (am == null) return;
        PendingIntent pi = buildIntent(id, "", "", 0, "", PendingIntent.FLAG_UPDATE_CURRENT);
        if (pi == null) return;
        try {
            am.cancel(pi);
            pi.cancel();
        } catch (Throwable ignore) { }
    }

    private PendingIntent buildIntent(String id, String title, String content, long atMs, String kind, int flags) {
        try {
            Intent i = new Intent(act, ReminderReceiver.class);
            i.putExtra("id", id);
            i.putExtra("title", title);
            i.putExtra("content", content);
            i.putExtra("at", atMs);
            i.putExtra("kind", kind == null ? "" : kind);
            int reqCode = id.hashCode();
            if (Build.VERSION.SDK_INT >= 23) {
                return PendingIntent.getBroadcast(act, reqCode, i, flags | PendingIntent.FLAG_IMMUTABLE);
            }
            return PendingIntent.getBroadcast(act, reqCode, i, flags);
        } catch (Throwable e) {
            return null;
        }
    }

    private void savePending(String id, String title, String content, long atMs, String kind) {
        try {
            JSONObject o = new JSONObject();
            o.put("id", id);
            o.put("title", title == null ? "" : title);
            o.put("content", content == null ? "" : content);
            o.put("at", atMs);
            o.put("kind", kind == null ? "" : kind);
            act.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(id, o.toString()).apply();
        } catch (Throwable ignore) { }
    }

    private void removePending(String id) {
        try {
            act.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(id).apply();
        } catch (Throwable ignore) { }
    }
}
