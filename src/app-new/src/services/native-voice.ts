/**
 * native-voice.ts —— 系统朗读（Android TextToSpeech）的 JS 侧封装
 *
 * 为什么需要：Android WebView 里没有 window.speechSynthesis（实测是 undefined），
 * 而 tts-server 是可选件（用户要自己在设置里填地址）。
 * 两者都缺的时候，「点气泡念一句」就彻底没声 —— 这正是之前的状态。
 *
 * 壳里由 VoiceBridge.java 挂出 window.NativeVoice：
 *   state()                          → 'ready' | 'init' | 'noengine'
 *   speak(text, rate, pitch, lang)   → 'ok' | 'init' | 'noengine' | 'nolanguage' | 'error'
 *   stop()                           → 'ok'
 *   info()                           → 调试串
 *
 * 播完的通知走 window.__nativeVoiceDone('done'|'error'|'noengine'|'nolanguage')，
 * 因为 Java 侧的 UtteranceProgressListener 是异步回调，拿不到返回值。
 */

export type NativeVoiceState = 'ready' | 'init' | 'noengine' | 'absent'
export type NativeSpeakResult =
  | 'ok' | 'init' | 'noengine' | 'nolanguage' | 'error' | 'absent'

function bridge(): any {
  const b = globalThis.NativeVoice
  return b && typeof b.speak === 'function' ? b : null
}

export function hasNativeVoice(): boolean {
  return !!bridge()
}

export function nativeVoiceState(): NativeVoiceState {
  const b = bridge()
  if (!b) return 'absent'
  try {
    const s = String(b.state() || '')
    if (s === 'ready' || s === 'init' || s === 'noengine') return s
  } catch {
    /* 桥异常当成不可用 */
  }
  return 'absent'
}

/** 引擎刚初始化时给一次重试机会：安卓首次创建 TextToSpeech 要几百毫秒 */
function waitReady(timeout = 2500): Promise<NativeVoiceState> {
  return new Promise(resolve => {
    const t0 = Date.now()
    const tick = () => {
      const s = nativeVoiceState()
      if (s !== 'init' || Date.now() - t0 > timeout) resolve(s)
      else setTimeout(tick, 180)
    }
    tick()
  })
}

let pendingDone: ((what: string) => void) | null = null

/** 由 Java 侧回调；页面里只挂一次 */
function ensureHook() {
  const w = globalThis as any
  if (w.__nativeVoiceDone && w.__nativeVoiceDone.__ours) return
  const fn = (what: string) => {
    const done = pendingDone
    pendingDone = null
    if (done) done(String(what || 'done'))
  }
  ;(fn as any).__ours = true
  w.__nativeVoiceDone = fn
}

export function nativeStop() {
  const b = bridge()
  if (!b) return
  pendingDone = null
  try { b.stop() } catch { /* 忽略 */ }
}

/**
 * 念一句，resolve 时表示「这一句已经念完/已经失败」——UI 靠它收波形。
 *
 * 注意：'init'（引擎还在初始化）不算失败，这里会等它就绪再重试一次，
 * 否则用户第一次点永远听不到声，会以为功能坏了。
 */
export function nativeSpeak(
  text: string,
  opts: { rate?: number; pitch?: number; lang?: string } = {}
): Promise<NativeSpeakResult> {
  const b = bridge()
  if (!b) return Promise.resolve('absent')
  ensureHook()

  const lang = opts.lang || 'zh-CN'
  const rate = opts.rate ?? 1
  const pitch = opts.pitch ?? 1

  return new Promise<NativeSpeakResult>(resolve => {
    let settled = false
    const finish = (r: NativeSpeakResult) => {
      if (settled) return
      settled = true
      pendingDone = null
      resolve(r)
    }

    const attempt = (retryLeft: number) => {
      let r = 'error'
      try {
        r = String(b.speak(text, rate, pitch, lang) || 'error')
      } catch {
        r = 'error'
      }
      if (r === 'ok') {
        // 等 Java 那边的 onDone；万一回调丢了，按字数估个上限兜底
        pendingDone = (what) => finish(what === 'done' ? 'ok' : (what as any))
        const guard = Math.min(20000, 1200 + text.length * 220)
        setTimeout(() => finish('ok'), guard)
        return
      }
      if (r === 'init' && retryLeft > 0) {
        waitReady().then(s => {
          if (s === 'ready') attempt(retryLeft - 1)
          else finish(s === 'noengine' ? 'noengine' : 'init')
        })
        return
      }
      finish(r as NativeSpeakResult)
    }

    attempt(1)
  })
}

/** 调试：把引擎状态打出来（设置页/日志用） */
export function nativeVoiceInfo(): string {
  const b = bridge()
  if (!b) return 'absent'
  try { return String(b.info() || '') } catch { return 'error' }
}
