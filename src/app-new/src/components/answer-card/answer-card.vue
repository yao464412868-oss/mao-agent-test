<template>
  <view v-if="cards.length" class="ans-wrap">
    <view v-for="(c, i) in cards" :key="c.id || i" class="ans-card" :class="'k-' + c.kind">
      <view class="ans-top">
        <text class="ans-kind">{{ kindLabel(c.kind) }}</text>
        <text v-if="c.triage === 'L1'" class="ans-l1">别等</text>
        <text v-else-if="c.triage === 'L2'" class="ans-l2">尽快</text>
      </view>
      <text class="ans-title">{{ c.title }}</text>
      <text class="ans-lead">{{ c.lead }}</text>

      <view v-if="c.cols && c.cols.length && c.rows && c.rows.length" class="ans-table">
        <view class="ans-tr ans-th">
          <text v-for="(h, j) in c.cols" :key="'h' + j" class="ans-td">{{ h }}</text>
        </view>
        <view v-for="(r, i) in c.rows" :key="'r' + i" class="ans-tr">
          <text v-for="(v, j) in r" :key="'c' + j" class="ans-td">{{ v }}</text>
        </view>
      </view>

      <view v-if="c.now && c.now.length" class="ans-now">
        <text class="ans-h">现在做</text>
        <view v-for="(s, j) in c.now" :key="'n' + j" class="ans-li"><text class="ans-dot">·</text><text class="ans-t">{{ s }}</text></view>
      </view>
      <view v-if="c.dont && c.dont.length" class="ans-dont">
        <text class="ans-h">不要做</text>
        <view v-for="(s, j) in c.dont" :key="'d' + j" class="ans-li"><text class="ans-x">×</text><text class="ans-t">{{ s }}</text></view>
      </view>
      <view v-if="c.red && c.red.length" class="ans-red">
        <text class="ans-h">出现这些，别等</text>
        <view v-for="(s, j) in c.red" :key="'r' + j" class="ans-li"><text class="ans-dot">!</text><text class="ans-t">{{ s }}</text></view>
      </view>

      <view v-if="c.citations && c.citations.length" class="ans-src">
        <text v-for="(s, j) in c.citations" :key="'s' + j">{{ $t('wikiIn.ansSource') }} {{ s.org || s.title }} · {{ s.updated || '' }}</text>
      </view>
      <view class="ans-acts">
        <slot name="actions" :card="c" />
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import type { AnswerCard } from '../../services/wiki2/types'

defineProps<{ cards: AnswerCard[] }>()

const isHantC = (() => { try { return (localStorage.getItem('cat_locale_v1') || '') === 'zh-Hant' } catch { return false } })()
const LABEL_T: Record<string, string> = {
  food: '能不能吃', triage: '分診', norm: '正常值', timeline: '時間表',
  behavior: '行為', feeding: '餵養', misuse: '別這樣做', quick: '直接答', entry: '直接答', gap: '暫無答案'
}
const LABEL: Record<string, string> = {
  food: '能不能吃', triage: '分诊', norm: '正常值', timeline: '时间表',
  behavior: '行为', feeding: '喂养', misuse: '别这样做', quick: '直接答', entry: '直接答', gap: '暂无答案'
}
function kindLabel(k: string) { return (isHantC ? LABEL_T : LABEL)[k] || (isHantC ? '直接答' : '直接答') }
</script>

<style scoped>
.ans-wrap { margin: 0 0 24rpx; }
.ans-card { padding: 26rpx 28rpx; border-radius: 20rpx; background: #fffdf9; border: 2rpx solid rgba(169,80,47,.22); margin-bottom: 18rpx; }
.ans-card.k-triage { border-color: rgba(169,80,47,.5); }
.ans-top { display: flex; align-items: center; gap: 12rpx; }
.ans-kind { font: 600 19rpx/1 var(--mono); letter-spacing: 2rpx; color: var(--rust); }
.ans-l1 { font: 700 20rpx/1 var(--sans); color: #fff; background: #a81f1f; padding: 5rpx 12rpx; border-radius: 8rpx; }
.ans-l2 { font: 700 20rpx/1 var(--sans); color: #8a4a1f; background: #f4e2c8; padding: 5rpx 12rpx; border-radius: 8rpx; }
.ans-title { display: block; margin-top: 10rpx; font: 700 34rpx/1.35 var(--serif); color: var(--ink); }
.ans-lead { display: block; margin-top: 12rpx; font: 400 max(25rpx, 11px)/1.7 var(--sans); color: rgba(33,30,26,.86); }
.ans-h { display: block; margin: 20rpx 0 8rpx; font: 700 22rpx/1.4 var(--sans); color: var(--rust-deep); }
.ans-table { margin-top: 18rpx; border-radius: 14rpx; border: 2rpx solid var(--line); overflow: hidden; background: rgba(255,255,255,.55); }
.ans-tr { display: flex; border-top: 2rpx solid var(--line); }
.ans-tr:first-child { border-top: none; }
.ans-th { background: rgba(169,80,47,.08); }
.ans-td { flex: 1; min-width: 0; padding: 12rpx 10rpx; font: 400 max(22rpx, 11px)/1.45 var(--sans); color: var(--ink); word-break: break-word; }
.ans-th .ans-td { font-weight: 700; color: var(--rust-deep); }
.ans-li { display: flex; align-items: flex-start; gap: 10rpx; margin: 6rpx 0; }
.ans-dot { font: 700 24rpx/1.6 var(--sans); color: var(--rust); }
.ans-x { font: 700 24rpx/1.6 var(--sans); color: #a81f1f; }
.ans-t { flex: 1; font: 400 max(24rpx, 11px)/1.6 var(--sans); color: rgba(33,30,26,.8); }
.ans-red { margin-top: 18rpx; padding: 16rpx 18rpx; border-radius: 14rpx; background: rgba(168,31,31,.06); }
.ans-red .ans-h { color: #a81f1f; margin-top: 0; }
.ans-dont { margin-top: 12rpx; }
.ans-src { margin-top: 18rpx; font: 400 20rpx/1.5 var(--sans); color: var(--faint); }
.ans-acts { margin-top: 16rpx; }
</style>
