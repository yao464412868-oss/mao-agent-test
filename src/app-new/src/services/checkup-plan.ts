/**
 * 体检节奏引擎 —— 把年龄从「静态数字」变成「会自己排期的照护计划」。
 *
 * 为什么单独一个文件：这件事有三个独立关注点（年龄段 → 频率、就诊记录 → 起点、
 * 提醒系统 → 落地），混在档案页里会变成一坨。这里只做计算和 upsert，
 * UI 读 `planOf()` 决定展示什么。
 *
 * 依据 AAHA/AAFP 2021 生命阶段指南：
 *   · 所有猫至少每年一次
 *   · 10 岁以上每 6 个月一次（老年猫）
 *
 * 数据来源：
 *   · 年龄：档案（可能精确、可能估算、可能只有阶段）
 *   · 上次体检：健康页的 `kind: 'vet'` 记录（用户记过才算）
 *
 * 闭环：用户去体检 → 在健康页记一条就诊 → 这里自动把下一次排到 6/12 个月后。
 */
import { loadReminders, saveReminders, type Reminder } from './reminder-scheduler'
import { listEvents } from './health-event'
import { ageYearsOf } from './meow-selector'
import { listPets } from './store'
import { t } from '../locale'

const DAY = 86400000
/** 提前几天提醒：留出预约时间，又不至于太早忘掉 */
const LEAD_DAYS = 7
/** 提醒 id 固定为 checkup_<petId>：重复调用只更新、不新增 */
const idOf = (petId: string) => 'checkup_' + petId

/**
 * 体检间隔（月）。依据 AAHA/AAFP 2021 与 AAFP 老年猫护理指南：
 *   · 所有猫至少每年一次
 *   · 10 岁以上每 6 个月
 *   · **健康的 15 岁以上每 4 个月**（AAFP 明确写了，之前漏了）
 */
export function checkupIntervalMonths(years: number | null): number {
  if (years == null) return 12
  if (years >= 15) return 4
  if (years >= 10) return 6
  return 12
}

/** 加月份，保留到月末（1/31 + 1 月 = 2/28） */
function addMonths(ts: number, months: number): number {
  const d = new Date(ts)
  const day = d.getDate()
  d.setMonth(d.getMonth() + months)
  if (d.getDate() < day) d.setDate(0)   // 溢出到下个月就退回上月最后一天
  return d.getTime()
}

/** 上次就诊时间：健康页最近一条 vet 记录；没有则 null */
export function lastVetAt(petId: string): number | null {
  try {
    const evs = listEvents(petId).filter(e => e.kind === 'vet')
    return evs.length ? evs[0].at : null
  } catch {
    return null
  }
}

export type CheckupPlan = {
  petId: string
  name: string
  years: number | null
  intervalMonths: number
  /** 上次体检时间；null 表示没有记录，从今天起算 */
  lastAt: number | null
  /** 下次该体检的时间 */
  nextAt: number
  /** 距下次还有几天（负数=已逾期） */
  daysLeft: number
  /** 起点来源：有就诊记录 / 按今天起算 */
  basis: 'record' | 'first'
}

/**
 * 算这只猫的体检计划。没填年龄返回 null（不硬排）。
 *
 * 没有就诊记录时不「追溯」：从今天起算一个完整周期。
 * 否则一只 12 岁、从没记过体检的猫会立刻显示「逾期 3000 天」，把人吓到关掉功能。
 */
export function planOf(petId: string, now = Date.now()): CheckupPlan | null {
  const years = ageYearsOf(petId, now)
  if (years == null) return null
  const interval = checkupIntervalMonths(years)
  const last = lastVetAt(petId)
  const base = last ?? now
  let next = addMonths(base, interval)
  // 逾期要保留 —— 把「该去了」滚到明年，等于这次错过的不算数。
  // 但只保留一个周期：三年前体检过的猫不该显示「逾期 900 天」，那反而让人直接放弃。
  // 判据：如果连「下一个周期」也早已过去，说明错过太久了，滚到最近一期。
  if (last != null) {
    let guard = 0
    while (addMonths(next, interval) <= now && guard++ < 40) next = addMonths(next, interval)
  }
  const pet = listPets().find(p => p.id === petId)
  return {
    petId,
    name: pet?.name || '',
    years,
    intervalMonths: interval,
    lastAt: last,
    nextAt: next,
    daysLeft: Math.ceil((next - now) / DAY),
    basis: last != null ? 'record' : 'first',
  }
}

/** 计划 → 提醒标题。带年龄和间隔，用户一眼知道是什么事 */
function titleOf(p: CheckupPlan): string {
  const half = p.intervalMonths === 6
  return t(half ? 'checkup.titleHalf' : 'checkup.titleYear', [p.name || '', String(Math.floor(p.years || 0))])
}

/**
 * 为一只猫同步体检提醒（幂等）。
 *
 * 三种情况：
 *   ① 没年龄 → 删掉旧提醒（用户清空年龄了，别再催）
 *   ② 有年龄没提醒 → 新增一条
 *   ③ 有年龄已有提醒 → 更新时间和标题（可能改了年龄、或记了新就诊）
 */
export function syncCheckupFor(petId: string, now = Date.now()): void {
  /* 空态守门：用户一只猫都没录时，页面会用 `activePetId() || 'legacy'` 兜底调用，
     结果给一个不存在的"猫"排了一年后的体检 —— 新用户清空数据后看到
     「之后 · 1 条 2027/12/16」，以为 App 自己冒出了明年的事（实测抓到）。
     没有宠物就一个都不排，顺便清掉可能残留的 legacy 排期。 */
  if (!listPets().length) {
    const all = loadReminders()
    if (all.some(r => r.category === 'checkup' && r.petId === petId)) {
      saveReminders(all.filter(r => !(r.category === 'checkup' && r.petId === petId)))
    }
    return
  }
  const plan = planOf(petId, now)
  const all = loadReminders()
  const mine = all.filter(r => r.petId === petId && r.category === 'checkup')

  // ① 没年龄：清掉
  if (!plan) {
    if (mine.length) {
      saveReminders(all.filter(r => !(r.petId === petId && r.category === 'checkup')))
    }
    return
  }

  // 只提醒一次：到期前 7 天。
  // 逾期后**不补响、不再催** —— 卡片上的倒计时会如实显示逾期天数，
  // 那是被动信息；反复推通知会让人关掉提醒，连真正重要的也收不到。
  // remindAt 留在过去，syncNative 会自动跳过，不会生成幽灵闹钟。
  const remindAt = plan.nextAt - LEAD_DAYS * DAY

  const title = titleOf(plan)
  const timeText = new Date(plan.nextAt).toLocaleDateString()

  if (!mine.length) {
    // ② 新增
    const r: Reminder = {
      id: idOf(petId),
      title,
      originalText: title,
      timeText,
      remindAt,
      createdAt: now,
      status: 'pending',
      repeat: 'none',
      category: 'checkup',
      petId,
      source: 'manual',
      advance: 0,
    }
    saveReminders([...all, r])
    return
  }

  // ③ 更新第一条，多余的清掉（幂等，防历史残留）
  const keep = mine[0]
  const next = all
    .filter(r => !(r.petId === petId && r.category === 'checkup') || r.id === keep.id)
    .map(r => r.id === keep.id
      ? {
        ...r,
        title,
        originalText: title,
        timeText,
        remindAt,
        // 已经标记完成/取消的，重排后要恢复成待办，否则新一周期不响
        status: (r.status === 'done' || r.status === 'cancelled') ? 'pending' as const : r.status,
      }
      : r)
  saveReminders(next)
}

/** 给所有猫排一遍。App 启动调一次即可 */
export function syncAllCheckups(now = Date.now()): void {
  try {
    for (const p of listPets()) {
      try { syncCheckupFor(p.id, now) } catch { /* 单只失败不影响其它 */ }
    }
  } catch { /* 忽略 */ }
}
