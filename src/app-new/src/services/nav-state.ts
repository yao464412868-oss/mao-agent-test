/**
 * nav-state.ts —— 给原生壳的返回键一个"现在该怎么退"的统一答案。
 *
 * 背景：用户手势左右滑 = Android 系统返回手势 = KEYCODE_BACK。
 * 原生 onKeyDown 原来只看 web.canGoBack()，于是：
 *   - 一级 tab 页滑一下 → 直接退出 App（用户以为要切 tab 或没反应）
 *   - 弹层打开时滑一下 → 也是退出 App（正确应该是关弹层）
 *
 * 这里集中回答三个问题，原生照着做即可：
 *   1. 现在有没有弹层开着？有 → 先关弹层
 *   2. 当前是不是 navigateTo 的二级页？是 → 回上级
 *   3. 是一级页吗？是 → 别退出，给"再滑一次退出"的提示
 *
 * 为什么不逐个改 19 个弹层：它们都用 .sheet-mask 这个类，
 * 查 DOM 一处就能覆盖全部，新增弹层也自动生效，不用改任何页面代码。
 */

export type NavState = {
  /** 有可见的 .sheet-mask 弹层 */
  sheetOpen: boolean
  /** 当前一级 tab 页为 true；navigateTo 的二级页为 false */
  isTab: boolean
  /** 当前路由（调试用） */
  route: string
}

const TAB_ROUTES = /^pages\/(index\/index|gallery\/gallery|profile\/profile|wiki\/wiki|settings\/settings)$/

export function readNavState(): NavState {
  let route = ''
  let isTab = true
  try {
    route = (location.hash || '').replace(/^#\/?/, '').split('?')[0]
    isTab = !route || TAB_ROUTES.test(route)
  } catch { /* 忽略 */ }

  let sheetOpen = false
  try {
    const masks = document.querySelectorAll('.sheet-mask')
    for (const el of Array.from(masks)) {
      const s = getComputedStyle(el)
      // v-if 移除的节点不在这里；仍检查 display/visibility 兜底
      if (s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length) {
        sheetOpen = true
        break
      }
    }
  } catch { /* 忽略 */ }

  return { sheetOpen, isTab, route }
}

/** 关掉最上层的弹层：给 .sheet-mask 派发 tap 事件（所有弹层的遮罩都是 @tap 关闭） */
export function closeTopSheet(): boolean {
  try {
    const masks = Array.from(document.querySelectorAll('.sheet-mask'))
    for (let i = masks.length - 1; i >= 0; i--) {
      const el = masks[i]
      const s = getComputedStyle(el)
      if (s.display !== 'none' && s.visibility !== 'hidden' && el.getClientRects().length) {
        // uni 的 @tap 由 touchstart/touchend 合成；MouseEvent('click') 在 WebView 里也能触发 @tap
        el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        return true
      }
    }
  } catch { /* 忽略 */ }
  return false
}

/**
 * 给原生的返回决策标记。
 *
 * 刻意返回极简单词而不是 JSON —— evaluateJavascript 的回调拿到的是
 * "带引号的字符串字面量"，转义引号会让字符串解析很容易出错。
 * 单词用 equals 判断，零歧义。
 */
export function backAction(): string {
  const s = readNavState()
  if (s.sheetOpen) return 'SHEET'   // 有弹层 → 关弹层
  if (!s.isTab) return 'PAGE'        // 二级页 → 退页面
  return 'TAB'                       // 一级页 → 双击退出逻辑
}

/** 挂到 window 给原生调用 */
export function installNavBridge(): void {
  try {
    const w = globalThis as any
    w.__navState = () => JSON.stringify(readNavState())
    w.__backAction = () => backAction()
    w.__closeSheet = () => closeTopSheet()
  } catch { /* 非 WebView 环境忽略 */ }
}
