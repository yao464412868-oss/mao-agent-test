/**
 * share-cards.ts —— 3 张分享卡的数据（B2）：周记卡 / 本月账单卡 / 近 7 天对比卡
 *
 * 全部只读本机真实记录；没有数据的卡 available=false 并给出「为什么没有」的实话，
 * 不凑数、不显示「0 次」。渲染与保存/分享在 diary-card.ts。
 */
import { t } from '../locale'
import {
  formatMoney, listExpenses, expensesOfMonth, sumOfMonth, byCategory, budgetOf, budgetProgress, monthKeyOf,
  type Expense,
} from './expense'
import { weekSummary, weekRange, listDiary, composeDiaryText, collectDayInput, dayKeyOf } from './cat-diary'
import { diaryFactsOf } from './cat-diary-plan'
import { listFeedTimes } from './feeding'
import { listEvents } from './health-event'

export type ShareCard = {
  key: 'week' | 'bill' | 'compare'
  title: string
  subtitle: string
  lines: string[]
  rows: { l: string; r: string }[]
  days?: { date: string; text: string }[]
  available: boolean
  why: string
  foot: string
  brand: string
}

const CAT_KEYS: Record<string, string> = {
  food: 'expense.catFood', medical: 'expense.catMedical', supply: 'expense.catSupply',
  vaccine: 'expense.catVaccine', grooming: 'expense.catGrooming', other: 'expense.catOther',
}
function catWord(c: string): string { return t(CAT_KEYS[c] || 'expense.catOther') }

function fmtMd(ts: number): string {
  const d = new Date(ts)
  const dd = d.getMonth() + 1 + '月' + d.getDate() + '日'
  return d.getFullYear() === new Date().getFullYear() ? dd : d.getFullYear() + '年' + dd
}

function weekLinesOf(petId: string, now: number): { lines: string[]; show: boolean; daysWithData: number } {
  const w = weekSummary(petId, now)
  const out: string[] = []
  if (w.show) {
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
  }
  return { lines: out, show: w.show, daysWithData: w.daysWithData }
}

function buildWeek(petId: string, petName: string, now: number): ShareCard {
  const r = weekLinesOf(petId, now)
  const rg = weekRange(now)
  let days: { date: string; text: string }[] = []
  try {
    days = listDiary(petId).slice(0, 3).map(d => ({ date: fmtMd(new Date(d.d + 'T00:00:00').getTime()), text: composeDiaryText(d.facts) }))
  } catch { days = [] }
  return {
    key: 'week',
    title: t('diary.cardTitle'),
    subtitle: t('diary.cardRange', [petName, fmtMd(new Date(rg.from + 'T00:00:00').getTime()), fmtMd(new Date(rg.to + 'T00:00:00').getTime())]),
    lines: r.lines,
    rows: [],
    days,
    available: r.show,
    why: r.daysWithData > 0 ? t('diary.weekFew', [String(r.daysWithData)]) : t('diary.weekNone'),
    foot: t('diary.cardFoot'),
    brand: t('diary.cardBrand'),
  }
}

export type ShareFamily = { pets: { id: string; name: string }[]; byPet: Record<string, Expense[]> }

function buildBill(petId: string, petName: string, now: number, family?: ShareFamily): ShareCard {
  const mk = monthKeyOf(now)
  const d = new Date(now)
  const monthLabel = t('diary.billMonthFmt', [String(d.getFullYear()), String(d.getMonth() + 1)])
  const fam = !!(family && family.pets && family.pets.length > 1)
  let list: Expense[] = []
  if (fam) {
    for (const p of family!.pets) for (const e of (family!.byPet[p.id] || [])) list.push(e)
  } else {
    try { list = listExpenses(petId) } catch { list = [] }
  }
  const rowsOf = expensesOfMonth(list, mk)
  const total = sumOfMonth(list, mk)
  const cats = byCategory(list, mk)
  const lines: string[] = []
  const rows: { l: string; r: string }[] = []
  if (total > 0) {
    lines.push(t('diary.billTotal', [monthLabel, formatMoney(total), String(rowsOf.length)]))
    const elapsed = Math.max(1, d.getDate())
    lines.push(t('diary.billDayAvg', [formatMoney(Math.round(total / elapsed)), String(elapsed)]))
    if (cats.length) lines.push(t('diary.billTop', [catWord(cats[0].cat), formatMoney(cats[0].cents), String(cats[0].percent)]))
    if (fam) {
      // 各猫小计（只列有账的猫；0 笔不写「¥0」）
      for (const p of family!.pets) {
        const pl = family!.byPet[p.id] || []
        const pc = sumOfMonth(pl, mk)
        if (pc > 0) lines.push(t('diary.billPerPet', [p.name, formatMoney(pc), String(expensesOfMonth(pl, mk).length)]))
      }
      // 预算逐猫列，不合并
      for (const p of family!.pets) {
        let b = 0
        try { b = budgetOf(mk, p.id) } catch { b = 0 }
        if (b > 0) {
          const bp = budgetProgress(family!.byPet[p.id] || [], mk, b)
          if (bp.level === 'over') lines.push(t('diary.billOverPet', [p.name, formatMoney(b), String(Math.max(0, Math.round((bp.ratio - 1) * 100)))]))
          else lines.push(t('diary.billBudgetPet', [p.name, formatMoney(b), String(Math.round(bp.ratio * 100))]))
        }
      }
    } else {
      let budget = 0
      try { budget = budgetOf(mk, petId) } catch { budget = 0 }
      if (budget > 0) {
        const bp = budgetProgress(list, mk, budget)
        if (bp.level === 'over') lines.push(t('diary.billOver', [formatMoney(budget), String(Math.max(0, Math.round((bp.ratio - 1) * 100)))]))
        else lines.push(t('diary.billBudget', [formatMoney(budget), String(Math.round(bp.ratio * 100))]))
      }
    }
    for (const c of cats.slice(0, 4)) rows.push({ l: catWord(c.cat), r: formatMoney(c.cents) + ' · ' + c.percent + '%' })
  }
  return {
    key: 'bill',
    title: fam ? t('diary.billTitleFamily') : t('diary.billTitle'),
    subtitle: fam
      ? t('diary.billSubFamily', [String(family!.pets.length), monthLabel])
      : t('diary.billSub', [petName, monthLabel]),
    lines,
    rows,
    available: total > 0,
    why: fam ? t('diary.billNoneFamily') : t('diary.billNone'),
    foot: t('diary.cardFoot'),
    brand: t('diary.cardBrand'),
  }
}

function buildCompare(petId: string, petName: string, now: number): ShareCard {
  const DAY = 86400000
  const d = new Date(now)
  const day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const curA = day0 - 6 * DAY, curB = day0 + DAY
  const preA = day0 - 13 * DAY, preB = day0 - 6 * DAY
  const exps = (() => { try { return listExpenses(petId) } catch { return [] as Expense[] } })()
  const evs = (() => { try { return listEvents(petId) } catch { return [] as any[] } })()
  const stat = (a: number, b: number) => {
    let feed = 0
    try { feed = listFeedTimes(petId, a, b).length } catch { feed = 0 }
    let days = 0
    for (let ts = a; ts < b; ts += DAY) {
      try { if (diaryFactsOf(collectDayInput(petId, dayKeyOf(ts))).length > 0) days++ } catch { /* 忽略 */ }
    }
    let spend = 0
    for (const e of exps) if (e && e.at >= a && e.at < b) spend += Number(e.cents) || 0
    let sym = 0
    for (const e of evs) if (e && e.kind === 'symptom' && e.at >= a && e.at < b) sym += Math.max(1, Number(e.count) || 1)
    return { feed, days, spend, sym }
  }
  const cur = stat(curA, curB), pre = stat(preA, preB)
  const has = (cur.feed + pre.feed + cur.days + pre.days + cur.spend + pre.spend + cur.sym + pre.sym) > 0
  const rows = has ? [
    { l: t('diary.cmpFeed'), r: pre.feed + ' → ' + cur.feed },
    { l: t('diary.cmpDays'), r: pre.days + ' → ' + cur.days },
    { l: t('diary.cmpSpend'), r: formatMoney(pre.spend) + ' → ' + formatMoney(cur.spend) },
    { l: t('diary.cmpSym'), r: pre.sym + ' → ' + cur.sym },
  ] : []
  return {
    key: 'compare',
    title: t('diary.cmpTitle'),
    subtitle: t('diary.cmpSub', [petName, fmtMd(day0 - 6 * DAY), fmtMd(day0)]),
    lines: [],
    rows,
    available: has,
    why: t('diary.cmpNone'),
    foot: t('diary.cardFoot'),
    brand: t('diary.cardBrand'),
  }
}

export function buildShareCards(petId: string, petName: string, now = Date.now(), opts?: { family?: ShareFamily }): ShareCard[] {
  return [buildWeek(petId, petName, now), buildBill(petId, petName, now, opts && opts.family), buildCompare(petId, petName, now)]
}

/** 复制/分享用的纯文本版 */
export function cardPlainText(c: ShareCard): string {
  const out = [c.title, c.subtitle]
  for (const l of c.lines || []) out.push('· ' + l)
  for (const r of c.rows || []) out.push(r.l + '：' + r.r)
  if (c.days && c.days.length) for (const d of c.days) out.push(d.date + ' ' + d.text)
  return out.join('\n')
}
