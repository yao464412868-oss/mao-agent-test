/**
 * useBubbleMenu —— 气泡长按菜单
 *
 * 2026-12-09 重做手势检测。
 *
 * 原实现用 uni 的 `@longpress`，有两个硬伤：
 *   1. 触发时长约 350ms，比规范（500ms）短得多，手指刚按住就触发
 *   2. **不检测手指移动** —— 用户在滑动聊天记录时，手指按住某条气泡
 *      超过 350ms，菜单就弹出来了。这是「手滑误触」的直接原因。
 *
 * 现在改为自己实现，按移动端长按规范补齐四件事：
 *   · 500ms 触发（iOS 默认 0.5s，Android 官方推荐 400–500ms）
 *   · 位移超过 10px 立刻取消 —— 判定为用户在滚动，不是长按
 *   · 到点震动 —— 触觉是长按唯一的「确认音」，没有它用户会怀疑
 *   · 时长内不做任何视觉变化 —— 从按下就慢慢变淡会让用户更不知道要按多久
 *
 * 只依赖：i18n（say）、注入的 showToast。
 */
import { onUnmounted, ref } from 'vue'
import { say } from '../locale'
import type { Msg } from '../types/chat'

export interface BubbleMenuDeps {
  /** 页面自己的轻提示（不要在这里直接 uni.showToast，两套 UX 会打架） */
  showToast: (s: string) => void
}

/** 长按触发时长。规范：iOS 0.5s / Android 400–500ms */
const HOLD_MS = 500
/** 位移取消阈值。超过即判定为滚动 */
const CANCEL_PX = 10

export function useBubbleMenu(deps: BubbleMenuDeps) {
  const menuBubble = ref<Msg | null>(null)
  const menuPos = ref({ left: 0, top: 0 })
  /** 正在被按住的某条消息 id，用于「到点才抬起」的视觉反馈 */
  const pressingId = ref<string | null>(null)

  let holdTimer: any = null
  let menuShowTimer: any = null
  let lastLongPressAt = 0
  /**
   * 菜单刚打开的一小段时间内，遮罩不响应点击。
   *
   * 原因：长按松手后浏览器会补发一次 tap。菜单是在按住 500ms 时挂载的，
   * 松手（比如 650ms）时菜单已经存在，这次补发的 tap 正好落在遮罩上，
   * 一按就被关掉 —— 用户看到的是「长按弹出来，松手就没了」。
   * 原来的 60ms 延迟挂载只覆盖了「tap 先到」，覆盖不了「菜单先到」。
   */
  let menuGuardUntil = 0
  /** 本次触摸的起点，用于算位移 */
  let touchStart = { x: 0, y: 0, fired: false, moved: false }

  /**
   * 长按刚结束？浏览器/WebView 在长按松手后还会补发一次 tap，
   * 不吞掉它就会「长按出菜单 → 立刻又被关掉 → 顺带播一遍语音」。
   */
  function wasLongPressRecently(ms = 600): boolean {
    return Date.now() - lastLongPressAt < ms
  }

  /** 把菜单 clamp 在屏幕内，且优先放在手指上方（避免被手指挡住） */
  function placeMenu(clientX: number, clientY: number) {
    const info: any = (uni as any).getWindowInfo ? (uni as any).getWindowInfo() : uni.getSystemInfoSync()
    const w = info.windowWidth || 375
    const h = info.windowHeight || 667
    // 菜单尺寸按 750rpx 设计宽换算成 px，保证 clamp 准确
    // 宽 300rpx、高约 400rpx（4 项：复制/赞/踩/取消，每项 88 + 间隔 8 + 上下 padding 各 12）
    const mw = (300 * w) / 750
    const mh = (400 * w) / 750

    let x = (Number(clientX) || w / 2) - mw / 2
    // 默认放上方；上方空间不够才落到下方
    let y = (Number(clientY) || h * 0.5) - mh - 14
    if (y < 12) y = (Number(clientY) || h * 0.5) + 18
    x = Math.max(12, Math.min(x, w - mw - 12))
    y = Math.max(12, Math.min(y, h - mh - 12))
    menuPos.value = { left: Math.round(x), top: Math.round(y) }
  }

  function openMenu(m: Msg, clientX: number, clientY: number) {
    lastLongPressAt = Date.now()
    menuGuardUntil = Date.now() + 260
    pressingId.value = m.id
    placeMenu(clientX, clientY)
    // 延后一帧再挂遮罩：避免长按松手补发的 tap 落到新遮罩上瞬间关闭菜单
    clearTimeout(menuShowTimer)
    menuShowTimer = setTimeout(() => { menuBubble.value = m }, 60)
    try { (uni as any).vibrateShort?.({}) } catch { /* 部分机型不支持，忽略 */ }
  }

  /** 手指按下：启动计时，到点才触发 */
  function onBubbleTouchStart(m: Msg, e: any) {
    clearTimeout(holdTimer)
    const t = (e && e.touches && e.touches[0]) || {}
    touchStart = {
      x: Number(t.clientX) || 0,
      y: Number(t.clientY) || 0,
      fired: false,
      moved: false,
    }
    holdTimer = setTimeout(() => {
      touchStart.fired = true
      openMenu(m, touchStart.x, touchStart.y)
      // 到点才给视觉反馈，之前保持静止
      setTimeout(() => { pressingId.value = null }, 260)
    }, HOLD_MS)
  }

  /** 手指移动：超过 10px 立刻取消 —— 这是修「滑动误触」的关键一条 */
  function onBubbleTouchMove(e: any) {
    if (touchStart.fired || touchStart.moved) return
    const t = (e && e.touches && e.touches[0]) || {}
    const dx = (Number(t.clientX) || 0) - touchStart.x
    const dy = (Number(t.clientY) || 0) - touchStart.y
    if (Math.hypot(dx, dy) > CANCEL_PX) {
      touchStart.moved = true
      clearTimeout(holdTimer)
    }
  }

  /** 手指抬起：没到时间就取消；到过时间则保留菜单 */
  function onBubbleTouchEnd() {
    clearTimeout(holdTimer)
    pressingId.value = null
    if (touchStart.fired) {
      // 从【松手时刻】重新计时，而不是长按触发时刻。
      // 移动端触摸后浏览器还会补发一次 click/tap，WebView 里这个延迟可能有 300ms；
      // 按触发时刻算，守卫早就过期了，松手瞬间菜单就被这次 tap 关掉。
      lastLongPressAt = Date.now()
      menuGuardUntil = Date.now() + 450
    }
  }

  function closeMenu() {
    clearTimeout(menuShowTimer)
    clearTimeout(holdTimer)
    menuBubble.value = null
    pressingId.value = null
    lastLongPressAt = 0
  }

  /** 点遮罩关闭。刚长按松手的 450ms 内忽略——那一下是浏览器补发的 tap */
  function onMaskTap() {
    if (Date.now() < menuGuardUntil) return
    closeMenu()
  }

  function copyQuote() {
    const m = menuBubble.value
    closeMenu()
    if (!m || !m.text) return
    uni.setClipboardData({
      data: m.text,
      success: () => deps.showToast(say('toast.t020')),
      fail: () => deps.showToast(say('toast.t027')),
    })
  }

  /** 菜单里的「再听一遍」：复用页面的朗读能力 */
  function replayQuote(onReplay: (m: Msg) => void) {
    const m = menuBubble.value
    closeMenu()
    if (m) onReplay(m)
  }

  onUnmounted(() => {
    clearTimeout(menuShowTimer)
    clearTimeout(holdTimer)
  })

  return {
    menuBubble, menuPos, pressingId,
    onBubbleTouchStart, onBubbleTouchMove, onBubbleTouchEnd,
    closeMenu, onMaskTap, copyQuote, replayQuote,
    wasLongPressRecently,
  }
}
