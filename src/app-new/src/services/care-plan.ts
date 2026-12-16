/**
 * 日常护理排期引擎 —— 把「该驱虫了」「该剪指甲了」变成会自动续的提醒。
 *
 * 和 checkup-plan.ts 同一个套路：算 -> 幂等 upsert 进提醒系统 -> 用户记一次就往后排。
 *
 * 为什么值得做：这些事周期固定、频率高、最容易忘。
 * 之前 App 只能手动建一条提醒，响一次就结束，下个月不会自己回来。
 *
 * 和体检的区别：
 *   · 体检由年龄决定间隔（10 岁起半年）
 *   · 护理由项目决定间隔（体内 3 个月 / 体外 1 个月 / 指甲 3 周）
 */
import { loadReminders, saveReminders, type Reminder } from './reminder-scheduler'
import {
  CARE_KINDS, CARE_INTERVAL_DAYS, CARE_REMINDER_CAT,
  lastCareAt, type CareKind,
} from './care-log'
import { listPets } from './store'
import { t } from '../locale'

const DAY = 86400000
const LEAD_DAYS = 3   // 护理比体检轻，提前 3 天足够
const idOf = (kind: CareKind, petId: string) => 'care_' + kind + '_' + petId

export type CarePlan = {
  kind: CareKind
  petId: string
  intervalDays: number
  lastAt: number | null
  nextAt: number
  daysLeft: number
  due: boolean
}

/**
 * 算某项护理的下次时间。
 *
 * 没有记录时**不排**（返回 null）：新用户第一次打开不该被五个「该洗澡了」砸中。
 * 用户第一次手动记「做了」，从那时起才开始有节奏。
 */
export function planOf(kind: CareKind, petId: string, now = Date.now()): CarePlan | null {
  const interval = CARE_INTERVAL_DAYS[kind]
  const last = lastCareAt(kind, petId)
  if (last == null) return null
  let next = last + interval * DAY
  // 逾期太久（超过两个周期）滚到最近一期，避免显示「逾期 200 天」
  if (next + interval * DAY <= now) {
    let guard = 0
    while (next + interval * DAY <= now && guard++ < 60) next += interval * DAY
  }
  return {
    kind, petId, intervalDays: interval, lastAt: last, nextAt: next,
    daysLeft: Math.ceil((next - now) / DAY),
    due: next <= now,
  }
}

function titleOf(kind: CareKind, petName: string): string {
  const nameMap: Record<CareKind, string> = {
    deworm_in: 'care.dewormIn', deworm_out: 'care.dewormOut',
    nail: 'care.nail', bath: 'care.bath', brush: 'care.brush',
  }
  return t('care.reminderTitle', [petName || '', t(nameMap[kind])])
}

/**
 * 为一只猫的某一项护理同步提醒（幂等）。
 *
 * 三种情况：没记录 → 删旧提醒；有计划没提醒 → 新增；有计划已有 → 更新。
 */
export function syncCareOf(kind: CareKind, petId: string, now = Date.now()): void {
  const plan = planOf(kind, petId, now)
  const all = loadReminders()
  const mine = all.filter(r => r.petId === petId && r.id === idOf(kind, petId))

  if (!plan) {
    if (mine.length) saveReminders(all.filter(r => !(r.petId === petId && r.id === idOf(kind, petId))))
    return
  }

  const remindAt = plan.nextAt - LEAD_DAYS * DAY
  const pet = listPets().find(p => p.id === petId)
  const title = titleOf(kind, pet?.name || '')
  const timeText = new Date(plan.nextAt).toLocaleDateString()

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
      category: CARE_REMINDER_CAT[kind],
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
      // 已完成的重新排期后要恢复待办，否则新周期不响
      status: (r.status === 'done' || r.status === 'cancelled') ? 'pending' as const : r.status,
    }
    : r))
}

/** 给一只猫的五项全排一遍 */
export function syncAllCareOf(petId: string, now = Date.now()): void {
  for (const k of CARE_KINDS) {
    try { syncCareOf(k, petId, now) } catch { /* 单项失败不影响其它 */ }
  }
}

/** 所有猫全排。App 启动调一次 */
export function syncAllCare(now = Date.now()): void {
  try {
    for (const p of listPets()) syncAllCareOf(p.id, now)
  } catch { /* 忽略 */ }
}
