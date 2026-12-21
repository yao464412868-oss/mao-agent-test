import { t } from '../locale'
/**
 * expense.ts —— 账单（给猫花的钱）
 *
 * 三条设计约束，改之前先看：
 *
 * ① 金额一律存「整数分」，永远不存浮点。
 *    这是记账类 App 的铁律（MoneyWallet / Kitty Money / BookKeepX 都是这么做的）：
 *    0.1 + 0.2 !== 0.3，累计几十笔之后总额就会和用户自己算的对不上。
 *    转换只在两处发生：parseYuan（字符串 → 分）、formatCents（分 → 字符串）。
 *    **不要**用 parseFloat(x) * 100，那一步就把误差带进来了。
 *
 * ② 读写必须走 store 的 readScope / writeScopedSafe。
 *    不能用自己的 pk() 拼 key，也不能用 writeScoped —— 后者在 JSON 损坏时
 *    会以空为底重建，其余猫的账目一次全灭。项目里 moments / memories
 *    已经因为「双写路径」被收拾过一轮，账目不能再成为第三个。
 *
 * ③ monthKey 写入时定格，用本地时区算。
 *    不用 toISOString()：那是 UTC，UTC+8 的用户在月初 0~8 点记的账会落到上个月。
 */

import { readScope, readScopedOf, writeScopedSafe, activePetId } from './store'

/* ==================== 类型 ==================== */

/** 固定 6 类。不做自定义分类——那需要分类管理页，成本翻倍、收益很低 */
export type ExpenseCat = 'food' | 'medical' | 'supply' | 'vaccine' | 'grooming' | 'other'

export const EXPENSE_CATS: ExpenseCat[] = ['food', 'medical', 'supply', 'vaccine', 'grooming', 'other']

export type Expense = {
  id: string
  /** 金额，整数「分」。恒为正 */
  cents: number
  cat: ExpenseCat
  /** 发生时间戳（毫秒）。补记上月账时是过去的日期 */
  at: number
  /** 冗余的月份键 'YYYY-MM'，写入时按本地时区定格，之后不重算 */
  monthKey: string
  note?: string
  /** 可选：关联到某次就诊事件（health 模块的 event id） */
  visitId?: string
}

/** 旧版预算结构，只为兼容已有数据而保留（读取时会迁移成 BudgetMap） */
export type LegacyBudget = {
  cents: number
  /** 从哪个月开始生效 'YYYY-MM' */
  from: string
}

/* ==================== 金额换算 ==================== */

/**
 * 人民币字符串 → 整数分。
 * 只接受 `12`、`12.5`、`12.50` 这类，最多两位小数。
 * 全程用字符串运算，不经过浮点。
 */
export function parseYuan(input: string): number | null {
  const t = (input || '').trim().replace(/,/g, '').replace(/^¥/, '')
  if (!t) return null
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(t)) return null
  const [intPart, decPart = ''] = t.split('.')
  const fen = Number((decPart + '00').slice(0, 2))
  const cents = Number(intPart) * 100 + fen
  if (!Number.isFinite(cents) || cents <= 0) return null
  return cents
}

/** 整数分 → '12.50'（不带货币符号、不带千分位，给输入框和小计用） */
export function formatCents(cents: number): string {
  const n = Math.max(0, Math.round(cents || 0))
  return `${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}`
}

/** 整数分 → '¥1,280'（列表和总额用，满 100 元时省略角分） */
export function formatMoney(cents: number): string {
  const n = Math.max(0, Math.round(cents || 0))
  const yuan = Math.floor(n / 100)
  const fen = n % 100
  const grouped = String(yuan).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  // 币别随界面语言：简体 ¥，繁体（台湾）NT$ —— 原来写死 ¥，繁体实测报「固定人民币」
  const cur = t('expense.cur')
  return fen === 0 ? `${cur}${grouped}` : `${cur}${grouped}.${String(fen).padStart(2, '0')}`
}

/* ==================== 月份 ==================== */

/** 本地时区的月份键。**不要**用 toISOString().slice(0,7) */
export function monthKeyOf(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function currentMonthKey(): string {
  return monthKeyOf(Date.now())
}

/** 上一个月键 */
export function prevMonthKey(key: string): string {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/* ==================== 读写 ==================== */

/** 当前猫的全部账目，按时间倒序 */
export function listExpenses(petId?: string): Expense[] {
  const pid = petId || activePetId()
  if (!pid) return []
  const list = readScopedOf<Expense>('expenses', pid) || []
  return list.slice().sort((a, b) => b.at - a.at)
}

export type AddResult = { ok: true; item: Expense } | { ok: false; reason: 'storage' | 'invalid' }

export function addExpense(input: {
  cents: number
  cat: ExpenseCat
  at?: number
  note?: string
  visitId?: string
}, petId?: string): AddResult {
  const pid = petId || activePetId()
  if (!pid) return { ok: false, reason: 'invalid' }
  if (!Number.isFinite(input.cents) || input.cents <= 0) return { ok: false, reason: 'invalid' }
  const at = input.at || Date.now()
  const item: Expense = {
    id: 'e_' + at.toString(36) + Math.random().toString(36).slice(2, 6),
    cents: Math.round(input.cents),
    cat: input.cat,
    at,
    // 定格：补记上月账时按 at 算月份，之后改时区也不重算
    monthKey: monthKeyOf(at),
    note: (input.note || '').trim().slice(0, 40) || undefined,
    visitId: input.visitId || undefined,
  }
  const list = readScopedOf<Expense>('expenses', pid) || []
  const ok = writeScopedSafe<Expense>('expenses', pid, [item, ...list])
  return ok ? { ok: true, item } : { ok: false, reason: 'storage' }
}

export function removeExpense(id: string, petId?: string): boolean {
  const pid = petId || activePetId()
  if (!pid) return false
  const list = readScopedOf<Expense>('expenses', pid) || []
  const next = list.filter(e => e.id !== id)
  if (next.length === list.length) return true
  return writeScopedSafe<Expense>('expenses', pid, next)
}

/**
 * 改一笔。
 *
 * **改日期必须重算 monthKey** —— 这是最容易漏的一处：
 * 只改 at 不改 monthKey，这笔就会「日期是上个月、统计还留在本月」，
 * 而且没有任何报错，月末对账时才看得出来。
 */
export function updateExpense(
  id: string,
  patch: Partial<Pick<Expense, 'cents' | 'cat' | 'at' | 'note'>>,
  petId?: string
): boolean {
  const pid = petId || activePetId()
  if (!pid) return false
  const list = readScopedOf<Expense>('expenses', pid) || []
  const idx = list.findIndex(e => e.id === id)
  if (idx < 0) return false
  const old = list[idx]
  const at = patch.at ?? old.at
  const cents = patch.cents ?? old.cents
  if (!Number.isFinite(cents) || cents <= 0) return false
  const next: Expense = {
    ...old,
    cents: Math.round(cents),
    cat: patch.cat ?? old.cat,
    at,
    monthKey: monthKeyOf(at),
    note: patch.note !== undefined
      ? ((patch.note || '').trim().slice(0, 40) || undefined)
      : old.note,
  }
  const arr = list.slice()
  arr[idx] = next
  return writeScopedSafe<Expense>('expenses', pid, arr)
}

/** 把刚删掉的一条放回去（撤销用），保持原 id 与时间 */
export function restoreExpense(item: Expense, petId?: string): boolean {
  const pid = petId || activePetId()
  if (!pid) return false
  const list = readScopedOf<Expense>('expenses', pid) || []
  if (list.some(e => e.id === item.id)) return true
  const next = [item, ...list].sort((a, b) => b.at - a.at)
  return writeScopedSafe<Expense>('expenses', pid, next)
}

/* ==================== 聚合 ==================== */

export function expensesOfMonth(list: Expense[], monthKey: string): Expense[] {
  return list.filter(e => e.monthKey === monthKey)
}

export function sumOfMonth(list: Expense[], monthKey: string): number {
  return expensesOfMonth(list, monthKey).reduce((s, e) => s + e.cents, 0)
}

export type CatSlice = { cat: ExpenseCat; cents: number; percent: number }

/**
 * 分类占比，保证百分比合计正好 100（最大余额法）。
 *
 * 直接 Math.round 每项会让 33.3/33.3/33.3 变成 33/33/33 = 99，
 * 用户会觉得少算了。最大余额法把余数按小数部分从大到小补，合计恒为 100。
 */
export function byCategory(list: Expense[], monthKey: string): CatSlice[] {
  const rows = expensesOfMonth(list, monthKey)
  const total = rows.reduce((s, e) => s + e.cents, 0)
  if (total <= 0) return []
  const map = new Map<ExpenseCat, number>()
  for (const e of rows) map.set(e.cat, (map.get(e.cat) || 0) + e.cents)
  const items = [...map.entries()].map(([cat, cents]) => ({ cat, cents }))
    .sort((a, b) => b.cents - a.cents)

  // 先按千分比取整，再补余数
  const raw = items.map(it => ({ ...it, exact: (it.cents * 100000) / total }))
  const floors = raw.map(it => ({ ...it, p: Math.floor(it.exact / 1000) }))
  let used = floors.reduce((s, it) => s + it.p, 0)
  const byRemainder = floors
    .map((it, i) => ({ i, rem: it.exact - it.p * 1000 }))
    .sort((a, b) => b.rem - a.rem)
  let k = 0
  while (used < 100 && byRemainder.length) {
    floors[byRemainder[k % byRemainder.length].i].p += 1
    used++
    k++
  }
  return floors.map(it => ({ cat: it.cat, cents: it.cents, percent: it.p }))
}

/** 环比：上月完全没有账目时返回 null（不显示「比上月少 100%」这种废话） */
export function compareWithPrev(list: Expense[], monthKey: string): { prev: number; diff: number } | null {
  const prevKey = prevMonthKey(monthKey)
  const prevRows = expensesOfMonth(list, prevKey)
  if (!prevRows.length) return null
  const prev = prevRows.reduce((s, e) => s + e.cents, 0)
  const cur = sumOfMonth(list, monthKey)
  return { prev, diff: cur - prev }
}

/* ==================== 预算 ==================== */
/**
 * 预算是**按月存的**：`{ '2026-11': 50000, '2026-12': 80000 }`。
 *
 * 为什么不是「单值 + 生效月」：
 * 原实现存 `[{cents, from}]`，改预算 = 覆盖那唯一一条，`from` 变成当前月。
 * 后果是**历史预算被抹掉** —— 11 月设 500、12 月改 800，再回看 11 月
 * 会显示「还没设预算」。用户看到的是"我明明设过，怎么没了"。
 *
 * 现在的语义：
 *   · 某月自己设过 → 用那个值
 *   · 没设过 → 沿用**之前最近一个**设过的月（"设一次之后每月沿用"）
 *   · 从来没有 → 0（没设）
 * 这样改 12 月的预算不会碰到 11 月，也不会影响未来月。
 */
export type BudgetMap = Record<string, number>

/** 把存储里的任意形态归一成 BudgetMap（兼容旧的 [{cents, from}]） */
function normalizeBudget(raw: any): BudgetMap {
  if (!raw) return {}
  // 新格式：{ byMonth: {...} }（writeScopedSafe 包了一层数组）
  const first = Array.isArray(raw) ? raw[0] : raw
  if (!first) return {}
  if (first.byMonth && typeof first.byMonth === 'object') {
    const out: BudgetMap = {}
    for (const k of Object.keys(first.byMonth)) {
      const v = Number(first.byMonth[k])
      if (Number.isFinite(v) && v > 0) out[k] = Math.round(v)
    }
    return out
  }
  // 旧格式：{ cents, from } —— 迁移成单月记录，不丢数据
  if (Number.isFinite(first.cents) && first.cents > 0 && typeof first.from === 'string') {
    return { [first.from]: Math.round(first.cents) }
  }
  return {}
}

function readBudgetMap(pid: string): BudgetMap {
  return normalizeBudget(readScopedOf<any>('budget', pid))
}

/** 某个月的预算（含沿用）。0 = 没设 */
export function budgetOf(monthKey: string, petId?: string): number {
  const pid = petId || activePetId()
  if (!pid) return 0
  const map = readBudgetMap(pid)
  if (map[monthKey] != null) return map[monthKey]
  // 沿用：取 <= 该月的最近一个月。字典序对 'YYYY-MM' 就是时间序
  const earlier = Object.keys(map).filter(k => k <= monthKey).sort()
  return earlier.length ? map[earlier[earlier.length - 1]] : 0
}

/** 该月是否自己设过（而不是沿用来的）。界面上要区分「改」和「设」 */
export function hasOwnBudget(monthKey: string, petId?: string): boolean {
  const pid = petId || activePetId()
  if (!pid) return false
  return readBudgetMap(pid)[monthKey] != null
}

/** 设某个月的预算。monthKey 省略时用当前月 */
export function setBudget(cents: number, monthKey?: string, petId?: string): boolean {
  const pid = petId || activePetId()
  if (!pid) return false
  if (!Number.isFinite(cents) || cents <= 0) return false
  const mk = monthKey || currentMonthKey()
  const map = readBudgetMap(pid)
  map[mk] = Math.round(cents)
  return writeScopedSafe<any>('budget', pid, [{ byMonth: map }])
}

export type BudgetProgress = {
  budget: number
  spent: number
  /** 0~1+，超过 1 表示超支。未设预算时为 0 */
  ratio: number
  /** 'safe' | 'warn'(80%) | 'over'(100%) | 'none' */
  level: 'none' | 'safe' | 'warn' | 'over'
}

/**
 * 预算进度。
 * budget 为 0 / 未设时**必须**走 'none' 分支 —— 否则
 * `spent * 100 >= budget * 80` 在 budget=0 时恒真，第一次记账就报超支。
 */
export function budgetProgress(list: Expense[], monthKey: string, budgetCents: number): BudgetProgress {
  const spent = sumOfMonth(list, monthKey)
  if (!budgetCents || budgetCents <= 0) {
    return { budget: 0, spent, ratio: 0, level: 'none' }
  }
  const ratio = spent / budgetCents
  let level: BudgetProgress['level'] = 'safe'
  if (ratio >= 1) level = 'over'
  else if (ratio >= 0.8) level = 'warn'
  return { budget: budgetCents, spent, ratio, level }
}

/** 全部猫的账目合计（档案页「你为它花了」用不到，但删猫确认要给笔数） */
export function countOfPet(petId: string): number {
  return (readScopedOf<Expense>('expenses', petId) || []).length
}

/** 所有猫的账目（跨猫统计 / 校验用），域损坏时返回空并标记 */
export function readAllExpenses(): Record<string, Expense[]> {
  const st = readScope<Expense>('expenses')
  return st.status === 'ok' ? st.byPet : {}
}

/* ==================== 多猫全家口径（只读聚合，不改存储） ==================== */

/** 带归属猫信息的账目（全家视图 / 跨猫统计用） */
export type PetExpense = Expense & { petId: string; petName: string }

export type FamilyExpenses = {
  status: 'ok' | 'empty' | 'corrupt' | 'legacy-mode'
  /** 只含「当前还活着的猫」（pets 白名单）的账目，按时间倒序 */
  rows: PetExpense[]
  byPet: Record<string, Expense[]>
}

/**
 * 读全家账目：只认传入的 pets 白名单。
 * 已删猫/孤儿 key 不进合计；损坏如实返回 corrupt，不当成「还没记过」。
 */
export function readFamilyExpenses(pets: { id: string; name: string }[]): FamilyExpenses {
  const st = readScope<Expense>('expenses')
  if (st.status === 'legacy-mode') return { status: 'legacy-mode', rows: [], byPet: {} }
  if (st.status === 'corrupt') return { status: 'corrupt', rows: [], byPet: {} }
  if (st.status === 'empty') return { status: 'empty', rows: [], byPet: {} }
  const byPet: Record<string, Expense[]> = {}
  const rows: PetExpense[] = []
  for (const p of pets || []) {
    const list = Array.isArray(st.byPet[p.id]) ? st.byPet[p.id] : []
    byPet[p.id] = list
    for (const e of list) rows.push({ ...e, petId: p.id, petName: p.name })
  }
  rows.sort((a, b) => b.at - a.at)
  return { status: 'ok', rows, byPet }
}

export type PetMonthRow = { petId: string; name: string; cents: number; count: number }

/** 全家每只猫某月的合计与笔数（0 笔的猫也返回，cents=0 count=0，界面写「本月还没记过」） */
export function perPetMonth(
  byPet: Record<string, Expense[]>,
  pets: { id: string; name: string }[],
  monthKey: string
): PetMonthRow[] {
  return (pets || []).map(p => {
    const rows = (byPet[p.id] || []).filter(e => e && e.monthKey === monthKey)
    return { petId: p.id, name: p.name, cents: rows.reduce((s, e) => s + (Number(e.cents) || 0), 0), count: rows.length }
  })
}

/** 一组账目的合计（整数分，不经过浮点） */
export function sumCents(rows: Expense[]): number {
  return (rows || []).reduce((s, e) => s + (Number(e && e.cents) || 0), 0)
}

/* ==================== 从对话里猜金额（只建议，不自动入账）==================== */

/**
 * 关键词 → 分类。**顺序有意义**：
 * "医院买的药"要归医疗而不是用品，所以医疗排在用品前面。
 */
const CAT_HINTS: { re: RegExp; cat: ExpenseCat }[] = [
  { re: /医院|醫院|看病|诊|診|医生|醫生|药|藥|检查|檢查|手术|手術|化验|化驗|挂水|掛水/, cat: 'medical' },
  { re: /疫苗|驱虫|驅蟲|打针|打針|绝育|絕育|免疫/, cat: 'vaccine' },
  { re: /洗澡|美容|剪毛|修甲|剃毛|洗护|洗護/, cat: 'grooming' },
  { re: /粮|糧|罐头|罐頭|零食|冻干|凍乾|主食|湿粮|濕糧|生骨肉|猫条|貓條/, cat: 'food' },
  { re: /猫砂|貓砂|玩具|窝|窩|抓板|用品|爬架|猫包|貓包/, cat: 'supply' },
]

/**
 * 从一句话里猜出金额与分类。
 *
 * **只在有货币标记时才返回**（元 / 块 / ¥ / rmb）。
 * 理由：「花了 268」这种没单位的说法，和「3 岁」「2 只」「5 点」长得一样，
 * 没有单位就无法区分。宁可少识别，也不要频繁误弹建议——
 * 误弹比不弹更烦人，用户会直接把功能关掉。
 *
 * 返回 null 表示"不建议记账"，调用方据此决定是否显示胶囊。
 */
export function guessExpense(text: string): { cents: number; cat: ExpenseCat } | null {
  const t = (text || '').trim()
  if (!t || t.length > 80) return null
  // ¥ 可以写在前面，其余货币标记写后面
  const m = t.match(/(?:¥|￥)\s*(\d{1,7}(?:\.\d{1,2})?)|(\d{1,7}(?:\.\d{1,2})?)\s*(?:元|块钱|块|rmb)/i)
  if (!m) return null
  const num = m[1] || m[2]
  const cents = parseYuan(num)
  if (!cents) return null
  let cat: ExpenseCat = 'other'
  for (const h of CAT_HINTS) { if (h.re.test(t)) { cat = h.cat; break } }
  return { cents, cat }
}

/**
 * 草稿卡用的宽松版：在 guessExpense 严格版（必须有 元/块/¥）之外，
 * 再认「花了/付了/支出 + 数字」的口语句 —— 例如「今天花了 89 买猫粮」。
 * 只做草稿建议（点「记下」才落库）；反例从严：
 *   · 问句/比价/计划（多少、贵不贵、明天、打算…）不认；
 *   · 数字后跟 个/只/袋/斤/克/片/岁/天/次/小时… 不认（那是数量不是钱）；
 *   · 必须有明确的「已花」动词（花了/花掉/付了/支付了/消费了/支出），「买了 2 袋猫粮」不猜。
 */
export function guessExpenseLoose(text: string): { cents: number; cat: ExpenseCat } | null {
  const t = (text || '').trim()
  if (!t || t.length > 80) return null
  // 计划/问价句先挡掉：严格版只看货币单位，会把「明天打算花 200 元买猫粮」当成已花
  if (/[?？]|吗|嗎|呢|多少|贵不贵|貴不貴|值不值|要不要|预算|預算|打算|准备|準備|想买|想買|要买|要買|会花|會花|大概|明天|後天|后天|下周|下週|周末|週末|上周|上週|昨天|前天/.test(t)) return null
  const strict = guessExpense(text)
  if (strict) return strict
  if (!/(?:花(?:了|掉)?|付了|支付了|消费了|消費了|支出)/.test(t)) return null
  const m = t.match(/\d{1,6}(?:\.\d{1,2})?/)
  if (!m || m.index == null) return null
  const after = t.slice(m.index + m[0].length).trimStart().slice(0, 2)
  if (/^(个|個|只|隻|袋|罐|斤|克|公斤|kg|g|ml|毫升|片|粒|岁|歲|天|次|月|年|小|分|%|折)/.test(after)) return null
  const cents = parseYuan(m[0])
  if (!cents) return null
  let cat: ExpenseCat = 'other'
  for (const h of CAT_HINTS) { if (h.re.test(t)) { cat = h.cat; break } }
  return { cents, cat }
}
