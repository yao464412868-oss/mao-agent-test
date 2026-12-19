/**
 * 美好瞬间 · 本地相册
 * ------------------------------------------------------------------
 * 一条原则：拍完就落地，不能只是 tempFilePath（临时文件活不过重启）。
 *
 * 两条平台路径，对外同一套 API：
 *   App（uni-app 原生）：uni.saveFile 把临时文件搬进应用私有目录 _doc，重启仍在
 *   H5（浏览器预览）：没有文件系统，压缩后存 IndexedDB 的 Blob
 *                     —— localStorage 只有 5MB，一张手机照片 3~6MB，存 base64 必爆
 *
 * 照片和视频共用一张表：
 *   照片 = 原图压 1440 + 缩略图 480
 *   视频 = 原片（mp4）直接存 + 用 canvas 从第 0.15 秒截一帧当封面
 *           （列表里绝不放 <video>，否则横滑手势会被 video 吃掉）
 *
 * 元数据（id/时间/宽高/台词/时长）统一放 localStorage: cat_moments_v1，体积很小。
 */

export type MomentKind = 'photo' | 'video'

export type Moment = {
  id: string
  createdAt: number
  w: number
  h: number
  /** 缺省按 photo 处理（老数据没有这个字段） */
  kind?: MomentKind
  /** 视频秒数 */
  duration?: number
  /** 拍下这一刻它说的话，卡片上作为字幕 */
  line?: string
  /** 用户补的一句备注（可选） */
  note?: string
  /**
   * 来源标记。'health' = 病情观察里拍的便便/呕吐物照片。
   * 复用同一套存储（App saveFile / H5 IndexedDB），但「美好瞬间」列表要过滤掉，
   * 否则用户翻相册会翻出一堆便便照——那是工具素材，不是回忆。
   */
  source?: 'health'
  /** 平台私有引用：App = savedFilePath；H5 = 'idb:<id>' */
  full: string
  thumb: string
}

const META_KEY = 'cat_moments_v1'
const DB_NAME = 'cat_moments_db'
const DB_VER = 1
const STORE = 'files'
/**
 * 不设条数上限。
 *
 * 照片和视频是用户自己的记忆，App 绝不擅自删除——这是底线。
 * 改为「让用户看见占用、自己决定删什么」：设置页显示美好瞬间占了多少 MB，
 * 并提供按时间批量清理 / 只删原图保留缩略图的入口，和微信的存储管理同一个思路。
 * 真正会无限涨的是原图，所以同时提供「释放原图」——删大文件、保留能看的缩略图。
 */

// 平台判断必须走条件编译，不能用 typeof document：
// App 端页面跑在 webview 里，document 同样存在，会误判成 H5，
// 导致相机和 uni.saveFile 全不走、照片在真机直接失效。
import { isH5 } from './platform'

/* ============ 系统相机开关（85 号方案） ============ */
/**
 * 拍照 / 录像是否用手机自带相机（默认都开）。
 * 存储：localStorage（改成 '0' 才是关）；原生侧 prefs 同步靠 syncCamPrefs()，
 * 每次启动 App.vue onLaunch 也会再同步一次——壳里两个存储不会自己对齐。
 */
export const CAM_SYS_PHOTO_KEY = 'cat_cam_sys_photo_v1'
export const CAM_SYS_VIDEO_KEY = 'cat_cam_sys_video_v1'

export function camSysPref(kind: 'photo' | 'video'): boolean {
  try {
    const st = (globalThis as any).localStorage
    if (!st) return true
    return st.getItem(kind === 'photo' ? CAM_SYS_PHOTO_KEY : CAM_SYS_VIDEO_KEY) !== '0'
  } catch { return true }
}

export function syncCamPrefs(): void {
  const nc: any = (globalThis as any).NativeCam
  if (!nc || typeof nc.setSystemCam !== 'function') return
  try { nc.setSystemCam(camSysPref('photo'), camSysPref('video')) } catch { /* 忽略 */ }
}

export function setCamSysPref(kind: 'photo' | 'video', on: boolean): void {
  try {
    const st = (globalThis as any).localStorage
    if (st) st.setItem(kind === 'photo' ? CAM_SYS_PHOTO_KEY : CAM_SYS_VIDEO_KEY, on ? '1' : '0')
  } catch { /* 忽略 */ }
  syncCamPrefs()
}

/** 原生壳是否支持系统相机直调（Android 10+ 免权限 MediaStore 占位；浏览器预览 false） */
export function sysCameraOk(): boolean {
  const nc: any = (globalThis as any).NativeCam
  if (!nc || typeof nc.sysCameraOk !== 'function') return false
  try { return !!nc.sysCameraOk() } catch { return false }
}

function store(): Storage | null {
  try { return (globalThis as any).localStorage || null } catch { return null }
}

/* ============ 元数据 ============ */
/**
 * 全部照片元数据。
 * includeHealth=false（默认）时过滤掉病情观察拍的照片——那是工具素材，不该出现在回忆相册里。
 */
export function listMoments(includeHealth = false): Moment[] {
  const s = store()
  if (!s) return []
  try {
    const raw = s.getItem(META_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    if (!Array.isArray(arr)) return []
    return (arr as Moment[])
      .filter(m => m && typeof m.id === 'string')
      .filter(m => includeHealth || m.source !== 'health')
      .sort((a, b) => b.createdAt - a.createdAt)
  } catch { return [] }
}

function saveMeta(list: Moment[]) {
  const s = store()
  if (!s) return
  try { s.setItem(META_KEY, JSON.stringify(list)) } catch { /* 元数据极小，理论上不会满 */ }
}

export function momentCount(): number {
  return listMoments().length
}

function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

/* ============ H5：IndexedDB ============ */
type FileRec = { id: string; full: Blob; thumb?: Blob }

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = (globalThis as any).indexedDB.open(DB_NAME, DB_VER)
    req.onupgradeneeded = () => {
      const db: IDBDatabase = req.result
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbPut(rec: FileRec): Promise<void> {
  const db = await idb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(rec)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
  db.close()
}

async function idbGet(id: string): Promise<FileRec | null> {
  const db = await idb()
  const rec = await new Promise<FileRec | null>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).get(id)
    req.onsuccess = () => resolve((req.result as FileRec) || null)
    req.onerror = () => reject(req.error)
  })
  db.close()
  return rec
}

async function idbDel(id: string): Promise<void> {
  const db = await idb()
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
  db.close()
}

/* ============ H5：canvas 压缩 ============ */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('decode-fail'))
    img.src = src
  })
}

async function compress(src: string, maxSide: number, quality: number) {
  const img = await loadImage(src)
  const ow = img.naturalWidth || img.width
  const oh = img.naturalHeight || img.height
  const scale = Math.min(1, maxSide / Math.max(ow, oh))
  const w = Math.max(1, Math.round(ow * scale))
  const h = Math.max(1, Math.round(oh * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no-ctx')
  ctx.drawImage(img, 0, 0, w, h)
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('to-blob-fail'))), 'image/jpeg', quality)
  })
  return { blob, w, h, ow, oh }
}

/* ============ App：saveFile ============ */
function saveFileToDoc(tempFilePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof (uni as any).saveFile !== 'function') { reject(new Error('no-saveFile')); return }
    ;(uni as any).saveFile({
      tempFilePath,
      success: (res: any) => resolve(res.savedFilePath || tempFilePath),
      fail: (e: any) => reject(e || new Error('saveFile-fail'))
    })
  })
}

function compressNative(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof (uni as any).compressImage !== 'function') { reject(new Error('no-compress')); return }
    ;(uni as any).compressImage({
      src,
      quality: 62,
      width: '520px',
      success: (res: any) => resolve(res.tempFilePath || src),
      fail: (e: any) => reject(e || new Error('compress-fail'))
    })
  })
}

/* ============ 取图（真机相机 / H5 相册） ============ */
/**
 * H5 专用：uni.chooseImage 这类 API 在 uni-app 3 的 H5 构建里会被摇树掉
 * （只有静态写 `uni.chooseImage(...)` 才会被打包，动态取值一定丢），
 * 与其赌它存在，不如直接用原生 input —— 桌面弹文件框、手机弹「拍照 / 相册」。
 */
function pickFileH5(accept: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0'
    document.body.appendChild(input)

    let settled = false
    const cleanup = () => { try { input.remove() } catch { /* 已移除 */ } }
    const done = (fn: () => void) => {
      if (settled) return
      settled = true
      cleanup()
      fn()
    }

    input.onchange = () => {
      const f = input.files && input.files[0]
      if (!f) { done(() => reject(new Error('cancel'))); return }
      const url = URL.createObjectURL(f)
      done(() => resolve(url))
    }
    // 桌面浏览器取消不会触发 change：焦点回到窗口后兜底判取消
    window.addEventListener('focus', () => {
      setTimeout(() => { if (!settled) done(() => reject(new Error('cancel'))) }, 900)
    }, { once: true })

    input.click()
  })
}

function pickPhotoH5(): Promise<string> {
  return pickFileH5('image/*')
}

/** 统一封装 chooseMedia / chooseImage，返回图片本地路径 */
export function pickPhoto(api: 'chooseMedia' | 'chooseImage', sourceType: string[]): Promise<string> {
  if (isH5()) return pickPhotoH5()
  return new Promise((resolve, reject) => {
    const u = uni as any
    if (typeof u[api] !== 'function') { reject(new Error('unsupported')); return }
    try {
      const opts: any = {
        count: 1,
        sourceType,
        success: (res: any) => {
          let path = ''
          if (api === 'chooseMedia') {
            const f = res && res.tempFiles && res.tempFiles[0]
            path = (f && (f.tempFilePath || f.path)) || ''
          } else {
            path = (res && res.tempFilePaths && res.tempFilePaths[0]) || ''
          }
          if (path) resolve(path)
          else reject(new Error('empty'))
        },
        fail: (err: any) => reject(err || new Error('fail'))
      }
      if (api === 'chooseMedia') opts.mediaType = ['image']
      u[api](opts)
    } catch (e) { reject(e) }
  })
}

/** 用户主动取消选图：静默返回，不报错、不弹提示 */
export function isPickCancel(err: any): boolean {
  return String((err && (err.errMsg || err.message)) || '').indexOf('cancel') >= 0
}

/**
 * 打开系统相册。
 *
 * 医嘱录入要用户自己去相册「长按 → 提取文字」，但原来只有一句说明，
 * 用户得先退出 App、翻到相册、找到那张照片。给个按钮直接送过去。
 *
 * 没有原生桥（浏览器预览）时返回 false，调用方改提示"自己打开相册"。
 */
export function openSystemGallery(): boolean {
  const ns = (globalThis as any).NativeSave
  if (ns && typeof ns.openGallery === 'function') {
    try { return !!ns.openGallery() } catch { return false }
  }
  return false
}

/** 相机优先，不可用落到相册；取消返回 null */
export async function capturePhoto(): Promise<string | null> {
  try {
    return await pickPhoto('chooseMedia', ['camera'])
  } catch (err) {
    if (isPickCancel(err)) return null
    try {
      return await pickPhoto('chooseImage', ['album', 'camera'])
    } catch (e2) {
      if (isPickCancel(e2)) return null
      throw e2
    }
  }
}

/**
 * 调原生相机拍一张（前后摄可切），返回同源 URL；取消返回 null。
 *
 * 为什么必须走原生：这套壳是 WebView 跑 H5 bundle，`isH5()` 恒为 true，
 * 于是 pickPhoto 永远走 `<input type=file>` —— 也就是系统那个"照片/相册"选择器，
 * 传 `sourceType: ['camera']` 等于没传（实测踩过：用户点"拍一张"弹的是选图界面）。
 * WebView 里又没有 getUserMedia，网页侧根本调不起摄像头。
 * 所以壳里挂了 NativeCam：进原生预览页拍，拍完回传 `__shot/xxx.jpg` 同源地址。
 *
 * 回退规则：
 *   壳不存在（浏览器预览）或设备没摄像头 → fellBack=true，调用方决定要不要退回文件选择器
 *   用户自己按了关闭 → 返回 null，不再弹系统选择器
 */
async function nativeCameraShot(hint?: string): Promise<{ url: string | null; fellBack: boolean }> {
  const nc = (globalThis as any).NativeCam
  if (!nc || typeof nc.open !== 'function') return { url: null, fellBack: true }

  let fellBack = false
  const url = await new Promise<string | null>((resolve) => {
    const g: any = globalThis
    let settled = false
    const done = (v: string | null) => {
      if (settled) return
      settled = true
      g.__onSelfie = null
      g.__onSelfieCancel = null
      resolve(v)
    }
    g.__onSelfie = (u: string) => done(u || null)
    // 取消但占位里已有内容（没点 ✓ 就返回）：先问「保存 / 不要了」，不直接 resolve null
    g.__onSelfieCancel = () => {
      if (camRecoverKind() === 'photo') { void handleUnsavedLive('photo', done); return }
      done(null)
    }

    let ok = false
    try {
      // 有 openWithHint 就用它（顶部提示语能改），老壳没有就退回 open()
      if (hint && typeof nc.openWithHint === 'function') ok = !!nc.openWithHint(hint)
      else ok = !!nc.open()
    } catch { ok = false }
    if (!ok) { fellBack = true; done(null) }
  })

  return { url, fellBack }
}

/**
 * 前置自拍：客户和猫同框用。
 * 回退：壳不存在或没摄像头 → 走 capturePhoto（系统相机/相册）；用户取消 → null。
 */
export async function captureSelfie(): Promise<string | null> {
  const r = await nativeCameraShot()
  if (r.fellBack) return capturePhoto()
  return r.url
}

/**
 * 拍一张照片（不限前后摄）。健康记录里的便便/伤口/精神面貌走这里。
 *
 * 和 captureSelfie 是同一套原生能力（预览页能切前后摄），区别只在回退策略：
 * 这里宁可返回 null 让调用方提示"没拍成"，也不偷偷弹文件选择器——
 * 用户点的是"拍照"，弹出来一个选图界面会以为按钮坏了。
 */
export async function capturePhotoWithCamera(hint?: string): Promise<string | null> {
  const r = await nativeCameraShot(hint)
  if (r.fellBack) {
    // 没有原生相机（浏览器预览 / 设备无摄像头）：退回系统选择器，至少能选图
    try { return await pickPhoto('chooseImage', ['camera', 'album']) } catch { return null }
  }
  return r.url
}

/* ============ 取视频 ============ */
export type CapturedVideo = { path: string; duration: number }

/** 视频上限：App 里 15 秒；H5 用户可能选很大的片子，超了直接拒，避免把浏览器存储塞满 */
const MAX_VIDEO_BYTES = 80 * 1024 * 1024
const MAX_VIDEO_SECONDS = 60

/** H5：读元数据 + 从第 0.15 秒截一帧当封面（列表里不放 <video>，否则横滑会被 video 吃掉手势） */
function probeVideoH5(src: string): Promise<{ duration: number; poster: Blob | null; w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video')
    v.preload = 'auto'
    v.muted = true
    v.setAttribute('playsinline', 'true')
    v.src = src

    let settled = false
    const fail = () => {
      if (settled) return
      settled = true
      reject(new Error('video-decode-fail'))
    }
    const finish = (r: { duration: number; poster: Blob | null; w: number; h: number }) => {
      if (settled) return
      settled = true
      resolve(r)
    }
    v.onerror = fail
    v.onloadeddata = () => {
      const dur = Number.isFinite(v.duration) ? v.duration : 0
      const t = Math.min(0.15, Math.max(0, dur - 0.05))
      if (t > 0) v.currentTime = t
      else finish({ duration: dur, poster: null, w: 0, h: 0 })
    }
    v.onseeked = () => {
      try {
        const w = v.videoWidth || 720
        const h = v.videoHeight || 960
        const scale = Math.min(1, 720 / Math.max(w, h))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(w * scale))
        canvas.height = Math.max(1, Math.round(h * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) { finish({ duration: v.duration || 0, poster: null, w, h }); return }
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(
          b => finish({ duration: v.duration || 0, poster: b, w, h }),
          'image/jpeg',
          0.78
        )
      } catch {
        finish({ duration: v.duration || 0, poster: null, w: 0, h: 0 })
      }
    }
    // 兜底：某些格式不给 loadeddata（如只有音频轨），2 秒后放行
    setTimeout(() => finish({ duration: v.duration || 0, poster: null, w: 0, h: 0 }), 4000)
  })
}

/**
 * 壳里走系统相机录视频：华为 WebView 里 <input type=file accept=video/*> 点了没反应，
 * 所以 NativeCam.openVideo() 起 ACTION_VIDEO_CAPTURE，录完由壳按同源 __vid/ 回传。
 * 浏览器预览 / 老壳没有这个桥 → fellBack=true，调用方退回文件选择器。
 */
async function nativeVideoShot(): Promise<{ cap: CapturedVideo | null; fellBack: boolean }> {
  const nc = (globalThis as any).NativeCam
  if (!nc || typeof nc.openVideo !== 'function') return { cap: null, fellBack: true }
  let fellBack = false
  const cap = await new Promise<CapturedVideo | null>((resolve, reject) => {
    const g: any = globalThis
    let settled = false
    const clean = () => {
      g.__onVideo = null
      g.__onVideoCancel = null
      g.__onVideoErr = null
    }
    const done = (v: CapturedVideo | null) => {
      if (settled) return
      settled = true
      clean()
      resolve(v)
    }
    g.__onVideo = (path: string, duration: number) => done(path ? { path, duration: Number(duration) || 0 } : null)
    g.__onVideoCancel = () => {
      if (camRecoverKind() === 'video') { void handleUnsavedLive('video', done); return }
      done(null)
    }
    // 系统相机录完回来被原生拦下（超 60 秒 / 超 80MB / 没录完整，前两种原片还在相册）→ 抛给上层弹明确提示，不静默
    g.__onVideoErr = (code: string) => {
      if (settled) return
      settled = true
      clean()
      reject(new Error(code === 'too-long' ? 'too-long' : code === 'broken' ? 'broken' : 'too-large'))
    }
    let ok = false
    try { ok = !!nc.openVideo() } catch { ok = false }
    if (!ok) { fellBack = true; done(null) }
  })
  return { cap, fellBack }
}

/**
 * 系统相机期间进程被系统回收（华为 4K 录像时实测发生过）：
 * 回来时页面是全新加载的，旧回调已不在，原生会把结果暂存进 prefs。
 * 首页 onShow 调一次取走并补录进瞬间，避免"录完回来啥也没发生"。
 */
export interface LateCamResult {
  k: 'photo' | 'video' | 'err'
  p?: string
  d?: number
  c?: string
}

export function takeLateCamResult(): LateCamResult | null {
  const nc = (globalThis as any).NativeCam
  if (!nc || typeof nc.takeCamResult !== 'function') return null
  let raw = ''
  try { raw = String(nc.takeCamResult() || '') } catch { return null }
  if (!raw) return null
  try {
    const o = JSON.parse(raw)
    if (o && (o.k === 'photo' || o.k === 'video' || o.k === 'err')) return o as LateCamResult
  } catch { /* 忽略 */ }
  return null
}

/* ============ 未点 ✓ 返回的保存保护（88 号） ============ */
export type UnsavedCamKind = 'photo' | 'video'
type UnsavedHandler = (kind: UnsavedCamKind) => Promise<boolean>

const unsavedCamHandlers = new Map<string, UnsavedHandler>()
let camRecoverBootChecked = false

/**
 * 当前在哪一页（uni-app H5 的 getCurrentPages 在 WebView 里是 undefined，只能看 hash）：
 * 对话 "#/"、档案 "#/pages/profile/profile"、健康 "#/pages/health/health"。
 */
function currentPageKey(): string {
  try {
    const h = String((globalThis as any).location && (globalThis as any).location.hash || '')
    if (h.indexOf('pages/profile/profile') >= 0) return 'profile'
    if (h.indexOf('pages/health/') >= 0) return 'health'
    if (h === '' || h === '#' || h === '#/' || h.indexOf('pages/index/') >= 0) return 'index'
    return ''
  } catch { return '' }
}

/**
 * 由三页（对话/档案/健康）各自挂载的弹窗组件按固定 page 名注册：
 * tab 页在 uni-app 里会留在内存里，不能只存“最后一个注册的组件”，
 * 否则从档案切回对话后，弹窗会开到隐藏的档案页 DOM 里看不见。
 */
export function registerUnsavedCamHandler(page: string, h: UnsavedHandler): () => void {
  if (!page) return () => { }
  unsavedCamHandlers.set(page, h)
  return () => { if (unsavedCamHandlers.get(page) === h) unsavedCamHandlers.delete(page) }
}

/** 原生是否留着「取消但占位有内容」的待决定项（live / late 都用它判断）；占位已不在会自动返回空 */
export function camRecoverKind(): string {
  const nc = (globalThis as any).NativeCam
  if (!nc || typeof nc.camRecoverKind !== 'function') return ''
  try { return String(nc.camRecoverKind() || '') } catch { return '' }
}

async function askUnsaved(kind: UnsavedCamKind): Promise<boolean> {
  const key = currentPageKey()
  let h: UnsavedHandler | undefined = key ? unsavedCamHandlers.get(key) : undefined
  if (!h && unsavedCamHandlers.size === 1) {
    for (const v of unsavedCamHandlers.values()) h = v
  }
  if (!h) return false
  try { return !!(await h(kind)) } catch { return false }
}

function keepCamUnsaved(mode: 'live' | 'late', kind: UnsavedCamKind): void {
  const nc = (globalThis as any).NativeCam
  try { if (nc && typeof nc.keepCamUnsaved === 'function') nc.keepCamUnsaved(mode, kind) } catch { /* 忽略 */ }
}

function dropCamUnsaved(): void {
  const nc = (globalThis as any).NativeCam
  try { if (nc && typeof nc.dropCamUnsaved === 'function') nc.dropCamUnsaved() } catch { /* 忽略 */ }
}

/** 取消但占位有内容、页面还活着：弹保存窗；保存走原生原回调（原 Promise 自然 resolve），不要了才 resolve null */
async function handleUnsavedLive(kind: UnsavedCamKind, done: (v: any) => void): Promise<void> {
  const save = await askUnsaved(kind)
  if (!save) { dropCamUnsaved(); done(null); return }
  keepCamUnsaved('live', kind)
}

/** 进程被回收后的新页面：启动时查一次未决的取消保护（每个 JS 上下文只查一次，避免与 live 路径重复弹） */
export function checkCamRecoverOnce(): void {
  if (camRecoverBootChecked) return
  camRecoverBootChecked = true
  const k = camRecoverKind()
  if (k !== 'photo' && k !== 'video') return
  setTimeout(() => {
    const k2 = camRecoverKind()
    if (k2 !== 'photo' && k2 !== 'video') return
    void (async () => {
      const save = await askUnsaved(k2)
      if (!save) { dropCamUnsaved(); return }
      keepCamUnsaved('late', k2)
    })()
  }, 300)
}

/** 长按录像的一次性小提示：只在对话页首次拍照成功后出现一次；用过录像后也不再出 */
const CAM_LP_TIP_KEY = 'cat_cam_lp_tip_v1'
export function camLpTipDue(): boolean {
  try { return localStorage.getItem(CAM_LP_TIP_KEY) !== '1' } catch { return false }
}
export function markCamLpUsed(): void {
  try { localStorage.setItem(CAM_LP_TIP_KEY, '1') } catch { /* 忽略 */ }
}

/** 录一段视频：壳里优先原生相机，浏览器预览退文件选择；取消返回 null */
export async function captureVideoWithCamera(): Promise<CapturedVideo | null> {
  const r = await nativeVideoShot()
  if (!r.fellBack) {
    if (r.cap) markCamLpUsed()
    return r.cap
  }
  return captureVideo()
}

/** 录一段视频：真机直接开相机，H5 弹文件选择；取消返回 null */
export async function captureVideo(): Promise<CapturedVideo | null> {
  if (isH5()) {
    let path = ''
    try {
      path = await pickFileH5('video/*')
    } catch (e) {
      if (isPickCancel(e)) return null
      throw e
    }
    return { path, duration: 0 }
  }
  return new Promise((resolve, reject) => {
    if (typeof (uni as any).chooseVideo !== 'function') { reject(new Error('unsupported')); return }
    // 写成 uni.xxx 的字面调用：uni-app 3 按静态引用摇树，纯动态取值可能被整段丢掉
    ;(uni as any).chooseVideo({
      sourceType: ['camera', 'album'],
      compressed: true,
      maxDuration: 15,
      camera: 'back',
      success: (res: any) => resolve({
        path: res.tempFilePath,
        duration: Math.round(Number(res.duration) || 0)
      }),
      fail: (e: any) => (isPickCancel(e) ? resolve(null) : reject(e))
    })
  })
}

/* ============ 入库 ============ */
export async function addMoment(
  path: string,
  meta: {
    line?: string
    note?: string
    keepSource?: boolean
    kind?: MomentKind
    /** App 端 chooseVideo 已给出时长，省一次探测 */
    duration?: number
    /** 'health' = 病情观察素材，不进「美好瞬间」列表 */
    source?: 'health'
  } = {}
): Promise<Moment> {
  const id = uid()
  const createdAt = Date.now()
  const kind: MomentKind = meta.kind || 'photo'
  let moment: Moment

  if (isH5()) {
    if (kind === 'video') {
      const info = await probeVideoH5(path)
      if (info.duration > MAX_VIDEO_SECONDS) {
        try { URL.revokeObjectURL(path) } catch { /* 忽略 */ }
        throw new Error('too-long')
      }
      const resp = await fetch(path)
      const blob = await resp.blob()
      if (blob.size > MAX_VIDEO_BYTES) {
        try { URL.revokeObjectURL(path) } catch { /* 忽略 */ }
        throw new Error('too-large')
      }
      try {
        await idbPut({ id, full: blob, thumb: info.poster || undefined })
      } catch (e) {
        try { URL.revokeObjectURL(path) } catch { /* 忽略 */ }
        throw new Error('out-of-space')
      }
      if (path.indexOf('blob:') === 0) { try { URL.revokeObjectURL(path) } catch { /* 忽略 */ } }
      moment = {
        id, createdAt,
        w: info.w, h: info.h,
        kind: 'video',
        duration: Math.round(info.duration),
        line: meta.line, note: meta.note, source: meta.source,
        full: 'idb:' + id,
        thumb: info.poster ? 'idb:' + id : ''
      }
    } else {
      // 主图压到 1440（够全屏看），缩略图 480（列表不卡）
      const full = await compress(path, 1440, 0.82)
      const thumb = await compress(path, 480, 0.7)
      await idbPut({ id, full: full.blob, thumb: thumb.blob })
      // 像素已经进了 canvas，原 blob URL 可以放下了（调用方还要用它做取景预览时除外）
      if (!meta.keepSource && path.indexOf('blob:') === 0) {
        try { URL.revokeObjectURL(path) } catch { /* 忽略 */ }
      }
      moment = {
        id, createdAt,
        w: full.ow, h: full.oh,
        kind: 'photo',
        line: meta.line, note: meta.note, source: meta.source,
        full: 'idb:' + id,
        thumb: 'idb:' + id
      }
    }
  } else {
    const saved = await saveFileToDoc(path)
    let savedThumb = saved
    if (kind === 'photo') {
      try {
        const temp = await compressNative(saved)
        savedThumb = await saveFileToDoc(temp)
      } catch { /* 压缩失败就用原图当缩略图 */ }
    } else {
      // 视频封面：App 端 chooseVideo 不给帧，先留空，列表用深色底 + 时长兜底
      savedThumb = ''
    }
    moment = {
      id, createdAt, w: 0, h: 0,
      kind,
      duration: kind === 'video' ? Math.max(0, Math.round(meta.duration || 0)) : undefined,
      line: meta.line, note: meta.note, source: meta.source,
      full: saved,
      thumb: savedThumb
    }
  }

  // 必须读全量（含 health）：默认 listMoments() 会过滤掉健康照片，
  // 拿它做底再 saveMeta 会把已有的便便照全部抹掉——这是个静默的数据丢失。
  const list = listMoments(true)
  list.unshift(moment)
  // 不自动删。存多少由用户决定，App 只负责让他看清占用、想删时能删。
  saveMeta(list)
  return moment
}

export async function removeMoment(id: string, skipMeta = false): Promise<void> {
  const m = listMoments().find(x => x.id === id)
  if (!skipMeta) saveMeta(listMoments().filter(x => x.id !== id))
  if (!m) return
  if (isH5()) { await idbDel(id); return }
  try {
    const u = uni as any
    if (typeof u.removeSavedFile === 'function') u.removeSavedFile({ filePath: m.full, fail: () => {} })
    if (m.thumb && m.thumb !== m.full && typeof u.removeSavedFile === 'function') {
      u.removeSavedFile({ filePath: m.thumb, fail: () => {} })
    }
  } catch { /* 文件已不在就算了 */ }
}

/** 设置页「清空本地数据」调用：元数据 + 所有图片一并删掉 */
export async function clearMoments(): Promise<void> {
  saveMeta([])
  thumbCache.forEach(u => { try { URL.revokeObjectURL(u) } catch { /* 忽略 */ } })
  thumbCache.clear()
  fullCache.forEach(u => { try { URL.revokeObjectURL(u) } catch { /* 忽略 */ } })
  fullCache.clear()
  if (!isH5()) return
  try {
    await new Promise<void>((resolve) => {
      const req = (globalThis as any).indexedDB.deleteDatabase(DB_NAME)
      req.onsuccess = () => resolve()
      req.onerror = () => resolve()
      req.onblocked = () => resolve()
    })
  } catch { /* 浏览器拒绝就保留，不影响主流程 */ }
}

/* ============ 存储可视化与用户自主清理 ============
 *
 * 微信的做法：不设条数上限，但让用户看见占用多少、按大小/时间自己删。
 * 这里照这个思路——App 不替用户决定哪张照片该留，只给信息和工具。
 */

export type StorageInfo = {
  count: number
  bytes: number        // 原图+缩略图总字节
  fullBytes: number    // 只算原图（释放原图时能省下的）
}

/** 算「美好瞬间」实际占了多少空间。失败返回 0，绝不让设置页报错 */
export async function storageInfo(): Promise<StorageInfo> {
  const list = listMoments()
  const info: StorageInfo = { count: list.length, bytes: 0, fullBytes: 0 }
  if (!list.length) return info

  if (isH5()) {
    try {
      const db = await idb()
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE, 'readonly')
        const req = tx.objectStore(STORE).openCursor()
        req.onsuccess = () => {
          const cur = req.result
          if (cur) {
            const rec = cur.value as FileRec
            const full = rec.full?.size || 0
            const thumb = rec.thumb?.size || 0
            info.fullBytes += full
            info.bytes += full + thumb
            cur.continue()
          }
        }
        req.onerror = () => resolve()
        tx.oncomplete = () => resolve()
      })
      db.close()
    } catch { /* 忽略 */ }
    return info
  }

  // App 端：逐个文件问大小（异步，但只在设置页打开时跑一次）
  try {
    const u = uni as any
    if (typeof u.getFileInfo !== 'function') return info
    for (const m of list) {
      for (const p of [m.full, m.thumb]) {
        if (!p) continue
        const size = await new Promise<number>(resolve => {
          u.getFileInfo({ filePath: p, success: (r: any) => resolve(Number(r.size) || 0), fail: () => resolve(0) })
        })
        info.bytes += size
        if (p === m.full) info.fullBytes += size
      }
    }
  } catch { /* 忽略 */ }
  return info
}

/**
 * 释放原图、保留缩略图：大文件删掉，卡片还能看。
 * 微信 2025 年那个「清理原图/原视频」就是这个思路。
 * 返回释放的字节数；用户随时可以重新拍，App 不碰元数据以外的东西。
 */
export async function releaseFullImages(): Promise<number> {
  const list = listMoments()
  let freed = 0
  if (isH5()) {
    // H5 端原图和缩略图存在同一条记录里，删原图等于整张没了——
    // 所以 H5 不做这个操作，避免「保留缩略图」的承诺落空。
    return 0
  }
  try {
    const u = uni as any
    for (const m of list) {
      if (!m.full || m.full === m.thumb) continue
      const size = await new Promise<number>(resolve => {
        u.getFileInfo({ filePath: m.full, success: (r: any) => resolve(Number(r.size) || 0), fail: () => resolve(0) })
      })
      const ok = await new Promise<boolean>(resolve => {
        u.removeSavedFile({ filePath: m.full, success: () => resolve(true), fail: () => resolve(false) })
      })
      if (ok) freed += size
    }
  } catch { /* 忽略 */ }
  return freed
}

export function updateMomentLine(id: string, line: string) {
  const list = listMoments()
  const t = list.find(x => x.id === id)
  if (!t) return
  t.line = line
  saveMeta(list)
}

/* ============ 取可显示的 URL ============ */
const thumbCache = new Map<string, string>()
const fullCache = new Map<string, string>()

function fromIdb(id: string, which: 'full' | 'thumb', cache: Map<string, string>): Promise<string> {
  const hit = cache.get(id)
  if (hit) return Promise.resolve(hit)
  return idbGet(id).then(rec => {
    if (!rec) return ''
    const blob = which === 'full' ? rec.full : rec.thumb
    if (!blob) return ''
    const url = URL.createObjectURL(blob)
    cache.set(id, url)
    return url
  }).catch(() => '')
}
/** 列表缩略图（视频没截到帧时返回空，由页面用深色底兜底） */
export async function resolveThumb(m: Moment): Promise<string> {
  if (!isH5()) return m.thumb || (m.kind === 'video' ? '' : m.full)
  return fromIdb(m.id, 'thumb', thumbCache)
}

/** 全屏大图 */
export async function resolveFull(m: Moment): Promise<string> {
  if (!isH5()) return m.full
  return fromIdb(m.id, 'full', fullCache)
}

/** 保存到系统相册 / 相册视频：App 走原生，H5 走浏览器下载 */
/** blob: URL → data: URL，给原生桥用（WebView 里的 blob 原生侧读不到） */
async function toDataUrl(url: string): Promise<string> {
  if (url.startsWith('data:')) return url
  const blob = await (await fetch(url)).blob()
  return await new Promise<string>((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(new Error('read blob failed'))
    fr.readAsDataURL(blob)
  })
}

/**
 * 保存到相册。
 *
 * 这里有个很隐蔽的坑：自建 WebView 壳里 `isH5()` 恒真，所以照片都存在 IndexedDB，
 * url 是 blob:。原来那版代码无条件走 `<a download>`，而壳根本没挂 DownloadListener，
 * 点了什么都不会发生 —— 但函数 `resolve()` 了，页面照样弹"已保存到相册"。
 * 实测：提示出现了，相册里一份新图都没有。假成功比不提供更糟。
 *
 * 修法：有 NativeSave.savePng 就走桥（它已经能在 MediaStore 落盘并返回 content://），
 * 没有才是真 H5 浏览器，那时 `<a download>` 确实会下载。
 */
export async function saveMomentToAlbum(url: string, kind: MomentKind = 'photo'): Promise<void> {
  const ns = (globalThis as any).NativeSave
  if (ns && typeof ns.savePng === 'function') {
    const dataUrl = await toDataUrl(url)
    if (kind === 'video') {
      // 视频走原生 saveVideo（MediaStore.Video），不是 savePng（它按 PNG 解码）。
      if (typeof ns.saveVideo === 'function') {
        const r = ns.saveVideo(dataUrl, 'maomijiang-' + Date.now())
        if (!r) throw new Error('video save failed')
        return
      }
      throw new Error('video save to album unsupported')
    }
    const r = ns.savePng(dataUrl, 'maomijiang-' + Date.now())
    if (!r) throw new Error('save failed')
    return
  }
  if (isH5()) {
    try {
      const a = document.createElement('a')
      a.href = url
      a.download = 'maomijiang-' + Date.now() + (kind === 'video' ? '.mp4' : '.jpg')
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      return
    } catch (e) { return Promise.reject(e) }
  }
  return new Promise((resolve, reject) => {
    if (kind === 'video') {
      if (typeof (uni as any).saveVideoToPhotosAlbum !== 'function') { reject(new Error('unsupported')); return }
      ;(uni as any).saveVideoToPhotosAlbum({ filePath: url, success: () => resolve(), fail: (e: any) => reject(e) })
      return
    }
    if (typeof (uni as any).saveImageToPhotosAlbum !== 'function') { reject(new Error('unsupported')); return }
    ;(uni as any).saveImageToPhotosAlbum({ filePath: url, success: () => resolve(), fail: (e: any) => reject(e) })
  })
}

/** 00:12 / 1:05 */
export function formatDuration(sec?: number): string {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  const m = Math.floor(s / 60)
  const r = s % 60
  return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0')
}

/* ============ 时间格式 ============ */
export function momentDate(ts: number): string {
  const d = new Date(ts)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const yest = new Date(now.getTime() - 86400000)
  if (sameDay) return '今天 ' + hh + ':' + mi
  if (d.toDateString() === yest.toDateString()) return '昨天 ' + hh + ':' + mi
  return mm + '/' + dd + ' ' + hh + ':' + mi
}


/* ============ 备份用：原始媒体 Blob 的读写（IndexedDB） ============
 * 备份/恢复不走页面 URL，直接操作 files 表里的 {id, full, thumb} 原始 Blob。
 * 只有 IndexedDB 存的（isH5 恒真的壳都算）才能打包；原生文件路径版返回 null 跳过。
 */
export async function getMomentMedia(id: string): Promise<{ full?: Blob; thumb?: Blob } | null> {
  if (!isH5()) return null
  try {
    const rec = await idbGet(id)
    if (!rec) return null
    return { full: rec.full, thumb: rec.thumb }
  } catch { return null }
}

/** 恢复时把备份里的媒体写回 IndexedDB（已存在的 full/thumb 做兜底保留） */
export async function putMomentMedia(id: string, full?: Blob | null, thumb?: Blob | null): Promise<boolean> {
  if (!isH5()) return false
  try {
    const old = await idbGet(id)
    const f = full || (old && old.full)
    if (!f || f.size <= 0) return false
    const t = thumb || (old && old.thumb) || undefined
    await idbPut({ id, full: f, thumb: t })
    return true
  } catch { return false }
}

/** 恢复后清掉备份里没有的旧媒体（上一台设备/上一次数据的照片不残留） */
export async function pruneMomentMedia(keepIds: string[]): Promise<number> {
  if (!isH5()) return 0
  try {
    const keep = new Set(keepIds)
    const db = await idb()
    const ids: string[] = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const st = tx.objectStore(STORE)
      const req: any = st.openCursor ? st.openCursor() : st.getAllKeys()
      const out: string[] = []
      if (st.openCursor) {
        req.onsuccess = () => {
          const cur = req.result
          if (!cur) { resolve(out); return }
          out.push(String(cur.key))
          cur.continue()
        }
      } else {
        req.onsuccess = () => { const ks = req.result || []; for (const k of ks) out.push(String(k)); resolve(out) }
      }
      req.onerror = () => reject(req.error)
    })
    let removed = 0
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      const st = tx.objectStore(STORE)
      for (const id of ids) {
        if (keep.has(id)) continue
        st.delete(id)
        removed++
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    })
    db.close()
    return removed
  } catch { return 0 }
}
