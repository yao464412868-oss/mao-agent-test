<script setup lang="ts">
import { onLaunch, onShow, onHide } from "@dcloudio/uni-app";
import { onNotificationClick, syncNative, rollRepeats } from "./services/reminder-scheduler";
import { migrateIfNeeded, backfillPetProfiles } from "./services/store";
import { migrateRxIntervalsOnce } from "./services/prescription";
import { syncAllCheckups } from "./services/checkup-plan";
import { syncAllCare } from "./services/care-plan";
import { syncAllVaccines } from "./services/vaccine-plan";
import { loadEngine, saveEngine } from "./services/ai-engine"
import { isOfflineLocked, syncOfflineToNative } from "./services/offline-lock";
import { applyChrome } from "./locale";
import { installNavBridge } from "./services/nav-state";
import { installGestureNav } from "./services/gesture-nav";
import { syncCamPrefs } from "./services/moments";

onLaunch(() => {
  // 「完全不联网」锁状态同步给原生层（新用户默认开；壳未实现 setOffline 时静默跳过）
  try { syncOfflineToNative(); } catch (e) { console.warn('[App] 离线锁同步失败', e); }
  // 系统相机开关（85 号）：localStorage 里的两个拍照/录像开关同步给原生壳（壳的 prefs 决定走系统相机还是自研）
  try { syncCamPrefs(); } catch (e) { console.warn('[App] 相机开关同步失败', e); }
  // 启动即与原生闹钟对账：上个版本可能在关机/清数据后留下不一致，
  // 这里按当前提醒列表重排一遍，保证"锁屏也能响"从冷启动就成立。
  try {
    // 先把过期的重复项滚到下一周期，再与系统闹钟对账
    rollRepeats()
    syncNative()
  } catch (e) {
    console.warn('[App] 原生提醒同步失败', e)
  }
  // 多猫迁移必须先于任何页面读取：旧 key 原样保留，失败留在 legacy 可回滚。
  try {
    migrateIfNeeded();
  } catch (e) {
    console.warn('[App] 多猫迁移失败，按旧版行为继续', e);
  }
  // 旧版把「每月一次」的驱虫药存成了每天：补一次间隔，否则修了代码旧条目照样天天响。
  // 必须放在多猫迁移之后（迁移前提醒可能还没归属到猫）。
  try {
    const fixed = migrateRxIntervalsOnce();
    if (fixed) console.warn('[App] 已修正 ' + fixed + ' 条用药提醒的重复间隔');
  } catch (e) {
    console.warn('[App] 用药间隔迁移失败', e);
  }
  /* 体检/护理/疫苗排期 + 档案回填不卡首屏：它们会批量写系统闹钟（7 天窗口展开），
     同步跑在 onLaunch 里会拖慢首帧（冷启动空白 10s+ 复验 major）。
     延后到首帧之后再做，失败同样只 warn。 */
  setTimeout(() => {
    // 体检节奏：按年龄排下一次体检，排进系统提醒（锁屏也能响）
    try { syncAllCheckups(); } catch (e) { console.warn("[App] 体检排期失败", e); }
    // 日常护理排期：驱虫 / 指甲 / 洗澡 / 梳毛
    try { syncAllCare(); } catch (e) { console.warn("[App] 护理排期失败", e); }
    // 疫苗排期：幼猫系列针 + 年度加强
    try { syncAllVaccines(); } catch (e) { console.warn("[App] 疫苗排期失败", e); }
    // 老版本只在档案存储里写品种/年龄，宠物索引那份一直是空的。
    // 补一次，健康对比页才看得到（幂等，已有值不覆盖）。
    try {
      backfillPetProfiles();
    } catch (e) {
      console.warn('[App] 档案资料回填失败', e);
    }
  }, 400);
  // 引擎路由：
  //   App 默认 local-device（端侧模型），失败自动转云端再转预设；
  //   H5 默认 local（开发机 localhost:8788）。
  //   只有"选了纯云端但没填 Key"才需要提前落预设，避免每次白等超时。
  try {
    const cfg = loadEngine();
    if (cfg.engine === 'cloud' && (!cfg.apiKey || isOfflineLocked())) {
      saveEngine({ engine: 'preset' });
    }
  } catch (e) {
    console.warn('[App] 引擎回落失败', e);
  }
  // 记下第一次打开的日子：档案页/记录页的「认识 N 天」由它真算，不再写死 28
  try {
    const store = (globalThis as any).localStorage;
    if (store && !store.getItem('cat_first_day_v1')) {
      const d = new Date();
      const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      store.setItem('cat_first_day_v1', key);
    }
  } catch (e) {
    console.warn('[App] 写入 cat_first_day_v1 失败', e);
  }
  // 点击本地通知：先记下 reminderId，再进对话页；对话页 onLoad/onShow 会消费它并弹猫味气泡
  onNotificationClick(({ reminderId }) => {
    try {
      const store = (globalThis as any).localStorage;
      if (store) store.setItem('cat_pending_reminder', reminderId);
    } catch (e) {
      console.warn('[App] 写入 cat_pending_reminder 失败', e);
    }
    uni.switchTab({
      url: '/pages/index/index',
      fail: () => {
        // 切换失败兜底：对话页 onShow 仍会读到 cat_pending_reminder 并处理
      }
    });
  });
});
/**
 * 返回键状态桥：原生侧按返回键/手势时来问"现在有弹层吗、是几级页"，
 * 由 nav-state.ts 集中回答，不依赖逐个页面改代码。
 */
installNavBridge()
installGestureNav()

/**
 * 手势层与原生返回键共用的返回入口。
 *
 * 为什么必须由这里桥接：H5 编译后 window.uni 是个空壳（Object.keys 为空），
 * 但模块闭包里的 uni 是真的有 navigateBack。原生侧在 window 作用域判断
 * `uni.navigateBack` 永远是 undefined，所以必须回调到这里。
 *
 * 兜底顺序：
 *   1. uni.navigateBack —— 正常页面栈
 *   2. history.back()    —— 当 history.state.back 有值时（uni 把路由栈存在这里）
 * 两级都失败就返回 false，让原生决定是否退出。
 */
;(globalThis as any).__navBack = () => {
  try {
    uni.navigateBack({ delta: 1 })
    return true
  } catch { /* 落到下一层 */ }
  try {
    const st = history.state
    if (st && st.back) { history.back(); return true }
  } catch { /* 忽略 */ }
  return false
}

/** 一级页第一次点返回：给个提示，2 秒内再点才真退出（原生侧计时） */
;(globalThis as any).__backHint = () => {
  try {
    uni.showToast({ title: '再滑一次退出', icon: 'none', duration: 1500 })
  } catch { /* 忽略 */ }
}

onShow(() => {
  // 回到前台再对账一次：用户可能刚在系统设置里给了通知权限，
  // 而权限之前排的提醒是"只存不排"的（schedule 返回 noPermission），必须补排。
  // 先把过期的重复项滚到下一周期，再对账——顺序反了会先排一堆已经过期的闹钟。
  try { rollRepeats() } catch { /* 忽略 */ }
  try { syncNative() } catch { /* 忽略 */ }
  /*
   * 导航栏标题和 tabBar 文字来自 pages.json，是编译期写死的静态配置，
   * 不参与 i18n。所以每次回到前台都按当前语言重刷一遍。
   * 原来只 setTimeout(0)：冷启动载入画面期间 tabBar 还停在 pages.json 的
   * 静态简体「对话/日程/档案/百科/设置」，载入完成才变繁体（复验 major）。
   * 现在同步先刷一次（此时 tabBar 已建好），下一帧再兜底一次。
   */
  try { applyChrome() } catch { /* 忽略 */ }
  setTimeout(() => applyChrome(), 0);
  setTimeout(() => applyChrome(), 120);
});
onHide(() => {
  // 切后台的落盘由 backup.ts 的 visibilitychange 监听负责，这里不用重复做
});
</script>
<style>

/* 全局设计 token / .glass / .toast 唯一真源：src/styles/tokens.css */
@import './styles/tokens.css';

/* ============================================================
 * 全局箭头 .chev —— 展开 / 收起专用
 *
 * 为什么不用 › ˅ ▾ 这些字符：
 *   1) 同一字符在不同字体下大小、粗细、垂直位置都不一样，实测在
 *      WebView 里 11px 的 › 笔画不足 1px，看上去像一粒灰；
 *   2) 字符只能整体缩放，没法同时控"尺寸"和"笔画粗细"；
 *   3) 向右的 › 在列表里的通用语义是"进入下一级"，用它表示"下面
 *      还有内容"会让用户预期跳页，结果内容在下面是撑开的。
 *
 * 所以展开类一律用 CSS 画的 chevron：默认向下（下面有东西），
 * 展开时转 180° 变向上。进入下级仍用 ›，但要走 --caret-size。
 *
 * 用法：<view class="chev" :class="{ on: 展开状态 }" aria-hidden="true" />
 * ============================================================ */
.chev {
  flex: none;
  position: relative;
  width: var(--chev-size);
  height: var(--chev-size);
  display: inline-block;
  vertical-align: middle;
}
.chev::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 46%;
  width: 44%;
  height: 44%;
  border-right: var(--chev-stroke) solid var(--caret);
  border-bottom: var(--chev-stroke) solid var(--caret);
  border-radius: 1px;
  transform: translate(-50%, -50%) rotate(45deg);
  transition: transform .2s cubic-bezier(.22, 1, .36, 1),
              border-color .2s ease-out;
}
/* 展开：转 180° 指向上，同时加深一档，让"我现在开着哪个"一眼可见 */
.chev.on::before {
  transform: translate(-50%, -50%) rotate(225deg);
  border-color: var(--rust-deep);
}
@media (prefers-reduced-motion: reduce) {
  .chev::before { transition: none; }
}


/* ============================================================
 * 平板：内容列居中（止血版，不做分栏）
 *
 * 前提：manifest 里 rpxCalcMaxDeviceWidth=750，宽于手机的设备一律按
 * 375 基准算 rpx —— 字号、行高、44px 触区都不再随屏宽膨胀。
 * 所以这里只需要给页面根容器灌左右内边距，把内容收成一条可读的列，
 * 纸张底色仍然铺满整屏。
 *
 * 不加 #ifdef：App 端要生效；H5 桌面预览会把页面塞进 400px 手机框
 * （html.pc-h5-frame），这里排除它，免得在预览壳里再缩一次。
 * ============================================================ */

/* ============================================================
 * 宽度突变过渡（折叠屏展开/折叠、分屏、横竖屏旋转）
 *
 * 这三类外壳在断点切换时同时换位置：内容列的左右 padding、
 * tabBar 的宽度与左偏移、顶部栏的 padding。三处一起瞬跳，
 * 观感就是"闪一下"。
 *
 * transition 必须写在媒体查询【外面】：写在里面的话，只有新断点
 * 已匹配后规则才生效，过渡来不及建立，等于没写。
 * 写成全局规则后，手机上 padding 值不变不会触发，无副作用。
 * ============================================================ */
html:not(.pc-h5-frame) .page {
  transition: padding-left .22s cubic-bezier(.2, 0, 0, 1),
              padding-right .22s cubic-bezier(.2, 0, 0, 1);
}
html:not(.pc-h5-frame) uni-tabbar,
html:not(.pc-h5-frame) .uni-tabbar-bottom,
html:not(.pc-h5-frame) .uni-tabbar {
  transition: width .22s cubic-bezier(.2, 0, 0, 1),
              left .22s cubic-bezier(.2, 0, 0, 1);
}
html:not(.pc-h5-frame) .topbar {
  transition: padding-left .22s cubic-bezier(.2, 0, 0, 1),
              padding-right .22s cubic-bezier(.2, 0, 0, 1);
}

/* ------------------------------------------------------------
 * 内容列宽度：连续函数，不用断点
 *
 * 原来是 600 / 900 两个断点：折叠屏展开时宽度是突变的，
 * 断点会让 padding 从 0 直接跳到 104，加上过渡又会被 resize 打断，
 * 观感就是"闪一下"。
 *
 * 改成 min/max 连续函数后，宽度每变 1px，padding 只变 0.5px，
 * 不存在跳变点。数学上与旧断点等价：
 *   768  → 内容列 560，padding 104（与原来一致）
 *   1024 → 内容列 640，padding 192（与原来一致）
 *   411  → 内容列全宽，padding 0
 * ------------------------------------------------------------ */
html:not(.pc-h5-frame) {
  /* 内容列宽度：连续函数，不用断点
   *
   * 原来是 600 / 900 两个断点。折叠屏展开时宽度是突变的，断点会让
   * padding 从 0 直接跳到 104，过渡又会被 resize 打断 —— 观感是"闪一下"。
   * 改成连续函数后宽度每变 1px、padding 只变 0.5px，没有跳变点。
   *
   * 数学上与旧断点等价：
   *   411  → 内容列全宽，padding 0
   *   768  → 内容列 560，padding 104（与原来一致）
   *   1024 → 内容列 640，padding 192（与原来一致）
   *
   * 三个变量保证「内容列 / tabBar / 顶部栏」永远用同一套数，不会再出现
   * tabBar 铺满而正文收窄的半适配状态。 */
  /* 上架前修：原上限 640 在 iPad(834~1194) 与横屏平板上留白过大，正文被压成窄列。
     放宽到 780 / 0.78——既是连续函数无跳变，又让大屏真正用起来；
     手机段（411→全宽、768→560）数值不变，不受影响。
     第 5 轮复验再修：0.78 在 iPad 834 上只算出 650，仍偏窄；≥768 单独改成
     「视口减 48px，封顶 780」：768→720、834→780、1024+→780。
     放在媒体查询里，手机段（<768）仍走原来的连续函数，完全不动。 */
  /* 旧 Android WebView（Nexus 5X / Android 10 的旧 WebView）不支持 CSS min()/max()：
     用它们定义 --col/--col-w 会让变量在计算值时失效 → .uni-tabbar 的 width:var(--col-w)
     回退成收缩宽度，底部导航塌成左下角一条小字（第 6/7 轮小屏简体复验 major）。
     改成媒体查询分段 + 纯 px/vw/calc（只做减法和除以数字），各宽度档与原来的连续函数等价：
       <560 → 100vw / pad 0
       560–717 → 560 / pad (100vw-560)/2
       718–767 → 78vw / pad 11vw
       768–827 → 100vw-48 / pad 24
       ≥828 → 780 / pad (100vw-780)/2 */
  --col: 560px;
  --col-w: 100vw;
  --col-pad: 0px;
}
@media (min-width: 560px) {
  html:not(.pc-h5-frame) { --col-w: 560px; --col-pad: calc((100vw - 560px) / 2); }
}
@media (min-width: 718px) {
  html:not(.pc-h5-frame) { --col-w: 78vw; --col-pad: 11vw; }
}
@media (min-width: 768px) {
  html:not(.pc-h5-frame) { --col: calc(100vw - 48px); --col-w: calc(100vw - 48px); --col-pad: 24px; }
}
@media (min-width: 828px) {
  html:not(.pc-h5-frame) { --col: 780px; --col-w: 780px; --col-pad: calc((100vw - 780px) / 2); }
}
html:not(.pc-h5-frame) .page {
  box-sizing: border-box !important;
  padding-left: var(--col-pad);
  padding-right: var(--col-pad);
}
/* 底部导航必须和内容列同一套变量。原来只改了外层 <uni-tabbar>（它只是 0 高壳），
   真正画底色/排按钮的是里面那层 div.uni-tabbar（position:fixed; left:0; right:0），
   它没被收窄 → 834 的 iPad 上正文 650、底导 834 拉满、图标对不上列。
   三层都钉成 --col-w / --col-pad，手机段 pad=0、col-w=100vw，数值不变。 */
html:not(.pc-h5-frame) uni-tabbar,
html:not(.pc-h5-frame) .uni-tabbar-bottom,
html:not(.pc-h5-frame) .uni-tabbar {
  width: var(--col-w) !important;
  left: var(--col-pad) !important;
  right: auto !important;
}
html:not(.pc-h5-frame) .uni-tabbar-border {
  width: 100% !important;
  left: 0 !important;
}
/* H5 原生导航栏是 fixed 的页头：不管 pages.json 的 navigationBarBackgroundColor
   有没有带到（200% 字号 / 不同壳里偶发丢失），都钉死纸色实底 + 层级，
   滚动正文绝不会从标题后面透出来。 */
html:not(.pc-h5-frame) uni-page-head,
html:not(.pc-h5-frame) uni-page-head .uni-page-head {
  /* 用字面色不用 var(--paper)：200% 字号复验里页头背景没生效、正文从标题下透出来。
     两层都钉死实底 + 外层硬裁剪。 */
  background-color: #f3eee4 !important;
  overflow: hidden !important;
  /* 底边用 inset 阴影画 1px 分隔线（不占高度，44px 占位不用跟着改）：
     正文滚到标题下沿时有一条清楚的边界，不会像从标题后面直接透出来。 */
  box-shadow: inset 0 -1px 0 rgba(33, 30, 26, .07) !important;
}
/* 200% 字号时页头标题字号翻倍会撑出 44px 的页头、压到滚动正文上
   （复验 major：标题 bounds 高 163px）。页头标题限死在 17px/30px 行高，
   外层 overflow:hidden 兜底裁剪；标题只是导航标签，不跟随正文字号放大。 */
html:not(.pc-h5-frame) uni-page-head { padding-top: calc(2px + env(safe-area-inset-top)) !important; padding-bottom: 2px !important; }
html:not(.pc-h5-frame) uni-page-head .uni-page-head-bd { overflow: hidden !important; height: 100%; }
html:not(.pc-h5-frame) uni-page-head .uni-page-head__title {
  /* 不写 max-height/overflow：200% 字号（WebView textZoom）下字形比 30px 行盒高，
     会裁掉上半截（复验 major）。只限字号 + 紧凑行高，剩下的交给 44px 页头的硬裁剪。 */
  font-size: 17px !important;
  line-height: 1.1 !important;
  white-space: nowrap !important;
}
/* 顶部栏是 absolute 全宽，里面的猫名胶囊原本贴屏幕左边 14px。
   补上内容列偏移 + 原有的 28rpx 内边距；手机上 --col-pad=0，等于原值。 */
html:not(.pc-h5-frame) .topbar {
  padding-left: calc(var(--col-pad) + 28rpx) !important;
  padding-right: calc(var(--col-pad) + 28rpx) !important;
}

@media (min-width: 600px) {
  /* ------------------------------------------------------------
   * rpx 封顶（这条是平板适配的地基）
   *
   * manifest 里的 rpxCalcMaxDeviceWidth 只对 app-plus 打包生效，
   * 而安卓壳加载的是 H5 包 —— H5 的 rpx 由运行时按 clientWidth 算
   * （750rpx = 100vw），平板 800dp 上 1rpx 从 0.5px 变成 1.07px，
   * 字号、气泡、触区全部翻倍，实测整个界面像被放大镜罩住。
   *
   * 375 / 23.4375 = 16px，即"按 375 基准计算"的等价写法。
   * 钉住之后平板上字号与手机一致，宽度靠下面的内容列约束。
   * ------------------------------------------------------------ */
  /* 上架前修：原来钉死 16px 让平板字号与手机一模一样，1194px 的 iPad 上
     正文只有 11–13px、说明 9–10px，大屏上明显偏小。适度抬高 rpx 基准
     （1rpx = font-size/32）：17.5px 起，正文约 +9%，说明同步放大。
     只抬一档、不放开跟随屏宽，避免回到"整个界面被放大镜罩住"。 */
  /* 第 5 轮复验：iPad 834（竖屏）上字号仍只有 12px 为主、正文 14px。
     在 768 起把根字号再抬到 18.5（28rpx 正文 = 16.2px、26rpx = 15.0px），
     ≥1024 再抬一档到 19。手机段（<768）仍按上面的 17.5 只作用于 ≥600。 */
  html:not(.pc-h5-frame) {
    font-size: 17.5px !important;
  }
}
@media (min-width: 768px) {
  html:not(.pc-h5-frame) {
    font-size: 18.5px !important;
  }
}
@media (min-width: 1024px) {
  html:not(.pc-h5-frame) {
    font-size: 19px !important;
  }
}

/* ------------------------------------------------------------
 * 大屏补两处"只收内容列、没收外壳"的漏
 *
 * rpxCalcMaxDeviceWidth=750 已经把字号锁在 375 基准，所以平板上正文宽度是对的；
 * 但底部导航和弹层还是按 rpx 算的固定尺寸（tabbar 拉满整屏、sheet 只有 310px），
 * 结果就是：正文一条 560 的列，脚下一排图标铺到屏幕两端，弹窗像块膏药。
 * 这里把这两类"外壳"对齐到内容列宽度。
 * ------------------------------------------------------------ */
@media (min-width: 600px) {
  /* 选择器必须是标签名 uni-tabbar：
     uni 渲染出来的元素是 <uni-tabbar class="uni-tabbar-bottom">，
     类名里不含独立的 uni-tabbar token，写 `.uni-tabbar` 类选择器匹配不到。
     tabBar 宽度已改为全局 --col-w 变量驱动（见上方），这里不再按断点写死。 */
  html:not(.pc-h5-frame) .sheet {
    max-width: 520px !important;
  }
  html:not(.pc-h5-frame) .toast {
    max-width: 420px !important;
  }
}
@media (min-width: 900px) {
  html:not(.pc-h5-frame) .sheet {
    max-width: 600px !important;
  }
}

/* #ifdef H5 */
/* ------------------------------------------------------------
 * uni-app H5 的 picker 选择器弹层挂在 body 下、默认 z-index: 999。
 * 页内的玻璃抽屉是 1000，会把选择器整个压住 —— 表现就是"点了没反应"。
 * 提到抽屉之上，日历/时间滚轮才看得见、点得到。
 * ------------------------------------------------------------ */
.uni-picker-container {
  z-index: 2100 !important;
}
/* #endif */

/* #ifdef H5 */
/* ============================================================
 * 页面根容器写死 100vh 会顶到 tabBar 底下 —— 输入框和「📷」会被 tab 遮住、
 * 点不到。这里把 page-body 高度交还给 uni 的 wrapper（已扣掉导航栏 + tabBar）。
 *
 * 原来只在 ≤500px 生效，平板 H5 打开时又踩回同一个坑（输入条整条落到
 * tabBar 后面）。既然是 H5 的宿主问题，就与宽度无关，改成全宽生效；
 * 桌面预览那套 400px 外壳另有 .page{height:100%}，不冲突。
 * ============================================================ */
uni-page-body {
  height: 100% !important;
}
.page {
  height: 100% !important;
  max-height: 100% !important;
}
/* #endif */

/* #ifdef H5 */
/* ============================================================
 * 桌面预览：把 H5 收进一台"手机"里
 * main.ts 在视口 > 500px 时给 html 加 .pc-h5-frame，并把
 * innerWidth/clientWidth 欺骗为 400，rpx 基准随之固定。
 * 这里负责视觉外壳，并把页面根容器的 100vw/100vh 改成 100%，
 * 否则 vw/vh 会无视 400px 容器限宽而铺满整个面板。
 * ============================================================ */
@media (min-width: 501px) {
  html.pc-h5-frame,
  html.pc-h5-frame body {
    height: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    background: #2b2b30 !important;
    overflow: hidden !important;
  }

  html.pc-h5-frame body {
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
    min-height: 100vh !important;
  }

  /* rpx 基准锁定 400px：CSS !important 可覆盖 uni 写入的内联 fontSize */
  html.pc-h5-frame {
    font-size: 17.06666667px !important; /* 400 / 23.4375 */
  }

  html.pc-h5-frame #app {
    position: relative !important; /* 让 fixed 的 uni 导航栏改为相对手机框 */
    width: 400px !important;
    max-width: 400px !important;
    height: min(844px, calc(100vh - 40px)) !important;
    flex: 0 0 auto !important;
    margin: 0 !important;
    border-radius: 28px !important;
    overflow: hidden !important;
    background: #f3eee4 !important;
    box-shadow: 0 20px 70px rgba(0, 0, 0, .55), 0 0 0 1px rgba(255, 255, 255, .07) !important;
  }

  /* 关键：给 #app 加一个 transform，它会成为 position:fixed 子元素的"包含块"。
     页面里的抽屉 / 遮罩 / 浮层都是 fixed + inset:0，没有这一条就会按浏览器视口
     铺满整个面板 —— 表现是抽屉比手机框宽、还从框底下溢出去（按钮被 tabBar 切）。
     加了之后这些浮层的 0/100% 全部按手机框算，自动收进框内。 */
  html.pc-h5-frame #app {
    transform: translateZ(0);
  }

  html.pc-h5-frame uni-app,
  html.pc-h5-frame uni-page,
  html.pc-h5-frame uni-page-wrapper,
  html.pc-h5-frame uni-page-body {
    width: 100% !important;
    max-width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
  }

  html.pc-h5-frame uni-page-body {
    height: 100% !important;
  }

  /* uni 原生导航栏默认是 fixed 到整个视口，改为相对 400px 手机框 */
  html.pc-h5-frame .uni-page-head {
    position: absolute !important;
    left: 0 !important;
    right: 0 !important;
    top: 0 !important;
    width: 100% !important;
    max-width: 100% !important;
  }

  /* tabBar 同理：改为相对手机框定位，避免 fixed 铺满整个浏览器视口
     注意：uni 的 tabbar 元素 class 是 .uni-tabbar-bottom，不是 .uni-tabbar，
     只写后者选择器永远匹配不到，tabbar 会一直贴在浏览器底部、跑到手机框外面。 */
  html.pc-h5-frame uni-tabbar,
  html.pc-h5-frame .uni-tabbar,
  html.pc-h5-frame .uni-tabbar-bottom {
    position: absolute !important;
    left: 0 !important;
    right: 0 !important;
    bottom: 0 !important;
    top: auto !important;
    width: 100% !important;
    max-width: 100% !important;
    transform: none !important;
  }

  /* picker 选择器弹层同样 fixed 到整个视口，桌面预览下要收进手机框：
     宽 = 手机框宽，高 = 手机框高，整体居中，圆角跟着手机框走 */
  html.pc-h5-frame .uni-picker-container {
    left: 50% !important;
    right: auto !important;
    top: 50% !important;
    bottom: auto !important;
    width: 400px !important;
    max-width: 400px !important;
    height: min(844px, calc(100vh - 40px)) !important;
    transform: translate(-50%, -50%) !important;
    border-radius: 28px !important;
    overflow: hidden !important;
  }

  /* uni 在 ≥500px 时会把 picker 面板切成 300px 的桌面小浮窗、并去掉遮罩。
     手机框里要还原成"底部全宽面板 + 有遮罩"，否则看起来像飘在中间的对话框。 */
  html.pc-h5-frame .uni-picker-container .uni-picker-custom {
    width: 100% !important;
    max-width: 100% !important;
    left: 0 !important;
    right: 0 !important;
    top: auto !important;
    bottom: 0 !important;
    transform: translateY(100%) !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    opacity: 1 !important;
  }
  html.pc-h5-frame .uni-picker-container .uni-picker-custom.uni-picker-toggle {
    transform: translateY(0) !important;
  }
  /* 遮罩背景同时还原，否则手机框里没有"变暗"的层次 */
  html.pc-h5-frame .uni-picker-container .uni-mask.uni-picker-mask {
    background: rgba(33, 30, 26, .38) !important;
  }

  /* 关键技巧：100vw/100vh -> 100%，让页面遵守 400px 手机框限宽 */
  html.pc-h5-frame .page {
    width: 100% !important;
    height: 100% !important;
    max-width: 100% !important;
    max-height: 100% !important;
    border-radius: 0 !important;
  }
}
/* #endif */
</style>
