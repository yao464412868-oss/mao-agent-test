import { computed, reactive, ref } from 'vue'

/**
 * 底部弹层的下滑关闭手势。
 *
 * 为什么抽成 composable：
 * 全 App 有 20+ 个 bottom sheet，每个都手写一遍 touchstart/move/end
 * 必然漏。而且有几个坑踩过一次就够：
 *   · 整块弹层接手势会和内部 scroll-view 打架 → 只接顶部把手区
 *   · try/catch 接不住 uni 的 Promise 拒绝 → 这里不涉及，但关闭回调要能异步
 *   · 拖拽中必须关掉 transition，否则跟手有延迟
 *   · 44px 不是万能的：有边框+内边距的胶囊要 52px（另一处教训）
 *
 * 用法：
 *   const drag = useSheetDrag({ onDismiss: () => (open.value = false) })
 *   <view class="sheet" :class="{ dragging: drag.dragging.value }"
 *         :style="drag.style.value" @tap.stop>
 *     <view class="drag-handle"
 *       @touchstart="drag.start" @touchmove.stop="drag.move"
 *       @touchend="drag.end" @touchcancel="drag.end"></view>
 *   </view>
 *
 * onDismiss 返回 false 时不关闭（用于表单有内容时先弹确认）。
 */
export function useSheetDrag(opts: {
  /** 位移超过这个 px 就关。默认 96 */
  threshold?: number
  /** 速度超过这个 px/ms 也算关（快速轻扫）。默认 0.45 */
  velocity?: number
  /** 关闭回调。返回 false 表示拦下不关（比如要弹「放弃？」） */
  onDismiss: () => boolean | void
}) {
  const threshold = opts.threshold ?? 96
  const velocity = opts.velocity ?? 0.45

  const offset = ref(0)
  const dragging = ref(false)
  let startY = 0
  let startT = 0

  function start(e: any) {
    const t = e.touches?.[0]
    if (!t) return
    startY = t.clientY
    startT = Date.now()
    dragging.value = true
    offset.value = 0
  }

  function move(e: any) {
    if (!dragging.value) return
    const t = e.touches?.[0]
    if (!t) return
    // 只跟手向下；往上拉不放大，避免"弹层被拉长"的怪相
    offset.value = Math.max(0, t.clientY - startY)
  }

  function end() {
    if (!dragging.value) return
    dragging.value = false
    const dt = Math.max(Date.now() - startT, 1)
    const fast = offset.value / dt > velocity
    if (offset.value > threshold || fast) {
      // 先滑出屏幕再关，别"啪"地消失
      offset.value = 900
      setTimeout(() => {
        offset.value = 0
        opts.onDismiss()
      }, 170)
      return
    }
    offset.value = 0
  }

  const style = computed(() => (offset.value ? { transform: `translateY(${offset.value}px)` } : {}))

  // reactive 会自动解包里面的 ref —— 模板里就能直接写 drag.dragging / drag.style，
  // 不用到处加 .value（Vue 模板对"普通对象里的 ref"不会自动解包）
  return reactive({ offset, dragging, style, start, move, end })
}

/** 拖拽把手的公共样式。用 px 保证不随屏宽缩水 */
export const DRAG_HANDLE_CSS = `
.drag-handle { display: block; padding-top: 6rpx; }
.drag-handle::after {
  content: ''; display: block;
  width: 72rpx; height: 8rpx; border-radius: 4rpx;
  margin: 0 auto;
  background: rgba(33, 30, 26, .16);
}
`
