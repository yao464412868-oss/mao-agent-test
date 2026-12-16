/**
 * gesture-nav.ts —— 应用内手势导航（不是系统返回手势）。
 *
 * 三层职责：
 *   1. 底部弹层从横条下拉：1:1 跟手 → 过半加阻尼 → 松手按「位移/速度」决定
 *      关闭（下滑离场 240ms + 遮罩淡出）还是回弹归位。
 *   2. 二级页边缘横滑返回：页面跟手位移 + 边缘阴影 → 松手按「位移/速度」
 *      决定完成返回还是回弹。
 *   3. 手势仲裁：一个手势只产生一个结果，绝不双触发。
 *
 * 关键前提（P0-6 已修）：.sheet / .sheet-bottom 的 animation 必须是
 * `backwards` 而不是 `both`。both 会把 transform 锁死在动画终值，
 * CSS 层叠中 animation 优先于 inline style，下面所有 style.transform
 * 都会静默失效——手指拖、弹层纹丝不动。
 *
 * 参数依据：
 *   - 关闭阈值 25% 高度 / 1000px·s⁻¹：华为 bindSheet 官方为 50% / 1000px/s，取更灵敏一档
 *   - 离场 240ms：华为规范交互动画 200–300ms
 *   - 侧滑生效 30% 屏宽 / 800px·s⁻¹：小米 >20mm≈55px 有效，这里取更保守
 *   - 方向锁定 10px：Apple Fluid Interfaces 的 hysteresis 做法
 *
 * 速度必须按 px/s 算。华为文档明确警告：用 vp/rpx 算速度，在 density=3
 * 的设备上等于把阈值抬高 3 倍，表现就是「轻扫一下不动」。
 */

import { readNavState, closeTopSheet } from './nav-state'

type Mode = 'none' | 'sheet' | 'back'

type Ctx = {
  x0: number
  y0: number
  x: number
  y: number
  t0: number
  t: number
  mode: Mode
  decided: boolean
  /** 瞬时速度 px/s：用最后两个采样点算，不用全程平均。
   *  全程平均会低估「先慢后快」的一甩——老人手势起手慢、末端快，
   *  用平均值判定 flick 会漏掉真实的快速滑动。 */
  vx: number
  vy: number
  /** 被拖的弹层表面 */
  sheetEl: HTMLElement | null
  /** 弹层起始高度（算 25% 阈值用） */
  sheetH: number
  /** 被拖的页面根容器 */
  pageEl: HTMLElement | null
  /** 是否从左边缘起手（决定位移方向） */
  fromLeft: boolean
  /** 遮罩层，联动淡出 */
  maskEl: HTMLElement | null
}

let ctx: Ctx | null = null

const EDGE = 28          // 侧滑起手区（屏宽两侧以内）
const DIR_LOCK = 10      // 方向锁定阈值，10px 内不定方向
const MIN_DY = 40        // 弹层下滑最小位移，低于这个不判关闭
const MIN_DX = 40        // 侧滑最小位移
const CLOSE_RATIO = 0.25 // 弹层位移超过自身高度 25% 即关闭
const BACK_RATIO = 0.3   // 侧滑超过屏宽 30% 即完成返回
const V_CLOSE = 700      // 弹层关闭速度阈值 px/s
const V_BACK = 700       // 侧滑完成速度阈值 px/s
const IDLE_MS = 100      // 松手前静止超过这个时长，视为没有惯性
const DUR = 240          // 动画时长 ms

const EASE_BACK = 'cubic-bezier(.34,1.3,.64,1)'   // 回弹：轻微过冲
const EASE_OUT = 'cubic-bezier(.4,0,1,1)'         // 离场：加速离开

function goBack(): void {
  try {
    const u = (globalThis as any).uni
    if (u && typeof u.navigateBack === 'function') { u.navigateBack({ delta: 1 }); return }
    if ((globalThis as any).__navBack) { (globalThis as any).__navBack(); return }
    history.back()
  } catch { /* 忽略 */ }
}

/** 找当前可拖的弹层表面：横条所在的 .sheet / .sheet-bottom */
function findSheetByGrab(y: number): { el: HTMLElement; mask: HTMLElement | null } | null {
  const grabs = Array.from(document.querySelectorAll('.grab, .rx-grab')) as HTMLElement[]
  for (let i = grabs.length - 1; i >= 0; i--) {
    const g = grabs[i]
    if (!g.getClientRects().length) continue
    const r = g.getBoundingClientRect()
    // 横条本体 + 上方 44px（便于手指按到）+ 下方 12px
    if (y >= r.top - 44 && y <= r.bottom + 12) {
      const el = g.closest('.sheet-bottom, .sheet') as HTMLElement | null
      if (el) {
        const mask = el.closest('.sheet-mask') as HTMLElement | null
        return { el, mask }
      }
    }
  }
  return null
}

function onStart(e: TouchEvent): void {
  ctx = null
  if (!e.touches || e.touches.length !== 1) return
  const t = e.touches[0]
  const x = t.clientX
  const y = t.clientY
  const st = readNavState()

  // ① 弹层拖拽：起手必须落在横条带内，避免和内容滚动抢事件
  if (st.sheetOpen) {
    const found = findSheetByGrab(y)
    if (found) {
      ctx = {
        x0: x, y0: y, x, y, t0: performance.now(), t: performance.now(),
        mode: 'sheet', decided: false, vx: 0, vy: 0,
        sheetEl: found.el, sheetH: found.el.getBoundingClientRect().height,
        pageEl: null, fromLeft: true, maskEl: found.mask,
      }
    }
    // 弹层开着但没按在横条上 → 不接管任何手势（横向也绝不切页）
    return
  }

  // ② 侧滑返回：只有二级页才启用
  if (!st.isTab) {
    const fromLeft = x <= EDGE
    const fromRight = x >= window.innerWidth - EDGE
    if (fromLeft || fromRight) {
      ctx = {
        x0: x, y0: y, x, y, t0: performance.now(), t: performance.now(),
        mode: 'back', decided: false, vx: 0, vy: 0,
        sheetEl: null, sheetH: 0,
        pageEl: document.querySelector('.page') as HTMLElement | null,
        fromLeft, maskEl: null,
      }
    }
  }
}

function onMove(e: TouchEvent): void {
  if (!ctx || !e.touches || e.touches.length !== 1) return
  const t = e.touches[0]
  const dx = t.clientX - ctx.x0
  const dy = t.clientY - ctx.y0
  const now = performance.now()
  const span = Math.max(1, now - ctx.t)
  // 瞬时速度：只取最后一个采样区间，能捕捉「起手慢、末端甩一下」
  ctx.vx = (t.clientX - ctx.x) / span * 1000
  ctx.vy = (t.clientY - ctx.y) / span * 1000
  ctx.x = t.clientX
  ctx.y = t.clientY
  ctx.t = now

  // 方向锁定：一次手势内只定一次，之后不再改
  if (!ctx.decided) {
    if (Math.abs(dx) < DIR_LOCK && Math.abs(dy) < DIR_LOCK) return
    ctx.decided = true
    const horizontal = Math.abs(dx) > Math.abs(dy)
    if (ctx.mode === 'sheet' && horizontal) { ctx = null; return }   // 弹层内横滑 → 什么都不做
    if (ctx.mode === 'back' && !horizontal) { ctx = null; return }   // 纵向 → 交还页面滚动
    if (ctx.mode === 'back' && !ctx.pageEl) { ctx = null; return }
  }

  if (ctx.mode === 'sheet' && ctx.sheetEl) {
    const d = Math.max(0, dy)
    // 阻尼：前半程 1:1，超过半高后 0.35，避免拖出屏幕太远
    const half = ctx.sheetH * 0.5
    const y2 = d <= half ? d : half + (d - half) * 0.35
    const el = ctx.sheetEl
    el.style.transition = 'none'
    el.style.transform = `translateY(${y2}px)`
    // 遮罩随位移变淡：最深 0.42 → 最低约 0.14
    if (ctx.maskEl) {
      const progress = Math.min(1, y2 / Math.max(1, ctx.sheetH))
      ctx.maskEl.style.transition = 'none'
      ctx.maskEl.style.opacity = String(Math.max(0.14, 1 - progress * 0.85))
    }
    return
  }

  if (ctx.mode === 'back' && ctx.pageEl) {
    // 左边缘起手 → 向右拖；右边缘起手 → 向左拖
    const d = ctx.fromLeft ? Math.max(0, dx) : Math.min(0, dx)
    const el = ctx.pageEl
    el.style.transition = 'none'
    el.style.transform = `translateX(${d}px)`
    // 边缘阴影，强度随位移增强，制造「浮起」层次
    const k = Math.min(1, Math.abs(d) / (window.innerWidth * 0.5))
    const blur = 8 + 16 * k
    const alpha = 0.06 + 0.10 * k
    el.style.boxShadow = ctx.fromLeft
      ? `-${blur}px 0 ${blur * 2}px rgba(0,0,0,${alpha.toFixed(3)})`
      : `${blur}px 0 ${blur * 2}px rgba(0,0,0,${alpha.toFixed(3)})`
  }
}

/** 回弹归位：从当前值继续，保留手感，不硬跳 */
function springBack(el: HTMLElement): void {
  el.style.transition = `transform ${DUR}ms ${EASE_BACK}, box-shadow ${DUR}ms ease`
  requestAnimationFrame(() => {
    el.style.transform = ''
    el.style.boxShadow = ''
  })
  setTimeout(() => {
    el.style.transition = ''
    el.style.transform = ''
    el.style.boxShadow = ''
  }, DUR + 40)
}

/** 弹层离场：下滑出屏（底部面板）或淡出缩放（居中框），播完才真正关闭 */
function sheetOut(el: HTMLElement, mask: HTMLElement | null, done: () => void): void {
  const isBottom = el.classList.contains('sheet-bottom')
  el.style.transition = isBottom
    ? `transform ${DUR}ms ${EASE_OUT}`
    : `transform ${DUR}ms ${EASE_OUT}, opacity ${DUR}ms ${EASE_OUT}`
  if (mask) mask.style.transition = `opacity ${DUR}ms ${EASE_OUT}`
  requestAnimationFrame(() => {
    // 居中框滑 100% 只是下移自身高度、仍留在屏幕里，所以用「下移 + 缩小 + 淡出」
    el.style.transform = isBottom ? 'translateY(100%)' : 'translateY(24px) scale(.96)'
    el.style.opacity = '0'
    if (mask) mask.style.opacity = '0'
  })
  setTimeout(() => {
    // 先还原样式再卸载，否则下次打开会带着上一次的位移
    el.style.transition = ''
    el.style.transform = ''
    el.style.opacity = ''
    if (mask) { mask.style.transition = ''; mask.style.opacity = '' }
    done()
  }, DUR + 30)
}

/** 页面滑出后返回上级 */
function pageOut(el: HTMLElement, toRight: boolean, done: () => void): void {
  el.style.transition = `transform ${DUR}ms ${EASE_OUT}, box-shadow ${DUR}ms ease`
  requestAnimationFrame(() => {
    el.style.transform = `translateX(${toRight ? '100%' : '-100%'})`
  })
  setTimeout(() => {
    el.style.transition = ''
    el.style.transform = ''
    el.style.boxShadow = ''
    done()
  }, DUR + 30)
}

function onEnd(): void {
  if (!ctx) return
  const c = ctx
  ctx = null

  const dx = c.x - c.x0
  const dy = c.y - c.y0
  // 松手前若已停住（>IDLE_MS 无新移动），视为没有惯性，只按位移判，
  // 否则「拖到位后停一下再松手」会被残留速度误判成 flick。
  const moving = performance.now() - c.t <= IDLE_MS
  const vx = moving ? Math.abs(c.vx) : 0
  const vy = moving ? Math.abs(c.vy) : 0

  // 临时调试：把实测值挂到 window，便于真机/模拟器量取，定位阈值问题
  try {
    (globalThis as any).__gestureDebug = {
      mode: c.mode, dx: Math.round(dx), dy: Math.round(dy),
      vx: Math.round(vx), vy: Math.round(vy),
      moving, idle: Math.round(performance.now() - c.t),
      sheetH: c.sheetH, innerW: window.innerWidth,
    }
  } catch { /* 忽略 */ }

  if (c.mode === 'sheet' && c.sheetEl) {
    // 三级判定（位置 + 速度组合，iOS/Android 都是这么做的）：
    //   ① 拖过 1/4 高度            → 明确要关，不看速度
    //   ② 拖过 1/7 且有速度         → 想关
    //   ③ 短距离但甩得快            → 想关
    // 单看位移会让「快速一甩」失效，单看速度会让「慢慢推到底」失效。
    const shouldClose =
      dy > c.sheetH * CLOSE_RATIO ||
      (dy > c.sheetH * 0.15 && vy > 500) ||
      (dy > MIN_DY && vy > V_CLOSE)
    if (shouldClose) {
      const el = c.sheetEl
      const mask = c.maskEl
      sheetOut(el, mask, () => closeTopSheet())
    } else {
      springBack(c.sheetEl)
      if (c.maskEl) {
        const m = c.maskEl
        m.style.transition = `opacity ${DUR}ms ease`
        requestAnimationFrame(() => { m.style.opacity = '' })
        setTimeout(() => { m.style.transition = ''; m.style.opacity = '' }, DUR + 40)
      }
    }
    return
  }

  if (c.mode === 'back' && c.pageEl) {
    const dist = Math.abs(dx)
    const w = window.innerWidth
    // 同样是三级判定
    const shouldBack =
      dist > w * BACK_RATIO ||
      (dist > w * 0.15 && vx > 500) ||
      (dist > MIN_DX && vx > V_BACK)
    if (shouldBack) {
      pageOut(c.pageEl, c.fromLeft, () => goBack())
    } else {
      springBack(c.pageEl)
    }
  }
}

/** 安装手势层。capture 保证在 uni 的 touch 处理之前拿到事件，但不 stopPropagation */
export function installGestureNav(): void {
  try {
    document.addEventListener('touchstart', onStart, { passive: true, capture: true })
    document.addEventListener('touchmove', onMove, { passive: true, capture: true })
    document.addEventListener('touchend', onEnd, { passive: true, capture: true })
    document.addEventListener('touchcancel', () => { ctx = null }, { passive: true, capture: true })
  } catch { /* 忽略 */ }
}
