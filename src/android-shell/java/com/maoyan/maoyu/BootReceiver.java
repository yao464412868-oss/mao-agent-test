package com.maoyan.maoyu;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONObject;

/**
 * 开机后把闹钟重新排上。
 *
 * 为什么必须有它：AlarmManager 里的闹钟**关机就没了**。
 * 用户周五晚上设的"周日复诊提醒"，周六手机没电关机、周日早上开机——
 * 没有这个接收器，闹钟永远不会响，用户会在医院门口发现这事。
 *
 * 为什么用 Java 里的副本而不是读 JS 的 localStorage：
 * 开机广播时 WebView 还没起来，localStorage 读不到。所以 ReminderBridge
 * 每次 allocate 时都会把 {id,title,content,at} 存一份 SharedPreferences，
 * 这里直接照着那份重排。
 *
 * 只重排"还没到期"的；过期的（比如关机期间已经过了）跳过 —— 开机瞬间
 * 弹一堆历史提醒是灾难。
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (ctx == null || intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
                && !"android.intent.action.QUICKBOOT_POWERON".equals(action)
                && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }

        try {
            SharedPreferences sp = ctx.getSharedPreferences("mao_reminders_native", Context.MODE_PRIVATE);
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            long now = System.currentTimeMillis();

            for (String id : sp.getAll().keySet()) {
                String raw = sp.getString(id, null);
                if (raw == null) continue;
                try {
                    JSONObject o = new JSONObject(raw);
                    long at = o.optLong("at");
                    if (at <= now) {
                        sp.edit().remove(id).apply();
                        continue;
                    }
                    String kind = o.optString("kind", "");
                    boolean heart = "heartbeat".equals(kind);
                    Intent i = new Intent(ctx, ReminderReceiver.class);
                    i.putExtra("id", id);
                    i.putExtra("title", o.optString("title"));
                    i.putExtra("content", o.optString("content"));
                    i.putExtra("at", at);
                    i.putExtra("kind", kind);
                    int flag = Build.VERSION.SDK_INT >= 23
                            ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                            : PendingIntent.FLAG_UPDATE_CURRENT;
                    PendingIntent pi = PendingIntent.getBroadcast(ctx, id.hashCode(), i, flag);

                    // 与 ReminderBridge 保持一致：闹钟类型用 setAlarmClock，
                    // 否则开机重排出来的那批又会被厂商的冻结策略推迟；
                    // 陪伴提醒（heartbeat）走 setAndAllowWhileIdle（轻提醒，不挂闹钟图标）
                    if (heart) {
                        boolean exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
                        try {
                            if (Build.VERSION.SDK_INT < 23) am.set(AlarmManager.RTC_WAKEUP, at, pi);
                            else if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
                        } catch (SecurityException se) {
                            try { if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi); } catch (Throwable ignore2) { }
                        } catch (Throwable ignore) { }
                    } else if (Build.VERSION.SDK_INT >= 21) {
                        Intent show = new Intent(ctx, MainActivity.class);
                        show.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                        PendingIntent showPi = PendingIntent.getActivity(
                                ctx, id.hashCode(), show,
                                Build.VERSION.SDK_INT >= 23
                                        ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                                        : PendingIntent.FLAG_UPDATE_CURRENT);
                        am.setAlarmClock(new AlarmManager.AlarmClockInfo(at, showPi), pi);
                    } else {
                        am.setExact(AlarmManager.RTC_WAKEUP, at, pi);
                    }
                } catch (Throwable ignore) { }
            }
        } catch (Throwable ignore) { }
    }
}
