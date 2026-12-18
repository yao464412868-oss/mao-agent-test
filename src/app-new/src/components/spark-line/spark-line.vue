<template>
  <view class="spark">
    <view class="spark-head">
      <text class="spark-title">{{ title }}<text v-if="hint" class="spark-hint"> · {{ hint }}</text></text>
      <text class="spark-last">{{ lastText }}</text>
    </view>
    <view class="spark-body">
      <svg v-if="points.length >= 2" :viewBox="`0 0 ${W} ${H}`" class="spark-svg" preserveAspectRatio="none">
        <!-- 参考线（正常区间） -->
        <line
          v-if="band"
          :x1="0" :y1="bandTop" :x2="W" :y2="bandTop"
          stroke="#d9d1c2" stroke-width="1" stroke-dasharray="4 4"
        />
        <line
          v-if="band"
          :x1="0" :y1="bandBottom" :x2="W" :y2="bandBottom"
          stroke="#d9d1c2" stroke-width="1" stroke-dasharray="4 4"
        />
        <polyline
          :points="polyline"
          fill="none"
          :stroke="tone"
          stroke-width="2.5"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <circle
          v-for="(p, i) in points" :key="i"
          :cx="p.x" :cy="p.y" r="3.5"
          :fill="i === points.length - 1 ? tone : '#f3eee4'"
          :stroke="tone" stroke-width="2"
        />
      </svg>
      <view v-else class="spark-empty">
        <text>{{ $t('health.trendNeedMore') }}</text>
      </view>
    </view>
    <view v-if="points.length >= 2" class="spark-foot">
      <text class="spark-x">{{ firstDay }}</text>
      <text class="spark-x">{{ lastDay }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 迷你趋势线（纯 SVG，不引图表库）
 *
 * 为什么自己画：uni-app 里引 Chart.js 要处理 canvas 适配、跨端差异、包体积；
 * 这里只需要"一条线 + 参考区间 + 首尾日期"，SVG 十几行就够，还矢量清晰。
 *
 * 方向说明：粪便评分越高越差（7 = 水样），所以数值向上 = 变差；
 * 食欲/精神是越高越好，调用方传 invert 反转，让"向上 = 变好"在全 App 一致。
 */
import { computed } from 'vue'

const props = defineProps<{
  title: string
  /** [{ day: '2026-12-05', v: 5 }, ...] 按时间升序 */
  data: { day: string; v: number }[]
  /** 数值越高越差（粪便评分）→ 传 true：颜色按"降低=变好"判 */
  invert?: boolean
  /**
   * y 轴不反转，数值高就在上面。
   *
   * 为什么需要它：invert 会把 y 也翻过来（"变好朝上"），放在单图里没问题，
   * 但多猫对比时两条线并排，用户会拿"线的走向"直接比高低——
   * 这时候翻转轴会让人以为分数在涨。粪便评分用 no-flip-y，
   * 分数降=线往下=变好，配一句"越低越好"就不会读错。
   */
  noFlipY?: boolean
  /** 标题旁的小字提示，如"越低越好" */
  hint?: string
  /** 正常区间 [low, high]，画两条虚线参考 */
  band?: [number, number]
  /**
   * 用"是否落在正常区间"判断颜色，而不是看升降。
   * 体温就是典型：38.9 → 38.6 是下降，但那是变好（更接近正常中心）；
   * 只按升降染色会把它标成"变差"，完全反了。
   */
  neutralInBand?: boolean
  /** 固定最小值/最大值，不传就按数据自适应 */
  min?: number
  max?: number
  /** 单位后缀 */
  unit?: string
  /** 最后一点的文案（如 "5/7"） */
  lastText?: string
}>()

const W = 300
const H = 72
const PAD = 6

const points = computed(() => {
  const d = props.data || []
  if (!d.length) return []
  const vals = d.map(x => x.v)
  const lo = props.min !== undefined ? props.min : Math.min(...vals)
  const hi = props.max !== undefined ? props.max : Math.max(...vals)
  const span = hi - lo || 1
  return d.map((x, i) => {
    const xr = d.length === 1 ? W / 2 : (i / (d.length - 1)) * (W - PAD * 2) + PAD
    // 归一化到 0..1；invert 时反转，让"变好"永远朝上（no-flip-y 时保持数值方向）
    let n = (x.v - lo) / span
    if (props.invert && !props.noFlipY) n = 1 - n
    const yr = H - PAD - n * (H - PAD * 2)
    return { x: Math.round(xr * 10) / 10, y: Math.round(yr * 10) / 10 }
  })
})

const polyline = computed(() => points.value.map(p => p.x + ',' + p.y).join(' '))

/** 参考区间在画布上的位置 */
const bandTop = computed(() => {
  if (!props.band) return 0
  const [, hi] = props.band
  const vals = (props.data || []).map(x => x.v)
  const lo = props.min !== undefined ? props.min : Math.min(...vals)
  const mx = props.max !== undefined ? props.max : Math.max(...vals)
  const span = mx - lo || 1
  let n = (hi - lo) / span
  if (props.invert) n = 1 - n
  return Math.round((H - PAD - n * (H - PAD * 2)) * 10) / 10
})
const bandBottom = computed(() => {
  if (!props.band) return 0
  const [low] = props.band
  const vals = (props.data || []).map(x => x.v)
  const lo = props.min !== undefined ? props.min : Math.min(...vals)
  const mx = props.max !== undefined ? props.max : Math.max(...vals)
  const span = mx - lo || 1
  let n = (low - lo) / span
  if (props.invert) n = 1 - n
  return Math.round((H - PAD - n * (H - PAD * 2)) * 10) / 10
})

const tone = computed(() => {
  const d = props.data || []
  if (d.length < 2) return '#a9502f'
  const last = d[d.length - 1].v

  // 体温这类"有正常区间"的指标：在区间内=好，超出=差，跟升降无关
  if (props.neutralInBand && props.band) {
    const [lo, hi] = props.band
    const inBand = last >= lo && last <= hi
    return inBand ? '#7ec8b8' : '#a9502f'
  }

  const a = d[0].v
  const b = last
  // 变好 = 绿，变差 = 锈红，持平 = 灰
  const better = props.invert ? b < a : b > a
  const worse = props.invert ? b > a : b < a
  if (better) return '#7ec8b8'
  if (worse) return '#a9502f'
  return '#8a8278'
})

const firstDay = computed(() => shortDay(props.data?.[0]?.day))
const lastDay = computed(() => shortDay(props.data?.[props.data.length - 1]?.day))
function shortDay(d?: string) {
  if (!d) return ''
  return d.slice(5).replace('-', '/')
}
</script>

<style scoped>
.spark { margin-top: 12rpx; }
.spark-head { display: flex; align-items: baseline; justify-content: space-between; }
.spark-title { font: 500 max(24rpx, 11px)/1.2 var(--sans); color: var(--muted); }
.spark-hint { font: 400 max(20rpx, 11px)/1.2 var(--sans); color: var(--faint); }
.spark-last { font: 500 max(24rpx, 11px)/1 var(--mono); color: var(--ink); }
.spark-body { margin-top: 8rpx; height: 144rpx; }
.spark-svg { width: 100%; height: 100%; display: block; }
.spark-empty {
  height: 100%; display: flex; align-items: center; justify-content: center;
  font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); opacity: .7;
}
.spark-foot { display: flex; justify-content: space-between; margin-top: 2rpx; }
.spark-x { font: 400 max(18rpx, 11px)/1 var(--mono); color: var(--faint); }
</style>
