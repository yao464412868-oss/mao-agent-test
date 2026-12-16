/**
 * quirks.ts —— 每只猫的个体癖好
 *
 * 为什么不是"再加几张人格卡"：
 *   现在只有 8 张卡，同一个用户养两只毒舌猫，它们会完全一样 ——
 *   用户会觉得"这不就是复制了一只"。人格卡解决的是"性格类型"，
 *   解决不了"这一只和那一只的区别"。
 *
 * 所以给每只猫生成 3 个稳定癖好：用 petId 当种子，
 * 同一只猫永远是同一组（换手机、重装、同步后都不变），
 * 不同猫大概率不同。
 *
 * 露出方式三种，都不做口头禅：
 *   ① 生活流里偶尔说自己在干嘛（"刚翻了翻碗"）
 *   ② 用户直接问「你有什么癖好」
 *   ③ 用户提到相关的东西（"给你买了垫子"）→ 用自己的癖好接
 */

import { currentLocale } from '../locale'
import { QUIRK_TEXT_HANT, QUIRK_TPL_HANT, QUIRK_REPLY_HANT } from './quirks.hant'

const KEY = 'cat_quirks_v1'

const isHant = () => currentLocale() === 'zh-Hant'

/**
 * 展示用的癖好文本。
 *
 * 存储里存的是简体原文（当键用），这里只换展示：
 * 换语言时不会因为"找不到这条"而重新抽一遍癖好组合。
 */
function shown(text: string): string {
  return isHant() ? (QUIRK_TEXT_HANT[text] || text) : text
}

export type Quirk = {
  /** 猫会自己冒出来的短句，不带主语，方便套模板 */
  text: string
  /** 用户说到这些词时，这条癖好就该出场 */
  keys: string[]
}

export const QUIRK_POOL: Quirk[] = [
  { text: '只睡左边那个纸箱', keys: ['纸箱', '窝', '垫子', '床', '毯子'] },
  { text: '怕吸尘器，一响就躲床底', keys: ['吸尘器', '打扫', '扫地', '声音大'] },
  { text: '爱舔塑料袋，被你抓过好几次', keys: ['塑料袋', '袋子', '包装', '快递'] },
  { text: '不吃鱼肉味的，只认鸡肉', keys: ['鱼肉', '鱼', '猫粮', '冻干', '鸡肉'] },
  { text: '追激光笔能追到撞墙', keys: ['激光', '红点', '逗猫棒', '玩具'] },
  { text: '偷喝你杯子里的水', keys: ['杯子', '水杯', '喝水'] },
  { text: '爱踩键盘，专挑你打字的时候', keys: ['键盘', '电脑', '打字', '加班'] },
  { text: '怕黄瓜，看见就弹起来', keys: ['黄瓜', '蔬菜', '菜'] },
  { text: '喜欢钻衣柜，一钻就是半天', keys: ['衣柜', '衣服', '柜子'] },
  { text: '凌晨三点在客厅跑酷', keys: ['跑酷', '精力', '半夜', '睡不睡'] },
  { text: '爱蹭人的脚踝', keys: ['脚', '鞋', '腿'] },
  { text: '睡觉会打呼噜', keys: ['打呼', '睡觉', '睡着'] },
  { text: '只吃你用手喂的', keys: ['喂', '喂食', '猫粮'] },
  { text: '讨厌被抱肚子', keys: ['抱', '肚子', '摸肚'] },
  { text: '爱盯着电视里的鸟看', keys: ['电视', '鸟', '视频'] },
  { text: '把你的袜子叼走藏起来', keys: ['袜子', '拖鞋', '藏'] },
  { text: '只喝流动的水', keys: ['水碗', '喝水', '水龙头'] },
  { text: '讨厌湿爪子，洗完澡要擦半天', keys: ['洗澡', '擦干', '湿'] },
  { text: '喜欢趴在正在发热的电脑上', keys: ['发热', '笔记本', '散热'] },
  { text: '听到开罐头的声音从三楼冲下来', keys: ['罐头', '开罐', '加餐'] }
]

const BY_TEXT: Record<string, Quirk> = {}
for (const q of QUIRK_POOL) BY_TEXT[q.text] = q

/** 取某只猫的癖好；第一次调用时生成并落盘，之后永远不变。 */
export function quirksOf(petId: string): Quirk[] {
  const id = String(petId || 'legacy')
  let all: Record<string, string[]> = {}
  try {
    const raw = (globalThis as any).localStorage?.getItem(KEY)
    if (raw) all = JSON.parse(raw)
  } catch { /* 隐私模式：每次现算，结果一样，只是不落盘 */ }

  const cached = all[id]
  if (Array.isArray(cached) && cached.length) {
    const found = cached.map(t => BY_TEXT[t]).filter(Boolean)
    if (found.length) return found.map(q => ({ ...q, text: shown(q.text) }))
  }

  // 简单哈希做种子（FNV-1a），保证同一只猫每次算出同一组
  let h = 2166136261
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  const pool = [...QUIRK_POOL]
  const picked: string[] = []
  for (let i = 0; i < Math.min(3, pool.length); i++) {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0
    picked.push(pool.splice(h % pool.length, 1)[0].text)
  }

  all[id] = picked
  try { (globalThis as any).localStorage?.setItem(KEY, JSON.stringify(all)) } catch { /* 忽略 */ }
  return picked.map(t => BY_TEXT[t]).filter(Boolean).map(q => ({ ...q, text: shown(q.text) }))
}

/** 上一次说过的癖好：避免连着两条都在说"我睡觉会打呼噜" */
let lastQuirk = ''

/** 随机挑一条它自己的癖好（排除上一条说过的） */
export function pickQuirk(petId: string): string {
  const all = quirksOf(petId)
  if (!all.length) return ''
  const list = all.length > 1 ? all.filter(q => q.text !== lastQuirk) : all
  const q = list[Math.floor(Math.random() * list.length)]
  lastQuirk = q.text
  return q.text
}

/**
 * 用户这句话里提到了跟它癖好相关的东西吗？
 * 命中就返回「被提到的那个词 + 它对应的癖好」——
 * 「给你买了个垫子」→ 它有个"只睡左边那个纸箱"的癖好 → 这件事才有话可说。
 */
export function quirkByTopic(petId: string, text: string): { q: string; key: string } | null {
  const s = String(text || '')
  if (!s) return null
  for (const q of quirksOf(petId)) {
    const hit = q.keys.find(k => s.includes(k))
    if (hit) return { q: q.text, key: hit }
  }
  return null
}

/** 当前语言的癖好台词表 */
export function quirkTpls(): Record<string, string[]> {
  return isHant() ? QUIRK_TPL_HANT : QUIRK_TPL
}

/** 当前语言的「提到某物」答复表 */
export function quirkReplys(): Record<string, string[]> {
  return isHant() ? QUIRK_REPLY_HANT : QUIRK_REPLY
}

/**
 * 癖好台词：{q} 填癖好本身，{k} 填用户提到的那个东西。
 * 语气必须还是它自己的人格 —— 毒舌猫提自己的怪癖也是不耐烦的。
 */
export const QUIRK_TPL: Record<string, string[]> = {
  p001: ['本喵{q}，别管。', '{q}。怎么了，有意见？', '（甩尾巴）{q}，这是原则。'],
  p002: ['（正色）本宫{q}，此乃规矩。', '（抚扇）{q}——休要再问。', '{q}，本宫生来如此。'],
  p003: ['……我{q}。', '（背过身）{q}，不行吗。', '哼，{q}。别笑。'],
  p004: ['我{q}呀~可爱吧~', '（凑过来）我{q}，你要看吗~', '嘿嘿，我{q}，改不掉啦~'],
  p005: ['{q}。', '……我{q}。', '（眯眼）{q}，就这样。'],
  p006: ['我{q}，主要为了吃。', '{q}——这跟饭有关。', '（舔嘴）{q}，天经地义。'],
  p007: ['我{q}，怎么了嘛。', '哈，我{q}，这不挺好。', '{q}，我这习惯改不了。'],
  p008: ['我{q}，你别嫌弃。', '（小声）其实我{q}。', '{q}——是不是有点怪。']
}

/** 用户提到具体东西、而它正好有相关癖好时的回答（{k}=那个东西，{q}=癖好） */
export const QUIRK_REPLY: Record<string, string[]> = {
  p001: ['{k}？本喵{q}，用不着。', '{k}就别费心了，本喵{q}。'],
  p002: ['（瞥了一眼）{k}？本宫{q}，此物多余。', '{k}——本宫{q}，收着吧。'],
  p003: ['{k}……我{q}。', '（别过头）{k}？{q}，不用。'],
  p004: ['{k}呀！不过我{q}诶~', '（围着你转）{k}？我{q}，可我还是要谢谢你~'],
  p005: ['{k}。{q}。', '……{k}？{q}。'],
  p006: ['{k}？{q}，这个更实在。', '{k}能吃吗？我{q}。'],
  p007: ['{k}？我{q}，白搭。', '{k}啊……我{q}，心意收下。'],
  p008: ['{k}啊，谢谢你。不过我{q}。', '（轻轻蹭）{k}我收着，{q}，你别介意。']
}
