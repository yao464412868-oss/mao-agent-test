/**
 * impression.ts —— 猫对主人的「印象」
 *
 * 和记忆的区别：
 *   记忆是事实（"主人爱吃火锅"、"昨天去医院了"）—— 说得出具体内容。
 *   印象是态度（"你最近总熬夜"、"这两天还生着气"）—— 说不清，但感觉得到。
 *
 * 按「轻打扰」原则设计：
 *   - 印象不主动播报，只在合适的时候改台词语气
 *   - 记仇有期限（2 天），不会永久冷淡
 *   - 全部数据在本地，不联网
 */

export type ImpressionEvent = 'overtime' | 'praised' | 'scolded' | 'cared'

export type Impression = {
  counts: Record<ImpressionEvent, number>
  lastAt: Record<ImpressionEvent, number>
  /** 记仇到期时间戳：凶过之后 2 天内，台词会更冷淡 */
  sulkUntil: number
  updatedAt: number
}

const KEY_PREFIX = 'cat_impression_v1_'
/** 记仇时长：2 天。真猫记仇但不会记一辈子 */
const SULK_MS = 2 * 24 * 3600 * 1000

function keyOf(catId: string) { return KEY_PREFIX + (catId || 'legacy') }

export function readImpression(catId: string): Impression {
  const empty: Impression = {
    counts: { overtime: 0, praised: 0, scolded: 0, cared: 0 },
    lastAt: { overtime: 0, praised: 0, scolded: 0, cared: 0 },
    sulkUntil: 0,
    updatedAt: 0
  }
  try {
    const raw = localStorage.getItem(keyOf(catId))
    if (!raw) return empty
    const p = JSON.parse(raw)
    return {
      counts: { ...empty.counts, ...(p.counts || {}) },
      lastAt: { ...empty.lastAt, ...(p.lastAt || {}) },
      sulkUntil: Number(p.sulkUntil) || 0,
      updatedAt: Number(p.updatedAt) || 0
    }
  } catch { return empty }
}

function writeImpression(catId: string, im: Impression) {
  try { localStorage.setItem(keyOf(catId), JSON.stringify(im)) } catch { /* 隐私模式 */ }
}

/**
 * 记一笔印象。只在明确的信号下调用，不要每句都记（否则印象就失去了分量）。
 */
export function observe(catId: string, event: ImpressionEvent, now = Date.now()): void {
  const im = readImpression(catId)
  im.counts[event] = (im.counts[event] || 0) + 1
  im.lastAt[event] = now
  if (event === 'scolded') im.sulkUntil = now + SULK_MS
  im.updatedAt = now
  writeImpression(catId, im)
}

/** 现在是「记仇期」吗 */
export function isSulking(catId: string, now = Date.now()): boolean {
  const im = readImpression(catId)
  return im.sulkUntil > now
}

/**
 * 最近是不是总熬夜（14 天内 ≥3 次深夜聊天）。
 * 只用来给台词和 prompt 提供一点"它注意到了"的线索，不做任何播报。
 */
export function isOvertimeHabit(catId: string, now = Date.now()): boolean {
  const im = readImpression(catId)
  if (im.counts.overtime < 3) return false
  return now - (im.lastAt.overtime || 0) < 14 * 24 * 3600 * 1000
}

/** 印象有没有「内容」—— 都没记过就别往 prompt 里塞空话 */
export function hasImpression(catId: string): boolean {
  const im = readImpression(catId)
  return im.counts.overtime + im.counts.praised + im.counts.scolded + im.counts.cared > 0
}

/**
 * 给 prompt 的一句话印象描述。
 * 写法刻意克制 —— 只给"倾向"，不给"你以为"的指责。
 */
export function impressionBrief(catId: string, now = Date.now()): string {
  if (!hasImpression(catId)) return ''
  const bits: string[] = []
  if (isSulking(catId, now)) bits.push('你这两天还在为之前被凶的事闹别扭，话比平时少')
  if (isOvertimeHabit(catId, now)) bits.push('你注意到主人最近常在深夜出现')
  const im = readImpression(catId)
  if (im.counts.praised >= 3) bits.push('主人最近常夸你，你有点得意')
  if (im.counts.cared >= 2) bits.push('主人最近挺照顾你')
  if (!bits.length) return ''
  return '\n【你对主人的印象（不用说破，只影响语气）】' + bits.join('；') + '。'
}

/** 当前时段算不算深夜（给调用方判断用，避免各处重复写时间逻辑） */
export function isLateNight(now = Date.now()): boolean {
  const h = new Date(now).getHours()
  return h >= 23 || h < 3
}

/** 清空某只猫的印象（设置页「重新开始」时用） */
export function resetImpression(catId: string): void {
  try { localStorage.removeItem(keyOf(catId)) } catch { /* 忽略 */ }
}
