/**
 * chat-limits.ts —— 猫回复长度与历史上下文的统一口径
 *
 * 想再放宽/收紧只改这一处：
 *   · 回复字数：prompt 目标区间（REPLY_TARGET_MIN/MAX）只是引导；
 *     真正兜底的是输出 token 上限（REPLY_MAX_TOKENS）与 cleanAIText 的字符截断（REPLY_HARD_CHARS）。
 *   · 历史上下文：只带最近 HISTORY_ROUNDS 轮，且总字数不超过 HISTORY_TOTAL_CHARS
 *     （按最新往前装；防止小上下文模型超限、费用和延迟随轮数线性涨）。
 *     理论上限是所选模型的上下文窗口（常见 32K–128K tokens），但对话类应用建议停在
 *     20–50 轮 / 0.8–2 万字；要拉到模型极限，改下面两个常量并确认模型窗口足够。
 */
export const REPLY_TARGET_MIN = 20
/** prompt 里要求的目标字数上限（模型偶尔写超由下面硬限制兜底） */
export const REPLY_TARGET_MAX = 60
/** 云端单次输出 token 上限（800 tokens ≈ 500–800 汉字，足够 20–60 字台词余量） */
export const REPLY_MAX_TOKENS = 800
/** 返回文本清洗后硬截断字符数（含动作描写） */
export const REPLY_HARD_CHARS = 200

/** 带进上下文的历史轮数（一问一答算一轮；群聊里一轮可能含 2–3 条猫话） */
export const HISTORY_ROUNDS = 20
/** 单轮里主人原话最多带多少字 */
export const HISTORY_USER_CHARS = 200
/** 单轮里猫的回复（群聊多猫用；串接）最多带多少字 */
export const HISTORY_CAT_CHARS = 300
/** 历史总字数预算（从最新一轮往前装，超了就丢最旧的） */
export const HISTORY_TOTAL_CHARS = 8000
