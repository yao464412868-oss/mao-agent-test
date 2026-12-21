/**
 * store.ts —— 统一存储适配 + 多猫作用域 + 一次性迁移（阶段 1 底座）
 *
 * 为什么需要这一层：
 *   1) 全项目原先用 globalThis.localStorage（20+ 处），小程序端没有这个全局对象，
 *      读永远 null / 写静默失败。这里做 localStorage 优先、uni 兜底，静态写 uni API
 *      避免 uni-app 摇树（见 moments.ts:193-197 的同类警告）。
 *   2) 多猫改造不能改旧 key（17 个业务 key 分散在 6 个文件，改一个漏一片），
 *      采用「旧 key 原样保留 + 叠加一层作用域 key」的懒迁移。
 *
 * 回滚：mode 从 'scoped' 翻回 'legacy'，页面即恢复读旧 key，零数据丢失。
 * 旧 key 永不自动删除，清理由用户显式确认 + 导出后手动执行。
 *
 * 零依赖，纯 TypeScript。
 */

import { t } from '../locale'
/* ==================== 原始存储适配 ==================== */

/** 静态写这两个 API，动态取值会被 uni-app 摇树掉 */
function rawGet0(key: string): string | null {
  try {
    const ls = (globalThis as any).localStorage
    if (ls && typeof ls.getItem === 'function') {
      const v = ls.getItem(key)
      return v == null ? null : String(v)
    }
  } catch { /* 隐私模式 */ }
  try {
    const v = (uni as any).getStorageSync(key)
    return v === '' || v == null ? null : String(v)
  } catch { return null }
}

function rawSet0(key: string, val: string): void {
  try {
    const ls = (globalThis as any).localStorage
    if (ls && typeof ls.setItem === 'function') {
      ls.setItem(key, val)
      return
    }
  } catch { /* 隐私模式 */ }
  try { (uni as any).setStorageSync(key, val) } catch { /* 隐私模式静默 */ }
}

function rawRemove0(key: string): void {
  try {
    const ls = (globalThis as any).localStorage
    if (ls && typeof ls.removeItem === 'function') ls.removeItem(key)
  } catch { /* 忽略 */ }
  try { (uni as any).removeStorageSync(key) } catch { /* 忽略 */ }
}

/* ==================== 对外原语 ==================== */

/**
 * 页面/服务层直接读写字符串时用这三个，不要自己摸 localStorage：
 * 这里已经处理好 localStorage 与 uni.setStorageSync 的兜底，
 * 以及隐私模式（getItem 抛异常）的容错。
 */
export const rawGet = rawGet0
export const rawSet = rawSet0
export const rawRemove = rawRemove0

/** 读 JSON；坏数据返回 fallback，不让一个损坏的 key 把整页打挂 */
export function readJson<T>(key: string, fallback: T): T {
  const s = rawGet0(key)
  if (s == null) return fallback
  try {
    const v = JSON.parse(s)
    return (v ?? fallback) as T
  } catch {
    return fallback
  }
}

export function writeJson(key: string, value: unknown): void {
  try { rawSet0(key, JSON.stringify(value)) } catch { /* 循环引用属开发期问题 */ }
}

/** 没存过时返回 defaultValue —— 很多开关默认是开的，不能用 false 兜底 */
export function readBool(key: string, defaultValue: boolean): boolean {
  const s = rawGet0(key)
  return s == null ? defaultValue : s === 'true'
}

export function writeBool(key: string, value: boolean): void {
  rawSet0(key, String(value))
}

export function readString(key: string, defaultValue = ''): string {
  const s = rawGet0(key)
  return s == null || s === '' ? defaultValue : s
}

/**
 * 删掉某个 key 及其所有猫名下的分域副本（`key_<petId>`）。
 *
 * 「清空本地数据」原来只删裸 key，每只猫自己那份留着，
 * 用户点完清空发现数据还在。
 */
export function removeAllScopes(base: string): void {
  try {
    const ls = (globalThis as any).localStorage
    if (ls && typeof ls.key === 'function') {
      const doomed: string[] = []
      for (let i = 0; i < ls.length; i++) {
        const k = ls.key(i)
        if (!k) continue
        if (k === base || k.indexOf(base + '_') === 0) doomed.push(k)
      }
      doomed.forEach(k => ls.removeItem(k))
      return
    }
  } catch { /* 隐私模式 */ }
  rawRemove0(base)
}

/* ==================== 类型 ==================== */

export type PetProfile = {
  breed?: string
  gender?: string
  age?: string
  /** 年龄锚点：精确生日 / 估算值。同步自档案页，供健康对比等页显示 */
  birthDate?: string
  birthAccuracy?: 'day' | 'month' | 'year'
  ageYears?: number
  ageMonths?: number
  agePrecision?: 'exact' | 'estimated' | 'stage'
  ageSource?: 'owner' | 'vet' | 'shelter' | 'adoption' | 'observed'
  ageSetAt?: number
  neutered?: string
  temper?: string
}

/** 8 张隐藏人格卡，与 domain/persona.ts 的 HIDDEN_PERSONA_IDS 一致 */
export const PET_PERSONAS = ['p001', 'p002', 'p003', 'p004', 'p005', 'p006', 'p007', 'p008'] as const
export type PetPersonaId = (typeof PET_PERSONAS)[number]

export type Pet = {
  id: string
  name: string
  createdAt: number
  profile: PetProfile
  /** 每只猫自己的隐藏人格，群聊里决定它怎么说话；缺省时回落全局人格 */
  personaId?: PetPersonaId
  /** 迁移时创建的那一只是 legacy，用于把旧数据归位 */
  isLegacy?: boolean
  deletedAt?: number
}

/** 挑一个和现有猫都不重复的人格；全用完了就随机返回一个 */
export function pickFreshPersona(existing: Pet[]): PetPersonaId {
  const used = new Set(existing.map(p => p.personaId))
  const free = PET_PERSONAS.filter(p => !used.has(p))
  const pool = free.length ? free : PET_PERSONAS
  return pool[Math.floor(Math.random() * pool.length)]
}

export type MigrationState = {
  done: boolean
  at?: number
  error?: string
}

export type PetIndex = {
  v: 1
  mode: 'legacy' | 'scoped'
  activeId: string
  pets: Pet[]
  migration: MigrationState
}

export type Scoped<T> = {
  v: 2
  byPet: Record<string, T[]>
}

/* ==================== 常量 ==================== */

const PET_INDEX_KEY = 'cat_pets_v1'

/** 七个按猫分域：旧 key -> 新 v2 key */
export const SCOPED_DOMAINS = {
  profile:    { old: 'cat_profile_v1',       next: 'cat_profile_v2' },
  memories:   { old: 'cat_memories_v1',      next: 'cat_memories_v2' },
  reminders:  { old: 'cat_reminders_v1',     next: 'cat_reminders_v2' },
  moments:    { old: 'cat_moments_v1',       next: 'cat_moments_v2' },
  checkin:    { old: 'cat_checkin_v1',       next: 'cat_checkin_v2' },
  intimacy:   { old: 'cat_intimacy_v1',      next: 'cat_intimacy_v2' },
  meowFeedback:{ old: 'cat_meow_feedback_v1', next: 'cat_meow_feedback_v2' },
  // 账单与预算：按猫分域。注册进来之后，删猫清理（purgePetScoped 动态遍历）
  // 和备份（snapshot 前缀扫描）都是自动覆盖的，不用另写代码。
  // 但读写必须走 readScope / writeScopedSafe，不能用 writeScoped —— 见下方说明。
  expenses:   { old: 'cat_expenses_v1',      next: 'cat_expenses_v2' },
  budget:     { old: 'cat_budget_v1',        next: 'cat_budget_v2' }
} as const

export type ScopedDomain = keyof typeof SCOPED_DOMAINS

/** 与"猫是谁"无关的全局 key，迁移时一律不动 */
export const GLOBAL_KEYS = [
  'cat_address_v1', 'cat_echo_notify_v1', 'cat_unlocked_v1',
  'cat_first_day_v1', 'cat_pending_reminder',
  'cat_voice_id_v1', 'cat_tts_base_v1', 'cat_voice_v1', 'cat_chat_v1'
] as const

/* ==================== id ==================== */

export function newPetId(): string {
  return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7)
}

/* ==================== 索引读写 ==================== */

export function readPetIndex(): PetIndex | null {
  const raw = rawGet0(PET_INDEX_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (parsed && Array.isArray(parsed.pets) && typeof parsed.activeId === 'string') {
      return parsed as PetIndex
    }
  } catch { /* 损坏则按未迁移处理 */ }
  return null
}

function writePetIndex(idx: PetIndex): void {
  rawSet0(PET_INDEX_KEY, JSON.stringify(idx))
}

export function patchPetIndex(patch: Partial<PetIndex>): void {
  const cur = readPetIndex()
  if (!cur) return
  writePetIndex({ ...cur, ...patch })
}

/* ==================== 作用域读写 ==================== */

/** 当前猫 id；未迁移时返回空串，调用方应回落到旧读取路径 */
export function activePetId(): string {
  const idx = readPetIndex()
  return idx && idx.mode === 'scoped' ? idx.activeId : ''
}

export function listPets(includeDeleted = false): Pet[] {
  const idx = readPetIndex()
  if (!idx) return []
  return idx.pets.filter(p => includeDeleted || !p.deletedAt)
}

export function currentPet(): Pet | null {
  const id = activePetId()
  return listPets().find(p => p.id === id) || null
}

export function setActivePet(id: string): boolean {
  const idx = readPetIndex()
  if (!idx || !idx.pets.some(p => p.id === id && !p.deletedAt)) return false
  patchPetIndex({ activeId: id })
  return true
}

/** 新增一只猫；群聊里它会用自己的名字和独立人格说话 */
export function addPet(name: string): Pet {
  const idx = readPetIndex()
  const pet: Pet = {
    // slice 按 UTF-16 码元会把 emoji 从中间劈开（8 个 emoji 只剩 6 个），按字符截
    id: newPetId(),
    name: Array.from((name || '').trim()).slice(0, 12).join('') || '新猫',
    createdAt: Date.now(),
    profile: {},
    personaId: pickFreshPersona(idx ? idx.pets : [])
  }
  if (idx) patchPetIndex({ pets: [...idx.pets, pet] })
  else writePetIndex({
    v: 1, mode: 'legacy', activeId: pet.id, pets: [pet], migration: { done: false }
  })
  return pet
}

/**
 * 更新某只猫的 profile 片段（品种 / 年龄等）。
 * 档案页的 CatProfile 和这里的 Pet.profile 是两份数据：
 * 前者是档案页自己的存储，后者给健康对比页用。保存时同步一次，
 * 否则对比页永远读到空 {}.
 */
export function patchPetProfile(id: string, patch: Partial<PetProfile>): void {
  const idx = readPetIndex()
  if (!idx) return
  patchPetIndex({
    pets: idx.pets.map(p => p.id === id
      ? { ...p, profile: { ...(p.profile || {}), ...patch } }
      : p)
  })
}

/** 改名只动索引里的名字，petId 稳定，不断链 */
export function renamePet(id: string, name: string): void {
  const idx = readPetIndex()
  if (!idx) return
  // 按字符截，不按 UTF-16 码元：8 个 emoji 被劈成 6 个还可能出现半个代理对
  const clean = Array.from((name || '').trim()).slice(0, 12).join('')
  if (!clean) return
  patchPetIndex({ pets: idx.pets.map(p => p.id === id ? { ...p, name: clean } : p) })
}

/** 读某个按猫域的当前猫数据；mode=legacy 或域未迁移时返回 null（调用方读旧 key） */
export function readScoped<T>(domain: ScopedDomain): T[] | null {
  const id = activePetId()
  if (!id) return null
  const raw = rawGet0(SCOPED_DOMAINS[domain].next)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Scoped<T>
    const list = parsed && parsed.byPet ? parsed.byPet[id] : undefined
    return Array.isArray(list) ? list : null
  } catch { return null }
}

export function writeScoped<T>(domain: ScopedDomain, petId: string, list: T[]): void {
  const key = SCOPED_DOMAINS[domain].next
  let scope: Scoped<T> = { v: 2, byPet: {} }
  const raw = rawGet0(key)
  if (raw) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && parsed.v === 2 && parsed.byPet) scope = parsed as Scoped<T>
    } catch { /* 损坏则重建 */ }
  }
  scope.byPet[petId] = list
  rawSet0(key, JSON.stringify(scope))
}

/* ============================================================
 * 安全读写（供账目这类「不可重建」的数据使用）
 *
 * 上面的 readScoped / writeScoped 有两个会静默丢数据的行为：
 *
 * ① readScoped 把四种完全不同的状态都返回 null ——
 *    「域不存在 / 这只猫没数据 / JSON 损坏 / 迁移未完成」。
 *    业务层写 `readScoped(...) ?? []` 时，会把「存进去了但读不出来」
 *    显示成「0 笔」，用户于是重记一遍 → 静默重复账，比丢账更难发现。
 *
 * ② writeScoped 解析失败会以空 scope 为底写回，只保留当前这只猫 ——
 *    **其余所有猫的数据一次性消失，且没有任何提示**。
 *    一次半截写入、手改备份、配额写满，就足以触发。
 *
 * 账目不能复用这套语义，所以单独给三个函数。旧的保持不变，
 * 不影响 memories / moments 等既有调用方。
 * ============================================================ */
export type ScopeRead<T> =
  | { status: 'ok'; byPet: Record<string, T[]> }
  | { status: 'empty' }                 // key 不存在：合法空态
  | { status: 'corrupt'; raw: string }  // 解析失败：禁止写回
  | { status: 'legacy-mode' }           // 多猫迁移未完成：禁止写

/** 读整个域并区分四种状态 */
export function readScope<T>(domain: ScopedDomain): ScopeRead<T> {
  if (!activePetId()) return { status: 'legacy-mode' }
  const raw = rawGet0(SCOPED_DOMAINS[domain].next)
  if (!raw) return { status: 'empty' }
  try {
    const parsed = JSON.parse(raw) as Scoped<T>
    if (!parsed || parsed.v !== 2 || !parsed.byPet || typeof parsed.byPet !== 'object') {
      return { status: 'corrupt', raw }
    }
    return { status: 'ok', byPet: parsed.byPet as Record<string, T[]> }
  } catch {
    return { status: 'corrupt', raw }
  }
}

/** 读指定猫的数据，不受当前激活猫限制。删猫前要给笔数、跨猫合计用它 */
export function readScopedOf<T>(domain: ScopedDomain, petId: string): T[] | null {
  const st = readScope<T>(domain)
  if (st.status !== 'ok') return null
  const list = (st.byPet as Record<string, T[]>)[petId]
  return Array.isArray(list) ? list : null
}

/**
 * 唯一安全写入口：损坏时不写、写完回读校验。
 *
 * 返回 false 有两种情况：域损坏/未迁移（拒绝写），或写后回读不一致
 * （隐私模式、配额满 —— 这两种不会抛异常，只能靠读回来确认）。
 * 业务层拿这个返回值决定是否提示用户，别假装成功。
 */
export function writeScopedSafe<T>(domain: ScopedDomain, petId: string, list: T[]): boolean {
  const st = readScope<T>(domain)
  if (st.status === 'corrupt' || st.status === 'legacy-mode') return false
  const byPet: Record<string, T[]> = st.status === 'ok' ? { ...st.byPet } : {}
  byPet[petId] = list
  const next: Scoped<T> = { v: 2, byPet }
  rawSet0(SCOPED_DOMAINS[domain].next, JSON.stringify(next))
  const back = rawGet0(SCOPED_DOMAINS[domain].next)
  if (!back) return false
  try {
    const parsed = JSON.parse(back) as Scoped<T>
    const arr = parsed && parsed.byPet ? (parsed.byPet as Record<string, T[]>)[petId] : undefined
    return Array.isArray(arr) && arr.length === list.length
  } catch { return false }
}

/* ==================== 迁移 ==================== */

function readRawJSON<T>(key: string): T | null {
  const raw = rawGet0(key)
  if (raw == null) return null
  try { return JSON.parse(raw) as T } catch { return null }
}

/** 给数组元素补 petId；非数组（如单个 profile 对象）原样返回 */
function withPetId<T>(data: T, petId: string): T {
  if (Array.isArray(data)) {
    return data.map(item => (
      item && typeof item === 'object' && !('petId' in item)
        ? { ...item, petId }
        : item
    )) as any
  }
  if (data && typeof data === 'object' && !('petId' in data)) {
    return { ...(data as any), petId } as T
  }
  return data
}

/**
 * 把档案页存的品种/年龄回填到宠物索引，供健康对比页使用。
 * 幂等：索引里已有值就不覆盖 —— 用户在对比页手改过的不该被冲掉。
 */
export function backfillPetProfiles(): void {
  const idx = readPetIndex()
  if (!idx) return
  let changed = false
  const pets = idx.pets.map(p => {
    const key = 'cat_profile_v1' + (p.isLegacy ? '' : '_' + p.id)
    const raw = rawGet0(key)
    if (!raw) return p
    let prof: any
    try { prof = JSON.parse(raw) } catch { return p }
    if (!prof || typeof prof !== 'object') return p
    const cur = p.profile || {}
    const patch: PetProfile = {}
    for (const k of ['breed', 'age', 'birthDate', 'birthAccuracy', 'ageYears', 'ageMonths', 'agePrecision', 'ageSource', 'ageSetAt', 'gender', 'neutered', 'temper'] as const) {
      if ((cur as any)[k] == null && prof[k] != null) (patch as any)[k] = prof[k]
    }
    if (!Object.keys(patch).length) return p
    changed = true
    return { ...p, profile: { ...cur, ...patch } }
  })
  if (changed) patchPetIndex({ pets })
}

/**
 * 启动时同步调用一次，先于任何页面读取。
 * 幂等：只要 cat_pets_v1 存在就返回，包括迁移失败态（失败态留给设置页展示）。
 */
export function migrateIfNeeded(): void {
  if (readPetIndex()) return

  // 一次性读旧数据；注意 profile.vue 的 loadList() 在 key 缺失时会写空数组回去，
  // 所以必须先读完再初始化 v2，不能边读边让页面跑。
  const profileRaw = readRawJSON<any>(SCOPED_DOMAINS.profile.old)
  const nameRaw = rawGet0('cat_name_v1')
  const name = nameRaw || profileRaw?.name || t('engineFix.defaultPetName')
  const id = newPetId()

  // 先写一个 legacy 索引：此时页面行为完全等同迁移前
  writePetIndex({
    v: 1,
    mode: 'legacy',
    activeId: id,
    pets: [{
      id,
      name,
      createdAt: Date.now(),
      profile: profileRaw && typeof profileRaw === 'object' ? { ...profileRaw } : {},
      // 老猫继承原来的全局人格，迁移后它的语气不变
      personaId: (readRawJSON<string>('cat_persona_v1') || PET_PERSONAS[0]) as PetPersonaId,
      isLegacy: true
    }],
    migration: { done: false }
  })

  try {
    (Object.keys(SCOPED_DOMAINS) as ScopedDomain[]).forEach(domain => {
      const oldKey = SCOPED_DOMAINS[domain].old
      const data = readRawJSON<any>(oldKey)
      if (data == null) return
      const scoped = withPetId(data, id)
      // 统一包成数组域；原本就不是数组的（profile / intimacy / checkin）也放数组里
      const list = Array.isArray(scoped) ? scoped : [scoped]
      writeScoped(domain, id, list)
    })
    patchPetIndex({
      mode: 'scoped',
      migration: { done: true, at: Date.now() }
    })
  } catch (e) {
    // 留在 legacy：页面继续读旧 key，绝不出现半迁移状态
    patchPetIndex({ migration: { done: false, error: String(e) } })
  }
  // 旧 key 一个都不删
}

/* ==================== 回滚 / 清理（设置页显式调用） ==================== */

/** 一键回滚到旧版行为；旧 key 未动，所以零丢失 */
export function rollbackToLegacy(): void {
  patchPetIndex({ mode: 'legacy' })
}

/** 仅当已导出数据且用户二次确认后调用；软删，不物理删 */
export function archivePet(id: string): void {
  const idx = readPetIndex()
  if (!idx) return
  const pets = idx.pets.map(p => p.id === id ? { ...p, deletedAt: Date.now() } : p)
  const activeId = idx.activeId === id
    ? (pets.find(p => !p.deletedAt)?.id || idx.activeId)
    : idx.activeId
  patchPetIndex({ pets, activeId })
}

/** 硬删单个猫的所有作用域数据（调用方须先清理 moments Blob 与系统通知） */
export function purgePetScoped(id: string): void {
  (Object.keys(SCOPED_DOMAINS) as ScopedDomain[]).forEach(domain => {
    const key = SCOPED_DOMAINS[domain].next
    const raw = rawGet0(key)
    if (!raw) return
    try {
      const scope = JSON.parse(raw) as Scoped<unknown>
      if (scope.byPet && id in scope.byPet) {
        delete scope.byPet[id]
        rawSet0(key, JSON.stringify(scope))
      }
    } catch { /* 忽略损坏域 */ }
  })

  /**
   * 健康事件是独立 key（cat_health_v1，一整个数组，每条带 petId），
   * 不在 SCOPED_DOMAINS 里。只清分域会留下一只"已经不存在"的猫的完整病历，
   * 而且没有任何入口能再看到或删掉它——这是最不该留的数据。
   */
  const healthRaw = rawGet0('cat_health_v1')
  if (healthRaw) {
    try {
      const list = JSON.parse(healthRaw)
      if (Array.isArray(list)) {
        rawSet0('cat_health_v1', JSON.stringify(list.filter((e: any) => !e || e.petId !== id)))
      }
    } catch { /* 损坏就不动，避免把别人的记录一起清掉 */ }
  }

  /*
   * 体检化验数值同理：也不在 SCOPED_DOMAINS 里（key 是 cat_labs_v1 一张表），
   * 不单独清就会留下"猫已经不在了、化验单还在"的孤儿数据。
   */
  const labsRaw = rawGet0('cat_labs_v1')
  if (labsRaw) {
    try {
      const list = JSON.parse(labsRaw)
      if (Array.isArray(list)) {
        rawSet0('cat_labs_v1', JSON.stringify(list.filter((p: any) => !p || p.petId !== id)))
      }
    } catch { /* 损坏就不动 */ }
  }

  // 疫苗记录同理，不在分域表里
  const vacRaw = rawGet0('cat_vaccine_v1')
  if (vacRaw) {
    try {
      const list = JSON.parse(vacRaw)
      if (Array.isArray(list)) {
        rawSet0('cat_vaccine_v1', JSON.stringify(list.filter((s: any) => !s || s.petId !== id)))
      }
    } catch { /* 损坏就不动 */ }
  }

  // 记忆：profile 侧 key（cat_memories_v1_<id>）与「盯着」映射不在分域表里，删猫必须一起清
  // （readMemories 优先读 profile 键；不清就会留下「猫走了、记忆还在」的孤儿数据）
  rawRemove0('cat_memories_v1_' + id)
  rawRemove0('cat_watching_v1_' + id)

  // 猫的日记（按猫分组的对象）、喂食记录（按猫 id 做 key）、护理记录（数组带 petId）：删猫一起清，别留孤儿
  try {
    const dRaw = rawGet0('cat_diary_v1')
    if (dRaw) {
      const dBook = JSON.parse(dRaw)
      if (dBook && dBook.byPet && id in dBook.byPet) { delete dBook.byPet[id]; rawSet0('cat_diary_v1', JSON.stringify(dBook)) }
    }
  } catch { /* 损坏就不动 */ }
  try {
    const fRaw = rawGet0('cat_fed_v1')
    if (fRaw) {
      const fed = JSON.parse(fRaw)
      if (fed && typeof fed === 'object' && id in fed) { delete fed[id]; rawSet0('cat_fed_v1', JSON.stringify(fed)) }
    }
  } catch { /* 损坏就不动 */ }
  try {
    const cRaw = rawGet0('cat_care_log_v1')
    if (cRaw) {
      const list = JSON.parse(cRaw)
      if (Array.isArray(list)) rawSet0('cat_care_log_v1', JSON.stringify(list.filter((e: any) => !e || e.petId !== id)))
    }
  } catch { /* 损坏就不动 */ }

  const idx = readPetIndex()
  if (idx) patchPetIndex({ pets: idx.pets.filter(p => p.id !== id) })
}

/** 导出全部数据（迁移完成确认前的兜底），返回 JSON 文本 */
export function exportAll(): string {
  const out: Record<string, string | null> = {}
  const keys = [
    PET_INDEX_KEY,
    ...Object.values(SCOPED_DOMAINS).map(x => x.next),
    ...Object.values(SCOPED_DOMAINS).map(x => x.old),
    ...GLOBAL_KEYS
  ]
  keys.forEach(k => { out[k] = rawGet0(k) })
  return JSON.stringify(out, null, 2)
}

/** 测试/调试用，不对外暴露 UI */
export function _resetAllForTest(): void {
  ;[PET_INDEX_KEY, ...Object.values(SCOPED_DOMAINS).map(x => x.next)]
    .forEach(rawRemove)
}
