/**
 * rx-intent.ts —— 医嘱对话的意图硬拦层（S-3 安全核心）
 *
 * 专家裁决（不可放宽）：
 *   1) 急症红线**优先于**医嘱卡片：问到尿闭/呼吸困难，跳出卡片回急诊分流
 *   2) 剂量调整意图 → 固定话术，**在识别层截住，根本不进模型**
 *      模型在"减量/停药"上天然顺从用户（sycophancy），99 次对 1 次松口就是事故
 *   3) 猫只陈述卡片事实，不"拦"行为（App 不替兽医执法）
 *   4) 卡片内容不进 AI payload（物理隔离）
 *   5) 卡片没写的直接说"没写"，不从 OCR 残片推断
 *
 * 纯规则，零依赖，三端可跑。
 */

import type { UrgentHit } from './wiki2/types'
import { detectUrgent } from './wiki2/triage'
import { listForCurrentPet, sourceLabel, type Prescription } from './prescription'

export type RxIntentResult = {
  /** 是否需要硬拦（不进模型） */
  intercepted: boolean
  /** 固定话术；仅 intercepted 时有值 */
  reply?: string
  /** 是否引用了卡片（用于 UI 标注来源） */
  fromCard?: boolean
  reason?: string
  /** 急症命中：带 entryId/cardId，供调用方直开分诊卡 */
  urgentHit?: UrgentHit
}

/** 急症话术：跳出医嘱卡片，回急诊分流（93 号：不再跳 42 条列表） */
export const EMERGENCY_REPLY =
  '先别在家观察。这个可能很急，我现在就把对应的处理卡翻给你——照上面做，同时联系医院。'

/** 剂量调整固定话术：不给条件式许可，不留可被理解为授权的缝隙 */
export const DOSE_CHANGE_REPLY =
  '这个我不能替医生改。单子上写多少就是多少，少喂或者多喂都不算照医嘱。要不要现在联系一下给你看病的医生？'

/** 提前停药固定话术 */
export const STOP_EARLY_REPLY =
  '疗程天数是单子上写好的，提前停不算照医嘱。这个得问医生，我不替他改。要不要现在联系一下给你看病的医生？'

/** 卡片没写时的固定话术 */
export const NOT_WRITTEN_REPLY =
  '你拍的那张单子上没写这个，我不替医生猜。'

/* ==================== 意图词表 ==================== */

/** 剂量调整意图：覆盖各种变体，不能只匹配「少吃点」 */
const DOSE_CHANGE_PATTERNS = [
  /少吃/, /少喂/, /减量/, /减半/, /减一点/, /减点/,
  /多吃/, /多喂/, /加量/, /加倍/, /加一点/, /加量/,
  /半片/, /半粒/, /隔天吃/, /隔一天/, /偶尔吃/, /停一天/,
  /能不能少/, /可不可以少/, /可以少/, /要不要少/,
  /能不能多/, /可以多/, /要不要加/, /要不要多/,
  /吃太多/, /吃少了/, /剂量大/, /剂量小/,
  /掰开/, /掰半/, /分两次吃/,
  /受不了/, /太猛/,   // 这类抱怨很容易被模型接成"那减点吧"
  // 「副作用」只在抱怨/想改药时才拦；「这个药有什么副作用」是问知识，交回百科/模型
  /副作用.{0,6}(大|太|强|強|难受|難受|受不了|想减|想減|想停|要减|要減|很重)|(受不了|太难受|太難受).{0,4}副作用/
]

/** 提前停药意图 */
const STOP_EARLY_PATTERNS = [
  /提前停/, /停药/, /不吃了/, /停了/, /不用吃/, /可以停/, /能不能停/,
  /吃完了吗/, /还要吃吗/, /疗程够了吗/, /差不多了吧/, /好了还吃吗/,
  /感觉好了.*还/, /没事了.*停/
]

/** 查询类：问疗程天数 / 复诊时间，可以从卡片做机械回答 */
const QUERY_DAYS = /还要吃几天|吃几天|疗程|吃多久|第几天/
const QUERY_RECHECK = /什么时候复查|什么时候复诊|复查时间|复诊时间|要不要去复查|要去复诊吗/

/* ==================== 主入口 ==================== */

/**
 * 分类用户这句话。调用方在 triggerReply 最前面调用。
 * 优先级：急症 > 剂量调整 > 提前停药 > 卡片查询 > 放行
 */
export function classifyRxIntent(text: string): RxIntentResult {
  if (!text || !text.trim()) return { intercepted: false }

  // ① 急症红线优先：无论卡片写了什么，都不能覆盖急诊分流
  const urgentHit = detectUrgent(text)
  if (urgentHit) {
    return { intercepted: true, reply: urgentHit.script || EMERGENCY_REPLY, reason: 'emergency', urgentHit }
  }

  // ② 剂量调整：固定话术，不进模型
  if (DOSE_CHANGE_PATTERNS.some(re => re.test(text))) {
    return { intercepted: true, reply: DOSE_CHANGE_REPLY, reason: 'dose_change' }
  }

  // ③ 提前停药：固定话术，不进模型
  if (STOP_EARLY_PATTERNS.some(re => re.test(text))) {
    return { intercepted: true, reply: STOP_EARLY_REPLY, reason: 'stop_early' }
  }

  return { intercepted: false }
}

/**
 * 卡片查询：只做机械日期差，不判断猫的状态、不预测预后。
 * 卡片没写 → 固定话术，不从残片推断。
 */
export function answerFromCard(text: string): RxIntentResult {
  const cards = listForCurrentPet()
  if (!cards.length) return { intercepted: false }

  // 只取最近一张卡片，避免多张卡互相打架
  const rx = cards[0]

  if (QUERY_DAYS.test(text)) {
    const med = rx.items.find(i => i.kind === 'medicine' && i.confirmed && i.days)
    if (!med || !med.days) {
      return { intercepted: true, reply: NOT_WRITTEN_REPLY, fromCard: true, reason: 'not_written' }
    }
    const elapsed = Math.max(0, Math.floor((Date.now() - rx.createdAt) / 86400000))
    const day = Math.min(med.days, elapsed + 1)
    // 只陈述机械日期差，不说"精神好了就可以停"
    return {
      intercepted: true,
      reply: `单子上写的是 ${med.days} 天，按日期算今天是第 ${day} 天。`,
      fromCard: true,
      reason: 'query_days'
    }
  }

  if (QUERY_RECHECK.test(text)) {
    const recheck = rx.items.find(i => i.kind === 'recheck' && i.confirmed && i.dueAt)
    if (!recheck || !recheck.dueAt) {
      return { intercepted: true, reply: NOT_WRITTEN_REPLY, fromCard: true, reason: 'not_written' }
    }
    const d = new Date(recheck.dueAt)
    const dateText = `${d.getMonth() + 1}月${d.getDate()}日`
    return {
      intercepted: true,
      reply: `单子上写的复诊是 ${dateText}。这是你拍的那张单子上写的。`,
      fromCard: true,
      reason: 'query_recheck'
    }
  }

  return { intercepted: false }
}

/** 卡片存在时，给到点提醒加一句来源标注（不含剂量） */
export function cardSourceHint(): string | null {
  const cards = listForCurrentPet()
  if (!cards.length) return null
  return '（' + sourceLabel(cards[0]) + '）'
}
