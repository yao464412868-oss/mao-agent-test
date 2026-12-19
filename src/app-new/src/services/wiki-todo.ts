/**
 * wiki-todo.ts —— 百科「记一笔」：用户点了才把词条变成一条待办
 *
 * 产品/合规约定：
 *   1) 只生成动作句，不生成诊断结论、病名判断、药名药量
 *   2) red_flags 是「出现才行动」的条件句，不生成定时提醒
 *   3) **任何级别都不自动建**：L1/L2 都先出「记个提醒」按钮，用户点了才写。
 *      浏览/查询百科不等于用户要记提醒 —— 自动建会吓人、把日程堆满、过期成噪音。
 *   4) 待办必带 entryId，能点回原词条看依据
 *   5) 急症（L1）单独用 category='urgent'，不再混进「复诊」(visit)
 *
 * 全部从现有 Entry 字段派生，不引入新字段，不编造内容。
 */

import { scheduleReminder, loadReminders, saveReminders, type Reminder } from './reminder-scheduler'
import { t } from '../locale'
import { activePetId, currentPet } from './store'
import type { Entry } from './wiki'

export type WikiTodoDraft = {
  title: string
  timeText: string
  remindAt: number
  source: 'wiki'
  entryId: string
  petId?: string
  important: boolean
  category: 'urgent' | 'visit' | 'other'
}

/** 'ok' 新建成功；'exists' 同猫同词条已有未完成的一条（不重复写）；'fail' 写盘失败 */
export type WikiTodoSaveResult = 'ok' | 'exists' | 'fail'

/** 同词条 + 同猫 + 未结束就算重复（petId 缺失时按同一只处理） */
function hasPending(list: Reminder[], entryId: string, petId?: string): boolean {
  return list.some(r =>
    r.entryId === entryId &&
    r.status !== 'done' && r.status !== 'cancelled' &&
    (!r.petId || !petId || r.petId === petId)
  )
}

/** 这条词条是不是已经记过（详情页进来时直接显示「已记下」） */
export function wikiTodoExists(entryId: string, petId?: string): boolean {
  if (!entryId) return false
  try { return hasPending(loadReminders(), entryId, petId === undefined ? activePetId() : petId) } catch { return false }
}

/** 从词条派生一条待办；派生不出就返回 null（不硬凑） */
export function draftFromEntry(e: Entry, now = Date.now()): WikiTodoDraft | null {
  if (e.triage !== 'L1' && e.triage !== 'L2') return null
  const isL1 = e.triage === 'L1'

  // 标题只用「去看医生」这个动作 + 词条标题作对象，不写病名结论、不写药。
  // 急症带上猫名（带橘子去医院 · 尿不出来）：用户一眼知道是哪只猫、什么事；
  // 没有猫名/在繁体下都走 i18n，不出现简繁混排。
  const petName = String(currentPet()?.name || '').trim()
  const title = isL1
    ? (petName ? t('wiki.wtdL1Named', [petName]) : t('wiki.wtdL1')) + ' · ' + e.title
    : t('wiki.wtdL2', [e.title])

  // L1：2 小时内；L2：今天 18:00（过了就明早 9:00）
  let remindAt: number
  let timeText: string
  if (isL1) {
    remindAt = now + 2 * 60 * 60 * 1000
    timeText = t('wiki.wtd2h')
  } else {
    const today6 = new Date(now)
    today6.setHours(18, 0, 0, 0)
    if (today6.getTime() > now) {
      remindAt = today6.getTime()
      timeText = t('wiki.wtdToday')
    } else {
      const tomorrow9 = new Date(now)
      tomorrow9.setDate(tomorrow9.getDate() + 1)
      tomorrow9.setHours(9, 0, 0, 0)
      remindAt = tomorrow9.getTime()
      timeText = t('wiki.wtdTomorrow')
    }
  }

  return {
    title,
    timeText,
    remindAt,
    source: 'wiki',
    entryId: e.id,
    petId: activePetId() || undefined,
    important: isL1,
    category: isL1 ? 'urgent' : 'visit'
  }
}

/** L1/L2 统一：用户点「记个提醒」才建；同词条同猫已有未完成的不重复建 */
export async function createFromDraft(draft: WikiTodoDraft): Promise<WikiTodoSaveResult> {
  try {
    const list = loadReminders()
    if (hasPending(list, draft.entryId, draft.petId)) return 'exists'
    const created: Reminder = {
      id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      title: draft.title,
      originalText: draft.title,
      timeText: draft.timeText,
      remindAt: draft.remindAt,
      createdAt: Date.now(),
      status: 'pending',
      repeat: 'none',
      category: draft.category,
      important: draft.important,
      source: draft.source,
      entryId: draft.entryId,
      petId: draft.petId
    }
    list.push(created)
    saveReminders(list)
    await scheduleReminder(created).catch(() => { /* 插件缺失时静默，到点仍会在页面内提示 */ })
    return 'ok'
  } catch { return 'fail' }
}
