/**
 * tts.ts —— 声音的出口。
 *
 * 为什么不用浏览器 SpeechSynthesis：
 *   系统音色韵律平、字间等距、句尾一律降调，是"导航播报"的底子，
 *   调 pitch/rate 救不回来。用户原话："AI 味太浓烈，听着反感"。
 *
 * 这里走本地/云端的 tts-server（微软 Edge 神经网络音色 + prosody 塑形），
 * 音色表在服务端定义，前端也留一份只用于渲染 UI，避免没网时列表空白。
 *
 * 失败一律静默返回 null，由 voice.ts 决定要不要回落到系统语音。
 * 声音是加分项，绝不能因为它让界面卡住或报错。
 */

export type VoiceGender = 'male' | 'female'

export interface VoiceDef {
  id: string
  name: string
  gender: VoiceGender
  desc: string
}

/** 与服务端 tts-server.js 的 VOICES 保持一致 */
export const VOICES: VoiceDef[] = [
  { id: 'v_cold_queen', name: '高冷女神', gender: 'female', desc: '冷、慢、尾音微拖' },
  { id: 'v_warm_sister', name: '温柔姐姐', gender: 'female', desc: '软、近、不端着' },
  { id: 'v_lively_girl', name: '活泼少女', gender: 'female', desc: '轻快、句尾上扬' },
  { id: 'v_little_girl', name: '小女孩', gender: 'female', desc: '轻、亮、有点怯' },
  { id: 'v_boy', name: '小男孩', gender: 'male', desc: '短促、皮、句子不拖' },
  { id: 'v_young_man', name: '少年音', gender: 'male', desc: '干净、直、不装' },
  { id: 'v_grumpy_old', name: '脾气大爷', gender: 'male', desc: '低、糙、带鼻音' },
  { id: 'v_narrator', name: '稳当男声', gender: 'male', desc: '沉、稳、像旁白' }
]

export const DEFAULT_VOICE_ID = 'v_cold_queen'

/** 人格 → 默认音色。换了猫，声音跟着换，用户才"看得见"变化 */
const PERSONA_VOICE: Record<string, string> = {
  p001: 'v_cold_queen',   // 毒舌
  p002: 'v_lively_girl',  // 戏精
  p003: 'v_lively_girl',  // 傲娇
  p004: 'v_warm_sister',  // 温柔
  p005: 'v_little_girl',  // 社恐
  p006: 'v_narrator',     // 霸总
  p007: 'v_young_man',    // 碎碎念
  p008: 'v_warm_sister'   // 诗人
}

const KEY_VOICE_ID = 'cat_voice_id_v1'
const KEY_BASE = 'cat_tts_base_v1'

/** 服务地址：H5 走本机 8789；真机要在设置里换成局域网/公网地址 */
const DEFAULT_BASE = 'http://localhost:8789'

function ls(): any {
  try {
    return (globalThis as any).localStorage || null
  } catch {
    return null
  }
}

import { isH5 } from './platform'

export function ttsBase(): string {
  try {
    const v = ls()?.getItem(KEY_BASE)
    if (v) return String(v).replace(/\/+$/, '')
  } catch { /* 隐私模式忽略 */ }
  return DEFAULT_BASE
}

/** 用户是否配置过自己的 TTS 服务地址（没配时默认 localhost:8789 只在桌面预览有意义） */
export function hasCustomTtsBase(): boolean {
  try { return !!ls()?.getItem(KEY_BASE) } catch { return false }
}

export function setTtsBase(url: string) {
  try {
    const v = String(url || '').trim().replace(/\/+$/, '')
    if (v) ls()?.setItem(KEY_BASE, v)
    else ls()?.removeItem(KEY_BASE)
  } catch { /* 忽略 */ }
  resetHealth()
}

/** 当前音色：用户选过就用用户的，否则跟人格走 */
export function getVoiceId(personaId?: string): string {
  try {
    const v = ls()?.getItem(KEY_VOICE_ID)
    if (v && VOICES.some(x => x.id === v)) return v
  } catch { /* 忽略 */ }
  if (personaId && PERSONA_VOICE[personaId]) return PERSONA_VOICE[personaId]
  return DEFAULT_VOICE_ID
}

export function voiceForPersona(personaId: string): string {
  return PERSONA_VOICE[personaId] || DEFAULT_VOICE_ID
}

export function setVoiceId(id: string) {
  if (!VOICES.some(v => v.id === id)) return
  try { ls()?.setItem(KEY_VOICE_ID, id) } catch { /* 忽略 */ }
}

export function voiceName(id: string): string {
  return VOICES.find(v => v.id === id)?.name || '默认'
}

/* ================= 可用性探测 ================= */

let healthOk: boolean | null = null
let healthAt = 0

export function resetHealth() {
  healthOk = null
  healthAt = 0
}

/** 服务在不在（结果缓存 60s，避免每次说话都打一次） */
export async function ttsReady(): Promise<boolean> {
  if (healthOk !== null && Date.now() - healthAt < 60000) return healthOk
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 2500)
    const r = await fetch(ttsBase() + '/health', { signal: ctl.signal })
    clearTimeout(timer)
    healthOk = r.ok
  } catch {
    healthOk = false
  }
  healthAt = Date.now()
  return healthOk
}

/* ================= 合成 ================= */

/** 合成一句，返回可直接播放的 URL；失败返回 null（调用方自己兜底） */
export async function synthesize(text: string, voiceId: string): Promise<string | null> {
  if (!text) return null

  if (isH5()) {
    try {
      const ctl = new AbortController()
      const timer = setTimeout(() => ctl.abort(), 8000)
      const r = await fetch(ttsBase() + '/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice: voiceId }),
        signal: ctl.signal
      })
      clearTimeout(timer)
      if (!r.ok) return null
      const blob = await r.blob()
      if (!blob.size) return null
      return URL.createObjectURL(blob)
    } catch {
      return null
    }
  }

  // App 端 uni.downloadFile 只能 GET
  return new Promise<string | null>(resolve => {
    try {
      const url = ttsBase() + '/tts?voice=' + encodeURIComponent(voiceId) +
        '&text=' + encodeURIComponent(text)
      uni.downloadFile({
        url,
        success: (res: any) => resolve(res.statusCode === 200 ? res.tempFilePath : null),
        fail: () => resolve(null)
      })
    } catch {
      resolve(null)
    }
  })
}

/* ================= 播放 ================= */

let player: any = null
let playingUrl = ''

function releaseUrl(url: string) {
  if (url && url.indexOf('blob:') === 0) {
    try { URL.revokeObjectURL(url) } catch { /* 忽略 */ }
  }
}

/** 合成出来但没用上（被更新的一句顶掉）时要手动还回去 */
export function revokeUrl(url: string) {
  releaseUrl(url)
}

/** 停掉当前这句，并把 blob URL 回收（不回收会一直占内存） */
export function stopPlay() {
  if (player) {
    try { player.pause() } catch { /* 已停 */ }
    try { if (isH5()) player.src = '' } catch { /* 忽略 */ }
    try { if (!isH5() && player.destroy) player.destroy() } catch { /* 忽略 */ }
    player = null
  }
  releaseUrl(playingUrl)
  playingUrl = ''
}

/** 播一段音频，resolve 于播放结束/失败；不会抛错 */
export function playUrl(url: string): Promise<void> {
  stopPlay()
  playingUrl = url

  return new Promise<void>(resolve => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      player = null
      releaseUrl(url)
      if (playingUrl === url) playingUrl = ''
      resolve()
    }

    if (isH5()) {
      try {
        const a = new Audio(url)
        player = a
        a.onended = finish
        a.onerror = finish
        const p = a.play()
        if (p && typeof p.catch === 'function') p.catch(finish)
      } catch {
        finish()
      }
      return
    }

    try {
      const ctx = uni.createInnerAudioContext()
      player = ctx
      ctx.src = url
      ctx.onEnded(finish)
      ctx.onError(finish)
      ctx.onStop(finish)
      ctx.play()
    } catch {
      finish()
    }
  })
}

/** 浏览器要求先有一次用户手势才允许出声；页面首次点击时调一下 */
let unlocked = false
export function unlockAudio() {
  if (!isH5() || unlocked) return
  unlocked = true
  try {
    const a = new Audio('data:audio/mpeg;base64,//uQxAAAAAAAAAAAAAAAAAAAAAAA')
    const p = a.play()
    if (p && typeof p.catch === 'function') p.catch(() => { /* 无所谓 */ })
    setTimeout(() => { try { a.pause() } catch { /* 忽略 */ } }, 60)
  } catch { /* 忽略 */ }
}
