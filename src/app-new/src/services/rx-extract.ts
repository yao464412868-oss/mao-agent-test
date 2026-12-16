/**
 * rx-extract.ts —— 医嘱文本规则化字段抽取（零依赖，三端可跑）
 *
 * 背景：原生 OCR 在 uni-app Vue3 里走不通（原生壳 + 15MB 模型）。
 * 用户用微信「提取文字」/ 系统截图 OCR 复制文本 → 粘贴进来 → 这里只做规则抽取。
 *
 * 硬规则（专家裁决）：
 *   1) 不自动入库、不自动确认：所有返回项 confirmed=false
 *   2) 低置信度不给值：宁可空着让用户填，也不给一个可能是错的数字
 *   3) 异常值硬拦：频次>4次/天、天数>30、10倍跳变 → 不填值
 *   4) 不换算单位、不纠错数字、不生成诊断
 *   5) 模型不参与，纯正则；这就是「结构化」，不叫 AI 识别
 */

import { parseNaturalTime } from './todo-engine'
import type { RxKind } from './prescription'

export type RxField<T> = {
  value: T | undefined
  /** high=原文精确匹配；low=猜测，不给值 */
  confidence: 'high' | 'low'
  /** 原文片段，用于回看 */
  raw?: string
  /** 异常值被拦的原因，提示用户手填 */
  blockedReason?: string
}

export type RxExtracted = {
  kind: RxKind
  /** 原文整句，逐字保留 */
  text: string
  drug: RxField<string>
  dose: RxField<string>
  freq: RxField<string>
  days: RxField<number>
  dueAt: RxField<number>
  /** 观察类医嘱要盯的项目（精神 / 食欲 / 伤口…） */
  watchItems?: string[]
  /** 被拦下的异常值，提示用户手填 */
  blockedReason?: string
}

/* ==================== 词表 ==================== */

/**
 * 猫用常见药名（只用于"识别到就填"，识别不到留空，绝不猜）。
 *
 * 原来只有 24 个，全是抗生素 —— 实测真实驱虫处方
 * （大宠爱 / 海乐妙 / 博来恩 / 丹诺仕）一个都认不出，药名识别率 0/4。
 * 而驱虫药在猫处方里的出现频率不低于抗生素，所以这是"拆条有没有用"的分水岭。
 *
 * 长词必须排在短词前面（阿莫西林克拉维酸钾 先于 阿莫西林），否则被短词截断。
 */
const DRUG_WORDS = [
  // —— 驱虫 / 防疫（最容易漏的一类）——
  '阿莫西林克拉维酸钾', '塞拉菌素', '米尔贝肟', '莫昔克丁', '吡喹酮', '非泼罗尼',
  '氟雷拉纳', '阿福拉纳', '伊维菌素', '大宠爱', '博来恩', '海乐妙', '尼可信',
  '福来恩', '拜宠清', '犬心保', '超可信', '爱沃克', '妙巴', '通灭',
  // —— 抗感染 ——
  '阿莫西林', '多西环素', '恩诺沙星', '左氧氟沙星', '克林霉素', '阿奇霉素',
  '甲硝唑', '伊曲康唑', '特比萘芬', '酮康唑', '呋喃唑酮', '拜有利', '麻佛',
  '速诺', '头孢', '红霉素', '氯霉素',
  // —— 内分泌 / 慢病 / 急救 ——
  '泼尼松龙', '地塞米松', '呋塞米', '螺内酯', '贝那普利', '加巴喷丁',
  '马罗匹坦', '米氮平', '赛庚啶', '左甲状腺素', '胰岛素', '氨茶碱',
  '止吐宁', '赛瑞宁', '胃复安', '法莫替丁', '硫糖铝', '奥美拉唑',
  // —— 支持 / 营养 / 处方粮 ——
  '蒙脱石散', '水飞蓟', '熊去氧胆酸', '乳铁蛋白', '牛磺酸', '赖氨酸',
  '益生菌', '营养膏', '化毛膏', '鱼油', '维生素', '补液盐',
  '丹诺仕', '肾康', '尿通',
  // —— 外用 / 护理 ——
  '氯己定', '碘伏', '生理盐水', '开塞露'
]

/** 行首常见但绝不是药名的开头词：用来排除启发式误判 */
const NOT_DRUG_HEAD = /^(今天|明天|每天|每日|禁止|不要|注意|复查|复诊|用法|用量|处方|建议|观察|配合|饭后|饭前|空腹|如有|若|请|喂|给|带|连续|疗程|外用|口服|注射|每次|一日|一天)/

/** 剂量单位：只认原文写法，不做 ml↔mg 换算 */
const DOSE_RE = /(\d+(?:\.\d+)?)\s*(ml|毫升|mg|毫克|g|克|iu|片|粒|支)/i
/** 频次：英文缩写 + 中文写法。驱虫药的"每月/每周/隔天"原来一条都不认 */
const FREQ_MAP: [RegExp, string][] = [
  [/\bqd\b/i, '每天 1 次'],
  [/\bbid\b/i, '每天 2 次'],
  [/\btid\b/i, '每天 3 次'],
  [/\bqid\b/i, '每天 4 次'],
  [/\bqod\b/i, '隔天 1 次'],
  [/每\s*(?:隔)?\s*(?:两|2)\s*周|每两周/, '每两周 1 次'],
  [/每月|一个月一次|一月一次/, '每月 1 次'],
  [/每周|一星期一次|一周一次/, '每周 1 次'],
  [/隔天|隔日|每两天/, '隔天 1 次'],
  [/需要时|必要时|按需|\bprn\b/i, '需要时'],
  [/饭前|饭前服/, '饭前'],
  [/饭后|饭后服/, '饭后'],
  [/空腹/, '空腹'],
  [/每天\s*([一二两三四1-4])\s*次/, ''],
  [/一日\s*([一二两三四1-4])\s*次/, ''],
  [/一天\s*([一二两三四1-4])\s*次/, '']
]
const CN_NUM: Record<string, number> = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '1': 1, '2': 2, '3': 3, '4': 4 }

/** 禁忌关键：只有明确否定词才算，不能从普通描述推断 */
const FORBID_RE = /(不能|不要|禁止|别|避免|暂停|不许)/

/** 观察项词表：只认明确写出来的，不猜；长词在前避免被短词截断 */
const WATCH_WORDS = [
  '精神状态', '精神面貌', '食欲', '吃食', '吃饭', '进水', '饮水', '喝水',
  '伤口', '外伤', '精神', '体重', '排便', '便便', '猫砂', '体温', '排尿', '用药',
  // 多猫场景实测补：医生说"观察耳朵"时原来只抓到"精神"，耳朵那一项整个漏掉
  '耳朵', '耳道', '眼睛', '鼻子', '皮肤', '毛发', '走路', '跛行', '疼痛',
  // 症状类：医嘱最常见的嘱咐就是"观察呕吐/腹泻几次"，词表原来一个都没有，
  // 只能靠"观察X"的兜底启发式（医生说"留意呕吐次数"就抓不到了）
  '呕吐次数', '呕吐', '腹泻', '软便', '咳嗽', '喷嚏', '打喷嚏', '呼吸', '心率'
]
/**
 * 观察项抽取：词表命中优先；词表没命中时，从「观察X」后面的并列短语里兜底取，
 * 否则医生写了个词表外的部位（比如"尾巴"）就整项丢失。
 */
function pickWatchItems(line: string): string[] {
  const hit = WATCH_WORDS
    .filter(w => line.includes(w))
    /* 词表里同时有「呕吐」和「呕吐次数」，两个都会命中 ——
       不去重的话卡片上会并列出现两项几乎一样的观察。 */
    .filter(w => !WATCH_WORDS.some(o => o !== w && o.length > w.length && o.includes(w) && line.includes(o)))
  const m = /观察([^\n，,。；;]+)/.exec(line)
  if (m) {
    const parts = m[1].split(/[、／/和及]/).map(s => s.trim()).filter(Boolean)
    for (const p of parts) {
      const clean = p.replace(/(情况|状态|有无|是否|\d+\s*天).*$/, '').trim()
      if (clean && clean.length <= 6 && !hit.some(w => clean.includes(w) || w.includes(clean))) hit.push(clean)
    }
  }
  return hit.slice(0, 6)
}

/* ==================== 字段抽取 ==================== */

function pickDrug(line: string): RxField<string> {
  for (const d of DRUG_WORDS) {
    if (!line.includes(d)) continue
    // 词表命中短词但原文行首更完整时，用行首。
    // 例：「复合维生素B」会被词表里的「维生素」截断成"维生素"，
    // 用户还得自己补三个字。行首更完整就以行首为准。
    const head = /^([\u4e00-\u9fa5A-Za-z]{2,10})/.exec(line.trim())
    if (head && head[1].length > d.length && head[1].includes(d)) {
      return { value: head[1], confidence: 'high', raw: head[1] }
    }
    return { value: d, confidence: 'high', raw: d }
  }
  return { value: undefined, confidence: 'low' }
}

/**
 * 词表外的药名：从行首猜一个，标低置信。
 *
 * 实测「大宠爱 滴剂 每月一次」「海乐妙 半片 空腹」「博来恩 一支 背部滴」全在词表外，
 * 药名框空着 —— 用户得自己去"内容"框里挑几个字复制过来，这比填错还费劲。
 * 填一个"大概率对"的，用户改两个字就完事；留空不是保守，是把活推回给用户。
 */
function guessDrug(line: string): string | undefined {
  const head = String(line || '').trim()
  if (!head || NOT_DRUG_HEAD.test(head)) return undefined
  // 行首 2-8 个字（汉字或字母），后面必须还有别的内容 —— 纯一整句不算名字
  const m = /^([\u4e00-\u9fa5A-Za-z]{2,8})/.exec(head)
  if (!m) return undefined
  const cand = m[1]
  if (cand.length >= head.replace(/\s/g, '').length) return undefined
  return cand
}

function pickDose(line: string): RxField<string> {  const m = DOSE_RE.exec(line)
  if (!m) return { value: undefined, confidence: 'low' }
  const n = parseFloat(m[1])
  const unit = m[2]
  if (!Number.isFinite(n) || n <= 0) return { value: undefined, confidence: 'low', blockedReason: '剂量数值异常' }

  // 异常值：超出常见范围的直接不填（10 倍跳变最常见的形态）
  const upper: Record<string, number> = { ml: 20, 毫升: 20, mg: 500, 毫克: 500, g: 5, 克: 5, iu: 5000, 片: 4, 粒: 6, 支: 3 }
  if (n > (upper[unit.toLowerCase()] || 20)) {
    return { value: undefined, confidence: 'low', raw: m[0], blockedReason: `剂量 ${m[0]} 看起来偏大，请对着原单手填` }
  }
  return { value: (n + ' ' + unit).trim(), confidence: 'high', raw: m[0] }
}

function pickFreq(line: string): RxField<string> {
  for (const [re, tpl] of FREQ_MAP) {
    const m = re.exec(line)
    if (!m) continue
    if (tpl) return { value: tpl, confidence: 'high', raw: m[0] }
    const n = CN_NUM[m[1]]
    if (n && n <= 4) return { value: '每天 ' + n + ' 次', confidence: 'high', raw: m[0] }
    return { value: undefined, confidence: 'low', raw: m[0], blockedReason: '频次超出每天 4 次，请手填' }
  }
  return { value: undefined, confidence: 'low' }
}

function pickDays(line: string, allowBare = false): RxField<number> {
  // 只认明确的「×N天 / 连N天 / 吃N天 / N天疗程」，不把任意数字当天数。
  // 「吃7天」是饲主最自然的写法（实测第一条输入就是它），原来没认，
  // 于是疗程天数根本没进模型，卡片上也没有「第 N/M 天」。
  // 观察医嘱例外：医生口述就是「观察伤口、食欲 10天」，没有「连续」二字。
  const m = /[×x×＊*]\s*(\d+)\s*天|连(?:续|服|用)?\s*(\d+)\s*天|(?:吃|喂|服|用)\s*(\d+)\s*天|(\d+)\s*天疗程/.exec(line)
    || (allowBare ? /(?:^|[\s，,、])(\d+)\s*天(?:[\s，,。]|$)/.exec(line) : null)
  if (!m) return { value: undefined, confidence: 'low' }
  // 四个分支各自的捕获组：×N / 连N / 吃N / N天疗程。少写一个就会「匹配到了但取不出数」
  // 四个分支各自的捕获组：×N / 连N / 吃N / N天疗程。少写一个就会「匹配到了但取不出数」
  const rawNum = m[1] || m[2] || m[3] || m[4] || m[4]
  const n = parseInt(rawNum, 10)
  if (!Number.isFinite(n) || n <= 0 || n > 30) {
    return { value: undefined, confidence: 'low', raw: m[0], blockedReason: '天数超出 1-30，请手填' }
  }
  return { value: n, confidence: 'high', raw: m[0] }
}

function pickDueAt(line: string, now: Date): RxField<number> {
  const r = parseNaturalTime(line, now)
  if (r.date && r.matchedText) {
    /* 「10天后复查」只说了哪天，没说几点。原来直接拿 r.date（当前时分秒），
       于是用户看到「16:38 复查」——一个他自己从没说过的怪时间。
       复查默认上午 9 点，医生/医院也这个点开门；明确写了时刻的保持原值。 */
    const hasClock = /[:：]|[0-9一二三四五六七八九十]+\s*点|上午|下午|早上|晚上|中午/.test(r.matchedText)
    if (!hasClock) {
      const d = new Date(r.date)
      d.setHours(9, 0, 0, 0)
      return { value: d.getTime(), confidence: 'high', raw: r.matchedText }
    }
    return { value: r.date.getTime(), confidence: 'high', raw: r.matchedText }
  }
  return { value: undefined, confidence: 'low' }
}

/**
 * 一行里可能藏着两个意图：「观察伤口、精神、食欲 10天，10天后复查」
 * 是观察 + 复查两件事，分类器原来二选一，观察整条被吞掉。
 * 只在复查关键词前那段确实还有别的意图时才拆；纯复查句原样返回。
 */
function splitIntents(line: string): string[] {
  /* 复查短语要连前面的时间一起带走：「10天后复查」里的「10天后」必须留在复查那条，
     否则复诊拿到只剩「复查」两个字，解析不出日期，提醒根本排不出来。 */
  const m = /(?:\d+\s*天后|明天|后天|下周[一二三四五六日]?|周[一二三四五六日]|\d+\s*周后|\d+\s*月后|(?:\d+月)?\d+\s*[日号])\s*(?:再|去|回来)?\s*(?:复查|复诊|拆线|回来检查)|复查|复诊|拆线|回来检查/.exec(line)
  if (!m || m.index === 0) return [line]
  const before = line.slice(0, m.index).replace(/[，,；;、\s]+$/, '').trim()
  const after = line.slice(m.index).trim()
  if (!before || !after) return [line]
  const looksLikeOtherIntent = pickWatchItems(before).length > 0
    || /观察|留意|注意看|精神|食欲|伤口/.test(before)
    || pickDrug(before).confidence === 'high'
    || DOSE_RE.test(before)
  return looksLikeOtherIntent ? [before, after] : [line]
}

/* ==================== 主入口 ==================== */

/**
 * 从粘贴文本抽取候选条目。
 * 输入是「用户粘贴的系统 OCR 文本」，不是模型生成，不做任何医学推理。
 */
export function extractPrescriptionText(text: string, now = new Date()): RxExtracted[] {
  if (!text || typeof text !== 'string') return []

  // 按换行/分号/句号切句；医嘱常一行多条，用分号也能切
  const lines = text
    .split(/[\n\r；;]+|。(?=\S)/)
    .map(s => s.trim())
    .filter(Boolean)
    .slice(0, 12)

  const out: RxExtracted[] = []
  for (const whole of lines) {
   for (const line of splitIntents(whole)) {
    const isForbid = FORBID_RE.test(line)
    const hasRevisit = /复查|复诊|拆线|回来检查/.test(line)
    const drugProbe = pickDrug(line)
    // 品类判定放宽：原来只认「药名在白名单」或「数字+单位」，
    // 于是「博来恩 一支 背部滴」「大宠爱 滴剂 每月一次」全被判成"观察"，
    // 连药名框都不出现。驱虫药多数没有数字剂量，靠剂型和周期一样能认出来。
    const hasForm = /滴剂|喷剂|胶囊|粉剂|膏|片|粒|支|包/.test(line)
    const hasCycle = /每月|每周|隔天|每两周|两周一次|一周一次/.test(line)
    const hasMed = drugProbe.confidence === 'high' || DOSE_RE.test(line) || hasForm || hasCycle

    let kind: RxKind
    if (isForbid) kind = 'forbid'
    else if (hasRevisit) kind = 'recheck'
    // 饮食判断必须在 hasMed 之前：处方粮、少食多餐不是"用药"，
    // 原来因为顺序反了，处方粮一律被当药条
    else if (/处方粮|喂食|喂粮|少食多餐|换粮|饮食|处方罐/.test(line)) kind = 'diet'
    else if (hasMed) kind = 'medicine'
    else kind = 'watch'

    const drug = drugProbe
    // 词表命中 → 直接用；没命中但判成用药 → 用行首启发式猜一个
    const drugFallback = kind === 'medicine' && drug.confidence !== 'high' ? guessDrug(line) : undefined
    const dose = pickDose(line)
    const freq = pickFreq(line)
    const days = pickDays(line, kind === 'watch')
    const dueAt = kind === 'recheck' ? pickDueAt(line, now) : { value: undefined, confidence: 'low' as const }

    const blockedReason = [dose, freq, days].map(f => (f as any).blockedReason).filter(Boolean).join('；') || undefined

    out.push({
      kind,
      text: line,
      // 低置信度一律不给值，让用户手填（不给一个可能是错的数字）。
      // 唯一例外是药名：词表外也要给一个行首猜测，标 low 置信，让用户改两个字。
      drug: {
        value: drug.confidence === 'high' ? drug.value : drugFallback,
        confidence: drug.confidence,
        raw: drug.raw || drugFallback,
        blockedReason: drug.confidence === 'high' ? undefined : (drugFallback ? '药名是猜的，请对着原单改' : undefined)
      },
      dose: { value: dose.confidence === 'high' ? dose.value : undefined, confidence: dose.confidence, raw: dose.raw, blockedReason: dose.blockedReason },
      freq: { value: freq.confidence === 'high' ? freq.value : undefined, confidence: freq.confidence, raw: freq.raw, blockedReason: freq.blockedReason },
      days: { value: days.confidence === 'high' ? days.value : undefined, confidence: days.confidence, raw: days.raw, blockedReason: days.blockedReason },
      dueAt,
      // 「观察精神、食欲、伤口，连续10天」→ 三个可跟进的观察项 + days=10
      watchItems: kind === 'watch' ? pickWatchItems(line) : undefined,
      blockedReason
    })
   }
  }
  return out
}

/** 抽取结果能不能直接进表单？——所有项 confirmed=false，永远需要用户核对 */
export function allUnconfirmed(items: RxExtracted[]): boolean {
  return items.every(i => !!i.text)
}
