/**
 * cat-diary.ts —— 猫的日记运行态（B2）
 *
 * 存储：cat_diary_v1 = { v:1, byPet: { [petId]: { 'YYYY-MM-DD': { facts: DiaryFact[], genAt } } } }
 *   · 只存「事实件」（语言无关的码与数字），句子在展示时由 composeDiaryText(facts) 现拼：
 *     切语言 / 币别（¥ ↔ NT$）时旧日记也跟着变，不会把某天的语言钉死。
 *   · 懒生成：refreshDiary 补「今天」（跟着当天数据更新，没数据就删掉今天的）+
 *     最近 6 天里还缺的过去日子（首次生成即冻结——日记是当天写下的，之后补记/删记录不改旧句）。
 *   · 没有任何真实记录的一天 → 不生成条目。按猫保留最近 120 天；随备份走。
 */
import { rawGet, rawSet } from './store'
import { t } from '../locale'
import { formatMoney } from './expense'
import { readMemories } from './cat-memory'
import {
  diaryFactsOf, summarizeWeek, emptyDayInput, parseFollowNote,
  type DiaryDayInput, type DiaryFact, type DiaryFollow, type WeekSummary,
} from './cat-diary-plan'

export const DIARY_KEY = 'cat_diary_v1'
const CAP_DAYS = 120
const BACKFILL_DAYS = 7

export type DiaryDay = { d: string; facts: DiaryFact[]; genAt: number }
type StoredDay = { facts: DiaryFact[]; genAt: number }
type Book = { v: 1; byPet: Record<string, Record<string, StoredDay>> }

function readJson(key: string): any {
  try { const r = rawGet(key); return r ? JSON.parse(r) : null } catch { return null }
}

export function dayKeyOf(ts: number): string {
  const d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

/** 'YYYY-MM-DD' → 当天本地 [0点, 次日0点) 时间戳；非法返回 null */
export function dayBounds(ymd: string): [number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''))
  if (!m) return null
  const y = Number(m[1]), mo = Number(m[2]), da = Number(m[3])
  const a = new Date(y, mo - 1, da, 0, 0, 0, 0)
  if (a.getFullYear() !== y || a.getMonth() !== mo - 1 || a.getDate() !== da) return null
  const b = new Date(y, mo - 1, da + 1, 0, 0, 0, 0)
  return [a.getTime(), b.getTime()]
}

/** 周记卡口径：近 7 天（含今天）滚动：from = 6 天前 ymd，to = 今天 ymd */
export function weekRange(now = Date.now()): { from: string; to: string } {
  return { from: dayKeyOf(now - 6 * 86400000), to: dayKeyOf(now) }
}

/* ==================== 当天数据收集（只读真实记录） ==================== */

function readFeedLog(petId: string): number[] {
  const b = readJson('cat_fed_v1')
  const rec = b && b[petId]
  return rec && Array.isArray(rec.log) ? rec.log.filter((x: any) => typeof x === 'number' && x > 0) : []
}

function readHealth(petId: string): any[] {
  const all = readJson('cat_health_v1')
  return Array.isArray(all) ? all.filter((e: any) => e && e.petId === petId && typeof e.at === 'number') : []
}

function readExpenses(petId: string): any[] {
  const v2 = readJson('cat_expenses_v2')
  const list = v2 && v2.byPet && Array.isArray(v2.byPet[petId]) ? v2.byPet[petId] : []
  return list.filter((e: any) => e && typeof e.at === 'number' && Number(e.cents) > 0)
}

function readCare(petId: string): any[] {
  const all = readJson('cat_care_log_v1')
  return Array.isArray(all) ? all.filter((e: any) => e && e.petId === petId && typeof e.at === 'number' && e.kind) : []
}

function readShots(petId: string): any[] {
  const all = readJson('cat_vaccine_v1')
  return Array.isArray(all) ? all.filter((e: any) => e && e.petId === petId && typeof e.at === 'number' && e.kind) : []
}

/** 把「某天」的真实记录收成 DiaryDayInput（纯数据，不写库） */
export function collectDayInput(petId: string, ymd: string): DiaryDayInput {
  const inp = emptyDayInput()
  const bd = dayBounds(ymd)
  if (!bd) return inp
  const a = bd[0]
  const b = bd[1]
  const inDay = (ts: number) => typeof ts === 'number' && ts >= a && ts < b
  inp.feedTimes = readFeedLog(petId).filter(inDay)

  const allEv = readHealth(petId)
  const evs = allEv.filter(e => inDay(e.at)).sort((x, y) => x.at - y.at)
  for (const e of evs) {
    if (e.kind === 'symptom' && e.symptom) inp.symptoms.push({ symptom: String(e.symptom), count: e.count, at: e.at })
    else if (e.kind === 'weight' && Number(e.weightKg) > 0) inp.weights.push(Number(e.weightKg))
  }

  // 跟进结果：优先结构化 cat_health_followup_v1.done（evId → {a, at}；closed 不算回答）；
  // 老数据/降级：当天 note 里带【跟进】前缀的也认（两套并存时结构化优先）
  let followAt = 0
  try {
    const fu = readJson('cat_health_followup_v1')
    const done = (fu && fu.done) || {}
    for (const id of Object.keys(done)) {
      const rec = done[id]
      if (!rec || !rec.at || !inDay(rec.at)) continue
      const ans = rec.a
      if (ans !== 'better' && ans !== 'same' && ans !== 'worse') continue
      if (rec.at >= followAt) {
        followAt = rec.at
        inp.follow = ans as DiaryFollow
        const ev = allEv.find((x: any) => x && x.id === id)
        inp.followSym = ev && ev.symptom ? String(ev.symptom) : ''
      }
    }
  } catch { /* 忽略 */ }
  for (const e of evs) {
    if (e.kind !== 'note') continue
    const f = parseFollowNote(e.note)
    if (f) { if (!inp.follow && e.at >= followAt) { inp.follow = f; followAt = e.at } }
    else inp.notes++
  }

  for (const x of readExpenses(petId)) if (inDay(x.at)) inp.expenses.push({ cents: Number(x.cents), cat: String(x.cat || 'other') })
  for (const x of readCare(petId)) if (inDay(x.at)) inp.cares.push(String(x.kind))
  for (const x of readShots(petId)) if (inDay(x.at)) inp.vaccines.push(String(x.kind))
  try {
    const mems = readMemories(petId)
    for (const m of mems) if (m && !m.wrongAt && m.kind !== 'watching' && typeof m.at === 'number' && inDay(m.at) && m.text) inp.memories.push(m.text)
  } catch { /* 忽略 */ }
  return inp
}

/* ==================== 造句（i18n 拼接） ==================== */

const SYM_KEYS: Record<string, string> = {
  vomit: 'diary.symVomit', diarrhea: 'diary.symDiarrhea', not_eating: 'diary.symNotEating', lethargy: 'diary.symLethargy',
  urine: 'diary.symUrine', scratch: 'diary.symScratch', hairball: 'diary.symHairball', sneeze: 'diary.symSneeze',
}
const SYM_NOUN_KEYS: Record<string, string> = {
  vomit: 'diary.symNounVomit', diarrhea: 'diary.symNounDiarrhea', not_eating: 'diary.symNounNotEating', lethargy: 'diary.symNounLethargy',
  urine: 'diary.symNounUrine', scratch: 'diary.symNounScratch', hairball: 'diary.symNounHairball', sneeze: 'diary.symNounSneeze',
}
const CARE_KEYS: Record<string, string> = {
  deworm_in: 'diary.careDewormIn', deworm_out: 'diary.careDewormOut', nail: 'diary.careNail', bath: 'diary.careBath', brush: 'diary.careBrush',
}
const VAC_KEYS: Record<string, string> = { core: 'diary.vacCore', rabies: 'diary.vacRabies' }
const CAT_KEYS: Record<string, string> = {
  food: 'expense.catFood', medical: 'expense.catMedical', supply: 'expense.catSupply',
  vaccine: 'expense.catVaccine', grooming: 'expense.catGrooming', other: 'expense.catOther',
}
function tOr(key: string, fallbackKey: string, args?: (string | number)[]): string {
  if (key) {
    const v = t(key, args)
    if (v && v !== key) return v
  }
  if (fallbackKey && fallbackKey !== key) {
    const f = t(fallbackKey, args)
    if (f && f !== fallbackKey) return f
  }
  return ''
}
export function symNounOf(code?: string): string {
  const k = SYM_NOUN_KEYS[String(code || '')] || ''
  const v = k ? t(k) : ''
  return v && v !== k ? v : t('diary.symNounOther')
}

export function composeDiaryText(facts: DiaryFact[]): string {
  const parts: string[] = []
  for (const f of (facts || []).slice(0, 5)) {
    let s = ''
    if (f.k === 'feed') s = tOr('diary.cFeed', 'diary.cFeed', [String(f.n), f.times.join(t('diary.timeSep'))])
    else if (f.k === 'sym') s = tOr(SYM_KEYS[f.sym] || '', 'diary.symOther', [String(f.n)])
    else if (f.k === 'follow') {
      const k = f.r === 'better' ? 'diary.cFollowBetter' : f.r === 'same' ? 'diary.cFollowSame' : 'diary.cFollowWorse'
      s = tOr(k, 'diary.cFollowSame', [symNounOf(f.sym)])
    }
    else if (f.k === 'care') s = tOr(CARE_KEYS[f.kind] || '', 'diary.careOther')
    else if (f.k === 'vaccine') s = tOr('diary.cVaccine', 'diary.cVaccine', [tOr(VAC_KEYS[f.kind] || '', 'diary.careOther')])
    else if (f.k === 'expense') s = tOr('diary.cExpense', 'diary.cExpense', [formatMoney(f.cents), tOr(CAT_KEYS[f.topCat] || '', 'expense.catOther')])
    else if (f.k === 'weight') s = tOr('diary.cWeight', 'diary.cWeight', [String(f.kg)])
    else if (f.k === 'memory') s = tOr('diary.cMemory', 'diary.cMemory', [f.text])
    else if (f.k === 'note') s = tOr('diary.cNote', 'diary.cNote', [String(f.n)])
    if (s) parts.push(s)
  }
  if (!parts.length) return ''
  return tOr('diary.sentence', 'diary.sentence', [parts.join(t('diary.join'))])
}

/* ==================== 读写 ==================== */

function readBook(): Book {
  const b = readJson(DIARY_KEY)
  if (b && typeof b === 'object' && b.byPet && typeof b.byPet === 'object') return { v: 1, byPet: b.byPet }
  return { v: 1, byPet: {} }
}

function writeBook(b: Book): void {
  try { rawSet(DIARY_KEY, JSON.stringify(b)) } catch { /* 隐私模式 */ }
}

export function listDiary(petId: string, limit = CAP_DAYS): DiaryDay[] {
  const book = readBook()
  const m = book.byPet[petId] || {}
  return Object.keys(m)
    .map(k => ({ d: k, facts: (m[k] && Array.isArray(m[k].facts)) ? m[k].facts : [], genAt: (m[k] && m[k].genAt) || 0 }))
    .filter(x => x.facts.length > 0)
    .sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0))
    .slice(0, limit)
}

/**
 * 补日记：今天（跟着当天数据更新 / 没数据就删掉今天的）+ 最近 6 天缺的过去日子（首次生成即冻结）。
 * 返回是否写过盘。
 */
export function refreshDiary(petId: string, now = Date.now()): boolean {
  if (!petId) return false
  const book = readBook()
  const m: Record<string, StoredDay> = book.byPet[petId] || {}
  let changed = false
  const build = (ymd: string): StoredDay | null => {
    const facts = diaryFactsOf(collectDayInput(petId, ymd))
    if (!facts.length) return null
    return { facts, genAt: Date.now() }
  }
  // 今天：每次按真实数据重算（数据变了才写）
  const today = dayKeyOf(now)
  const todayEntry = build(today)
  if (todayEntry) {
    const old = m[today]
    if (!old || JSON.stringify(old.facts) !== JSON.stringify(todayEntry.facts)) { m[today] = todayEntry; changed = true }
  } else if (m[today]) {
    delete m[today]; changed = true
  }
  // 过去 6 天里还缺的（冻结：已经有就不动）
  for (let i = 1; i <= BACKFILL_DAYS - 1; i++) {
    const ymd = dayKeyOf(now - i * 86400000)
    if (m[ymd]) continue
    const e = build(ymd)
    if (e) { m[ymd] = e; changed = true }
  }
  if (changed) {
    // 只留最近 CAP_DAYS 天
    const keys = Object.keys(m).sort()
    while (keys.length > CAP_DAYS) { const k = keys.shift(); if (k) delete m[k] }
    book.byPet[petId] = m
    writeBook(book)
  }
  return changed
}

/** 近 7 天（含今天）的输入 → 周记卡汇总（只统计有数据的那几天；不足 2 天 show=false） */
export function weekSummary(petId: string, now = Date.now()): WeekSummary {
  const inputs: DiaryDayInput[] = []
  for (let i = 0; i < 7; i++) inputs.push(collectDayInput(petId, dayKeyOf(now - i * 86400000)))
  return summarizeWeek(inputs)
}
