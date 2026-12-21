<template>
  <view class="page" :style="kbStyle">

    <!-- 不用 <scroll-view>：uni 的 scroll-view 是两层 height:100% 嵌套的滚动壳，
         在部分 Android WebView（Pixel 7 实测）上内层高度被算短、外层把内容裁在 ~2/3 屏
         且无法滚动（百科「行为問題」以下空白）。这里直接用普通块 + overflow-y:auto，
         滚动容器就是 .content 自己，少一层高度链。 -->
    <view class="content">
      <!-- ==================== ① 默认首页：按 v3 换位，它在说什么置顶 ==================== -->
      <block v-if="!q.trim() && !activeCat">
        <!-- 它在说什么：原来是装饰文字，现在是 4 个能点的 chip -->
        <view class="hero">
          <view class="hero-h">
            <text class="hh-b">{{$t('wiki.t01')}}</text>
            <text class="hh-en">{{ $t('eyebrow.bodyLanguage') }}</text>
            <view class="hh-go" @tap="pickCat('signal')" role="button">
              <text>{{ $t('wikiIn.t101') }}</text>
              <text class="hh-go-i" aria-hidden="true">›</text>
            </view>
          </view>
          <view class="chips">
            <view v-for="e in signalPick" :key="e.id" class="chip" @tap="open(e.id)" role="button">
              <text>{{ e.title }}</text>
            </view>
          </view>
        </view>

        <!-- 着急的情况：唯一需要 1 次点击可达的入口 -->
        <view class="strip" @tap="pickCat('urgent')" role="button">
          <view class="s-mark" aria-hidden="true"><text>!</text></view>
          <view class="s-txt">
            <text class="s-b">{{$t('wiki.t02')}}</text>
            <text class="s-i">{{$t('wiki.t03')}}</text>
          </view>
          <text class="s-go" aria-hidden="true">›</text>
        </view>

        <!-- 93 号：4 个速查入口（点开一组 chips，点 chip = 问一句直接出答案卡） -->
        <view class="quick">
          <view class="qk-bar">
            <text
              v-for="k in QUICK" :key="k.key" class="qk-btn" :class="{ on: quickOpen === k.key }"
              role="button" @tap="toggleQuick(k.key)"
            >{{ $t(k.lk) }}</text>
          </view>
          <view v-if="quickOpen === 'food'" class="qk-panel">
            <text class="qk-h">{{ $t('wikiIn.qkFoodH') }}</text>
            <view class="qk-chips">
              <text v-for="n in foodQuick" :key="n" class="qk-chip" role="button" @tap="askQuick('猫可以吃' + n + '吗')">{{ n }}</text>
            </view>
          </view>
          <view v-else-if="quickOpen === 'norm'" class="qk-panel">
            <text class="qk-h">{{ $t('wikiIn.qkNormH') }}</text>
            <view class="qk-chips">
              <text v-for="t in normQuick" :key="t.id" class="qk-chip" role="button" @tap="askQuick(t.title)">{{ t.title }}</text>
            </view>
          </view>
          <view v-else-if="quickOpen === 'time'" class="qk-panel">
            <text class="qk-h">{{ $t('wikiIn.qkTimeH') }}</text>
            <view class="qk-chips">
              <text v-for="t in timeQuick" :key="t.id" class="qk-chip" role="button" @tap="askQuick(t.title)">{{ t.title }}</text>
            </view>
          </view>
        </view>

        <!-- 年龄推荐：猫到了成熟期/老年才出现。只做推荐不做过滤，
             全部词条照旧可搜可看，这里只是给个入口 -->
        <view v-if="ageReco && ageReco.list.length" class="age-reco">
          <view class="ar-h">
            <text class="ar-ico" aria-hidden="true">✚</text>
            <view class="ar-ht">
              <text class="ar-b">{{ ageReco.stage === 'senior' ? $t('wiki.ageSenior') : ageReco.stage === 'kitten' ? $t('wiki.ageKitten') : $t('wiki.ageMature') }}</text>
              <text class="ar-i">{{ ageReco.name }} {{ ageReco.ageText }}</text>
            </view>
          </view>
          <view class="ar-chips">
            <view v-for="e in ageReco.list" :key="e.id" class="ar-chip" @tap="open(e.id)" role="button">
              <text>{{ e.title }}</text>
            </view>
          </view>
          <text class="ar-note">{{ $t('wiki.ageNote') }}</text>
        </view>

        <!-- 分组索引：这里只挑一条，所以不带解释；解释留给结果行 -->
        <block v-for="g in HOME_GROUPS" :key="g.key">
          <view class="gh">
            <text class="gh-b">{{ $t(g.lk) }}</text>
            <text class="gh-en">{{ g.en }}</text>
            <text class="gh-more" @tap="pickCat(g.key)" role="button">{{ $t('wikiIn.t102') }}</text>
          </view>
          <view class="rows">
            <view v-for="e in g.list" :key="e.id" class="row" @tap="open(e.id)" role="button">
              <text class="r-t">{{ e.title }}</text>
              <text v-if="e.triage === 'L1'" class="r-flag">{{$t('wiki.t04')}}</text>
              <text class="r-go" aria-hidden="true">›</text>
            </view>
          </view>
        </block>

      </block>

      <!-- ==================== ② 分类浏览 ==================== -->
      <block v-else-if="activeCat && !q.trim()">
        <view class="crumb">
          <text role="button" class="crumb-back" @tap="backHome">{{$t('wiki.t05')}}</text>
          <text class="crumb-cur">{{ catLabel }}</text>
          <!-- 不展示词条数量：用户不想让客户看到具体收录规模 -->
        </view>
        <view class="rows">
          <view v-for="e in catList" :key="e.id" class="row tall" @tap="open(e.id)">
            <view class="row-main">
              <view class="row-top">
                <text class="r-t">{{ e.title }}</text>
                <text v-if="e.triage === 'L1'" class="r-flag">{{$t('wiki.t04')}}</text>
                <text v-else-if="e.triage === 'L2'" class="r-flag soft">{{$t('wiki.t06')}}</text>
                <text v-else class="r-kind">{{ kindOf(e) }}</text>
              </view>
              <text class="r-line">{{ e.one_liner }}</text>
            </view>
          </view>
        </view>
      </block>

      <!-- ==================== ③ 搜索结果 ==================== -->
      <block v-else>
        <!-- 93 号：答案卡置顶（一句话 + 现在做 + 红线 + 来源），词条列表退到下面 -->
        <!-- 93 号：缺「几周大」时给 chips，点一下带槽位重问（就地重算） -->
        <view v-if="answer.need" class="need-row">
          <text class="need-h">{{ $t('wikiIn.needAge') }}</text>
          <text v-for="c in answer.need.chips" :key="c" class="need-chip" role="button" @tap="pickNeed(c)">{{ c }}</text>
        </view>
        <AnswerCard v-if="answer.cards.length" :cards="answer.cards">
          <template #actions="{ card }">
            <view class="ans-acts-row">
              <text v-if="card.entryId" class="ans-act" @tap="open(card.entryId)">{{ $t('wikiIn.actDetail') }}</text>
              <text v-if="card.entryId && (card.triage === 'L1' || card.triage === 'L2')" class="ans-act primary" @tap="addTodo(card)">{{ todoAdded[card.entryId] ? $t('wikiIn.actTodoDone') : $t('wikiIn.actTodo') }}</text>
              <text v-if="card.kind === 'triage' || card.kind === 'behavior'" class="ans-act" @tap="goObserve">{{ $t('wikiIn.actObserve') }}</text>
            </view>
          </template>
        </AnswerCard>
        <!-- 93 号：答案卡本地反馈（只存本机，不上传） -->
        <view v-if="answer.cards.length" class="fb-row">
          <text class="fb-t">{{ fbDone ? $t('wikiIn.fbDone') : $t('wikiIn.fbAsk') }}</text>
          <template v-if="!fbDone">
            <text class="fb-b" role="button" @tap="fb(true)">{{ $t('wikiIn.fbYes') }}</text>
            <text class="fb-b" role="button" @tap="fb(false)">{{ $t('wikiIn.fbNo') }}</text>
          </template>
          <text class="fb-b" role="button" @tap="copyAns">{{ $t('wikiIn.fbCopy') }}</text>
          <text class="fb-b" role="button" @tap="sendAuthor">{{ $t('wikiIn.fbSend') }}</text>
        </view>
        <!-- 93 号：时间表卡 → 显示你家的记录；去档案可记一笔 -->
        <view v-if="recordLine" class="rec-row">
          <text class="rec-t">{{ recordLine }}</text>
          <text class="rec-go" role="button" @tap="goRecord">{{ $t('wikiIn.recGo') }}</text>
        </view>
        <!-- 与检索无关的安全网：句子里有高危词就提示，哪怕没命中词条 -->
        <view v-if="urgent" class="warn">
          <text class="warn-t">{{$t('wiki.t07')}}</text>
          <text class="warn-s">{{$t('wiki.t08')}}</text>
        </view>

        <view v-if="results.length">
          <!-- 「按标题/说法匹配」是检索层的内部说法，用户只想知道「找到几条」；
               只有近似命中才需要坦白「不是完全匹配」 -->
          <text class="sugg-head">{{ results[0].via === $t('wikiIn.t01') ? $t('wikiIn.t02') : $t('wikiIn.t03') }}</text>
          <view class="rows">
            <view v-for="h in results" :key="h.entry.id" class="row tall" @tap="open(h.entry.id)">
              <view class="row-main">
                <view class="row-top">
                  <text class="r-t">{{ h.entry.title }}</text>
                  <!-- 近似命中不给红牌：二元组碰巧撞上（「猫舔人」撞出消毒剂）时
                       弹「别等」会把主人吓去急诊，而他要问的根本不是这件事 -->
                  <text v-if="h.entry.triage === 'L1' && h.via !== $t('wikiIn.t01')" class="r-flag">{{$t('wiki.t04')}}</text>
                  <text v-else class="r-kind">{{ kindOf(h.entry) }}</text>
                </view>
                <text class="r-line">{{ h.entry.one_liner }}</text>
              </view>
            </view>
          </view>
        </view>

        <!-- AI 兜底（已配 Key）：放「最接近的结果」下面。有近似命中时先让用户看词条（急症红标优先），看完还不解渴再让 AI 答；完全没命中时它仍在空态上方 -->
        <view v-if="showAi" class="ai-ans">
          <view class="ai-head">
            <text class="ai-badge">AI</text>
            <text class="ai-t">{{ $t('wikiIn.aiTitle') }}</text>
          </view>
          <view v-if="!aiText" class="ai-btn" role="button" @tap="askAi">
            <text>{{ aiBusy ? $t('wikiIn.aiBusy') : $t('wikiIn.aiAsk') }}</text>
          </view>
          <text v-else class="ai-text">{{ aiText }}</text>
          <text v-if="aiText || aiErr" class="ai-disc">{{ aiErr ? $t('wikiIn.aiFail') : $t('wikiIn.aiDisc') }}</text>        </view>

        <!-- 没配云端 AI：轻提醒 + 右下文字链接（不做通栏大按钮，不盖过下面的安全内容） -->
        <view v-if="showAiOff" class="ai-ans ai-off">
          <view class="ai-head">
            <text class="ai-badge">AI</text>
            <text class="ai-t">{{ $t('wikiIn.aiOffTitle') }}</text>
          </view>
          <text class="ai-off-t">{{ $t('wikiIn.aiOffText') }}</text>
          <view class="ai-btn ai-off-btn" role="button" @tap="goSettingsAi">
            <text class="ai-off-go-t">{{ $t('wikiIn.aiOffGo') }}</text>
            <text class="ai-off-go-i" aria-hidden="true">›</text>
          </view>
        </view>

        <!-- 没命中：不写「我不知道」，给方向和动作 -->
        <view v-if="!results.length" class="empty">
          <text class="empty-icon">⌕</text>
          <text class="empty-title">{{ $t('wikiIn.t104', [q]) }}</text>
          <text v-if="fallback.length" class="empty-sub">{{$t('wiki.t09')}}</text>
          <text v-else class="empty-sub">{{$t('wiki.t10')}}</text>
          <view v-if="fallback.length" class="fb">
            <view v-for="e in fallback" :key="e.id" class="fb-item" @tap="open(e.id)">
              <text class="fb-t">{{ e.title }}</text>
              <text class="fb-l">{{ e.one_liner }}</text>
            </view>
          </view>
          <!-- 93 号：没找到 → 点一下你说的情况（部位 → 现象 → 直接问） -->
          <view class="wiz">
            <text class="wiz-h">{{ $t('wikiIn.wizTitle') }}</text>
            <template v-if="!wizGroup">
              <view class="wiz-chips">
                <text v-for="g in WIZ.groups" :key="g.id" class="wiz-chip" role="button" @tap="wizPickGroup(g.id)">{{ wizLabel(g.label) }}</text>
              </view>
            </template>
            <template v-else>
              <text class="wiz-back" role="button" @tap="wizPickGroup('')">{{ $t('wikiIn.wizBack') }}</text>
              <view class="wiz-chips">
                <text v-for="it in wizItems" :key="it.q" class="wiz-chip" role="button" @tap="askQuick(it.q)">{{ wizLabel({ hans: it.hans, hant: it.hant }) }}</text>
              </view>
            </template>
          </view>
          <!-- 这里打开的是地图搜索，不是已排序的医院列表，文案不能说成「最近的」 -->
          <view class="empty-cta" @tap="openMap">
            <text>{{$t('wiki.t11')}}</text>
          </view>
        </view>
      </block>

      <!-- 免责与出处：三个视图共用一份，不再各写各的 -->
      <text class="disc">{{ $t('wiki.t36') }}</text>
      <text class="disc-org">{{ $t('wikiIn.t105') }}</text>
    </view>

    <!-- ============ 输入条：落在底部、跟着键盘抬，结果只在它上面长 ============ -->
    <view class="searchbar">
      <view class="search glass" :class="{ on: searching }">
        <text class="s-icon" aria-hidden="true">⌕</text>
        <input
          v-model="q"
          class="s-input"
          type="text"
          confirm-type="search"
          cursor-spacing="24"
          :placeholder="$t('wiki.t38')"
          placeholder-class="s-ph"
          :aria-label="$t('a11y.searchPlaceholder')"
          @input="onInput"
          @focus="onSearchFocus"
        />
        <text v-if="q" class="s-clear" @tap="clearQ" role="button" :aria-label="$t('a11y.clearSearch')">×</text>
      </view>
      <text role="button" v-if="searching || q" class="s-cancel" @tap="cancelSearch">{{$t('wiki.t12')}}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { applyChrome, say, t } from '../../locale'
import { activePetId, listPets } from '../../services/store'
import { loadCatProfileOf, ageYearsOf, resolveAgeView } from '../../services/meow-selector'
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import {
  search, filterHits, looksUrgent, hotEntries, ageRecommended, fallbackEntries, urgentEntries, byKind, getEntry,
  CATEGORIES, KIND_META, TRIAGE_META, DISCLAIMER, WIKI_META,
  type Entry, type Hit, type Kind
} from '../../services/wiki'
import AnswerCard from '../../components/answer-card/answer-card.vue'
import { answerWiki as answerWiki2, wikiAddTodo, v2Enabled, WIKI2_VERSION } from '../../services/wiki2'
import { wikiAiReady, wikiAiCached, askWikiAI } from '../../services/wiki2/ai-answer'
import { SUPPORT_EMAIL } from '../../config/support'
import type { WikiAnswer, AnswerCard as AnswerCardType } from '../../services/wiki2/types'
import wizData from '../../data/wiki2/wiz.v1.json'
import foodData from '../../data/wiki2/foods.v1.json'
import tableData from '../../data/wiki2/tables.v1.json'
import { listShots } from '../../services/vaccine-plan'
import { lastCareAt } from '../../services/care-log'

const q = ref('')
const activeCat = ref('')
const results = ref<Hit[]>([])
const answer = ref<WikiAnswer>({ version: '', cards: [], rows: [], citations: [], actions: [], confidence: 'none' })
/* 百科没收录 / 只有泛化兜底时：配置了云端 AI 可「让 AI 答一答」（标注来源+免责，本机缓存） */
const aiReady = ref(false)
const aiText = ref('')
const aiBusy = ref(false)
const aiErr = ref(false)
const showAi = computed(() => aiReady.value && (!answer.value.cards.length || answer.value.confidence === 'low'))
/** 没配云端 AI：不显示入口，但给一条不打扰的「提醒 + 去处」（否则用户不知道百科还能兜底） */
const showAiOff = computed(() => !aiReady.value && (!answer.value.cards.length || answer.value.confidence === 'low'))
function goSettingsAi() {
  try { localStorage.setItem('cat_open_engine_v1', '1') } catch { /* 忽略 */ }
  uni.switchTab({ url: '/pages/settings/settings', fail: () => {} })
}
async function askAi() {
  const key = q.value.trim()
  if (!key || aiBusy.value) return
  aiBusy.value = true; aiErr.value = false
  try {
    const t = await askWikiAI(key)
    aiText.value = t || ''
    if (!t) aiErr.value = true
  } catch { aiErr.value = true } finally { aiBusy.value = false }
}

/* ===== 输入条：按 v3 方案落在底部，键盘弹起时整页垫高，输入条始终在键盘上沿 ===== */
const searching = ref(false)
const kbPx = ref(0)
const kbStyle = computed(() => (kbPx.value > 0 ? `padding-bottom:${kbPx.value}px` : ''))
let vvSync: any = null

function onSearchFocus() {
  searching.value = true
}

/** 取消才收键盘（点结果跳转前必须先 blur，否则详情页带着键盘进来） */
function cancelSearch() {
  q.value = ''
  results.value = []
  answer.value = { version: '', cards: [], rows: [], citations: [], actions: [], confidence: 'none' }
  answerSeq++
  activeCat.value = ''
  searching.value = false
  try { uni.hideKeyboard() } catch (e) {}
}

// #ifdef H5 || APP-PLUS
onMounted(() => {
  const vv: any = (window as any).visualViewport
  if (!vv) return
  vvSync = () => {
    const diff = Math.round(window.innerHeight - vv.height)
    kbPx.value = diff > 120 ? diff : 0
  }
  vv.addEventListener('resize', vvSync)
  vv.addEventListener('scroll', vvSync)
})
onUnmounted(() => {
  const vv: any = (window as any).visualViewport
  if (vv && vvSync) {
    vv.removeEventListener('resize', vvSync)
    vv.removeEventListener('scroll', vvSync)
  }
})
// #endif

/** 只用来触发重算，不参与展示 */
const rev = ref(0)

const hot = hotEntries()

/* 年龄推荐：只在猫达到成熟期/老年时出现，且只做「推荐」不做「过滤」——
   全部词条照旧可搜可看，这里只是把最相关的几本挑到前面给个入口。 */
const ageReco = ref<{ stage: 'mature' | 'senior' | 'kitten'; ageText: string; name: string; list: any[] } | null>(null)
function refreshAgeReco() {
  try {
    const id = activePetId() || 'legacy'
    const prof = loadCatProfileOf(id)
    const y = ageYearsOf(id)
    if (y == null) { ageReco.value = null; return }
    const stage = y >= 10 ? 'senior' : y >= 7 ? 'mature' : (y >= 0 && y < 1) ? 'kitten' : null
    if (!stage) { ageReco.value = null; return }
    const view = resolveAgeView(prof, Date.now(), t)
    const pet = listPets().find((p: any) => p.id === id)
    ageReco.value = {
      stage,
      ageText: view.text || '',
      name: pet?.name || '',
      // 幼猫期：喂养 + 时间表（93 号 P1）
      list: stage === 'kitten' ? (['kitten_feeding', 'how_much_to_feed', 'orphan_kitten'].map(k => getEntry(k)).filter(Boolean) as Entry[]) : ageRecommended(stage, 3),
    }
  } catch { ageReco.value = null }
}
refreshAgeReco()

/* 首页索引（v3）：它在说什么置顶 + 三组各 4 条，只挑不解释；解释留给结果行 */
// 眉标走 i18n：简体保留设计感英文（eyebrow.*），繁体显示中文（与其它页一致）
const EN_OF: Record<string, string> = { symptom: 'eyebrow.sick', problem: 'eyebrow.behavior', care: 'eyebrow.care', signal: 'eyebrow.bodyLanguage' }
const HERO_IDS = ['tail_up', 'slow_blink', 'loaf', 'tail_lashing']
// 这三行原来是在 setup 时一次性求值的常量：切语言后条目标题本来会跟着
// entries() 换成繁体，但这里留的还是旧语言的 Entry 对象 → 首页 4 个肢体语言
// 标签永远是简体，同页其它内容却是繁体（17 台实测「简繁混排」的根因）。
// 改成 computed 依赖 currentLocale()，切语言即刷新。
const signalAll = computed(() => byKind(['signal']))
const signalTotal = computed(() => signalAll.value.length)
const signalPick = computed<Entry[]>(() => {
  const out: Entry[] = []
  for (const id of HERO_IDS) {
    const e = getEntry(id)
    if (e && out.length < 4) out.push(e)
  }
  for (const e of signalAll.value) {
    if (out.length >= 4) break
    if (!out.some(x => x.id === e.id)) out.push(e)
  }
  return out
})
const HOME_GROUPS = computed(() =>
  ['symptom', 'problem', 'care'].map((key) => {
    const c = CATEGORIES.find(x => x.key === key)!
    const all = byKind(c.kinds)
    return { key, lk: c.lk, en: EN_OF[key] ? t(EN_OF[key]) : '', total: all.length, list: all.slice(0, 4) }
  })
)
// 兜底条目按当前搜索词算相关度：说了整句话时，不相关的干脆不给
const fallback = computed(() => fallbackEntries(3, q.value))

const urgent = computed(() => {
  void rev.value
  return looksUrgent(q.value)
})

const catLabel = computed(() => {
  const c = CATEGORIES.find(x => x.key === activeCat.value)
  return c ? t(c.lk) : ''
})

const catList = computed<Entry[]>(() => {
  const c = CATEGORIES.find(x => x.key === activeCat.value)
  if (!c) return []
  const list = byKind(c.kinds)
  // 急症列表按「多快会没」手排（原来按 L1 排，可 15 条全是 L1，等于没排）
  if (c.urgent) return urgentEntries()
  return list
})

function onInput() {
  const key = q.value.trim()
  activeCat.value = ''
  results.value = key ? filterHits(search(key)) : []
  answer.value = { version: '', cards: [], rows: [], citations: [], actions: [], confidence: 'none' }
  // AI 兜底状态复位（答案回来后再看有没有可问的）
  aiReady.value = false; aiText.value = ''; aiBusy.value = false; aiErr.value = false
  fbDone.value = false
  recordLine.value = ''
  if (!key) wizGroup.value = ''
  rev.value++
  if (key && v2Enabled()) {
    const seq = ++answerSeq
    aiReady.value = wikiAiReady()
    if (aiReady.value) { const c0 = wikiAiCached(key); if (c0) aiText.value = c0 }
    let ageMonths: number | undefined
    let weightKg: number | undefined
    try {
      const pid = activePetId() || ''
      const y = pid ? ageYearsOf(pid) : null
      if (y != null) ageMonths = y * 12
      const prof = pid ? loadCatProfileOf(pid) : null
      if (prof && typeof (prof as any).weightKg === 'number' && (prof as any).weightKg > 0) weightKg = (prof as any).weightKg
    } catch { /* 无档案 */ }
    answerWiki2(key, { locale: localStorage.getItem('cat_locale_v1') || 'zh-Hans', ageMonths, weightKg })
      .then(a => {
        if (seq !== answerSeq) return
        answer.value = a; refreshRecordLine()
        // 完全没答上（无卡无词条）→ 记进本机缺口池
        if (!a.cards.length && !a.rows.length) collectGap(key)
      })
      .catch(() => { /* 懒加载失败：保留旧检索结果 */ })
  }
}
let answerSeq = 0
/* 93 号：时间表卡 ↔ 现有记录（疫苗 / 驱虫 / 洗澡 / 剪指甲）显示「上次记录」，去档案可记一笔 */
const recordLine = ref('')
function fmtMD(ts: number) { const d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate() }
function refreshRecordLine() {
  try {
    const c = answer.value.cards[0]
    if (!c || c.kind !== 'timeline') { recordLine.value = ''; return }
    if (c.id === 'vaccine') {
      const shots = listShots()
      recordLine.value = shots.length
        ? t('wikiIn.recVaccine', [String(shots.filter(x => x.kind === 'core').length), String(shots.filter(x => x.kind === 'rabies').length)])
        : t('wikiIn.recNone')
    } else if (c.id === 'deworm') {
      const a = lastCareAt('deworm_in'); const b = lastCareAt('deworm_out')
      recordLine.value = (a || b) ? t('wikiIn.recLast', [fmtMD((a || b) as number)]) : t('wikiIn.recNone')
    } else if (c.id === 'bath' || c.id === 'nail') {
      const at = lastCareAt(c.id)
      recordLine.value = at ? t('wikiIn.recLast', [fmtMD(at)]) : t('wikiIn.recNone')
    } else recordLine.value = ''
  } catch { recordLine.value = '' }
}
function goRecord() { uni.switchTab({ url: '/pages/profile/profile', fail: () => {} }) }

/* ===== 93 号：速查入口 / 需求 chips / 本地反馈 / 空态向导 ===== */
const QUICK = [
  { key: 'food', lk: 'wikiIn.qkFood' },
  { key: 'norm', lk: 'wikiIn.qkNorm' },
  { key: 'time', lk: 'wikiIn.qkTime' }
] as const
const quickOpen = ref('')
const foodQuick = ['苹果', '牛奶', '鸡蛋', '火腿肠', '葡萄', '西瓜', '香蕉', '巧克力']
const normQuick = ((tableData as any).tables || []).filter((t: any) => t.kind === 'norm')
const timeQuick = ((tableData as any).tables || []).filter((t: any) => t.kind === 'timeline')
const WIZ = wizData as { groups: Array<{ id: string; label: { hans: string; hant: string }; items: Array<{ q: string; hans: string; hant: string }> }> }
const wizGroup = ref('')
const wizItems = computed(() => WIZ.groups.find(g => g.id === wizGroup.value)?.items || [])
const isHant = () => { try { return (localStorage.getItem('cat_locale_v1') || '') === 'zh-Hant' } catch { return false } }
function wizLabel(l: { hans: string; hant: string }) { return isHant() ? l.hant : l.hans }
function toggleQuick(k: string) { quickOpen.value = quickOpen.value === k ? '' : k }
function askQuick(text: string) {
  quickOpen.value = ''
  q.value = text
  onInput()
}
function wizPickGroup(id: string) { wizGroup.value = id }
function pickNeed(chip: string) {
  q.value = (q.value.trim() + ' ' + chip).trim()
  onInput()
}
const fbDone = ref(false)
const fbLast = ref(true)
function fb(helpful: boolean) {
  try {
    const KEY = 'cat_wiki_feedback_v1'
    const arr = JSON.parse(localStorage.getItem(KEY) || '[]')
    arr.push({ q: q.value.trim().slice(0, 60), cardId: answer.value.cards[0]?.id || '', helpful: !!helpful, at: Date.now() })
    while (arr.length > 100) arr.shift()
    localStorage.setItem(KEY, JSON.stringify(arr))
  } catch { /* 忽略 */ }
  fbLast.value = !!helpful
  fbDone.value = true
}
/** 93 号 P2：复制这张答案卡（纯文本带走） */
function copyAns() {
  const c = answer.value.cards[0]
  if (!c) return
  const h = isHant()
  const lines: string[] = [c.title, c.lead]
  if (c.now && c.now.length) lines.push((h ? '現在做：' : '现在做：') + c.now.join('；'))
  if (c.dont && c.dont.length) lines.push((h ? '不要做：' : '不要做：') + c.dont.join('；'))
  if (c.red && c.red.length) lines.push((h ? '別等：' : '别等：') + c.red.join('；'))
  const s = c.citations && c.citations[0]
  if (s) lines.push((h ? '來源：' : '来源：') + (s.org || s.title) + (s.updated ? ' · ' + s.updated : ''))
  lines.push(h ? '來自 AI貓記 百科 · 科普參考，不作診斷' : '来自 AI猫记 百科 · 科普参考，不作诊断')
  try {
    uni.setClipboardData({
      data: lines.join('\n'),
      success: () => { uni.showToast({ title: t('wikiIn.fbCopied'), icon: 'none' }) },
    })
  } catch { /* 忽略 */ }
}

/** 96 号：把这条问答一句话反馈给作者（复制正文+收件人，粘进邮箱就能发） */
function copyPlain(data: string): Promise<boolean> {
  return new Promise(resolve => {
    try {
      const ns: any = (globalThis as any).NativeSave
      if (ns && typeof ns.copyText === 'function' && String(ns.copyText(data) || '') === 'ok') { resolve(true); return }
    } catch { /* 落到 uni */ }
    uni.setClipboardData({
      data, showToast: false,
      success: () => resolve(true), fail: () => resolve(false)
    } as any)
  })
}
async function sendAuthor() {
  const c = answer.value.cards[0]
  const qq = q.value.trim().slice(0, 80)
  const tag = !fbDone.value ? '反馈' : (fbLast.value ? '有用' : '没用')
  const lines = [
    '【' + tag + '】' + qq,
    '回答：' + (c ? c.title : '没出答案卡'),
    '百科：v' + WIKI2_VERSION,
    '发到：' + SUPPORT_EMAIL
  ]
  const ok = await copyPlain(lines.join('\n'))
  uni.showToast({ title: ok ? say('wikiIn.fbSent', [SUPPORT_EMAIL]) : say('toast.t026'), icon: 'none' })
}

/** 93 号 P2：缺口池 —— 没答上的问题只存本机（≤100 条，去重），供后续补内容 */
function collectGap(text: string) {
  try {
    const K = 'cat_wiki_gap_v1'
    const arr = JSON.parse(localStorage.getItem(K) || '[]')
    if (!arr.some((x: any) => x && x.q === text)) {
      arr.push({ q: text, at: Date.now() })
      while (arr.length > 100) arr.shift()
      localStorage.setItem(K, JSON.stringify(arr))
    }
  } catch { /* 忽略 */ }
}

const todoAdded = ref<Record<string, boolean>>({})
async function addTodo(card: AnswerCardType) {
  if (!card.entryId) return
  const res = await wikiAddTodo(card)
  if (res === 'fail') { uni.showToast({ title: say('toast.t024'), icon: 'none' }); return }
  todoAdded.value = { ...todoAdded.value, [card.entryId]: true }
  uni.showToast({ title: res === 'exists' ? say('wikiIn.actTodoExists') : say('toast.t044'), icon: 'none' })
}

function goObserve() {
  try { uni.setStorageSync('cat_health_prefill_v1', q.value.trim().slice(0, 180)) } catch { /* 忽略 */ }
  uni.switchTab({ url: '/pages/health/health', fail: () => {} })
}

function clearQ() {
  q.value = ''
  results.value = []
  answer.value = { version: '', cards: [], rows: [], citations: [], actions: [], confidence: 'none' }
  answerSeq++
  rev.value++
}

function pickCat(key: string) {
  q.value = ''
  activeCat.value = key
  results.value = []
}

function backHome() {
  activeCat.value = ''
}

function open(id: string) {
  uni.navigateTo({ url: '/pages/wiki/detail?id=' + encodeURIComponent(id) })
}

/**
 * 没收录 + 用户明显焦虑时的出口。
 * 这里原来跳「对话」tab，是假指引——那个页面是猫格聊天，不处理医疗问题。
 * 现在改成找医院：给真能用的下一步，不给安慰。
 */
function openMap() {
  const kw = '24小时动物医院'
  /* 自建壳：调原生桥直接拉起系统地图（Android geo: → 地图 App，没装地图 App 落网页地图；
     鸿蒙/iOS 同名方法，见各端 AppBridge）。拉起成功就不再复制关键词。 */
  const app = (globalThis as any).NativeApp
  if (app && typeof app.openMap === 'function') {
    let opened = false
    try { opened = !!app.openMap(kw) } catch { opened = false }
    if (opened) return
  }
  /* 浏览器预览/旧壳：window.open 可能被拦；再复制关键词并提示，保证总有一条能走的路 */
  try {
    if (typeof window !== 'undefined' && (window as any).open) {
      ;(window as any).open('https://map.baidu.com/search/' + encodeURIComponent(kw), '_blank')
    }
  } catch { /* 忽略，走复制兜底 */ }
  uni.setClipboardData({
    data: kw,
    success: () => uni.showToast({ title: say('toast.t038'), icon: 'none' })
  })
}

function toneOf(e: Entry) {
  return TRIAGE_META[e.triage].tone
}

function kindOf(e: Entry) {
  return t(KIND_META[e.kind].lk)
}

// 这一页原来只有 onLoad，从别的 tab 切回来不会触发 onLoad，
// 所以标题得靠 onShow 刷
onShow(() => {
  applyChrome(); refreshAgeReco()
  // 93 号：其它模块用 switchTab 过来时的一问（switchTab 不能带 query，用一次性 storage）
  try {
    const pq = String(uni.getStorageSync('cat_wiki_prefill_q_v1') || '')
    if (pq) { uni.removeStorageSync('cat_wiki_prefill_q_v1'); q.value = pq; onInput() }
  } catch { /* 忽略 */ }
})

onLoad((opt: any) => {
  uni.setNavigationBarColor({ frontColor: '#000000', backgroundColor: '#f3eee4' })
  // 对话页急症硬拦：直接翻到「着急的情况」，不经过搜索
  if (opt && String(opt.urgent) === '1') {
    activeCat.value = 'urgent'
  }
  // 从详情页返回时保留上次的搜索词
  if (opt && opt.q) {
    q.value = decodeURIComponent(String(opt.q))
    onInput()
  }
  // 直达某条：/pages/wiki/wiki?id=xxx 时跳详情
  if (opt && opt.id) {
    const e = getEntry(String(opt.id))
    if (e) open(e.id)
  }
})

/** 供模板用 */
const _unused: Kind[] = []
</script>

<style scoped>

/* 可读性下限：tokens 里的 micro/caption 是 20/22rpx，在 400px 宽下只有 10–11px，
   低于正文以外文字的可读下限。这里只在百科两页内抬到 22/24rpx，
   不动全局 token —— 其他页面已有自己的排版节奏，一起改会撑破布局。 */
.page {
  --fs-micro: 22rpx;
  --fs-caption: 24rpx;
  height: 100vh;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  background: var(--paper);
  overflow: hidden;
}

/* ================= 首页：它在说什么 / 分组索引（v3 结构） ================= */
.hero {
  margin: 4rpx 0 20rpx;
  padding: 22rpx 28rpx 24rpx;
  border-radius: 28rpx;
  background: linear-gradient(150deg, rgba(255, 255, 255, .9), rgba(255, 255, 255, .64));
  border: 2rpx solid rgba(255, 255, 255, .9);
  box-shadow: inset 0 2rpx 0 #fff, 0 16rpx 44rpx rgba(92, 70, 42, .08);
}
.hero-h { display: flex; flex-wrap: wrap; align-items: center; gap: 8rpx 16rpx; margin-bottom: 16rpx; min-height: 88rpx; }
.hh-b { font: 600 31rpx/1 var(--sans); color: var(--ink); }
.hh-en { font: 400 max(18rpx, 11px)/1 var(--mono); letter-spacing: 2.6rpx; color: var(--faint); white-space: nowrap; }
.hh-go {
  position: relative;
  margin-left: auto; display: flex; align-items: center; gap: 6rpx;
  /* 原来只有 13px 高，点不到；热区用伪元素撑到 44px，视觉仍是一行小字 */
  min-height: 88rpx;
  font: 400 max(23rpx, 11px)/1 var(--sans); color: var(--faint);
  white-space: nowrap; flex: none;
}
.hh-go::after { content: ''; position: absolute; left: -16rpx; right: -8rpx; top: -14rpx; bottom: -14rpx; }
.hh-go-i { flex: none; font-size: var(--caret-size); line-height: 1; color: var(--caret); }
.chips {
  /* 200% 字号下 4 个胶囊一排放不下，横滑看不出能滑（「农民揣」被挤到屏外）→ 直接换行 */
  display: flex; flex-wrap: wrap; align-items: center; gap: 10rpx;
}
.chips::-webkit-scrollbar { display: none; }
/* 药丸画在里面的 text 上，外层 .chip 是 88rpx 高的隐形热区：
   原来靠 ::after 补高度，但 .chips 是 overflow-x:auto，纵向会被裁掉，
   于是 4 个 chip 一直只有 31px 高。 */
.chip {
  flex: none; min-height: 88rpx; display: inline-flex; align-items: center;
  font: 400 max(24rpx, 11px)/1.3 var(--sans); color: rgba(33, 30, 26, .86);
}
.chip text {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box;
  min-height: 60rpx; padding: 0 20rpx; border-radius: 999rpx; line-height: 1.2; white-space: nowrap;
  background: rgba(255, 255, 255, .92); border: 2rpx solid var(--line);
}

/* 年龄推荐卡：克制，不是警告。颜色用 rust 弱化版，不抢急症条的注意力 */
.age-reco {
  margin: 18rpx 0 6rpx; padding: 18rpx 22rpx;
  border-radius: 20rpx;
  border: 2rpx solid rgba(169, 80, 47, .18);
  background: rgba(169, 80, 47, .05);
}
.ar-h { display: flex; align-items: center; gap: 12rpx; }
.ar-ico {
  flex: none; width: 40rpx; height: 40rpx; border-radius: 50%;
  display: flex; align-items: center; justify-content: center;
  font: 600 22rpx/1 var(--sans); color: var(--rust);
  background: rgba(169, 80, 47, .12);
}
.ar-ht { display: flex; flex-direction: column; gap: 4rpx; }
.ar-b { font: 600 max(26rpx, 12px)/1.2 var(--sans); color: var(--rust-deep); }
.ar-i { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.ar-chips { display: flex; flex-wrap: wrap; gap: 10rpx; margin: 14rpx 0 10rpx; }
.ar-chip {
  min-height: 46px; display: inline-flex; align-items: center;
  padding: 0 20rpx; border-radius: 999rpx;
  border: 2rpx solid rgba(169, 80, 47, .22);
  background: rgba(255, 255, 255, .6);
  font: 500 max(24rpx, 11px)/1.2 var(--sans); color: var(--rust-deep);
}
.ar-chip:active { transform: scale(.97); }
.ar-note { display: block; font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint); }

.strip {
  display: flex; align-items: center; gap: 22rpx;
  padding: 18rpx 28rpx; margin-bottom: 20rpx; border-radius: 24rpx;
  background: rgba(169, 80, 47, .08); border: 2rpx solid rgba(169, 80, 47, .26);
}
.s-mark {
  width: 38rpx; height: 38rpx; border-radius: 50%; flex: none;
  background: var(--rust); color: #fff;
  font: 700 max(25rpx, 11px)/38rpx var(--serif); text-align: center;
}
.s-txt { flex: 1; min-width: 0; }
.s-b { display: block; font: 600 max(29rpx, 12px)/1.2 var(--sans); color: var(--rust-deep); }
.s-i { display: block; margin-top: 4rpx; font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.s-go { flex: none; font-size: var(--caret-size); line-height: 1; color: var(--caret); }

.gh { display: flex; align-items: center; gap: 16rpx; padding: 2rpx 4rpx 10rpx; min-height: 88rpx; }
.gh-b { font: 600 max(30rpx, 12px)/1 var(--sans); color: var(--ink); }
.gh-en { font: 400 max(18rpx, 11px)/1 var(--mono); letter-spacing: 2.8rpx; color: var(--faint); }
.gh-more { margin-left: auto; display: inline-flex; align-items: center; min-height: 88rpx; font: 400 max(22rpx, 11px)/1 var(--sans); color: var(--faint); }

.rows { margin-bottom: 22rpx; }
.row { display: flex; align-items: center; min-height: 90rpx; padding: 0 4rpx; border-bottom: 2rpx solid rgba(33, 30, 26, .07); }
.row:last-child { border-bottom: none; }
.row.tall { align-items: flex-start; padding: 22rpx 4rpx; }
.row-main { flex: 1; min-width: 0; }
.row-top { display: flex; align-items: center; gap: 12rpx; }
.r-t { flex: 1; font: 400 max(29rpx, 12px)/1.3 var(--sans); color: var(--ink); }
.r-line { display: block; margin-top: 8rpx; font: 400 max(24rpx, 11px)/1.5 var(--sans); color: var(--muted); }
.r-flag { flex: none; display: flex; align-items: center; gap: 10rpx; font: 600 max(21rpx, 11px)/1 var(--sans); color: var(--rust-deep); }
.r-flag::before { content: ""; display: block; width: 14rpx; height: 14rpx; border-radius: 3rpx; background: var(--rust); }
.r-flag.soft { color: var(--muted); }
.r-flag.soft::before { background: rgba(33, 30, 26, .28); }
.r-kind { flex: none; font: 500 max(20rpx, 11px)/1 var(--mono); color: var(--faint); }
/* 行尾 › 是「这行能点」的唯一视觉提示，非文本对比度要求 3:1；.3 只有 1.88 */
.r-go { flex: none; margin-left: 8rpx; font-size: 32rpx; line-height: 1; color: rgba(33, 30, 26, .5); }
.sugg-head {
  display: block; padding: 16rpx 4rpx 20rpx;
  font: 400 max(20rpx, 11px)/1 var(--mono); letter-spacing: 2rpx; color: var(--faint);
}
.crumb-n { margin-left: auto; font: 400 max(21rpx, 11px)/1 var(--mono); color: var(--faint); }

/* ================= 底部输入条 ================= */
.searchbar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 14rpx;
  /* 不能用 padding 简写：constant() 不被识别时整条声明作废，
     左右内边距会静默消失，输入条与「取消」会顶到屏幕两边 */
  padding-top: 12rpx;
  padding-left: 28rpx;
  padding-right: 28rpx;
  padding-bottom: 12rpx;
  padding-bottom: calc(12rpx + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, rgba(243, 238, 228, 0), rgba(243, 238, 228, .96) 46%);
}
.searchbar .search { flex: 1; min-width: 0; transition: box-shadow .2s ease; }
.search.on { box-shadow: 0 0 0 3rpx rgba(169, 80, 47, .28); }
.s-cancel {
  flex: none;
  min-height: 88rpx; display: inline-flex; align-items: center;
  padding: 0 10rpx;
  font: 500 max(26rpx, 11px)/1 var(--sans);
  color: var(--rust);
}
.search {
  display: flex;
  align-items: center;
  gap: 14rpx;
  padding: 0 24rpx;
  height: 88rpx;
  border-radius: var(--r-pill);
  background: linear-gradient(155deg, rgba(255, 255, 255, .82), rgba(255, 255, 255, .58));
}
.s-icon {
  font-size: 34rpx;
  color: var(--muted);
  line-height: 1;
}
.s-input {
  flex: 1;
  height: 100%;
  font: 400 var(--fs-body)/1.3 var(--sans);
  color: var(--ink);
}
.s-ph{
  color: rgba(33, 30, 26, .55);
  /* 200% 字号下长占位文案右侧被切半个字 → 单行省略号收尾 */
  white-space: normal; overflow-wrap: anywhere;  
}
.s-clear {
  width: 88rpx;
  height: 88rpx;
  border-radius: 50%;
  text-align: center;
  line-height: 68rpx;
  font-size: 32rpx;
  color: var(--muted);
  background: rgba(33, 30, 26, .07);
}

.content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  /* 底部留白 = 搜索条高度（88rpx）+ 上下内边距 + 安全区，再按字号余量加大：
     200% 字号下搜索条本身和末尾文字都变高，140rpx 不够，滚到底时页脚会被压住。
     180rpx + 24px 在 360dp 上约 113px，覆盖搜索条（约 56px）并留出余量。 */
  padding: 16rpx 32rpx calc(320rpx + 72px + env(safe-area-inset-bottom));
  box-sizing: border-box;
}

/* ================= 着急入口 ================= */
.urgent {
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 22rpx 24rpx;
  margin: 8rpx 0 18rpx;
  border-radius: var(--r-card-in);
  background: rgba(169, 80, 47, .08);
  border: 2rpx solid rgba(169, 80, 47, .26);
}
.u-mark {
  flex: none;
  width: 52rpx;
  height: 52rpx;
  border-radius: 50%;
  background: var(--rust);
  display: flex;
  align-items: center;
  justify-content: center;
}
.u-mark text {
  color: #fff;
  font: 700 32rpx/1 var(--serif);
}
.u-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.u-title {
  font: 600 var(--fs-sub)/1.2 var(--sans);
  color: var(--rust);
}
.u-sub {
  font: 400 var(--fs-caption)/1.3 var(--sans);
  color: var(--muted);
}
.u-go {
  font-size: 40rpx;
  color: rgba(169, 80, 47, .6);
  line-height: 1;
}

/* ================= 分类 ================= */
.cat-row {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-bottom: 26rpx;
}
.cat-chip {
  padding: 12rpx 24rpx;
  border-radius: var(--r-pill);
  background: rgba(255, 255, 255, .6);
  border: 2rpx solid var(--line);
  font: 500 var(--fs-caption)/1 var(--sans);
  color: var(--ink);
}

.block-head {
  display: flex;
  align-items: baseline;
  gap: 14rpx;
  padding: 6rpx 0 14rpx;
}
.block-title {
  font: 600 var(--fs-sub)/1 var(--sans);
  color: var(--ink);
}
.block-en {
  font: 400 var(--fs-micro)/1 var(--mono);
  letter-spacing: 2rpx;
  color: var(--muted);
}

/* ================= 列表 ================= */
.list {
  display: flex;
  flex-direction: column;
  gap: 14rpx;
  padding-bottom: 20rpx;
}
.it {
  padding: 22rpx 24rpx;
  border-radius: var(--r-card-in);
  background: rgba(255, 255, 255, .62);
  border: 2rpx solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 10rpx;
}
.it-top {
  display: flex;
  align-items: center;
  gap: 12rpx;
}
.dot {
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  flex: none;
  background: rgba(33, 30, 26, .28);
}
/* 三级不靠颜色也能分：■ 立刻就医 / ● 24 小时内 / ○ 可观察。
   红 #a4341f 与绿 #5a6f47 的亮度几乎一样，色弱用户看不出差别，形状是硬需求。 */
.dot.red { background: #a4341f; border-radius: 2rpx; }
.dot.amber { background: #b07a2a; border-radius: 50%; }
.dot.green { background: transparent; border: 3rpx solid #5a6f47; box-sizing: border-box; border-radius: 50%; }
.dot.none { background: rgba(33, 30, 26, .22); border-radius: 50%; }

.it-title {
  font: 600 var(--fs-body)/1.2 var(--sans);
  color: var(--ink);
  flex: 1;
}
.badge {
  flex: none;
  padding: 4rpx 12rpx;
  border-radius: var(--r-pill);
  font: 500 var(--fs-micro)/1.3 var(--sans);
  color: var(--muted);
  background: rgba(33, 30, 26, .06);
}
.badge.red {
  color: #fff;
  background: var(--rust);
}
.badge.amber {
  color: #8a5f1c;
  background: rgba(176, 122, 42, .16);
}
.badge.green {
  color: #4a5c3a;
  background: rgba(90, 111, 71, .14);
}
.it-line {
  font: 400 var(--fs-caption)/1.55 var(--sans);
  color: var(--muted);
}
.it-tri {
  font: 500 var(--fs-micro)/1.3 var(--mono);
  letter-spacing: .5rpx;
}
.it-tri.red { color: #a4341f; }
.it-tri.amber { color: #96671f; }
.it-tri.green { color: #4d6039; }

.result-foot {
  text-align: center;
  font: 400 var(--fs-micro)/1.4 var(--mono);
  color: rgba(33, 30, 26, .4);
  padding: 16rpx 0 8rpx;
}

/* ================= 安全网 ================= */
.warn {
  margin: 8rpx 0 16rpx;
  padding: 20rpx 24rpx;
  border-radius: var(--r-card-in);
  background: rgba(164, 52, 31, .1);
  border-left: 6rpx solid #a4341f;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.warn-t {
  font: 600 var(--fs-body)/1.3 var(--sans);
  color: #8c2c1a;
}
.warn-s {
  font: 400 var(--fs-caption)/1.55 var(--sans);
  color: rgba(140, 44, 26, .85);
}

/* ================= 空结果 ================= */
.empty {
  padding: 48rpx 8rpx 20rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14rpx;
}
.empty-icon {
  font-size: 64rpx;
  color: rgba(33, 30, 26, .2);
  line-height: 1;
}
.empty-title {
  font: 600 var(--fs-sub)/1.4 var(--sans);
  color: var(--ink);
  text-align: center;
}
.empty-sub {
  font: 400 var(--fs-caption)/1.6 var(--sans);
  color: var(--muted);
  text-align: center;
  padding: 0 16rpx;
}
.fb {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  margin-top: 16rpx;
}
.fb-item {
  padding: 20rpx 24rpx;
  border-radius: var(--r-card-in);
  background: rgba(255, 255, 255, .62);
  border: 2rpx solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.fb-t {
  font: 600 var(--fs-body)/1.2 var(--sans);
  color: var(--ink);
}
.fb-l {
  font: 400 var(--fs-caption)/1.5 var(--sans);
  color: var(--muted);
}
.empty-cta {
  margin-top: 20rpx;
  min-height: 44px;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 0 40rpx;
  border-radius: var(--r-pill);
  background: var(--ink);
  color: var(--paper);
  font: 600 var(--fs-caption)/1 var(--sans);
}

/* ================= 面包屑 ================= */
.crumb {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
  padding: 10rpx 0 20rpx;
}
.crumb-back {
  font: 500 var(--fs-caption)/1 var(--sans);
  color: var(--rust);
  min-height: 44px; display: inline-flex; align-items: center;
}
.crumb-cur {
  font: 600 var(--fs-sub)/1 var(--sans);
  color: var(--ink);
}

/* ================= 免责 ================= */
.ai-ans { margin: 8rpx 0 18rpx; padding: 20rpx 22rpx; border-radius: 20rpx; background: rgba(255, 255, 255, .72); border: 2rpx solid var(--line-soft); }
.ai-off { background: rgba(243, 238, 228, .6); }
.ai-off-t { display: block; margin: 2rpx 0 14rpx; font: 400 max(24rpx, 12px)/1.6 var(--sans); color: var(--muted); }
/* 去设置：通栏胶囊（通栏更醒目）；箭头单独排、字号略大于文字并校垂直居中 */
.ai-off-btn { gap: 8rpx; }
.ai-off-go-t { font: 600 max(24rpx, 12px)/1.2 var(--sans); color: var(--rust-deep); }
/* 选择器要压过 .ai-btn text（字体简写会覆盖字号）：箭头按文字 1.5 倍左右取，视觉上才和中文等高 */
.ai-btn .ai-off-go-i { flex: none; font: 500 36rpx/1 var(--sans); color: var(--rust-deep); margin-top: -2rpx; }
.ai-head { display: flex; align-items: center; gap: 10rpx; margin-bottom: 10rpx; }
.ai-badge { font: 600 20rpx/1 var(--mono); color: #fff; background: var(--rust); border-radius: 8rpx; padding: 4rpx 10rpx; letter-spacing: 1rpx; }
.ai-t { font: 500 max(22rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.ai-btn { display: flex; align-items: center; justify-content: center; min-height: 72rpx; border-radius: 36rpx; background: var(--rust-soft); }
.ai-btn text { font: 600 max(24rpx, 12px)/1.2 var(--sans); color: var(--rust-deep); }
.ai-text { display: block; font: 400 max(26rpx, 13px)/1.7 var(--sans); color: var(--ink); white-space: pre-wrap; }
.ai-disc { display: block; margin-top: 8rpx; font: 400 max(20rpx, 11px)/1.4 var(--sans); color: var(--faint); }
.ai-act { display: inline-block; margin-top: 6rpx; font: 500 max(22rpx, 11px)/1.3 var(--sans); color: var(--rust-deep); }
.disc {
  display: block;
  padding: 22rpx 0 40rpx;
  text-align: center;
  font: 400 var(--fs-micro)/1.6 var(--sans);
  /* 这是「不作诊断、不开药」的医疗免责，全页最该读清的一句，.42 只有 2.53:1 */
  color: var(--faint);
}
.disc-org {
  display: block;
  padding: 0 0 40rpx;
  margin-top: -18rpx;
  text-align: center;
  font: 400 var(--fs-micro)/1.5 var(--mono);
  color: var(--faint);
}
/* 93 号：答案卡动作条 */
.ans-acts-row { display: flex; flex-wrap: wrap; gap: 14rpx; align-items: center; }
.ans-act {
  padding: 12rpx 22rpx; border-radius: 999rpx; border: 2rpx solid var(--line);
  font: 600 max(24rpx, 11px)/1 var(--sans); color: var(--ink); background: rgba(255,255,255,.6);
}
.ans-act.primary { background: var(--rust); color: #fff; border-color: var(--rust); }
/* 93 号：速查入口 / 需求 chips / 反馈 / 空态向导 */
.quick { margin: 18rpx 0 6rpx; }
.qk-bar { display: flex; flex-wrap: nowrap; align-items: stretch; gap: 12rpx; }
/* 三个速查入口等宽等高：原来按字数各自撑宽，换行容器里的 gap 回退还会让末项更高（用户截图） */
.qk-btn {
  flex: 1 1 0; min-width: 0; min-height: 64rpx; box-sizing: border-box;
  display: inline-flex; align-items: center; justify-content: center;
  padding: 12rpx 8rpx; border-radius: 999rpx; border: 2rpx solid var(--line);
  background: rgba(255,255,255,.6); font: 600 max(24rpx, 11px)/1.15 var(--sans); color: var(--ink);
  text-align: center; white-space: nowrap;
}
.qk-btn.on { background: var(--rust); color: #fff; border-color: var(--rust); }
.qk-panel { margin-top: 14rpx; padding: 18rpx 20rpx; border-radius: 16rpx; background: rgba(255,255,255,.62); border: 2rpx solid var(--line); }
.qk-h { display: block; font: 600 max(22rpx, 11px)/1.3 var(--sans); color: var(--muted); margin-bottom: 10rpx; }
.qk-chips { display: flex; flex-wrap: wrap; gap: 10rpx; }
.qk-chip { padding: 10rpx 20rpx; border-radius: 999rpx; background: var(--paper); border: 2rpx solid var(--line); font: 500 max(24rpx, 11px)/1.2 var(--sans); color: var(--ink); }
.rec-row { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; margin: 4rpx 0 16rpx; padding: 14rpx 20rpx; border-radius: 14rpx; background: rgba(255,255,255,.55); border: 2rpx solid var(--line); }
.rec-t { flex: 1; font: 400 max(22rpx, 11px)/1.4 var(--sans); color: var(--ink); }
.rec-go { font: 600 max(22rpx, 11px)/1.2 var(--sans); color: var(--rust-deep); }
.need-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10rpx; margin: 4rpx 0 14rpx; }
.need-h { font: 600 max(22rpx, 11px)/1.3 var(--sans); color: var(--muted); }
.need-chip { padding: 10rpx 20rpx; border-radius: 999rpx; background: var(--paper); border: 2rpx solid var(--line); font: 500 max(24rpx, 11px)/1.2 var(--sans); color: var(--ink); }
.fb-row { display: flex; align-items: center; flex-wrap: wrap; gap: 16rpx; margin: 6rpx 0 16rpx; }
.fb-t { font: 400 max(22rpx, 11px)/1.3 var(--sans); color: var(--faint); }
.fb-b { padding: 8rpx 18rpx; border-radius: 999rpx; border: 2rpx solid var(--line); font: 600 max(22rpx, 11px)/1.2 var(--sans); color: var(--rust-deep); background: rgba(255,255,255,.6); }
.wiz { margin-top: 10rpx; padding: 18rpx 20rpx; border-radius: 16rpx; background: rgba(255,255,255,.55); border: 2rpx solid var(--line); }
.wiz-h { display: block; font: 600 max(24rpx, 11px)/1.4 var(--sans); color: var(--ink); margin-bottom: 12rpx; }
.wiz-back { display: inline-block; font: 600 max(22rpx, 11px)/1.2 var(--sans); color: var(--rust-deep); margin-bottom: 10rpx; }
.wiz-chips { display: flex; flex-wrap: wrap; gap: 10rpx; }
.wiz-chip { padding: 10rpx 20rpx; border-radius: 999rpx; background: var(--paper); border: 2rpx solid var(--line); font: 500 max(24rpx, 11px)/1.2 var(--sans); color: var(--ink); }
</style>
