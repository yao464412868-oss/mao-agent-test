/**
 * subject-resolve.ts —— 「这句话说的是哪只猫」
 *
 * 离线优先的诚实原则：多猫家庭里，含「它/牠/他/她」或省略主语的记录类句子，
 * 没有明确点名、轮内也没有主题时，不许默认归到「当前选中的猫」或「轮值发言的猫」，
 * 必须反问一次（由聊天页的草稿卡渲染猫 chips）。
 *
 * 纯函数、不依赖 uni，可在 node 里直接跑测试。
 */

export type SubjectPet = { id: string; name: string }
export type SubjectMode = 'pet' | 'ask' | 'owner' | 'skip'
export type SubjectResult = {
  mode: SubjectMode
  petId?: string
  /** 归属依据：single 单猫 / named 句子里点了名 / inherit 轮内主题继承 */
  by?: 'single' | 'named' | 'inherit'
}
export type SubjectOpts = {
  pets: SubjectPet[]
  activeId?: string
  /** 轮内主题：上一次明确点名/在卡上选猫的是哪只（focusTurn 为当时的轮次） */
  focusPetId?: string
  focusTurn?: number
  /** 当前用户消息的轮次（每条用户消息 +1） */
  turn?: number
  /** 记录类句子（健康/花费/医嘱/记忆陈述）：他/她也按猫来问；否则他/她视为在说人 */
  recordLike?: boolean
}

const PLURAL_RE = /它们|它們|他们|他們|她们|她們|大家|你们|你們/
const SELF_RE = /^我(?!们)|^我家/

export function resolveSubject(text: string, opts: SubjectOpts): SubjectResult {
  const q = String(text || '').trim()
  const seen = new Set<string>()
  const pets = (opts.pets || []).filter(p => {
    if (!p || !p.id || seen.has(p.id)) return false
    seen.add(p.id)
    return true
  })

  // 单猫家庭（或还没建档）：行为与以前完全一致，永不反问
  if (pets.length <= 1) return { mode: 'pet', petId: pets[0]?.id || opts.activeId || '', by: 'single' }
  if (!q) return { mode: 'ask' }

  // ① 点名：必须唯一命中；同名两只算没点名（绝不取第一只）
  const hits = pets.filter(p => p.name && q.includes(p.name))
  if (hits.length) {
    if (hits.length === 1) return { mode: 'pet', petId: hits[0].id, by: 'named' }
    return { mode: 'ask' }
  }

  // ② 主人自称（且没点猫名）：不是猫的事
  if (SELF_RE.test(q)) return { mode: 'owner' }

  // ③ 复数（它们/大家/你们）不拆、不猜
  if (PLURAL_RE.test(q)) return { mode: 'ask' }

  // ④ 只有「他/她」、又不是记录类句子：多半在说人（他今天加班）→ 不入猫记忆，也不追问
  if (!/[它牠]/.test(q) && /[他她]/.test(q) && !opts.recordLike) return { mode: 'skip' }

  // ⑤ 轮内主题继承：上一句明确点名或在卡上选过猫（轮次差 ≤1）→ 沿用
  const f = opts.focusPetId || ''
  const ft = typeof opts.focusTurn === 'number' ? opts.focusTurn : -99
  const cur = typeof opts.turn === 'number' ? opts.turn : 0
  if (f && pets.some(p => p.id === f) && cur >= ft && cur - ft <= 1) {
    return { mode: 'pet', petId: f, by: 'inherit' }
  }

  // ⑥ 它/牠、省略主语、或记录类的他/她：不猜
  return { mode: 'ask' }
}
