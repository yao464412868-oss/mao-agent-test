package com.maoyan.maoyu;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * 后台存活相关的系统跳转（国产 ROM 适配）。
 *
 * 为什么单独一个类：这是"把用户送到正确的那一页"的活，和提醒调度无关。
 * 国产 ROM 没有统一 API 能直接开自启动，只能：
 *   ① 按厂商品牌列出候选页面（ComponentName），逐个 try
 *   ② 全失败就退到系统电池优化页，再失败退到应用详情页
 *
 * 组件名会随 ROM 版本变（OPPO 就有三代类名），所以每家都给多条候选，
 * 而且**永远有兜底**——绝不能出现"点了没反应"。
 *
 * 参考：AutoStartPermissionHelper 的公开厂商表 + 各厂商设置页实测类名。
 */
public class PowerHelper {

    private final Activity act;

    public PowerHelper(Activity a) {
        this.act = a;
    }

    /** 归一化品牌：xiaomi / huawei / honor / oppo / realme / oneplus / vivo / iqoo / samsung / meizu / asus / nokia / 其它 */
    @JavascriptInterface
    public String brand() {
        try {
            String man = safe(Build.MANUFACTURER).toLowerCase(Locale.ROOT);
            String br = safe(Build.BRAND).toLowerCase(Locale.ROOT);
            String s = man + "|" + br;
            if (s.contains("xiaomi") || s.contains("redmi") || s.contains("poco")) return "xiaomi";
            if (s.contains("honor")) return "honor";
            if (s.contains("huawei")) return "huawei";
            if (s.contains("oneplus")) return "oneplus";
            if (s.contains("realme")) return "realme";
            if (s.contains("oppo")) return "oppo";
            if (s.contains("iqoo")) return "iqoo";
            if (s.contains("vivo")) return "vivo";
            if (s.contains("samsung")) return "samsung";
            if (s.contains("meizu")) return "meizu";
            if (s.contains("asus")) return "asus";
            return "other";
        } catch (Throwable e) {
            return "other";
        }
    }

    /** 'ignoring'（已放行） | 'optimized'（受限，会被 Doze/厂商冻结影响） */
    @JavascriptInterface
    public String batteryState() {
        try {
            PowerManager pm = (PowerManager) act.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(act.getPackageName()) ? "ignoring" : "optimized";
        } catch (Throwable e) {
            return "unknown";
        }
    }

    /**
     * 跳到本厂商的「自启动 / 后台运行」列表页。
     * @return 命中的方案名（xiaomi/huawei/oppo/vivo/...）或 'battery'（退到电池优化页）/'details'/'fail'
     */
    @JavascriptInterface
    public String openAutoStart() {
        /*
         * 两个坑必须一起处理：
         *   ① JavascriptInterface 的方法跑在 JavaBridge 线程，startActivity 必须回主线程，
         *      否则会静默失败（实测点了没反应，页面还停在 App 里）。
         *   ② 候选组件要先用 resolveActivity 探一次，探不到再换下一条；
         *      直接 startActivity 抛异常在部分 ROM 上抓不到。
         */
        String b = brand();
        final List<Intent> candidates = new ArrayList<>();

        for (ComponentName cn : componentsFor(b)) {
            Intent i = new Intent();
            i.setComponent(cn);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            candidates.add(i);
        }
        // 一加的官方入口：标准后台优化 Action（部分 ROM 也认）
        Intent actionIntent = new Intent("com.android.settings.action.BACKGROUND_OPTIMIZE");
        actionIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        candidates.add(actionIntent);

        // 跳转 + 逐级兜底都在 attemptSequential 里做（含最末的电池优化页）
        attemptSequential(candidates, 0);
        return b;
    }

    /**
     * 逐条尝试打开厂商页面，并用"焦点是否还在本应用"来判断有没有真的跳过去。
     *
     * 为什么要验证：华为从 EMUI 10 起限制第三方应用启动 systemmanager 的界面，
     * startActivity 不报错但什么都不会发生。只靠返回值判断会得出"跳转成功"的假象，
     * 用户点了却停在原地 —— 这是最差的体验。所以 600ms 后检查一次焦点，
     * 还在本应用就试下一条，全失败再退到电池优化页。
     */
    private void attemptSequential(final List<Intent> intents, final int index) {
        android.util.Log.i("MaoPower", "attempt#" + index + "/" + intents.size());
        if (index >= intents.size()) {
            act.runOnUiThread(() -> {
                boolean ok = openBatteryOptimizationPage();
                android.util.Log.i("MaoPower", "batteryPage=" + ok);
                if (!ok) {
                    String r = openAppDetails();
                    android.util.Log.i("MaoPower", "details=" + r);
                }
            });
            return;
        }
        act.runOnUiThread(() -> {
            try {
                act.startActivity(intents.get(index));
            } catch (Throwable e) {
                android.util.Log.w("MaoPower", "start#" + index + " failed: " + e);
                attemptSequential(intents, index + 1);
                return;
            }
            new android.os.Handler(act.getMainLooper()).postDelayed(() -> {
                // 有焦点 = 没跳走（或被弹回），继续试下一条
                boolean focused = act.hasWindowFocus();
                android.util.Log.i("MaoPower", "check#" + index + " focused=" + focused);
                if (focused) attemptSequential(intents, index + 1);
            }, 600);
        });
    }

    /** 各品牌的自启动页候选（组件名随 ROM 版本变，一家给多条） */
    private List<ComponentName> componentsFor(String b) {
        List<ComponentName> list = new ArrayList<>();
        switch (b) {
            case "xiaomi":
                list.add(new ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"));
                list.add(new ComponentName("com.miui.securitycenter", "com.miui.powercenter.PowerSettings"));
                break;
            case "huawei":
            case "honor":
                list.add(new ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"));
                list.add(new ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.optimize.bootstart.BootStartActivity"));
                list.add(new ComponentName("com.huawei.systemmanager", "com.huawei.systemmanager.appcontrol.activity.StartupAppControlActivity"));
                break;
            case "oppo":
            case "realme":
                list.add(new ComponentName("com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"));
                list.add(new ComponentName("com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"));
                list.add(new ComponentName("com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"));
                break;
            case "vivo":
            case "iqoo":
                list.add(new ComponentName("com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"));
                list.add(new ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"));
                list.add(new ComponentName("com.iqoo.secure", "com.iqoo.secure.ui.permission.PermissionActivity"));
                break;
            case "oneplus":
                list.add(new ComponentName("com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity"));
                break;
            case "samsung":
                list.add(new ComponentName("com.samsung.android.lool", "com.samsung.android.sm.ui.battery.BatteryActivity"));
                list.add(new ComponentName("com.samsung.android.sm", "com.samsung.android.sm.ui.battery.BatteryActivity"));
                list.add(new ComponentName("com.samsung.android.sm_cn", "com.samsung.android.sm.ui.battery.BatteryActivity"));
                break;
            case "meizu":
                list.add(new ComponentName("com.meizu.safe", "com.meizu.safe.permission.SmartBGActivity"));
                list.add(new ComponentName("com.meizu.safe", "com.meizu.safe.security.SHOW_APPSEC"));
                break;
            case "asus":
                list.add(new ComponentName("com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity"));
                list.add(new ComponentName("com.asus.mobilemanager", "com.asus.mobilemanager.powersaver.PowerSaverSettings"));
                break;
            default:
                break;
        }
        return list;
    }

    /** 标准"忽略电池优化"授权页（会弹系统确认框，用户点"允许"即可） */
    @JavascriptInterface
    public String openBatteryOptimizations() {
        return openBatteryOptimizationPage() ? "ok" : "fail";
    }

    private boolean openBatteryOptimizationPage() {
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            i.setData(Uri.parse("package:" + act.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(i);
            return true;
        } catch (Throwable e1) {
            try {
                Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(i);
                return true;
            } catch (Throwable e2) {
                return false;
            }
        }
    }

    @JavascriptInterface
    public String openAppDetails() {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            i.setData(Uri.parse("package:" + act.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            act.startActivity(i);
            return "ok";
        } catch (Throwable e) {
            return "fail";
        }
    }

    /** 调试串：品牌 + 电池状态 */
    @JavascriptInterface
    public String info() {
        return "brand=" + brand() + ";battery=" + batteryState() + ";model=" + safe(Build.MODEL);
    }

    private static String safe(String s) {
        return s == null ? "" : s;
    }
}
