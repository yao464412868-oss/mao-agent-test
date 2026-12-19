// 百科 2.0 共用类型（不引任何数据，零体积）
export type WikiIntent = 'food' | 'triage' | 'norm' | 'timeline' | 'behavior' | 'feeding' | 'misuse' | 'entry' | 'gap'

export type Citation = { org?: string; title: string; url?: string; updated?: string }

export type ActionChip = {
  id: 'todo' | 'observe' | 'detail' | 'care'
  label: string
  entryId?: string
  cardId?: string
}

export type AnswerCard = {
  id: string
  kind: WikiIntent | 'quick'
  title: string
  lead: string
  now?: string[]
  dont?: string[]
  red?: string[]
  triage?: string
  grade?: string
  entryId?: string
  cardId?: string
  cols?: string[]
  rows?: Array<Array<string | number>>
  citations: Citation[]
  actions: ActionChip[]
}

export type WikiHit = {
  entryId: string
  title: string
  oneLiner: string
  score: number
  via: string
  triage?: string
}

export type UrgentHit = {
  entryId?: string
  cardId?: string
  script: string
  level: 'L1'
  reason: string
}

export type NeedSlot = { slot: 'age' | 'weight' | 'duration' | 'food' | 'symptom'; chips: string[] }

export type WikiAnswer = {
  version: string
  cards: AnswerCard[]
  rows: WikiHit[]
  need?: NeedSlot
  urgent?: UrgentHit
  citations: Citation[]
  actions: ActionChip[]
  confidence: 'high' | 'low' | 'none'
  why?: string
}

/** 对话里用的轻量结果：只查 syn / foods / cards，绝不 import 787KB 词条库 */
export type WikiLite = {
  kind: WikiIntent | 'quick'
  lead: string
  entryId?: string
  cardId?: string
  citation?: Citation
  urgent?: UrgentHit
  confidence: 'high' | 'low'
  title?: string
  now?: string[]
  dont?: string[]
  red?: string[]
  triage?: string
  cols?: string[]
  rows?: Array<Array<string | number>>
}
