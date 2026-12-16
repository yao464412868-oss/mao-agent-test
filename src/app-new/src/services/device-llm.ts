/**
 * device-llm.ts —— 端侧本地模型桥接层（本地优先，云端兜底）
 *
 * 现状（2026-12-04）：模型**内置在安装包**里（APK 的 assets/models/*.gguf），
 * 用户装好就自带。首次启动由原生侧 prepare() 解到 App 私有目录，之后永久离线。
 * 推理走 llama.cpp（libmaollm.so），桥接是 window.NativeLLM，不是 UTS 插件
 * —— App 是 WebView 壳，没有 5+ 运行时，requireNativePlugin 恒为 null。
 *
 * 本文件负责：
 *   1) 模型状态机：not_downloaded → preparing → ready → loading → loaded / error
 *   2) 内置模型落盘：prepareBundledModel()，全局单例，多个页面共用一次拷贝
 *   3) 兼容旧路：downloadModel() 留给"以后要上架、改成分发小包"的场景
 *   4) 设备能力判定：内存 / 系统版本不够时直接判为不支持，让上层切云端
 */

export type DeviceModelState =
  | 'not_downloaded'
  | 'downloading'
  /** 内置模型正在从 APK 拷到私有目录（首次启动，约 1GB） */
  | 'preparing'
  | 'ready'
  | 'loading'
  | 'loaded'
  | 'unsupported'
  | 'error'

export type DeviceModelInfo = {
  state: DeviceModelState
  /** 本地沙盒路径，ready/loaded 时有值 */
  path?: string
  /** 下载进度 0-100 */
  progress?: number
  /** 设备不支持的具体原因 */
  reason?: string
  /** 上次错误 */
  error?: string
}

/** 推荐模型：项目里已有 qwen2.5-1.5b-q4.gguf（1.04GB），端侧用这个 */
export const DEVICE_MODEL = {
  name: 'Qwen2.5-1.5B-Q4',
  filename: 'qwen2.5-1.5b-q4.gguf',
  /** 改成你自己的模型托管地址；必须支持 Range 断点续传 */
  url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
  sizeMB: 1040,
  contextSize: 2048,
  threads: 4
} as const

const STATE_KEY = 'cat_device_llm_v1'
const PLUGIN_ID = 'DeviceLLM'

function ls(): any {
  try { return (globalThis as any).localStorage || null } catch { return null }
}

function readState(): DeviceModelInfo {
  const s = ls()
  let raw: string | null = null
  try { raw = s ? s.getItem(STATE_KEY) : null } catch { /* 隐私模式 */ }
  if (!raw) return { state: 'not_downloaded' }
  try { return JSON.parse(raw) as DeviceModelInfo } catch { return { state: 'not_downloaded' } }
}

function writeState(info: DeviceModelInfo): void {
  const s = ls()
  try { if (s) s.setItem(STATE_KEY, JSON.stringify(info)) } catch { /* 隐私模式 */ }
}

export function getDeviceModelState(): DeviceModelInfo { return readState() }

/**
 * 设备能力判定：端侧推理对内存和系统版本有硬要求。
 * 返回 null 表示支持，否则返回不支持原因。
 */
export function checkDeviceSupport(): string | null {
  try {
    const info: any = (uni as any).getDeviceInfo ? (uni as any).getDeviceInfo() : {}
    const sys = String(info.system || info.platform || '').toLowerCase()
    const memMB = typeof info.memorySize === 'number' ? info.memorySize / 1024 / 1024 : 0
    const androidVer = parseInt(String(info.systemVersion || info.osVersion || '0'), 10)

    if (sys.includes('android')) {
      if (androidVer > 0 && androidVer < 7) return 'Android 需要 7.0 以上'
      if (memMB > 0 && memMB < 3500) return '内存不足 4GB，端侧模型跑不动'
    }
    if (sys.includes('ios')) {
      if (androidVer > 0 && androidVer < 15) return 'iOS 需要 15 以上（Metal 推理）'
      if (memMB > 0 && memMB < 3500) return '内存不足 4GB，端侧模型跑不动'
    }
    return null
  } catch {
    // 拿不到设备信息时不擅自判死，交给原生插件加载时报错
    return null
  }
}

/**
 * 原生桥适配：把 WebView 的 window.NativeLLM 包成 Promise 接口。
 *
 * 为什么不是 uni.requireNativePlugin：这个 App 是 WebView 壳，
 * 没有 5+ 运行时，requireNativePlugin 永远返回 null。
 * 原生侧（android-shell/LlamaBridge.java + jni/llama_jni.cpp）用
 * addJavascriptInterface 挂 window.NativeLLM，结果通过 window.__onLLM 回推。
 */

type LlmEvent = {
  type: 'load' | 'done' | 'error' | 'prepare'
  ok?: boolean
  id?: string
  text?: string
  error?: string
  ms?: number
  /** prepare 专用 */
  pct?: number
  mb?: number
  totalMb?: number
  path?: string
}

const pendingChat = new Map<string, { resolve: (s: string) => void; reject: (e: any) => void }>()
let pendingLoad: { resolve: () => void; reject: (e: any) => void } | null = null
let pendingPrepare:
  | { resolve: (p: string) => void; reject: (e: any) => void; onProgress?: (pct: number, mb: number, total: number) => void }
  | null = null
let chatSeq = 0
let hookInstalled = false

function installHook(): void {
  if (hookInstalled) return
  hookInstalled = true
  ;(globalThis as any).__onLLM = (ev: LlmEvent) => {
    if (!ev || typeof ev !== 'object') return
    if (ev.type === 'prepare') {
      const p = pendingPrepare
      if (!p) return
      // 进度事件没有 ok 字段，靠 ok 是否布尔来区分"完成"和"进行中"
      if (typeof ev.ok === 'boolean') {
        pendingPrepare = null
        if (ev.ok) p.resolve(String(ev.path || ''))
        else p.reject(new Error(ev.error || 'prepare failed'))
      } else {
        p.onProgress?.(Number(ev.pct || 0), Number(ev.mb || 0), Number(ev.totalMb || 0))
      }
      return
    }
    if (ev.type === 'load') {
      const p = pendingLoad
      pendingLoad = null
      if (!p) return
      if (ev.ok) p.resolve()
      else p.reject(new Error(ev.error || 'load failed'))
      return
    }
    if (ev.type === 'done' || ev.type === 'error') {
      const id = String(ev.id || '')
      const p = pendingChat.get(id)
      if (!p) return
      pendingChat.delete(id)
      if (ev.type === 'done') p.resolve(String(ev.text || ''))
      else p.reject(new Error(ev.error || 'chat failed'))
    }
  }
}

function bridge(): any {
  const b = (globalThis as any).NativeLLM
  if (!b) return null
  installHook()
  return b
}

/**
 * 当前加载的模型是否属于「默认开思考」的那类（Qwen3 系）。
 * Qwen3 不塞空 think 块的话，maxTokens 60 会全被  thinking 吃掉，
 * 用户看到的只有标签、没有台词（实测 5 条全废）。
 */
let needNoThink = false

/** ChatML：和 llama.cpp 里 apply_chat_template 的结果一致 */
function chatml(systemPrompt: string, userText: string): string {
  const head = '<|im_start|>system\n' + systemPrompt + '<|im_end|>\n'
    + '<|im_start|>user\n' + userText + '<|im_end|>\n'
    + '<|im_start|>assistant\n'
  // 空 think 块 = "已经想完了，直接说"
  return needNoThink ? head + ' thinking\n\n</think>\n\n' : head
}

function getNative(): any {
  const b = bridge()
  if (!b) return null
  return {
    loadModel: (opts: any) => new Promise<any>((resolve, reject) => {
      // 换模型必须换模板：Qwen3 要空 think 前缀，Qwen2.5 不能加（加了会复读）
      needNoThink = /qwen3/i.test(String(opts.path || ''))
      pendingLoad = { resolve: () => resolve({ modelId: 'gguf' }), reject }
      try {
        b.load(String(opts.path || ''), Number(opts.contextSize || 2048), Number(opts.threads || 4))
      } catch (e) { pendingLoad = null; reject(e) }
    }),
    chat: (opts: any) => new Promise<any>((resolve, reject) => {
      const id = 'c' + (++chatSeq)
      pendingChat.set(id, { resolve: (text) => resolve({ text }), reject })
      try {
        b.chat(id, chatml(String(opts.systemPrompt || ''), String(opts.userText || '')),
          Number(opts.maxTokens || 200), Number(opts.temperature || 0.85))
      } catch (e) { pendingChat.delete(id); reject(e) }
    }),
    release: () => { try { b.release() } catch { /* 忽略 */ } }
  }
}

export function hasNativeRuntime(): boolean { return !!bridge() }

/**
 * 找设备上可用的 GGUF。
 * 原生侧返回三种值：'' 没有 / '@asset' 模型在 APK 里但没落盘 / '/data/...' 现成路径。
 */
export function findInstalledModel(): string {
  const b = bridge()
  if (!b || typeof b.findModel !== 'function') return ''
  try { return String(b.findModel() || '') } catch { return '' }
}

/** 内置模型标记：模型跟着 APK 走，但需要先拷到私有目录才能加载 */
export const BUNDLED_MODEL_FLAG = '@asset'

let preparePromise: Promise<string> | null = null

/**
 * 把 APK 里内置的模型拷到 App 私有目录，返回落盘路径。
 *
 * 为什么必须拷：llama.cpp 的 mmap 从文件偏移 0 开始映射，assets 只是 APK(zip) 里的一段，
 * 原地映射会映射到 zip 头而不是模型。拷一次 1GB，之后长期离线，只此一次。
 * 原生侧会先比对大小，已经拷过就直接返回，不会重复拷。
 *
 * 全程只有一份在进行：设置页和对话页可能同时触发，共用一个 Promise。
 * 进度写进状态机，任何页面读 localStorage 都能看到百分比。
 */
export async function prepareBundledModel(
  onProgress?: (pct: number, mb: number, totalMb: number) => void
): Promise<string> {
  if (preparePromise) return preparePromise
  const b = bridge()
  if (!b || typeof b.prepare !== 'function') throw new Error('原生侧不支持内置模型')

  preparePromise = new Promise<string>((resolve, reject) => {
    pendingPrepare = { resolve, reject, onProgress }
    try { b.prepare() } catch (e) { pendingPrepare = null; reject(e) }
  })
  try {
    const path = await preparePromise
    // 拷完就记成就绪：不然只做预热（不加载）时会一直停在 preparing
    writeState({ state: 'ready', path, progress: 100 })
    return path
  } finally {
    preparePromise = null
  }
}

/**
 * 下载模型到 App 沙盒。用 uni.downloadFile + uni.saveFile，
 * 下载进度写进状态机，页面可以显示进度条。
 */
export async function downloadModel(onProgress?: (pct: number) => void): Promise<DeviceModelInfo> {
  const unsupported = checkDeviceSupport()
  if (unsupported) {
    const info: DeviceModelInfo = { state: 'unsupported', reason: unsupported }
    writeState(info)
    return info
  }
  if (!hasNativeRuntime()) {
    // 没有原生插件时下载也没意义，直接标记错误让上层切云端
    const info: DeviceModelInfo = { state: 'error', error: '未安装 DeviceLLM 原生插件' }
    writeState(info)
    return info
  }

  writeState({ state: 'downloading', progress: 0 })
  try {
    const dl = await new Promise<any>((resolve, reject) => {
      const task = (uni as any).downloadFile({
        url: DEVICE_MODEL.url,
        success: resolve,
        fail: reject
      })
      if (task && typeof task.onProgressUpdate === 'function') {
        task.onProgressUpdate((res: any) => {
          const pct = Math.round(res.progress || 0)
          writeState({ state: 'downloading', progress: pct })
          onProgress?.(pct)
        })
      }
    })
    if (!dl || typeof dl.tempFilePath !== 'string') throw new Error('download failed')

    // 存到沙盒，避免临时文件被清理
    const saved: any = await new Promise((resolve, reject) => {
      (uni as any).saveFile({
        tempFilePath: dl.tempFilePath,
        success: resolve,
        fail: reject
      })
    })
    const info: DeviceModelInfo = {
      state: 'ready',
      path: String(saved.savedFilePath || dl.tempFilePath),
      progress: 100
    }
    writeState(info)
    return info
  } catch (e) {
    const info: DeviceModelInfo = { state: 'error', error: String(e) }
    writeState(info)
    return info
  }
}

let modelId: string | null = null
let modelPath = ''

/**
 * 定位可加载的模型文件路径。
 * 先信上次记下的路径；没有或只是内置标记时问原生层（可能返回 '@asset'）。
 */
async function resolveModelPath(opts?: LoadOpts): Promise<string> {
  const st = readState()
  let path = st.path && st.path !== BUNDLED_MODEL_FLAG ? st.path : ''
  if (!path) path = findInstalledModel()

  if (path === BUNDLED_MODEL_FLAG) {
    // 首次启动：内置模型还在 APK 里，拷到私有目录
    writeState({ state: 'preparing', progress: 0, path: BUNDLED_MODEL_FLAG })
    path = await prepareBundledModel((pct, mb, totalMb) => {
      writeState({ state: 'preparing', progress: pct, path: BUNDLED_MODEL_FLAG })
      opts?.onPrepare?.(pct, mb, totalMb)
    })
  }
  if (!path) throw new Error('model not found')
  return path
}

type LoadOpts = { onPrepare?: (pct: number, mb: number, totalMb: number) => void }

/** 加载模型到原生推理引擎；失败抛错，由上层切云端 */
export async function loadDeviceModel(opts?: LoadOpts): Promise<string> {
  const native = getNative()
  if (!native || typeof native.loadModel !== 'function') throw new Error('native plugin missing')

  let path = await resolveModelPath(opts)
  writeState({ state: 'loading', path })
  try {
    const res = await native.loadModel({
      path,
      contextSize: DEVICE_MODEL.contextSize,
      threads: DEVICE_MODEL.threads,
      gpuLayers: -1   // iOS Metal / Android 尽量 offload
    })
    modelId = res && res.modelId ? String(res.modelId) : 'default'
    modelPath = path
    writeState({ state: 'loaded', path })
    return modelId
  } catch (e) {
    // 上次记下的路径可能已被用户清掉（删了私有目录），重新问一次原生层再试
    const again = findInstalledModel()
    if (again && again !== path) {
      try {
        path = again === BUNDLED_MODEL_FLAG ? await resolveModelPath(opts) : again
        const res = await native.loadModel({
          path,
          contextSize: DEVICE_MODEL.contextSize,
          threads: DEVICE_MODEL.threads,
          gpuLayers: -1
        })
        modelId = res && res.modelId ? String(res.modelId) : 'default'
        modelPath = path
        writeState({ state: 'loaded', path })
        return modelId
      } catch (e2) {
        writeState({ state: 'error', path, error: String(e2) })
        throw e2
      }
    }
    writeState({ state: 'error', path, error: String(e) })
    throw e
  }
}

/** 端侧生成；任何失败都抛错，上层按 本地 → 云端 → 预设 降级 */
export async function generateOnDevice(opts: {
  systemPrompt: string
  userText: string
  maxTokens?: number
  /** 采样温度：小模型容易照抄 prompt 里的范例，调高能缓解 */
  temperature?: number
}): Promise<string> {
  const native = getNative()
  if (!native || typeof native.chat !== 'function') throw new Error('native plugin missing')
  if (!modelId) await loadDeviceModel()

  const res = await native.chat({
    modelId,
    systemPrompt: opts.systemPrompt,
    userText: opts.userText,
    maxTokens: opts.maxTokens || 200,
    temperature: typeof opts.temperature === 'number' ? opts.temperature : 0.85
  })
  const text = res && typeof res.text === 'string' ? res.text : ''
  if (!text) throw new Error('device model empty output')
  return text
}

/** 本次进程是否真的把模型加载进内存了（刷新/重启后 modelId 会重置） */
export function isModelLoaded(): boolean { return modelId !== null }

/**
 * 原生侧是否真的已经唤醒（不是 localStorage 里的假状态）。
 * 进程重启后 JS 的 modelId 会重置，原生 KV 缓存也在，但原生 ready 才说了算。
 */
export function isDeviceWoken(): boolean {
  const b = bridge()
  if (!b || typeof b.status !== 'function') return false
  try {
    const s = JSON.parse(String(b.status() || '{}'))
    return !!s.ready
  } catch { return false }
}

export function releaseDeviceModel(): void {
  const native = getNative()
  try { if (native && typeof native.release === 'function') native.release() } catch { /* 忽略 */ }
  modelId = null
}
