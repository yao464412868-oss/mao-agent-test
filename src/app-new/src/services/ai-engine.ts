/**
 * ai-engine.ts —— 对话引擎配置与统一生成入口（主攻 App 的关键修复）
 *
 * 现状：设置页的「本地 / 云端 / 预设」三选和 API Key 输入框原本只是摆设，
 *      既不保存也不被对话页读取，对话页永远 fetch localhost:8788。
 *      App 打包后 localhost 指向设备自身 → 群聊在真机只会退化成预设台词。
 *
 * 这里做三件事：
 *   1) 引擎配置与 Key 真正持久化（只存本机，不上传）
 *   2) 本地分支完整保留现有 /generate 协议字段，不破坏服务端人格拼装
 *   3) 云端分支走 OpenAI 兼容 /chat/completions，用同一套人格 prompt
 *
 * 零依赖，纯 TypeScript + fetch。
 */

export type EngineId = 'local' | 'local-device' | 'cloud' | 'preset'

export type EngineConfig = {
  engine: EngineId
  apiKey: string
  /** 云端接口基址，默认 OpenAI 兼容端点 */
  cloudBase: string
  model: string
  /**
   * 本地失败时是否允许转云端。默认 false —— 默认版绝不联网。
   * 用户在「进阶设置」里主动打开才会生效，避免悄悄把聊天内容发出去。
   */
  allowCloudFallback: boolean
}

const KEY = 'cat_engine_v1'

const DEFAULTS: EngineConfig = {
  // 默认走"只用本机台词"：猫说 15-25 字本质是接话，检索库（560 条）比 1.5B 生成
  // 更快（0 秒 vs 3-8 秒）、不重复、且省掉 1GB 模型。想深聊的自己去设置切「本机模型」。
  engine: 'preset',
  apiKey: '',
  cloudBase: 'https://api.openai.com/v1',
  model: 'gpt-4o-mini',
  allowCloudFallback: false
}

function ls(): any {
  try { return (globalThis as any).localStorage || null } catch { return null }
}

export function loadEngine(): EngineConfig {
  const s = ls()
  let raw: string | null = null
  try { raw = s ? s.getItem(KEY) : null } catch { /* 隐私模式 */ }
  if (!raw) {
    // 默认端侧模型；H5 预览没有原生插件，generate() 会自动退到本机 8788，
    // 这条链路依然是"本地"，不会碰云端。
    return { ...DEFAULTS }
  }
  try {
    const p = JSON.parse(raw)
    let engine: EngineId = ['local', 'local-device', 'cloud', 'preset'].includes(p.engine) ? p.engine : 'preset'
    // 「AI 深度对话」(local-device) 已下线：实测 0.6B 在 500+ token 的完整 prompt 下
    // 只会吐「哼。」「然后。」，延迟还 1.2-3.3 秒。老用户统一迁到「秒回」。
    if (engine === 'local-device') engine = 'preset'
    return {
      engine,
      apiKey: typeof p.apiKey === 'string' ? p.apiKey : '',
      cloudBase: typeof p.cloudBase === 'string' && p.cloudBase ? p.cloudBase : DEFAULTS.cloudBase,
      model: typeof p.model === 'string' && p.model ? p.model : DEFAULTS.model,
      allowCloudFallback: p.allowCloudFallback === true
    }
  } catch { return { ...DEFAULTS } }
}

export function saveEngine(cfg: Partial<EngineConfig>): EngineConfig {
  const next = { ...loadEngine(), ...cfg }
  const s = ls()
  try { if (s) s.setItem(KEY, JSON.stringify(next)) } catch { /* 隐私模式 */ }
  return next
}

/** 只有 H5 才可能有开发机上的 localhost:8788；App 一律不尝试本地服务 */
import { isH5 } from './platform'
export { isH5 }

/** 本地服务 /generate 的原有入参（服务端自己拼人格 prompt） */
export type LocalPayload = {
  userText: string
  petName: string
  addressName: string
  persona: string
  mood: string
  intimacy: number
  history: unknown
  /** 当前这只猫记得的事（相关的一小撮，不是全部）——Mem0 式检索后注入 */
  memories?: string[]
  /** 主人自己的事实，和猫的记忆分开传，避免张冠李戴 */
  ownerFacts?: string[]
  /** 家里其他猫的事，只作"别人家的事"参考；watching=它正替主人盯着的事 */
  housemates?: { name: string; facts: string[]; watching?: string[] }[]
  /** 这一句是在接另一只猫的话 */
  partner?: { name: string; line: string }
  /** 更早对话的滚动摘要（超出当前上下文窗口的旧轮次压缩） */
  historySummary?: string
}

/** 云端需要的完整上下文（云端没有服务端人格卡，prompt 要客户端自己拼） */
export type CloudPayload = LocalPayload & { systemPrompt: string }

export type GeneratePayload = LocalPayload & { systemPrompt?: string }

import { generateOnDevice } from './device-llm'
import { REPLY_MAX_TOKENS, getContextLimits } from './chat-limits'
import { isOfflineLocked } from './offline-lock'

/**
 * 按当前引擎路由生成。
 *
 * 默认版（engine=local-device，没配 Key）**只走本机**：
 *   端侧模型 → H5 预览时退到开发机 8788 → 都失败就抛错，由上层用兜底台词。
 * 只有用户自己选了「云端」，或在进阶设置里主动打开"失败转云端"，才可能联网。
 *
 * 这条改动是为了让"默认不连云端"成为代码事实，而不是一句文案。
 */
/**
 * 生成中的在途请求：用户点「停止」时立刻中断（不等 15/20 秒超时）。
 * 端侧模型（NativeLLM）无法中断，由调用方用代数号忽略过期结果。
 */
let activeAbort: AbortController | null = null
export function cancelGenerate(): void {
  try { activeAbort?.abort() } catch { /* 忽略 */ }
  activeAbort = null
}

export async function generate(payload: GeneratePayload, maxTokens = REPLY_MAX_TOKENS, forceEngine?: EngineId, opts?: { onDelta?: (acc: string) => void }): Promise<string> {
  /** 云端 SSE 流式回调：收到的是累计文本；端侧/本地与失败降级不走它 */
  const wantStream = typeof opts?.onDelta === 'function'
  const cfg = loadEngine()
  // 混合模式的"补话"需要无视全局引擎：用户可能选了「秒回」，但这句话值得模型说，
  // 这时上层会显式传 forceEngine='local-device'，不能因为全局是 preset 就抛错。
  const engine: EngineId = forceEngine || cfg.engine

  if (engine === 'preset') throw new Error('preset engine')
  // 「完全不联网」开着时：云端（含强制云端、失败转云端）一律不发请求
  const locked = isOfflineLocked()
  if (locked && engine === 'cloud') throw new Error('offline-lock')

  const tryLocalServer = async (): Promise<string> => {
    if (!isH5()) throw new Error('local engine only available in H5 preview')
    const controller = new AbortController()
    activeAbort = controller
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      const resp = await fetch('http://localhost:8788/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userText: payload.userText,
          petName: payload.petName,
          addressName: payload.addressName,
          persona: payload.persona,
          mood: payload.mood,
          intimacy: payload.intimacy,
          history: payload.history,
          memories: payload.memories || [],
          ownerFacts: payload.ownerFacts || [],
          housemates: payload.housemates || [],
          partner: payload.partner || null,
          summary: payload.historySummary || ''
        }),
        signal: controller.signal
      })
      if (!resp.ok) throw new Error('local HTTP ' + resp.status)
      const data = await resp.json()
      const text = data && typeof data.text === 'string' ? data.text : ''
      if (!text) throw new Error('local empty')
      return text
    } finally {
      clearTimeout(timer)
      if (activeAbort === controller) activeAbort = null
    }
  }

  // ① 端侧模型：失败只在 H5 预览里退到开发机，绝不因此联网
  if (engine === 'local-device' || engine === 'local') {
    if (engine === 'local-device') {
      try {
        if (!payload.systemPrompt) throw new Error('device needs system prompt')
        return await generateOnDevice({
          systemPrompt: payload.systemPrompt,
          userText: payload.userText,
          // 端侧别放开了生成：模拟器上 20 个字要 100 秒，真机也要十几秒。
          // 猫台词本来就是一句话，60 tokens 足够，等得久比说得短更伤体验。
          maxTokens: Math.min(maxTokens, 200)
        })
      } catch (e) {
        console.warn('[engine] 端侧模型不可用，尝试本机服务', e)
      }
    }
    try {
      return await tryLocalServer()
    } catch (e) {
      console.warn('[engine] 本机服务不可用', e)
      // 用户没主动允许转云端（或离线锁开着），就在这里停下 —— 交给上层用兜底台词
      if (locked || !cfg.allowCloudFallback || !cfg.apiKey) throw e
    }
  }

  // ② 云端：只有显式选择 / 显式允许时才会走到这里
  if (!cfg.apiKey) throw new Error('no api key')
  if (!payload.systemPrompt) throw new Error('cloud needs system prompt')
  const controller = new AbortController()
  activeAbort = controller
  const timer = setTimeout(() => controller.abort(), 20000)
  try {
    const base = cfg.cloudBase.replace(/\/$/, '')
    const lim = getContextLimits()
    const sysPrompt = payload.systemPrompt
    const userNow = String(payload.userText || '')
    // 多轮历史：条数 / 总字数已在 buildHistory() 按当前上下文档位裁好；这里按单轮上限兜底截断
    const buildMessages = (hist: any[]) => [
      { role: 'system', content: sysPrompt },
      ...(Array.isArray(hist) ? hist.flatMap((h: any) => [
        { role: 'user', content: String(h.user || '').slice(0, lim.userChars) },
        {
          role: 'assistant',
          // 别的猫说的话要标上名字，否则模型会当成"我自己说过的"
          content: ((h.catName && h.catName !== payload.petName ? '（' + h.catName + '）' : '') +
            String(h.cat || '')).slice(0, lim.catChars)
        }
      ]).filter((m: any) => m.content) : []),
      { role: 'user', content: userNow }
    ]
    let hist: any[] = Array.isArray(payload.history) ? payload.history.slice() : []
    for (let attempt = 0; attempt < 2; attempt++) {
      const resp = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + cfg.apiKey
        },
        body: JSON.stringify({
          model: cfg.model,
          // 标准多轮结构：user/assistant 顺序；历史只在这里带一次（systemPrompt 不再重复塞）
          messages: buildMessages(hist),
          max_tokens: Math.min(maxTokens, REPLY_MAX_TOKENS),
          temperature: 0.85,
          ...(wantStream ? { stream: true } : {})
        }),
        signal: controller.signal
      })
      if (resp.ok) {
        const ct = (resp.headers && typeof resp.headers.get === 'function' && resp.headers.get('content-type')) || ''
        // 流式（SSE）：逐段解析 data: {...choices[0].delta.content}，累计完整文本并回调 onDelta
        if (wantStream && /event-stream/i.test(ct) && resp.body && typeof resp.body.getReader === 'function') {
          const reader = resp.body.getReader()
          const decoder = new TextDecoder()
          let buf = '', acc = '', sawDone = false
          const eatLine = (rawLine: string) => {
            const line = rawLine.replace(/\r$/, '').trim()
            if (!line || line.startsWith(':') || !line.startsWith('data:')) return
            const dataStr = line.slice(5).trim()
            if (dataStr === '[DONE]') { sawDone = true; return }
            try {
              const j = JSON.parse(dataStr)
              const ch = j && j.choices && j.choices[0]
              const delta = ch && ch.delta ? ch.delta.content : (ch && ch.message ? ch.message.content : '')
              if (typeof delta === 'string' && delta) {
                acc += delta
                if (opts && opts.onDelta) opts.onDelta(acc)
              }
            } catch { /* 单行坏数据跳过，不中断整段流 */ }
          }
          try {
            while (!sawDone) {
              const r = await reader.read()
              if (r.done) break
              buf += decoder.decode(r.value, { stream: true })
              let idx = -1
              while ((idx = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, idx)
                buf = buf.slice(idx + 1)
                eatLine(line)
                if (sawDone) break
              }
            }
            if (buf.trim()) eatLine(buf)
          } finally {
            try { reader.releaseLock() } catch { /* 忽略 */ }
          }
          if (!acc) throw new Error('cloud empty')
          return acc
        }
        const data = await resp.json()
        const text = data && data.choices && data.choices[0]
          ? data.choices[0].message?.content || ''
          : ''
        if (!text) throw new Error('cloud empty')
        return String(text)
      }
      // 上下文超窗（不同服务商 400/413/422，code=context_length_exceeded 等）：
      // 第一次自动丢掉最旧一半历史重试一次，避免深聊档在小窗口模型上直接报错。
      let errTxt = ''
      try { errTxt = await resp.text() } catch { /* 忽略 */ }
      const overflow = (resp.status === 400 || resp.status === 413 || resp.status === 422) &&
        /context_length_exceeded|maximum context length|too many tokens|context window|reduce the length|prompt is too long|input length|max_tokens/i.test(errTxt)
      if (attempt === 0 && overflow && hist.length > 2) {
        console.warn('[engine] 云端上下文超限，丢一半历史重试', hist.length)
        hist = hist.slice(Math.ceil(hist.length / 2))
        continue
      }
      throw new Error('cloud HTTP ' + resp.status)
    }
    throw new Error('cloud HTTP retry exhausted')
  } finally {
    clearTimeout(timer)
    if (activeAbort === controller) activeAbort = null
  }
}
