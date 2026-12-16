/**
 * 隐藏人格：UI 永远看不到这些 id 对应的性格标签，
 * 性格内容只存在于 local-llm-server.js 的 8 张结构化人格卡里。
 */
export const HIDDEN_PERSONA_IDS = [
  'p001', 'p002', 'p003', 'p004', 'p005', 'p006', 'p007', 'p008'
] as const

export type HiddenPersonaId = (typeof HIDDEN_PERSONA_IDS)[number]

const STORAGE_KEY = 'cat_persona_v1'

function ls(): any {
  try {
    return (globalThis as any).localStorage || null
  } catch {
    return null
  }
}

function randomId(exclude?: string): HiddenPersonaId {
  const pool: readonly string[] = HIDDEN_PERSONA_IDS.filter(id => id !== exclude)
  return pool[Math.floor(Math.random() * pool.length)] as HiddenPersonaId
}

/** 首次随机抽一个 id 后永久固定；已固定则只读。 */
export function loadPersonaId(): HiddenPersonaId {
  const store = ls()
  let id: string | null = null
  try { id = store ? store.getItem(STORAGE_KEY) : null } catch { /* 隐私模式忽略 */ }
  if (!id || !(HIDDEN_PERSONA_IDS as readonly string[]).includes(id)) {
    id = randomId()
    try { if (store) store.setItem(STORAGE_KEY, id) } catch { /* 忽略 */ }
  }
  return id as HiddenPersonaId
}

/** 隐藏重置：换一个与当前不同的人格 id，并写回本地。 */
export function rotatePersonaId(current: HiddenPersonaId): HiddenPersonaId {
  const id = randomId(current)
  try {
    const store = ls()
    if (store) store.setItem(STORAGE_KEY, id)
  } catch { /* 忽略 */ }
  return id
}
