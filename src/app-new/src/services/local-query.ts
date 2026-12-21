/**
 * local-query.ts —— 离线本地查询：把「自己记的数据」直接答出来
 *
 * 为什么要有：
 *   离线时模型不可用，但用户问「这个月花了多少」「上次吐是什么时候」「疫苗什么时候到期」
 *   这类问题，答案其实都在本地账本 / 健康事件 / 护理记录里 —— 纯本地聚合就能答，
 *   0 网络、0 编造、可单测。答不出来就说「没记过」，绝不猜测。
 *
 * 设计口径：
 *   · 只读本地数据；绝不写；默认只答「当前说话的那只猫」，明确说「所有猫」才汇总；
 *   · 问的是咨询（怎么办 / 要不要 / 正常吗…）不归这里，交回百科/安全链路；
 *   · 陈述句（「今天花了 89 买猫粮」「猫吐了」）不归这里，走记账/健康引导；
 *   · 主人在说自己（「我这个月买衣服花了多少」）不归这里；
 *   · 所有回答先给事实，再按需带猫名；空数据必须如实说「没记过」。
 *
 * 纯 TS：不引 uni / vue；now 由调用方传入（便于测试）。
 */

import {
  listExpenses, sumOfMonth, expensesOfMonth, byCategory, prevMonthKey, monthKeyOf,
  formatMoney, type ExpenseCat
} from './expense'
import { listEvents } from './health-event'
import { planOf as carePlanOf } from './care-plan'
import { planOf as vacPlanOf } from './vaccine-plan'
import { loadReminders, isLiveReminder, type Reminder } from './reminder-scheduler'

export type LocalQueryIntent = 'month_total' | 'cat_spend' | 'symptom_last' | 'care_due' | 'weight_last' | 'agenda'

export type LocalQueryCtx = {
  /** 测试可注入；默认 Date.now() */
  now?: number
  /** 当前说话猫的 id */
  petId: string
  petName?: string
  /** 家里全部猫（多猫时回答句首带猫名；「所有猫」时逐只列） */
  pets?: { id: string; name: string }[]
}

export type LocalQueryHit = {
  intent: LocalQueryIntent
  text: string
  facts: Record<string, string | number | boolean | null>
}

type Desc =
  | { intent: 'month_total'; mk: string; prev: boolean; all: boolean }
  | { intent: 'cat_spend'; mk: string; prev: boolean; cat: ExpenseCat; labelHans: string; labelHant: string; all: boolean }
  | { intent: 'symptom_last'; sym: 'vomit' | 'diarrhea' | 'not_eating' | 'lethargy' | 'urine' | 'scratch' | 'hairball' | 'sneeze' }
  | { intent: 'care_due'; kinds: Array<'deworm' | 'vaccine' | 'bath'>; which: 'all' | 'core' | 'rabies' | 'deworm_in' | 'deworm_out' | 'bath' }
  | { intent: 'weight_last' }
  | { intent: 'agenda'; tomorrow: boolean }

const DAY = 86400000

function isHant(): boolean {
  try { return localStorage.getItem('cat_locale_v1') === 'zh-Hant' } catch { return false }
}
function L(hans: string, hant: string): string { return isHant() ? hant : hans }

function day0(ts: number): number {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

function dateWord(at: number, now: number): string {
  const d = new Date(at)
  const base = `${d.getMonth() + 1}月${d.getDate()}日`
  return d.getFullYear() !== new Date(now).getFullYear() ? `${d.getFullYear()}年${base}` : base
}
function agoWord(at: number, now: number): string {
  const n = Math.round((day0(now) - day0(at)) / DAY)
  if (n <= 0) return L('今天', '今天')
  if (n === 1) return L('昨天', '昨天')
  return L(`${n}天前`, `${n}天前`)
}
function hhmm(at: number): string {
  const d = new Date(at)
  const p = (x: number) => (x < 10 ? '0' + x : String(x))
  return p(d.getHours()) + ':' + p(d.getMinutes())
}

const CAT_LABEL: Record<ExpenseCat, [string, string]> = {
  food: ['猫粮零食', '貓糧零食'],
  medical: ['看病买药', '看病買藥'],
  supply: ['用品', '用品'],
  vaccine: ['疫苗', '疫苗'],
  grooming: ['洗护美容', '洗護美容'],
  other: ['其他', '其他']
}

/* ==================== 文本分类（不读数据） ==================== */

const CONSULT_RE = /怎么办|怎麼辦|怎么治|怎麼治|要不要|该不该|該不該|正常吗|正常嗎|严不严重|嚴不嚴重|严重吗|嚴重嗎|吃什么药|吃什麼藥|为什么|為什麼|原因|该怎么|該怎麼|如何治|能治|会死|會死/
const OWNER_RE = /我|俺|本人/
const PET_CUE_RE = /猫|貓|它|牠|主子|毛孩子|咪|所有|全部|每只|每隻|几只|幾隻/

function hasQuestion(s: string): boolean {
  return /[?？]|多少|多少錢|多少钱|几|幾|吗|嗎|么|麼|呢|什么|什麼|啥|哪|几号|幾號|有没有|有沒有|一共|总共|總共|合计|合計/.test(s)
}

function catSpendDesc(s: string): Desc | null {
  if (!/(花了|花销|花銷|开销|開銷|支出|花费|花費|账单|帳單|用了多少)/.test(s)) return null
  if (!hasQuestion(s)) return null
  // 类别（按顺序，命中即停）
  let cat: ExpenseCat | null = null
  let lab: [string, string] = ['其他', '其他']
  const rules: Array<[RegExp, ExpenseCat, [string, string]]> = [
    [/疫苗|打针|打針|绝育|絕育/, 'vaccine', ['疫苗', '疫苗']],
    [/猫粮|貓糧|主粮|主糧|罐头|罐頭|零食|冻干|凍乾|猫条|貓條/, 'food', ['猫粮零食', '貓糧零食']],
    [/看病|医院|醫院|药|藥|检查|檢查|手术|手術|体检|體檢|门诊|門診|处方|處方/, 'medical', ['看病买药', '看病買藥']],
    [/猫砂|貓砂|玩具|用品|猫窝|貓窩|爬架|猫抓板|貓抓板|衣服|窝|窩/, 'supply', ['用品', '用品']],
    [/洗澡|美容|修甲|剪指甲|剃毛/, 'grooming', ['洗护美容', '洗護美容']],
    [/其他/, 'other', ['其他', '其他']]
  ]
  for (const [re, c, l] of rules) { if (re.test(s)) { cat = c; lab = l; break } }
  if (!cat) return null
  const prev = /上个月|上個月|上月/.test(s)
  // 月份：本月或上月；说了「去年/今年/这周」不接
  if (/去年|今年|前年|这周|這週|本周|上周|上週|昨天|前天/.test(s)) return null
  return {
    intent: 'cat_spend',
    mk: '',
    prev,
    cat,
    labelHans: lab[0],
    labelHant: lab[1],
    all: /所有|全部|每只|每隻|各猫|各貓/.test(s)
  }
}

function monthTotalDesc(s: string): Desc | null {
  if (!/(花了|花销|花銷|开销|開銷|支出|花费|花費|账单|帳單|用了多少)/.test(s)) return null
  if (!hasQuestion(s)) return null
  if (/去年|今年|前年|这周|這週|本周|上周|上週|昨天|前天/.test(s)) return null
  const prev = /上个月|上個月|上月/.test(s)
  return { intent: 'month_total', mk: '', prev, all: /所有|全部|每只|每隻|各猫|各貓/.test(s) }
}

const SYM_RULES: Array<[RegExp, 'vomit' | 'diarrhea' | 'not_eating' | 'lethargy' | 'urine' | 'scratch' | 'hairball' | 'sneeze']> = [
  [/吐毛球|毛球/, 'hairball'],
  [/不吃|没胃口|沒胃口|食欲|食慾|拒食|不太爱吃|不太愛吃/, 'not_eating'],
  [/没精神|沒精神|蔫|嗜睡|精神差|不爱动|不愛動|没劲|沒勁/, 'lethargy'],
  [/尿频|尿頻|尿血|尿不出|排尿|尿闭|尿閉/, 'urine'],
  [/抓挠|抓癢|抓痒/, 'scratch'],
  [/打喷嚏|打噴嚏|流鼻涕|咳嗽|鼻塞/, 'sneeze'],
  [/软便|軟便|拉稀|拉肚子|腹泻|腹瀉|稀便|便溏/, 'diarrhea'],
  [/吐|呕|嘔/, 'vomit']
]

function symptomDesc(s: string): Desc | null {
  const q = /(上次|上一次|上回|最近一次|什么时候|什麼時候|啥时候|啥時候|幾時|几点|幾點|几次|幾次|多少次|哪天|几号|幾號|有没有|有沒有|多久了)/.test(s)
  if (!q) return null
  if (/(多久.{0,2}一次|间隔|間隔|一般|正常|多少天)/.test(s)) return null
  for (const [re, sym] of SYM_RULES) if (re.test(s)) return { intent: 'symptom_last', sym }
  return null
}

function careDesc(s: string): Desc | null {
  const isVac = /疫苗|猫三联|貓三聯|狂犬|妙三多/.test(s)
  const isDew = /驱虫|驅蟲|体内驱|體內驅|外驱|外驅|内驱|內驅|跳蚤|蜱虫|蜱蟲/.test(s)
  const isBath = /洗澡/.test(s)
  if (!isVac && !isDew && !isBath) return null
  if (/(多久.{0,3}(一次|打|驱|驅|洗)|间隔|間隔|一般|多少钱|多少錢|哪种|哪種|副作用|几针|幾針|几联|幾聯|要不要|必须|必須|注意什么|注意什麼|怎么洗|怎麼洗|能洗|可以洗|洗澡水)/.test(s)) return null
  if (isBath && !isVac && !isDew) {
    const qb = /(上次|上一次|下次|下一次|到期|过期|過期|还有多久|還有多久|还有几天|還有幾天|该洗|該洗|该洗澡|該洗澡|洗了没|洗了沒|什么时候|什麼時候|啥时候|啥時候|吗|嗎|多久了)/.test(s)
    return qb ? { intent: 'care_due', kinds: ['bath'], which: 'bath' } : null
  }
  const q = /(上次|上一次|下次|下一次|到期|过期|過期|还有多久|還有多久|还有几天|還有幾天|该打|該打|该驱|該驅|打了没|打了沒|驱了没|驅了沒|什么时候|什麼時候|啥时候|啥時候|吗|嗎|多久了)/.test(s)
  if (!q) return null
  if (isVac && !isDew) {
    const which = (/狂犬/.test(s) ? 'rabies' : /猫三联|貓三聯|妙三多/.test(s) ? 'core' : 'all') as 'rabies' | 'core' | 'all'
    return { intent: 'care_due', kinds: ['vaccine'], which }
  }
  if (isDew && !isVac) {
    const which = (/体内|體內|内驱|內驅/.test(s) ? 'deworm_in' : /体外|體外|外驱|外驅|跳蚤|蜱虫|蜱蟲/.test(s) ? 'deworm_out' : 'all') as 'deworm_in' | 'deworm_out' | 'all'
    return { intent: 'care_due', kinds: ['deworm'], which }
  }
  return { intent: 'care_due', kinds: ['deworm', 'vaccine'], which: 'all' }
}

function weightDesc(s: string): Desc | null {
  if (!/(体重|體重|多重|胖了|瘦了|称重|稱重)/.test(s)) return null
  if (/(算正常|正常|标准|標準|合适|合適|算胖|算瘦|偏胖|偏瘦)/.test(s)) return null
  if (!/(多少|几|幾|多重|最近|上次|怎么样|怎麼樣|吗|嗎|呢|记录|紀錄|[?？])/.test(s)) return null
  return { intent: 'weight_last' }
}

function agendaDesc(s: string): Desc | null {
  if (!/(今天|今日|明天|明日|明早|明晚)/.test(s)) return null
  if (!/(提醒|待办|待辦|安排|计划|計劃|日程|要做|该做|該做|有什么事|有什麼事)/.test(s)) return null
  if (!/(什么|什麼|啥|哪些|吗|嗎|呢|有没有|有沒有|[?？])/.test(s)) return null
  if (/提醒我|记得|記得|别忘|別忘|帮我记|幫我記|叫我/.test(s)) return null
  return { intent: 'agenda', tomorrow: /明天|明日|明早|明晚/.test(s) }
}

function classify(raw: string): Desc | null {
  const s = String(raw || '').trim()
  if (!s || s.length > 60) return null
  if (CONSULT_RE.test(s)) return null
  const hasPetCue = PET_CUE_RE.test(s)
  // 主人在问自己的开销 / 健康（没提猫）
  if (OWNER_RE.test(s) && !hasPetCue && !/明天|今天/.test(s)) return null
  if (/我/.test(s) && !hasPetCue && !/(提醒|待办|待辦|安排|日程)/.test(s)) return null
  // 顺序：类别消费 → 总消费 → 症状 → 护理 → 体重 → 日程
  return catSpendDesc(s) || monthTotalDesc(s) || symptomDesc(s) || careDesc(s) || weightDesc(s) || agendaDesc(s)
}

/** 快速判断是否需要走本地查询（供 detectTodo 提前让路；不读数据） */
export function isLocalQuery(text: string): boolean {
  try { return classify(text) !== null } catch { return false }
}

/* ==================== 回答 ==================== */

function multiPrefix(ctx: LocalQueryCtx): string {
  return (ctx.pets && ctx.pets.length > 1 && ctx.petName) ? ctx.petName + '：' : ''
}

/** 多猫时，在当前猫的回答后追加一句全家合计（只列有账的猫；单猫返回空串） */
function familyTail(ctx: LocalQueryCtx, mk: string, cat?: ExpenseCat): string {
  const pets = ctx.pets || []
  if (pets.length <= 1) return ''
  let total = 0
  const parts: string[] = []
  for (const c of pets) {
    const list = listExpenses(c.id)
    const s = cat
      ? expensesOfMonth(list, mk).filter(e => e.cat === cat).reduce((a, e) => a + e.cents, 0)
      : sumOfMonth(list, mk)
    if (s > 0) { total += s; parts.push(`${c.name || L('这只', '這隻')} ${formatMoney(s)}`) }
  }
  if (total <= 0) return ''
  return `${L('，', '，')}${pets.length}${L('只猫合计', '隻貓合計')}${formatMoney(total)}（${parts.join(L('、', '、'))}）`
}

function answerMonthTotal(d: Extract<Desc, { intent: 'month_total' }>, ctx: LocalQueryCtx, now: number): LocalQueryHit {
  const prefix = multiPrefix(ctx)
  const monthWord = d.prev ? L('上个月', '上個月') : L('这个月', '這個月')
  const mk = d.prev ? prevMonthKey(monthKeyOf(now)) : monthKeyOf(now)
  const cats = (d.all && ctx.pets && ctx.pets.length) ? ctx.pets : [{ id: ctx.petId, name: ctx.petName || '' }]

  if (d.all && cats.length > 1) {
    let total = 0
    const parts: string[] = []
    for (const c of cats) {
      const list = listExpenses(c.id)
      const s = sumOfMonth(list, mk)
      if (s > 0) { total += s; parts.push(`${c.name || L('这只', '這隻')} ${formatMoney(s)}`) }
    }
    if (total <= 0) {
      return { intent: 'month_total', text: `${monthWord}${L('所有猫都还没记过账', '所有貓都還沒記過帳')}`, facts: { total: 0, month: mk } }
    }
    return { intent: 'month_total', text: `${monthWord}${L('所有猫一共花了', '所有貓一共花了')}${formatMoney(total)}：${parts.join(L('、', '、'))}。`, facts: { total, month: mk } }
  }

  const list = listExpenses(ctx.petId)
  const rows = expensesOfMonth(list, mk)
  const sum = sumOfMonth(list, mk)
  if (!rows.length || sum <= 0) {
    return { intent: 'month_total', text: `${prefix}${monthWord}${L('还没记过账', '還沒記過帳')}。`, facts: { total: 0, month: mk } }
  }
  let out = `${prefix}${monthWord}${L('一共花了', '一共花了')}${formatMoney(sum)}（${rows.length}${L('笔', '筆')}）`
  const catsRank = byCategory(list, mk)
  if (catsRank.length && catsRank[0].cents > 0) {
    const lab = CAT_LABEL[catsRank[0].cat]
    out += `，${L('最大头是', '最大頭是')}${isHant() ? lab[1] : lab[0]}${formatMoney(catsRank[0].cents)}`
  }
  if (!d.prev) {
    const cmp = compareWithPrevLocal(list, mk)
    if (cmp && cmp.diff !== 0) {
      out += `，${L('比上月', '比上月')}${cmp.diff > 0 ? L('多', '多') : L('少', '少')}${formatMoney(Math.abs(cmp.diff))}`
    }
  }
  out += familyTail(ctx, mk) + '。'
  return { intent: 'month_total', text: out, facts: { total: sum, count: rows.length, month: mk } }
}

function compareWithPrevLocal(list: ReturnType<typeof listExpenses>, mk: string): { prev: number; diff: number } | null {
  const prevRows = expensesOfMonth(list, prevMonthKey(mk))
  if (!prevRows.length) return null
  const prev = prevRows.reduce((s, e) => s + e.cents, 0)
  return { prev, diff: sumOfMonth(list, mk) - prev }
}

function answerCatSpend(d: Extract<Desc, { intent: 'cat_spend' }>, ctx: LocalQueryCtx, now: number): LocalQueryHit {
  const prefix = multiPrefix(ctx)
  const monthWord = d.prev ? L('上个月', '上個月') : L('这个月', '這個月')
  const mk = d.prev ? prevMonthKey(monthKeyOf(now)) : monthKeyOf(now)
  const label = isHant() ? d.labelHant : d.labelHans

  if (d.all && ctx.pets && ctx.pets.length > 1) {
    let total = 0
    const parts: string[] = []
    for (const c of ctx.pets) {
      const list = listExpenses(c.id)
      const row = expensesOfMonth(list, mk).filter(e => e.cat === d.cat).reduce((s, e) => s + e.cents, 0)
      if (row > 0) { total += row; parts.push(`${c.name} ${formatMoney(row)}`) }
    }
    if (!parts.length) return { intent: 'cat_spend', text: `${monthWord}${L('没记到', '沒記到')}${label}${L('的账', '的帳')}。`, facts: { total: 0, month: mk, cat: d.cat } }
    return { intent: 'cat_spend', text: `${monthWord}${label}${L('所有猫共花了', '所有貓共花了')}${formatMoney(total)}：${parts.join('、')}。`, facts: { total, month: mk, cat: d.cat } }
  }

  const list = listExpenses(ctx.petId)
  const rows = expensesOfMonth(list, mk).filter(e => e.cat === d.cat)
  const sum = rows.reduce((s, e) => s + e.cents, 0)
  if (!rows.length || sum <= 0) {
    return { intent: 'cat_spend', text: `${prefix}${monthWord}${L('没记到', '沒記到')}${label}${L('的账', '的帳')}。`, facts: { total: 0, month: mk, cat: d.cat } }
  }
  const total = sumOfMonth(list, mk)
  const pct = total > 0 ? Math.round((sum * 100) / total) : 0
  const out = `${prefix}${monthWord}${label}${L('花了', '花了')}${formatMoney(sum)}，${rows.length}${L('笔', '筆')}` +
    (pct > 0 ? L(`，占本月${pct}%`, `，占本月${pct}%`) : '') + familyTail(ctx, mk, d.cat) + '。'
  return { intent: 'cat_spend', text: out, facts: { total: sum, count: rows.length, month: mk, cat: d.cat, percent: pct } }
}

const SYM_LABEL: Record<string, [string, string]> = {
  vomit: ['吐', '吐'],
  diarrhea: ['软便/拉稀', '軟便／拉稀'],
  not_eating: ['不吃东西', '不吃東西'],
  lethargy: ['没精神', '沒精神'],
  urine: ['排尿异常', '排尿異常'],
  scratch: ['抓挠', '抓癢'],
  hairball: ['吐毛球', '吐毛球'],
  sneeze: ['打喷嚏/流鼻涕', '打噴嚏／流鼻涕']
}

function answerSymptom(d: Extract<Desc, { intent: 'symptom_last' }>, ctx: LocalQueryCtx, now: number): LocalQueryHit {
  const prefix = multiPrefix(ctx)
  const lab = isHant() ? SYM_LABEL[d.sym][1] : SYM_LABEL[d.sym][0]
  const evs = listEvents(ctx.petId).filter(e => e.kind === 'symptom' && e.symptom === d.sym)
  if (!evs.length) {
    return { intent: 'symptom_last', text: `${prefix}${L(`记录里没查到${lab}，可能还没记。`, `紀錄裡沒查到${lab}，可能還沒記。`)}`, facts: { found: false, symptom: d.sym } }
  }
  const sorted = evs.slice().sort((a, b) => a.at - b.at)
  const lastAt = sorted[sorted.length - 1].at
  let times = 0
  const days = new Set<string>()
  for (const e of sorted) {
    times += Math.max(1, Number((e as any).count) || 1)
    const dd = new Date(e.at)
    days.add(`${dd.getFullYear()}-${dd.getMonth()}-${dd.getDate()}`)
  }
  let out = `${prefix}${L('上次', '上次')}${lab}${L('是', '是')}${dateWord(lastAt, now)}（${agoWord(lastAt, now)}），${L('记录里共', '紀錄裡共')}${times}${L('次', '次')}`
  if (days.size > 1) out += L(`，分${days.size}天`, `，分${days.size}天`)
  const recent7 = sorted.filter(e => now - e.at <= 7 * DAY && e.at <= now)
    .reduce((n, e) => n + Math.max(1, Number((e as any).count) || 1), 0)
  if (recent7 > 0 && days.size > 1) out += L(`，近7天${recent7}次`, `，近7天${recent7}次`)
  out += '。'
  return { intent: 'symptom_last', text: out, facts: { found: true, symptom: d.sym, lastAt, daysAgo: Math.round((day0(now) - day0(lastAt)) / DAY), times } }
}

function answerCare(d: Extract<Desc, { intent: 'care_due' }>, ctx: LocalQueryCtx, now: number): LocalQueryHit {
  const prefix = multiPrefix(ctx)
  const parts: string[] = []
  if (d.kinds.includes('deworm')) {
    const kinds: Array<'deworm_in' | 'deworm_out'> = d.which === 'deworm_in' ? ['deworm_in'] : d.which === 'deworm_out' ? ['deworm_out'] : ['deworm_in', 'deworm_out']
    for (const k of kinds) {
      const lab = k === 'deworm_in' ? L('体内驱虫', '體內驅蟲') : L('体外驱虫', '體外驅蟲')
      const p = carePlanOf(k, ctx.petId, now)
      if (!p) { parts.push(`${lab}${L('还没记过，排不出下次', '還沒記過，排不出下次')}`); continue }
      if (p.daysLeft > 0) {
        parts.push(`${lab}${L('上次', '上次')}${dateWord(p.lastAt || 0, now)}，${L('下次', '下次')}${dateWord(p.nextAt, now)}${L('，还有', '，還有')}${p.daysLeft}${L('天', '天')}`)
      } else if (p.daysLeft === 0) {
        parts.push(`${lab}${L('今天到期', '今天到期')}（${L('上次', '上次')}${dateWord(p.lastAt || 0, now)}）`)
      } else {
        parts.push(`${lab}${L('上次', '上次')}${dateWord(p.lastAt || 0, now)}，${L('下次', '下次')}${dateWord(p.nextAt, now)}，${L('已过期', '已過期')}${-p.daysLeft}${L('天', '天')}`)
      }
    }
  }
  if (d.kinds.includes('vaccine')) {
    const kinds: Array<'core' | 'rabies'> = d.which === 'core' ? ['core'] : d.which === 'rabies' ? ['rabies'] : ['core', 'rabies']
    for (const k of kinds) {
      const lab = k === 'core' ? L('猫三联', '貓三聯') : L('狂犬疫苗', '狂犬疫苗')
      const p = vacPlanOf(k, ctx.petId, now)
      if (p.state === 'unknown') { parts.push(`${lab}${L('还没记过，算不出下次', '還沒記過，算不出下次')}`); continue }
      if (p.state === 'seriesDue') {
        parts.push(`${lab}${L(`系列还没打完（已记${p.shots}针），该打下一针了`, `系列還沒打完（已記${p.shots}針），該打下一針了`)}`)
      } else if (p.state === 'annualDue') {
        parts.push(`${lab}${L('年度加强该打了', '年度加強該打了')}${p.lastAt ? '（' + L('上次', '上次') + dateWord(p.lastAt, now) + '）' : ''}`)
      } else {
        const dl = p.daysLeft == null ? 0 : p.daysLeft
        parts.push(`${lab}${L('下次', '下次')}${p.nextAt ? dateWord(p.nextAt, now) : ''}${dl > 0 ? L(`，还有${dl}天`, `，還有${dl}天`) : dl === 0 ? L('，就是今天', '，就是今天') : ''}`)
      }
    }
  }
  if (d.kinds.includes('bath')) {
    const lab = L('洗澡', '洗澡')
    const p = carePlanOf('bath', ctx.petId, now)
    if (!p) { parts.push(`${lab}${L('还没记过，排不出下次', '還沒記過，排不出下次')}`) }
    else if (p.daysLeft > 0) {
      parts.push(`${lab}${L('上次', '上次')}${dateWord(p.lastAt || 0, now)}，${L('下次', '下次')}${dateWord(p.nextAt, now)}${L('，还有', '，還有')}${p.daysLeft}${L('天', '天')}`)
    } else if (p.daysLeft === 0) {
      parts.push(`${lab}${L('今天到期', '今天到期')}（${L('上次', '上次')}${dateWord(p.lastAt || 0, now)}）`)
    } else {
      parts.push(`${lab}${L('上次', '上次')}${dateWord(p.lastAt || 0, now)}，${L('下次', '下次')}${dateWord(p.nextAt, now)}，${L('已过期', '已過期')}${-p.daysLeft}${L('天', '天')}`)
    }
  }
  return { intent: 'care_due', text: `${prefix}${parts.join('；')}。`, facts: { kinds: d.kinds.join(','), which: d.which } }
}

function answerWeight(ctx: LocalQueryCtx, now: number): LocalQueryHit {
  const prefix = multiPrefix(ctx)
  const evs = listEvents(ctx.petId)
    .filter(e => e.kind === 'weight' && typeof (e as any).weightKg === 'number' && Number.isFinite((e as any).weightKg))
    .slice().sort((a, b) => a.at - b.at)
  if (!evs.length) {
    return { intent: 'weight_last', text: `${prefix}${L('还没记过体重。', '還沒記過體重。')}`, facts: { found: false } }
  }
  const last = evs[evs.length - 1]
  const w0 = Number((last as any).weightKg)
  const fmt = (n: number) => String(Math.round(n * 100) / 100)
  let out = `${prefix}${L('最近一次体重是', '最近一次體重是')}${dateWord(last.at, now)} ${fmt(w0)}kg`
  const prev = evs.length > 1 ? evs[evs.length - 2] : null
  if (prev) {
    const w1 = Number((prev as any).weightKg)
    const diff = w0 - w1
    out += L(`，上次（${dateWord(prev.at, now)} ${fmt(w1)}kg）`, `，上次（${dateWord(prev.at, now)} ${fmt(w1)}kg）`)
    if (Math.abs(diff) < 0.05) out += L('，基本持平', '，基本持平')
    else out += L(`，比上次${diff > 0 ? '重' : '轻'}了${fmt(Math.abs(diff))}kg`, `，比上次${diff > 0 ? '重' : '輕'}了${fmt(Math.abs(diff))}kg`)
  }
  out += '。'
  return { intent: 'weight_last', text: out, facts: { found: true, kg: w0, lastAt: last.at, prevKg: prev ? Number((prev as any).weightKg) : null } }
}

function answerAgenda(d: Extract<Desc, { intent: 'agenda' }>, ctx: LocalQueryCtx, now: number): LocalQueryHit {
  const startDay = day0(now) + (d.tomorrow ? DAY : 0)
  const endDay = startDay + DAY
  const all = loadReminders().filter(r => (r.petId || 'legacy') === ctx.petId && isLiveReminder(r, now))
  const items: Array<{ at: number; title: string }> = []
  for (const r of all as Reminder[]) {
    let at = r.remindAt
    if (at >= startDay && at < endDay) {
      // 在范围内
    } else if ((r.repeat === 'daily' || r.repeat === 'weekly') && at < startDay) {
      const step = (r.repeat === 'daily' ? Math.max(1, Number(r.intervalDays) || 1) : Math.max(7, Number(r.intervalDays) || 7)) * DAY
      // 投影到目标日同一时刻；repeat 为 daily 时步长按 intervalDays
      const rd = new Date(r.remindAt)
      const cand = new Date(startDay)
      cand.setHours(rd.getHours(), rd.getMinutes(), 0, 0)
      let ct = cand.getTime()
      if (ct < at) ct += Math.ceil((at - ct) / step) * step
      const okDaily = r.repeat === 'daily'
      const okWeekly = r.repeat === 'weekly' && new Date(ct).getDay() === rd.getDay()
      if ((okDaily || okWeekly) && ct >= startDay && ct < endDay) at = ct
      else continue
    } else continue
    if (!d.tomorrow && at < now) continue
    if (r.until && at > r.until) continue
    items.push({ at, title: String(r.title || '').slice(0, 12) })
  }
  items.sort((a, b) => a.at - b.at)
  const dayWord = d.tomorrow ? L('明天', '明天') : L('今天', '今天')
  if (!items.length) {
    return { intent: 'agenda', text: `${dayWord}${L('没有记下的提醒。', '沒有記下的提醒。')}`, facts: { count: 0, day: d.tomorrow ? 'tomorrow' : 'today' } }
  }
  const body = items.map(i => `${hhmm(i.at)} ${i.title}`).join(L('、', '、'))
  return { intent: 'agenda', text: `${dayWord}${L('有', '有')}${items.length}${L('件', '件')}：${body}。`, facts: { count: items.length, day: d.tomorrow ? 'tomorrow' : 'today' } }
}

/** 主入口：不是本地查询 / 出错 → 返回 null（调用方继续原链路） */
export function answerLocalQuery(text: string, ctx: LocalQueryCtx): LocalQueryHit | null {
  try {
    const d = classify(text)
    if (!d) return null
    const now = ctx.now || Date.now()
    switch (d.intent) {
      case 'month_total': return answerMonthTotal(d, ctx, now)
      case 'cat_spend': return answerCatSpend(d, ctx, now)
      case 'symptom_last': return answerSymptom(d, ctx, now)
      case 'care_due': return answerCare(d, ctx, now)
      case 'weight_last': return answerWeight(ctx, now)
      case 'agenda': return answerAgenda(d, ctx, now)
      default: return null
    }
  } catch { return null }
}
