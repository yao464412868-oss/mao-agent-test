package com.maoyan.maoyu;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

/**
 * 闹钟到点后真正弹通知的地方。
 *
 * 为什么不是直接在 AlarmManager 的 PendingIntent 里发通知：
 *   Android 要求闹钟触发的是一个 BroadcastReceiver / Service，不能在别处"预约一个通知对象"。
 *   所以这里接住闹钟 → 组通知 → 交给 NotificationManager。
 *
 * 另一个职责：闹钟触发后把这条从「待排」副本里删掉，
 * 否则每次开机都会把已经过去的时间再排一遍（虽然会被过滤，但会让副本越积越多）。
 */
public class ReminderReceiver extends BroadcastReceiver {

    static final String CHANNEL_ID = "mao_reminder";

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (ctx == null || intent == null) return;
        String id = intent.getStringExtra("id");
        String title = intent.getStringExtra("title");
        String content = intent.getStringExtra("content");
        if (id == null || id.isEmpty()) return;

        try {
            post(ctx, id, title, content);
        } catch (Throwable ignore) { }

        // 触发过就从副本里移除：它已经兑现了，不需要开机再排
        try {
            SharedPreferences sp = ctx.getSharedPreferences("mao_reminders_native", Context.MODE_PRIVATE);
            sp.edit().remove(id).apply();
        } catch (Throwable ignore) { }
    }

    private void post(Context ctx, String id, String title, String content) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = nm.getNotificationChannel(CHANNEL_ID);
            if (ch == null) {
                ch = new NotificationChannel(CHANNEL_ID, "到点提醒", NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("到点提醒：喂药、复诊、洗澡");
                ch.enableVibration(true);
                nm.createNotificationChannel(ch);
            }
        }

        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra("reminderId", id);      // 页面收到后会滚到对应提醒
        int flag = Build.VERSION.SDK_INT >= 23
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pi = PendingIntent.getActivity(ctx, id.hashCode(), open, flag);

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            b = new Notification.Builder(ctx, CHANNEL_ID);
        } else {
            b = new Notification.Builder(ctx);
            b.setPriority(Notification.PRIORITY_HIGH);
        }
        b.setContentTitle(title == null || title.isEmpty() ? "到点了" : title)
                .setContentText(content == null || content.isEmpty() ? "该做这件事了" : content)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setAutoCancel(true)
                .setDefaults(Notification.DEFAULT_ALL)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(pi);

        if (Build.VERSION.SDK_INT >= 26) b.setChannelId(CHANNEL_ID);
        try {
            nm.notify(id.hashCode(), b.build());
        } catch (Throwable ignore) { }
    }
}
