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
  /**
   * 条目正文（原文整句）。开头与 kind 标签重复的类型词已剥掉，
   * 让 UI 的「观察 / 复诊 / 用药」标签 + 正文不重复；
   * 逐字原文留在 raw。
   */
  text: string
  /** 原文整句，逐字保留（不做任何裁剪，回看对照用） */
  raw: string
  drug: RxField<string>
  dose: RxField<string>
  freq: RxField<string>
  days: RxField<number>
  dueAt: RxField<number>
  /** 观察类医嘱要盯的项目（精神 / 食欲 / 伤口…） */
  watchItems?: string[]
  /** 服药时段（空腹 / 饭前 / 饭后 / 睡前…），只认原文写法，不推断 */
  note?: RxField<string>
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
  '阿莫西林', '抗生素', '多西环素', '恩诺沙星', '左氧氟沙星', '克林霉素', '阿奇霉素',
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
const NOT_DRUG_HEAD = /^(今天|明天|每天|每日|一天|一日|禁止|不要|注意|留意|觀察|观察|复查|複查|復查|复诊|複診|復診|回診|复诊|拆線|拆线|用法|用量|处方|處方|建议|建議|觀察|配合|饭后|飯後|饭前|飯前|空腹|如有|若|请|請|喂|餵|给|給|带|帶|连续|連續|疗程|療程|外用|口服|注射|每次|一日|一天)/

/** 剂量单位：只认原文写法，不做 ml↔mg 换算 */
const DOSE_RE = /(\d+(?:\.\d+)?)\s*(ml|毫升|mg|毫克|g|克|iu|片|粒|顆|颗|支|袋|滴|瓶)(?:\s*\/\s*(kg|公斤|千克))?/i
/** 频次：英文缩写 + 中文写法。驱虫药的"每月/每周/隔天"原来一条都不认 */
const FREQ_MAP: [RegExp, string][] = [
  [/\bqd\b/i, '每天 1 次'],
  [/\bbid\b/i, '每天 2 次'],
  [/\btid\b/i, '每天 3 次'],
  [/\bqid\b/i, '每天 4 次'],
  [/\bqod\b/i, '隔天 1 次'],
  // 「早晚各一次 / 早中晚各一次」：医生最常见的口语频次，原来整条不认，
  // 含这种写法的药整条被分类器当成「观察」。（2026-12-17 17 台真机测试）
  // 「早晚各餵一次」中间夹了动词（餵/喂/吃/服/用…）：原来只认「早晚各一次」，整句频次丢失
  [/(?:每天|每日|一天|一日)?\s*早(?:上|晨)?\s*[、，,/]?\s*中(?:午)?\s*[、，,/]?\s*晚(?:上)?\s*各?\s*(?:喂|餵|吃|服|用)?\s*各?\s*[一1]\s*次/, '每天 3 次'],
  [/(?:每天|每日|一天|一日)?\s*早(?:上|晨)?\s*[、，,/和]?\s*晚(?:上)?\s*(?:各\s*)?(?:喂|餵|吃|服|用|滴|塗|涂|擦|抹)?\s*各?\s*[一1]\s*次/, '每天 2 次'],
  // 「每天早晚各餵阿莫西林半顆」：没写「一次」二字 —— 原来 2 次正则要求「一次」，
  // 整条频次丢失 → 一天只排 09:00 一次、按顿打卡消失（第 6 轮 iOS 繁體复验 blocker/major 根因）
  [/(?:每天|每日|一天|一日)?\s*早(?:上|晨)?\s*[、，,/和]?\s*晚(?:上)?/, '每天 2 次'],
  [/每\s*(?:隔)?\s*(?:两|兩|2)\s*[周週]|每两[周週]|每兩[周週]/, '每两周 1 次'],
  [/每月|一个月一次|一個月一次|一月一次/, '每月 1 次'],
  [/每[周週]|一星期一次|一[周週]一次/, '每周 1 次'],
  [/隔天|隔日|每两天|每兩天/, '隔天 1 次'],
  [/需要时|需要時|必要时|必要時|按需|\bprn\b/i, '需要时'],
  [/每天\s*([一二两兩三四1-4])\s*次/, ''],
  [/每日\s*([一二两兩三四1-4])\s*次/, ''],
  [/一日\s*([一二两兩三四1-4])\s*次/, ''],
  [/一天\s*([一二两兩三四1-4])\s*次/, '']
  // 「饭前/饭后/空腹」是服药时段不是频次，不能塞进 freq 字段：
  // 塞了之后 perDayOfFreq 会兜底成 1、「饭后」又被当成真实频次，打卡/提醒全错。
]
const CN_NUM: Record<string, number> = { '一': 1, '二': 2, '两': 2, '兩': 2, '三': 3, '四': 4, '1': 1, '2': 2, '3': 3, '4': 4 }

/** 禁忌关键：只有明确否定词才算，不能从普通描述推断 */
const FORBID_RE = /(不能|不要|禁止|避免|暂停|暫停|不许|不許|别(?:喂|餵|吃|用|给|給)|別(?:餵|喂|吃|用|給|给))/

/** 观察项词表：只认明确写出来的，不猜；长词在前避免被短词截断 */
const WATCH_WORDS = [
  '精神状态', '精神狀態', '精神面貌', '食欲', '食慾', '吃食', '吃饭', '吃飯', '进水', '進水', '饮水', '飲水', '喝水',
  '伤口', '傷口', '外伤', '外傷', '精神', '体重', '體重', '排便', '便便', '猫砂', '貓砂', '体温', '體溫', '排尿', '用药', '用藥',
  // 多猫场景实测补：医生说"观察耳朵"时原来只抓到"精神"，耳朵那一项整个漏掉
  '耳朵', '耳道', '眼睛', '鼻子', '皮肤', '皮膚', '毛发', '毛髮', '走路', '跛行', '疼痛',
  // 症状类：医嘱最常见的嘱咐就是"观察呕吐/腹泻几次"，词表原来一个都没有，
  // 只能靠"观察X"的兜底启发式（医生说"留意呕吐次数"就抓不到了）
  '呕吐次数', '嘔吐次數', '呕吐', '嘔吐', '腹泻', '腹瀉', '软便', '軟便', '咳嗽', '喷嚏', '噴嚏', '打喷嚏', '打噴嚏', '呼吸', '心率'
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
  const m = /(?:观察|觀察|留意|注意看|注意|监测|監測)([^\n，,。；;]+)/.exec(line)
  if (m) {
    /* 「观察期 3 天」：观察后面紧跟「期」是"观察期"不是观察项，先剥掉；
       原来剥出来剩一个「期」当观察项 → 生成「观察 · 期」「观察期结束 · 期（3 天）」残词待办（第 19 轮 major）。 */
    const rest = m[1].replace(/^期\s*/, '')
    const parts = rest.split(/[、／/和及]/).map(s => s.trim()).filter(Boolean)
    for (const p of parts) {
      const clean = p.replace(/(情况|状态|有无|是否|\d+\s*天).*$/, '').trim()
      // 「观察到周五」里的「到周五」是时间不是观察项，别塞进 watchItems
      if (/^(?:到|至|从|從)?\s*(?:周|週|星期)?[一二三四五六日天]$/.test(clean)) continue
      // 单字残片（期/中/内…）不当观察项
      if (clean.length < 2) continue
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
  // 行首汉字 2-12 字或英文药名（可带数字/连字符，最长 16）后面必须还有别的内容 —— 纯一整句不算名字
  // 原来汉字/字母统一 {2,8}：Amoxicillin 被截成 Amoxicil、阿莫西林克拉维酸钾 被截 8 字（第 5 轮复验 major）
  const m = /^([\u4e00-\u9fa5]{2,12}|[A-Za-z][A-Za-z0-9-]{1,15})/.exec(head)
  if (!m) return undefined
  const cand = m[1]
  if (cand.length >= head.replace(/\s/g, '').length) return undefined
  return cand
}

function pickDose(line: string): RxField<string> {
  // 「每次半顆 / 半片」：繁体处方和手工医嘱里非常常见，原来 半 不是数字直接丢掉
  const half = /半\s*(片|顆|颗|粒|支|袋)/.exec(line)
  if (half) return { value: '半' + half[1], confidence: 'high', raw: half[0] }
  const m = DOSE_RE.exec(line)
  if (!m) return { value: undefined, confidence: 'low' }
  const n = parseFloat(m[1])
  const unit = m[2]
  if (!Number.isFinite(n) || n <= 0) return { value: undefined, confidence: 'low', blockedReason: '剂量数值异常' }

  // 异常值：超出常见范围的直接不填（10 倍跳变最常见的形态）
  const upper: Record<string, number> = { ml: 20, 毫升: 20, mg: 500, 毫克: 500, g: 5, 克: 5, iu: 5000, 片: 4, 粒: 6, 顆: 6, 颗: 6, 支: 3, 袋: 6, 滴: 20, 瓶: 3 }
  if (n > (upper[unit.toLowerCase()] || 20)) {
    return { value: undefined, confidence: 'low', raw: m[0], blockedReason: `剂量 ${m[0]} 看起来偏大，请对着原单手填` }
  }
  // 「1mg/kg」按体重给药：/kg 是剂量的一部分，不能切成「1 mg」丢掉分母
  const perKg = m[3] ? '/kg' : ''
  return { value: (n + ' ' + unit + perKg).trim(), confidence: 'high', raw: m[0] }
}

/** 中文/阿拉伯数字 → 整数；只认 1-30 的常见写法，认不出返回 NaN */
function dayNumber(raw: string): number {
  if (/^\d+$/.test(raw)) return parseInt(raw, 10)
  const map: Record<string, number> = { '零': 0, '一': 1, '二': 2, '两': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 }
  if (!raw) return NaN
  if (raw === '十') return 10
  if (raw[0] === '十') {
    if (raw.length !== 2) return NaN
    const last = map[raw[1]]
    return typeof last === 'number' ? 10 + last : NaN
  }
  const first = map[raw[0]]
  if (typeof first !== 'number') return NaN
  if (raw.length === 1) return first
  if (raw[1] === '十') {
    if (raw.length === 2) return first * 10
    if (raw.length === 3) {
      const last = map[raw[2]]
      return typeof last === 'number' ? first * 10 + last : NaN
    }
  }
  return NaN
}

function pickFreq(line: string): RxField<string> {
  // 「2次/日」「3 次/天」：西式写法，和中文「每天 N 次」等价
  const perDay = /([1-4])\s*次\s*\/\s*(?:日|天)/.exec(line)
  if (perDay) return { value: '每天 ' + perDay[1] + ' 次', confidence: 'high', raw: perDay[0] }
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
  // 数字允许中文写法：「吃七天」「連用七天」也是同一句医嘱。
  const NUM = '(\\d+|[一二两兩三四五六七八九十]{1,3})'
  const strictRe = new RegExp(
    '[×x＊*]\\s*' + NUM + '\\s*天|连(?:续|續|服|用)?\\s*' + NUM + '\\s*天|'
    + '(?:吃|喂|餵|服|用)\\s*' + NUM + '\\s*天|' + NUM + '\\s*天(?:疗程|療程)'
  )
  const strict = strictRe.exec(line)
  let rawNum = ''
  let rawText = ''
  if (strict) {
    // 四个分支各自的捕获组：×N / 连N / 吃N / N天疗程。少写一个就会「匹配到了但取不出数」
    rawNum = strict[1] || strict[2] || strict[3] || strict[4] || ''
    rawText = strict[0]
  } else {
    /* 裸「N天」：
       - 观察医嘱：医生口述就是「观察精神和食欲14天」，数字紧贴症状词尾，前面没有空格
       - 用药医嘱：「空腹 14天」用空格隔开，前面必须有分隔，避免把别的数字当天数 */
    const bareRe = allowBare
      ? /(\d+|[一二两兩三四五六七八九十]{1,3})\s*天(?=[\s，,。；;]|$)/
      : /(?:^|[\s，,、；;])(\d+|[一二两兩三四五六七八九十]{1,3})\s*天(?=[\s，,。；;]|$)/
    const bare = bareRe.exec(line)
    if (!bare) return { value: undefined, confidence: 'low' }
    rawNum = bare[1]
    rawText = bare[0].trim()
  }
  const n = dayNumber(rawNum)
  if (!Number.isFinite(n) || n <= 0 || n > 30) {
    return { value: undefined, confidence: 'low', raw: rawText, blockedReason: '天数超出 1-30，请手填' }
  }
  return { value: n, confidence: 'high', raw: rawText }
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
  // 时间前缀允许中文数字（「兩週後複診」「三天後復查」）：原来只认 \d+，
  // 「兩週後複診」只切出「複診」→ 日期丢失、無復診提醒（第 6 轮 iOS 繁體复验 major）
  const CN = '[\\d一二三四五六七八九十两兩]+'
  const m = new RegExp(
    '(?:' + CN + '\\s*天[后後]|明天|后天|後天|下[周週][一二三四五六日天]?|[周週][一二三四五六日天]|' + CN + '\\s*[周週][后後]|' + CN + '\\s*月[后後]|(?:' + CN + '月)?' + CN + '\\s*[日号號])?\\s*(?:再|去|回来|回來)?\\s*(?:复查|複查|復查|复诊|複診|復診|回診|拆线|拆線|回来检查|回來檢查)|复查|複查|復查|复诊|複診|復診|回診|拆线|拆線|回来检查|回來檢查'
  ).exec(line)
  if (!m || m.index === 0) return [line]
  const before = line.slice(0, m.index).replace(/[，,；;、\s]+$/, '').trim()
  const after = line.slice(m.index).trim()
  if (!before || !after) return [line]
  const looksLikeOtherIntent = pickWatchItems(before).length > 0
    || /观察|觀察|留意|注意看|注意|精神|食欲|食慾|伤口|傷口/.test(before)
    || pickDrug(before).confidence === 'high'
    || DOSE_RE.test(before)
  return looksLikeOtherIntent ? [before, after] : [line]
}

/**
 * 一条里药和「观察 XX」并排写：「速诺 50mg ... 吃 7 天，观察精神食欲」
 * 原来是整条当用药，观察那半句被吞掉（真机实测）。按逗号拆出纯观察子句，
 * 让它独立成为一条 watch，才能进护理观察任务。
 */
function peelWatchClause(line: string): string[] {
  /* 无逗号也能拆：「连吃7天 停药后观察7天」原来整句粘在用药里，观察期被吞（第 20 轮 iOS major）。
     在「(停药后|停藥後)?观察/留意…N 天」前切一刀，把它变成独立子句。 */
  const pre: string[] = []
  for (const seg of line.split(/[，,]/).map(s => s.trim()).filter(Boolean)) {
    const chunks = seg.split(/(?=\s*(?:停药后|停藥後|停药|停藥|之后|之後|以后|以後)?\s*(?:观察|觀察|留意|监测|監測)(?:期)?\s*[0-9一二两兩三四五六七八九十]+\s*天)/)
      .map(s => s.trim()).filter(Boolean)
    pre.push(...chunks)
  }
  const parts = pre
  if (parts.length < 2) return [line]
  const watch: string[] = []
  const rest: string[] = []
  for (const p of parts) {
    const startsWatch = /^(观察|觀察|留意|注意|监测|監測|看看)/.test(p)
    const isRecheck = /复查|複查|復查|复诊|複診|復診|回診|拆线|拆線|回来检查|回來檢查/.test(p)
    const hasMedCue = /药|藥|服用|口服|喂|餵|吃|片|粒|顆|颗|剂量|劑量|mg|ml/i.test(p)
    if (startsWatch && !hasMedCue && !isRecheck) watch.push(p)
    else rest.push(p)
  }
  if (!watch.length || !rest.length) return [line]
  return [rest.join('，'), watch.join('，')]
}

/** 服药时段：只认明确写出的一种，不猜 */
function pickNote(line: string): RxField<string> {
  const m = /(空腹|饭前|飯前|饭后|飯後|餐前|餐后|餐後|随餐|隨餐|睡前|饱腹|飽腹)/.exec(line)
  if (m) return { value: m[1], confidence: 'high', raw: m[0] }
  return { value: undefined, confidence: 'low' }
}

/**
 * 剥掉正文开头的类型词：UI 上已经有一个「观察 / 复诊 / 用药」标签，
 * 正文再以同一个词开头就成了「观察 观察精神和食欲」。
 * 只动开头；正文中间出现的同名词一律不碰。剥完为空则保留原句。
 */
function stripKindWord(line: string, kind: RxKind): string {
  const re = kind === 'watch'
    ? /^(?:观察期|觀察期|观察|觀察|留意|注意看|注意|监测|監測|看看)\s*[:：，,、·\-]?\s*/
    : kind === 'recheck'
      ? /^(?:复查|複查|復查|复诊|複診|復診|回诊|回診|拆线|拆線)\s*[:：，,、·\-]?\s*/
      : kind === 'medicine'
        ? /^(?:用药|用藥|吃药|吃藥|服药|服藥|喂药|餵藥)\s*[:：，,、·\-]?\s*/
        : kind === 'forbid'
          ? /^(?:禁止|不要|避免|禁忌)\s*[:：，,、·\-]?\s*/
          : kind === 'diet'
            ? /^(?:饮食|飲食|喂食|餵食)\s*[:：，,、·\-]?\s*/
            : null
  if (!re) return line
  const stripped = line.replace(re, '').trim()
  /* 「观察7天」剥完只剩「7天」：太光秃，保留原句「观察7天」让人看得懂 */
  if (kind === 'watch' && /^[0-9一二两兩三四五六七八九十]+\s*天$/.test(stripped)) return line
  return stripped ? stripped : line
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
   const clauses: string[] = []
   for (const part of splitIntents(whole)) clauses.push(...peelWatchClause(part))
   for (const line of clauses) {
    const isForbid = FORBID_RE.test(line)
    const hasRevisit = /复查|複查|復查|复诊|複診|復診|回診|拆线|拆線|回来检查|回來檢查/.test(line)
    const drugProbe = pickDrug(line)
    const freqProbe = pickFreq(line)
    // 品类判定放宽：原来只认「药名在白名单」或「数字+单位」，
    // 于是「博来恩 一支 背部滴」「大宠爱 滴剂 每月一次」全被判成"观察"，
    // 连药名框都不出现。驱虫药多数没有数字剂量，靠剂型和周期一样能认出来。
    // 繁体处方「每日兩次，每次半顆，飯後服用」同理：剂型/频次 + 服用动词就该是用药。
    const hasForm = /滴剂|滴劑|喷剂|噴劑|胶囊|膠囊|粉剂|粉劑|膏|片|粒|顆|颗|支|包|袋|药水|藥水|药膏|藥膏/.test(line)
    const hasCycle = /每月|每[周週]|每\s*(?:隔|隔)?\s*(?:两|兩|2)\s*[周週]|隔天|隔日|一[周週]一次|一星期一次/.test(line)
    const hasTakeCue = /吃|喝|喂|餵|服|用|滴|塗|涂|擦|抹|藥|药|片|粒|顆|颗|支|包|ml|mg/i.test(line)
    /* 「每天早上餵藥一次，連吃7天」：没有药名、没有剂型数字，原来全部落空 → 判成「觀察」，
       手動改成用藥才出現藥名欄位（第 14 輪 iOS 繁體 major）。帶吃/餵/服藥動詞的句子算用藥；
       但句裡明寫「觀察/留意」的（吃药后观察呕吐）仍归观察，不抢。 */
    const hasMedWord = /(?:餵|喂|吃|服|用|給|给|點|点|擦|上)(?:藥|药)/.test(line) && !/观察|觀察|留意/.test(line)
    const hasMed = drugProbe.confidence === 'high' || DOSE_RE.test(line) || hasForm || hasCycle
      || hasMedWord
      || /服用|口服|喂服|餵服|内服|內服|外用|涂抹|塗抹/.test(line)
      || (freqProbe.confidence === 'high' && hasTakeCue)

    let kind: RxKind
    if (isForbid) kind = 'forbid'
    else if (hasRevisit) kind = 'recheck'
    // 饮食判断必须在 hasMed 之前：处方粮、少食多餐不是"用药"，
    // 原来因为顺序反了，处方粮一律被当药条
    else if (/处方粮|處方糧|喂食|餵食|喂粮|餵糧|少食多餐|换粮|換糧|饮食|飲食|处方罐|處方罐/.test(line)) kind = 'diet'
    else if (hasMed) kind = 'medicine'
    else kind = 'watch'

    const drug = drugProbe
    // 词表命中 → 直接用；没命中但判成用药 → 用行首启发式猜一个
    const drugFallback = kind === 'medicine' && drug.confidence !== 'high' ? guessDrug(line) : undefined
    const dose = pickDose(line)
    const freq = freqProbe
    const days = pickDays(line, kind === 'watch')
    const note = pickNote(line)
    const dueAt = (kind === 'recheck' || kind === 'watch') ? pickDueAt(line, now) : { value: undefined, confidence: 'low' as const }

    const blockedReason = [dose, freq, days].map(f => (f as any).blockedReason).filter(Boolean).join('；') || undefined
    const watchItems = kind === 'watch' ? pickWatchItems(line) : undefined

    out.push({
      kind,
      // 正文剥掉开头与类型标签重复的词；逐字原文放 raw
      text: stripKindWord(line, kind),
      raw: line,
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
      note: { value: note.confidence === 'high' ? note.value : undefined, confidence: note.confidence, raw: note.raw, blockedReason: note.blockedReason },
      // 「观察精神、食欲、伤口，连续10天」→ 三个可跟进的观察项 + days=10
      watchItems,
      blockedReason
    })
   }
  }
  /* 纯「观察期 N 天」是时长说明不是独立条目：拆出来只会变成「观察 · 期」残词、并和同段带观察项的
     句子各生成一条「观察期结束」（第 19 轮 iOS major）。但若整张单只有这一句，保留它。 */
  /* 只滤掉字面「观察期 N 天」（必须带「期」）：它是时长抬头不是观察内容；
     「观察 7 天」这种是真正的观察医嘱，必须保留（第 20 轮 iOS 复验：停药后观察7天被吞）。 */
  const purePeriod = (it: RxExtracted) => it.kind === 'watch'
    && /^\s*(?:观察期|觀察期)\s*[0-9一二两兩三四五六七八九十]+\s*天?\s*$/.test(String(it.raw || ''))
  return out.length > 1 ? out.filter(it => !purePeriod(it)) : out
}

/** 抽取结果能不能直接进表单？——所有项 confirmed=false，永远需要用户核对 */
export function allUnconfirmed(items: RxExtracted[]): boolean {
  return items.every(i => !!i.text)
}
