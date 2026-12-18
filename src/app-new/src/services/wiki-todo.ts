/**
 * wiki-todo.ts —— 百科「记一笔」：把词条变成一条待办
 *
 * 合规红线（专家裁决）：
 *   1) 只生成动作句，不生成诊断结论、病名判断、药名药量
 *   2) red_flags 是「出现才行动」的条件句，不生成定时提醒
 *   3) L1 自动建；L2 出「记一笔」按钮；L3/NA 只留小入口
 *   4) 待办必带 entryId，能点回原词条看依据
 *
 * 全部从现有 Entry 字段派生，不引入新字段，不编造内容。
 */

import { scheduleReminder } from './reminder-scheduler'
import { t } from '../locale'
import { activePetId } from './store'
import type { Entry } from './wiki'

export type WikiTodoDraft = {
  title: string
  timeText: string
  remindAt: number
  source: 'wiki'
  entryId: string
  petId?: string
  important: boolean
  category: 'visit' | 'other'
}

/** 从词条派生一条待办；派生不出就返回 null（不硬凑） */
export function draftFromEntry(e: Entry, now = Date.now()): WikiTodoDraft | null {
  if (e.triage !== 'L1' && e.triage !== 'L2') return null

  // 标题只用「去看医生」这个动作 + 词条标题作对象，不写病名结论、不写药
  // 文案走 i18n：原来硬编码简体，繁体下百科文章主按钮显示成「安排一次就诊」，
  // 与繁体标题混排（17 台实测 full_tablet_hant major）。
  /* L1 也带上词条名：多篇急症文章各建一条时，标题全是「帶牠去醫院 · 別等」
     根本分不出来自哪一篇（复验 major）。 */
  const title = e.triage === 'L1'
    ? t('wiki.wtdL1') + ' · ' + e.title
    : t('wiki.wtdL2', [e.title])

  // L1：2 小时内；L2：今天 18:00（过了就明早 9:00）
  let remindAt: number
  let timeText: string
  if (e.triage === 'L1') {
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
    important: e.triage === 'L1',
    category: 'visit'
  }
}

/** L1：看完词条自动建一条待办；已存在同词条同 cat 的就跳过 */
export async function autoCreateForL1(e: Entry): Promise<boolean> {
  if (e.triage !== 'L1') return false
  const draft = draftFromEntry(e)
  if (!draft) return false

  // 去重：同词条 + 同猫 + 未完成的提醒不再重复建
  const { loadReminders, saveReminders } = await import('./reminder-scheduler')
  const list = loadReminders()
  /* 同词条 + 同猫 + 未结束就算重复：原来严格比 petId 相等，老数据里 petId 缺失或
     fallback 不一致时会判不成重复 → 每开一次文章多一条一模一样的待办（复验 major）。 */
  const dup = list.some(r =>
    r.entryId === e.id &&
    (!r.petId || !draft.petId || r.petId === draft.petId) &&
    r.status !== 'done' && r.status !== 'cancelled'
  )
  if (dup) return false

  const created = {
    id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    title: draft.title,
    originalText: draft.title,
    timeText: draft.timeText,
    remindAt: draft.remindAt,
    createdAt: Date.now(),
    status: 'pending' as const,
    repeat: 'none' as const,
    category: draft.category,
    important: draft.important,
    source: draft.source,
    entryId: draft.entryId,
    petId: draft.petId
  }
  list.push(created)
  saveReminders(list)
  await scheduleReminder(created).catch(() => { /* 插件缺失时静默，到点仍会在页面内提示 */ })
  return true
}

/** L2：用户点「记一笔」才建 */
export async function createFromDraft(draft: WikiTodoDraft): Promise<boolean> {
  const { loadReminders, saveReminders } = await import('./reminder-scheduler')
  const list = loadReminders()
  const created = {
    id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    title: draft.title,
    originalText: draft.title,
    timeText: draft.timeText,
    remindAt: draft.remindAt,
    createdAt: Date.now(),
    status: 'pending' as const,
    repeat: 'none' as const,
    category: draft.category,
    important: draft.important,
    source: draft.source,
    entryId: draft.entryId,
    petId: draft.petId
  }
  list.push(created)
  saveReminders(list)
  await scheduleReminder(created).catch(() => {})
  return true
}
