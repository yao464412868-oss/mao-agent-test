/**
 * 让它「说」出来。
 *
 * 桥的本质是「说」与「听」，不是打字 —— 所以输出端（它说给你听）先做，
 * 输入端（你说给它听 / ASR）成本高，放后面。
 *
 * 声源优先级：
 *   1. tts-server（微软神经网络音色 + prosody 塑形）—— 主路径
 *   2. 浏览器 SpeechSynthesis —— 只在服务连不上时兜底，且只在用户已开朗读时
 *   3. 都没有 → 静默，绝不影响气泡出现
 *
 * 为什么换掉系统语音：韵律平、字间等距、句尾一律降调，用户实测
 * "AI 味太浓烈，听着反感"。调 pitch/rate 救不回来，只能换声源。
 */

import { loadPersonaId } from '../domain/persona'
import { synthesize, getVoiceId, playUrl, stopPlay, revokeUrl, ttsReady, hasCustomTtsBase } from './tts'
import { hasNativeVoice, nativeSpeak, nativeStop, nativeVoiceState } from './native-voice'
import { currentLocale } from '../locale'
const VOICE_KEY = 'cat_voice_v1'

/**
 * 系统朗读（TextToSpeech）没有微软那套音色，只能靠 rate/pitch 拉开差距。
 * 这是"能用"和"像个人在念"的区别：同一句话，0.8 的音高和 1.25 的音高
 * 听起来是两只完全不同的猫。
 */
const NATIVE_STYLE: Record<string, { rate: number; pitch: number }> = {
  v_cold_queen: { rate: 0.92, pitch: 0.94 },
  v_warm_sister: { rate: 0.96, pitch: 1.06 },
  v_lively_girl: { rate: 1.06, pitch: 1.16 },
  v_little_girl: { rate: 1.0, pitch: 1.26 },
  v_boy: { rate: 1.08, pitch: 1.1 },
  v_young_man: { rate: 1.04, pitch: 0.96 },
  v_grumpy_old: { rate: 0.86, pitch: 0.8 },
  v_narrator: { rate: 0.94, pitch: 0.9 }
}

function nativeStyleOf(voiceId: string) {
  const st = NATIVE_STYLE[voiceId] || NATIVE_STYLE.v_warm_sister
  return { ...st, lang: currentLocale() === 'zh-Hant' ? 'zh-TW' : 'zh-CN' }
}

import { isH5 } from './platform'

function store(): any {
  try {
    return (globalThis as any).localStorage || null
  } catch {
    return null
  }
}

/**
 * 默认**关着**：真机 APK 没有内置朗读引擎（也没接外部 TTS 服务），默认开着只会让人点一下才发现念不了。
 * 开着时也只是「允许点播」，不会自动开口；桌面预览接了 TTS 服务或真机有系统语音后在设置里打开即可。
 */
export function isVoiceOn(): boolean {
  const raw = store()?.getItem(VOICE_KEY)
  return raw == null ? false : raw === 'true'
}

/** 没配自定义 TTS 地址、又有系统朗读桥（真机壳）时，不必去打 localhost:8789（必失败、只刷控制台报错） */
function ttsServerWanted(): boolean {
  try { return hasCustomTtsBase() || !hasNativeVoice() } catch { return true }
}

export function setVoiceOn(on: boolean) {
  try { store()?.setItem(VOICE_KEY, String(on)) } catch { /* 隐私模式忽略 */ }
  if (!on) stopSpeak()
}

/** 把气泡文本洗成能念的话：去掉「」引号、表情、多余空白 */
function cleanForSpeech(s: string): string {
  return String(s || '')
    .replace(/^[「『（(]+/, '')
    .replace(/[」』）)]+$/, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/[~～]{2,}/g, '，')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
}

/* ================= 系统语音兜底 ================= */

function pickSystemVoice(synth: any): any {
  try {
    const list: any[] = synth.getVoices ? synth.getVoices() : []
    if (!list || !list.length) return null
    const zh = list.filter(v => /^zh|cmn|Chinese|中文/i.test(String(v.lang) + ' ' + String(v.name)))
    if (!zh.length) return null
    // 兜底时偏好稍低、稍慢的音色，比"导航女声"少一点机械感
    return zh.find(v => /Yunxi|Yunjian|Kangkang|Male|男/i.test(v.name)) || zh[0]
  } catch {
    return null
  }
}

function speakSystem(clean: string): Promise<void> {
  if (!isH5() || !canSpeakSystem()) return Promise.resolve()
  const synth = (globalThis as any).speechSynthesis
  if (!synth || typeof (globalThis as any).SpeechSynthesisUtterance !== 'function') return Promise.resolve()
  return new Promise<void>(resolve => {
    let settled = false
    const finish = () => { if (!settled) { settled = true; resolve() } }
    try {
      const u = new (globalThis as any).SpeechSynthesisUtterance(clean)
      const v = pickSystemVoice(synth)
      if (v) u.voice = v
      u.lang = (v && v.lang) || 'zh-CN'
      u.rate = 1.0
      u.pitch = 1.05
      u.volume = 0.95
      u.onend = finish
      u.onerror = finish
      // 有些环境不触发 onend，兜个底，别让波形一直转
      setTimeout(finish, 10000)
      synth.speak(u)
    } catch {
      finish()
    }
  })
}

/* ================= 对外：念一句 ================= */

/**
 * 用递增序号做竞态保护：连着说两句时，前一句的合成结果回来就丢掉，
 * 否则会出现"先听到上一句、再听到这一句"的错位。
 */
let speakSeq = 0

export async function speakLine(text: string, personaId?: string) {
  if (!isVoiceOn()) return
  const clean = cleanForSpeech(text)
  if (!clean) return

  stopSpeak()               // 先停旧的（内部会推序号），再取自己的号
  const my = ++speakSeq
  const pid = personaId || loadPersonaId()

  try {
    if (ttsServerWanted() && await ttsReady()) {
      if (my !== speakSeq) return
      const url = await synthesize(clean, getVoiceId(pid))
      if (my !== speakSeq) { if (url) revokeUrl(url); return }
      if (url) { playUrl(url); return }
    }
  } catch {
    /* 走兜底 */
  }

  if (my !== speakSeq) return
  if (hasNativeVoice() && nativeVoiceState() !== 'noengine') {
    const r = await nativeSpeak(clean, nativeStyleOf(getVoiceId(pid)))
    if (r === 'ok' || my !== speakSeq) return
  }

  if (my !== speakSeq) return
  speakSystem(clean)
}

/**
 * 按需播放：用户点了一下气泡才念，播完 resolve。
 *
 * 和 speakLine 的区别——这个是「点播」，由手势触发，UI 要靠它返回的 Promise
 * 知道什么时候把波形停掉。speakLine 保留给设置页等主动朗读的场景。
 */
export type SpeakResult = 'ok' | 'muted' | 'empty' | 'unavailable'

/**
 * 点气泡朗读。
 *
 * personaId 由调用方传入"这条消息是哪只猫说的"——群聊里黑豆和汤圆各有各的音色，
 * 传空才回落到全局人格。不传的话切猫之后会出现"用汤圆的嗓子念黑豆的话"。
 */
export async function speakOnDemand(text: string, personaId?: string): Promise<SpeakResult> {
  // 关掉朗读时，即便点了也不该弹"没有引擎"—— 那是用户自己的选择，不是故障
  if (!isVoiceOn()) return 'muted'
  const clean = cleanForSpeech(text)
  if (!clean) return 'empty'

  stopSpeak()
  const my = ++speakSeq
  const voiceId = getVoiceId(personaId || loadPersonaId())

  try {
    if (ttsServerWanted() && await ttsReady()) {
      if (my !== speakSeq) return 'muted'
      const url = await synthesize(clean, voiceId)
      if (my !== speakSeq) { if (url) revokeUrl(url); return 'muted' }
      if (url) { await playUrl(url); return 'ok' }
    }
  } catch {
    /* 走兜底 */
  }

  if (my !== speakSeq) return 'muted'
  // 系统朗读优先于"浏览器语音"：WebView 里后者根本不存在，而前者一定有引擎
  if (hasNativeVoice()) {
    const r = await nativeSpeak(clean, nativeStyleOf(voiceId))
    if (r === 'ok') return 'ok'
    if (my !== speakSeq) return 'muted'
  }

  if (my !== speakSeq) return 'muted'
  // 浏览器 SpeechSynthesis 只有桌面预览才有；没有就如实返回 false，
  // 由页面提示"这台设备没有朗读引擎"，而不是让用户对着无声的波形猜
  if (canSpeakSystem()) { await speakSystem(clean); return 'ok' }
  return 'unavailable'
}

/** 浏览器语音是否真的存在（WebView 里是 undefined） */
export function canSpeakSystem(): boolean {
  return typeof (globalThis as any).speechSynthesis !== 'undefined'
    && typeof (globalThis as any).SpeechSynthesisUtterance === 'function'
}

/** 试听：不管开关状态，用户点了就要响 */
export async function previewVoice(text: string, voiceId: string): Promise<boolean> {
  speakSeq++
  stopSpeak()
  const clean = cleanForSpeech(text)
  try {
    if (ttsServerWanted() && await ttsReady()) {
      const url = await synthesize(clean, voiceId)
      if (url) { playUrl(url); return true }
    }
  } catch {
    /* 落到系统朗读 */
  }
  // 没连 tts-server 也要能试听：用系统朗读带 rate/pitch，用户至少听得出音色差别
  if (hasNativeVoice() && nativeVoiceState() !== 'noengine') {
    const r = await nativeSpeak(clean, nativeStyleOf(voiceId))
    return r === 'ok'
  }
  return false
}

/** 离开页面 / 切段时必须停，否则声音会在别的页面继续 */
export function stopSpeak() {
  speakSeq++
  stopPlay()
  nativeStop()
  nativeStop()
  if (!isH5()) return
  try {
    const synth = (globalThis as any).speechSynthesis
    if (synth && synth.cancel) synth.cancel()
  } catch {
    /* 忽略 */
  }
}
