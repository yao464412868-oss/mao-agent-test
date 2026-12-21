/**
 * chat-limits.ts —— 猫回复长度与历史上下文的统一口径
 *
 * 回复字数：
 *   · 平时 20–80 字（1–2 句）；被认真问建议/原因时可讲到 160 字、最多 3 句（动作描写另算）
 *   · 云端 max_tokens 1400；清洗后硬截断 320 字（含动作）
 * 历史上下文（三档预设，localStorage `cat_context_preset_v1`）：
 *   · 标准（默认）：50 轮 / 单轮 200+320 字 / 总 20000 字 —— 32K 窗口模型也安全
 *   · 深聊：120 轮 / 300+480 字 / 总 50000 字 —— 需 64K 上下文模型
 *   · 极致：200 轮 / 400+600 字 / 总 80000 字 —— 需 128K 上下文模型
 *   从最新一轮往前装、超预算丢最旧；云端 400 context_length_exceeded 时自动丢一半重试。
 *   **按模型窗口自动收紧**（contextLimitsFor / getContextLimits）：模型名能认出窗口就按窗口算上限，
 *   认不出按 32K 保守算 —— 这样 8K 的旧模型不会一开口就超窗，128K 的模型也能吃满 200 轮。
 * 理论上限是所选模型的上下文窗口；实际 50–120 轮体验最好（费用、首字延迟、人格稳定）。
 */
export const REPLY_TARGET_MIN = 20
/** 平时目标字数上限 */
export const REPLY_TARGET_MAX = 80
/** 认真问建议/原因时可讲到的上限（不再像之前只有 15–25 字） */
export const REPLY_LONG_MAX = 160
/** 云端单次输出 token 上限（1400 tokens 足够 160 字 + 动作 + 思考模型余量） */
export const REPLY_MAX_TOKENS = 1400
/** 返回文本清洗后硬截断字符数（含动作描写；最多保留 3 段） */
export const REPLY_HARD_CHARS = 320
/** 回复最多保留的分段（用换行分开的小点/两句话） */
export const REPLY_MAX_PARAS = 3

export type ContextPreset = 'standard' | 'deep' | 'extreme'

export type ContextLimits = {
  /** 带进模型的历史轮数（一问一答算一轮） */
  rounds: number
  /** 单轮主人原话最多字数 */
  userChars: number
  /** 单轮猫回复（群聊多猫串接）最多字数 */
  catChars: number
  /** 历史总字数预算（从最新往前装） */
  totalChars: number
  /** 约合 token 预算（汉字按 1 token 保守估算），用于防止小窗口模型超限 */
  tokenBudget: number
  /** 推荐的最低模型上下文窗口（K tokens） */
  minWindowK: number
}

export const CONTEXT_PRESETS: Record<ContextPreset, ContextLimits> = {
  standard: { rounds: 50, userChars: 200, catChars: 320, totalChars: 20000, tokenBudget: 24000, minWindowK: 32 },
  deep: { rounds: 120, userChars: 300, catChars: 480, totalChars: 50000, tokenBudget: 56000, minWindowK: 64 },
  extreme: { rounds: 200, userChars: 400, catChars: 600, totalChars: 80000, tokenBudget: 90000, minWindowK: 128 }
}

/**
 * 常见模型的上下文窗口（K tokens）。只认名字里能确定的；认不出按 32K 保守算。
 * 后缀在前：moonshot-v1-8k / -32k / -128k 这类要按后缀认，不能一律当 128K。
 */
export function modelWindowK(model: string, base?: string): number {
  const m = String(model || '').toLowerCase()
  const rules: Array<[RegExp, number]> = [
    [/moonshot-v1-8k\b/, 8],
    [/moonshot-v1-32k\b/, 32],
    [/moonshot-v1-128k\b/, 128],
    [/deepseek/, 128],
    [/gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-5/, 128],
    [/qwen|qwq/, 128],
    [/kimi|moonshot/, 128],
    [/glm-4/, 128],
    [/doubao|doubao-1|skylark/, 128],
    [/claude/, 200],
    [/gemini/, 1000]
  ]
  for (const [re, k] of rules) if (re.test(m)) return k
  // 模型名看不出但接口是 DeepSeek 的（用户只改了 model 名）→ 仍按 128K
  if (/deepseek\.com/i.test(String(base || ''))) return 128
  return 32
}

/** 按模型窗口收紧一个档位：留 3.5K 给 system prompt + 回复 max_tokens，再留 15% 安全余量 */
export function contextLimitsFor(model: string, base: string, preset: ContextPreset): ContextLimits {
  const b = CONTEXT_PRESETS[preset] || CONTEXT_PRESETS.standard
  const usable = Math.max(2000, Math.floor((modelWindowK(model, base) * 1000 - 3500) * 0.85))
  if (b.tokenBudget <= usable) return b
  const scale = usable / b.tokenBudget
  return {
    ...b,
    tokenBudget: usable,
    totalChars: Math.max(2000, Math.floor(b.totalChars * scale))
  }
}

export const CONTEXT_PRESET_KEY = 'cat_context_preset_v1'

export function getContextPreset(): ContextPreset {
  try {
    const v = localStorage.getItem(CONTEXT_PRESET_KEY)
    if (v === 'deep' || v === 'extreme' || v === 'standard') return v
  } catch { /* 忽略 */ }
  return 'standard'
}

export function setContextPreset(p: ContextPreset): void {
  try { if (p === 'standard') localStorage.removeItem(CONTEXT_PRESET_KEY); else localStorage.setItem(CONTEXT_PRESET_KEY, p) } catch { /* 忽略 */ }
}

/**
 * 当前生效的历史口径（设置页切换后，下一次发起聊天立即生效）。
 * 读 cat_engine_v1 的 model / cloudBase 决定窗口上限（不 import ai-engine，避免循环依赖）。
 */
export function getContextLimits(): ContextLimits {
  let model = '', base = ''
  try {
    const raw = localStorage.getItem('cat_engine_v1')
    const o = raw ? JSON.parse(raw) : null
    if (o) { model = String(o.model || ''); base = String(o.cloudBase || '') }
  } catch { /* 隐私模式 / 老数据：按未知模型 32K 算 */ }
  return contextLimitsFor(model, base, getContextPreset())
}

/** 保守 token 估算：汉字/全角 1 字≈1 token，ASCII 约 4 字符≈1 token，另留每轮 8 token 消息头开销 */
export function estimateTokens(s: string): number {
  const str = String(s || '')
  let cjk = 0, ascii = 0, other = 0
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    if (code <= 0x7f) ascii++
    else if (code >= 0x4e00 && code <= 0x9fff) cjk++
    else other++
  }
  return Math.ceil(cjk + other * 0.8 + ascii / 4)
}

// 兼容旧引用（默认标准档；需要按设置动态取值请用 getContextLimits()）
export const HISTORY_ROUNDS = CONTEXT_PRESETS.standard.rounds
export const HISTORY_USER_CHARS = CONTEXT_PRESETS.standard.userChars
export const HISTORY_CAT_CHARS = CONTEXT_PRESETS.standard.catChars
export const HISTORY_TOTAL_CHARS = CONTEXT_PRESETS.standard.totalChars
