/**
 * index.ts —— 百科 2.0 对外唯一出口（页面/其它模块只引这里）
 * chat 首屏只引 triage.ts（同步、数 KB），answer.ts 懒加载。
 */
export { looksUrgent, detectUrgent } from './triage'
export type { WikiAnswer, WikiLite, UrgentHit, AnswerCard, WikiHit } from './types'
export { WIKI2_VERSION, v2Enabled, onWikiChanged, getRev, bumpRev } from './repo'

import type { WikiLite, WikiAnswer, AnswerCard } from './types'

/** 对话里用：只查 syn/foods/cards，绝不 import 787KB 词条库 */
export async function answerLite(q: string): Promise<WikiLite | null> {
  const m = await import('./answer')
  return m.answerLite(q)
}

/** 百科页用：lite + 词条兜底 */
export async function answerWiki(q: string, ctx?: { petId?: string; ageMonths?: number; weightKg?: number; locale?: string }): Promise<WikiAnswer> {
  const m = await import('./answer')
  return m.answerWiki(q, ctx)
}

/** 详情页按 entryId 找关联速查卡（同步，读已加载的小 JSON） */
export async function wikiCardsOf(entryId: string): Promise<AnswerCard[]> {
  const m = await import('./answer')
  return m.wikiCardsOf(entryId)
}

/** 统一跳转参数：来源可追溯，详情页据 from 高亮动作 */
export function wikiRef(entryId: string, extra: { card?: string; from?: string } = {}): string {
  const q = new URLSearchParams()
  q.set('id', entryId)
  if (extra.card) q.set('card', extra.card)
  if (extra.from) q.set('from', extra.from)
  return '/pages/wiki/detail?' + q.toString()
}

/** 触发动作：记到待办（复用 wiki-todo，不新开存储）—— 只由用户点击触发，任何级别都不自动建 */
export async function wikiAddTodo(card: AnswerCard): Promise<'ok' | 'exists' | 'fail'> {
  try {
    if (!card.entryId) return 'fail'
    const m = await import('../wiki')
    const e = m.getEntry(card.entryId)
    if (!e) return 'fail'
    const td = await import('../wiki-todo')
    const draft = td.draftFromEntry(e)
    if (!draft) return 'fail'
    return await td.createFromDraft(draft)
  } catch { return 'fail' }
}
