import './theme.css';
import { createSSRApp } from "vue";
import App from "./App.vue";
import { bootBackup } from "./services/backup";
import i18n, { localizeStaticChrome } from "./locale";

/**
 * 备份要在业务代码读存储之前跑完：
 * 刚重装的机器上 localStorage 是空的，这里同步把手机文档目录里的快照写回去，
 * 后面的页面启动时就已经能看到四只猫了（原生桥是同步返回的）。
 */
try { bootBackup() } catch (e) { console.warn('[backup] boot failed', e) }

// #ifdef H5
/**
 * 桌面预览适配（WorkBuddy 右侧面板）：
 * uni-app H5 的 rpx 计算脚本读取 window.innerWidth 与 document.documentElement.clientWidth，
 * 并按 e / 23.4375 设置 html 的 font-size。桌面面板动辄上千像素，会把整个界面放大铺满。
 * 这里在桌面宽度（>500px）下把两者"欺骗"为 400px，让 uni-app 以为自己跑在 400px 手机里；
 * 同时给 <html> 打上 pc-h5-frame，供 App.vue 的居中手机框样式命中。
 * 真机 / 窄屏（<=500px）不执行，保持原有全屏行为。
 */
(function setupPcPhoneFrame(): void {
  try {
    // 真机/平板一律不做"手机框"：这个框是给桌面右侧面板看的，
    // 但平板 WebView 的 innerWidth 也 >500（实测 800dp），
    // 结果在折叠屏展开和 iPad 上会变成"深灰底 + 400px 手机卡片 + 大片留白"。
    // 判定用 UA + 原生桥双保险：只要有原生桥就说明跑在壳里，不是桌面预览。
    const ua = navigator.userAgent || '';
    const mobileUA = /Android|iPhone|iPad|iPod|HarmonyOS|Mobile/i.test(ua);
    const inShell = typeof (window as any).NativeSave !== 'undefined'
      || typeof (window as any).NativeVoice !== 'undefined'
      || typeof (window as any).NativeReminder !== 'undefined';
    if (mobileUA || inShell) return;

    const initialInnerWidth = window.innerWidth;
    if (initialInnerWidth <= 500) return;

    const PHONE_WIDTH = 400;
    const docEl = document.documentElement;

    const innerWidthDesc = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const clientWidthDesc = Object.getOwnPropertyDescriptor(docEl, "clientWidth");

    // 用保存的原始 getter 读真实面板宽度，避免属性被覆盖后自我判断抖动
    const rawInnerWidth = (): number =>
      innerWidthDesc && typeof innerWidthDesc.get === "function"
        ? Number(innerWidthDesc.get.call(window))
        : initialInnerWidth;
    const rawClientWidth = (): number =>
      clientWidthDesc && typeof clientWidthDesc.get === "function"
        ? Number(clientWidthDesc.get.call(docEl))
        : PHONE_WIDTH;

    docEl.classList.add("pc-h5-frame");

    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      get: () => Math.min(rawInnerWidth(), PHONE_WIDTH),
    });
    Object.defineProperty(docEl, "clientWidth", {
      configurable: true,
      get: () => Math.min(rawClientWidth(), PHONE_WIDTH),
    });

    // 首屏兜底：uni 脚本在 DOMContentLoaded / load / resize 仍会重算，
    // 最终由 App.vue 中的 html { font-size: ... !important } 锁定 400px 基准。
    docEl.style.fontSize = PHONE_WIDTH / 23.4375 + "px";
  } catch (e) {
    console.warn("[pc-frame] 桌面宽度欺骗初始化失败", e);
  }
})();
// #endif

try { localizeStaticChrome() } catch (e) { console.warn('[chrome] init failed', e) }

// #ifdef H5
/**
 * 旧 WebView（Chrome < 84 / iOS < 14.5）不支持 flex 容器的 gap。
 * 构建脚本 scripts/fix-flex-gap.mjs 会把 margin 模拟规则只生成在 .legacy-flexgap 前缀下：
 * 现代内核直接用原生 gap（不会出现 margin 回退导致的胶囊不等高/整行偏移）；
 * 只有这里判定为旧内核才加类，启用 margin 回退。
 * 注意不能用 CSS.supports('gap', '1px') 判断：旧机上 grid gap 也算支持，会误报 true。
 */
(function markLegacyFlexGap(): void {
  try {
    const ua = navigator.userAgent || '';
    let legacy = false;
    const cm = ua.match(/(?:Chrome|CriOS)\/(\d+)/);
    if (cm && !/Edg\/|OPR\/|Firefox\//.test(ua) && Number(cm[1]) < 84) legacy = true;
    if (/iPhone|iPad|iPod/.test(ua)) {
      const om = ua.match(/OS (\d+)[_.](\d+)/);
      if (om) {
        const ver = Number(om[1]) + Number(om[2]) / 10;
        if (ver < 14.5) legacy = true;
      }
    }
    if (legacy) document.documentElement.classList.add('legacy-flexgap');
  } catch { /* 忽略 */ }
})();
// #endif

export function createApp() {
  const app = createSSRApp(App);
  // 多语言：语言在创建时就定了（存储值优先，其次系统语言），
  // 之后切语言只改 i18n.global.locale，不重建 app
  app.use(i18n);
  return {
    app,
  };
}
