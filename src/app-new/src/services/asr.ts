import { t } from '../locale'

/**
 * 语音识别：只做一件事 —— 把「按住说了什么」变成一行文字。
 *
 * 走原生 SpeechRecognizer（壳里的 NativeAsr），原因见 MainActivity.AsrBridge：
 * 页面在 http://app.local 上不是安全上下文，WebView 既没有 getUserMedia，
 * 也没有 webkitSpeechRecognition，H5 侧无路可走。
 *
 * 识别的文字回到页面后，和打字发送走同一条 respond()：
 * 一样进待办识别、进记忆、进模型。语音不再是二等公民。
 *
 * 没有原生壳（浏览器预览）或设备没有识别服务时，available() 为 false，
 * 调用方应该直接提示用户打字，而不是发一条假的语音条。
 */

type Handlers = {
  /** 识别器真的连上了（onReadyForSpeech）。空壳服务永远不回调这个 */
  ready?: () => void
  partial?: (text: string) => void
  final?: (text: string) => void
  error?: (code: string) => void
}

let current: Handlers = {}

function bridge(): any {
  return (globalThis as any).NativeAsr
}

/**
 * 这台手机的系统识别服务是不是空壳（记住 7 天，过期再试一次）。
 *
 * 实测华为 DCO-AL00（HarmonyOS）：系统里唯一的 RecognitionService 是
 * com.huawei.vassistant 的 FakeRecognitionService —— available() 返回 true，
 * 第一次 startListening 被接受后永远不回调（没 ready、没结果、没错误），
 * 再按就全是 busy（「它还在听上一句」）。对这种机器不能让用户一直按住等。
 */
const DEAD_KEY = 'cat_asr_dead_v1'
const DEAD_TTL = 7 * 86400000
export function asrMarkDead(): void {
  try { localStorage.setItem(DEAD_KEY, String(Date.now())) } catch { /* 忽略 */ }
}
export function asrIsDead(): boolean {
  try {
    const at = Number(localStorage.getItem(DEAD_KEY) || 0)
    return !!at && Date.now() - at < DEAD_TTL
  } catch { return false }
}

/** 这台设备/这个壳能不能听写 */
export function asrAvailable(): boolean {
  try {
    const b = bridge()
    return !!b && typeof b.available === 'function' && !!b.available()
  } catch {
    return false
  }
}

function bindGlobals() {
  const g = globalThis as any
  g.__asrReady = () => current.ready?.()
  g.__asrPartial = (t: string) => current.partial?.(String(t || ''))
  g.__asrFinal = (t: string) => current.final?.(String(t || ''))
  g.__asrError = (e: string) => current.error?.(String(e || 'unknown'))
}

/** 开始听。返回 false 表示这台设备根本起不了识别 */
export function startAsr(h: Handlers): boolean {
  current = h
  bindGlobals()
  const b = bridge()
  if (!b || typeof b.start !== 'function') return false
  try {
    b.start()
    return true
  } catch {
    return false
  }
}

/** 松手：不再收音频，等识别器把最后一句吐出来 */
export function stopAsr() {
  try { bridge()?.stop?.() } catch { /* 忽略 */ }
}

/** 收回这次识别（按得太短、手指划走） */
export function cancelAsr() {
  current = {}
  try { bridge()?.cancel?.() } catch { /* 忽略 */ }
}

/** 错误码 → 给用户看的一句话。不出现"错误码"三个字。 */
export function asrErrorText(code: string): string {
  // nocallback = 起听 2.5 秒连 ready 都没有（空壳服务）；与"本来就没服务"同一句提示
  if (code === 'noservice' || code === 'startfail' || code === 'nocallback') return t('asr.e01')
  if (code === 'perm') return t('asr.e02')
  // toast.t045 是「已记下 · 召唤时会按这个来」（记忆保存那句），原来错挂在这——
  // 没听清时弹出"已记下"驴唇不对马嘴。改用真正的"没听清，再说一次"
  if (code === 'nomatch' || code === 'timeout') return t('toast.t065')
  if (code === 'network') return t('asr.e04')
  if (code === 'busy') return t('asr.e05')
  return t('asr.e06')
}
