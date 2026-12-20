/**
 * answer.ts —— 百科 2.0 答案引擎（从 index.ts 懒加载，chat 首屏不引这里）
 * 只查 syn / foods / cards 三份小数据；词条兜底才 import 787KB 的 wiki.ts。
 * 所有医学数字/结论都来自数据文件（待编辑+兽医 doctorOk），这里不生成任何数。
 */
import synData from '../../data/wiki2/syn.v1.json'
import foodData from '../../data/wiki2/foods.v1.json'
import cardData from '../../data/wiki2/cards.v1.json'
import extraData from '../../data/wiki2/cards.extra.v1.json'
import tableData from '../../data/wiki2/tables.v1.json'
import feedingData from '../../data/wiki2/feeding.v1.json'
import behaviorData from '../../data/wiki2/cards.behavior.v1.json'
import misuseData from '../../data/wiki2/misuse.v1.json'
import foodHantData from '../../data/wiki2/foods.v1.hant.json'
import cardHantData from '../../data/wiki2/cards.v1.hant.json'
import extraHantData from '../../data/wiki2/cards.extra.v1.hant.json'
import tableHantData from '../../data/wiki2/tables.v1.hant.json'
import feedingHantData from '../../data/wiki2/feeding.v1.hant.json'
import behaviorHantData from '../../data/wiki2/cards.behavior.v1.hant.json'
import misuseHantData from '../../data/wiki2/misuse.v1.hant.json'
import gapData from '../../data/wiki2/gaps.v1.json'
import gapHantData from '../../data/wiki2/gaps.v1.hant.json'
import safetyData from '../../data/wiki2/cards.safety.v1.json'
import safetyHantData from '../../data/wiki2/cards.safety.v1.hant.json'
import t2sData from '../../data/wiki2/t2s.v1.json'
import briefData from '../../data/wiki2/brief.v1.json'
import briefHantData from '../../data/wiki2/brief.v1.hant.json'
import { WIKI2_VERSION } from './repo'
import { detectUrgent } from './triage'
import type { AnswerCard, Citation, UrgentHit, WikiAnswer, WikiHit, WikiLite, WikiIntent } from './types'

const PUNC = /[\s，。！？、,.!?:：;；""''「」『』（）()【】\[\]…·—_\-/\\~`]/g
const norm = (s: string) => String(s || '').toLowerCase().replace(PUNC, '')

const SYN = ((synData as any).map || {}) as Record<string, { intent: string; food?: string; cardId?: string; entryId?: string; norm?: string; topic?: string }>
const isHant = () => { try { return (localStorage.getItem('cat_locale_v1') || '') === 'zh-Hant' } catch { return false } }
let _t2s: Record<string, string> | null = null
/** 查询归一：繁体输入先转简体再查 syn/句式（值都来自 t2s.v1.json，查不到的字原样保留） */
function toS(input: string): string {
  if (!input) return ''
  if (!_t2s) _t2s = ((t2sData as any).map || {}) as Record<string, string>
  let out = ''
  for (const ch of String(input)) out += _t2s[ch] || ch
  return out
}
/** 食物结论的显示词（原先把 limit/toxic 这种代码直接拼给用户了 —— 一并修掉） */
/** 口语容错查 syn：精确 → 迭代归一（去尾缀/去前缀/小猫猫咪→猫/去为什么/去「的」）→ 命中即回 */
function synLookup(raw: string) {
  const start = norm(toS(raw))
  if (!start) return null
  const seen = new Set<string>()
  const queue: string[] = [start]
  const suffixes = ['怎么办', '怎么治', '怎么处理', '应该怎么办', '该怎么做', '咋办', '怎么回事', '正常吗', '要不要紧', '要紧吗', '严重吗', '行不行', '行吗', '可以吗', '好吗', '吗', '呢', '啊', '呀', '吧', '了']
  const prefixes = ['我家的', '我家', '家里的', '家里', '我的', '俺家', '猫']
  while (queue.length && seen.size < 96) {
    const p = queue.shift() as string
    if (!p || seen.has(p)) continue
    seen.add(p)
    const hit = SYN[p]
    if (hit) return hit
    for (const suf of suffixes) {
      if (p.endsWith(suf) && p.length - suf.length >= 2) queue.push(p.slice(0, -suf.length))
    }
    for (const pre of prefixes) {
      if (p.startsWith(pre) && p.length - pre.length >= 2) queue.push(p.slice(pre.length))
    }
    const sw = p.replace(/小猫|幼猫|猫咪|猫猫/g, '猫')
    if (sw !== p) queue.push(sw)
    const noWhy = p.replace(/(为什么|为啥)/g, '')
    if (noWhy !== p && noWhy.length >= 2) queue.push(noWhy)
    if (p.startsWith('的') && p.length > 2) queue.push(p.slice(1))
  }
  return null
}
function l1Script(): string {
  return isHant() ? '這個可能很急，立刻聯絡 24 小時醫院，別催吐。' : '这个可能很急，立刻联系 24 小时医院，别催吐。'
}
function verdictLabel(v: string): string {
  const h = isHant()
  const m: Record<string, string> = h
    ? { safe: '可以', limit: '少量可以', no: '不建議', toxic: '有毒' }
    : { safe: '可以', limit: '少量可以', no: '不建议', toxic: '有毒' }
  return m[v] || v
}
type CardRow = {
  id: string; kind: string; entryId?: string | null; title: string; triage?: string
  lead: string; now?: string[]; dont?: string[]; red?: string[]; source?: string
  updated?: string; doctorOk?: boolean
  cols?: string[]; rows?: Array<Array<string | number>>; unitNote?: string
}
type FoodRow = { name: string; aliases?: string[]; verdict: string; grade: string; why: string; entryId?: string | null; source?: string; updated?: string; doctorOk?: boolean }
type TableRow = { id: string; kind: 'norm' | 'timeline'; title: string; lead: string; cols: string[]; rows: Array<Array<string | number>>; source?: string; updated?: string; doctorOk?: boolean }

function dFoods(): FoodRow[] { return (((isHant() ? foodHantData : foodData) as any).items || []) as FoodRow[] }
function dCards(): CardRow[] {
  const src = isHant()
    ? [cardHantData, extraHantData, behaviorHantData, misuseHantData, safetyHantData]
    : [cardData, extraData, behaviorData, misuseData, safetyData]
  return src.flatMap((x: any) => (x.cards || []) as CardRow[])
}
/** 词面兜底表：syn 没收录的口语，按关键词映射到已有卡或新速答卡（gaps.v1.json） */
function dGaps(): Array<{ id: string; keys?: string[]; cardId?: string; title?: string; lead?: string; now?: string[]; dont?: string[]; red?: string[] }> {
  return (((isHant() ? gapHantData : gapData) as any).items || []) as any
}
function dTables(): TableRow[] { return (((isHant() ? tableHantData : tableData) as any).tables || []) as TableRow[] }
function dFeed(): CardRow[] { return (((isHant() ? feedingHantData : feedingData) as any).cards || []) as CardRow[] }
/** 词条一句话速答索引（220 条 id→{t,l,o,u}，给对话低置信 entry/gap 直答用） */
function dBrief(): Record<string, { t: string; l: string; o?: string; u?: string }> { return (((isHant() ? briefHantData : briefData) as any).map || {}) }
function feedCardOf(q: string) {
  const s = norm(toS(q))
  let id = 'f_kitten'
  if (/换粮|换猫粮|换食/.test(s) || /喂药|吃药|给药/.test(s)) id = 'f_switch'
  else if (/热量|卡路里|多少克|几克|吃多少克|成猫.*吃多少|成猫.*喂多少/.test(s)) id = 'f_adult'
  return dFeed().find(x => x.id === id) || dFeed()[0]
}

/** syn 里的别名 id → 实际卡 id（专家产出里 t_urinary 等是同义写法） */
const CARD_ALIAS: Record<string, string> = { t_urinary: 't_urine' }

/** 用户说的口语名 → 数据条目名（专家数据里有的写成「熟蛋黄」「生蛋清」） */
const FOOD_ALIAS: Record<string, string> = {
  鸡蛋: '鸡蛋', 鸡蛋黄: '熟蛋黄', 蛋黄: '熟蛋黄', 蛋白: '生蛋清', 生鸡蛋: '生蛋清'
}
function findFood(name: string) {
  // 两边都先过 toS：简体输入（苹果）也能命中繁体数据（蘋果），反之亦然
  const n = norm(toS(name))
  const alias = FOOD_ALIAS[n]
  if (alias) {
    const exact = dFoods().find(f => norm(toS(f.name)) === norm(toS(alias)))
    if (exact) return exact
  }
  return dFoods().find(f => norm(toS(f.name)) === n)
    || dFoods().find(f => (f.aliases || []).some(a => norm(toS(a)) === n))
    // 兜底只允许「查询本身至少 2 个字、且是完整食物名的一部分」；
    // 原来双向 includes 会把「猫草」剥成「草」后命中「草莓」（误答）
    || dFoods().find(f => {
      const fn = norm(toS(f.name))
      return n.length >= 2 && fn.includes(n)
    })
    || dFoods().find(f => {
      const fn = norm(toS(f.name))
      return fn.length >= 2 && n.includes(fn)
    })
}

function cardOf(id?: string) {
  const real = id ? (CARD_ALIAS[id] || id) : ''
  return dCards().find(c => c.id === real)
}
function tableOf(kind: 'norm' | 'timeline', key?: string) {
  return dTables().find(t => t.kind === kind && (t.id === key || t.id.includes(key || '')))
}
function cite(card?: { source?: string; title?: string; updated?: string }): Citation[] {
  if (!card) return []
  return [{ org: card.source, title: card.title || '百科词条', updated: card.updated }]
}

/** 能不能吃句式：必须有 能/可以/能不能/可不可以 + 吃/喝；排除 不吃饭/没吃/不喝/拒食（F1） */
function foodQuery(q: string): string | null {
  const s = norm(toS(q))
  if (/(不吃饭|不吃|没吃|不喝|拒食)/.test(s)) return null
  // 「吃了/误食 X」不要求能不能句式（如：猫吃了巧克力）
  if (/(吃了|误食)/.test(s)) {
    const m2 = s.match(/(?:吃了|误食)([\u4e00-\u9fa5]{1,6}?)(?:怎么办|了|会怎样|$)/)
    if (m2) return m2[1].replace(/^(了|点|一口|几颗|一块)/, '') || null
  }
  if (!/(可以|能不能|能不能|能|可不可以|能喝|可以喝|能吃|可以吃)/.test(s)) return null
  if (!/(吃|喝)/.test(s)) return null
  // 「X能吃吗 / X可以吃吗」（食物名在前，如「香蕉能吃吗」）
  const m3 = s.match(/^(.{1,6}?)(?:能吃|可以吃|能喝|可以喝|能不能吃)吗$/)
  if (m3) return m3[1] || null
  const m = s.match(/(?:吃|喝)了?([\u4e00-\u9fa5A-Za-z]{1,6}?)(?:吗|嘛|么|呢|怎么办|会怎样)?$/)
  return m ? (m[1].replace(/^(了|点|一口|几颗|一块)/, '') || null) : null
}

/** 急症命中时的统一返回：有 cardId 用卡；没卡但 brief 有速答用速答；再否则固定话术 */
function urgentLite(urgent: UrgentHit): WikiLite {
  if (urgent.cardId) {
    const c = cardOf(urgent.cardId)
    if (c) {
      return {
        kind: 'triage', lead: c.lead, cardId: c.id, entryId: c.entryId || urgent.entryId || undefined,
        title: c.title, now: c.now, dont: c.dont, red: c.red, triage: c.triage,
        citation: cite(c)[0], urgent, confidence: 'high'
      }
    }
  }
  const b = urgent.entryId ? dBrief()[urgent.entryId] : null
  if (b && b.l) {
    return {
      kind: 'triage', lead: b.l, title: b.t, entryId: urgent.entryId,
      citation: b.o ? { org: b.o, title: b.t, updated: b.u || undefined } : { title: b.t, updated: b.u || undefined },
      urgent, confidence: 'high'
    }
  }
  return { kind: 'triage', lead: urgent.script, urgent, entryId: urgent.entryId, cardId: urgent.cardId, confidence: 'high' }
}

/** 词面兜底：syn 没收录时的补充快答（映射到已有卡或 gaps 新内容） */
function gapLite(qq: string, urgent?: UrgentHit): WikiLite | null {
  const s = norm(qq)
  for (const g of dGaps()) {
    if (!g.keys || !g.keys.some(k => s.includes(norm(toS(k))))) continue
    if (g.cardId) {
      const c = cardOf(g.cardId)
      if (!c) continue
      if (c.kind === 'triage') {
        return {
          kind: 'triage', lead: c.lead, cardId: c.id, entryId: c.entryId || undefined,
          title: c.title, now: c.now, dont: c.dont, red: c.red, triage: c.triage,
          citation: cite(c)[0], urgent: c.triage === 'L1' ? (urgent || { level: 'L1', script: c.lead, reason: 'gapL1' }) : undefined,
          confidence: 'high'
        }
      }
      const kind = c.kind === 'misuse' ? 'misuse' : 'behavior'
      return {
        kind, lead: c.lead, cardId: c.id, entryId: c.entryId || undefined,
        title: c.title, now: c.now, dont: c.dont, red: c.red, triage: c.triage,
        citation: cite(c)[0], confidence: 'high'
      }
    }
    return {
      kind: 'quick', title: g.title || '', lead: g.lead || '', cardId: g.id,
      now: g.now, dont: g.dont, red: g.red,
      citation: { org: isHant() ? 'AI貓記百科整理稿' : 'AI猫记百科整理稿', title: g.title || '', updated: '2026-12-21' },
      confidence: 'high'
    }
  }
  return null
}

/** 轻量答案：对话里用，绝不碰 787KB 词条库 */
export function answerLite(q: string): WikiLite | null {
  const qq = toS(q)
  const s = norm(qq)
  if (!s) return null
  const hit = synLookup(qq)
  const urgent = detectUrgent(q) || undefined

  // 急症优先：syn 把它当成「词条速答」或 gap 词面兜底抢走时（抽搐/摔下来/巧克力/喝了酒精…），
  // 只要不是明确的食物卡/分诊 syn，就先走分诊。
  if (urgent && !(hit && (hit.intent === 'food' || hit.intent === 'triage'))) {
    return urgentLite(urgent)
  }

  if (hit) {
    const intent = hit.intent as WikiIntent
    if (intent === 'food') {
      const f = findFood(hit.food || '')
      if (f) {
        return {
          kind: 'food',
          title: `${f.name} · 能不能吃`,
          lead: `${f.name}：${verdictLabel(f.verdict)}。${f.why}`,
          entryId: f.entryId || undefined,
          citation: { org: f.source, title: `${f.name} · 能不能吃`, updated: f.updated },
          urgent: f.grade === 'L1' ? (urgent || { level: 'L1', script: l1Script(), reason: 'foodL1' }) : undefined,
          confidence: 'high'
        }
      }
    }
    if (intent === 'triage') {
      const c = cardOf(hit.cardId)
      if (c) {
        return {
          kind: 'triage', lead: c.lead, cardId: c.id, entryId: c.entryId || undefined,
          citation: cite(c)[0],
          urgent: c.triage === 'L1' ? (urgent || { level: 'L1', script: c.lead, reason: 'cardL1' }) : undefined,
          confidence: 'high'
        }
      }
    }
    if (intent === 'entry' || intent === 'gap') {
      const c = hit.cardId ? cardOf(hit.cardId) : undefined
      if (c && (c.kind === 'behavior' || c.kind === 'misuse')) {
        return {
          kind: c.kind === 'misuse' ? 'misuse' : 'behavior', lead: c.lead, cardId: c.id, entryId: c.entryId || hit.entryId,
          title: c.title, now: c.now, dont: c.dont, red: c.red, triage: c.triage,
          citation: cite(c)[0], confidence: 'high'
        }
      }
      // 低置信 entry/gap：用 brief 索引给一句话速答（含出处）——对话里也能直答「猫藓怎么治 / 为什么踩奶」
      const bid = hit.entryId || ''
      const b = bid ? dBrief()[bid] : null
      if (b && b.l) {
        return {
          kind: intent, lead: b.l, entryId: bid, title: b.t,
          citation: b.o ? { org: b.o, title: b.t, updated: b.u || undefined } : { title: b.t, updated: b.u || undefined },
          confidence: 'high'
        }
      }
      return { kind: intent, lead: '', entryId: hit.entryId, confidence: 'low' }
    }
    if (intent === 'norm' || intent === 'timeline') {
      const tableKey = hit.norm || hit.topic || (intent === 'norm' ? 'water' : 'adult')
      const t = tableOf(intent, tableKey)
      if (t) {
        return {
          kind: intent, lead: t.lead, cardId: t.id,
          citation: { org: t.source, title: t.title, updated: t.updated }, confidence: 'high'
        }
      }
    }
    if (intent === 'behavior' || intent === 'misuse') {
      const c = cardOf(hit.cardId)
      if (c) {
        return {
          kind: intent, lead: c.lead, cardId: c.id, entryId: c.entryId || undefined,
          title: c.title, now: c.now, dont: c.dont, red: c.red, triage: c.triage,
          citation: cite(c)[0], confidence: 'high'
        }
      }
    }
    if (intent === 'feeding') {
      const c = feedCardOf(q)
      if (c) {
        return {
          kind: 'feeding', lead: c.lead, cardId: c.id, entryId: c.entryId || undefined,
          title: c.title, now: c.now, dont: c.dont, red: c.red, triage: c.triage,
          cols: c.cols, rows: c.rows,
          citation: { org: c.source, title: c.title, updated: c.updated }, confidence: 'high'
        }
      }
      return { kind: 'feeding', lead: '', entryId: hit.entryId, confidence: 'low' }
    }
  }

  // syn 没命中：只认最稳的「能不能吃」句式（F1 否定式已在 foodQuery 里排除）
  const name = foodQuery(q)
  if (name) {
    // 食砂 / 吃老鼠 这类「吃了 X」先看词面兜底（否则会被食物名子串误配成 老鼠药 / 猫砂）
    const glf = gapLite(qq, urgent)
    if (glf) return glf
    const f = findFood(name)
    if (f) {
      return {
        kind: 'food', title: `${f.name} · 能不能吃`, lead: `${f.name}：${verdictLabel(f.verdict)}。${f.why}`, entryId: f.entryId || undefined,
        citation: { org: f.source, title: `${f.name} · 能不能吃`, updated: f.updated },
        urgent: f.grade === 'L1' ? (urgent || { level: 'L1', script: l1Script(), reason: 'foodL1' }) : undefined,
        confidence: 'high'
      }
    }
    // 药物 / 化学品 / 异物：优先走急症分诊，不许用「太咸太油」的食物兜底文案
    if (urgent) return urgentLite(urgent)
    return {
      kind: 'food', lead: isHant()
        ? `「${name}」未收錄：先別餵。若是藥物、化學品或異物，別催吐，帶包裝就醫。`
        : `「${name}」没收录：先别喂。若是药物、化学品或异物，别催吐，带包装就医。`,
      citation: { title: '未收录 · 先别喂' }, confidence: 'low'
    }
  }
  // 「猫吃巧克力 / 猫吃洋葱」这类没说「能不能」的误食句：认得出食物就走食物卡（L1 带横幅），不只回通用急诊
  const s2 = norm(qq)
  if (!/(不吃饭|不吃|没吃|不喝|拒食)/.test(s2) && /吃/.test(s2)) {
    const mEat = s2.match(/吃(?:了)?([\u4e00-\u9fa5]{1,6})$/)
    if (mEat) {
      const ff = findFood(mEat[1])
      if (ff) {
        return {
          kind: 'food', title: ff.name + ' · 能不能吃', lead: ff.name + '：' + verdictLabel(ff.verdict) + '。' + ff.why, entryId: ff.entryId || undefined,
          citation: { org: ff.source, title: ff.name + ' · 能不能吃', updated: ff.updated },
          urgent: ff.grade === 'L1' ? (urgent || { level: 'L1', script: l1Script(), reason: 'foodL1' }) : undefined,
          confidence: 'high'
        }
      }
    }
  }
  // 急症命中但 syn 没收录这句口语：给真实分诊卡 / brief 速答，再不行给固定话术
  if (urgent) return urgentLite(urgent)
  // 词面兜底：syn 没收录的常见问法（行为/医疗/幼猫/环境/老年/误区/口语长句）
  const gl = gapLite(qq, urgent)
  if (gl) return gl
  return null
}

/** 完整答案（wiki 页用）：lite 优先，词条兜底只在 wiki 页加载 */
function feedingLeadWithSlot(c: CardRow, ageWeeks?: number, weightG?: number): string {
  if (!ageWeeks || !c.rows || !c.rows.length) return c.lead
  const buckets = c.rows.map(r => {
    const m = String(r[0]).match(/(\d+)\s*[–\-—~]\s*(\d+)/)
    return m ? { lo: Number(m[1]), hi: Number(m[2]) } : { lo: -1, hi: -1 }
  })
  const last = buckets[buckets.length - 1]
  if (last.lo < 0 || ageWeeks > last.hi) return c.lead
  const idx = buckets.findIndex((b, i) => b.lo >= 0 && ageWeeks >= b.lo && (i === buckets.length - 1 ? ageWeeks <= b.hi : ageWeeks < b.hi))
  if (idx < 0) return c.lead
  const row = c.rows[idx]
  const per = String(row[1])
  let calc = ''
  if (weightG) {
    const mm = per.match(/(\d+(?:\.\d+)?)\s*[–\-—~]\s*(\d+(?:\.\d+)?)/)
    if (mm) calc = `（${weightG}g ≈ ${Math.round(Number(mm[1]) * weightG / 100)}–${Math.round(Number(mm[2]) * weightG / 100)} ml）`
  }
  const unit = /^\d/.test(per) ? ' ml/100g' : ''
  return `按约 ${ageWeeks} 周龄${weightG ? ` · ${weightG}g` : ''}：每次 ${per}${unit}${calc}，每天 ${row[2]} 次，每天总量 ${row[3]}；奶温 35–37.8℃，窝温 28–30℃ 并留凉角。`
}

export async function answerWiki(q: string, ctx?: { petId?: string; ageMonths?: number; weightKg?: number; locale?: string }): Promise<WikiAnswer> {
  // 繁体查询先归一（週→周、貓→猫…），槽位与 syn 都按简体匹配
  const q0 = toS(q)
  // 槽位抽取：「小猫怎么养 3周」「3周 400g」→ 剥离后再查，喂奶量按周龄选行（93 号澄清 chips）
  let ageWeeks: number | undefined
  let weightG: number | undefined
  const mw = q0.match(/(\d+(?:\.\d+)?)\s*(?:周龄|周)\+?/)
  if (mw) ageWeeks = Math.round(Number(mw[1]))
  const mg = q0.match(/(\d+(?:\.\d+)?)\s*(?:g|克)\b/i)
  if (mg) weightG = Math.round(Number(mg[1]))
  let cleanQ = q0
  if (mw) cleanQ = cleanQ.replace(mw[0], ' ')
  if (mg) cleanQ = cleanQ.replace(mg[0], ' ')
  cleanQ = cleanQ.replace(/\s+/g, ' ').trim() || q
  if (ageWeeks == null && ctx?.ageMonths != null) {
    const w = Math.round(ctx.ageMonths * 4.345)
    if (w >= 0 && w <= 5) ageWeeks = w
  }
  if (weightG == null && ctx?.weightKg != null && ctx.weightKg > 0) {
    const g = Math.round(ctx.weightKg * 1000)
    if (g <= 1500) weightG = g
  }
  const lite = answerLite(cleanQ)
  const cards: AnswerCard[] = []
  const rows: WikiHit[] = []
  const actions: AnswerCard['actions'] = []
  let citations: Citation[] = []
  let need: WikiAnswer['need']

  if (lite && lite.kind === 'food' && lite.lead) {
    const c = cardOf(lite.cardId)
    cards.push({
      id: c?.id || 'food_quick', kind: 'food', title: c?.title || lite.title || '能不能吃', lead: lite.lead,
      now: c?.now, dont: c?.dont, red: c?.red, triage: c?.triage, entryId: lite.entryId,
      citations: lite.citation ? [lite.citation] : [], actions: []
    })
    citations = lite.citation ? [lite.citation] : []
  } else if (lite && lite.kind === 'triage' && lite.lead) {
    const c = cardOf(lite.cardId)
    const triCits = c ? cite(c) : (lite.citation ? [lite.citation] : [])
    cards.push({
      id: c?.id || lite.cardId || 'triage_quick', kind: 'triage', title: c?.title || lite.title || (isHant() ? '分診' : '分诊'), lead: lite.lead,
      now: c?.now || lite.now, dont: c?.dont || lite.dont, red: c?.red || lite.red, triage: c?.triage || lite.triage, entryId: lite.entryId,
      citations: triCits, actions: []
    })
    citations = triCits
  } else if (lite && (lite.kind === 'norm' || lite.kind === 'timeline') && lite.lead) {
    const t = dTables().find(x => x.id === lite.cardId)
    cards.push({
      id: t?.id || 'table_quick', kind: lite.kind, title: t?.title || (lite.kind === 'norm' ? '正常值' : '时间表'),
      lead: lite.lead, now: t?.rows.map(r => `${r[0]}：${r[1]}`), red: [],
      entryId: undefined, citations: lite.citation ? [lite.citation] : [], actions: []
    })
    citations = lite.citation ? [lite.citation] : []
  } else if (lite && (lite.kind === 'behavior' || lite.kind === 'misuse') && lite.lead) {
    const c = cardOf(lite.cardId)
    cards.push({
      id: c?.id || lite.kind + '_quick', kind: lite.kind, title: c?.title || (lite.kind === 'misuse' ? (isHant() ? '別這樣做' : '别这样做') : (isHant() ? '行為' : '行为')), lead: lite.lead,
      now: c?.now, dont: c?.dont, red: c?.red, entryId: c?.entryId || undefined,
      citations: cite(c), actions: []
    })
    citations = cite(c)
  } else if (lite && lite.kind === 'quick' && lite.lead) {
    cards.push({
      id: lite.cardId || 'quick_gap', kind: 'quick', title: lite.title || (isHant() ? '直接答' : '直接答'), lead: lite.lead,
      now: lite.now, dont: lite.dont, red: lite.red, entryId: lite.entryId,
      citations: lite.citation ? [lite.citation] : [], actions: []
    })
    citations = lite.citation ? [lite.citation] : []
  } else if (lite && lite.kind === 'feeding' && lite.lead) {
    let fc = dFeed().find(x => x.id === lite.cardId) || null
    if (fc && fc.id === 'f_kitten' && ageWeeks != null && ageWeeks >= 6) fc = dFeed().find(x => x.id === 'f_wean') || fc
    const lead = fc ? feedingLeadWithSlot(fc, ageWeeks, weightG) : lite.lead
    const cs: Citation[] = fc ? [{ org: fc.source, title: fc.title, updated: fc.updated }] : (lite.citation ? [lite.citation] : [])
    cards.push({
      id: fc?.id || lite.cardId || 'f_kitten', kind: 'feeding', title: fc?.title || lite.title || '喂养',
      lead, now: fc?.now || lite.now, dont: fc?.dont || lite.dont, red: fc?.red || lite.red,
      cols: fc?.cols || lite.cols, rows: fc?.rows || lite.rows, entryId: fc?.entryId || lite.entryId,
      citations: cs, actions: []
    })
    citations = cs
    if ((fc?.id || lite.cardId) === 'f_kitten' && ageWeeks == null) need = { slot: 'age', chips: ['2周', '3周', '4周', '6周', '8周+'] }
  } else if (lite && lite.kind === 'feeding') {
    need = { slot: 'age', chips: ['2周', '3周', '4周', '6周', '8周+'] }
  }

  // 词条兜底：只有 wiki 页会走到这里（787KB 词条库不进 chat 首屏）
  if (!cards.length) {
    const wiki = await import('../wiki')
    let hits = wiki.filterHits(wiki.search(q, 8), 62)
    // syn 里「口语 → 词条」的提示（intent entry/gap 带 entryId）：搜索没命中/命中弱时，用提示直接出速答卡
    const hinted = lite && (lite.kind === 'entry' || lite.kind === 'gap') && lite.entryId ? wiki.getEntry(lite.entryId) : null
    if (hinted) {
      hits = [{ entry: hinted, score: 90, via: 'syn' } as any, ...hits.filter((h: any) => h.entry.id !== hinted.id)]
    }
    for (const h of hits) {
      rows.push({
        entryId: h.entry.id, title: h.entry.title, oneLiner: h.entry.one_liner,
        score: Math.round(h.score), via: h.via, triage: h.entry.triage
      })
    }
    const top = hits[0]
    if (top) {
      // 词条速答卡：只用 one_liner + 红旗 + 来源，零新内容、不编造
      cards.push({
        id: 'quick_' + top.entry.id, kind: 'quick', title: top.entry.title,
        lead: top.entry.one_liner,
        red: top.entry.red_flags?.slice(0, 3),
        triage: top.entry.triage, entryId: top.entry.id,
        citations: (top.entry.sources || []).slice(0, 2).map(s => ({ org: s.org, title: s.title, url: s.url })),
        actions: []
      })
      citations = (top.entry.sources || []).slice(0, 2).map(s => ({ org: s.org, title: s.title, url: s.url }))
    }
  }

  actions.push({ id: 'detail', label: '看词条', entryId: cards[0]?.entryId || rows[0]?.entryId })
  if (cards[0]?.kind === 'triage' || cards[0]?.triage === 'L1' || cards[0]?.triage === 'L2') {
    actions.push({ id: 'todo', label: '记到待办', entryId: cards[0].entryId, cardId: cards[0].cardId })
  }
  if (cards[0]?.kind === 'triage' || cards[0]?.kind === 'behavior') {
    actions.push({ id: 'observe', label: '去记观察' })
  }

  return {
    version: WIKI2_VERSION, cards, rows, need,
    urgent: lite?.urgent || detectUrgent(q) || undefined,
    citations, actions,
    confidence: cards.length ? (lite?.confidence === 'high' ? 'high' : 'low') : 'none',
    why: cards[0] ? `来自百科词条/速查卡 ${cards[0].entryId || cards[0].id}` : undefined
  }
}

/** 详情页按 entryId 找关联速查卡 */
export function wikiCardsOf(entryId: string): AnswerCard[] {
  return dCards().filter(c => c.entryId === entryId).map(c => ({
    id: c.id, kind: 'triage', title: c.title, lead: c.lead,
    now: c.now, dont: c.dont, red: c.red, triage: c.triage, entryId: c.entryId || undefined,
    citations: cite(c), actions: []
  }))
}
