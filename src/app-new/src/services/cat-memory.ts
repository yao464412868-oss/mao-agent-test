/**
 * cat-memory.ts —— 按猫隔离的记忆系统（一只猫一个脑子）
 *
 * 为什么必须独立成模块：
 *   档案页把记忆写在 `cat_memories_v1_<petId>`（legacy 猫写 `cat_memories_v1`），
 *   而对话页的 relevantMemories 读的是 `cat_memories_v2`（只有迁移那一次写过）。
 *   两条路径各写各的，结果就是：
 *     · 档案页加的记忆，聊天时读不到；
 *     · 对话页检索永远拿"当前选中的那只猫"的记忆，不管现在是哪只在说话 ——
 *       于是 A 猫被问「你爱吃香肠吗」，它会用 B 猫的记忆回答「爱吃香肠」。
 *
 * 这个模块做三件事：
 *   1) 一个读取入口，兼容三种历史 key，永远读"这一只"的；
 *   2) 一个写入入口，同时写 profile 侧 key 和 v2 作用域，两边不再打架；
 *   3) 主人自己的事实单独存（主人爱吃鱼 ≠ 猫爱吃鱼），从源头杜绝张冠李戴。
 *
 * 纯 TypeScript，不依赖 uni，可在 node 里直接跑测试。
 */

import { t } from '../locale'

export type MemoryKind = 'preference' | 'event' | 'emotion' | 'promise' | 'watching'
/**
 * subject：watching 专用的"干净标题"（如「吃药」「洗澡」）。
 * 猫口吻的 text 适合直接进 prompt，但台词库想汇总"全家谁在盯什么"时，
 * 需要一句不带头尾客套的短语 —— 老数据没有这个字段，用 text 兜底即可。
 */
export type MemoryFact = {
  id: string
  text: string
  kind: MemoryKind
  at?: number
  subject?: string
  /** 原话：记下这条时主人说的那一句（≤80 字）；老数据没有也为空，不补造 */
  src?: string
  /** 标了「记错了」的时间戳：存在即不再进 prompt、不再被检索，记忆册单独列出可恢复 */
  wrongAt?: number
  /** 主人亲手改过措辞 */
  edited?: boolean
}
export type ExtractFact = { owner: boolean; petId?: string; text: string; kind: MemoryKind; explicit?: boolean }

const LEGACY_KEY = 'cat_memories_v1'
const V2_KEY = 'cat_memories_v2'
const INDEX_KEY = 'cat_pets_v1'
const OWNER_KEY = 'cat_owner_memories_v1'
const CAP_PER_CAT = 200
const CAP_OWNER = 80

/* ==================== 存储底座 ==================== */

function rawGet(key: string): string | null {
  try {
    const ls = (globalThis as any).localStorage
    if (ls && typeof ls.getItem === 'function') {
      const v = ls.getItem(key)
      return v == null ? null : String(v)
    }
  } catch { /* 隐私模式 */ }
  try {
    const v = (globalThis as any).uni?.getStorageSync?.(key)
    return v === '' || v == null ? null : String(v)
  } catch { return null }
}

function rawSet(key: string, val: string): void {
  try {
    const ls = (globalThis as any).localStorage
    if (ls && typeof ls.setItem === 'function') { ls.setItem(key, val); return }
  } catch { /* 隐私模式 */ }
  try { (globalThis as any).uni?.setStorageSync?.(key, val) } catch { /* 忽略 */ }
}

function parseArr(raw: string | null): MemoryFact[] {
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr.filter(x => x && typeof x.text === 'string' && x.text) : []
  } catch { return [] }
}

/* ==================== 猫索引（判断 legacy） ==================== */

type IndexPet = { id: string; name: string; isLegacy?: boolean; deletedAt?: number }
type Index = { mode?: string; activeId?: string; pets?: IndexPet[] }

function readIndex(): Index | null {
  const raw = rawGet(INDEX_KEY)
  if (!raw) return null
  try {
    const p = JSON.parse(raw)
    return p && Array.isArray(p.pets) ? p : null
  } catch { return null }
}

export function isLegacyPet(petId: string): boolean {
  // 'legacy' 是页面在"迁移未完成"时用的伪 id，它就该读写老 key
  if (!petId || petId === 'legacy') return true
  const idx = readIndex()
  if (!idx || !idx.pets) return false
  const p = idx.pets.find(x => x.id === petId)
  return !!(p && p.isLegacy)
}

export function petNameOf(petId: string): string {
  const idx = readIndex()
  const p = idx?.pets?.find(x => x.id === petId)
  return p?.name || ''
}

/**
 * 一句话里点的是哪只猫 —— 待办归属的唯一判据。
 *
 * 多猫家庭里「黑豆要洗澡」和「汤圆要吃药」必须是两条独立的事，
 * 各自写进各自猫的脑子，不能全堆在当前选中的那只名下。
 *
 * 判据保守一点，宁可归给当前猫（fallback），也别把「汤圆刚才吃了啥」
 * 这种只是提到名字的句子抢走。命中条件二选一：
 *   ① @名字（用户显式点名）
 *   ② 名字后面紧跟"要 / 得 / 该 / 需要 / 去 / 得去"等待办动词，
 *      或前面是"给 / 带 / 帮 / 替"这类服务动词
 * 多只都命中时取最先出现的那只（句子开头就是主语）。
 */
export function detectPetInText(
  text: string,
  pets: { id: string; name: string }[],
  fallbackId: string
): string {
  const q = String(text || '')
  if (!q || !pets.length) return fallbackId
  let best: { id: string; at: number } | null = null
  for (const p of pets) {
    if (!p.name) continue
    const at = q.indexOf(p.name)
    if (at < 0) continue
    const after = q.slice(at + p.name.length)
    const before = q.slice(0, at)
    const atNamed = /^[@＠]/.test(before.slice(-1)) || q.includes('@' + p.name)
    const ownsAction = /^(要|得|该|需要|得去|要去|去|明天|今天|下周|周末|待会|一会儿|等下)/.test(after)
    const asObject = /(给|带|帮|替|领)$/.test(before)
    if (atNamed || ownsAction || asObject) {
      if (!best || at < best.at) best = { id: p.id, at }
    }
  }
  return best ? best.id : fallbackId
}

/** 与档案页 pk() 完全一致：legacy 猫用老 key，其余猫带 id 后缀 */
function profileKey(petId: string): string {
  return isLegacyPet(petId) ? LEGACY_KEY : LEGACY_KEY + '_' + petId
}

/* ==================== 读 ==================== */

/**
 * 读这一只猫的记忆，三种历史 key 依次兜底：
 *   ① 档案页写的 per-pet key（唯一"活"的写入点）
 *   ② v2 作用域（迁移时写过，某些老版本可能只在这里有）
 *   ③ 老 key（仅 legacy 猫，避免它读成空）
 */
/** 旧规则把「它最近不太爱吃饭」记成「偏好：不吃饭」——把症状当喜好的错误条目，读到就过滤掉 */
function isBadSymptomPreference(x: any): boolean {
  if (!x || x.kind !== 'preference' || typeof x.text !== 'string') return false
  return /^不(?:太)?(?:爱|愛)?(?:吃|喝)?(?:饭|飯|东西|東西|食物|猫粮|貓糧|粮|糧)?$/.test(x.text.trim())
}

export function readMemories(petId: string): MemoryFact[] {
  if (!petId) return []
  const own = parseArr(rawGet(profileKey(petId)))
  if (own.length) return own.filter((x: any) => !isBadSymptomPreference(x))

  // ② v2
  const v2raw = rawGet(V2_KEY)
  if (v2raw) {
    try {
      const parsed = JSON.parse(v2raw)
      const list = parsed?.byPet?.[petId]
      if (Array.isArray(list) && list.length) {
        return list.filter((x: any) => x && typeof x.text === 'string' && x.text && !isBadSymptomPreference(x))
      }
    } catch { /* 忽略损坏 */ }
  }

  // ③ 只有 legacy 猫才允许回落到全局老 key，别的猫读到就是串味
  if (isLegacyPet(petId)) return parseArr(rawGet(LEGACY_KEY))
  return []
}

/* ==================== 写 ==================== */

/** 同时写 profile 侧 key 和 v2 作用域，档案页与对话页永远看到同一份 */
export function writeMemories(petId: string, list: MemoryFact[]): void {
  if (!petId) return
  const capped = list.slice(0, CAP_PER_CAT)
  rawSet(profileKey(petId), JSON.stringify(capped))

  let scope: any = { v: 2, byPet: {} }
  const raw = rawGet(V2_KEY)
  if (raw) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && parsed.byPet) scope = parsed
    } catch { /* 重建 */ }
  }
  scope.byPet[petId] = capped
  rawSet(V2_KEY, JSON.stringify(scope))
}

/** 归一化：压空白、去引号、限长 40 字 */
export function normalizeFact(text: string): string {
  return String(text || '')
    .replace(/\s+/g, '')
    .replace(/^[「『"'“”]+|[」』"'“”]+$/g, '')
    .replace(/[。！？!?，,；;：:]+$/g, '')
    .slice(0, 40)
}

function bigrams(s: string): string[] {
  const out: string[] = []
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2))
  return out
}

/** 两条事实是不是在说同一件事（bigram 覆盖 > 0.72 视为重复） */
export function isSameFact(a: string, b: string): boolean {
  const A = normalizeFact(a)
  const B = normalizeFact(b)
  if (!A || !B) return false
  if (A === B) return true
  const ag = bigrams(A)
  const bg = bigrams(B)
  if (!ag.length || !bg.length) return false
  const hit = ag.filter(g => bg.includes(g)).length
  return hit / Math.min(ag.length, bg.length) > 0.72
}

/* ==================== 「记错了」降权（存在条目自身上，不另开存储 key） ==================== */

/** 这句事实是不是被主人标过「记错了」——同类自动抽取不再写 */
export function isFactSuppressed(petId: string, text: string): boolean {
  if (!petId || !text) return false
  return readMemories(petId).some(m => !!m.wrongAt && isSameFact(m.text, text))
}

/** 标「记错了」：不再进 prompt/检索/邻居摘要；同类句子以后不自动写。可恢复。watching 绑着提醒，不支持标错 */
export function markMemoryWrong(petId: string, id: string): boolean {
  if (!petId || !id) return false
  const list = readMemories(petId)
  const hit = list.find(m => m.id === id)
  if (!hit || hit.kind === 'watching') return false
  if (hit.wrongAt) return true
  writeMemories(petId, list.map(m => m.id === id ? { ...m, wrongAt: Date.now() } : m))
  return true
}

/** 恢复一条被标错的记忆（重新参与检索与 prompt） */
export function restoreMemory(petId: string, id: string): boolean {
  if (!petId || !id) return false
  const list = readMemories(petId)
  const hit = list.find(m => m.id === id)
  if (!hit) return false
  writeMemories(petId, list.map(m => m.id === id ? { ...m, wrongAt: undefined } : m))
  return true
}

/** 主人亲手改措辞：清掉「记错了」标记；改成空或与别条重复则拒绝（返回 false，列表不变） */
export function editMemory(petId: string, id: string, text: string): boolean {
  if (!petId || !id) return false
  const clean = normalizeFact(text)
  if (clean.length < 2) return false
  const list = readMemories(petId)
  const hit = list.find(m => m.id === id)
  if (!hit) return false
  if (list.some(m => m.id !== id && isSameFact(m.text, clean))) return false
  writeMemories(petId, list.map(m => m.id === id ? { ...m, text: clean, wrongAt: undefined, edited: true } : m))
  return true
}

/** 删除一条记忆（watching 连带清掉「盯着」的提醒映射，提醒本身不动） */
export function deleteMemory(petId: string, id: string): boolean {
  if (!petId || !id) return false
  const list = readMemories(petId)
  if (!list.some(m => m.id === id)) return false
  writeMemories(petId, list.filter(m => m.id !== id))
  try {
    const key = 'cat_watching_v1_' + petId
    const map: Record<string, string> = JSON.parse(rawGet(key) || '{}') || {}
    if (map[id]) { delete map[id]; rawSet(key, JSON.stringify(map)) }
  } catch { /* 映射清理失败不影响删除 */ }
  return true
}

/** 记一件事到某只猫名下；重复的自动跳过，返回 null 表示没记。
 *  src 传主人原话（截 80 字）；如果同一条曾标过「记错了」又被重新说出，则复活 */
export function remember(petId: string, text: string, kind: MemoryKind = 'event', src?: string): MemoryFact | null {
  const t = normalizeFact(text)
  if (!petId || t.length < 2) return null
  const cleanSrc = String(src || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  const list = readMemories(petId)
  const dup = list.find(m => isSameFact(m.text, t))
  if (dup) {
    if (!dup.wrongAt) return null
    const revived: MemoryFact = { ...dup, wrongAt: undefined, at: Date.now(), ...(cleanSrc ? { src: cleanSrc } : {}) }
    writeMemories(petId, list.map(m => m.id === dup.id ? revived : m))
    return revived
  }
  const fact: MemoryFact = {
    id: 'm_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    text: t,
    kind,
    at: Date.now(),
    ...(cleanSrc ? { src: cleanSrc } : {})
  }
  writeMemories(petId, [fact, ...list].slice(0, CAP_PER_CAT))
  return fact
}

/* ==================== 主人自己的记忆（不属于任何一只猫） ==================== */

/**
 * 记一件「它在替你盯着的事」。
 *
 * 和普通 event 的区别：watching 有明确的到期/完成状态，完成后要转成 event，
 * 否则猫会在事情过去很久之后还一直问「你怎么还没去看医生」。
 *
 * text 由调用方按人格生成，并且已经是猫的口吻（如「我盯着她下午去复诊」），
 * 这样进 prompt 时主语天然正确，不用让模型猜这是谁的事。
 *
 * 安全边界：调用方必须把剂量、精确时间挡在模板之外——猫在聊天里说出
 * 「5ml」「18:00 吃」这类内容会踩合规底线，那是通知该做的事，不是猫的事。
 */
export function rememberWatching(
  petId: string,
  text: string,
  reminderId: string,
  subject?: string
): MemoryFact | null {
  const fact = remember(petId, text, 'watching')
  if (fact && subject) {
    const clean = normalizeFact(subject)
    if (clean) {
      const list = readMemories(petId).map(m => m.id === fact.id ? { ...m, subject: clean } : m)
      writeMemories(petId, list)
    }
  }
  if (fact && reminderId) {
    try {
      const key = 'cat_watching_v1_' + petId
      const map: Record<string, string> = JSON.parse(rawGet(key) || '{}') || {}
      map[fact.id] = reminderId
      rawSet(key, JSON.stringify(map))
    } catch { /* 映射失败不影响记忆本身 */ }
  }
  return fact
}

/** 待办完成：把 watching 转成普通 event，并去掉提醒映射 */
export function resolveWatching(petId: string, reminderId: string, doneText?: string): void {
  try {
    const key = 'cat_watching_v1_' + petId
    const map: Record<string, string> = JSON.parse(rawGet(key) || '{}') || {}
    const hits = Object.keys(map).filter(id => map[id] === reminderId)
    if (!hits.length) return
    const list = readMemories(petId)
    const converted: MemoryFact[] = []
    for (const m of list) {
      if (!hits.includes(m.id)) { converted.push(m); continue }
      m.kind = 'event'
      if (doneText) m.text = normalizeFact(doneText)
      // 完成文案可能和已存在的 event 重合（比如同一件事被记过两次），
      // 转换时按文本去重，避免猫以后把同一件事翻出来两遍
      if (!converted.some(x => isSameFact(x.text, m.text))) converted.push(m)
    }
    writeMemories(petId, converted)
    for (const id of hits) delete map[id]
    rawSet(key, JSON.stringify(map))
  } catch { /* 清理失败不影响主流程 */ }
}

export function readOwnerMemories(): MemoryFact[] {
  return parseArr(rawGet(OWNER_KEY))
}

export function rememberOwner(text: string, kind: MemoryKind = 'event', src?: string): MemoryFact | null {
  const t = normalizeFact(text)
  if (t.length < 2) return null
  const list = readOwnerMemories()
  if (list.some(m => isSameFact(m.text, t))) return null
  const cleanSrc = String(src || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  const fact: MemoryFact = {
    id: 'o_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    text: t, kind, at: Date.now(),
    ...(cleanSrc ? { src: cleanSrc } : {})
  }
  rawSet(OWNER_KEY, JSON.stringify([fact, ...list].slice(0, CAP_OWNER)))
  return fact
}

/* ==================== 检索（Mem0 式：只取相关的一小撮） ==================== */

function score(query: string, text: string): number {
  const q = String(query || '').replace(/\s+/g, '')
  const t = String(text || '')
  if (!q || !t) return 0
  // 单字（"鱼""猫"）没有 bigram，直接按包含判断，否则问「爱吃鱼吗」永远检索不到「爱吃鱼」
  if (q.length < 2) {
    return t.includes(q) ? (/怕|喜欢|爱|讨厌|不吃|罐头|打雷/.test(t) ? 1.3 : 0.8) : 0
  }
  const qg = bigrams(q)
  const tg = bigrams(t)
  const hit = qg.filter(g => tg.includes(g)).length
  if (!hit) return 0
  // 只有先有字面命中，才给"怕/喜欢/讨厌/罐头"这类关键事实加权；
  // 否则随便一条带「喜欢」的记忆都会混进来，把 prompt 污染掉。
  const boost = /怕|喜欢|爱|讨厌|不吃|罐头|打雷/.test(t) ? 0.5 : 0
  return hit / qg.length + boost
}

export function searchMemories(petId: string, query: string, limit = 4): string[] {
  const list = readMemories(petId).filter(m => !m.wrongAt)
  // watching（正在替主人盯着的事）不参与相关度筛选，始终带进 prompt。
  // 原因：用户问法千变万化（「我明天有什么安排」「那件事呢」「待会儿干嘛」），
  // 和实际记录的词往往没有字面重合，bigram 打分会把它们全部漏掉。
  // 这类记忆数量少、时效强，全给模型反而才是对的。
  const watching = list
    .filter(m => m.kind === 'watching')
    .slice(0, 3)
    .map(m => '[盯着] ' + m.text.slice(0, 80))
  const normal = list
    .filter(m => m.kind !== 'watching')
    .map(m => ({ text: m.text.slice(0, 80), s: score(query, m.text) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map(x => x.text)
  return [...watching, ...normal]
}

export function searchOwnerMemories(query: string, limit = 3): string[] {
  return readOwnerMemories()
    .map(m => ({ text: m.text.slice(0, 80), s: score(query, m.text) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map(x => x.text)
}

export function hasSameFactAs(petId: string, text: string): boolean {
  return readMemories(petId).some(m => isSameFact(m.text, text))
}

/* ==================== 家里的其他猫（只给"别人家的事"，不许认领） ==================== */

export type Housemate = {
  id: string
  name: string
  facts: string[]
  /** 这只猫正替主人盯着的事（猫口吻，最多 3 条）—— 让它知道家里谁在盯什么 */
  watching: string[]
}

/**
 * 其他猫的事实摘要。刻意只挑"偏好类"的几条：
 * 猫会知道「B 爱吃香肠」，但那是 B 的事 —— 注入 prompt 时单独放在
 * 【家里其他猫】块里，并明确要求不能当成自己的喜好。
 *
 * 多猫盯事：watching 单独成字段带出来，prompt 才写得出
 * 「汤圆在盯吃药、黑豆在盯洗澡，但那是它们盯的，不许说成你在盯」。
 */
export function housematesOf(petId: string, perCat = 3): Housemate[] {
  const idx = readIndex()
  if (!idx || !idx.pets) return []
  const others = idx.pets.filter(p => p.id !== petId && !p.deletedAt)
  const out: Housemate[] = []
  for (const p of others) {
    const mems = readMemories(p.id).filter(m => !m.wrongAt)
    const facts = mems
      .filter(m => m.kind === 'preference' || /爱|喜欢|怕|讨厌|不吃|吃|罐头/.test(m.text))
      .slice(0, perCat)
      .map(m => m.text.slice(0, 30))
    const watching = mems
      .filter(m => m.kind === 'watching')
      .slice(0, 3)
      .map(m => (m.subject ? m.subject : m.text).slice(0, 24))
    out.push({ id: p.id, name: p.name, facts, watching })
  }
  return out
}

/* ==================== 从聊天里学事实（宁可不学，也不许记错主体） ==================== */

const STOP = /什么|哪个|哪只|怎么|怎样|这个|那个|一下|吗|呢|吧|没有|不|啥/

const PATTERNS: { re: RegExp; kind: MemoryKind; build: (m: RegExpMatchArray) => string }[] = [
  // 否定必须排在正向之前：「我不喜欢吃香菜」原来被下面的「喜欢吃」规则吃掉，
  // 记成「爱吃香菜」—— 语义记反比记不住更伤，主人当场就知道它没听懂。
  //
  // 每条规则都同时认简繁两种写法：繁体用户打「牠愛吃罐頭」，不能一条都抽不出来。
  // 抽到的内容保留用户原样（他自己写的字最准），只有前缀按界面语言走。
  { re: /不(?:太)?(?:爱|愛|喜欢|喜歡)(吃|喝)?([\u4e00-\u9fa5]{1,6})/, kind: 'preference', build: m => (m[1] ? t('mem.p1') : t('mem.p2')) + m[2].replace(/[啊呀呢吧了哦嘛啦]+$/, '') },
  // 爱吃鱼 / 最喜欢吃香肠 / 爱喝羊奶
  { re: /(?:最|超|特别|特別|很)?(?:爱吃|愛吃|喜欢吃|喜歡吃|爱喝|愛喝|喜欢喝|喜歡喝)([\u4e00-\u9fa5]{1,6})/, kind: 'preference', build: m => t('mem.p3') + m[1] },
  { re: /(?:最|超|特别|特別|很)?(?:喜欢|喜歡)([\u4e00-\u9fa5]{1,6}?)(?:$|[，。！？、])/, kind: 'preference', build: m => t('mem.p4') + m[1] },
  { re: /怕([\u4e00-\u9fa5]{1,6})/, kind: 'emotion', build: m => t('mem.p5') + m[1] },
  { re: /(?:讨厌|討厭)([\u4e00-\u9fa5]{1,6})/, kind: 'emotion', build: m => t('mem.p6') + m[1] },
  { re: /(?:不吃|不能吃|不敢吃)([\u4e00-\u9fa5]{1,6})/, kind: 'preference', build: m => t('mem.p1') + m[1] },
  { re: /(?:答应|答應|说好|說好|承诺|承諾)(?:你)?([\u4e00-\u9fa5]{2,10})/, kind: 'promise', build: m => m[1] },

  // ===== 事件类扩充（诊断：原来只认 6 种句式，"打疫苗/被骂/加班"全丢） =====
  // 身体/医疗事件：带去打疫苗 / 去看病 / 做了绝育 / 洗了澡
  { re: /(?:带(?:它|牠|他|她|你)?去|去)(打疫苗|看病|看医生|看醫生|体检|體檢|洗澡|剪指甲|做绝育|做絕育|打虫|打蟲)/, kind: 'event', build: m => t('mem.p7') + m[1] },
  // 主人遭遇：被骂 / 被批评 / 被夸 / 被气到（记给主人，下一轮能接住情绪）
  { re: /被(?:老板|老闆|领导|領導|老师|老師|同事|客户|客戶|人)?(骂|罵|批评|批評|训|訓|怼|懟|夸|誇|表扬|表揚|气到|氣到)/, kind: 'event', build: m => t('mem.p8') + m[1] },
  // 工作/生活状态：加班 / 出差 / 搬家 / 生日 / 纪念日
  { re: /(加班到?晚|加班|出差|搬家|过生日|過生日|生日|纪念日|紀念日|考试|考試|面试|面試)(?:了|吧)?/, kind: 'event', build: m => m[1] },
  // 明确的时间锚点 + 做过的事：昨天/今天/上周 + 去了X / 做了X
  { re: /(?:昨天|今天|上周|上週|前几天|前幾天)(去|做了|买了|買了|吃了)([\u4e00-\u9fa5]{1,8})/, kind: 'event', build: m => m[1] + m[2] }
]

/**
 * 「食欲下降 / 不爱吃饭」是状态描述，不是喜好（P0-4）。
 * 「它最近不太爱吃饭」原来被偏好规则抽成「不吃饭 · 偏好」——语义反了，用户看一眼就不信。
 * 这类句子交给健康链路（健康记录 + 分诊），不进「它记得」；明确的「不爱吃鱼」不受影响。
 */
function looksLikeAppetiteSymptom(raw: string): boolean {
  const s = String(raw || '')
  if (/(?:不爱|不愛|不太爱|不太愛|不肯|不想|不敢|不)(?:吃|喝)\s*(?:饭|飯|东西|東西|食物|猫粮|貓糧|粮|糧)/.test(s)) return true
  if (/没胃口|沒胃口|食欲|食慾|胃口\s*(?:差|不好|不太好|不行)|吃得少|吃的少|吃不下|拒食|没怎么吃|沒怎麼吃/.test(s)) return true
  return false
}

function looksLikeQuestion(text: string): boolean {
  return /[？?]|吗$|呢$|什么|几点|多久|多少|哪儿|哪里/.test(text)
}

/**
 * 从主人这句话里抽取"可以记的事实"，返回带主体归属的结果。
 *
 * 三条硬规则（都是为了不张冠李戴）：
 *   1) 问句不学 ——「你爱吃香肠吗」不是在陈述事实；
 *   2) 提到某只猫的名字，就记到那只猫头上（"汤圆爱吃鱼"）；
 *   3) 说「我」且没提猫名，那是主人的事，记到主人记忆里，绝不当成猫的。
 */
export function extractFacts(
  text: string,
  opts: { petId: string; pets: { id: string; name: string }[] }
): ExtractFact[] {
  const raw = String(text || '').trim()
  if (!raw || raw.length > 60) return []
  if (looksLikeQuestion(raw)) return []

  const out: ExtractFact[] = []

  // 显式「记住 xx」优先：主人明说要记，主体按猫名判断，没有猫名就记给正在说话的这只
  const memo = raw.match(/(?:记住|记一下|记着|别忘了)[，,:：\s]*(.+)/)
  if (memo) {
    const body = normalizeFact(memo[1])
    if (body.length >= 2) {
      const named = opts.pets.find(p => p.name && raw.includes(p.name))
      if (named) {
        // 「记住，香肠怕打雷」→ 存「怕打雷」，名字只是归属信号，不该进事实正文
        const clean = normalizeFact(body.replace(named.name, ''))
        out.push({ owner: false, petId: named.id, text: clean || body, kind: 'event', explicit: true })
      } else if (/^我/.test(body)) {
        out.push({ owner: true, text: body.replace(/^我/, '主人'), kind: 'event', explicit: true })
      } else {
        out.push({ owner: false, petId: opts.petId, text: body, kind: 'event', explicit: true })
      }
    }
    return out
  }

  for (const p of PATTERNS) {
    const m = raw.match(p.re)
    if (!m) continue
    const hit = m[1]
    if (!hit || STOP.test(hit) || hit.length < 1) continue
    // P0-4：食欲/症状句不写成「偏好」（交给健康引导）；其他偏好规则照旧
    if (p.kind === 'preference' && looksLikeAppetiteSymptom(raw)) continue
    const fact = p.build(m)
    const named = opts.pets.find(x => x.name && raw.includes(x.name))
    if (named) {
      out.push({ owner: false, petId: named.id, text: fact, kind: p.kind })
    } else if (/^我/.test(raw) || /我家/.test(raw)) {
      // 主人自称 → 主人自己的事
      out.push({ owner: true, text: '主人' + fact, kind: p.kind })
    } else {
      // 没主语、没猫名（如「爱吃鱼是吧」）→ 记给当前说话的这只，风险最低的合理归属
      out.push({ owner: false, petId: opts.petId, text: fact, kind: p.kind })
    }
    break
  }
  return out
}

/** 把已抽出的事实落库（原话整句记为 src）；标过「记错了」的同类自动事实跳过，显式「记住」不受限 */
export function learnFacts(facts: ExtractFact[], src?: string): { n: number; ids: string[] } {
  let n = 0
  const ids: string[] = []
  const cleanSrc = String(src || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  for (const f of facts) {
    if (f.owner) {
      const r = rememberOwner(f.text, f.kind, cleanSrc)
      if (r) { n++; ids.push(r.id) }
    } else if (f.petId) {
      if (!f.explicit && isFactSuppressed(f.petId, f.text)) continue
      const r = remember(f.petId, f.text, f.kind, cleanSrc)
      if (r) { n++; ids.push(r.id) }
    }
  }
  return { n, ids }
}

/** 把抽到的事实落库；返回真正记下的条数（供测试/调试） */
export function learnFromText(
  text: string,
  opts: { petId: string; pets: { id: string; name: string }[] }
): number {
  return learnFacts(extractFacts(text, opts), text).n
}

/** 撤销刚记下的几条（按 id 批量删，供草稿卡「撤销」用） */
export function removeMemories(petId: string, ids: string[]): number {
  if (!petId || !ids.length) return 0
  const list = readMemories(petId)
  const next = list.filter(m => !ids.includes(m.id))
  if (next.length === list.length) return 0
  writeMemories(petId, next)
  return list.length - next.length
}

/* ==================== 偏好回答（不连模型也要答对"你爱吃X吗"） ==================== */

export type PreferenceProbe = { food: string; own: string | null }

/**
 * 判断主人是不是在问"你爱不爱吃 X / 你喜不喜欢 X"。
 * 返回被问到的那个词，以及这只猫自己记忆里最接近的一条（没有就是 null）。
 * 上层据此决定：说自己爱吃的；或者说"那是别人的事"；绝不拿别的猫的答案。
 */
export function probePreference(petId: string, text: string): PreferenceProbe | null {
  const q = String(text || '')
  const m = q.match(/(?:爱吃|喜欢吃|喜欢|爱吃不爱吃|吃不吃)([\u4e00-\u9fa5]{1,6})/)
  if (!m) return null
  const food = m[1].replace(/[吗呢啊呀？?。，,]/g, '')
  if (!food || STOP.test(food)) return null
  const own = searchMemories(petId, food, 1)[0] || null
  return { food, own }
}
