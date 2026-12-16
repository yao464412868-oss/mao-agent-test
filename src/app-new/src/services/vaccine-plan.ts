/**
 * vaccine-plan.ts —— 疫苗排期
 *
 * 和 care-plan / checkup-plan 同一个套路（算 → 幂等 upsert 提醒 → 记一次往后排），
 * 但排期规则不一样，所以单独一个文件：
 *
 *   · 护理是固定周期（体内驱虫 90 天）
 *   · 体检由年龄决定（10 岁起半年）
 *   · **疫苗是「系列 + 年度」两段式**：幼猫要打 2–3 针（间隔 3–4 周），
 *     最后一针满 16 周龄后，才转成每年一次。
 *
 * 依据 WSAVA 猫疫苗指南（2020）与中国狂犬病防疫要求：
 *   · 猫三联（FVRCP，核心）：6–8 周龄首针，间隔 3–4 周，最后一针不早于 16 周龄
 *   · 首年后 12 个月加强一次
 *   · 之后多数医院按年，指南认可 3 年（这里按年排，文案里说明差异）
 *   · 狂犬：3 月龄以上首次，之后每年（法规要求）
 *
 * 为什么系列针不能按固定周期排：
 *   第 2 针必须落在第 1 针后 21–28 天。算成「90 天一次」等于让用户漏针，
 *   漏了要重新开始整个系列——这是疫苗最容易出的事故。
 */
import { rawGet, rawSet, listPets, activePetId } from './store'
import { loadReminders, saveReminders, type Reminder } from './reminder-scheduler'
import { loadCatProfileOf, ageYearsOf } from './meow-selector'
import { t } from '../locale'

const DAY = 86400000
const LEAD_DAYS = 7          // 疫苗要预约，提前一周
const SERIES_GAP = 28        // 系列针间隔（21–28 天上限，取 28 更稳）
const ANNUAL_GAP = 365       // 年度加强
const SERIES_TOTAL = 3       // 幼猫系列通常 3 针

export type VaccineKind = 'core' | 'rabies'

export type VaccineShot = {
  id: string
  petId: string
  kind: VaccineKind
  at: number
  note?: string
}

const KEY = 'cat_vaccine_v1'

function readAll(): VaccineShot[] {
  const raw = rawGet(KEY)
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr.filter((s: any) => s && typeof s.id === 'string' && typeof s.at === 'number' && s.kind)
  } catch { return [] }
}

function writeAll(list: VaccineShot[]): void {
  rawSet(KEY, JSON.stringify(list))
}

export function listShots(petId = activePetId() || 'legacy'): VaccineShot[] {
  return readAll().filter(s => s.petId === petId).sort((a, b) => a.at - b.at)
}

export function logShot(kind: VaccineKind, petId = activePetId() || 'legacy', at = Date.now(), note?: string): VaccineShot {
  const shot: VaccineShot = {
    id: 'vac_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    petId, kind, at, note: note?.trim() || undefined,
  }
  writeAll([...readAll(), shot])
  return shot
}

/** 按 id 删掉某一针：护理那边能删任一条记录，疫苗只给"撤销最近一针"不够用 */
export function removeShot(id: string): boolean {
  const all = readAll()
  const rest = all.filter(s => s.id !== id)
  if (rest.length === all.length) return false
  writeAll(rest)
  return true
}

/** 改某一针的日期：去年 3 月打的记成了今年，改回来就行，不用删了重记 */
export function updateShotAt(id: string, at: number): boolean {
  const all = readAll()
  const hit = all.find(s => s.id === id)
  if (!hit) return false
  hit.at = at
  writeAll(all)
  return true
}

/** 撤销最近一针（记错了） */
export function undoLastShot(kind: VaccineKind, petId = activePetId() || 'legacy'): boolean {
  const mine = listShots(petId).filter(s => s.kind === kind)
  if (!mine.length) return false
  const last = mine[mine.length - 1]
  writeAll(readAll().filter(s => s.id !== last.id))
  return true
}

export function clearShotsOf(petId: string): number {
  const all = readAll()
  const rest = all.filter(s => s.petId !== petId)
  const n = all.length - rest.length
  if (n) writeAll(rest)
  return n
}

/* ==================== 排期 ==================== */

export type VaccineState =
  | 'unknown'      // 没有记录，也不是幼猫 —— 不主动排
  | 'seriesDue'    // 幼猫系列未完成，该打下一针
  | 'annualDue'    // 年度加强到期
  | 'upcoming'     // 已排期，还没到

export type VaccinePlan = {
  kind: VaccineKind
  petId: string
  state: VaccineState
  /** 下次时间。null = 不排 */
  nextAt: number | null
  daysLeft: number | null
  shots: number
  lastAt: number | null
  /** 系列针时是「第 N 针」，年度时是「年度加强」 */
  label: 'series' | 'annual' | 'none'
}

/**
 * 算下次该打什么时候。
 *
 * 「没有记录」的处理刻意跟驱虫不同：
 *   · 护理没记录 → 不排（新用户不该被砸）
 *   · 疫苗没记录 → **只对 1 岁以下的猫提示「该开始打」**，
 *     成年猫不主动排 —— 它多半早就打过，只是没记进 App。
 *     这时候推一条「该打疫苗了」既不准确，也会让人不信任提醒。
 */
export function planOf(kind: VaccineKind, petId: string, now = Date.now()): VaccinePlan {
  const shots = listShots(petId).filter(s => s.kind === kind)
  const last = shots.length ? shots[shots.length - 1] : null
  const age = ageYearsOf(petId, now)
  const base: VaccinePlan = {
    kind, petId, state: 'unknown', nextAt: null, daysLeft: null,
    shots: shots.length, lastAt: last?.at ?? null, label: 'none',
  }

  if (!last) {
    // 只在明确是幼猫时才提示开始接种
    if (age != null && age < 1) {
      const nextAt = now + 7 * DAY   // 给一周准备时间，不要「立刻」
      return {
        ...base, state: 'seriesDue', nextAt, label: 'series',
        daysLeft: Math.ceil((nextAt - now) / DAY),
      }
    }
    return base
  }

  const sinceLast = now - last.at
  // 系列未完成（少于 3 针）且还是幼猫 → 隔 28 天
  const seriesUnfinished = shots.length < SERIES_TOTAL && (age == null || age < 1)
  const gap = seriesUnfinished ? SERIES_GAP * DAY : ANNUAL_GAP * DAY

  let next = last.at + gap
  // 逾期太久（超过一个完整周期）滚到最近一期，别显示「逾期 900 天」
  if (next + gap <= now) {
    let guard = 0
    while (next + gap <= now && guard++ < 40) next += gap
  }

  return {
    ...base,
    state: next <= now ? (seriesUnfinished ? 'seriesDue' : 'annualDue') : 'upcoming',
    nextAt: next,
    daysLeft: Math.ceil((next - now) / DAY),
    label: seriesUnfinished ? 'series' : 'annual',
  }
}

/* ==================== 提醒同步 ==================== */

const idOf = (kind: VaccineKind, petId: string) => 'vac_' + kind + '_' + petId

function titleOf(kind: VaccineKind, petName: string, plan: VaccinePlan): string {
  const kindText = t(kind === 'core' ? 'vac.core' : 'vac.rabies')
  const stage = plan.label === 'series'
    ? t('vac.seriesNth', [String(plan.shots + 1)])
    : t('vac.annual')
  return petName ? petName + ' · ' + kindText + ' ' + stage : kindText + ' ' + stage
}

/** 幂等同步：没计划就删，有计划就新增/更新 */
export function syncVaccineOf(kind: VaccineKind, petId: string, now = Date.now()): void {
  const plan = planOf(kind, petId, now)
  const all = loadReminders()
  const mine = all.filter(r => r.petId === petId && r.id === idOf(kind, petId))

  if (!plan.nextAt || plan.state === 'unknown') {
    if (mine.length) saveReminders(all.filter(r => !(r.petId === petId && r.id === idOf(kind, petId))))
    return
  }

  const pet = listPets().find(p => p.id === petId)
  const title = titleOf(kind, pet?.name || '', plan)
  const timeText = new Date(plan.nextAt).toLocaleDateString()
  const remindAt = plan.nextAt - LEAD_DAYS * DAY

  if (!mine.length) {
    const r: Reminder = {
      id: idOf(kind, petId),
      title,
      originalText: title,
      timeText,
      remindAt,
      createdAt: now,
      status: 'pending',
      repeat: 'none',
      category: 'vaccine',
      petId,
      source: 'manual',
      advance: 0,
    }
    saveReminders([...all, r])
    return
  }

  const keep = mine[0]
  saveReminders(all.map(r => r.id === keep.id
    ? {
      ...r, title, originalText: title, timeText, remindAt,
      status: (r.status === 'done' || r.status === 'cancelled') ? 'pending' as const : r.status,
    }
    : r))
}

export function syncAllVaccines(now = Date.now()): void {
  try {
    for (const p of listPets()) {
      for (const k of ['core', 'rabies'] as VaccineKind[]) {
        try { syncVaccineOf(k, p.id, now) } catch { /* 单项失败不影响其它 */ }
      }
    }
  } catch { /* 忽略 */ }
}
