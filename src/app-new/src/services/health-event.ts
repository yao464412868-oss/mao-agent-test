/**
 * health-event.ts —— 病情观察记录（事件流）
 *
 * 定位：**观察日记 + 就诊辅助**，不是电子病历。这个边界决定了所有措辞：
 *   只记录"看到了什么"，绝不输出"可能是什么病"。
 *
 * 为什么用事件流而不是"每日汇总表"：
 *   一天可能吐三次、拉两次，也可能什么都没记。事件流天然支持一天多条、
 *   按时间排序、按天聚合；将来加体温/呼吸频率不用改表结构。
 *
 * 多猫：每条事件带 petId，复用 store.ts 的 activePetId 隔离，
 *   和提醒、医嘱、记忆同一套作用域，切猫不串。
 *
 * 照片：复用 moments.ts 的存储（App saveFile / H5 IndexedDB），
 *   标记 source='health'，不进「美好瞬间」相册。
 *
 * 纯 TypeScript，不依赖 uni，可在 node 里直接跑测试。
 */

import { rawGet, rawSet, activePetId } from './store'

/* ==================== 类型 ==================== */

export type SymptomKind =
  | 'vomit'       // 呕吐
  | 'diarrhea'    // 腹泻/软便
  | 'not_eating'  // 不吃/食欲差
  | 'lethargy'    // 精神差/嗜睡
  | 'urine'       // 排尿异常（尿频/血尿/尿不出）
  | 'scratch'     // 频繁抓挠
  | 'hairball'    // 毛球
  | 'sneeze'      // 打喷嚏/流鼻涕

export type StoolColor = 'brown' | 'black' | 'red' | 'white' | 'yellow' | 'green'

/** 照片标签：兽医看图先要知道"这是什么"，光有图没法用 */
export type PhotoTag = 'look' | 'stool' | 'vomit' | 'wound' | 'other'

/** 一条健康事件。kind 决定哪些字段有效，其余留空 */
export type HealthEvent = {
  id: string
  petId: string
  at: number
  kind: 'daily' | 'symptom' | 'weight' | 'vet' | 'med' | 'vital' | 'note'

  /** 日常检查（kind=daily）：0 差 / 1 一般 / 2 正常；litter 0 无 / 1 正常 / 2 偏少 / 3 腹泻 */
  appetite?: 0 | 1 | 2
  water?: 0 | 1 | 2
  litter?: 0 | 1 | 2 | 3
  energy?: 0 | 1 | 2

  /** 异常记录（kind=symptom） */
  symptom?: SymptomKind
  stoolScore?: number      // 1-7（Bristol/兽医通用量表，2 分最理想）
  stoolColor?: StoolColor
  severity?: 1 | 2 | 3     // 轻/中/重
  count?: number           // 今天几次
  note?: string
  photoId?: string         // moments 里的 id
  /** 照片标签，让医生一眼知道这是精神面貌、便便还是伤口 */
  photoTag?: PhotoTag

  /** 体重（kind=weight） */
  weightKg?: number
  /**
   * 生命体征（kind=vital）。兽医问诊最先量的三样：
   *   体温 38.0–39.2 ℃、呼吸 20–30 次/分、心率 140–220 次/分（成猫静息）。
   * 只存数值，不做判断——越界只提示"建议就医"，不诊断。
   */
  temperature?: number
  respRate?: number
  heartRate?: number
  /** 就诊（kind=vet）：医院/医生/联系方式，纯记录 */
  clinic?: string
  doctor?: string
  /** 医院电话（手机或座机），点一下能拨 */
  phone?: string
  /**
   * 复查日期（kind=vet）。医生常说"两周后来复查"，出了诊室就忘。
   * 存成时间戳，同时建一条提醒；提醒 id 回填到这里，改日期时能取消旧的。
   */
  recheckAt?: number
  recheckReminderId?: string
  /** 用药（kind=med）：关联医嘱卡片，记录"喂了" */
  rxId?: string
  rxItemId?: string
}

/* ==================== 存储 ==================== */

const KEY = 'cat_health_v1'
const CAP = 2000   // 单猫上限，够记几年；超了从最旧的丢

function readAll(): HealthEvent[] {
  const raw = rawGet(KEY)
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return arr.filter((e: any) => e && typeof e.id === 'string' && typeof e.at === 'number')
  } catch { return [] }
}

function writeAll(list: HealthEvent[]): void {
  rawSet(KEY, JSON.stringify(list))
}

/** 当前猫的全部事件（新→旧） */
export function listEvents(petId = activePetId() || 'legacy'): HealthEvent[] {
  return readAll()
    .filter(e => e.petId === petId)
    .sort((a, b) => b.at - a.at)
}

/** 追加一条事件；返回落库后的对象 */
export function addEvent(
  data: Omit<HealthEvent, 'id' | 'at' | 'petId'> & { at?: number },
  petId = activePetId() || 'legacy'
): HealthEvent {
  const ev: HealthEvent = {
    ...data,
    id: 'h_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
    petId,
    at: typeof data.at === 'number' ? data.at : Date.now()
  }
  const all = readAll()
  all.push(ev)
  // 单猫超限时从最旧的开始丢，别让一个猫把 localStorage 撑爆
  const mine = all.filter(e => e.petId === petId)
  if (mine.length > CAP) {
    const drop = new Set(mine.sort((a, b) => a.at - b.at).slice(0, mine.length - CAP).map(e => e.id))
    writeAll(all.filter(e => !drop.has(e.id)))
  } else {
    writeAll(all)
  }
  return ev
}

export function removeEvent(id: string): void {
  writeAll(readAll().filter(e => e.id !== id))
}

/**
 * 清空某只猫的全部事件。
 *
 * 为什么单独开一个：页面里原来是 forEach + removeEvent，
 * 每次 removeEvent 都"全量读 → 过滤 → 全量写"，2000 条就是 2000 次
 * JSON 序列化，实测会卡住好几秒。这里一次读写搞定。
 */
export function clearEvents(petId = activePetId() || 'legacy'): number {
  const all = readAll()
  const keep = all.filter(e => e.petId !== petId)
  const removed = all.length - keep.length
  if (removed) writeAll(keep)
  return removed
}

export function updateEvent(id: string, patch: Partial<HealthEvent>): void {
  writeAll(readAll().map(e => e.id === id ? { ...e, ...patch, id: e.id } : e))
}

/* ==================== 症状字典（文案 key 由页面 t() 一次） ==================== */

export const SYMPTOMS: { kind: SymptomKind; icon: string; labelKey: string }[] = [
  { kind: 'vomit', icon: '🤮', labelKey: 'health.sym.vomit' },
  { kind: 'diarrhea', icon: '💩', labelKey: 'health.sym.diarrhea' },
  { kind: 'not_eating', icon: '🍽️', labelKey: 'health.sym.notEating' },
  { kind: 'lethargy', icon: '😿', labelKey: 'health.sym.lethargy' },
  { kind: 'urine', icon: '🚽', labelKey: 'health.sym.urine' },
  { kind: 'scratch', icon: '🐾', labelKey: 'health.sym.scratch' },
  // 图标还是毛线球：配上「吐毛球」三个字，"吐出来的毛团"就说得通了；
  // 换成 🤢 反而和「呕吐」那张脸撞车，两个芯片更难分辨
  { kind: 'hairball', icon: '🧶', labelKey: 'health.sym.hairball' },
  { kind: 'sneeze', icon: '🤧', labelKey: 'health.sym.sneeze' }
]

/**
 * 粪便评分 1-7（兽医通用量表，2 分最理想）。
 * shape 只描述"看起来什么样"，不带任何病因判断——这是合规底线。
 */
export const STOOL_SCALE: { score: number; shapeKey: string; tone: 'hard' | 'ideal' | 'loose' }[] = [
  { score: 1, shapeKey: 'health.stool.s1', tone: 'hard' },
  { score: 2, shapeKey: 'health.stool.s2', tone: 'ideal' },
  { score: 3, shapeKey: 'health.stool.s3', tone: 'ideal' },
  { score: 4, shapeKey: 'health.stool.s4', tone: 'loose' },
  { score: 5, shapeKey: 'health.stool.s5', tone: 'loose' },
  { score: 6, shapeKey: 'health.stool.s6', tone: 'loose' },
  { score: 7, shapeKey: 'health.stool.s7', tone: 'loose' }
]

export const STOOL_COLORS: { color: StoolColor; labelKey: string; warn: boolean }[] = [
  { color: 'brown', labelKey: 'health.color.brown', warn: false },
  { color: 'yellow', labelKey: 'health.color.yellow', warn: true },
  { color: 'green', labelKey: 'health.color.green', warn: true },
  { color: 'black', labelKey: 'health.color.black', warn: true },
  { color: 'red', labelKey: 'health.color.red', warn: true },
  { color: 'white', labelKey: 'health.color.white', warn: true }
]

/* ==================== 危险信号（只给"建议就医"，绝不诊断） ==================== */

export type DangerSignal = {
  /** 触发原因，供文案拼接 */
  code: 'no_eat_2d' | 'blood_stool' | 'no_urine' | 'vomit_repeat' | 'stool_7' | 'weight_drop'
    | 'temp_abnormal' | 'breath_fast'
  /** 建议紧迫度：urgent 当天就医 / soon 24 小时内 / watch 继续观察 */
  level: 'urgent' | 'soon' | 'watch'
  /** 关联的百科词条 id（有就跳转，没有就纯提示） */
  wikiId?: string
  /** 93 号：对应的分诊卡 id（详情页顶部「现在做/不要做/红线」） */
  cardId?: string
  /** 该信号对应的最近一次事件时间（有窗口的规则才填，用于在行尾标出"什么时候发生的"） */
  at?: number
}

/**
 * 窗口内最近一次满足条件的记录，没有就 undefined。
 *
 * 为什么不用 find：传进来的 events 可能按新→旧、也可能按旧→新（buildSummary 排的是升序），
 * find 拿到的"第一条"和"最近一次"不是一回事。危险信号要的是最近那次。
 */
function latestIn(list: HealthEvent[], pred: (e: HealthEvent) => boolean): HealthEvent | undefined {
  let hit: HealthEvent | undefined
  for (const e of list) {
    if (!pred(e)) continue
    if (!hit || e.at > hit.at) hit = e
  }
  return hit
}

/**
 * 根据最近事件算危险信号。
 *
 * 只做"客观条件计数"，不做任何推理：
 *   连续 2 天没进食 → 提示就医（猫 24 小时不吃有脂肪肝风险，这是公认事实）
 *   便血 / 黑便 → 建议当天就医
 *   一天内多次呕吐 → 建议就医
 *   7 分水样便 → 建议就医
 * 绝不输出"可能是肠胃炎"这类判断。
 */
export function detectDanger(events: HealthEvent[], now = Date.now()): DangerSignal[] {
  const out: DangerSignal[] = []
  const dayMs = 86400000
  const last2d = events.filter(e => now - e.at <= dayMs * 2)
  const last1d = events.filter(e => now - e.at <= dayMs)
  // 便血/黑便看 7 天：一次黑便 7 天内仍值得提，半年前那次不该天天报红
  const last7d = events.filter(e => now - e.at <= dayMs * 7)

  // 连续两天没进食：两天内每天都有 not_eating，且没有"吃了"的记录
  const noEatDays = new Set(
    last2d.filter(e => e.kind === 'symptom' && e.symptom === 'not_eating')
      .map(e => new Date(e.at).toDateString())
  )
  if (noEatDays.size >= 2) out.push({ code: 'no_eat_2d', level: 'urgent', wikiId: 'not_eating_danger', cardId: 't_noeat' })

  // 便血 / 黑便
  const badStool = latestIn(last7d, e => e.kind === 'symptom' &&
    (e.stoolColor === 'red' || e.stoolColor === 'black'))
  if (badStool) out.push({ code: 'blood_stool', level: 'urgent', wikiId: 'diarrhea', cardId: 't_bleed', at: badStool.at })

  // 排尿异常：24 小时内记了"尿不出/尿频"
  const urine = last1d.find(e => e.kind === 'symptom' && e.symptom === 'urine')
  if (urine) out.push({ code: 'no_urine', level: 'urgent', wikiId: 'urinary_obstruction', cardId: 't_urine' })

  // 一天内呕吐 ≥3 次
  const vomitCount = last1d
    .filter(e => e.kind === 'symptom' && e.symptom === 'vomit')
    .reduce((s, e) => s + (e.count || 1), 0)
  if (vomitCount >= 3) out.push({ code: 'vomit_repeat', level: 'soon', wikiId: 'vomiting', cardId: 't_vomit' })

  // 7 分水样便
  if (last1d.some(e => e.kind === 'symptom' && e.stoolScore === 7)) {
    out.push({ code: 'stool_7', level: 'soon', wikiId: 'diarrhea' })
  }

  // 体温异常：>39.5 发烧 / <37.5 体温过低，都建议就医。只看 48 小时内的——
  // 体温是即时指标，上周量的一次异常今天报红只会让人学会无视红条
  const vital = latestIn(last2d, e => e.kind === 'vital' &&
    (typeof e.temperature === 'number' && (e.temperature >= 39.5 || e.temperature <= 37.5)))
  if (vital) out.push({ code: 'temp_abnormal', level: 'urgent', wikiId: 'fever', cardId: 't_fever', at: vital.at })

  // 呼吸急促：静息 >40 次/分。同样只看 48 小时内
  const rapid = latestIn(last2d, e => e.kind === 'vital' &&
    typeof e.respRate === 'number' && e.respRate >= 40)
  if (rapid) out.push({ code: 'breath_fast', level: 'soon', wikiId: 'breathing_difficulty', cardId: 't_breath', at: rapid.at })

  // 去重（同一 code 只留一条）
  const seen = new Set<string>()
  return out.filter(d => seen.has(d.code) ? false : (seen.add(d.code), true))
}

/* ==================== 摘要数据（给医生看的） ==================== */

export type HealthSummary = {
  /** 观察天数（最早事件到今天） */
  days: number
  /** 各症状出现次数 */
  symptomCounts: { kind: SymptomKind; count: number }[]
  /** 粪便评分趋势（按天取最差分，便于看"有没有好转"） */
  stoolTrend: { day: string; score: number }[]
  /** 进食情况：有几天"不吃" */
  noEatDays: number
  /** 呕吐总次数 */
  vomitTotal: number
  /** 体重记录 */
  weights: { day: string; kg: number }[]
  /** 体温记录（给趋势图和摘要用） */
  temps: { day: string; v: number }[]
  /** 食欲趋势：按天取最差值（0 不吃 / 1 一半 / 2 正常） */
  appetiteTrend: { day: string; v: number }[]
  /** 精神趋势：按天取最差值 */
  energyTrend: { day: string; v: number }[]
  /** 用药记录次数 */
  medCount: number
  /** 就诊记录（日期 + 医院名），摘要里单独成行 */
  visits: { day: string; clinic: string }[]
  /** 最新危险信号 */
  dangers: DangerSignal[]
  /** 主诉一句话（纯拼接，不推理） */
  complaint: string
  /**
   * 日常检查的汇总——这是用户每天点的那四个按钮，之前完全没进摘要，
   * 等于白记。兽医最想看的恰恰是"吃得怎么样、喝得多不多、精神如何"。
   */
  dailyStats: {
    /** 记录过日常检查的天数 */
    days: number
    /** 食欲异常（不吃/吃一半）的天数 */
    appetiteLowDays: number
    /** 饮水偏多 / 偏少的天数（多饮多尿是重要线索） */
    waterMoreDays: number
    waterLessDays: number
    /** 排便异常（软便/没拉）的天数 */
    litterBadDays: number
    /** 精神差的天数 */
    energyLowDays: number
  }
}

/** 按天取键 YYYY-MM-DD */
function dayKey(ts: number): string {
  const d = new Date(ts)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

/**
 * 生成摘要数据。文案由调用方按语言拼（这里只出结构，不写死中文）。
 * complaint 例外：它是给人看的一句话，用简体拼好，页面可按需替换。
 */
export function buildSummary(events: HealthEvent[], now = Date.now()): HealthSummary {
  const sorted = [...events].sort((a, b) => a.at - b.at)
  const days = sorted.length
    ? Math.max(1, Math.ceil((now - sorted[0].at) / 86400000))
    : 0

  // 症状计数
  const cnt = new Map<SymptomKind, number>()
  for (const e of sorted) {
    if (e.kind !== 'symptom' || !e.symptom) continue
    cnt.set(e.symptom, (cnt.get(e.symptom) || 0) + 1)
  }
  const symptomCounts = [...cnt.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count)

  // 粪便趋势：同一天取最差分（最差 = 数值最大，腹泻越重分越高）
  const stoolByDay = new Map<string, number>()
  for (const e of sorted) {
    if (typeof e.stoolScore !== 'number') continue
    const k = dayKey(e.at)
    stoolByDay.set(k, Math.max(stoolByDay.get(k) || 0, e.stoolScore))
  }
  const stoolTrend = [...stoolByDay.entries()].map(([day, score]) => ({ day, score }))

  const noEatDays = new Set(
    sorted.filter(e => e.symptom === 'not_eating').map(e => dayKey(e.at))
  ).size

  const vomitTotal = sorted
    .filter(e => e.symptom === 'vomit')
    .reduce((s, e) => s + (e.count || 1), 0)

  const weights = sorted
    .filter(e => typeof e.weightKg === 'number')
    .map(e => ({ day: dayKey(e.at), kg: e.weightKg as number }))

  const medCount = sorted.filter(e => e.kind === 'med').length
  const visits = sorted
    .filter(e => e.kind === 'vet')
    .map(e => ({ day: dayKey(e.at), clinic: e.clinic || '' }))

  // 体温序列
  const tempByDay = new Map<string, number>()
  for (const e of sorted) {
    if (typeof e.temperature === 'number') {
      const k = dayKey(e.at)
      // 同一天多次量体温，取偏离 39 最远的那个（最能说明问题）
      const prev = tempByDay.get(k)
      if (prev === undefined || Math.abs(e.temperature - 39) > Math.abs(prev - 39)) {
        tempByDay.set(k, e.temperature)
      }
    }
  }
  const temps = [...tempByDay.entries()].map(([day, v]) => ({ day, v })).sort((a, b) => a.day.localeCompare(b.day))

  // 食欲 / 精神趋势：按天取最差值（最差 = 数值最小）
  const worstByDay = (pick: (e: HealthEvent) => number | undefined) => {
    const m = new Map<string, number>()
    for (const e of sorted) {
      const v = pick(e)
      if (v === undefined) continue
      const k = dayKey(e.at)
      const prev = m.get(k)
      if (prev === undefined || v < prev) m.set(k, v)
    }
    return [...m.entries()].map(([day, v]) => ({ day, v })).sort((a, b) => a.day.localeCompare(b.day))
  }
  const appetiteTrend = worstByDay(e => e.kind === 'daily' ? e.appetite : undefined)
  const energyTrend = worstByDay(e => e.kind === 'daily' ? e.energy : undefined)

  // 日常检查汇总：按天去重（同一天点多次只算一天）
  const dailyEvents = sorted.filter(e => e.kind === 'daily')
  const dailyDaySet = new Set(dailyEvents.map(e => dayKey(e.at)))
  const dayHit = (pred: (e: HealthEvent) => boolean) =>
    new Set(dailyEvents.filter(pred).map(e => dayKey(e.at))).size
  const dailyStats = {
    days: dailyDaySet.size,
    appetiteLowDays: dayHit(e => e.appetite === 0 || e.appetite === 1),
    waterMoreDays: dayHit(e => e.water === 2),
    waterLessDays: dayHit(e => e.water === 0),
    litterBadDays: dayHit(e => e.litter === 0 || e.litter === 3),
    energyLowDays: dayHit(e => e.energy === 0)
  }

  // 主诉：挑最重的症状拼一句（不推理病因）
  const top = symptomCounts[0]
  let complaint = ''
  if (top) {
    // 医生最想知道"从哪天开始"，而不是"持续几天"——后者要自己倒推。
    // 口径必须是**自然日**，不能用「距现在多少小时」：昨晚 19:40 记的呕吐，
    // 今天 17:45 生成报告只差 22 小时，ceil 出来是 1 天，就会被写成「今天」——
    // 医生据此会以为今天才吐的，把病程估短一天。
    // 起点也只认「该症状第一次出现」，别拿最早的一条日常检查当发病起点。
    let firstAt = now
    for (const e of sorted) {
      if (e.kind === 'symptom' && e.symptom === top.kind) { firstAt = e.at; break }
    }
    const startOfDay = (t: number) => {
      const d = new Date(t)
      d.setHours(0, 0, 0, 0)
      return d.getTime()
    }
    const spanDays = Math.max(1, Math.round((startOfDay(now) - startOfDay(firstAt)) / 86400000) + 1)
    const d0 = new Date(firstAt)
    const startDate = `${d0.getMonth() + 1}/${d0.getDate()}`
    const dayText = spanDays <= 1 ? '今天' : spanDays === 2 ? '昨天起' : `${startDate} 起，共 ${spanDays} 天`
    const nameMap: Record<SymptomKind, string> = {
      vomit: '呕吐', diarrhea: '软便/腹泻', not_eating: '食欲下降',
      lethargy: '精神不振', urine: '排尿异常', scratch: '频繁抓挠',
      // 和界面上的芯片用同一个词：界面写「吐毛球」，报告写「毛球」会让医生对不上
      hairball: '吐毛球', sneeze: '打喷嚏'
    }
    complaint = `${dayText}，主要表现：${nameMap[top.kind]}（${top.count} 次记录）`
    if (stoolTrend.length) {
      const last = stoolTrend[stoolTrend.length - 1]
      complaint += `；最近粪便评分 ${last.score}/7`
    }
  }

  return {
    days, symptomCounts, stoolTrend, noEatDays, vomitTotal, weights, medCount, visits,
    temps, appetiteTrend, energyTrend,
    dangers: detectDanger(sorted, now),
    complaint, dailyStats
  }
}

/* ==================== 复查 ==================== */

/**
 * 下一次复查：取所有就诊记录里"还没到"的最近一个。
 *
 * 为什么单独拎出来：复查这件事的特点是「医生说了、出了门就忘」。
 * 页面顶部要一直挂着"距复查 3 天"，提醒才有意义；等过期了就不再提，
 * 免得变成永远消不掉的红色角标。
 */
export function nextRecheck(petId = activePetId() || 'legacy', now = Date.now()): HealthEvent | null {
  const list = listEvents(petId)
    .filter(e => e.kind === 'vet' && typeof e.recheckAt === 'number' && (e.recheckAt as number) > now)
    .sort((a, b) => (a.recheckAt as number) - (b.recheckAt as number))
  return list[0] || null
}

/** 所有就诊记录里的复查（含已过期），摘要按时间倒序用 */
export function allRechecks(petId = activePetId() || 'legacy'): HealthEvent[] {
  return listEvents(petId)
    .filter(e => e.kind === 'vet' && typeof e.recheckAt === 'number')
    .sort((a, b) => (b.recheckAt as number) - (a.recheckAt as number))
}

/* ==================== 给猫看的摘要 ==================== */

/**
 * 最近三天记了些什么，拼成一句话给猫"知道"。
 *
 * 只给现象、不给判断：猫知道自己"软便 2 次"，不知道那意味着什么——
 * 这是刻意的，猫一旦说出病名就变成诊断了。
 * 空串表示最近没记，猫就不该提这茬。
 */
export function healthBriefForCat(petId = activePetId() || 'legacy', now = Date.now()): string {
  const since = now - 3 * 86400000
  const list = listEvents(petId).filter(e => e.at >= since)
  if (!list.length) return ''

  const count = (k: SymptomKind) => list.filter(e => e.kind === 'symptom' && e.symptom === k).length
  const parts: string[] = []
  const stool = count('diarrhea')
  const noEat = count('not_eating')
  const vomit = count('vomit')
  const lethargy = count('lethargy')
  if (stool) parts.push('软便 ' + stool + ' 次')
  if (noEat) parts.push('不吃东西 ' + noEat + ' 次')
  if (vomit) parts.push('呕吐 ' + vomit + ' 次')
  if (lethargy) parts.push('没精神 ' + lethargy + ' 次')

  // 日常检查里"食欲差/精神差"也算，但只在没有症状记录时补一句，避免重复
  if (!parts.length) {
    const badEat = list.filter(e => e.kind === 'daily' && e.appetite === 0).length
    const badEnergy = list.filter(e => e.kind === 'daily' && e.energy === 0).length
    if (badEat) parts.push('食欲不好 ' + badEat + ' 天')
    if (badEnergy) parts.push('精神差 ' + badEnergy + ' 天')
  }

  return parts.join('、')
}
