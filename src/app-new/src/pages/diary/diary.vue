<template>
  <view class="page">
    <scroll-view scroll-y class="content">
      <!-- 头部：当前猫 + 一句定位 -->
      <view class="dy-hd">
        <view class="dy-hd-l">
          <text class="dy-pet">{{ petName }}</text>
          <text class="dy-sub">{{ $t('diary.pSub') }}</text>
        </view>
        <view class="dy-hd-r" @tap="goCards" role="button"><text>{{ $t('cards.entry') }} ›</text></view>
      </view>

      <!-- 周记卡（近 7 天汇总，只统计有数据的那几天） -->
      <view v-if="week.show" class="wk-card">
        <view class="wk-head">
          <text class="wk-en">WEEKLY</text>
          <text class="wk-title">{{ $t('diary.weekTitle') }}</text>
          <text class="wk-range">{{ weekRangeText }}</text>
        </view>
        <view class="wk-lines">
          <view v-for="(ln, i) in weekLines" :key="i" class="wk-line">
            <text class="wk-dot">·</text>
            <text class="wk-t">{{ ln }}</text>
          </view>
        </view>
        <view class="wk-acts">
          <view class="wk-btn primary" @tap="saveWeekImage" role="button"><text>{{ saving ? $t('common.loading') : $t('diary.saveImg') }}</text></view>
          <view class="wk-btn" @tap="shareWeekImage" role="button"><text>{{ $t('diary.shareImg') }}</text></view>
          <view class="wk-btn" @tap="copyWeekText" role="button"><text>{{ $t('diary.copyText') }}</text></view>
        </view>
      </view>
      <view v-else class="wk-card wk-empty">
        <text class="wk-en">WEEKLY</text>
        <text class="wk-title">{{ $t('diary.weekTitle') }}</text>
        <text class="wk-empty-t">{{ week.daysWithData > 0 ? $t('diary.weekFew', [week.daysWithData]) : $t('diary.weekNone') }}</text>
      </view>

      <!-- 日记列表（新→旧，只列有记录的日子） -->
      <view v-if="days.length" class="dy-list">
        <view v-for="d in days" :key="d.d" class="dy-day">
          <view class="dy-date-row">
            <text class="dy-date">{{ dateLabel(d.d) }}</text>
            <text v-if="d.d === todayYmd" class="dy-tag">{{ $t('diary.today') }}</text>
            <text v-else-if="d.d === ydayYmd" class="dy-tag ghost">{{ $t('diary.yesterday') }}</text>
          </view>
          <text class="dy-text">{{ sentenceOf(d) }}</text>
          <text v-if="srcLine(d)" class="dy-src">{{ srcLine(d) }}</text>
        </view>
      </view>
      <view v-else class="dy-empty">
        <text class="dy-empty-t">{{ $t('diary.emptyTitle') }}</text>
        <text class="dy-empty-s">{{ $t('diary.emptySub') }}</text>
        <view class="dy-empty-btn" @tap="goHome" role="button"><text>{{ $t('diary.emptyGo') }}</text></view>
      </view>
    </scroll-view>
    <view class="toast" :class="{ on: !!toastText }" role="status" aria-live="polite"><text>{{ toastText }}</text></view>
  </view>
</template>

<script setup lang="ts">
/**
 * 猫的日记（B2）：每周小结卡 + 每天一句（只写当天真实数据）。
 * 周记卡可存成图片 / 分享 / 复制文字；没有回放、没有编的句子：
 * 没记录的一天不出条目，没数据的一周不出卡（写清楚为什么没有）。
 */
import { ref, computed } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { applyChrome, t, say } from '../../locale'
import { activePetId, listPets } from '../../services/store'
import { useToast } from '../../composables/useToast'
import { refreshDiary, listDiary, weekSummary, weekRange, dayKeyOf, composeDiaryText, type DiaryDay } from '../../services/cat-diary'
import { formatMoney } from '../../services/expense'
import { renderDiaryCard, saveDiaryCard, shareDiaryCard } from '../../services/diary-card'
import { copyReportText } from '../../services/med-report'

const { text: toastText, show: showToast } = useToast(2000)

const petName = ref('')
const days = ref<DiaryDay[]>([])
const week = ref(weekSummarySafe())
const saving = ref(false)

const nowRef = ref(Date.now())
const todayYmd = computed(() => dayKeyOf(nowRef.value))
const ydayYmd = computed(() => dayKeyOf(nowRef.value - 86400000))

function weekSummarySafe() {
  try { return weekSummary(activePetId() || 'legacy') } catch { return { show: false, daysWithData: 0, feedCount: 0, feedDays: 0, symptomCount: 0, followBetter: 0, vaccineCount: 0, expenseCents: 0, topCat: '', topCents: 0, careCount: 0, memoryCount: 0 } }
}

function pname(pid: string): string {
  try { return (listPets().find(p => p.id === pid) || ({} as any)).name || t('engineFix.defaultPetName') } catch { return '' }
}

function sentenceOf(d: DiaryDay): string {
  try { return composeDiaryText(d.facts || []) } catch { return '' }
}

function refresh(): void {
  nowRef.value = Date.now()
  const pid = activePetId() || 'legacy'
  try { refreshDiary(pid, nowRef.value) } catch { /* 忽略 */ }
  try { days.value = listDiary(pid) } catch { days.value = [] }
  try { week.value = weekSummary(pid, nowRef.value) } catch { /* 保留旧值 */ }
  petName.value = pname(pid)
  try { applyChrome('/pages/diary/diary') } catch { /* 忽略 */ }
}

onLoad(() => { refresh() })
onShow(() => { refresh() })

function fmtMd(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  if (!m) return ymd
  const d = `${Number(m[2])}月${Number(m[3])}日`
  return Number(m[1]) === new Date().getFullYear() ? d : `${m[1]}年${d}`
}
function dateLabel(ymd: string): string { return fmtMd(ymd) }

const CAT_KEYS: Record<string, string> = {
  food: 'expense.catFood', medical: 'expense.catMedical', supply: 'expense.catSupply',
  vaccine: 'expense.catVaccine', grooming: 'expense.catGrooming', other: 'expense.catOther',
}
function catWord(c: string): string { return t(CAT_KEYS[c] || 'expense.catOther') }

const weekLines = computed<string[]>(() => {
  const w = week.value
  const out: string[] = []
  if (!w.show) return out
  out.push(t('diary.weekDays', [String(w.daysWithData)]))
  if (w.feedCount > 0) out.push(t('diary.weekFeed', [String(w.feedCount), String(w.feedDays)]))
  if (w.symptomCount > 0) {
    let s = t('diary.weekSym', [String(w.symptomCount)])
    if (w.followBetter > 0) s += '，' + t('diary.weekBetter', [String(w.followBetter)])
    out.push(s)
  }
  if (w.expenseCents > 0) out.push(t('diary.weekSpend', [formatMoney(w.expenseCents), catWord(w.topCat)]))
  if (w.careCount > 0) out.push(t('diary.weekCare', [String(w.careCount)]))
  if (w.vaccineCount > 0) out.push(t('diary.weekVac', [String(w.vaccineCount)]))
  return out
})

const weekRangeText = computed(() => {
  const r = weekRange(nowRef.value)
  return t('diary.cardRange', [petName.value, fmtMd(r.from), fmtMd(r.to)])
})

const SRC_KEYS: Record<string, string> = {
  feed: 'diary.srcFeed', sym: 'diary.srcSym', follow: 'diary.srcFollow', care: 'diary.srcCare',
  vaccine: 'diary.srcVac', expense: 'diary.srcExp', weight: 'diary.srcWeight', memory: 'diary.srcMem', note: 'diary.srcRemark',
}
function srcLine(d: DiaryDay): string {
  const seen: string[] = []
  for (const f of d.facts || []) {
    const k = SRC_KEYS[f.k]
    if (k && !seen.includes(k)) seen.push(k)
  }
  if (!seen.length) return ''
  return t('diary.from', [seen.map(k => t(k)).join(t('diary.join'))])
}

function buildCard(): string {
  const w = week.value
  if (!w.show) return ''
  return renderDiaryCard({
    title: t('diary.cardTitle'),
    subtitle: weekRangeText.value,
    lines: weekLines.value,
    days: days.value.slice(0, 3).map(d => ({ date: fmtMd(d.d), text: sentenceOf(d) })),
    brand: t('diary.cardBrand'),
    foot: t('diary.cardFoot'),
  })
}

async function saveWeekImage(): Promise<void> {
  if (saving.value) return
  saving.value = true
  try {
    const url = buildCard()
    const ok = url ? await saveDiaryCard(url) : false
    showToast(say(ok ? 'diary.savedOk' : 'diary.savedFail'))
  } catch { showToast(say('diary.savedFail')) }
  saving.value = false
}

function weekShareText(): string {
  return [t('diary.cardTitle'), weekRangeText.value].concat(weekLines.value.map(l => '· ' + l)).join('\n')
}

function copyText(text: string): Promise<boolean> {
  try { return copyReportText(text) } catch { return Promise.resolve(false) }
}

async function copyWeekText(): Promise<void> {
  const ok = await copyText(weekShareText())
  showToast(say(ok ? 'diary.copied' : 'diary.savedFail'))
}

async function shareWeekImage(): Promise<void> {
  if (saving.value) return
  saving.value = true
  try {
    const url = buildCard()
    const ok = url ? await shareDiaryCard(url, t('diary.weekTitle'), weekShareText()) : false
    if (!ok) {
      // 没有分享桥（H5 预览 / 鸿蒙当前壳）：退成复制文字，并如实提示
      const c = await copyText(weekShareText())
      showToast(say(c ? 'diary.copied' : 'diary.savedFail'))
      saving.value = false
      return
    }
  } catch { showToast(say('diary.savedFail')) }
  saving.value = false
}

function goHome(): void {
  uni.switchTab({ url: '/pages/index/index' })
}
function goCards(): void {
  uni.navigateTo({ url: '/pages/cards/cards' })
}
</script>

<style scoped>
.page { min-height: 0; height: 100%; background: var(--paper); overflow: hidden; }
.content { height: 100%; padding: 0 32rpx 48rpx; box-sizing: border-box; }

.dy-hd { padding: 26rpx 0 10rpx; display: flex; align-items: flex-end; justify-content: space-between; gap: 12rpx; }
.dy-hd-r { flex: none; padding: 10rpx 2rpx; }
.dy-hd-r text { font: 600 max(23rpx, 11px)/1.3 var(--sans); color: var(--rust-deep); }
.dy-hd-l { display: flex; flex-direction: column; }
.dy-pet { font: 700 36rpx/1.3 var(--serif); color: var(--ink); }
.dy-sub { margin-top: 6rpx; font: 400 max(23rpx, 11px)/1.5 var(--sans); color: var(--muted); }

/* 周记卡 */
.wk-card {
  margin-top: 18rpx;
  padding: 30rpx 28rpx 26rpx;
  border-radius: 24rpx;
  background: #fff;
  border: 2rpx solid var(--line);
  box-shadow: 0 10rpx 30rpx rgba(120, 84, 48, .07);
}
.wk-head { display: flex; flex-direction: column; }
.wk-en { font: 600 max(20rpx, 11px)/1 var(--mono); letter-spacing: 4rpx; color: var(--rust); }
.wk-title { margin-top: 10rpx; font: 700 34rpx/1.3 var(--serif); color: var(--ink); }
.wk-range { margin-top: 8rpx; font: 400 max(23rpx, 11px)/1.5 var(--sans); color: var(--muted); }
.wk-lines { margin-top: 18rpx; display: flex; flex-direction: column; gap: 10rpx; }
.wk-line { display: flex; align-items: flex-start; gap: 10rpx; }
.wk-dot { flex: none; font: 700 30rpx/1.5 var(--sans); color: var(--rust); }
.wk-t { flex: 1; min-width: 0; font: 500 max(27rpx, 12px)/1.55 var(--sans); color: var(--ink); }
.wk-acts { display: flex; gap: 12rpx; margin-top: 24rpx; }
.wk-btn {
  flex: 1 1 0; min-height: 76rpx; box-sizing: border-box; padding: 10rpx 8rpx;
  border-radius: var(--r-pill); display: flex; align-items: center; justify-content: center; text-align: center;
  background: rgba(169, 80, 47, .06); border: 2rpx solid rgba(169, 80, 47, .26);
}
.wk-btn text { font: 600 max(24rpx, 12px)/1.25 var(--sans); color: var(--rust-deep); }
.wk-btn.primary { background: linear-gradient(180deg, #b45a37, var(--rust-deep)); border-color: transparent; }
.wk-btn.primary text { color: var(--paper); }
.wk-btn:active { opacity: .78; }
.wk-empty .wk-empty-t { display: block; margin-top: 14rpx; font: 400 max(25rpx, 12px)/1.6 var(--sans); color: var(--muted); }

/* 日记条目 */
.dy-list { margin-top: 26rpx; display: flex; flex-direction: column; gap: 22rpx; }
.dy-day {
  padding: 26rpx 28rpx 24rpx; border-radius: 22rpx; background: rgba(255, 255, 255, .72);
  border: 2rpx solid var(--line);
}
.dy-date-row { display: flex; align-items: center; gap: 12rpx; }
.dy-date { font: 600 max(23rpx, 11px)/1.2 var(--mono); letter-spacing: 2rpx; color: var(--rust-deep); }
.dy-tag { padding: 4rpx 14rpx; border-radius: var(--r-pill); font: 600 max(20rpx, 11px)/1.2 var(--sans); color: var(--paper); background: var(--rust); }
.dy-tag.ghost { color: var(--muted); background: rgba(33, 30, 26, .06); }
.dy-text { display: block; margin-top: 14rpx; font: 500 32rpx/1.7 var(--serif); color: var(--ink); letter-spacing: 1rpx; }
.dy-src { display: block; margin-top: 12rpx; font: 400 max(21rpx, 11px)/1.5 var(--sans); color: var(--muted); }

.dy-empty { margin-top: 60rpx; padding: 40rpx 20rpx; display: flex; flex-direction: column; align-items: center; text-align: center; }
.dy-empty-t { font: 700 32rpx/1.4 var(--serif); color: var(--ink); }
.dy-empty-s { margin-top: 12rpx; font: 400 max(25rpx, 12px)/1.7 var(--sans); color: var(--muted); }
.dy-empty-btn { margin-top: 26rpx; min-height: 84rpx; padding: 0 44rpx; border-radius: 999rpx; display: inline-flex; align-items: center; justify-content: center; background: var(--rust); }
.dy-empty-btn text { font: 600 28rpx/1 var(--serif); color: var(--paper); }
</style>
