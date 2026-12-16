<template>
  <view v-if="visible" class="wp-mask" @tap="onCancel" @touchmove.stop.prevent>
    <view class="wp-sheet" :class="{ dragging }" :style="sheetStyle" @tap.stop>
      <view
        class="wp-drag"
        @touchstart="onDragStart" @touchmove.stop="onDragMove"
        @touchend="onDragEnd" @touchcancel="onDragEnd"
      >
        <view class="wp-grab"></view>
      </view>
      <view class="wp-head">
        <text role="button" class="wp-act" @tap="onCancel">{{ $t('common.cancel') }}</text>
        <text class="wp-title">{{ title }}</text>
        <text role="button" class="wp-act wp-done" @tap="onConfirm">{{ $t('common.done') }}</text>
      </view>
      <view class="wp-body">
        <!-- 中间那条高亮带只负责"看"，不接点击 -->
        <view class="wp-band"></view>
        <scroll-view
          v-for="(col, ci) in cols" :key="ci"
          scroll-y
          class="wp-col"
          :scroll-top="tops[ci]"
          :scroll-with-animation="true"
          @scroll="onScroll(ci, $event)"
        >
          <view class="wp-pad"></view>
          <view v-for="(item, ii) in col" :key="ii" class="wp-item" @tap="pickTo(ci, ii)">
            <text role="button" class="wp-txt" :class="{ on: ii === sel[ci] }">{{ item }}</text>
          </view>
          <view class="wp-pad"></view>
        </scroll-view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 自绘滚轮选择器（date / time / range）
 *
 * 为什么不用 uni 的 <picker>：H5 下它退化成 <input type="date">，
 * 弹的是 Android 系统选择器 —— 灰白底、系统蓝按钮、三列滚轮，
 * 跟这个 App 的米纸 + 锈红 + 衬线完全不是一套。而且文案跟系统语言走，
 * 系统是英文时连「取消」都是 Cancel。
 *
 * 这里一节管全部 5 处：就诊日、开始日期、复诊日期（date），
 * 开始时间、复诊时间（time），剂量、频次（range）。
 */
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  visible: boolean
  /** date → 'YYYY-MM-DD'，time → 'HH:MM'，range → items 里的一项 */
  type: 'date' | 'time' | 'range'
  title: string
  items?: string[]
  value?: string
}>()

const emit = defineEmits<{
  (e: 'cancel'): void
  (e: 'confirm', v: string): void
}>()

/** 每项 88rpx，上下各垫 2 项，让首尾也能滚到中间 */
const ITEM_RPX = 88
const PAD_COUNT = 2

const cols = ref<string[][]>([])
const sel = ref<number[]>([])
/**
 * 用 scroll-top 定位，不用 scroll-into-view。
 *
 * scroll-into-view 在弹层刚挂载那一帧还没完成布局，实测不生效——
 * 打开"就诊日期"时滚轮停在 2036 年（列表最末），而不是今年的位置。
 * scroll-top 给的是数值，不依赖元素测量，稳。
 */
const tops = ref<number[]>([0, 0, 0])

const pad2 = (n: number) => (n < 10 ? '0' + n : String(n))
const daysIn = (y: number, m: number) => new Date(y, m, 0).getDate()
const yearOf = (label: string) => Number(String(label).replace(/[^\d]/g, ''))
/**
 * 一项在真机上的像素高。
 *
 * 不能只用 uni.upx2px：CSS 里的 88rpx 在 H5 构建后被编译成 `2.75rem`
 * （88/32，按 html font-size 算），而 uni.upx2px 在 >750px 的平板/折叠屏上
 * 仍按 375 基准钳成 44px。App.vue 又把大屏 html font-size 抬到了 17.5/18.5px，
 * 于是 CSS 实际 48/51px、计算只有 44px → 滚轮 scroll-top 错位，
 * 展开屏选「就诊日期」直接跳到列表末尾的 2036 年（17 台实测抓到的）。
 * 按根字号换算（和 CSS 同一来源）就始终对得上。
 */
const itemPx = () => {
  if (typeof document !== 'undefined') {
    const fs = parseFloat(getComputedStyle(document.documentElement).fontSize || '')
    if (fs > 0) return (ITEM_RPX / 32) * fs
  }
  return uni.upx2px(ITEM_RPX)
}

/** 月份 1-12 固定；日列随年月变 */
function dayLabels(y: number, m: number): string[] {
  const n = daysIn(y, m)
  return Array.from({ length: n }, (_, i) => pad2(i + 1) + '日')
}

/**
 * 先归零再设目标：scroll-top 的值不变时不会再滚，
 * 同一张卡第二次打开同一个日期就会定在原地不动。
 *
 * booting 标志必须加：scroll-view 挂载时会先抛一次 scroll(0)，
 * 它的防抖回调若晚于这里的赋值执行，会把刚设好的位置覆盖回 0
 * （实测表现：滚轮停在列表最末、或停在顶部，选中项在可视区外）。
 */
let booting = false
function syncTops() {
  booting = true
  tops.value = [0, 0, 0]
  setTimeout(() => {
    tops.value = sel.value.map(s => s * itemPx())
  }, 40)
  setTimeout(() => { booting = false }, 360)
}

function buildDate(raw: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw || ''))
  const now = new Date()
  const cy = now.getFullYear()
  const y = m ? Number(m[1]) : cy
  const mo = m ? Number(m[2]) : now.getMonth() + 1
  const d = m ? Number(m[3]) : now.getDate()

  // 范围用"当前年 ±10"，但已选年份必须落在里面，否则回填的日期滚不到
  const lo = Math.min(cy - 10, y)
  const hi = Math.max(cy + 10, y)
  const years: string[] = []
  for (let i = lo; i <= hi; i++) years.push(i + '年')

  cols.value = [
    years,
    Array.from({ length: 12 }, (_, i) => pad2(i + 1) + '月'),
    dayLabels(y, mo)
  ]
  sel.value = [y - lo, mo - 1, Math.min(d, daysIn(y, mo)) - 1]
  syncTops()
}

function buildTime(raw: string) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw || ''))
  const h = m ? Math.min(23, Number(m[1])) : 9
  const mi = m ? Math.min(59, Number(m[2])) : 0
  cols.value = [
    Array.from({ length: 24 }, (_, i) => pad2(i) + '时'),
    Array.from({ length: 60 }, (_, i) => pad2(i) + '分')
  ]
  sel.value = [h, mi]
  syncTops()
}

function buildRange(raw: string) {
  const list = (props.items || []).slice()
  cols.value = [list.length ? list : ['—']]
  const i = list.indexOf(String(raw || ''))
  sel.value = [i >= 0 ? i : 0]
  syncTops()
}

function build() {
  if (props.type === 'date') buildDate(props.value || '')
  else if (props.type === 'time') buildTime(props.value || '')
  else buildRange(props.value || '')
}

watch(() => props.visible, v => { if (v) build() })

/** 选中某一项（点一下即可，不用非得滚） */
function pickTo(ci: number, ii: number) {
  updateSel(ci, ii)
  const next = tops.value.slice()
  next[ci] = ii * itemPx()
  tops.value = next
}

function updateSel(ci: number, ii: number) {
  if (sel.value[ci] === ii) return
  const next = sel.value.slice()
  next[ci] = ii
  // 年或月变了 → 日列重算，并把"31 日"这类越界值收回来
  if (props.type === 'date' && (ci === 0 || ci === 1)) {
    const y = yearOf(cols.value[0][next[0]])
    const mo = next[1] + 1
    const dim = daysIn(y, mo)
    cols.value[2] = dayLabels(y, mo)
    next[2] = Math.min(next[2], dim - 1)
  }
  sel.value = next
}

/**
 * 滚动停止后再更新选中项。
 *
 * 不在这里做吸附：CSS scroll-snap 已经保证停在整项，
 * 每次 scroll 都去改 scroll-top 会跟手势打架，滚起来一顿一顿的。
 * 只把 tops 同步成实际位置——否则下次想滚回同一格时"值没变"，不再触发。
 */
let timers: Record<number, any> = {}
function onScroll(ci: number, e: any) {
  const top = Number(e?.detail?.scrollTop || 0)
  if (timers[ci]) clearTimeout(timers[ci])
  timers[ci] = setTimeout(() => {
    if (booting) return
    const h = itemPx()
    const idx = Math.max(0, Math.min(cols.value[ci].length - 1, Math.round(top / h)))
    updateSel(ci, idx)
    const next = tops.value.slice()
    next[ci] = top
    tops.value = next
  }, 170)
}

function onCancel() {
  Object.values(timers).forEach(t => t && clearTimeout(t))
  timers = {}
  emit('cancel')
}

/* ---------- 下滑关闭 ----------
 * 只接在顶部把手上：滚轮本体要上下滑，整块接手势会把滚动抢走。 */
const dragY = ref(0)
const dragging = ref(false)
let dragStartY = 0
let dragStartT = 0
function onDragStart(e: any) {
  const t = e.touches?.[0]
  if (!t) return
  dragStartY = t.clientY
  dragStartT = Date.now()
  dragging.value = true
  dragY.value = 0
}
function onDragMove(e: any) {
  if (!dragging.value) return
  const t = e.touches?.[0]
  if (!t) return
  dragY.value = Math.max(0, t.clientY - dragStartY)
}
function onDragEnd() {
  if (!dragging.value) return
  dragging.value = false
  const dt = Math.max(Date.now() - dragStartT, 1)
  if (dragY.value > 80 || dragY.value / dt > 0.45) {
    dragY.value = 900
    setTimeout(() => { dragY.value = 0; onCancel() }, 160)
    return
  }
  dragY.value = 0
}
const sheetStyle = computed(() => (dragY.value ? { transform: `translateY(${dragY.value}px)` } : {}))

function onConfirm() {
  Object.values(timers).forEach(t => t && clearTimeout(t))
  timers = {}
  if (props.type === 'date') {
    const y = yearOf(cols.value[0][sel.value[0]])
    const mo = sel.value[1] + 1
    const d = sel.value[2] + 1
    emit('confirm', y + '-' + pad2(mo) + '-' + pad2(d))
  } else if (props.type === 'time') {
    emit('confirm', pad2(sel.value[0]) + ':' + pad2(sel.value[1]))
  } else {
    emit('confirm', cols.value[0][sel.value[0]])
  }
}
</script>

<style scoped>
.wp-mask {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  /* 压过 uni 的 tabbar */
  z-index: 9999;
  display: flex;
  align-items: flex-end;
  background: rgba(20, 18, 16, .58);
}
.wp-sheet {
  width: 100%;
  background: var(--paper);
  border-radius: 28rpx 28rpx 0 0;
  padding-bottom: calc(18rpx + env(safe-area-inset-bottom));
  box-shadow: 0 -12rpx 40rpx rgba(20, 18, 16, .18);
  transition: transform .2s cubic-bezier(.22, 1, .36, 1);
  /* 进场：从底部推入，和记账弹层形成"层进"关系 */
  animation: wp-up .24s ease backwards;
}
.wp-sheet.dragging { transition: none; }
@keyframes wp-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
.wp-drag { display: block; }
.wp-grab {
  width: 72rpx;
  height: 8rpx;
  border-radius: 4rpx;
  margin: 16rpx auto 0;
  background: rgba(33, 30, 26, .16);
}
.wp-head {
  display: flex;
  align-items: center;
  padding: 16rpx 24rpx 4rpx;
}
.wp-title {
  flex: 1;
  text-align: center;
  font: 600 max(30rpx, 12px)/1.2 var(--serif);
  color: var(--ink);
}
.wp-act {
  min-width: 96rpx;
  min-height: 72rpx;
  display: flex;
  align-items: center;
  font: 500 max(26rpx, 11px)/1 var(--sans);
  color: var(--faint);
}
.wp-act:active { opacity: .6; }
.wp-done {
  justify-content: flex-end;
  color: var(--rust);
  font-weight: 600;
}
.wp-body {
  position: relative;
  display: flex;
  height: calc(88rpx * 5);
  margin: 6rpx 0 12rpx;
  /* 上下渐隐：不画边框，靠透明度收边，和 App 的纸感一致 */
  mask-image: linear-gradient(180deg, transparent 0%, #000 26%, #000 74%, transparent 100%);
  -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 26%, #000 74%, transparent 100%);
}
.wp-band {
  position: absolute;
  left: 16rpx;
  right: 16rpx;
  top: calc(88rpx * 2);
  height: 88rpx;
  border-radius: 12rpx;
  background: var(--rust-soft);
  border-top: 2rpx solid rgba(169, 80, 47, .14);
  border-bottom: 2rpx solid rgba(169, 80, 47, .14);
  pointer-events: none;
}
.wp-col {
  flex: 1;
  height: calc(88rpx * 5);
  /* 停止时吸附到整项，不用写"滚到一半自动校正"的补偿逻辑 */
  scroll-snap-type: y mandatory;
}
.wp-col :deep(.uni-scroll-view) { scroll-snap-type: y mandatory; }
.wp-pad { height: calc(88rpx * 2); }
/* 点击热区 = 整行 88rpx（约 44dp），而不是只有文字那一小块（原 ~17dp）。
   整行由 .wp-item 接 @tap，文字层撑满整行只是为了对齐与命中一致。 */
.wp-item {
  height: 88rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  scroll-snap-align: center;
}
.wp-txt {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  font: 500 max(30rpx, 12px)/1.3 var(--sans);
  color: rgba(33, 30, 26, .38);
  transition: color .15s ease;
}
.wp-txt.on {
  color: var(--ink);
  font-weight: 600;
}
</style>
