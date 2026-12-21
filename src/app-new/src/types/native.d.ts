/**
 * 原生桥类型声明（Android / 鸿蒙 / iOS 壳通过 JS 注入挂到 window 上的同名对象）
 *
 * 为什么要有这一份：这些对象在 TS 眼里不存在，所以全项目以前统一写成
 * `(globalThis as any).NativeVoice`，等于把整条调用链的类型保护关掉 ——
 * 方法名拼错、参数顺序写反都不会报错，只有在模拟器上点一下才知道。
 *
 * 这里用 `declare var` 声明到全局，于是 `globalThis.NativeVoice` 直接可用：
 *   · 方法名 / 参数 / 返回值都有类型，写错立刻红
 *   · 仍然是 `| undefined`，因为瘦身包不注入 NativeLLM、鸿蒙/iOS 没有 NativeCam/NativeNearby
 *
 * 契约来源（改这里必须同步改它们；审计脚本：bridge_contract.cjs）：
 *   android-shell/java/com/maoyan/maoyu/*.java
 *   harmony/entry/src/main/ets/bridge/*.ets + pages/Index.ets（methodList）
 *   ios/AImaoji/*.swift（BridgeRouter def()）
 *
 * 三端共有：NativeVoice / NativeSave / NativeBackup
 * 仅 Android：NativeCam / NativeNearby（鸿蒙/iOS 无对象，H5 自动回退）
 * 仅 Android 正式包：NativeLLM（无 libmaollm.so 时不注入）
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

/** 落盘：相册存图/存视频 + 文本文件 + 剪贴板（三端同名同参） */
interface NativeSaveApi {
  /** 存图到相册。Android 返回 content:// URI；鸿蒙/iOS 返回 'album' 或临时文件路径；空串/'fail'=失败 */
  savePng(dataUrl: string, name: string): string
  /** 存视频到相册（mp4），返回值语义同 savePng */
  saveVideo(dataUrl: string, name: string): string
  /** 写系统剪贴板：'ok' 成功，空串/'fail' 失败 */
  copyText(text: string): string
  /** 存成文本文件（.csv / .json）。返回 uri/路径；空串=失败（调用方退回复制） */
  saveText(text: string, name: string): string
  /** 尝试直达系统相册；false=不支持/失败（调用方改成文字提示，不假装跳过去了） */
  openGallery(): boolean
}

/**
 * 整份备份通道（localStorage JSON + 照片 zip 导出/导入）。
 * 三端同名同参；H5 调用前普遍判 typeof，平台缺的方法用 `?` 标出。
 */
interface NativeBackupApi {
  /** 写主备份 JSON，返回 'ok' 或错误串 */
  save(json: string): string
  /** 写滚动版本备份（'before' 等），返回 'ok' 或错误串 */
  saveVersioned(json: string, tag: string): string
  /** 写「下载/AI猫记/自动备份.json」（MediaStore / 沙箱），返回路径或错误串 */
  saveAutoText(json: string): string
  /** 读主备份 JSON；没有返回 '' */
  load(): string
  /** 读滚动版本备份（仅鸿蒙/iOS；Android 走 load） */
  read?(): string
  /** 是否运行在沙箱/私有目录（仅鸿蒙/iOS；Android 无法判断，调用方判 typeof） */
  isSandbox?(): boolean
  /** 用户是否已用系统文件选择器授权备份目录（SAF tree） */
  treeReady(): boolean
  /** 拉起目录授权选择器（结果经回调事件回传） */
  pickTree(): void
  /** 下载目录是否可写（Android MediaStore.Downloads） */
  downloadReady(): boolean
  /** 读回一份完整备份包（picker/最近一次导出的 zip 解出信封 JSON）；无则 '' */
  loadPackage(): string
  /** 当前完整备份 zip 里的照片条目名，JSON 数组串 */
  photoNames(): string
  /** 按偏移读照片条目的一部分（base64），分块 384KB */
  photoChunk(name: string, offset: number, len: number): string
  /** 拉起系统文件选择器挑一个备份包（zip/json）并导入，结果经回调事件回传 */
  pickAndLoad(): void
  /** 开始写 zip：入参为备份信封 JSON（不含照片），返回 'ok' 或错误串（Android 返回 void） */
  zipBegin(json: string): string | void
  /** 声明 zip 内下一个条目，返回 'ok' 或错误串 */
  zipEntryBegin(name: string): string
  /** 追加一个 base64 分块，last=true 表示该条目结束；返回 'ok' 或错误串 */
  zipEntryChunk(b64: string, last: boolean): string
  /** 收尾写中央目录并落盘，返回 'ok' 或错误串 */
  zipFinish(): string
  /** 中止并丢弃未完成的 zip */
  zipAbort(): void
  /** 拉起系统分享/另存面板导出当前 zip；'none'=还没有 zip，'ok'=已拉起，'unsupported'=失败 */
  shareZip(): string
  /** 当前是否已有完整 zip */
  hasZip(): boolean
  /** 当前 zip 文件名 */
  zipName(): string
  /** 清空备份相关文件，返回清理条目数 */
  clearAll(): number
}

/** 端侧推理（llama.cpp，仅 Android 正式包注入）。流式输出经 window.__onLLM 回调 */
interface NativeLLMApi {
  /** 查找内置/已下载模型文件路径；没有返回 '' */
  findModel(): string
  /** 后台解压/准备模型 */
  prepare(): void
  /** 'idle' | 'preparing' | 'prepared' | 'loading' | 'loaded' | 'failed' … 状态串 */
  status(): string
  /** 加载模型（path 为 findModel 的返回值；ctx=上下文 token 数；threads=线程数） */
  load(path: string, ctx: number, threads: number): void
  /** 发起一次推理；结果分块经 window.__onLLM 回传，id 由调用方生成用于区分请求 */
  chat(id: string, prompt: string, maxTokens: number, temp: number): void
  /** 卸载模型、释放内存 */
  release(): void
}

/** 原生相机（仅 Android 壳注入；H5 自动回退 uni.chooseMedia / 相册） */
interface NativeCamApi {
  /** 打开系统相机拍照（默认入口）；true=已拉起 */
  open(): boolean
  /** 带提示语的拍照入口（相册/相机不可用时给引导）；true=已拉起 */
  openWithHint(hint: string): boolean
  /** 权限状态：0 未授 / 1 已授 / 2 被拒（kind: 'camera' | 'record_audio' …） */
  permState(kind: string): number
  /** 跳系统应用权限设置页 */
  openSettings(): void
  /** 打开 App 内录像页（需求：录像收音）；true=已拉起 */
  openVideo(): boolean
  /** 设置系统相机是否作为默认拍照/录像入口 */
  setSystemCam(photoOn: boolean, videoOn: boolean): void
  /** 系统相机是否可用 */
  sysCameraOk(): boolean
  /** 取走系统相机回传结果（JSON 串），取过即清空 */
  takeCamResult(): string
  /** 取消后是否还有可恢复的占位数据：'' 无 / 'photo' / 'video' */
  camRecoverKind(): string
  /** 保留取消后拍到的占位数据（mode=类型，kindArg=占位类型） */
  keepCamUnsaved(mode: string, kindArg: string): void
  /** 丢弃取消后拍到的占位数据 */
  dropCamUnsaved(): void
}

/** 系统能力（三端同名） */
interface NativeAppApi {
  /** 拉起「卸载自己」：Android 走系统卸载确认；鸿蒙/iOS 固定返回 false（系统不允许，调用方提示去系统设置） */
  uninstallSelf(): boolean
  /** 可选：把「完全不联网」锁状态同步给原生壳（Android 后续做 WebView 层拦截时用；未实现则忽略） */
  setOffline?(on: boolean): void
  /** 用系统浏览器打开 http/https 链接；true=已拉起，false=不支持/失败（调用方退回复制网址） */
  openUrl(url: string): boolean
  /** 调起系统地图找地点：Android geo: → 地图 App（没有则网页地图）；iOS Apple 地图；鸿蒙系统地图/网页地图。false=失败（调用方退回复制关键词） */
  openMap(query: string): boolean
}

/** 面对面传备份（仅 Android，同 Wi-Fi 下 UDP 发现 + TCP 加密传 zip）。状态经 window.__nearbyEvent 回调 */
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
declare var NativeApp: NativeAppApi | undefined

/** 壳里用来回调朗读完成 / 模型流式输出的一次性钩子 */
declare var __nativeVoiceDone: ((what: string) => void) | undefined
declare var __onLLM: ((chunk: string) => void) | undefined
