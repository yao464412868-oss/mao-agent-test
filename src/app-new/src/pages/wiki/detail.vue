<template>
  <view class="page">
    <scroll-view
      v-if="entry"
      scroll-y
      class="content"
      :show-scrollbar="false"
      :scroll-into-view="anchor"
      :scroll-with-animation="true"
    >
      <!-- ============ 头：标题 + 一句话结论 ============ -->
      <view class="head">
        <view class="kinds">
          <text class="kind">{{ $t(KIND_META[entry.kind].lk) }}</text>
          <text class="ver">{{ $t('wikiDetailIn.t101', [entry.updated]) }}</text>
        </view>
        <text class="title" role="heading" aria-level="1">{{ entry.title }}</text>
        <text class="one">{{ entry.one_liner }}</text>
        <!-- 首屏就得说清定位。免责只放页底等于装饰：用户在最强指令那一屏看不到它 -->
        <view class="head-note">
          <text>{{$t('wikiDetail.t01')}}</text>
        </view>
      </view>

      <!-- 93 号：急症从对话/健康进来时，顶部直接给「现在做/不要做/红旗」卡 -->
      <AnswerCard v-if="urgentCards.length" :cards="urgentCards" />

      <!-- ============ 「查不到」的条目：先说清这不是答案 ============ -->
      <!-- 有些问题在权威机构那边确实没有页面。这里不编，把查过哪里、为什么没写说清楚。
           放在分级条之前，因为用户第一眼要看到的就是「这里没有答案」。 -->
      <view v-if="entry.gap" class="gap-note">
        <text class="gap-t">{{$t('wikiDetail.t02')}}</text>
        <text class="gap-b">{{$t('wikiDetail.t03')}}</text>
      </view>

      <!-- ============ 分级：第一屏必须看完就知道要不要紧 ============ -->
      <view v-if="entry.triage !== 'NA'" class="triage" :class="TRIAGE_META[entry.triage].tone">
        <view class="tri-left">
          <text class="tri-label">{{ $t(TRIAGE_META[entry.triage].lk) }}</text>
          <text class="tri-note">{{ $t(TRIAGE_META[entry.triage].nk) }}</text>
        </view>
        <text class="tri-code">{{ entry.triage }}</text>
      </view>

      <!-- ============ 红线：永不折叠，也不是弹窗 ============ -->
      <view v-if="entry.red_flags && entry.red_flags.length" class="flags">
        <!-- 行为条目没有红黄绿分级条，容易被当成「不用就医」。
             把这些里的就医信号单独点出来，比只靠色条可靠。
             gap 条目不一定讲行为（「猫瘦了」就不是），文案要分开。 -->
        <view v-if="entry.triage === 'NA'" class="na-note">
          <text v-if="entry.gap">{{$t('wikiDetail.t04')}}</text>
          <text v-else>{{$t('wikiDetail.t05')}}</text>
        </view>
        <view class="flags-head">
          <text class="flags-title">{{$t('wikiDetail.t06')}}</text>
          <text class="flags-en">{{ $t('eyebrow.redFlags') }}</text>
        </view>
        <view v-for="(f, i) in entry.red_flags" :key="i" class="flag">
          <text class="flag-dot"></text>
          <text class="flag-t">{{ f }}</text>
        </view>
      </view>

      <!-- ============ 正文分段 ============ -->
      <view class="body">
        <view
          v-for="(s, i) in entry.sections"
          :id="'sec-' + i"
          :key="i"
          class="sec"
        >
          <text class="sec-h" role="heading" aria-level="2">{{ s.h }}</text>
          <text v-if="s.body" class="sec-b">{{ s.body }}</text>
          <view v-if="s.bullets && s.bullets.length" class="sec-ul">
            <view v-for="(b, j) in s.bullets" :key="j" class="li">
              <text class="li-dot">·</text>
              <text class="li-t">{{ b }}</text>
            </view>
          </view>
        </view>
      </view>

      <!-- ============ 就诊准备：把「诊断」降级成「问对问题」 ============ -->
      <!-- 只给要就医的条目。给「踩奶」也显示"去医院问这几句"是模板滥用到荒谬 -->
      <view v-if="!entry.gap && isMedical" class="ask">
        <text class="ask-h">{{$t('wikiDetail.t07')}}</text>
        <view class="ask-ul">
          <view class="li"><text class="li-dot">·</text><text class="li-t">{{$t('wikiDetail.t08')}}</text></view>
          <view class="li"><text class="li-dot">·</text><text class="li-t">{{$t('wikiDetail.t09')}}</text></view>
          <view class="li"><text class="li-dot">·</text><text class="li-t">{{$t('wikiDetail.t10')}}</text></view>
        </view>
      </view>
      <!-- 非医疗条目换成"记下来"：真的能帮你更懂它，也不是废话 -->
      <view v-else-if="!entry.gap" class="ask">
        <text class="ask-h">{{$t('wikiDetail.t11')}}</text>
        <view class="ask-ul">
          <view class="li"><text class="li-dot">·</text><text class="li-t">{{$t('wikiDetail.t12')}}</text></view>
          <view class="li"><text class="li-dot">·</text><text class="li-t">{{$t('wikiDetail.t13')}}</text></view>
          <view class="li"><text class="li-dot">·</text><text class="li-t">{{$t('wikiDetail.t14')}}</text></view>
        </view>
      </view>

      <!-- ============ 记一笔：用户点「记个提醒」才建（L1/L2 都不自动） ============ -->
      <view v-if="todoDraft" class="memo-card">
        <view v-if="todoSaved" class="memo-done">
          <text class="memo-flag">{{$t('wikiDetail.t15')}}</text>
          <text class="memo-t">{{ todoDraft.title }}</text>
          <text class="memo-s">{{ $t('wikiDetailIn.t102', [todoDraft.timeText]) }}</text>
          <text class="memo-go" @tap="goReminders">{{ $t('wikiDetailIn.t108') }}</text>
        </view>
        <view v-else class="memo-ask">
          <view class="memo-info">
            <text class="memo-flag">{{ $t('wikiDetailIn.t106') }}</text>
            <text class="memo-t">{{ todoDraft.title }}</text>
            <text class="memo-s">{{ $t('wikiDetailIn.t103', [todoDraft.timeText]) }}</text>
          </view>
          <view class="memo-btn" @tap="addTodo"><text>{{ $t('wikiDetailIn.t107') }}</text></view>
        </view>
      </view>

      <!-- ============ 出处 ============ -->
      <!-- gap 条目没有出处，显示一个空框会像是页面坏了，直接不渲染 -->
      <view v-if="!entry.gap" class="src">
        <text class="src-h">{{$t('wikiDetail.t18')}}</text>
        <view v-for="(s, i) in entry.sources" :key="i" class="src-item" @tap="openSource(s.url)">
          <view class="src-main">
            <text class="src-org">{{ s.org || $t('wikiDetailIn.t01') }}</text>
            <text class="src-title">{{ s.title }}</text>
          </view>
          <text class="src-go">↗</text>
        </view>
        <text class="src-note">{{ $t('wikiDetailIn.t104', [entry.updated]) }}</text>
      </view>

      <text class="disc">{{ disclaimerFor(entry.triage) }}</text>
      <view class="pad"></view>
    </scroll-view>

    <!-- ============ 没找到 ============ -->
    <view v-else class="miss">
      <text class="miss-t">{{$t('wikiDetail.t19')}}</text>
      <view class="miss-btn" @tap="back">
        <text>{{$t('wikiDetail.t20')}}</text>
      </view>
    </view>

    <!-- ============ 吸底：长文才有，一键到「今天能做的」 ============ -->
    <view v-if="entry && actionIndex >= 0" class="dock">
      <view class="dock-btn" @tap="jumpAction">
        <text class="dock-t">{{$t('wikiDetail.t21')}}</text>
        <text class="dock-s">{{ $t('wikiDetailIn.t105', [entry.sections.length, actionIndex + 1]) }}</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { say } from '../../locale'
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import AnswerCard from '../../components/answer-card/answer-card.vue'
import { wikiCardsOf, v2Enabled } from '../../services/wiki2'
import type { AnswerCard as AnswerCardType } from '../../services/wiki2/types'
import {
  getEntry, openSource, TRIAGE_META, KIND_META, disclaimerFor,
  type Entry
} from '../../services/wiki'
import {
  draftFromEntry, createFromDraft, wikiTodoExists, type WikiTodoDraft
} from '../../services/wiki-todo'

const entry = ref<Entry | null>(null)
const urgentCards = ref<AnswerCardType[]>([])
const anchor = ref('')
const todoDraft = ref<WikiTodoDraft | null>(null)
const todoSaved = ref(false)

/** L1/L2 都只准备草稿：不自动建，用户点「记个提醒」才写进待办 */
async function prepareTodo(e: Entry) {
  const draft = draftFromEntry(e)
  if (!draft) return
  todoDraft.value = draft
  // 已经记过（同猫同词条还有未完成的一条）→ 直接显示已记下，不重复建也不误导
  todoSaved.value = wikiTodoExists(e.id)
}

async function addTodo() {
  if (!todoDraft.value || todoSaved.value) return
  const res = await createFromDraft(todoDraft.value)
  if (res === 'fail') { uni.showToast({ title: say('toast.t024'), icon: 'none' }); return }
  todoSaved.value = true
  uni.showToast({ title: res === 'exists' ? say('wikiDetailIn.t109') : say('toast.t044'), icon: 'none' })
}

function goReminders() {
  try {
    uni.switchTab({ url: '/pages/gallery/gallery', fail: () => { uni.navigateTo({ url: '/pages/gallery/gallery', fail: () => {} }) } })
  } catch { /* 忽略 */ }
}

/** L1/L2 才给「去医院问这几句」；NA/L3 给观察记录项 */
const isMedical = computed(() => {
  const t = entry.value?.triage
  return t === 'L1' || t === 'L2'
})

/** 「今天能做的」这一段的下标；只有真正的长文（5 段以上）才给吸底 */
const actionIndex = computed(() => {
  const e = entry.value
  if (!e) return -1
  if (e.sections.length < 5) return -1
  const i = e.sections.findIndex(s => /今天|现在该做|你能做/.test(s.h))
  return i
})

function jumpAction() {
  if (actionIndex.value < 0) return
  anchor.value = ''
  // 同值不触发滚动，先清空再设
  setTimeout(() => { anchor.value = 'sec-' + actionIndex.value }, 16)
}

function back() {
  uni.navigateBack({ fail: () => uni.switchTab({ url: '/pages/wiki/wiki' }) })
}

onLoad((opt: any) => {
  uni.setNavigationBarColor({ frontColor: '#000000', backgroundColor: '#f3eee4' })
  const id = opt && opt.id ? decodeURIComponent(String(opt.id)) : ''
  const cardId = opt && opt.card ? decodeURIComponent(String(opt.card)) : ''
  const from = opt && opt.from ? decodeURIComponent(String(opt.from)) : ''
  const e = getEntry(id)
  if (e) {
    entry.value = e
    uni.setNavigationBarTitle({ title: e.title })
    void prepareTodo(e)
  } else {
    uni.setNavigationBarTitle({ title: '百科' })
  }
  // 93 号：从对话急症/健康危险信号进来 → 顶部展示对应分诊卡
  if (id && v2Enabled() && (cardId || from === 'chat-urgent' || from === 'health-danger')) {
    wikiCardsOf(id).then(list => {
      urgentCards.value = cardId ? list.filter(c => c.id === cardId || c.id === 't_' + cardId) : list
    }).catch(() => { /* 卡片缺失：仍保留原词条详情 */ })
  }
})
</script>

<style scoped>

/* 可读性下限：tokens 里的 micro/caption 是 20/22rpx，在 400px 宽下只有 10–11px，
   低于正文以外文字的可读下限。这里只在百科两页内抬到 22/24rpx，
   不动全局 token —— 其他页面已有自己的排版节奏，一起改会撑破布局。 */
.page {
  --fs-micro: 22rpx;
  --fs-caption: 24rpx;
  height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--paper);
  overflow: hidden;
}
.content {
  flex: 1;
  height: 0;
  padding: 0 32rpx;
  box-sizing: border-box;
}

/* ================= 头 ================= */
.head {
  padding: 26rpx 0 20rpx;
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.kinds {
  display: flex;
  align-items: center;
  gap: 14rpx;
}
.kind {
  padding: 4rpx 14rpx;
  border-radius: var(--r-pill);
  background: var(--rust-soft);
  color: var(--rust);
  font: 600 var(--fs-micro)/1.4 var(--sans);
}
.ver {
  font: 400 var(--fs-micro)/1 var(--mono);
  color: rgba(33, 30, 26, .3);
}
.title {
  font: 600 var(--fs-title)/1.25 var(--serif);
  color: var(--ink);
}
.one {
  font: 400 var(--fs-body)/1.65 var(--sans);
  color: var(--muted);
}
.head-note {
  align-self: flex-start;
  padding: 5rpx 16rpx;
  border-radius: var(--r-pill);
  background: rgba(33, 30, 26, .05);
}
.head-note text {
  font: 400 var(--fs-micro)/1.4 var(--sans);
  color: rgba(33, 30, 26, .52);
  letter-spacing: .5rpx;
}

/* ================= 「查不到」的条目 ================= */
/* 这不是错误态，也不是空状态。用中性色，别做成红色警示——用户没做错事，
   这里只是如实告诉他：这个问题我们没有可靠答案。 */
.gap-note {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
  margin: 0 40rpx 26rpx;
  padding: 26rpx 28rpx;
  border-radius: var(--r-lg);
  background: rgba(33, 30, 26, .04);
  border-left: 6rpx dashed rgba(33, 30, 26, .28);
}
.gap-t {
  font: 600 var(--fs-body)/1.4 var(--sans);
  color: rgba(33, 30, 26, .78);
  letter-spacing: .3rpx;
}
.gap-b {
  font: 400 var(--fs-small)/1.75 var(--sans);
  color: rgba(33, 30, 26, .58);
}

/* ================= 分级 ================= */
.triage {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  padding: 20rpx 24rpx;
  border-radius: var(--r-card-in);
  margin-bottom: 8rpx;
}
.triage.red { background: rgba(164, 52, 31, .1); border-left: 6rpx solid #a4341f; }
.triage.amber { background: rgba(176, 122, 42, .12); border-left: 6rpx solid #b07a2a; }
.triage.green { background: rgba(90, 111, 71, .12); border-left: 6rpx solid #5a6f47; }
.tri-left {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.tri-label {
  font: 700 var(--fs-body)/1.2 var(--sans);
}
.triage.red .tri-label { color: #8c2c1a; }
.triage.amber .tri-label { color: #8a5f1c; }
.triage.green .tri-label { color: #4a5c3a; }
.tri-note {
  font: 400 var(--fs-caption)/1.3 var(--sans);
  color: var(--muted);
}
.tri-code {
  font: 700 var(--fs-card)/1 var(--mono);
  color: rgba(33, 30, 26, .16);
}

/* ================= 正文 ================= */
.body {
  padding-top: 12rpx;
}
.sec {
  padding: 22rpx 0;
  border-bottom: 2rpx solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.sec:last-child {
  border-bottom: none;
}
.sec-h {
  font: 600 var(--fs-sub)/1.3 var(--sans);
  color: var(--ink);
}
.sec-b {
  font: 400 var(--fs-body)/1.78 var(--sans);
  color: rgba(33, 30, 26, .82);
}
.sec-ul {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
}
.li {
  display: flex;
  gap: 12rpx;
  align-items: flex-start;
}
.li-dot {
  flex: none;
  color: var(--rust);
  font: 700 var(--fs-body)/1.6 var(--sans);
}
.li-t {
  flex: 1;
  font: 400 var(--fs-body)/1.7 var(--sans);
  color: rgba(33, 30, 26, .82);
}

/* ================= 红线 ================= */
.flags {
  margin: 26rpx 0 8rpx;
  padding: 24rpx;
  border-radius: var(--r-card-in);
  background: rgba(255, 255, 255, .5);
  border: 2rpx solid rgba(169, 80, 47, .42);
}
.flags-head {
  display: flex;
  align-items: baseline;
  gap: 14rpx;
  margin-bottom: 14rpx;
}
.na-note {
  padding: 10rpx 16rpx;
  margin-bottom: 16rpx;
  border-radius: 12rpx;
  background: rgba(176, 122, 42, .12);
}
.na-note text {
  font: 500 var(--fs-caption)/1.4 var(--sans);
  color: #8a5f1c;
}
.flags-title {
  font: 700 var(--fs-body)/1.2 var(--sans);
  color: var(--rust);
}
.flags-en {
  font: 400 var(--fs-micro)/1 var(--mono);
  letter-spacing: 2rpx;
  color: rgba(169, 80, 47, .45);
}
.flag {
  display: flex;
  gap: 14rpx;
  align-items: flex-start;
  padding: 8rpx 0;
}
.flag-dot {
  flex: none;
  width: 10rpx;
  height: 10rpx;
  border-radius: 50%;
  background: var(--rust);
  margin-top: 14rpx;
}
.flag-t {
  flex: 1;
  font: 500 var(--fs-body)/1.6 var(--sans);
  color: var(--ink);
}

/* ================= 就诊准备 ================= */
.ask {
  margin: 22rpx 0 8rpx;
  padding: 24rpx;
  border-radius: var(--r-card-in);
  background: rgba(33, 30, 26, .035);
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.ask-h {
  font: 600 var(--fs-body)/1.3 var(--sans);
  color: var(--ink);
}
.ask-ul {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
}

/* ================= 记一笔 ================= */
.memo-card {
  margin: 26rpx 0 8rpx;
  padding: 20rpx 24rpx;
  border-radius: var(--r-card-in);
  background: rgba(255,255,255,.66);
  border: 2rpx solid var(--line);
}
.memo-ask { display: flex; align-items: center; gap: 16rpx; }
.memo-info { flex: 1; display: flex; flex-direction: column; gap: 6rpx; }
.memo-flag { font: 600 max(24rpx, 11px)/1.3 var(--sans); color: var(--rust-deep); }
.memo-t { font: 500 max(27rpx, 12px)/1.4 var(--serif); color: var(--ink); }
.memo-s { font: 400 max(23rpx, 11px)/1.45 var(--sans); color: var(--faint); }
.memo-btn {
  flex: none; padding: 14rpx 28rpx; border-radius: 999rpx;
  background: var(--rust); color: var(--paper);
  font: 600 max(25rpx, 11px)/1 var(--serif);
}
.memo-done { display: flex; flex-direction: column; gap: 6rpx; }
.memo-done .memo-flag::before { content: '✓ '; }
.memo-go { align-self: flex-start; padding: 10rpx 0 2rpx; font: 600 max(23rpx, 11px)/1.2 var(--sans); color: var(--rust-deep); }

/* ================= 出处 ================= */
.src {
  margin: 26rpx 0 8rpx;
  padding: 22rpx 24rpx;
  border-radius: var(--r-card-in);
  border: 2rpx dashed rgba(33, 30, 26, .18);
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.src-h {
  font: 600 var(--fs-micro)/1 var(--mono);
  letter-spacing: 2rpx;
  color: var(--muted);
}
.src-item {
  display: flex;
  align-items: center;
  gap: 12rpx;
}
.src-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}
.src-org {
  font: 600 var(--fs-caption)/1.3 var(--sans);
  color: var(--rust);
}
.src-title {
  font: 400 var(--fs-caption)/1.4 var(--sans);
  color: var(--muted);
}
.src-go {
  flex: none;
  color: var(--rust);
  font-size: max(28rpx, 12px);
}
.src-note {
  font: 400 var(--fs-micro)/1.5 var(--sans);
  color: rgba(33, 30, 26, .38);
}

.disc {
  display: block;
  padding: 24rpx 0 0;
  text-align: center;
  font: 400 var(--fs-caption)/1.6 var(--sans);
  color: rgba(33, 30, 26, .45);
}
.pad {
  height: 180rpx;
}

/* ================= 吸底 ================= */
.dock {
  flex: none;
  padding: 14rpx 32rpx calc(14rpx + env(safe-area-inset-bottom));
  background: linear-gradient(to top, rgba(243, 238, 228, .98), rgba(243, 238, 228, .82));
  border-top: 2rpx solid var(--line);
}
.dock-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4rpx;
  padding: 14rpx;
  border-radius: var(--r-pill);
  background: var(--ink);
}
.dock-t {
  font: 600 var(--fs-body)/1.2 var(--sans);
  color: var(--paper);
}
.dock-s {
  font: 400 var(--fs-micro)/1.2 var(--mono);
  color: rgba(243, 238, 228, .6);
}

/* ================= 缺失 ================= */
.miss {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 24rpx;
}
.miss-t {
  font: 600 var(--fs-sub)/1.3 var(--sans);
  color: var(--muted);
}
.miss-btn {
  padding: 16rpx 40rpx;
  border-radius: var(--r-pill);
  background: var(--ink);
  color: var(--paper);
  font: 600 var(--fs-caption)/1 var(--sans);
}
</style>
