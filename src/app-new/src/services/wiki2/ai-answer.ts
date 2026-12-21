/**
 * 百科 AI 兜底：「百科没收录 / 只有泛化兜底」时，若用户已配置云端 AI，
 * 可让模型补一段带免责声明的回答（不进训练、不存服务器，只在本机做 LRU 缓存）。
 */
import { loadEngine, generate } from '../ai-engine'
import { isOfflineLocked } from '../offline-lock'

const KEY = 'cat_wiki_ai_cache_v1'

export function wikiAiReady(): boolean {
  try {
    if (isOfflineLocked()) return false
    const e = loadEngine()
    return e.engine === 'cloud' && !!e.apiKey
  } catch { return false }
}

function normKey(q: string): string {
  return String(q || '').replace(/\s+/g, '').slice(0, 60)
}
function readCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KEY)
    const o = raw ? JSON.parse(raw) : {}
    return o && typeof o === 'object' ? o : {}
  } catch { return {} }
}
export function wikiAiCached(q: string): string {
  const o = readCache()
  const v = o[normKey(q)]
  return typeof v === 'string' ? v : ''
}

export async function askWikiAI(q: string, ctx?: { ageMonths?: number; weightKg?: number }): Promise<string> {
  if (isOfflineLocked()) return ''
  const k = normKey(q)
  const hit = wikiAiCached(q)
  if (hit) return hit
  if (!wikiAiReady()) return ''
  const sys = [
    '你是猫科科普助手，回答猫主人的照护问题（必须遵守）：',
    '1) 只输出中文纯文本，不要 markdown、标题、表情；先给结论，再给 1-3 条要点，总长 100-220 字。',
    '2) 不确定就直说不知道；不编造数字、剂量、药名。',
    '3) 涉及用药剂量、诊断、急症（呼吸困难、尿不出、抽搐、中毒、外伤、误食、烫伤、坠楼、触电）时，第一句必须写「立刻联系 24 小时宠物医院」，并说明不能替代兽医。',
    '4) 不要自称 AI，不要重复问题。',
    ctx?.ageMonths != null ? '5) 这只猫约 ' + ctx.ageMonths + ' 月龄，可按年龄调整说法。' : '',
    ctx?.weightKg != null ? '6) 体重约 ' + ctx.weightKg + ' kg，不要给具体药量。' : ''
  ].filter(Boolean).join('\n')
  try {
    const out = await generate({
      userText: String(q).slice(0, 80),
      petName: '猫',
      addressName: '主人',
      persona: '',
      mood: '',
      intimacy: 0,
      history: [],
      systemPrompt: sys
    }, 420, 'cloud')
    let t = String(out || '').trim()
    t = t.replace(/^```[\s\S]*?\n/, '').replace(/```$/g, '').replace(/\r/g, '\n').replace(/\n{2,}/g, '\n').trim().slice(0, 360)
    if (!t) return ''
    const o = readCache()
    o[k] = t
    const keys = Object.keys(o)
    if (keys.length > 80) for (const kk of keys.slice(0, keys.length - 80)) delete o[kk]
    try { localStorage.setItem(KEY, JSON.stringify(o)) } catch { /* 忽略 */ }
    return t
  } catch {
    return ''
  }
}
