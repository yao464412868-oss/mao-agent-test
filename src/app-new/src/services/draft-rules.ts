/**
 * draft-rules.ts —— 「健康草稿卡」的文本判定（纯本地规则、可单测）
 *
 * 只做一件事：从用户的一句「症状陈述」里判出能不能出草稿卡、对应哪个症状。
 * 原则（宁可不出卡，不可乱记）：
 *   · 咨询句（怎么办 / 正常吗 / 要不要…）不出卡 → 交回百科/急症链路；
 *   · 否定/恢复句（没吐了 / 已经不拉稀了 / 好多了）不出卡；
 *   · 非今天（昨天/前天/明天…）不出卡；
 *   · 主人说自己（我今天软便）不出卡；
 *   · 泛泛的「不对劲 / 不舒服」不出卡（仍走原来的健康引导，由用户手动记）。
 *
 * 复用 todo-engine 的 looksLikeHealthReport 做兜底门禁，再收敛到可落库的 SymptomKind。
 */

import { looksLikeHealthReport } from './todo-engine'
import type { SymptomKind } from './health-event'

/** 问句/咨询：不是「上报一个症状」，而是「想知道怎么办」 */
const CONSULT_RE = /[?？]|怎么办|怎麼辦|怎么样|怎麼樣|要不要|该不该|該不該|正不正常|正常吗|正常嗎|严重吗|嚴重嗎|严不严重|嚴不嚴重|吃什么|吃什麼|为什么|為什麼|如何|能不能|可以吗|可以嗎|需要吗|需要嗎|多久|几次|幾次|几天|幾天|该不该|要不要|是不是/

/** 否定 / 恢复：没吐了、不拉了、已经不软便了、吐好了… */
const NEG_RE = /(?:没|沒|不|别|別|不再|已经|已經).{0,3}(?:再)?(?:吐|呕|嘔|拉稀|拉肚子|腹泻|腹瀉|软便|軟便|干呕|乾嘔)/
const RECOVER_RE = /(?:吐|呕|嘔|拉稀|拉肚子|腹泻|腹瀉|软便|軟便).{0,4}(?:好了|好多了|止住|停了|没事了|沒事了|恢复了|恢復了|正常了)/

/** 只认「今天发生的」：带其它日期词就不出草稿（昨天/前天的交给跟进闭环/手动记） */
const OTHER_DAY_RE = /昨天|前天|大前天|明天|後天|后天|上周|上週|下周|下週|周末|週末/

const SYM_RULES: Array<[RegExp, SymptomKind]> = [
  [/吐毛球|毛球/, 'hairball'],
  [/呕吐|嘔吐|吐了|吐黄水|吐黃水|干呕|乾嘔|吐白沫|吐/, 'vomit'],
  [/拉稀|拉肚子|腹泻|腹瀉|软便|軟便|稀便|便溏/, 'diarrhea'],
  [/不吃|没胃口|沒胃口|食欲|食慾|拒食|不太爱吃|不太愛吃|吃得少|吃的少|吃不下|不肯吃|不想吃/, 'not_eating'],
  [/没精神|沒精神|蔫|嗜睡|精神差|不爱动|不愛動|没劲|沒勁|一直睡|没力气|沒力氣/, 'lethargy'],
  [/尿不出|尿血|尿频|尿頻|尿闭|尿閉|蹲.{0,4}猫砂|蹲.{0,4}貓砂|排尿/, 'urine'],
  [/打喷嚏|打噴嚏|流鼻涕|咳嗽|鼻塞/, 'sneeze'],
  [/抓耳朵|抓耳|抓挠|抓癢|抓痒|频繁抓/, 'scratch']
]

/** 返回 null = 不出健康草稿卡 */
export function draftHealthOf(text: string, petNames: string[] = []): SymptomKind | null {
  const s = String(text || '').trim()
  if (!s || s.length > 80) return null
  if (CONSULT_RE.test(s)) return null
  if (NEG_RE.test(s) || RECOVER_RE.test(s)) return null
  if (OTHER_DAY_RE.test(s)) return null
  // 与健康引导共用同一道门禁：主人说自己、计划/叮嘱、吃药语境都会在这里被挡
  // 吐毛球 / 频繁抓挠等不在健康引导门禁里，单独放行；其余仍走同一道门禁
  const gateOk = looksLikeHealthReport(s, petNames) || /吐毛球|毛球|抓挠|抓癢|抓痒|频繁抓/.test(s)
  if (!gateOk) return null
  for (const [re, sym] of SYM_RULES) if (re.test(s)) return sym
  return null
}
