/**
 * 原生桥类型声明（Android 壳通过 addJavascriptInterface 挂到 window 上）
 *
 * 为什么要有这一份：这些对象在 TS 眼里不存在，所以全项目以前统一写成
 * `(globalThis as any).NativeVoice`，等于把整条调用链的类型保护关掉 ——
 * 方法名拼错、参数顺序写反都不会报错，只有在模拟器上点一下才知道。
 *
 * 这里用 `declare var` 声明到全局，于是 `globalThis.NativeVoice` 直接可用：
 *   · 方法名 / 参数 / 返回值都有类型，写错立刻红
 *   · 仍然是 `| undefined`，因为纯台词库版 APK 不注入 NativeLLM
 *
 * 契约来源（改这里必须同步改它们）：
 *   android-shell/java/com/maoyan/maoyu/VoiceBridge.java    → NativeVoice
 *   android-shell/java/com/maoyan/maoyu/SaveBridge.java     → NativeSave
 *   android-shell/java/com/maoyan/maoyu/BackupStore.java    → NativeBackup
 *   android-shell/java/com/maoyan/maoyu/MainActivity.java   → NativeCam
 *   android-shell/java/com/maoyan/maoyu/LlamaBridge.java    → NativeLLM
 */

/** 系统朗读（TextToSpeech）。全部方法都是同步返回字符串状态。 */
interface NativeVoiceApi {
  /** 'ready' | 'init' | 'noengine' */
  state(): string
  /** 'ok' | 'init' | 'noengine' | 'nolanguage' | 'error' */
  speak(text: string, rate: number, pitch: number, langTag: string): string
  stop(): string
  /** 调试串：engine / ready / failed / 中文语言是否可用 */
  info(): string
}

/** 落盘：相册存图 + 剪贴板 */
interface NativeSaveApi {
  /** 返回 content uri 或空串（空串=失败） */
  savePng(dataUrl: string, name: string): string
  /** 返回 'ok' 表示已经写进系统剪贴板 */
  copyText(text: string): string
}

/** 整份 localStorage 备份到公共文档目录；返回 { ok, count, msg } 的 JSON 串 */
interface NativeBackupApi {
  backup(): string
  restore(): string
  list(): string
}

/** 端侧推理（llama.cpp）。没有 libmaollm.so 时不注入。 */
interface NativeLLMApi {
  ready(): string
  load(path: string): string
  generate(prompt: string, systemPrompt: string, maxTokens?: number): string
  stop(): string
}

/** 原生相机（前置，用于「和猫同框」） */
interface NativeCamApi {
  selfie(): string
  video(): string
}

/** 面对面传备份（同 Wi-Fi 下 UDP 发现 + TCP 加密传 zip）。状态经 window.__nearbyEvent 回调 */
interface NativeNearbyApi {
  available(): boolean
  /** 'wifi' | 'cell' | 'none' */
  netKind(): string
  deviceName(): string
  setAwake(on: boolean): void
  startSend(summaryJson: string): string
  confirmSend(): void
  rejectSend(): void
  cancelSend(): void
  stopSend(): void
  startScan(): string
  requestReceive(deviceKey: string): void
  cancelRequest(): void
  stopScan(): void
  takeReceived(): string
  stopAll(): void
}

/** 扇出请求（H5 请求识别）：页面调 startSend 前先要有这份 zip，即 NativeBackup 的导出能力 */
declare var NativeNearby: NativeNearbyApi | undefined
/** 原生推上来的事件（JSON 字符串），由 services/nearby.ts 安装 */
declare var __nearbyEvent: ((raw: string) => void) | undefined

declare var NativeVoice: NativeVoiceApi | undefined
declare var NativeSave: NativeSaveApi | undefined
declare var NativeBackup: NativeBackupApi | undefined
declare var NativeLLM: NativeLLMApi | undefined
declare var NativeCam: NativeCamApi | undefined

/** 壳里用来回调朗读完成 / 模型流式输出的一次性钩子 */
declare var __nativeVoiceDone: ((what: string) => void) | undefined
declare var __onLLM: ((chunk: string) => void) | undefined
