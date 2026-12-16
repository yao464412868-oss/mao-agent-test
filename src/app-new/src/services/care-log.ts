/**
 * 日常护理记录：驱虫（体内/体外）、剪指甲、洗澡、梳毛、刷牙。
 *
 * 为什么要单独一个存储：这些事没有"症状"，塞进 health-event 会污染时间线；
 * 但它们有明确的周期，必须能被排期引擎读到。
 *
 * 存储 key：cat_care_log_v1 —— 平铺数组，每条带 petId，
 * 和 cat_health_v1 同一种策略（按 petId 过滤，删猫时单独清）。
 */
import { rawGet, rawSet, activePetId } from './store'

/** 五类护理。体内外驱虫周期完全不同，必须分开 */
export type CareKind = 'deworm_in' | 'deworm_out' | 'nail' | 'bath' | 'brush'

export type CareLog = {
  id: string
  petId: string
  kind: CareKind
  at: number
  note?: string
}

const KEY = 'cat_care_log_v1'
const CAP = 400

export const CARE_KINDS: CareKind[] = ['deworm_in', 'deworm_out', 'nail', 'bath', 'brush']

/** 默认间隔（天）。依据兽医常规做法，用户后续可调 */
export const CARE_INTERVAL_DAYS: Record<CareKind, number> = {
  deworm_in: 90,     // 体内驱虫，多数产品每 3 个月
  deworm_out: 30,    // 体外驱虫，多数产品每月
  nail: 21,          // 剪指甲，约 3 周
  bath: 90,          // 洗澡，室内猫 1–3 个月甚至更久
  brush: 7,          // 梳毛，短毛每周；长毛更勤
}

/** 提醒分类映射：复用现有 Reminder 的类型，不新增枚举值 */
export const CARE_REMINDER_CAT: Record<CareKind, 'deworm' | 'bath' | 'other'> = {
  deworm_in: 'deworm',
  deworm_out: 'deworm',
  nail: 'other',
  bath: 'bath',
  brush: 'other',
}

function readAll(): CareLog[] {
  const raw = rawGet(KEY)
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr.filter(x => x && x.id && x.kind && x.at) : []
  } catch {
    return []
  }
}

function writeAll(list: CareLog[]): void {
  try { rawSet(KEY, JSON.stringify(list)) } catch { /* 隐私模式 */ }
}

/** 某只猫某类护理的最近一次；没有返回 null */
export function lastCareAt(kind: CareKind, petId = activePetId() || 'legacy'): number | null {
  const mine = readAll().filter(e => e.petId === petId && e.kind === kind)
  if (!mine.length) return null
  return mine.reduce((a, b) => (a.at > b.at ? a : b)).at
}

/**
 * 记一次「做了」。返回落库后的记录。
 *
 * `at` 可指定过去的时间：漏记是常态（上周剪的指甲今天才想起来），
 * 只记"现在"会让排期整体后移。默认仍是当下。
 */
export function logCare(kind: CareKind, petId = activePetId() || 'legacy', note?: string, at?: number): CareLog {
  const all = readAll()
  const ev: CareLog = {
    id: 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    petId,
    kind,
    at: typeof at === 'number' && Number.isFinite(at) ? at : Date.now(),
    note,
  }
  const next = [...all, ev]
  // 单猫超限从最旧丢，避免 localStorage 撑爆
  const mine = next.filter(e => e.petId === petId)
  if (mine.length > CAP) {
    const drop = new Set(mine.sort((a, b) => a.at - b.at).slice(0, mine.length - CAP).map(e => e.id))
    writeAll(next.filter(e => !drop.has(e.id)))
  } else {
    writeAll(next)
  }
  return ev
}

/** 撤销刚才那一条（记错了要能退） */
export function undoCare(id: string): void {
  writeAll(readAll().filter(e => e.id !== id))
}

/**
 * 改一条记录的日期（补记记错了、或者当时记成今天其实是昨天）。
 * 只动 at，id / petId / kind 都不变 —— 引用关系不会断。
 */
export function updateCareAt(id: string, at: number): CareLog | null {
  if (!Number.isFinite(at)) return null
  const all = readAll()
  const i = all.findIndex(e => e.id === id)
  if (i < 0) return null
  const next = { ...all[i], at }
  all[i] = next
  writeAll(all)
  return next
}

/** 某只猫某类护理的全部记录（新到旧），面板里列历史用 */
export function listCareOf(kind: CareKind, petId = activePetId() || 'legacy', limit = 8): CareLog[] {
  return readAll()
    .filter(e => e.petId === petId && e.kind === kind)
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
}

/** 按猫清空（删猫、清数据时用） */
export function clearCareOf(petId: string): void {
  writeAll(readAll().filter(e => e.petId !== petId))
}

/** 某只猫的全部护理记录（新到旧） */
export function listCare(petId = activePetId() || 'legacy'): CareLog[] {
  return readAll().filter(e => e.petId === petId).sort((a, b) => b.at - a.at)
}
