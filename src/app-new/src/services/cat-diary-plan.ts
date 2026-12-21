/**
 * cat-diary-plan.ts —— 猫的日记 / 周记卡的纯逻辑（B2；不碰 localStorage、不碰 i18n，node 可测）
 *
 * 原则：**只写当天真实记下的东西**。没有任何事实的一天 → 没有日记（空数组），
 * 绝不编「你回来晚了 / 它等了你一天 / 今天好累」。
 *
 * 一句话由「事实件」拼出来（facts），页面上展示的原句与事实小标同源 ——
 * 用户看得见这句话是从哪几件事来的。
 */

export type DiaryFollow = 'better' | 'same' | 'worse'

export type DiaryFact =
  | { k: 'feed'; n: number; times: string[] }
  | { k: 'sym'; sym: string; n: number }
  | { k: 'follow'; r: DiaryFollow; sym?: string }
  | { k: 'care'; kind: string }
  | { k: 'vaccine'; kind: string }
  | { k: 'expense'; cents: number; topCat: string; topCents: number }
  | { k: 'weight'; kg: number }
  | { k: 'memory'; text: string }
  | { k: 'note'; n: number }

export type DiaryDayInput = {
  /** 当天（本地日）喂食时间戳（毫秒） */
  feedTimes: number[]
  symptoms: { symptom: string; count?: number; at?: number }[]
  follow: DiaryFollow | null
  /** 跟进对应的症状码（如 vomit） */
  followSym?: string
  expenses: { cents: number; cat: string }[]
  /** 护理记录 kind 列表（deworm_in / deworm_out / nail / bath / brush） */
  cares: string[]
  /** 疫苗记录 kind 列表（core / rabies） */
  vaccines: string[]
  /** 体重 kg 列表（按时间升序） */
  weights: number[]
  /** 当天新记住的事实文本 */
  memories: string[]
  /** 其他备注条数（含非跟进的 note） */
  notes: number
}

/** 跟进备注 → 结果（写入时的界面语言可能是简/繁，两种都认；非跟进备注返回 null） */
export function parseFollowNote(note: string): DiaryFollow | null {
  const s = String(note || '')
  if (!/【跟进】|【跟進】/.test(s)) return null
  if (/已好转|已好轉/.test(s)) return 'better'
  if (/更糟/.test(s)) return 'worse'
  if (/还没好|還沒好/.test(s)) return 'same'
  return null
}

export function emptyDayInput(): DiaryDayInput {
  return { feedTimes: [], symptoms: [], follow: null, expenses: [], cares: [], vaccines: [], weights: [], memories: [], notes: 0 }
}

const CARE_ORDER = ['deworm_in', 'deworm_out', 'nail', 'bath', 'brush']
const CAT_ORDER = ['food', 'medical', 'supply', 'vaccine', 'grooming', 'other']

function hhmm(ts: number): string {
  const d = new Date(ts)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

/** 当天事实件（按造句顺序）：吃 → 症状 → 跟进 → 护理 → 疫苗 → 花费 → 体重 → 记忆 → 备注 */
export function diaryFactsOf(inp: DiaryDayInput): DiaryFact[] {
  const out: DiaryFact[] = []
  const feeds = (inp.feedTimes || []).filter(x => typeof x === 'number' && x > 0).sort((a, b) => a - b)
  if (feeds.length) out.push({ k: 'feed', n: feeds.length, times: feeds.slice(-4).map(hhmm) })

  const symMap = new Map<string, number>()
  for (const s of (inp.symptoms || [])) {
    if (!s || !s.symptom) continue
    const add = Math.max(1, Math.round(Number(s.count) || 1))
    symMap.set(s.symptom, (symMap.get(s.symptom) || 0) + add)
  }
  let symN = 0
  for (const [sym, n] of symMap) {
    if (symN >= 2) break
    out.push({ k: 'sym', sym, n })
    symN++
  }
  if (inp.follow && (inp.follow === 'better' || inp.follow === 'same' || inp.follow === 'worse')) {
    out.push({ k: 'follow', r: inp.follow, sym: inp.followSym || '' })
  }

  const seenCare = new Set<string>()
  for (const c of CARE_ORDER) {
    if ((inp.cares || []).includes(c) && !seenCare.has(c)) { seenCare.add(c); out.push({ k: 'care', kind: c }) }
  }
  const seenVac = new Set<string>()
  for (const v of (inp.vaccines || [])) {
    if (v && !seenVac.has(v)) { seenVac.add(v); out.push({ k: 'vaccine', kind: v }) }
  }

  const exps = (inp.expenses || []).filter(e => e && Number(e.cents) > 0)
  if (exps.length) {
    let total = 0
    const byCat = new Map<string, number>()
    for (const e of exps) { total += Math.round(e.cents); byCat.set(e.cat, (byCat.get(e.cat) || 0) + Math.round(e.cents)) }
    let topCat = ''
    let topCents = 0
    for (const c of CAT_ORDER) {
      const v = byCat.get(c) || 0
      if (v > topCents) { topCents = v; topCat = c }
    }
    if (!topCat) {
      // 未知分类：取金额最大的那个
      for (const [c, v] of byCat) if (v > topCents) { topCents = v; topCat = c }
    }
    out.push({ k: 'expense', cents: total, topCat: topCat || 'other', topCents })
  }

  const ws = (inp.weights || []).filter(x => typeof x === 'number' && isFinite(x) && x > 0)
  if (ws.length) out.push({ k: 'weight', kg: Math.round(ws[ws.length - 1] * 100) / 100 })

  let memN = 0
  for (const m of (inp.memories || [])) {
    const txt = String(m || '').trim()
    if (!txt) continue
    if (memN >= 2) break
    out.push({ k: 'memory', text: txt.slice(0, 18) })
    memN++
  }
  if ((inp.notes || 0) > 0) out.push({ k: 'note', n: Math.round(inp.notes) })
  return out
}

/* ==================== 周记卡（近 7 天汇总） ==================== */

export type WeekSummary = {
  /** 少于 2 天有记录 → 不出周记卡（凑数没意义） */
  show: boolean
  daysWithData: number
  feedCount: number
  feedDays: number
  symptomCount: number
  followBetter: number
  vaccineCount: number
  expenseCents: number
  topCat: string
  topCents: number
  careCount: number
  memoryCount: number
}

export function summarizeWeek(inputs: DiaryDayInput[]): WeekSummary {
  const sum: WeekSummary = {
    show: false, daysWithData: 0, feedCount: 0, feedDays: 0, symptomCount: 0, followBetter: 0, vaccineCount: 0,
    expenseCents: 0, topCat: '', topCents: 0, careCount: 0, memoryCount: 0,
  }
  const catMap = new Map<string, number>()
  for (const inp of (inputs || [])) {
    if (!inp) continue
    const facts = diaryFactsOf(inp)
    if (!facts.length) continue
    sum.daysWithData++
    for (const f of facts) {
      if (f.k === 'feed') { sum.feedCount += f.n; sum.feedDays++ }
      else if (f.k === 'sym') sum.symptomCount += f.n
      else if (f.k === 'follow' && f.r === 'better') sum.followBetter++
      else if (f.k === 'care') sum.careCount++
      else if (f.k === 'vaccine') sum.vaccineCount++
      else if (f.k === 'memory') sum.memoryCount++
      else if (f.k === 'expense') { sum.expenseCents += f.cents; catMap.set(f.topCat, (catMap.get(f.topCat) || 0) + f.cents) }
    }
  }
  for (const [c, v] of catMap) if (v > sum.topCents) { sum.topCents = v; sum.topCat = c }
  sum.show = sum.daysWithData >= 2
  return sum
}
