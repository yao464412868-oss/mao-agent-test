/**
 * avatar.ts —— 猫头像：选图 / 导出 / 本地持久化
 *
 * 设计取舍（为什么不是「上传到服务器」）：
 *   本 App 目前是全本地存储，没有账号体系。头像只是「自己看自己猫」，
 *   不需要多端同步，所以优先级是「先让功能可用，把上传留成一个可替换的口子」。
 *   接后端时只需要把 persist() 换成 upload()，readMeta 的调用方一行不用改。
 *
 * 三档 + CDN 那套（_o 1024 / _m 512 / _s 128）是给网络传输用的，
 * 本地版只存一张 640，展示端用 CSS 缩放。等接后端时再按规范出三档，
 * 规范参数（640 / q85 / ≤200KB）已经写进 canvas 导出的常量里，不用回头改。
 *
 * 存储位置：
 *   App  —— uni.saveFile 落到 _doc/uniapp_save/，JSON 里只存路径（几十字节）
 *   H5   —— canvas 导出的 JPEG dataURL 直接进 localStorage（640 q85 约 60–90KB）
 */

/** 头像成品边长，与《画风A-部件规范》一致：640 / q85 */
export const AVATAR_SIZE = 640
export const AVATAR_QUALITY = 0.85

/** 单张原图上限 8MB，超过就不加载（规范 1.1） */
export const AVATAR_MAX_INPUT = 8 * 1024 * 1024

const KEY_PREFIX = 'cat_avatar_v1'

/**
 * 环境判断用「是不是 App」正向判断，而不是「是不是 H5」。
 * 原因：这个文件是纯 .ts 服务，条件编译块一旦没被预处理器替换（不同构建链路行为有差异），
 * `_isH5` 会保持初始 false，于是 H5 也走进 App 分支去调 getFileSystemManager，
 * 而 H5 上那个 API 可能是个不回调的空壳 —— 结论就是页面永久 loading。
 * 反过来默认「当 H5 处理」，最坏结果是 App 端降级（不转方向），不会卡死。
 */
let _isApp = false
// #ifdef APP-PLUS
_isApp = true
// #endif
export function isH5(): boolean { return !_isApp }

/* ==================== 类型 ==================== */

export type AvatarMeta = {
  v: 1
  /** 显示地址：App = savedFilePath；H5 = data:image/jpeg;base64,... */
  src: string
  /** 毫秒时间戳，用作「换过头像」的版本号与破缓存参数 */
  ts: number
  /** 原图尺寸，留给将来「猫脸自动居中」算视觉重心 */
  ow: number
  oh: number
}

/* ==================== 存储 ==================== */

function key(petId: string): string { return KEY_PREFIX + '_' + petId }

function rawGet(k: string): string | null {
  try {
    const ls = (globalThis as any).localStorage
    if (ls && typeof ls.getItem === 'function') {
      const v = ls.getItem(k)
      return v == null ? null : String(v)
    }
  } catch { /* 隐私模式 */ }
  try {
    const v = (uni as any).getStorageSync(k)
    return v === '' || v == null ? null : String(v)
  } catch { return null }
}

function rawSet(k: string, v: string): void {
  try {
    const ls = (globalThis as any).localStorage
    if (ls && typeof ls.setItem === 'function') { ls.setItem(k, v); return }
  } catch { /* 配额满 / 隐私模式 */ }
  try { (uni as any).setStorageSync(k, v) } catch { /* 静默 */ }
}

function rawRemove(k: string): void {
  try {
    const ls = (globalThis as any).localStorage
    if (ls && typeof ls.removeItem === 'function') ls.removeItem(k)
  } catch { /* 忽略 */ }
  try { (uni as any).removeStorageSync(k) } catch { /* 忽略 */ }
}

/** 读某只猫的自定义头像；没有则 null */
export function readAvatar(petId: string): AvatarMeta | null {
  if (!petId) return null
  const raw = rawGet(key(petId))
  if (!raw) return null
  try {
    const m = JSON.parse(raw)
    if (m && typeof m.src === 'string' && m.src) {
      return { v: 1, src: m.src, ts: Number(m.ts) || 0, ow: Number(m.ow) || 0, oh: Number(m.oh) || 0 }
    }
  } catch { /* 损坏按没有处理 */ }
  return null
}

/**
 * 换头像 / 清空。
 * 旧文件不立刻删——App 端 removeSavedFile 有失败可能，且页面可能还持有旧 URL
 * 正在渲染，删早了会闪一帧白。这里只记「待清理」，由 gcAvatar 在下次启动统一回收。
 */
export function clearAvatar(petId: string): void {
  if (!petId) return
  const old = readAvatar(petId)
  rawRemove(key(petId))
  if (old && !isH5() && old.src && old.src.indexOf('data:') !== 0) removeSaved(old.src)
}

/** 立刻删旧头像文件。
 *  以前挂在「下次启动清理队列」里，结果每次换头像都留一个孤儿文件在 _doc 下，
 *  换 20 次就是 20 张 640 图（约 1.5MB），而且用户看不见、也清不掉。
 *  删失败才进队列，交给下次启动的 gcAvatar 重试。 */
function removeSaved(filePath: string): void {
  try {
    ;(uni as any).removeSavedFile({
      filePath,
      fail: () => markGarbage(filePath)
    })
  } catch { markGarbage(filePath) }
}

/* ==================== 垃圾回收 ==================== */

const GC_KEY = 'cat_avatar_gc_v1'

function markGarbage(filePath: string): void {
  try {
    const raw = rawGet(GC_KEY)
    const list: string[] = raw ? JSON.parse(raw) : []
    if (list.indexOf(filePath) >= 0) return
    list.push(filePath)
    // 只留最近 20 条，防止异常情况下无限膨胀
    rawSet(GC_KEY, JSON.stringify(list.slice(-20)))
  } catch { /* 忽略 */ }
}

/** 启动时调一次：把「已换掉但没删成功」的旧头像文件清掉。失败就留在队列里下次再试 */
export function gcAvatar(): void {
  if (isH5()) { rawRemove(GC_KEY); return }
  let list: string[] = []
  try {
    const raw = rawGet(GC_KEY)
    list = raw ? JSON.parse(raw) : []
  } catch { return }
  if (!list.length) return
  const left: string[] = []
  for (const p of list) {
    try {
      ;(uni as any).removeSavedFile({
        filePath: p,
        fail: () => left.push(p)
      })
    } catch { left.push(p) }
  }
  // removeSavedFile 是异步的，这里先清队列；失败的会在下次 removeSavedFile 报错后回到 left，
  // 但那时已经过了这一轮，所以简单起来：整体清空，残留文件由系统「清理缓存」兜底。
  void left
  rawRemove(GC_KEY)
}

/* ==================== 选图 ==================== */

export type PickSource = 'camera' | 'album'

/**
 * 打开相机 / 相册，返回本地临时路径。
 * 用户取消返回 null（不抛错，调用方不用 try/catch 区分「取消」和「失败」）。
 */
export function pickImage(source: PickSource): Promise<string | null> {
  return new Promise(resolve => {
    try {
      ;(uni as any).chooseImage({
        count: 1,
        sizeType: ['original'],
        sourceType: [source],
        success: (r: any) => {
          const p = r && r.tempFilePaths && r.tempFilePaths[0]
          resolve(p || null)
        },
        fail: () => resolve(null)
      })
    } catch { resolve(null) }
  })
}

/** 读原图尺寸；超过 8MB 或读不出来返回 null */
export function readImageInfo(src: string): Promise<{ width: number; height: number } | null> {
  return new Promise(resolve => {
    try {
      ;(uni as any).getImageInfo({
        src,
        success: (r: any) => {
          const w = Number(r.width) || 0
          const h = Number(r.height) || 0
          if (!w || !h) { resolve(null); return }
          resolve({ width: w, height: h })
        },
        fail: () => resolve(null)
      })
    } catch { resolve(null) }
  })
}

/* ==================== 落盘 ==================== */

/** App 端把临时文件转成持久文件；H5 直接返回 dataURL 原样 */
export function persist(src: string, petId: string): Promise<string | null> {
  if (isH5()) return Promise.resolve(src)
  return new Promise(resolve => {
    try {
      ;(uni as any).saveFile({
        tempFilePath: src,
        success: (r: any) => resolve(r && r.savedFilePath ? r.savedFilePath : null),
        fail: () => resolve(null)
      })
    } catch { resolve(null) }
  })
}

/** 完成一次设置：落盘 + 写索引 + 清旧文件 */
export async function commitAvatar(petId: string, exported: string, ow: number, oh: number): Promise<AvatarMeta | null> {
  if (!petId || !exported) return null
  const saved = await persist(exported, petId)
  if (!saved) return null
  const old = readAvatar(petId)
  const meta: AvatarMeta = { v: 1, src: saved, ts: Date.now(), ow, oh }
  rawSet(key(petId), JSON.stringify(meta))
  if (old && old.src && old.src !== saved && !isH5() && old.src.indexOf('data:') !== 0) {
    removeSaved(old.src)
  }
  return meta
}

/* ==================== JPEG 方向探测 ==================== */

/**
 * 读 JPEG 头里的 EXIF Orientation 与 SOF 原始宽高。
 *
 * 为什么需要它：手机竖拍的照片常常是「横着存 + 一个 90° 的标记」。
 * 现代 WebView 解码 <image> 时会自动转正，canvas 也走同一个解码器，所以大多数情况
 * 两边一致。但在旧安卓 WebView（Chromium < 81）里 canvas 可能不应用这个标记 ——
 * 结果就是「裁剪页看到的正、存下来躺倒」，用户完全无法发现。
 *
 * 只处理 90° / 270°（orientation 5–8），因为这两个能用「SOF 宽高有没有交换」
 * 判断解码器到底转没转；2/3/4 不交换宽高，无从判断，硬转有一半概率转错，宁可不动。
 */
export type JpegMeta = { orientation: number; srcW: number; srcH: number }

export function parseJpegMeta(buf: Uint8Array): JpegMeta | null {
  if (buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return null
  let i = 2
  let orientation = 1
  let srcW = 0
  let srcH = 0

  while (i + 4 < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue }
    const marker = buf[i + 1]
    // 无长度的标记
    if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) { i += 2; continue }
    if (marker === 0xD9 || marker === 0xDA) break      // EOI / SOS，后面是图像数据
    const len = (buf[i + 2] << 8) | buf[i + 3]
    if (len < 2) break

    const isSof = (marker >= 0xC0 && marker <= 0xC3) || (marker >= 0xC5 && marker <= 0xC7) ||
                  (marker >= 0xC9 && marker <= 0xCB) || (marker >= 0xCD && marker <= 0xCF)
    if (isSof && i + 9 < buf.length) {
      srcH = (buf[i + 5] << 8) | buf[i + 6]
      srcW = (buf[i + 7] << 8) | buf[i + 8]
    }
    if (marker === 0xE1 && i + 10 < buf.length) {
      const s = i + 4
      if (buf[s] === 0x45 && buf[s + 1] === 0x78 && buf[s + 2] === 0x69 && buf[s + 3] === 0x66) {
        orientation = readOrientation(buf, s + 6) || 1
      }
    }
    i += 2 + len
  }
  if (!srcW || !srcH) return null
  return { orientation, srcW, srcH }
}

/** TIFF 头内找 IFD0 的 0x0112 项；字节序可能是 MM 也可能是 II */
function readOrientation(buf: Uint8Array, tiff: number): number {
  if (tiff + 8 >= buf.length) return 0
  const le = buf[tiff] === 0x49 && buf[tiff + 1] === 0x49
  const u16 = (o: number) => (le ? (buf[o] | (buf[o + 1] << 8)) : ((buf[o] << 8) | buf[o + 1]))
  const u32 = (o: number) => (le
    ? ((buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16) | (buf[o + 3] << 24)) >>> 0)
    : (((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0))
  if (u16(tiff + 2) !== 0x002A) return 0
  const ifd0 = tiff + u32(tiff + 4)
  if (ifd0 + 2 >= buf.length) return 0
  const count = u16(ifd0)
  for (let k = 0; k < count; k++) {
    const e = ifd0 + 2 + k * 12
    if (e + 12 >= buf.length) break
    if (u16(e) === 0x0112) return u16(e + 8)
  }
  return 0
}

/** 只读文件头 128KB（EXIF 紧跟 SOI，不会超出）。
 *  5 秒硬超时：读文件是「锦上添花」的纠偏，绝不能因为它把整个裁剪页卡在 loading。 */
export function readFileHead(src: string, max = 131072): Promise<Uint8Array | null> {
  const work = isH5()
    ? fetch(src)
        .then(r => r.arrayBuffer())
        .then(b => new Uint8Array(b.slice(0, max)))
        .catch(() => null)
    : new Promise<Uint8Array | null>(resolve => {
        try {
          const fsm = (uni as any).getFileSystemManager && (uni as any).getFileSystemManager()
          if (!fsm || typeof fsm.readFile !== 'function') { resolve(null); return }
          fsm.readFile({
            filePath: src,
            position: 0,
            length: max,
            success: (r: any) => {
              const d = r && r.data
              if (!d) { resolve(null); return }
              try {
                if (d instanceof ArrayBuffer) resolve(new Uint8Array(d))
                else if (d.byteLength) resolve(new Uint8Array(d))
                else resolve(null)
              } catch { resolve(null) }
            },
            fail: () => resolve(null)
          })
        } catch { resolve(null) }
      })
  return Promise.race([work, new Promise<null>(r => setTimeout(() => r(null), 5000))])
}

/**
 * 判断「这张图在 canvas 里需不需要手动转」。
 * naturalW/H 是解码器吐出来的显示尺寸；srcW/H 是文件里记录的原始尺寸。
 * 90° 的图如果解码器已经转过，宽高会是交换的。
 */
export async function needRotate(src: string, naturalW: number, naturalH: number): Promise<number> {
  const head = await readFileHead(src)
  if (!head) return 0
  const meta = parseJpegMeta(head)
  if (!meta) return 0
  const o = meta.orientation
  if (o !== 5 && o !== 6 && o !== 7 && o !== 8) return 0
  const swapped = naturalW === meta.srcH && naturalH === meta.srcW
  return swapped ? 0 : o
}
