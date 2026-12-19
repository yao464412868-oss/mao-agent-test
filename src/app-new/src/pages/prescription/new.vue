<template>
  <view class="page" :style="kbStyle">
    <scroll-view scroll-y class="content" :show-scrollbar="false" :scroll-into-view="scrollTo" scroll-with-animation>
      <!-- 常驻免责：不可折叠，合规要求 -->
      <view v-if="draftOther" class="draft-bar">
        <text class="draft-t">{{ $t('rxIn.draftOtherCat', [draftOther.name]) }}</text>
        <text class="draft-x" @tap="useOtherDraft" role="button">{{ $t('rxIn.draftSwitch') }}</text>
      </view>
      <view v-if="draftRestored" class="draft-bar">
      <text class="draft-t">{{ $t('rxIn.draftRestored') }}</text>
      <text class="draft-x" @tap="discardDraft" role="button">{{ $t('rxIn.draftDiscard') }}</text>
    </view>
    <view class="disclaimer">
        <text class="dis-line">{{ source === 'photo' ? $t('rxIn.t01') : $t('rxIn.t02') }}{{ $t('rxIn.t106') }}</text>
      </view>

      <!-- 来源分级 -->
      <view class="card">
        <text class="card-h">{{$t('rx.t01')}}</text>
        <view class="src-switch">
          <view class="seg" :class="{ on: source === 'photo' }" @tap="source = 'photo'" role="radio" :aria-checked="source === 'photo'">
            <text>{{$t('rx.t02')}}</text>
          </view>
          <view class="seg" :class="{ on: source === 'text' }" @tap="source = 'text'" role="radio" :aria-checked="source === 'text'">
            <text>{{$t('rx.t03')}}</text>
          </view>
        </view>
        <text class="src-note">{{ sourceNote }}</text>

        <view v-if="source === 'photo'" class="photo-row">
          <view class="photo-btn" @tap="takePhoto">
            <text>{{ photoPath ? $t('rxIn.t03') : $t('rxIn.t04') }}</text>
          </view>
          <view v-if="photoPath" class="photo-thumb" @tap="previewPhoto">
            <image :src="photoPath" mode="aspectFill" class="photo-img" :aria-label="$t('a11y.rxPhoto')"></image>
          </view>
        </view>
        <!-- 拍完才是这条路真正的难点：图只是存证，文字还得用户自己去相册取。
             原来这里只有一句「点图可放大」，用户拍完就卡住了 —— 得自己想到
             "退出 App、翻相册、长按、提取文字"。现在直接给个按钮送过去。 -->
        <view v-if="photoPath" class="photo-next">
          <text class="photo-next-t">{{$t('rx.t04')}}</text>
          <view class="photo-next-btn" @tap="goGallery">
            <text>{{$t('rx.t05')}}</text>
            <text class="photo-next-arrow">›</text>
          </view>
          <text class="photo-next-h">{{$t('rx.t06')}}</text>
        </view>
      </view>

      <!-- 这张单子的出处：卡片列表上的标题就用这里填的东西。
           之前没有这三个输入框，visitDate 永远是空，
           每张卡片的标题都退化成「未写日期 · 用户自行录入 · 未经核验」，
           两张记录长得一模一样，用户根本分不出是哪一次。 -->
      <!-- 医院 / 医生 / 就诊日：默认收起。
           这三行常显要吃掉 130px，而它们全是"可选信息"——用户从医院回来
           最想先写的是"医生开了什么药、一天几次"，不是先填表头。
           收起来还能一眼看到填了什么，不填也不挡路。 -->
      <view class="card">
        <view class="card-fold" @tap="visitOpen = !visitOpen" role="button" :aria-expanded="visitOpen">
          <view class="cf-l">
            <text class="card-h">{{$t('rx.t07')}}</text>
            <text v-if="!visitOpen" class="cf-s" :class="{ empty: !visitSummary }">{{ visitSummary || $t('rx.t08') }}</text>
          </view>
          <view class="chev cf-caret" :class="{ on: visitOpen }" aria-hidden="true" />
        </view>
        <view v-if="visitOpen" class="cf-body">
          <view class="f-row">
            <text class="f-label">{{$t('rx.t09')}}</text>
            <input v-model="clinic" class="f-input" :placeholder="$t('rxIn.t12')" maxlength="24" />
          </view>
          <view class="f-row">
            <text class="f-label">{{$t('rx.t10')}}</text>
            <input v-model="doctor" class="f-input" :placeholder="$t('rxIn.t13')" maxlength="12" />
          </view>
          <view class="f-row">
            <text class="f-label">{{$t('rx.t11')}}</text>
            <view class="f-pick" @tap="openPick('visit')"><text>{{ visitDate || $t('rxIn.t05') }}</text><text class="f-pick-go">›</text></view>
          </view>
        </view>
      </view>

      <!-- 原文：逐字保留，不改写 -->
      <view class="card" id="rx-rawcard">
        <text class="card-h">{{$t('rx.t12')}}</text>
        <textarea
          v-model="rawText" class="raw-input" maxlength="800"
          :placeholder="tt('rxIn.t21')"
          placeholder-style="color:rgba(33,30,26,.55)"
          @focus="onRawFocus"
        ></textarea>
        <view class="paste-row" id="rx-paste">
          <view class="paste-btn" @tap="splitTyped">{{ $t('rxIn.t14') }}</view>
          <view class="paste-btn ghost" @tap="pasteAndExtract">{{ $t('rxIn.t15') }}</view>
        </view>
        <!-- 我们做不到自动 OCR（原生壳限制），那就把"手动取字"这条路讲清楚。
             原来只有 placeholder 里一句"用手机提取文字"，用户不知道点哪。 -->
        <view class="howto">
          <text class="howto-line">{{$t('rx.t13')}}</text>
          <text class="howto-line">{{$t('rx.t14')}}</text>
        </view>
        <text class="paste-tip">{{$t('rx.t15')}}</text>
        <text class="field-note">{{$t('rx.t16')}}</text>
      </view>

      <!-- 结构化条目：手填 + 逐条确认 -->
      <view class="card">
        <view class="card-head">
          <text class="card-h">{{$t('rx.t17')}}</text>
          <text class="card-sub">{{$t('rx.t18')}}</text>
        </view>

        <view v-for="(it, i) in items" :key="it.key" class="item" :class="{ open: it.open, ok: it.confirmed }" :id="'item-' + i">
          <!-- 折叠态：一条一行。原来一条药占 7 行 ≈300px，6 条要滑 4 屏，
               拆条省下的时间全被核对界面吃回去了。 -->
          <view class="item-line" @tap="it.open = !it.open" :aria-expanded="it.open">
            <view class="ck" :class="{ done: it.confirmed }" @tap.stop="toggleConfirm(it)" role="checkbox" :aria-checked="it.confirmed" :aria-label="$t('a11y.confirmItem')"></view>
            <view class="line-main">
              <text class="line-title">{{ lineTitle(it) }}</text>
              <text v-if="lineMeta(it)" class="line-meta">{{ lineMeta(it) }}</text>
              <!-- 自动确认的条目带来源：让"凭什么帮我排了提醒"有出处 -->
              <view v-if="lineAsk(it) || (it.autoFrom && it.confirmed)" class="line-flags">
                <text v-if="it.autoFrom && it.confirmed" class="line-auto">{{ $t('rxIn.autoFrom', [it.autoFrom]) }}</text>
                <!-- 没核对的不说"待核对"，直接问缺的那一格，点一下就展开并跳到频次/日期 -->
                <text v-if="lineAsk(it)" class="line-ask" @tap.stop="askTap(it, i)">{{ lineAsk(it) }}</text>
              </view>
            </view>
            <text class="line-kind" :class="{ warn: !!(it.low && it.low.length) }">{{ $t(RX_KIND_META[it.kind].label) }}</text>
            <text class="line-del" @tap.stop="removeItem(i)" role="button" :aria-label="$t('a11y.deleteItem')">×</text>
            <view class="chev line-caret" :class="{ on: it.open }" aria-hidden="true" />
          </view>

          <view v-if="it.open" class="item-body">
            <view class="kind-tabs">
              <view
                v-for="k in kinds" :key="k.id"
                class="kind" :class="{ on: it.kind === k.id }"
                @tap="it.kind = k.id"
                role="radio" :aria-checked="it.kind === k.id"
              ><text>{{ $t(k.label) }}</text></view>
            </view>

            <!-- 数字字段：受限输入，不做自由文本 -->
            <block v-if="it.kind === 'medicine'">
              <view class="f-row">
                <text class="f-label">{{$t('rx.t19')}}</text>
                <input v-model="it.drug" class="f-input" :placeholder="$t('rxIn.t16')" maxlength="40" @input="clearLow(it, 'drug')" />
              </view>
              <view class="f-row">
                <text class="f-label">{{$t('rx.t20')}}</text>
                <view class="f-pick" @tap="openPick('dose', i)"><text>{{ it.dose || $t('rxIn.t06') }}</text><text class="f-pick-go">›</text></view>
              </view>
              <view class="f-row">
                <text class="f-label">{{$t('rx.t21')}}</text>
                <view class="f-pick" @tap="openPick('freq', i)"><text>{{ it.freq || $t('rxIn.t07') }}</text><text class="f-pick-go">›</text></view>
              </view>
              <view class="f-row">
                <text class="f-label">{{$t('rx.t22')}}</text>
                <input v-model="it.daysText" class="f-input" type="number" placeholder="7" maxlength="3" />
              </view>
              <!-- 开始时间：不加这两个 picker 的话，medicine 条目永远没有 dueAt，
                   buildReminders 里 `kind==='medicine' && it.dueAt` 永远不成立 ——
                   用药提醒一条都排不出来，用户以为记了就会响。
                   不选就明确不提醒，不替用户猜时间。 -->
              <view class="f-row">
                <text class="f-label">{{$t('rx.t23')}}</text>
                <view class="f-pick" @tap="openPick('startDate', i)"><text>{{ it.dateText || $t('rxIn.t08') }}</text><text class="f-pick-go">›</text></view>
                <view class="f-pick pick-t" @tap="openPick('startTime', i)"><text>{{ it.timeText || '09:00' }}</text><text class="f-pick-go">›</text></view>
              </view>
            </block>

            <block v-else-if="it.kind === 'recheck'">
              <view class="f-row">
                <text class="f-label">{{$t('rx.t24')}}</text>
                <view class="f-pick" @tap="openPick('startDate', i)"><text>{{ it.dateText || $t('rxIn.t09') }}</text><text class="f-pick-go">›</text></view>
              </view>
              <view class="f-row">
                <text class="f-label">{{$t('rx.t25')}}</text>
                <view class="f-pick" @tap="openPick('startTime', i)"><text>{{ it.timeText || '09:00' }}</text><text class="f-pick-go">›</text></view>
              </view>
            </block>

            <!-- 用药 / 复诊：结构化字段之外，把"原文那一行"留在眼前（只读）。
                 原来这里只有 v-else 分支，一切到「用药」原文框就消失了，
                 用户以为抄的字被吃掉（数据其实还在 it.text 里）。 -->
            <view v-if="it.kind === 'medicine' || it.kind === 'recheck'" class="f-row f-ref">
              <text class="f-label">{{$t('rxIn.t28')}}</text>
              <text class="f-ref-t">{{ it.text || '—' }}</text>
            </view>

            <view v-else class="f-row">
              <text class="f-label">{{$t('rx.t26')}}</text>
              <input v-model="it.text" class="f-input" :placeholder="kindHint(it.kind)" maxlength="120" />
            </view>

            <!-- 逐条确认：折叠行左侧的方框也能勾，这里保留文字版讲清楚 -->
            <view class="confirm-row" :class="{ done: it.confirmed }" @tap="toggleConfirm(it)" role="checkbox" :aria-checked="it.confirmed">
              <view class="ck" aria-hidden="true"></view>
              <text>{{ it.confirmed ? $t('rxIn.t10') : $t('rxIn.t11') }}</text>
            </view>
          </view>
        </view>

        <!-- 批量确认：对着单子扫一眼没问题，点一次就够，不用勾 6 次。
             刻意不叫"自动确认"——医疗内容不该由系统替用户点头。 -->
        <view v-if="unconfirmedCount >= 2" class="batch-row">
          <text class="batch-hint">{{ $t('rxIn.t101', [unconfirmedCount]) }}</text>
          <view class="batch-btn" @tap="confirmAll"><text>{{$t('rx.t27')}}</text></view>
        </view>

        <view class="add-item" @tap="addItem">{{ $t('rxIn.t17') }}</view>
      </view>

      <view class="bottom-note">
        {{ $t('rxIn.t18') }}
      </view>
      <!-- 保存条跟着表单走（不再固定在屏幕底部）：200% 字号下固定条自身高 ~180dp，
           首屏会把「医生写的是什么」输入框遮掉一半（复验 major）。放在表单末尾
           就不再遮挡任何输入项，滚到底点保存。 -->
      <view class="dock">
        <text v-if="dockHint" class="dock-hint">{{ dockHint }}</text>
        <view class="dock-btn" :class="{ off: !canSave }" @tap="save" role="button" :aria-disabled="!canSave">
          <text>{{ dockLabel }}</text>
        </view>
      </view>
    </scroll-view>

    <!-- 自绘滚轮：替掉全部的 <picker>（H5 下会退化成系统控件，样式和语言都不受控） -->
    <WheelPicker
      :visible="pick.open"
      :type="pick.type"
      :title="pick.title"
      :items="pick.items"
      :value="pick.value"
      @cancel="pick.open = false"
      @confirm="onPicked"
    />
    <!-- 剂量"按原文填写"用的输入弹窗（滚轮只列了 ml/片，mg 写不进去） -->
    <AppDialog ref="dlg" />
  </view>
</template>

<script setup lang="ts">
import { say, t as tt } from '../../locale'
import { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import WheelPicker from '../../components/wheel-picker/wheel-picker.vue'
import AppDialog from '../../components/app-dialog/app-dialog.vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import { capturePhoto, addMoment, listMoments, resolveThumb, openSystemGallery } from '../../services/moments'
import {
  RX_KIND_META, createPrescription, getPrescription, updatePrescription,
  perDayOfFreq, timesForPerDay,
  replaceItems, clearRemindersOf, buildReminders, storageWriteFailed,
  RX_FOCUS_KEY,
  type RxKind, type RxItem, type Prescription
} from '../../services/prescription'
import { activePetId, setActivePet, listPets } from '../../services/store'
import { extractPrescriptionText } from '../../services/rx-extract'
import { listEvents } from '../../services/health-event'

type FormItem = {
  key: string
  /** 编辑模式下这条的原始 id；新加的为空 */
  originId?: string
  kind: RxKind
  text: string
  drug: string
  dose: string
  freq: string
  daysText: string
  dateText: string
  timeText: string
  confirmed: boolean
  /** 折叠态：哪些字段是"猜的"，需要用户看一眼（字段名：drug/dose/freq/days） */
  low?: string[]
  /** 自动确认时命中的原文片段（bid / 一天 2 次…）；手填的为空 */
  autoFrom?: string
  /** 观察类医嘱要盯的项目；编辑旧卡时保留 */
  watchItems?: string[]
  /** 观察期起始日（0 点）；新增时不填，保存时取当天 */
  watchFrom?: number
  /** 是否展开详细字段 */
  open?: boolean
}

const kinds = Object.entries(RX_KIND_META).map(([id, m]) => ({ id: id as RxKind, label: m.label }))  // label 是语言键，模板里 $t 一次
const DOSE_STEPS = ['0.25 ml', '0.5 ml', '1 ml', '2 ml', '半片', '1 片']
/* ⚠️ 这两个数组是**存储值**，不是文案：perDayOfFreq() 靠「每天 2 次」这个中文字面量解析，
   FREQ 也会原样写进卡片字段。不要为了繁体把它们换成 i18n 键，否则老数据对不上。 */
const FREQ = ['每天 1 次', '每天 2 次', '每天 3 次']

/* 本地日期/时间格式化。原来用 toISOString() 取日期：
   UTC+8 下早上 8 点前的时刻会被算成前一天，回填后日期错一天，
   二次编辑还会因为日期对不上被误判成「内容改过」而退回待核对。 */
function pad2(n: number): string { return n < 10 ? '0' + n : String(n) }
function ymd(ts: number): string {
  const d = new Date(ts)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}
function hm(ts: number): string {
  const d = new Date(ts)
  return pad2(d.getHours()) + ':' + pad2(d.getMinutes())
}

const editingId = ref('')
const source = ref<'photo' | 'text'>('photo')
const sourceNote = computed(() => (source.value === 'photo'
  ? tt('rxIn.t19')
  : tt('rxIn.t20')))
const clinic = ref('')
const doctor = ref('')
const visitDate = ref('')
/** 表头折叠：默认收起，填过东西也收起（摘要里看得见，要用再点开） */
const visitOpen = ref(false)
/** 折叠态那一行摘要：只拼实际填了的，空着就交给占位文案 */
const visitSummary = computed(() =>
  [clinic.value.trim(), doctor.value.trim(), visitDate.value].filter(Boolean).join(' · ')
)
/** 从「就诊记录」发起时带的来源事件 id；手填进入时为空 */
const vetEventId = ref('')
const photoPath = ref('')
/** 原图存进 moments 库后拿到的 id；卡片只记这个 id，不存 base64 */
const photoMomentId = ref('')
const rawText = ref('')
const items = ref<FormItem[]>([])

/* ===== 键盘让位 + 吸底条真实高度 =====
 * 200% 字号下 .dock（提示行折两行 + 大按钮）能涨到 ~220px，软键盘再占掉半屏。
 * ① 键盘：拿 visualViewport 与 innerHeight 的差值（与对话页同一套）垫到 .page 的
 *    padding-bottom：视口没被系统自己缩小时（部分机型 adjustResize 不生效），
 *    dock 也能顶到键盘上沿；视口已缩小时差值为 0，不会重复垫。
 * ② 吸底条高度实测进 --dock-h：滚到底的预留高度跟着它走，不再写死 260rpx 猜。 */
const kbPx = ref(0)
const kbStyle = computed(() => (kbPx.value > 0 ? `padding-bottom:${kbPx.value}px` : ''))
let vvSync: any = null
let dockRO: any = null
function syncDockH() {
  try {
    const dock = document.querySelector('.dock') as HTMLElement | null
    const page = document.querySelector('.page') as HTMLElement | null
    if (!dock || !page) return
    const h = Math.ceil(dock.getBoundingClientRect().height)
    if (h > 0) page.style.setProperty('--dock-h', h + 'px')
  } catch { /* 量不到就按 CSS 里的默认值，不影响使用 */ }
}
onMounted(() => {
  nextTick(() => {
    syncDockH()
    try {
      const dock = document.querySelector('.dock') as HTMLElement | null
      if (dock && typeof ResizeObserver !== 'undefined') {
        dockRO = new ResizeObserver(() => syncDockH())
        dockRO.observe(dock)
      }
    } catch { /* 忽略 */ }
  })
  // #ifdef H5 || APP-PLUS
  const vv: any = (window as any).visualViewport
  if (vv) {
    vvSync = () => {
      const diff = Math.round(window.innerHeight - vv.height)
      kbPx.value = diff > 120 ? diff : 0
    }
    vv.addEventListener('resize', vvSync)
    vv.addEventListener('scroll', vvSync)
  }
  // #endif
})
onUnmounted(() => {
  try { dockRO?.disconnect() } catch { /* 忽略 */ }
  const vv: any = (window as any).visualViewport
  if (vv && vvSync) {
    vv.removeEventListener('resize', vvSync)
    vv.removeEventListener('scroll', vvSync)
  }
})

/* ===== 草稿自动保存 =====
   这个页面要手打一整张处方，返回键一按就全没了（实测：输入后返回两次，
   直接回到日程页，没有任何确认）。H5 里拦不住系统返回键（onBackPress 不生效），
   所以不拦，改成"丢不了"：有内容就每 800ms 存草稿，下次进来自动恢复。 */
/**
 * 这张单子属于哪只猫 —— **在 onLoad 时锁定**，之后切猫不影响。
 * 以前归属取"点保存那一刻"的 activePetId()：写到一半切去看另一只猫，
 * 回来继续写，单子就落到新猫名下（实测过，医生会拿到错猫的病历）。
 */
const formPetId = ref(activePetId() || '')
/** 草稿属于别的猫时，这里存下那只猫，用于提示"切过去继续" */
const draftOther = ref<{ petId: string; name: string } | null>(null)

function petNameOf(id: string): string {
  try { return (listPets().find(p => p.id === id) || null)?.name || '' } catch { return '' }
}

/**
 * 草稿**按猫各存一份**。
 * 共用一个键时踩过两次坑：①A 猫的草稿在 B 猫的录入页被恢复，保存就记错猫；
 * ②进页面时 addItem() 触发监听、空表单把 B 猫的草稿清掉。
 * 分键之后互不相干，切猫也不会互相覆盖。
 */
const DRAFT_KEY_LEGACY = 'cat_rx_draft_v1'
function draftKey(): string {
  return formPetId.value ? 'cat_rx_draft_v2_' + formPetId.value : DRAFT_KEY_LEGACY
}
const DRAFT_TTL = 3 * 86400000   // 三天没回来就丢掉，免得半年前的草稿诈尸
const draftRestored = ref(false)
let draftTimer: ReturnType<typeof setTimeout> | null = null
/** 本页保存成功后置 true：草稿 watcher 不再写回。
    否则保存后还点「全部对上了」改了 items → 又排一次 saveDraft →
    下次进记医嘱恢复成新草稿 → 重复保存出第二张一样的医嘱卡（iOS 复验实测）。 */
let draftLocked = false
/** 存好后回日程的定时器（可被交互取消/改期） */
let leaveTimer: ReturnType<typeof setTimeout> | null = null
function leaveToGallery(ms: number) {
  if (leaveTimer) clearTimeout(leaveTimer)
  leaveTimer = setTimeout(() => {
    leaveTimer = null
    uni.switchTab({
      url: '/pages/gallery/gallery',
      fail: () => { uni.navigateBack() }
    })
  }, ms)
}
onUnload(() => { if (leaveTimer) { clearTimeout(leaveTimer); leaveTimer = null } })
/** 本页刚保存出的单 id：保存后用户还能在残留界面上点「全部对上了」/逐条确认，
    这时必须立刻落盘（replaceItems + 重建提醒），不能只改本地状态。 */
const savedRxIds = ref<string[]>([])   // 拆频次可能一存多张卡，逐张落确认

function draftHasContent(): boolean {
  return !!(rawText.value.trim() || clinic.value.trim() || doctor.value.trim()
    || items.value.some(it => !!(it.text.trim() || it.drug.trim() || it.daysText.trim() || it.dateText)))
}

function clearDraft() {
  // 先把还在排队的那次自动存草稿取消掉：只删 key 不撤定时器的话，
  // 保存后 800ms 它又把刚存完的这张单写回草稿，下次打开新表单又被恢复出来
  // （真机实测：已保存的草稿清不掉，还弹「别的猫还有草稿」挡住录入）。
  if (draftTimer) { clearTimeout(draftTimer); draftTimer = null }
  try { uni.removeStorageSync(draftKey()) } catch { /* 隐私模式 */ }
}

function saveDraft() {
  try {
    uni.setStorageSync(draftKey(), JSON.stringify({
      v: 2, savedAt: Date.now(), petId: formPetId.value,
      rawText: rawText.value, clinic: clinic.value, doctor: doctor.value,
      visitDate: visitDate.value, photoMomentId: photoMomentId.value, source: source.value,
      items: items.value.map(it => ({ ...it }))
    }))
  } catch { /* 写不进就算了，不能因为草稿把主流程搞挂 */ }
}

/** 只给"新建"用：编辑已有卡片时草稿会和盘上的数据打架 */
function restoreDraft(): boolean {
  try {
    let raw = uni.getStorageSync(draftKey())
    if (!raw) {
      // 兼容旧版全局草稿：只有它属于本猫（或没写 petId）时才接管，然后删掉旧键
      const legacy = uni.getStorageSync(DRAFT_KEY_LEGACY)
      if (legacy) {
        try {
          const ld = JSON.parse(legacy)
          if (!ld || !ld.petId || ld.petId === formPetId.value) {
            raw = legacy
            uni.removeStorageSync(DRAFT_KEY_LEGACY)
          }
        } catch { /* 坏数据忽略 */ }
      }
    }
    if (!raw) return false
    const d = JSON.parse(raw)
    if (!d || (d.v !== 1 && d.v !== 2)) return false
    if (!d.savedAt || Date.now() - d.savedAt > DRAFT_TTL) { clearDraft(); return false }
    // 分键之后这里只需要"提示"：别的猫还有没写完的草稿
    markOtherDraft()
    rawText.value = d.rawText || ''
    clinic.value = d.clinic || ''
    doctor.value = d.doctor || ''
    visitDate.value = d.visitDate || ''
    photoMomentId.value = d.photoMomentId || ''
    if (Array.isArray(d.items) && d.items.length) items.value = d.items
    draftRestored.value = true
    return true
  } catch { return false }
}

/** 扫一遍别的猫有没有未完成的草稿，有就在顶部提示一句（不打断当前编辑） */
function markOtherDraft() {
  draftOther.value = null
  try {
    for (const pet of listPets()) {
      if (!pet || !pet.id || pet.id === formPetId.value) continue
      const raw = uni.getStorageSync('cat_rx_draft_v2_' + pet.id)
      if (!raw) continue
      const d = JSON.parse(raw)
      if (!d || !d.savedAt || Date.now() - d.savedAt > DRAFT_TTL) {
        uni.removeStorageSync('cat_rx_draft_v2_' + pet.id)
        continue
      }
      draftOther.value = { petId: pet.id, name: pet.name || tt('rxIn.anotherCat') }
      return
    }
  } catch { /* 读不到就不提示 */ }
}

/** 用户点"切过去"：把当前猫切到草稿那只，再恢复 */
function useOtherDraft() {
  const d = draftOther.value
  if (!d) return
  try { setActivePet(d.petId) } catch { return }
  formPetId.value = d.petId
  draftOther.value = null
  draftRestored.value = restoreDraft()
}

function discardDraft() {
  clearDraft()
  draftRestored.value = false
  rawText.value = ''
  clinic.value = ''
  doctor.value = ''
  visitDate.value = ''
  photoMomentId.value = ''
  items.value = []
  addItem()
}
/** 拆条后滚到第一条：底部写着"6 条待核对"而屏幕上看不见任何条目，最容易被当成没拆出来 */
const scrollTo = ref('')

/** 键盘弹起后把原文卡（含「按原文自动拆条/粘贴」）滚到视口顶部：
    200% 字号下按钮在输入框下方两行，键盘整个盖住它们，盲点还会点到键盘改到原文（复验 major）。 */
function onRawFocus() {
  const go = () => {
    scrollTo.value = ''
    nextTick(() => { scrollTo.value = 'rx-rawcard' })
  }
  setTimeout(go, 360)
  setTimeout(go, 720)
}

function newItem(): FormItem {
  return {
    key: 'i_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    kind: 'medicine', text: '', drug: '', dose: '', freq: '',
    daysText: '', dateText: '', timeText: '', confirmed: false
  }
}
function addItem() { items.value.push(newItem()) }
function removeItem(i: number) { items.value.splice(i, 1) }
function kindHint(k: RxKind) { return tt(RX_KIND_META[k].hint) }
function toggleConfirm(it: FormItem) {
  // 用药条目缺频次不能确认：否则「已核对」却按默认 09:00 每天一次静默排提醒（复验 major）
  if (!it.confirmed && it.kind === 'medicine' && !String(it.freq || '').trim()) {
    it.open = true
    uni.showToast({ title: tt('rxIn.askFreq'), icon: 'none' })
    return
  }
  it.confirmed = !it.confirmed
  /* 自己点了核对，就别再挂着「缺这格」的琥珀色 —— 用户会以为自己漏了什么。
     只留「药名是猜的」这一条：它核对完仍然成立，改两个字就准确了。 */
  if (it.confirmed) it.low = (it.low || []).filter(x => x === 'drug')
  void persistConfirmIfSaved()
  if (savedRxIds.value.length && pendingCount.value === 0) {
    try { uni.setStorageSync(RX_FOCUS_KEY, savedRxIds.value[0]) } catch { /* 忽略 */ }
    leaveToGallery(1000)
  }
}

/* ===== 改动留痕 =====
   旧的 updateItem() 里有一句「改动已确认的字段 → 退回未确认」，
   但二次编辑走的是 replaceItems（整块替换），把这个保护绕过去了：
   用户把剂量从 0.5ml 改成 2ml，勾还留着，保存后卡片照样写「已核对」。
   这里在回填时存一份内容快照，保存时逐条比对，变了就强制退回待核对。 */
const originSnap = ref<Record<string, string>>({})
function itemSig(it: FormItem): string {
  return [it.kind, it.text, it.drug, it.dose, it.freq, it.daysText, it.dateText, it.timeText].join('|')
}
function wasEdited(it: FormItem): boolean {
  if (!it.originId) return false
  const snap = originSnap.value[it.originId]
  return !!snap && snap !== itemSig(it)
}

/** 页面内输入/确认弹窗（剂量按原文填写用） */
const dlg = ref<InstanceType<typeof AppDialog> | null>(null)

/* ===== 自绘滚轮：一个状态机管 7 个入口 ===== */
type PickKind = 'visit' | 'startDate' | 'startTime' | 'dose' | 'freq'
const pick = reactive({
  open: false,
  kind: 'visit' as PickKind,
  /** 针对第几条（visit 用不到） */
  row: 0,
  title: '',
  type: 'date' as 'date' | 'time' | 'range',
  value: '',
  items: [] as string[]
})

function openPick(kind: PickKind, row = 0) {
  const it = items.value[row]
  pick.kind = kind
  pick.row = row
  pick.items = []
  if (kind === 'visit') {
    pick.title = tt('rxIn.pickVisit'); pick.type = 'date'; pick.value = visitDate.value
  } else if (kind === 'startDate') {
    pick.title = it?.kind === 'recheck' ? tt('rxIn.pickRecheck') : tt('rxIn.pickStart')
    pick.type = 'date'; pick.value = it?.dateText || ''
  } else if (kind === 'startTime') {
    pick.title = tt('rxIn.pickTime'); pick.type = 'time'; pick.value = it?.timeText || '09:00'
  } else if (kind === 'dose') {
    /* 滚轮只有 ml / 片，医嘱里写的 50 mg 根本录不进去（第 16 轮 iOS 复验 major）。
       末尾加一项「按原文填写…」，点它弹输入框，原文剂量原样保留。 */
    pick.title = tt('rxIn.pickDose'); pick.type = 'range'; pick.items = DOSE_STEPS.concat([tt('rxIn.doseCustom')]); pick.value = it?.dose || ''
  } else {
    pick.title = tt('rxIn.pickFreq'); pick.type = 'range'; pick.items = FREQ; pick.value = it?.freq || ''
  }
  pick.open = true
}

async function onPicked(v: string) {
  pick.open = false
  const it = items.value[pick.row]
  if (pick.kind === 'visit') { visitDate.value = v; return }
  if (!it) return
  if (pick.kind === 'startDate') it.dateText = v
  else if (pick.kind === 'startTime') it.timeText = v
  else if (pick.kind === 'dose') {
    if (v === tt('rxIn.doseCustom')) {
      const input = await dlg.value?.prompt({
        en: tt('rxIn.pickDose'),
        title: tt('rxIn.pickDose'),
        value: it.dose || '',
        placeholder: tt('rxIn.doseCustomPh'),
        confirmText: tt('common.save'),
        cancelText: tt('common.cancel')
      })
      const s = input == null ? '' : String(input).trim()
      if (!s) return
      it.dose = s
    } else it.dose = v
  }
  else it.freq = v
  /* 补上了这一格，"缺的"就不再成立。
     不清的话：选了「每天 2 次」，追问「一天几次？」还挂在那儿，琥珀徽标也不退 ——
     用户会以为自己白点了（实测踩到）。 */
  if (pick.kind === 'dose' || pick.kind === 'freq') clearLow(it, pick.kind)
}

/** 某一格补上值/被改过 → 把它从"待你确认"名单里摘掉 */
function clearLow(it: FormItem, field: string) {
  if (!it.low || !it.low.length) return
  it.low = it.low.filter(x => x !== field)
}

/**
 * 保存门槛放开了：原来必须「至少一条且全部核对」，导致只记一张资料卡
 * （比如"下周复查，别忘了带疫苗本"）会被卡死。
 * 现在只要写了点东西就能存 —— 未核对的条目不生成提醒，底线仍在。
 */
const hasPhoto = computed(() => !!photoPath.value || !!photoMomentId.value)
/** 进页面就会自动带一条空条目，它不能算"写了东西" */
function isItemFilled(it: FormItem): boolean {
  return !!(it.text.trim() || it.drug.trim() || it.daysText.trim() || it.dateText)
}
const filledItems = computed(() => items.value.filter(isItemFilled))

/** 折叠行标题：一眼看出这条是什么 */
function lineTitle(it: FormItem): string {
  // 药名没填但原文在 → 先显示原文：直接写"（还没填药名）"会让人以为抄的字没了
  if (it.kind === 'medicine') {
    if (it.drug) return it.drug
    const raw = String(it.text || '').trim()
    return raw ? (raw.length > 18 ? raw.slice(0, 18) + '…' : raw) : tt('rxIn.noDrugName')
  }
  // 「复诊」这个词本来就在提醒分类里，复用同一份文案，不另造一个
  if (it.kind === 'recheck') return tt('remCat.visit')
  const t = String(it.text || '').trim()
  return t.length > 18 ? t.slice(0, 18) + '…' : (t || tt('rxIn.emptyItem'))
}

/** 折叠行副标题：剂量 · 频次 · N 天 · 开始时间 */
function lineMeta(it: FormItem): string {
  const parts: string[] = []
  if (it.kind === 'medicine') {
    if (it.dose) parts.push(it.dose)
    if (it.freq) parts.push(it.freq)
    if (it.daysText) parts.push(tt('rxIn.nDays', [it.daysText]))
    if (it.dateText) parts.push(it.dateText + (it.timeText ? ' ' + it.timeText : ''))
  } else if (it.kind === 'recheck') {
    if (it.dateText) parts.push(it.dateText)
    if (it.timeText) parts.push(it.timeText)
  }
  return parts.join(' · ')
}

/**
 * 自动确认的条目要能说清"凭什么"：把命中的原文片段做成可展示的来源。
 * 英文缩写统一大写（bid → BID），中文短语原样保留（去空格、限 10 字）。
 */
function freqSource(raw?: string, value?: string): string {
  const r = String(raw || '').trim()
  if (!r) return String(value || '')
  if (/^(qd|bid|tid|qid|qod|prn)$/i.test(r)) return r.toUpperCase()
  const s = r.replace(/\s+/g, '')
  return s.length > 10 ? s.slice(0, 10) : s
}

/**
 * 低置信不要只说「待核对」，要**问一句具体的**。
 *
 * 原来未确认行只有一个琥珀色标签，用户不知道系统到底缺什么、要补哪一格。
 * 这里按缺什么给一句能直接点的话；点一下直接展开并跳到那一格。
 */
function lineAsk(it: FormItem): string {
  if (!isItemFilled(it)) return ''
  const low = it.low || []
  if (it.kind === 'medicine') {
    if (!it.confirmed) {
      if (!it.freq) return tt('rxIn.askFreq')
      if (low.includes('drug')) return tt('rxIn.askDrug')
      if (!it.dose) return tt('rxIn.askDose')
      return ''
    }
    // 已自动确认的条目不再追问，但"药名是猜的"这一句要留着 ——
    // 否则一条 `Amoxicillin 50mg bid` 会被整条标成「自动」，用户根本不知道药名要改
    if (it.autoFrom && low.includes('drug')) return tt('rxIn.askDrug')
    return ''
  }
  if (!it.confirmed && it.kind === 'recheck' && !it.dateText) return tt('rxIn.askDate')
  return ''
}

/** 点那句追问：展开这一条，并直接打开对应选择器 */
function askTap(it: FormItem, i: number) {
  it.open = true
  if (it.kind === 'medicine' && (!it.freq || (it.low || []).includes('freq'))) {
    openPick('freq', i)
    return
  }
  if (it.kind === 'recheck' && !it.dateText) openPick('startDate', i)
}

/** 还没核对的条数 —— 批量确认按钮用 */
const unconfirmedCount = computed(() =>
  items.value.filter(i => isItemFilled(i) && !i.confirmed).length
)

/**
 * 全部对上了。刻意不叫"自动确认"：
 * 医疗内容不该由系统替用户点头，但用户对着单子扫一眼没问题时，
 * 让他点一次就够 —— 不用勾 6 次。
 */
function confirmAll() {
  // 缺频次的用药条目不跟着「全部对上了」一起确认（要先把「一天几次？」填了）
  items.value.forEach(i => {
    if (!isItemFilled(i)) return
    if (i.kind === 'medicine' && !String(i.freq || '').trim()) return
    i.confirmed = true
  })
  uni.showToast({ title: say('toast.t101'), icon: 'none' })
  void persistConfirmIfSaved()
  // 已存好的单：全部核对完 → 马上回日程看卡片（待办/提醒已随持久化重建）
  if (savedRxIds.value.length && pendingCount.value === 0) {
    try { uni.setStorageSync(RX_FOCUS_KEY, savedRxIds.value[0]) } catch { /* 忽略 */ }
    leaveToGallery(1000)
  }
}

/**
 * 保存成功后还停在页面上（1.2–1.9 秒的跳转等待）时，用户可能点「全部对上了」或勾选。
 * 这些改动原来只改内存 → 跳回日程卡片还是「待你核对」，待办一条不生成（iOS 复验 major）。
 * 已保存的步行：整体替换条目（confirmedAt 由 replaceItems 维护）→ 清旧提醒 → 重建。
 */
/**
 * 保存时按「每天次数」分组：频次不同的药各成一张卡；复查/观察等非药物条目跟第一组。
 * 只有一种频次时就是原样一张。
 */
function splitByFreq(all: RxItem[]): RxItem[][] {
  const meds = all.filter(i => i.kind === 'medicine')
  const perDays: number[] = []
  for (const m of meds) {
    const k = m.perDay || 0
    if (k > 0 && perDays.indexOf(k) < 0) perDays.push(k)
  }
  if (perDays.length <= 1) return [all]
  const others = all.filter(i => i.kind !== 'medicine')
  return perDays.map((k, gi) => {
    const g = meds.filter(m => (m.perDay || 0) === k)
    if (gi === 0) g.push(...others)
    return g
  })
}

async function persistConfirmIfSaved() {
  const ids = savedRxIds.value
  if (!ids.length) return
  /* 多张卡时每张只写回自己那一组条目 —— 整体写回会把别组药也塞进每张卡（本地实测踩到） */
  const groups = splitByFreq(toRxItems())
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    const g = ids.length === groups.length ? groups[i] : toRxItems()
    replaceItems(id, g)
    clearRemindersOf(id)
    try { await buildReminders(id) } catch { /* 提醒失败不影响已确认 */ }
  }
}
const canSave = computed(() =>
  filledItems.value.length > 0 || !!rawText.value.trim() || hasPhoto.value
)
const pendingCount = computed(() => filledItems.value.filter(i => !i.confirmed).length)
/* 禁用态不再把校验提示当按钮文案（「先写点东西」读起来不像个按钮），
   统一写「保存」，缺什么用上方一行小字说。 */
const dockHint = computed(() => {
  if (canSave.value) return ''
  // 两种来源都算数（拍照 / 照原文打），别只提照片，害得以为必须拍
  if (!hasPhoto.value && !rawText.value.trim() && !filledItems.value.length)
    return tt('rxIn.hintNeedContent')
  return tt('rxIn.hintNeedMore')
})
const dockLabel = computed(() => {
  if (!canSave.value) return editingId.value ? tt('rxIn.saveEdit') : tt('common.save')
  if (!filledItems.value.length) return rawText.value.trim() ? tt('rxIn.saveOnlyRaw') : tt('rxIn.saveOnlyPhoto')
  if (pendingCount.value) return tt('rxIn.savePending', [pendingCount.value])
  return editingId.value ? tt('rxIn.saveEdit') : tt('rxIn.saveCard')
})

/**
 * 把一段原文拆成条目并填进表单。粘贴和手打共用这一条路。
 * 这是规则抽取（正则 + 词表），不是模型识别 —— 宁可留空让用户填，
 * 也不给一个看起来很像但可能是错的数字。
 */
function applyExtract(text: string): void {
  const t = (text || '').trim()
  if (!t) { uni.showToast({ title: say('toast.t010'), icon: 'none' }); return }
  rawText.value = t
  const found = extractPrescriptionText(t)
  // 拆不出条目时不再撒手：开一行空的给用户手填（原来只弹一句"请手填"，
  // 然后按钮变成"只存原文"，用户以为存好了，结果拿到一张空壳卡）
  if (!found.length) {
    if (!items.value.some(isItemFilled)) addItem()
    uni.showToast({ title: say('toast.t099'), icon: 'none', duration: 2600 })
    scrollTo.value = ''
    setTimeout(() => { scrollTo.value = 'item-0' }, 80)
    return
  }
  items.value = found.map(f => {
    // 哪几个字段是"猜的/缺的"：折叠行用琥珀色提示，用户只要看这几条
    const low: string[] = []
    if (f.kind === 'medicine') {
      if (f.drug.confidence !== 'high') low.push('drug')
      if (!f.dose.value) low.push('dose')
      if (!f.freq.value) low.push('freq')
    }
    return {
      key: 'i_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      kind: f.kind,
      text: f.text,
      drug: f.drug.value || '',
      dose: f.dose.value || '',
      freq: f.freq.value || '',
      daysText: f.days.value ? String(f.days.value) : '',
      dateText: f.dueAt.value ? ymd(f.dueAt.value) : '',
      timeText: f.dueAt.value ? hm(f.dueAt.value) : '',
      confirmed: false,
      low: f.kind === 'medicine' ? low : [],
      watchItems: f.watchItems
    }
  })
  const blocked = found.filter(f => f.blockedReason).length
  // 把识别到的分类直接说出来，用户才知道"它认成了什么"，好核对
  const kinds = Array.from(new Set(found.map(f => tt(RX_KIND_META[f.kind].label))))
  uni.showToast({
    title: tt('rx.t28', [found.length, kinds.join('/')]) + (blocked ? tt('rx.t29', [blocked]) : ''),
    icon: 'none',
    duration: 2600
  })
  // 拆完必须让人看见：底部按钮写着"6 条待核对"，而屏幕上一条都没有，
  // 是最容易让用户以为"没拆出来 / 坏了"的一种
  scrollTo.value = ''
  setTimeout(() => { scrollTo.value = 'item-0' }, 80)
}

/** 手打/粘贴的原文直接在框里拆，不用先去复制剪贴板 */
function splitTyped(): void {
  applyExtract(rawText.value)
}

/**
 * 粘贴系统 OCR 文本 → 规则拆条 → 填进表单。
 * 所有条目仍是未确认状态，必须用户逐条对着原单打勾。
 */
function pasteAndExtract(): void {
  const read = () => {
    const u: any = uni
    if (typeof u.getClipboardData !== 'function') { uni.showToast({ title: say('toast.t060'), icon: 'none' }); return }
    u.getClipboardData({
      success: (res: any) => {
        const text = String(res.data || '').trim()
        if (!text) { uni.showToast({ title: say('toast.t014'), icon: 'none' }); return }
        applyExtract(text)
      },
      fail: () => uni.showToast({ title: say('toast.t088'), icon: 'none' })
    })
  }
  // H5 在无用户手势时读剪贴板会被拒，这里由点击触发，正常可用
  read()
}

async function takePhoto() {
  try {
    const p = await capturePhoto()
    if (!p) return
    photoPath.value = p
    // 持久化到 moments 库，保证 App 重启后原图还在（localStorage 只存 id）
    // keepSource 必须给：H5 下 p 是 blob: URL，addMoment 默认会 revoke 掉，
    // 而页面上这张缩略图还要用它显示 —— 不给就会看到一个空白方块（实测）
    const m = await addMoment(p, {
      kind: 'photo', note: tt('rxIn.photoNote'), keepSource: true,
      // 处方照是工具素材，不是回忆：不打这个标记会混进档案页的「美好瞬间」
      source: 'health'
    })
    photoMomentId.value = m.id
  } catch {
    uni.showToast({ title: say('toast.t053'), icon: 'none' })
  }
}
function previewPhoto() {
  if (!photoPath.value) return
  uni.previewImage({ urls: [photoPath.value], current: 0 })
}

function goGallery() {
  if (openSystemGallery()) return
  // 浏览器预览或系统不认这个 Intent：不给按钮假希望，直接说清该怎么做
  uni.showToast({ title: say('toast.t051'), icon: 'none', duration: 2800 })
}

/** 表单 → 存储结构。以 originId 保住老条目的 id，
 *  这样二次编辑时已核对状态和它派生的提醒都还能对上。 */
function toRxItems(): RxItem[] {
  return items.value.filter(isItemFilled).map(it => {
    let dueAt: number | undefined
    let days: number | undefined
    // 观察期也要解析天数：原来只有用药读 daysText，
    // 「观察伤口，连续10天」的 10 天根本没进模型，到期提醒自然排不出来
    if (it.kind === 'medicine' || it.kind === 'watch') {
      days = parseInt(it.daysText, 10) || undefined
    }
    /* 用药和复诊都要算 dueAt。
       之前只有 recheck 算，medicine 永远 dueAt=undefined，
       而 buildReminders 要求 `kind==='medicine' && it.dueAt` ——
       结果「该喂药了」这条提醒从来没排上过，二次编辑还会把老的清掉。
       没选日期就不算时间，宁可不提醒，也不替用户猜。 */
    if ((it.kind === 'medicine' || it.kind === 'recheck' || it.kind === 'watch') && it.dateText) {
      const [y, m, d] = it.dateText.split('-').map(Number)
      const [hh, mm] = (it.timeText || '09:00').split(':').map(Number)
      if (y && m && d) dueAt = new Date(y, m - 1, d, hh || 9, mm || 0).getTime()
    }
    /* 「12月30日观察期结束」只给了截止日没写天数：按今天到那天的自然日差补出 days，
       否则 buildReminders 的 watch 分支（要求 days>0）直接跳过，待办里没有这条（复验 major）。 */
    if (it.kind === 'watch' && !days && dueAt) {
      const st0 = new Date(); st0.setHours(0, 0, 0, 0)
      const end0 = new Date(dueAt); end0.setHours(0, 0, 0, 0)
      days = Math.max(1, Math.round((end0.getTime() - st0.getTime()) / 86400000))
    }
    /* 一天几次 → 一组钟点。手填过"时间"就用它当唯一钟点；
       填了频次（每天 2 次/bid）就按默认作息展开，用户不用再填时间。 */
    const perDay = it.kind === 'medicine' ? perDayOfFreq(it.freq) : undefined
    const times = it.kind === 'medicine'
      ? (perDay && perDay > 1 ? timesForPerDay(perDay) : [it.timeText || '09:00'])
      : undefined
    return {
      id: it.originId || ('i_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
      kind: it.kind,
      perDay,
      times,
      text: it.text || it.drug || '',
      drug: it.drug || undefined,
      dose: it.dose || undefined,
      freq: it.freq || undefined,
      days,
      dueAt,
      autoFrom: it.autoFrom || undefined,
      watchItems: it.watchItems && it.watchItems.length ? it.watchItems : undefined,
      watchFrom: it.kind === 'watch'
        ? (it.watchFrom || new Date(new Date().setHours(0, 0, 0, 0)).getTime())
        : undefined,
      // 内容改过的条目一律退回待核对，不能带着旧勾继续叫「已核对」
      confirmed: it.confirmed && !wasEdited(it)
    }
  })
}

/* 有内容才写草稿；清空则把草稿删掉，免得下次进来恢复一张空表 */
watch([rawText, clinic, doctor, visitDate, items],
  () => {
    if (editingId.value || draftLocked) return
    if (draftTimer) clearTimeout(draftTimer)
    draftTimer = setTimeout(() => {
      if (draftHasContent()) { saveDraft(); draftOther.value = null }
      else clearDraft()
    }, 800)
  },
  { deep: true }
)

/**
 * 「写一句就有提醒」：用户只打了原文、没点拆条，保存时自动拆一次。
 *
 * 只负责把原文拆成条目填进表单；**一律不替用户勾「已核对」**。
 * 原来高置信度自动 confirmed=true + confirmedAt，卡片直接写「你已核对」，
 * 真机测试两次报 major（自动拆条保存后跳过核对步骤）。核对这个动作只能由用户做。
 */
function autoFillFromRaw(): number {
  const raw = rawText.value.trim()
  if (!raw) return 0
  if (items.value.some(isItemFilled)) return 0      // 已经手填过，不动
  let found: ReturnType<typeof extractPrescriptionText> = []
  try { found = extractPrescriptionText(raw) } catch { return 0 }
  if (!found.length) return 0
  items.value = found.map(f => {
    // 缺哪格就挂哪格的琥珀提示，和点「自动拆条」走同一套口径
    const low: string[] = []
    if (f.kind === 'medicine') {
      if (f.drug.confidence !== 'high') low.push('drug')
      if (!f.dose.value) low.push('dose')
      if (!f.freq.value) low.push('freq')
    }
    return {
      key: 'i_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      kind: f.kind,
      text: f.text,
      drug: f.drug.value || '',
      dose: f.dose.value || '',
      freq: f.freq.value || '',
      daysText: f.days.value ? String(f.days.value) : '',
      dateText: f.dueAt.value ? ymd(f.dueAt.value) : '',
      timeText: f.dueAt.value ? hm(f.dueAt.value) : '',
      confirmed: false,
      low,
      watchItems: f.watchItems
    }
  })
  return 0
}

async function save() {
  if (!canSave.value) return
  /* 无药名的用药条目不能直接存：存了以后 buildReminders 只排「吃药」无主提醒，
     而喂药打卡/正在用药/本周用药都按药名取，整条就静默消失（iOS 复验 major）。
     要求先补药名（行内已提示「还没填药名」）。 */
  const unnamed = items.value.find(it => it.kind === 'medicine' && !String(it.drug || '').trim()
    && (isItemFilled(it) || String(it.freq || '').trim() || String(it.dose || '').trim()))
  if (unnamed) {
    unnamed.open = true
    uni.showToast({ title: tt('rxIn.needDrugName'), icon: 'none', duration: 2600 })
    return
  }
  // 只写了原文就保存：自动拆条，别让用户为了"有提醒"去手点五步
  const autoConfirmed = autoFillFromRaw()
  // 手打但没拍照 → 强制降级来源标注；编辑时原图可能只在 moments 里，也要认
  const src: 'photo' | 'text' = source.value === 'photo' && hasPhoto.value ? 'photo' : 'text'
  const payload = {
    source: src,
    imageMomentId: photoMomentId.value || undefined,
    rawText: rawText.value || undefined,
    clinic: clinic.value.trim() || undefined,
    doctor: doctor.value.trim() || undefined,
    visitDate: visitDate.value || undefined,
    vetEventId: vetEventId.value || undefined
  }

  let rxId = editingId.value
  const savedIds: string[] = []
  if (rxId) {
    updatePrescription(rxId, payload)
    // 顺序很重要：先撤掉旧的提醒，再替换条目、重建。
    // 直接重建会让同一张卡片一天堆出两遍「该喂药了」。
    clearRemindersOf(rxId)
    replaceItems(rxId, toRxItems())
    savedIds.push(rxId)
  } else {
    /* 一张单里混着频次不同的两种药（速诺 2 次/天 + 妥布霉素 3 次/天）：
       打卡状态是「按单」算的（need = 单内最大频次），混在一起会把 2 次/天的药
       显示成早/中/晚三个打卡位、能记 3 次、周表还判记满（复验 major）。
       保存时按「每天次数」拆成不同卡片：每种频次一张，复查/观察等非药物条目
       留在第一张。各卡自己的顿次、提醒、周统计就一致了。 */
    const groups = splitByFreq(toRxItems())
    for (const g of groups) {
      const rx = createPrescription({ ...payload, petId: formPetId.value })
      replaceItems(rx.id, g)
      savedIds.push(rx.id)
    }
    rxId = savedIds[0]
  }

  // 写盘失败就停在这儿：不能一边提示「存好了」一边把人送走，
  // 用户回去发现卡片不见了，只会以为 App 吞了数据。
  if (storageWriteFailed()) {
    uni.showToast({ title: say('toast.t066'), icon: 'none', duration: 2600 })
    return
  }
  // 已经落盘了，草稿没用了
  clearDraft()
  // 本页后续（保存成功后的残留界面上的确认/勾选）都不再写草稿，只往已存的这张单上落
  draftLocked = true
  savedRxIds.value = savedIds.slice()

  let n = 0
  for (const id of savedIds) n += await buildReminders(id)
  const un = pendingCount.value
  // 有多少条是被「内容改动」打回待核对的 —— 必须告诉用户，不能悄悄改状态
  const dropped = filledItems.value.filter(it => it.confirmed && wasEdited(it)).length
  const title = un
    ? tt('rxIn.savedStay', [un])
    : dropped
      ? tt('rxIn.savedDropped', [dropped])
      : n
        ? (autoConfirmed ? tt('rxIn.savedAuto', [n]) : tt('rxIn.savedN', [n]))
        : tt('rxIn.savedInSchedule')
  uni.showToast({ title, icon: 'none', duration: un ? 2600 : 1500 })

  /**
   * 存完必须把用户送到那张卡面前。
   *
   * 原来这里是 navigateBack()——只回"上一页"。从日程页的空态引导进来是对的，
   * 但从对话页或任何别的入口进来，用户会被送回对话页，卡片就"丢了"。
   * 改成固定回日程（tab 页用 switchTab），并让日程页把那一行滚出来、闪一下。
   */
  try { uni.setStorageSync(RX_FOCUS_KEY, rxId) } catch { /* 隐私模式 */ }
  /* 还有待核对条目：不自动跳走！
     实测（iOS 繁體第9轮 / iPad 第11轮）：存好后面板 1.2–1.9 秒就跳回日程，
     用户看到「还有 3 条没核对」点「全部对上了」时页面已经没了 —— 点完正好跳走，
     卡片仍是待你核对。现在留在本页让它核对；confirmAll / 逐条勾完会自动回日程。 */
  if (un > 0) return
  /**
   * 全部核对好：1.2 秒再跳（switchTab 会把 toast 清掉，太短读不到"几件已进日程"）。
   */
  leaveToGallery(1200)
}

/** 编辑模式：把已有卡片回填到表单 */
async function fillFrom(rx: Prescription) {
  source.value = rx.source
  clinic.value = rx.clinic || ''
  doctor.value = rx.doctor || ''
  visitDate.value = rx.visitDate || ''
  rawText.value = rx.rawText || ''
  photoMomentId.value = rx.imageMomentId || ''
  if (rx.imageMomentId) {
    const m = listMoments().find(x => x.id === rx.imageMomentId)
    if (m) {
      const u = await resolveThumb(m)
      if (u) photoPath.value = u
    }
  }
  items.value = rx.items.map(it => ({
    key: 'f_' + Math.random().toString(36).slice(2, 8),
    originId: it.id,
    kind: it.kind,
    text: it.text || '',
    drug: it.drug || '',
    dose: it.dose || '',
    freq: it.freq || '',
    daysText: it.days != null ? String(it.days) : '',
    dateText: it.dueAt ? ymd(it.dueAt) : '',
    timeText: it.dueAt ? hm(it.dueAt) : '',
    confirmed: it.confirmed,
    // 来源标签要跟着走：改一次内容就退回待核对，但"当初是自动排的"这件事仍可追溯
    autoFrom: it.autoFrom,
    // 观察项与起始日也要回填，否则二次编辑保存会把观察期重置到今天
    watchItems: it.watchItems,
    watchFrom: it.watchFrom
  }))
  // 存一份回填快照，保存时用来判断「这条到底有没有被改过」
  originSnap.value = {}
  items.value.forEach(it => { if (it.originId) originSnap.value[it.originId] = itemSig(it) })
  if (!items.value.length) addItem()
}

/**
 * 从「就诊记录」发起：把那条 vet 事件的医院 / 医生 / 日期先填好。
 * 同一家医院录两遍是用户最烦的重复劳动。
 * 只填空着的字段（编辑模式回填过了就不覆盖），
 * 找不到那条事件就静默忽略 —— 关联是便利，不能挡住录入。
 */
function prefillFromVet(vetId: string) {
  vetEventId.value = vetId
  const e = listEvents().find(x => x.id === vetId && x.kind === 'vet')
  if (!e) return
  if (!clinic.value.trim()) clinic.value = e.clinic || ''
  if (!doctor.value.trim()) doctor.value = e.doctor || ''
  if (!visitDate.value) visitDate.value = ymd(e.at)
}

onLoad(async (q: any) => {
  const id = q && q.id ? String(q.id) : ''
  const vetId = q && q.vetEventId ? String(q.vetEventId) : ''
  if (!id) {
    uni.setNavigationBarTitle({ title: tt('nav.newRx') })
    addItem()
    // 上次没存完的接着填（返回键在这套 H5 里拦不住，只能靠草稿兜底）
    if (restoreDraft()) draftRestored.value = true
    // 本猫没有草稿时也要提示"别的猫还有一张没写完的"，否则用户以为草稿丢了
    markOtherDraft()
    // 对话里识别到的医嘱原句：预填到原文框，省得用户跳过来还要重新敲
    try {
      const pre = uni.getStorageSync('cat_rx_prefill_v1')
      if (pre && typeof pre === 'string' && pre.trim() && !rawText.value.trim()) {
        rawText.value = pre.trim()
        draftRestored.value = true
        uni.removeStorageSync('cat_rx_prefill_v1')
      }
    } catch { /* 忽略 */ }
    if (vetId) prefillFromVet(vetId)
    return
  }
  editingId.value = id
  uni.setNavigationBarTitle({ title: tt('rxIn.titleEdit') })
  const rx = getPrescription(id)
  // 改单子时归属必须跟单子走，不能跟当前猫走
  if (rx && rx.petId) formPetId.value = rx.petId
  if (!rx) {
    uni.showToast({ title: say('toast.t094'), icon: 'none' })
    setTimeout(() => uni.navigateBack(), 700)
    return
  }
  await fillFrom(rx)
  // 编辑模式：老数据没有 vetEventId，这次带了就补上；已有的不动
  vetEventId.value = rx.vetEventId || ''
  if (vetId) prefillFromVet(vetId)
})
</script>

<style scoped>
/* box-sizing:border-box + inline padding-bottom（键盘高度）：flex 列里把子项整体顶到键盘上沿，
   而不是把页面撑高。App.vue 已把 H5 的 .page 高度钉成 100%（uni 页面容器，已扣导航栏）。 */
.page { --fs-micro: 22rpx; --fs-caption: 24rpx; height: 100vh; box-sizing: border-box; display: flex; flex-direction: column; }
/* 不加 box-sizing，padding 会被加在 100% 宽度之外：
   390 屏上整页实宽 419，能左右拖动 29px，卡片右边被切 */
.content { flex: 1; min-height: 0; width: 100%; box-sizing: border-box; padding: 0 28rpx calc(24rpx + env(safe-area-inset-bottom)); }
.draft-bar {
  display: flex; align-items: center; justify-content: space-between; gap: 12rpx;
  margin: 16rpx 0 0; padding: 10rpx 18rpx; min-height: 46.5px; box-sizing: border-box;
  border-radius: 14rpx; background: rgba(169, 80, 47, .08);
  border: 2rpx solid rgba(169, 80, 47, .22);
}
.draft-t { font: 500 max(22rpx, 11px)/1.4 var(--sans); color: var(--rust-deep); }
.draft-x {
  display: flex; align-items: center; min-height: 46.5px;
  /* rust 在浅锈底上只有 4.2:1（11px 需 4.5）→ 加深一档 */
  font: 500 max(22rpx, 11px)/1 var(--sans); color: var(--rust-deep);
  text-decoration: underline; text-underline-offset: 3px; flex: none;
}
/* 只读「原文」行：用药/复诊下让用户看得见抄的那一行还在 */
.f-ref-t { flex: 1; min-width: 0; font: 400 max(23rpx, 11px)/1.45 var(--sans); color: var(--muted); }

.disclaimer {
  margin: 20rpx 0; padding: 18rpx 20rpx; border-radius: 14rpx;
  background: rgba(164,52,31,.07); border: 2rpx solid rgba(164,52,31,.18);
}
.dis-line { font: 600 max(23rpx, 11px)/1.55 var(--sans); color: #8c2c1a; }
.card {
  margin-bottom: 24rpx; padding: 24rpx; border-radius: 18rpx;
  background: rgba(255,255,255,.68); border: 2rpx solid var(--line);
}
.card-h { font: 600 max(27rpx, 12px)/1.3 var(--sans); color: var(--ink); }
.card-sub { display: block; margin-top: 6rpx; font: 400 max(22rpx, 11px)/1.45 var(--sans); color: var(--faint); }
.card-head { margin-bottom: 14rpx; }
/* 表头折叠行：整行 48dp 可点，右边一个 caret 表示能展开 */
.card-fold { display: flex; align-items: center; gap: 12rpx; min-height: 46.5px; margin: -6rpx 0; }
.card-fold:active { opacity: .7; }
.cf-l { flex: 1; min-width: 0; }
.cf-s{
  display: block; margin-top: 4rpx;
  font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--muted);
    white-space: normal; overflow-wrap: anywhere;
}
.cf-s.empty { color: var(--faint); }
.cf-caret { flex: none; margin-left: 4rpx; }
.cf-body { margin-top: 14rpx; }
.src-switch { display: flex; gap: 12rpx; margin: 16rpx 0 10rpx; }
/* 触区统一 88rpx = 44px：原来 28~39px，手指点偏就漏 */
.seg {
  box-sizing: border-box;
  flex: 1; min-height: 88rpx; display: flex; align-items: center; justify-content: center;
  padding: 0 16rpx; text-align: center; border-radius: 999rpx;
  /* 未选中的那个原来用 --line(.12) 描边，白底白边看着像纯文字，
     用户不觉得它是能点的按钮 */
  border: 2rpx solid rgba(33, 30, 26, .18); background: rgba(255,255,255,.72);
}
.seg.on { background: var(--rust); border-color: var(--rust); }
.seg.on text { color: var(--paper); }
.seg text { font: 500 max(25rpx, 11px)/1 var(--sans); color: var(--muted); }
.src-note { font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--faint); }
.photo-row { display: flex; align-items: center; gap: 16rpx; margin-top: 16rpx; }
.photo-btn {
  min-height: 88rpx; display: inline-flex; align-items: center;
  padding: 0 28rpx; border-radius: 999rpx; background: rgba(255,255,255,.8);
  border: 2rpx solid var(--line);
}
.photo-btn text { font: 500 max(24rpx, 11px)/1 var(--sans); color: var(--rust-deep); }
.photo-thumb { width: 132rpx; height: 132rpx; border-radius: 12rpx; overflow: hidden; border: 2rpx solid var(--line); }
.photo-img { width: 100%; height: 100%; }
/* 原来 88rpx（44px）—— 够确认"是不是这张"，不够"对照着填" */

/* 拍完照之后的下一步。这块比"点图可放大"重要得多：
   拍完就卡住，是这条录入口最容易断的地方 */
.photo-next {
  margin-top: 16rpx;
  padding: 18rpx 20rpx;
  border-radius: 14rpx;
  background: var(--rust-soft);
  border: 2rpx solid rgba(169, 80, 47, .16);
}
.photo-next-t {
  display: block;
  font: 600 max(24rpx, 11px)/1.4 var(--sans);
  color: var(--rust-deep);
}
.photo-next-btn {
  display: flex;
  align-items: center;
  min-height: 84rpx;
  margin-top: 8rpx;
  padding: 0 4rpx;
  font: 600 max(27rpx, 12px)/1 var(--serif);
  color: var(--rust);
}
.photo-next-btn:active { opacity: .7; }
.photo-next-arrow { margin-left: auto; font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }
.photo-next-h {
  display: block;
  margin-top: 6rpx;
  font: 400 max(21rpx, 11px)/1.55 var(--sans);
  color: rgba(33, 30, 26, .5);
}
.raw-input {
  width: 100%; min-height: 180rpx; margin-top: 14rpx; padding: 18rpx;
  box-sizing: border-box;
  border-radius: 12rpx; border: 2rpx solid var(--line); background: rgba(255,255,255,.8);
  font: 400 max(26rpx, 11px)/1.6 var(--sans); color: var(--ink);
}
.field-note { display: block; margin-top: 10rpx; font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--faint); }
/* 两个按钮一排、等宽等高：原来主按钮 flex:1 1 auto 吃满剩余宽度、次要按钮固定 120px，宽窄悬殊（用户截图）。
   字号放大时按钮内文字自动折行，两枚仍各占一半、同高对齐；主/次只靠底色描边字色区分。 */
.paste-row { display: flex; flex-wrap: nowrap; align-items: stretch; gap: 14rpx; margin-top: 14rpx; }
.paste-btn {
  flex: 1 1 0; min-width: 0; min-height: 88rpx; box-sizing: border-box;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 10rpx 14rpx; border-radius: 999rpx; text-align: center;
  background: var(--rust-soft); border: 2rpx solid rgba(169,80,47,.26);
}
.paste-btn text, .paste-btn { font: 500 max(23rpx, 11px)/1.25 var(--sans); color: var(--rust-deep); }
/* 次要入口（读剪贴板）比主入口轻一档：只降视觉权重，不改宽度比例 */
.paste-btn.ghost { background: rgba(255,255,255,.7); border-color: var(--line); color: var(--muted); }
.paste-tip { display: block; margin-top: 10rpx; font: 400 max(21rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.item { border-bottom: 2rpx solid var(--line-soft); }
.item.ok { background: rgba(169, 80, 47, .04); }

/* ===== 折叠行：一条一行，6 条能一屏看完 ===== */
.item-line {
  display: flex; align-items: center; gap: 14rpx;
  min-height: 96rpx; padding: 8rpx 0;
}
/* 折叠行的勾选框同样 44×44 可点（视觉方框靠 ::before 居中画） */
.item-line .ck { position: relative; }
.item-line .ck::before { border-radius: 8rpx; }
.item-line .ck.done::before { background: var(--rust); border-color: var(--rust); }
.item-line .ck.done::after {
  content: ''; position: absolute; left: 50%; top: 50%;
  width: 8rpx; height: 16rpx; border: 3rpx solid var(--paper);
  border-top: 0; border-left: 0; transform: translate(-50%, -58%) rotate(40deg);
}
.line-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.line-title { font: 600 max(27rpx, 12px)/1.25 var(--sans); color: var(--ink); white-space: normal; overflow-wrap: anywhere; }
.line-meta { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--muted); white-space: normal; overflow-wrap: anywhere; }
/* 来源 / 追问：一行小字，不抢标题。追问用琥珀色并带下划线暗示"可点" */
.line-flags { display: flex; align-items: center; gap: 14rpx; flex-wrap: wrap; }
.line-auto { font: 400 max(20rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.line-ask {
  font: 500 max(21rpx, 11px)/1.3 var(--sans); color: #9A6A16;
  border-bottom: 1rpx dashed rgba(154,106,22,.6);
}
.line-kind {
  flex: none; padding: 4rpx 12rpx; border-radius: 6rpx;
  /* 对比度：原来是 rgba(33,30,26,.5)（≈3.0:1），11px 标签读不清；--muted(.68) ≈4.8:1 */
  font: 500 max(20rpx, 11px)/1.2 var(--sans); color: var(--muted);
  background: rgba(33,30,26,.06);
}
/* 有"猜的/缺的"字段就变琥珀：用户只需要看这几条 */
.line-kind.warn { color: #9A6A16; background: rgba(214,158,46,.16); }
.line-del { width: 44px; height: 44px; flex: none; display: inline-flex; align-items: center; justify-content: center; font-size: max(30rpx, 12px); color: var(--faint); }
.line-caret { flex: none; margin: 0 2rpx; }
.item-body { padding: 4rpx 0 22rpx; }
.item-top { display: flex; align-items: center; gap: 12rpx; margin-bottom: 14rpx; }

/* 手动取字的两步图解 */
.howto {
  display: flex; flex-direction: column; gap: 6rpx;
  margin-top: 12rpx; padding: 14rpx 16rpx;
  border-radius: 10rpx; background: rgba(33,30,26,.04);
}
.howto-line { font: 400 max(22rpx, 11px)/1.5 var(--sans); color: var(--muted); }

/* 批量确认 */
.batch-row {
  display: flex; align-items: center; justify-content: space-between; gap: 14rpx;
  margin-top: 18rpx; padding: 14rpx 18rpx;
  border-radius: 12rpx; background: rgba(169,80,47,.06); border: 2rpx dashed rgba(169,80,47,.3);
}
.batch-hint { font: 400 max(23rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.batch-btn {
  flex: none; min-height: 72rpx; padding: 0 26rpx; border-radius: 999rpx;
  display: flex; align-items: center; justify-content: center;
  background: var(--rust); color: var(--paper);
}
.batch-btn text { font: 600 max(24rpx, 11px)/1 var(--sans); color: var(--paper); }
.kind-tabs { flex: 1; display: flex; flex-wrap: wrap; gap: 8rpx; }
.kind {
  min-height: 88rpx; min-width: 88rpx; justify-content: center;
  display: inline-flex; align-items: center;
  padding: 0 18rpx; border-radius: 999rpx; border: 2rpx solid rgba(33, 30, 26, .18);
  background: rgba(255,255,255,.72);
}
.kind.on { background: rgba(169,80,47,.1); border-color: rgba(169,80,47,.4); }
.kind text { font: 500 max(22rpx, 11px)/1 var(--sans); color: var(--muted); }
.kind.on text { color: var(--rust-deep); }
/* 原来 25×24.5，删除又不可撤销 —— 直接给成 44×44 的方块，别靠伪元素（上下都是表单行，扩出去会误删） */
.item-del { width: var(--tap-secondary); height: var(--tap-secondary); display: inline-flex; align-items: center; justify-content: center; font-size: 32rpx; color: var(--faint); }
.f-row { display: flex; align-items: center; gap: 14rpx; min-height: 72rpx; }
.f-label { width: 96rpx; flex: none; font: 400 max(24rpx, 11px)/1 var(--sans); color: var(--muted); }
.f-input, .f-pick {
  flex: 1; min-height: 88rpx; padding: 0 16rpx; border-radius: 10rpx;
  border: 2rpx solid var(--line); background: rgba(255,255,255,.8);
  font: 400 max(25rpx, 11px)/1 var(--sans); color: var(--ink);
}
/* picker 行是主要输入口，64rpx（33px）太矮，单独抬到 88rpx */
.f-pick { display: flex; align-items: center; justify-content: space-between; min-height: 88rpx; }
/* 滚轮入口箭头：打开选择器属于"进入下级"，方向对，但原来继承了正文色/字号。
   11–12px 的 › 在真机上几乎看不见，统一到 --caret-size。 */
.f-pick-go { flex: none; margin-left: 8rpx; font: 400 var(--caret-size)/1 var(--sans); color: var(--caret); }
/* 原来这里是 `picker` 标签选择器的规则；换成自绘滚轮后入口是普通 view，
   不给 flex:1 的话 .f-pick 只有文字那么宽，日期会挤成「选择就诊日期›」 */
.f-row .f-pick { flex: 1; min-width: 0; }
/* 一行里日期+时间并排：日期要的地方多，时间只放得下 09:00，按需分地 */
.f-row .f-pick.pick-t { flex: 0 0 172rpx; }
.confirm-row {
  display: flex; align-items: center; gap: 12rpx; margin-top: 14rpx; padding: 14rpx 16rpx;
  min-height: 88rpx; box-sizing: border-box;
  border-radius: 10rpx; background: rgba(255,255,255,.5); border: 2rpx dashed var(--line);
}
.confirm-row text { font: 400 max(23rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.confirm-row.done { border-style: solid; border-color: rgba(169,80,47,.4); background: rgba(169,80,47,.06); }
.confirm-row.done text { color: var(--rust-deep); }
/* 视觉 28rpx 不动，触控热区用伪元素撑到 48×48px（无障碍实测「确认这条」只有 20×21dp）。
   必须 position:relative 让伪元素落在自身上；伪元素属于宿主，点它同样触发 @tap.stop。
   两处 .ck（折叠行 + 逐条确认行）共用这条规则。 */
/* 元素自身就是 44×44 的触控区（辅助检查按元素 bounds 量，伪元素扩热区不算），
   视觉上的小方框画在 ::before 里，居中 28rpx。 */
.ck { width: 44px; height: 44px; flex: none; position: relative; }
.ck::before {
  content: '';
  position: absolute;
  left: 50%; top: 50%;
  width: 28rpx; height: 28rpx;
  transform: translate(-50%, -50%);
  box-sizing: border-box;
  border-radius: 6rpx;
  border: 2rpx solid rgba(33,30,26,.3);
}
.ck.done::before, .confirm-row.done .ck::before { background: var(--rust); border-color: var(--rust); }
.add-item { display: flex; align-items: center; justify-content: center; min-height: 88rpx; padding: 8rpx 0 4rpx; text-align: center; font: 500 max(25rpx, 11px)/1 var(--sans); color: var(--rust-deep); }
.bottom-note { padding: 8rpx 12rpx 20rpx; font: 400 max(22rpx, 11px)/1.55 var(--sans); color: var(--faint); }
/* 表单末尾留白：跟着吸底条实测高度走（--dock-h 由脚本按 .dock 实际高度写入，200% 字号下
   提示行折行 + 按钮长高都会重新量）。后面再补 44px 余量：滚到最底时最后一行输入框 /
   「按原文自动拆条」按钮能完整停在吸底条上方，软键盘弹起也不被盖。 */
.pad { height: calc(var(--dock-h, 180px) + 44px + env(safe-area-inset-bottom)); }
.dock { box-sizing: border-box; margin: 20rpx -28rpx calc(-24rpx - env(safe-area-inset-bottom)); padding: 14rpx 28rpx calc(20rpx + env(safe-area-inset-bottom)); background: rgba(243,238,228,.96); border-top: 2rpx solid var(--line); }
.dock-btn {
  min-height: 96rpx; padding: 10rpx 24rpx; box-sizing: border-box;
  border-radius: 999rpx; display: flex; align-items: center; justify-content: center;
  background: var(--rust); color: var(--paper);
}
.dock-btn.off { background: rgba(33,30,26,.12); color: var(--faint); }
/* 缺什么，写在按钮上方一行；禁用态按钮本身只写"保存" */
.dock-hint {
  display: block; text-align: center; padding: 0 0 10rpx;
  font: 400 max(21rpx, 11px)/1.35 var(--sans); color: var(--faint);
}
.dock-btn text { font: 600 max(28rpx, 12px)/1.25 var(--serif); letter-spacing: 2rpx; }
</style>
