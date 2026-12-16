/**
 * lab-values.ts —— 体检化验数值（结构化存储 + 趋势解读）
 *
 * 定位：**记录兽医给的数字，然后指出它变了**。
 * 这个边界决定了所有措辞：
 *   · 只输出「偏高 / 偏低 / 连续上升」，绝不输出「肾功能不全」这类诊断
 *   · 不做 IRIS 分期、不给用药建议——那是兽医的事
 *
 * 为什么单独一个文件而不用 health-event 的 kind='vet'：
 *   一条就诊记录可以带 12 个数值，塞进事件流会让 readAll 变重，
 *   而且趋势查询要按「指标」纵向拉取，不适合按时间横切的事件数组。
 *
 * 参考区间说明：
 *   不同实验室的区间不一样（同一只猫在两家医院的"正常范围"能差 20%）。
 *   这里给的是猫科临床常用值，**只用于当场标色和看趋势**，
 *   界面上必须写明「以化验单参考区间为准」。
 *
 * 多猫：每条带 petId，和提醒/医嘱/记忆同一套作用域。
 */

import { rawGet, rawSet, activePetId } from './store'

/* ==================== 指标库 ==================== */

export type LabGroup = 'body' | 'kidney' | 'thyroid' | 'liver' | 'glucose' | 'cbc' | 'bp' | 'urine'

export type LabItem = {
  key: string
  group: LabGroup
  /** 参考下限。空缺表示这个指标只有上限有意义（如 UPC） */
  low?: number
  /** 参考上限 */
  high?: number
  unit: string
  /** 显示小数位 */
  dp: number
  /**
   * 坏方向：趋势解读时用来说明「往哪边走要注意」。
   * 不表示诊断，只用于决定提示措辞的轻重。
   * 'up' = 升高需留意（肌酐、ALT、T4）
   * 'down' = 降低需留意（体重、HCT、尿比重）
   * 'both' = 两个方向都要留意（血压、血糖）
   */
  badDir: 'up' | 'down' | 'both'
  /** 接近边界的容差（占区间宽度的比例），用于「虽在范围内但接近上限」提示 */
  edge?: number
}

/**
 * 13 项，覆盖猫老年化最常查的几组。
 * 不是「全套生化」——只收主人看得懂、且趋势有意义的。
 */
export const LAB_ITEMS: LabItem[] = [
  // 肾：三项一起看才有意义（SDMA 比肌酐早 6–18 个月发现损伤）
  { key: 'crea', group: 'kidney', low: 0.8, high: 2.4, unit: 'mg/dL', dp: 1, badDir: 'up', edge: 0.15 },
  { key: 'bun', group: 'kidney', low: 16, high: 36, unit: 'mg/dL', dp: 0, badDir: 'up', edge: 0.15 },
  { key: 'sdma', group: 'kidney', low: 0, high: 14, unit: 'μg/dL', dp: 0, badDir: 'up', edge: 0.15 },
  { key: 'usg', group: 'urine', low: 1.035, high: 1.06, unit: '', dp: 3, badDir: 'down', edge: 0.2 },
  // 甲状腺：10 岁以上常见，且会被「胃口好」掩盖
  { key: 't4', group: 'thyroid', low: 0.8, high: 4.0, unit: 'μg/dL', dp: 1, badDir: 'both', edge: 0.15 },
  // 肝
  { key: 'alt', group: 'liver', low: 27, high: 158, unit: 'U/L', dp: 0, badDir: 'up', edge: 0.15 },
  { key: 'alp', group: 'liver', low: 14, high: 111, unit: 'U/L', dp: 0, badDir: 'up', edge: 0.15 },
  // 血糖
  { key: 'glu', group: 'glucose', low: 74, high: 159, unit: 'mg/dL', dp: 0, badDir: 'both', edge: 0.15 },
  // 血常规：只收两项最常用的
  { key: 'hct', group: 'cbc', low: 30, high: 45, unit: '%', dp: 0, badDir: 'down', edge: 0.15 },
  { key: 'wbc', group: 'cbc', low: 3.5, high: 16.0, unit: '10³/μL', dp: 1, badDir: 'both', edge: 0.15 },
  // 血压：老年猫高血压会致视网膜脱离，毫无外显症状
  { key: 'sbp', group: 'bp', low: 120, high: 160, unit: 'mmHg', dp: 0, badDir: 'up', edge: 0.15 },
  // 尿蛋白：肾病早期信号
  { key: 'upc', group: 'urine', high: 0.4, unit: '', dp: 2, badDir: 'up', edge: 0.2 },
]

export const LAB_BY_KEY: Record<string, LabItem> = LAB_ITEMS.reduce((m, it) => {
  m[it.key] = it
  return m
}, {} as Record<string, LabItem>)

/** 分组展示顺序与标题键 */
export const LAB_GROUPS: Array<{ g: LabGroup; lk: string }> = [
  { g: 'kidney', lk: 'lab.gKidney' },
  { g: 'thyroid', lk: 'lab.gThyroid' },
  { g: 'liver', lk: 'lab.gLiver' },
  { g: 'glucose', lk: 'lab.gGlucose' },
  { g: 'cbc', lk: 'lab.gCbc' },
  { g: 'bp', lk: 'lab.gBp' },
  { g: 'urine', lk: 'lab.gUrine' },
]

/* ==================== 存储 ==================== */

export type LabPanel = {
  id: string
  petId: string
  /** 采血/量血压那天 */
  at: number
  /** 只有实际填了的指标才有 key */
  values: Record<string, number>
  note?: string
  /** 关联的就诊事件 id，能把「这次体检」和「哪家医院」连起来 */
  vetEventId?: string
}

const KEY = 'cat_labs_v1'
const CAP = 400

function readAll(): LabPanel[] {
  const raw = rawGet(KEY)
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr.filter((p: any) => p && typeof p.id === 'string' && typeof p.at === 'number' && p.values)
  } catch { return [] }
}

function writeAll(list: LabPanel[]): void {
  rawSet(KEY, JSON.stringify(list))
}

/** 当前猫的体检记录（新→旧） */
export function listLabPanels(petId = activePetId() || 'legacy'): LabPanel[] {
  return readAll()
    .filter(p => p.petId === petId)
    .sort((a, b) => b.at - a.at)
}

/** 追加一次体检。values 里空值会被过滤掉——「没查」和「查了是 0」不是一回事 */
export function addLabPanel(
  input: { at?: number; values: Record<string, number | string>; note?: string; vetEventId?: string },
  petId = activePetId() || 'legacy'
): LabPanel {
  const values: Record<string, number> = {}
  for (const [k, v] of Object.entries(input.values || {})) {
    if (!LAB_BY_KEY[k]) continue
    const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').trim())
    if (Number.isFinite(n)) values[k] = n
  }
  const panel: LabPanel = {
    id: 'lab_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    petId,
    at: typeof input.at === 'number' ? input.at : Date.now(),
    values,
    note: input.note?.trim() || undefined,
    vetEventId: input.vetEventId,
  }
  const all = readAll()
  all.push(panel)
  const mine = all.filter(p => p.petId === petId)
  if (mine.length > CAP) {
    const drop = new Set(mine.sort((a, b) => a.at - b.at).slice(0, mine.length - CAP).map(p => p.id))
    writeAll(all.filter(p => !drop.has(p.id)))
  } else {
    writeAll(all)
  }
  return panel
}

export function removeLabPanel(id: string): void {
  writeAll(readAll().filter(p => p.id !== id))
}

/** 清空某只猫的全部体检记录（删猫/清数据时用） */
export function clearLabPanels(petId: string): number {
  const all = readAll()
  const rest = all.filter(p => p.petId !== petId)
  const n = all.length - rest.length
  if (n) writeAll(rest)
  return n
}

/* ==================== 单次判定 ==================== */

export type LabFlag = 'normal' | 'high' | 'low' | 'nearHigh' | 'nearLow'

export function judge(item: LabItem, v: number): LabFlag {
  const { low, high, edge = 0.15 } = item
  if (high != null && v > high) return 'high'
  if (low != null && v < low) return 'low'
  if (high != null && low != null) {
    const span = high - low
    if (span > 0) {
      if (v >= high - span * edge) return 'nearHigh'
      if (v <= low + span * edge) return 'nearLow'
    }
  } else if (high != null) {
    // 只有上限（UPC）
    if (v >= high * (1 - edge)) return 'nearHigh'
  }
  return 'normal'
}

/** 参考区间文本，如「0.8–2.4」或「<0.4」 */
export function refText(item: LabItem): string {
  if (item.low != null && item.high != null) {
    const f = (n: number) => n.toFixed(item.dp)
    return f(item.low) + '–' + f(item.high)
  }
  if (item.high != null) return '<' + item.high.toFixed(item.dp)
  return ''
}

/* ==================== 趋势 ==================== */

export type TrendLevel = 'none' | 'edge' | 'single' | 'trend'

export type LabTrend = {
  key: string
  level: TrendLevel
  /** 最近两次的值（旧→新），不足两次就没有 */
  pair?: Array<{ at: number; v: number }>
  /** 最新一次的值。单次超范围时 pair 为空，靠它显示「2.9 偏高」 */
  latest?: { at: number; v: number }
  /** 连续同向次数（含最新这次变化） */
  streak: number
  dir: 'up' | 'down' | 'flat'
  /** 涉及坏方向的连续同向 → 需要提请注意 */
  attention: boolean
  /** 间隔月数（两次记录之间），用于文案 */
  gapMonths?: number
}

/**
 * 单指标趋势。
 *
 * 判定分三档，从轻到重：
 *   edge   在区间内但贴近边界          → 不标色，提示下次复查留意
 *   single 某一次超出区间              → 标黄
 *   trend  连续两次朝坏方向变化        → 标橙，把两次数值摆出来
 *
 * 为什么「连续两次」而不是「单次超范围才算事」：
 *   肌酐从 1.6 走到 2.1，两次都在参考区间内，单看任何一次都写「正常」。
 *   但持续往上走就是早期肾病的典型曲线——这正是 IRIS 强调的。
 *   所以趋势权重高于单次数值。
 *
 * 注意：只在**两次变化方向一致**且朝向该指标的坏方向时才 attention。
 *   一次升一次降的震荡不算趋势，那是测量误差或生理波动。
 */
export function trendOf(key: string, petId = activePetId() || 'legacy'): LabTrend {
  const item = LAB_BY_KEY[key]
  const empty: LabTrend = { key, level: 'none', streak: 0, dir: 'flat', attention: false }
  if (!item) return empty

  const pts = listLabPanels(petId)
    .filter(p => Number.isFinite(p.values[key]))
    .sort((a, b) => a.at - b.at)   // 旧→新
    .map(p => ({ at: p.at, v: p.values[key] }))
  if (pts.length === 0) return empty

  const latest = pts[pts.length - 1]

  // ① 单次超范围
  const f = judge(item, latest.v)
  const over = f === 'high' || f === 'low'

  // ② 连续同向
  let streak = 0
  let dir: 'up' | 'down' | 'flat' = 'flat'
  if (pts.length >= 2) {
    let lastDir: 'up' | 'down' | 'flat' = 'flat'
    for (let i = pts.length - 1; i > 0; i--) {
      const d = pts[i].v > pts[i - 1].v ? 'up' : pts[i].v < pts[i - 1].v ? 'down' : 'flat'
      if (d === 'flat') break
      if (lastDir === 'flat') { lastDir = d; streak = 1 }
      else if (d === lastDir) streak++
      else break
    }
    dir = lastDir
  }

  const towardBad = dir !== 'flat' && (item.badDir === 'both' || item.badDir === dir)

  const p1 = pts[pts.length - 1], p0 = pts[pts.length - 2]
  const gapMonths = p0 ? Math.max(0, Math.round((p1.at - p0.at) / (30.4 * 24 * 3600 * 1000))) : undefined
  /** 较上次的变化幅度（百分比）。两次采样之间差 10% 以上就不像测量误差了 */
  const pct = p0 && Math.abs(p0.v) > 1e-9 ? Math.abs(p1.v - p0.v) / Math.abs(p0.v) * 100 : 0

  let level: TrendLevel = 'none'
  if (over) {
    level = 'single'
  }
  if (streak >= 2 && towardBad) {
    // 三个点以上持续同向：这是曲线，不是波动
    level = 'trend'
  } else if (streak >= 1 && towardBad && !over && pct >= 10) {
    // 两个点、朝坏方向、幅度超过 10%：虽在区间内也要留意。
    // 肌酐 1.6 → 2.1 两次都"正常"，但这是早期肾病最典型的形状。
    level = 'edge'
  } else if (level === 'none' && (f === 'nearHigh' || f === 'nearLow')) {
    level = 'edge'
  }
  const attention = level === 'trend' || level === 'single'

  return {
    key,
    level,
    pair: p0 ? [p0, p1] : undefined,
    latest: p1,
    streak,
    dir,
    attention,
    gapMonths,
  }
}

/** 这只猫所有「需要注意」的指标，按轻重排序（重的在前） */
export function attentionItems(petId = activePetId() || 'legacy'): LabTrend[] {
  const order: Record<TrendLevel, number> = { trend: 0, single: 1, edge: 2, none: 3 }
  return LAB_ITEMS
    .map(it => trendOf(it.key, petId))
    .filter(t => t.level !== 'none')
    .sort((a, b) => order[a.level] - order[b.level])
}

/* ==================== 体重 ==================== */

export type WeightTrend = {
  latest?: number
  prev?: number
  /** 变化百分比（正=上升） */
  pct?: number
  /** 两次记录间隔月数 */
  months?: number
  level: 'none' | 'stable' | 'loss' | 'gain'
}

/**
 * 体重变化。
 *
 * 为什么单独算，不放进化验指标里：
 *   体重没有「参考区间」——4 kg 对一只幼猫偏高、对一只缅因偏低。
 *   所以只能看**它自己掉了多少**。
 *
 * 阈值取 5%：AAHA/AAFP 把「6 个月内非计划性体重下降 >5%」作为老年猫
 * 需要评估的信号（肌少症、慢性病、甲亢、肾病都可能）。主人常以为
 * 「瘦点好」，所以这条要主动提。
 */
export function weightTrend(petId = activePetId() || 'legacy'): WeightTrend {
  const pts = listWeightPoints(petId)
  if (pts.length < 2) return { level: 'none', latest: pts[0]?.v }
  const b = pts[pts.length - 1], a = pts[pts.length - 2]
  const months = Math.max(0, Math.round((b.at - a.at) / (30.4 * 24 * 3600 * 1000)))
  if (Math.abs(a.v) < 1e-6) return { level: 'none', latest: b.v }
  const pct = (b.v - a.v) / a.v * 100
  const level: WeightTrend['level'] =
    pct <= -5 && months <= 8 ? 'loss' : pct >= 5 && months <= 8 ? 'gain' : 'stable'
  return { latest: b.v, prev: a.v, pct: Math.round(Math.abs(pct)), months, level }
}

/** 体重点：直接读健康事件里的 kind=weight，不另存一份 */
function listWeightPoints(petId: string): Array<{ at: number; v: number }> {
  // 直接读同一个存储键，避免和 health-event 形成模块循环依赖
  const raw = rawGet('cat_health_v1')
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr
      .filter((e: any) => e && e.petId === petId && e.kind === 'weight' && Number.isFinite(e.weightKg))
      .sort((x: any, y: any) => x.at - y.at)
      .map((e: any) => ({ at: e.at, v: e.weightKg }))
  } catch { return [] }
}
