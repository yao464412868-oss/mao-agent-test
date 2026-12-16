<template>
  <view class="page">
    <scroll-view scroll-y class="content">
      <view class="hd">
        <text class="hd-name">{{ $t('health.cmpTitle') }}</text>
        <text class="hd-sub">{{ $t('health.cmpSub') }}</text>
      </view>

      <!-- 少于两只猫时不做对比：让用户先去加猫，而不是看一个空表 -->
      <view v-if="pets.length < 2" class="empty">
        <text class="empty-t">{{ $t('health.cmpNeedTwo') }}</text>
        <view class="empty-btn" @tap="goProfile"><text>{{ $t('health.cmpGoAdd') }}</text></view>
      </view>

      <template v-else>
        <!-- 选两只：左列右列，颜色区分。
             头像和品种都从档案读——对比页如果只显示名字，用户得回想"哪只是哪只"，
             而档案里明明有头像和品种，没理由不带过来。 -->
        <view class="pick-row">
          <view class="pick-col">
            <text class="pick-label">{{ $t('health.cmpLeft') }}</text>
            <scroll-view scroll-x class="pick-scroll">
              <view class="pick-chips">
                <view
                  v-for="p in pets" :key="p.id"
                  class="pick-chip a" :class="{ on: leftId === p.id, off: rightId === p.id }"
                  @tap="setLeft(p.id)"
                  role="radio" :aria-checked="leftId === p.id"
                  :aria-label="$t('a11y.pickLeft') + ' ' + p.name"
                >
                  <image class="pc-av" :src="avatarOf(p.id)" mode="aspectFill" aria-hidden="true"></image>
                  <text class="pc-n">{{ p.name }}</text>
                </view>
              </view>
            </scroll-view>
          </view>
          <view class="pick-col">
            <text class="pick-label">{{ $t('health.cmpRight') }}</text>
            <scroll-view scroll-x class="pick-scroll">
              <view class="pick-chips">
                <view
                  v-for="p in pets" :key="p.id"
                  class="pick-chip b" :class="{ on: rightId === p.id, off: leftId === p.id }"
                  @tap="setRight(p.id)"
                  role="radio" :aria-checked="rightId === p.id"
                  :aria-label="$t('a11y.pickRight') + ' ' + p.name"
                >
                  <image class="pc-av" :src="avatarOf(p.id)" mode="aspectFill" aria-hidden="true"></image>
                  <text class="pc-n">{{ p.name }}</text>
                </view>
              </view>
            </scroll-view>
          </view>
        </view>

        <!-- 区间 -->
        <view class="range-bar">
          <view class="range-chip" :class="{ on: range === 7 }" @tap="range = 7" role="radio" :aria-checked="range === 7"><text>{{ $t('health.f7d') }}</text></view>
          <view class="range-chip" :class="{ on: range === 30 }" @tap="range = 30" role="radio" :aria-checked="range === 30"><text>{{ $t('health.f30d') }}</text></view>
        </view>

        <!-- 对比表：一行一个指标，谁更值得关注用颜色标出来 -->
        <view class="cmp-card glass">
          <view class="cmp-head">
            <view class="cmp-hl">
              <image class="ch-av" :src="avatarOf(leftId)" mode="aspectFill" aria-hidden="true"></image>
              <view class="ch-txt">
                <text class="cmp-h-l">{{ leftName }}</text>
                <text v-if="leftMeta" class="cmp-h-m2">{{ leftMeta }}</text>
              </view>
            </view>
            <text class="cmp-h-mid" aria-hidden="true"></text>
            <view class="cmp-hr">
              <view class="ch-txt r">
                <text class="cmp-h-r">{{ rightName }}</text>
                <text v-if="rightMeta" class="cmp-h-m2">{{ rightMeta }}</text>
              </view>
              <image class="ch-av" :src="avatarOf(rightId)" mode="aspectFill" aria-hidden="true"></image>
            </view>
          </view>
          <view v-for="row in rows" :key="row.key" class="cmp-row" :aria-label="$t('a11y.cmpRow', [row.left, $t(row.labelKey), row.right])">
            <text class="cmp-v" :class="{ warn: row.leftWarn }">{{ row.left }}</text>
            <text class="cmp-k">{{ $t(row.labelKey) }}</text>
            <text class="cmp-v" :class="{ warn: row.rightWarn }">{{ row.right }}</text>
          </view>
        </view>

        <!-- 趋势：并排两条，形状对比比数字更直观。
             两边都不足 2 个点时整块不显示——两个"记两次以上才有曲线"的占位
             只是把页面拉长，不如省掉。 -->
        <template v-if="hasTrend">
          <view class="block-head">
            <text class="block-en" aria-hidden="true">{{ $t('eyebrow.trend') }}</text>
            <text class="block-title">{{ $t('health.cmpTrend') }}</text>
          </view>

          <view v-if="leftSum.stoolTrend.length || rightSum.stoolTrend.length" class="trend-pair">
            <view class="tp-col">
              <text class="tp-name a">{{ leftName }}</text>
              <SparkLine
                :title="$t('health.trendStool')"
                :data="stoolSeries(leftSum)"
                invert
                no-flip-y
                :hint="$t('health.trendStoolHint')"
                :min="1" :max="7"
              />
            </view>
            <view class="tp-col">
              <text class="tp-name b">{{ rightName }}</text>
              <SparkLine
                :title="$t('health.trendStool')"
                :data="stoolSeries(rightSum)"
                invert
                no-flip-y
                :hint="$t('health.trendStoolHint')"
                :min="1" :max="7"
              />
            </view>
          </view>

          <view v-if="leftSum.weights.length || rightSum.weights.length" class="trend-pair">
            <view class="tp-col">
              <text class="tp-name a">{{ leftName }}</text>
              <SparkLine :title="$t('health.trendWeight')" :data="weightSeries(leftSum)" />
            </view>
            <view class="tp-col">
              <text class="tp-name b">{{ rightName }}</text>
              <SparkLine :title="$t('health.trendWeight')" :data="weightSeries(rightSum)" />
            </view>
          </view>
        </template>

        <view class="cmp-tip">
          <text>{{ $t('health.cmpTip') }}</text>
        </view>
      </template>

      <view class="foot-space"></view>
    </scroll-view>
  </view>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { applyChrome, t } from '../../locale'
import { listPets, activePetId, type Pet } from '../../services/store'
import { resolveAgeView } from '../../services/meow-selector'
import { listEvents, buildSummary } from '../../services/health-event'
import { readAvatar, type AvatarMeta } from '../../services/avatar'
import SparkLine from '../../components/spark-line/spark-line.vue'

applyChrome()

const pets = ref<Pet[]>([])
const leftId = ref('')
const rightId = ref('')
const range = ref<7 | 30>(7)
/** 猫的头像（档案里设的），没有就用默认线稿 */
const avatarMap = ref<Record<string, AvatarMeta>>({})

/**
 * 数据版本号。
 *
 * localStorage 不是响应式的：在健康页新记了一条，回到这里 listEvents()
 * 读到的是新数据，但 computed 没有依赖可追踪 —— 只有 leftId / range 变了才重算。
 * 只有两只猫时 leftId 不会变，于是数字永远停在进页那一刻。
 * 每次 load() 递增一次，让下面所有汇总强制重算。
 */
const rev = ref(0)

function load() {
  pets.value = listPets()
  const active = activePetId() || ''
  if (!leftId.value || !pets.value.some(p => p.id === leftId.value)) {
    leftId.value = pets.value.find(p => p.id === active)?.id || pets.value[0]?.id || ''
  }
  if (!rightId.value || !pets.value.some(p => p.id === rightId.value)) {
    rightId.value = pets.value.find(p => p.id !== leftId.value)?.id || ''
  }
  // 头像跟着档案走：在档案页换了头像，回到这里要看到新的
  const m: Record<string, AvatarMeta> = {}
  for (const p of pets.value) {
    const a = readAvatar(p.id)
    if (a) m[p.id] = a
  }
  avatarMap.value = m
  rev.value++
}

onShow(() => { load() })

/** 拿头像地址；没设过就用默认线稿，和档案页一致 */
function avatarOf(id?: string): string {
  if (!id) return '/static/cat/calm.svg'
  const a = avatarMap.value[id]
  return a && a.src ? a.src : '/static/cat/calm.svg'
}

/** 品种 / 年龄这类档案信息，有就显示——对比页本来就该认得这两只猫。
 *  年龄走统一派生：有生日显示"3岁7个月"，只有阶段显示"幼年"。 */
function metaOf(id: string): string {
  const p = pets.value.find(x => x.id === id)
  if (!p || !p.profile) return ''
  const profile = p.profile as any
  const view = resolveAgeView(profile as any, Date.now(), t)
  const stageKeys: Record<string, string> = {
    kitten: 'profile.t77', adult: 'profile.t78', senior: 'profile.t79', unknown: 'profile.t74'
  }
  const age = view.text || (view.stage !== 'unknown' ? t(stageKeys[view.stage]) : '')
  return [profile.breed, age].filter(Boolean).join(' · ')
}

const leftMeta = computed(() => metaOf(leftId.value))
const rightMeta = computed(() => metaOf(rightId.value))

/** 选同一只时自动交换，避免两边都指向同一只猫（对比就没有意义了） */
function setLeft(id: string) {
  if (id === rightId.value) rightId.value = leftId.value
  leftId.value = id
}
function setRight(id: string) {
  if (id === leftId.value) leftId.value = rightId.value
  rightId.value = id
}

const leftName = computed(() => pets.value.find(p => p.id === leftId.value)?.name || '')
const rightName = computed(() => pets.value.find(p => p.id === rightId.value)?.name || '')

function eventsOf(petId: string) {
  const since = Date.now() - range.value * 86400000
  return listEvents(petId).filter(e => e.at >= since)
}

const leftSum = computed(() => { rev.value; return buildSummary(eventsOf(leftId.value)) })
const rightSum = computed(() => { rev.value; return buildSummary(eventsOf(rightId.value)) })

function stoolSeries(s: ReturnType<typeof buildSummary>) {
  return s.stoolTrend.map(x => ({ day: x.day, v: x.score }))
}
function weightSeries(s: ReturnType<typeof buildSummary>) {
  return s.weights.map(x => ({ day: x.day, v: x.kg }))
}

function symptomTotal(s: ReturnType<typeof buildSummary>) {
  return s.symptomCounts.reduce((a, b) => a + b.count, 0)
}

/** 至少一边有 2 个点才画趋势（1 个点连不成线） */
const hasTrend = computed(() => {
  const l = leftSum.value, r = rightSum.value
  return l.stoolTrend.length >= 2 || r.stoolTrend.length >= 2 ||
         l.weights.length >= 2 || r.weights.length >= 2
})

function avgStool(s: ReturnType<typeof buildSummary>) {
  const arr = s.stoolTrend
  if (!arr.length) return null
  return Math.round((arr.reduce((a, b) => a + b.score, 0) / arr.length) * 10) / 10
}

function weightDelta(s: ReturnType<typeof buildSummary>) {
  if (s.weights.length < 2) return null
  const a = s.weights[0].kg
  const b = s.weights[s.weights.length - 1].kg
  return Math.round((b - a) * 100) / 100
}

const rows = computed(() => {
  const L = leftSum.value, R = rightSum.value
  const n = range.value

  const dayLine = (s: ReturnType<typeof buildSummary>) =>
    s.days > 0 ? String(Math.min(s.days, n)) : '—'

  const sym = (s: ReturnType<typeof buildSummary>) => {
    const v = symptomTotal(s)
    return v > 0 ? String(v) : '—'
  }

  const stool = (s: ReturnType<typeof buildSummary>) => {
    const v = avgStool(s)
    return v === null ? '—' : v + '/7'
  }

  const wd = (s: ReturnType<typeof buildSummary>) => {
    const v = weightDelta(s)
    if (v === null) return '—'
    return (v > 0 ? '+' : '') + v + ' kg'
  }

  const eat = (s: ReturnType<typeof buildSummary>) =>
    s.dailyStats.days > 0 ? t('health.cmpDays', [s.dailyStats.days - s.dailyStats.appetiteLowDays, s.dailyStats.days]) : '—'

  const energy = (s: ReturnType<typeof buildSummary>) =>
    s.dailyStats.days > 0 ? t('health.cmpDays', [s.dailyStats.days - s.dailyStats.energyLowDays, s.dailyStats.days]) : '—'

  return [
    { key: 'days', labelKey: 'health.cmpDaysLabel', left: dayLine(L), right: dayLine(R), leftWarn: false, rightWarn: false },
    { key: 'sym', labelKey: 'health.cmpSym', left: sym(L), right: sym(R),
      // 同理：两边都有记录才比，否则"0 次"会被当成"更健康"（其实是没记）
      leftWarn: symptomTotal(L) > symptomTotal(R) && symptomTotal(R) > 0,
      rightWarn: symptomTotal(R) > symptomTotal(L) && symptomTotal(L) > 0 },
    { key: 'stool', labelKey: 'health.cmpStool', left: stool(L), right: stool(R),
      // 只有两边都有数据才比较：一边是 "—" 时标红等于在惩罚"没记录"，没有意义
      leftWarn: avgStool(L) !== null && avgStool(R) !== null && (avgStool(L) as number) > (avgStool(R) as number),
      rightWarn: avgStool(L) !== null && avgStool(R) !== null && (avgStool(R) as number) > (avgStool(L) as number) },
    { key: 'weight', labelKey: 'health.cmpWeight', left: wd(L), right: wd(R), leftWarn: (weightDelta(L) || 0) < -0.1, rightWarn: (weightDelta(R) || 0) < -0.1 },
    { key: 'eat', labelKey: 'health.cmpEat', left: eat(L), right: eat(R), leftWarn: false, rightWarn: false },
    { key: 'energy', labelKey: 'health.cmpEnergy', left: energy(L), right: energy(R), leftWarn: false, rightWarn: false },
    { key: 'med', labelKey: 'health.cmpMed', left: L.medCount ? String(L.medCount) : '—', right: R.medCount ? String(R.medCount) : '—', leftWarn: false, rightWarn: false },
    { key: 'visit', labelKey: 'health.cmpVisit', left: L.visits.length ? String(L.visits.length) : '—', right: R.visits.length ? String(R.visits.length) : '—', leftWarn: false, rightWarn: false }
  ]
})

function goProfile() {
  uni.switchTab({ url: '/pages/profile/profile' })
}
</script>

<style scoped>
/* 与 health.vue 同一处坑：min-height:100vh 会压过 100% 把页面撑到视口底，
   滚动区底部被 tabBar 盖住 / 伸出屏幕外；高度只跟 uni 页面容器走。 */
.page { min-height: 0; height: 100%; overflow: hidden; background: var(--paper); }
.content { height: 100%; padding: 0 32rpx 24rpx; box-sizing: border-box; }

.hd { padding: 24rpx 0 12rpx; }
.hd-name { display: block; font: 600 40rpx/1.2 var(--serif); color: var(--ink); }
.hd-sub { display: block; margin-top: 8rpx; font: 400 max(22rpx, 10px)/1.4 var(--sans); color: var(--muted); }

.empty { padding: 120rpx 0; text-align: center; }
.empty-t { display: block; font: 400 max(26rpx, 11px)/1.6 var(--sans); color: var(--muted); }
.empty-btn {
  display: inline-block; margin-top: 28rpx; padding: 18rpx 44rpx;
  border-radius: var(--r-pill); background: var(--rust); color: #fff;
  font: 500 max(26rpx, 11px)/1 var(--sans);
}

.pick-row { display: flex; gap: 16rpx; margin: 12rpx 0; }
.pick-col { flex: 1; min-width: 0; }
.pick-label { display: block; font: 500 max(20rpx, 10px)/1 var(--mono); color: var(--faint); margin-bottom: 10rpx; }
.pick-scroll { width: 100%; white-space: nowrap; }
.pick-chips { display: flex; gap: 10rpx; }
.pick-chip {
  flex: none; display: flex; align-items: center; gap: 10rpx;
  /* 原来上下 10rpx 内边距只有 31dp 高，低于 44dp 下限。
     设 46px 而不是 44：2rpx 边框在 WebView 里会把 44 量成 43。 */
  /* min-height 设 52px 而不是 44：实测 46px 在这套 WebView 里被边框吃到 41px。
     留 8px 余量才稳定超过 44dp 下限。 */
  min-height: 52px;
  box-sizing: border-box;
  padding: 0 22rpx 0 10rpx; border-radius: var(--r-pill);
  border: 2rpx solid var(--line); font: 400 max(24rpx, 11px)/1 var(--sans); color: var(--muted);
}
/* 头像和档案页同一个来源，只是缩小版 */
.pc-av {
  width: 44rpx; height: 44rpx; border-radius: 50%; flex: none;
  background: rgba(255,255,255,.7);
}
.pc-n { line-height: 1; }
.pick-chip.a.on { border-color: var(--rust); color: var(--rust); background: var(--rust-soft); }
.pick-chip.b.on { border-color: #4a8f86; color: #35706a; background: rgba(126,200,184,.14); }
.pick-chip.off { opacity: .32; }

.range-bar { display: flex; gap: 10rpx; padding: 4rpx 0 16rpx; }
.range-chip {
  /* 可点的时间范围切换，原来 12rpx 内边距只有 27dp 高 */
  min-height: 52px;
  box-sizing: border-box;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 0 28rpx; border-radius: var(--r-pill);
  border: 2rpx solid var(--line); font: 400 max(24rpx, 11px)/1 var(--sans); color: var(--muted);
}
.range-chip.on { background: var(--rust); border-color: var(--rust); color: #fff; }

.cmp-card { padding: 8rpx 20rpx 16rpx; border-radius: var(--r-card); }
.cmp-head {
  display: flex; align-items: center;
  padding: 16rpx 0 14rpx; border-bottom: 1rpx solid var(--line);
}
.cmp-hl { flex: 1; display: flex; align-items: center; gap: 12rpx; min-width: 0; }
.cmp-hr { flex: 1; display: flex; align-items: center; justify-content: flex-end; gap: 12rpx; min-width: 0; }
.ch-av { width: 52rpx; height: 52rpx; border-radius: 50%; flex: none; background: rgba(255,255,255,.7); }
.ch-txt { min-width: 0; }
.ch-txt.r { text-align: right; }
.cmp-h-l { display: block; font: 600 max(28rpx, 12px)/1.2 var(--serif); color: var(--rust); }
.cmp-h-r { display: block; font: 600 max(28rpx, 12px)/1.2 var(--serif); color: #35706a; }
/* 品种 · 年龄：档案里有的信息，对比页也该认得这两只猫 */
.cmp-h-m2 {
  display: block; margin-top: 2rpx;
  font: 400 max(19rpx, 10px)/1.2 var(--sans); color: var(--faint);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.cmp-h-mid { width: 150rpx; flex: none; }
.cmp-row { display: flex; align-items: center; padding: 18rpx 0; border-bottom: 1rpx solid rgba(217,209,194,.5); }
.cmp-row:last-child { border-bottom: none; }
.cmp-v { flex: 1; font: 500 max(26rpx, 11px)/1.3 var(--mono); color: var(--ink); }
.cmp-v:last-child { text-align: right; }
.cmp-v.warn { color: var(--rust); }
.cmp-k { width: 180rpx; text-align: center; font: 400 max(22rpx, 10px)/1.3 var(--sans); color: var(--muted); }

.block-head { display: flex; align-items: baseline; gap: 12rpx; padding: 32rpx 0 12rpx; }
.block-en { font: 500 max(20rpx, 10px)/1 var(--mono); letter-spacing: 3rpx; color: var(--faint); }
.block-title { font: 600 max(30rpx, 12px)/1.2 var(--serif); color: var(--ink); }

.trend-pair { display: flex; gap: 14rpx; margin-bottom: 16rpx; }
.tp-col { flex: 1; min-width: 0; }
.tp-name { display: block; font: 500 max(20rpx, 10px)/1 var(--mono); margin-bottom: 6rpx; }
.tp-name.a { color: var(--rust); }
.tp-name.b { color: #35706a; }

.cmp-tip { padding: 20rpx 0 8rpx; }
.cmp-tip text { font: 400 max(20rpx, 10px)/1.5 var(--sans); color: var(--faint); }

.foot-space { height: 80rpx; }
</style>
