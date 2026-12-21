/**
 * feeding.ts —— 喂食记录（真实数据，供「猫饿不饿」的判断用）
 *
 * 为什么要有：
 *   以前 presence 的「饿」没有真实数据来源：lastFedAt 没人传，就从当天 0 点算，
 *   到了饭点永远饿 —— 那是编的。现在用户点一下「记喂食」就写真实时间，
 *   有记录时猫的饥饿/要饭才跟真实喂食时间走；没记录时不显示饿。
 *
 * 存储：cat_fed_v1 —— { [petId]: { last: number, log: number[] } }
 *   log 每只猫保留最近 40 条；删猫时由 store 的按前缀清理一并带走。
 */

const KEY = 'cat_fed_v1'
const CAP = 40

type FedBook = Record<string, { last: number; log: number[] }>

function readBook(): FedBook {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return {}
    const o = JSON.parse(raw)
    return o && typeof o === 'object' ? o : {}
  } catch { return {} }
}

function writeBook(b: FedBook): void {
  try { localStorage.setItem(KEY, JSON.stringify(b)) } catch { /* 隐私模式忽略 */ }
}

function pidOf(petId?: string): string {
  if (petId) return petId
  try {
    // 延迟 import 避免和 store 形成循环依赖问题（store 不引这里）
    const pets = JSON.parse(localStorage.getItem('cat_pets_v1') || '{}')
    return pets && pets.activeId ? String(pets.activeId) : 'legacy'
  } catch { return 'legacy' }
}

/** 上次喂食时间（毫秒）；从没记过返回 0 —— 调用方据此不显示「饿」 */
export function readLastFedAt(petId?: string): number {
  const b = readBook()
  const rec = b[pidOf(petId)]
  const t = rec && Number(rec.last)
  return Number.isFinite(t) && t > 0 ? t : 0
}

/** 记一次喂食（重复点击 = 加餐）；返回这次的时间 */
export function logFeeding(petId?: string, at?: number): number {
  const pid = pidOf(petId)
  const now = at && Number.isFinite(at) ? at : Date.now()
  const b = readBook()
  const prev = b[pid] && Array.isArray(b[pid].log) ? b[pid].log : []
  const log = [...prev, now].sort((a, c) => a - c).slice(-CAP)
  b[pid] = { last: log[log.length - 1], log }
  writeBook(b)
  return now
}

/** 今天喂过几次（本地自然日） */
export function feedCountToday(petId?: string, now = Date.now()): number {
  const b = readBook()
  const rec = b[pidOf(petId)]
  if (!rec || !Array.isArray(rec.log)) return 0
  const d = new Date(now)
  const day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return rec.log.filter(t => t >= day0 && t < day0 + 86400000).length
}

/** 某只猫的喂食时间戳（升序）；可传时间窗 [from, to) 过滤（状态镜/日记按天取用） */
export function listFeedTimes(petId?: string, from = 0, to = Infinity): number[] {
  const b = readBook()
  const rec = b[pidOf(petId)]
  const log = rec && Array.isArray(rec.log) ? rec.log : []
  return log.filter((x: any) => typeof x === 'number' && x >= from && x < to).sort((a: number, c: number) => a - c)
}

/** 最近一次喂食的 HH:mm（没记过返回 ''） */
export function lastFeedClock(petId?: string): string {
  const t = readLastFedAt(petId)
  if (!t) return ''
  const d = new Date(t)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}
