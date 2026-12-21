import { t } from '../locale'
import { listMoments, getMomentMedia, putMomentMedia, pruneMomentMedia } from './moments'

/**
 * backup.ts —— 本机备份 / 恢复
 *
 * 解决两件事：
 *   1) 「导出备份 / 导入备份」：给用户一段文本，换手机、重装都能把猫带回来。
 *   2) 误卸载后的自动找回：卸载会连 /data/data 一起清空，所以真正管用的备份
 *      不能放在 App 私有目录——原生壳把快照写到手机公共文档目录
 *      （Documents/AI猫记/maoyan-backup.json），卸载不清理，重装首启自动读回。
 *
 * 快照的口径：所有 `cat_` 前缀的 localStorage 键（猫、聊天、记忆、提醒、打卡、
 * 亲密度、引擎配置……），导出成一段 JSON。**API Key 默认不带**——备份 zip 会
 * 发微信/网盘/蓝牙，Key 等于钱包，不能默认跟着出门；引擎的其它设置照带，
 * 用户明确要带（导出时勾上）才会保留。恢复时本机已填的 Key 也不会被备份清掉。
 *
 * 没有原生壳（H5 预览、小程序）时自动退化成纯文本导出/导入，不报错。
 */

const PREFIX = 'cat_'
/** 对话引擎配置（API Key 存放在它的 apiKey 字段里；备份默认抹掉这个字段） */
const ENGINE_KEY = 'cat_engine_v1'
/** 上次成功备份的时间，别放进快照递归 */
const AT_KEY = 'cat_backup_at_v1'
/**
 * 上次「用户主动备份」的时间。
 * 为什么单独记：每次聊天都会自动落盘一次，AT_KEY 因此永远是新鲜的，
 * 拿它算"多久没备份"永远算不出来。而真正值得提醒的，是用户多久没自己
 * 存一份了 —— 手机丢了、坏了，自动备份也跟着一起没了。
 */
const MANUAL_KEY = 'cat_backup_manual_v1'
/** 上次提醒过的时间：同一条提醒一周只出现一次，别天天烦人 */
const NAG_KEY = 'cat_backup_nag_v1'
/** 上次「每周归档」的时间：滚动备份只有一份，历史版本靠它攒 */
const ARCHIVE_KEY = 'cat_backup_archive_v1'
/** 「完全不联网」开关：本机设置，不随备份跨设备迁移（换机后按新机默认重新来） */
const OFFLINE_LOCK_KEY = 'cat_offline_lock_v1'
/**
 * 真实「主动备份成功」的时间（0 = 从没成功备份过）。
 * 与 MANUAL_KEY 的区别：MANUAL_KEY 首启就会写一次（用来给「N 天没备份」计时），
 * 不能拿它显示「上次备份」—— 那会把首次开机时间谎报成上次备份。
 */
const OK_KEY = 'cat_backup_ok_v1'
/** 系统通知心跳的运行态（done/pending）：属于本机，不进备份（配置 cat_heartbeat_cfg_v1 是偏好，随备份走） */
const HEART_RT_KEY = 'cat_heartbeat_v1'
/** 多少天没成功落盘才算"该看一眼备份了" */
const NAG_DAYS = 7
/** 每周留一份历史版本 */
const ARCHIVE_DAYS = 7
const DAY_MS = 86400000

export type Snapshot = {
  v: 1
  app: 'maoyan'
  at: number
  keys: Record<string, string>
}

function ls(): any {
  try { return (globalThis as any).localStorage || null } catch { return null }
}

/* ==================== 快照 ==================== */

/** 本机是否填过 API Key：备份弹层靠它决定要不要显示「带上 Key」开关和提醒 */
export function hasApiKey(): boolean {
  const s = ls()
  if (!s) return false
  try {
    const o = JSON.parse(String(s.getItem(ENGINE_KEY) || 'null'))
    return !!(o && typeof o.apiKey === 'string' && o.apiKey.trim())
  } catch { return false }
}

/**
 * 备份里引擎配置的 Key 处理：默认抹成空串，其余（引擎选择 / 模型 / 地址 / 是否允许回落）原样保留。
 * 保留整个 cat_engine_v1 键（只是 apiKey 为空）而不是删键——恢复时引擎设置还在，
 * 新手机只需要补填 Key 就能继续用同一个模型。
 */
function scrubEngineKey(raw: string, include: boolean): string {
  if (include) return raw
  try {
    const o = JSON.parse(raw)
    if (!o || typeof o !== 'object') return raw
    if (typeof o.apiKey !== 'string' || !o.apiKey.trim()) return raw
    o.apiKey = ''
    return JSON.stringify(o)
  } catch { return raw }
}

export function snapshot(opts: { includeApiKey?: boolean } = {}): Snapshot {
  const include = opts.includeApiKey === true
  const s = ls()
  const keys: Record<string, string> = {}
  if (s) {
    try {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i)
        if (!k || !k.startsWith(PREFIX)) continue
        if (k === AT_KEY || k === NAG_KEY || k === MANUAL_KEY || k === ARCHIVE_KEY || k === OFFLINE_LOCK_KEY || k === OK_KEY || k === HEART_RT_KEY) continue
        const v = s.getItem(k)
        if (v != null) keys[k] = k === ENGINE_KEY ? scrubEngineKey(v, include) : v
      }
    } catch { /* 隐私模式 */ }
  }
  return { v: 1, app: 'maoyan', at: Date.now(), keys }
}

/** 备份文本。默认不带 API Key；只有用户明确勾了「同时导出 API Key」才 includeApiKey=true */
export function exportText(includeApiKey = false): string {
  return JSON.stringify(snapshot({ includeApiKey: !!includeApiKey }))
}

export type BackupStat = {
  count: number
  bytes: number
  /** 上次自动落盘写进手机的时间（0 = 还没写过） */
  at: number
  /** 上次用户主动备份成功的时间（0 = 从没主动备过；首启不写它） */
  manualAt: number
  /** 真实主动备份成功的时间（0 = 从没成功备份过；界面上的「上次备份」只认它） */
  okAt: number
  everBackedUp: boolean
  /** 上次每周归档的时间（0 = 还没归档过） */
  archiveAt: number
  native: boolean
}

export function backupStat(): BackupStat {
  const snap = snapshot()
  let at = 0
  let manualAt = 0
  let okAt = 0
  let archiveAt = 0
  try { at = Number(ls()?.getItem(AT_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { manualAt = Number(ls()?.getItem(MANUAL_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { okAt = Number(ls()?.getItem(OK_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { archiveAt = Number(ls()?.getItem(ARCHIVE_KEY) || 0) || 0 } catch { /* 忽略 */ }
  let bytes = 0
  try { bytes = JSON.stringify(snap).length } catch { /* 忽略 */ }
  return { count: Object.keys(snap.keys).length, bytes, at, manualAt, okAt, everBackedUp: okAt > 0, archiveAt, native: nativeReady() }
}

/** 本机有没有「真实的养猫记录」：不是空壳，或者档案里填过任何东西（填完向导也值得备份） */
export function hasUserData(): boolean {
  try { if (!isFreshLocal()) return true } catch { /* 保守按空壳处理 */ }
  try {
    const raw = ls()?.getItem('cat_pets_v1')
    if (raw) {
      const idx = JSON.parse(raw)
      const pets = Array.isArray(idx && idx.pets) ? idx.pets : []
      for (const pt of pets) {
        const pf = (pt && pt.profile) || {}
        if ((pf.gender && pf.gender !== 'unknown') || (pf.age && pf.age !== 'unknown')
          || (pf.neutered && pf.neutered !== 'unknown') || (pf.breed && String(pf.breed).trim())) return true
      }
    }
  } catch { /* 忽略 */ }
  return false
}

/* ==================== 该提醒了吗 ==================== */

export type NagStat = {
  need: boolean
  /** 距离上一次主动备份（或首启用时点）过了多少天 */
  days: number
  /** 上次成功落盘的时间（0 = 从没成功过） */
  at: number
  /** 从没成功备份过（首次提醒的文案要不一样） */
  firstTime: boolean
}

/**
 * 判断要不要提醒用户备份。
 *
 * 比的是「上次用户主动备份」的时间，不是「文件最后一次被写」的时间：
 * 自动备份每改一次数据就重写一次，后者永远是新鲜的，拿它算永远算不出"多久没备份"。
 * 所以只在这里提醒一件事——你很久没自己存一份了，手机要是丢了，自动备份也跟着没。
 *
 * 提醒过就记一笔，七天内不再提；用户备份成功后时间刷新，这条自然消失。
 */
export function backupNag(now = Date.now()): NagStat {
  const s = ls()
  if (!s) return { need: false, days: 0, at: 0, firstTime: true }
  let at = 0
  let manualAt = 0
  let nagAt = 0
  let okAt = 0
  try { at = Number(s.getItem(AT_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { manualAt = Number(s.getItem(MANUAL_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { nagAt = Number(s.getItem(NAG_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { okAt = Number(s.getItem(OK_KEY) || 0) || 0 } catch { /* 忽略 */ }
  const firstTime = !okAt
  // 还没开始计时（首启会写一次 MANUAL_KEY），别在第一天就催
  if (!manualAt) return { need: false, days: 0, at, firstTime }
  const days = Math.floor((now - manualAt) / DAY_MS)
  // 没有任何真实记录（全新安装 / 刚清空）：空壳没什么可备的，不催
  try { if (!hasUserData()) return { need: false, days, at, firstTime } } catch { /* 判断失败按原逻辑 */ }
  if (days < NAG_DAYS) return { need: false, days, at, firstTime }
  if (nagAt && now - nagAt < NAG_DAYS * DAY_MS) return { need: false, days, at, firstTime }
  return { need: true, days, at, firstTime }
}

/** 记下"已经提醒过"，七天内不再出现 */
export function markNagShown(now = Date.now()): void {
  try { ls()?.setItem(NAG_KEY, String(now)) } catch { /* 忽略 */ }
}

/** 真实备份成功（导出文件 / 复制备份文本 / 向导存一份）时调用：刷新计时点 + 记下「真的备过」 */
export function markManualBackup(now = Date.now()): void {
  try { ls()?.setItem(MANUAL_KEY, String(now)); ls()?.setItem(OK_KEY, String(now)) } catch { /* 忽略 */ }
}

/* ==================== 恢复 ==================== */

export type RestoreResult = { ok: boolean; count: number; msg: string }

/**
 * 把备份文本写回 localStorage。
 * 只认 `cat_` 前缀，别的键一概不碰——用户随手贴一段无关 JSON 也不会污染存储。
 */
export function restoreFromText(text: string): RestoreResult {
  let obj: any = null
  try { obj = JSON.parse(String(text || '')) } catch { return { ok: false, count: 0, msg: t('backup.b01') } }
  const keys = obj && obj.keys
  if (!keys || typeof keys !== 'object') { return { ok: false, count: 0, msg: t('backup.b02') } }
  const s = ls()
  if (!s) return { ok: false, count: 0, msg: t('backup.b03') }
  // 动手覆盖之前，先把眼前这份拍下来。选错文件、文件其实是空的，
  // 都还有地方退回去——微信和 Obsidian 恢复前都是这么做的。
  snapshotBeforeRestore()
  // 先清掉「本机有、备份里没有」的 cat_ 键（上一台/上一次数据多出来的猫、头像、
  // 草稿、分域数据等）。原来只覆盖同名键，旧的按猫键会残留在存储里 ——
  // 真机上从模拟器导入后实测残留过 old pet 的 profile/avatar 键。
  try {
    const stale: string[] = []
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i)
      if (!k || !k.startsWith(PREFIX)) continue
      // 备份自己的记账 + 本机偏好（离线锁）+ 心跳运行态：永远不算「本机多出来的脏键」
      if (k === AT_KEY || k === NAG_KEY || k === MANUAL_KEY || k === ARCHIVE_KEY || k === OK_KEY || k === OFFLINE_LOCK_KEY || k === HEART_RT_KEY) continue
      // 引擎配置永远不清：备份里没有这个键时，本机已填的 Key 不能跟着丢
      if (!Object.prototype.hasOwnProperty.call(keys, k) && k !== ENGINE_KEY) stale.push(k)
    }
    for (const k of stale) { try { s.removeItem(k) } catch { /* 忽略 */ } }
  } catch { /* 忽略 */ }
  let n = 0
  for (const k of Object.keys(keys)) {
    // 备份自己的记账不参与恢复：把旧的 MANUAL_KEY 搬回来，
    // 会让"七天没备份"的计时从一个过期时间点起算，一恢复就弹提醒。
    if (!k.startsWith(PREFIX) || k === AT_KEY || k === NAG_KEY || k === MANUAL_KEY || k === ARCHIVE_KEY || k === OK_KEY || k === OFFLINE_LOCK_KEY || k === HEART_RT_KEY) continue
    try {
      const v = k === ENGINE_KEY ? mergeEngineKey(String((keys as any)[k]), s) : String((keys as any)[k])
      s.setItem(k, v); n++
    } catch { /* 单条失败不影响其它 */ }
  }
  return n
    ? { ok: true, count: n, msg: t('backup.b04', [n]) }
    : { ok: false, count: 0, msg: t('backup.b05') }
}

/**
 * 恢复引擎配置时的 Key 合并规则：
 *   1. 本机已经填了 Key → 保留本机的（备份默认不带 Key，不能一恢复把本机的清空；
 *      旧备份带来的另一把 Key 也不覆盖本机这把）
 *   2. 本机没填、备份里带了（老备份 / 用户勾了「同时导出 API Key」）→ 接过来
 *   3. 两边都没有 → 空着，界面会提醒去重填
 * 引擎 / 模型 / 地址等其余字段仍以备份为准（换机时设置跟着走）。
 */
function mergeEngineKey(incomingRaw: string, s: any): string {
  try {
    const inc = JSON.parse(incomingRaw)
    if (!inc || typeof inc !== 'object') return incomingRaw
    let local: any = null
    try { local = JSON.parse(String(s.getItem(ENGINE_KEY) || 'null')) } catch { /* 本机没有或坏了 */ }
    const localKey = local && typeof local.apiKey === 'string' ? local.apiKey : ''
    const inKey = typeof inc.apiKey === 'string' ? inc.apiKey : ''
    inc.apiKey = localKey.trim() ? localKey : (inKey.trim() ? inKey : '')
    return JSON.stringify(inc)
  } catch { return incomingRaw }
}

/** 恢复前快照：写进 文档/AI猫记/版本/恢复前-*.json，只保留最近 3 份 */
function snapshotBeforeRestore(): void {
  const b = bridge()
  if (!b || typeof b.saveVersioned !== 'function') return
  const s = ls()
  if (!s || !s.getItem('cat_pets_v1')) return   // 空库里没有可保护的东西
  try { b.saveVersioned(exportText(), 'before') } catch { /* 拍不下来也照样恢复 */ }
}

/* ==================== 原生桥 ==================== */

function bridge(): any {
  const nb = (globalThis as any).NativeBackup
  return nb && typeof nb.save === 'function' ? nb : null
}

export function nativeReady(): boolean {
  return !!bridge()
}

/** 写到手机公共文档目录；失败返回原因，交给界面原样显示 */
/** 备份目录是否已授权（重装后为 false，需要用户点一次） */
export function treeReady(): boolean {
  const b = bridge()
  if (!b || typeof b.treeReady !== 'function') return false
  try { return !!b.treeReady() } catch { return false }
}

let treeResolve: ((ok: boolean) => void) | null = null

/**
 * 弹系统目录选择器，等用户选完。
 *
 * 为什么要授权「文件夹」而不是「文件」：文件夹授权是持久的、且不绑定安装身份。
 * 拿到之后 App 就能自己读、自己挑最新、也能删干净——包括上一安装写下的文件。
 * 这是 MediaStore 时代做不到的（换安装就失联）。
 */
export function requestTree(): Promise<boolean> {
  return new Promise(resolve => {
    const b = bridge()
    if (!b || typeof b.pickTree !== 'function') { resolve(false); return }
    treeResolve = resolve
    ;(globalThis as any).__maoTreePicked = (ok: boolean) => {
      const fn = treeResolve
      treeResolve = null
      try { delete (globalThis as any).__maoTreePicked } catch { /* 忽略 */ }
      if (fn) fn(!!ok)
    }
    try { b.pickTree() } catch {
      const fn = treeResolve
      treeResolve = null
      if (fn) fn(false)
    }
  })
}

export function saveToPhone(silent = false): { ok: boolean; msg: string; needTree?: boolean } {
  /**
   * 刚清空过就别自动写。
   *
   * 自动备份是挂在 localStorage.setItem 上的，不经过 bootBackup，
   * 所以抑制必须放在这里：清空后页面重载会重建默认猫、写一堆键，
   * 1.5 秒后自动备份就把这份空壳写回文档目录 —— 用户刚点完"彻底清除"，
   * 一回头发现又冒出一份文件，会认为根本没删干净（实测就是这样）。
   * 只挡自动的（silent=true）；用户主动点备份仍然照常。
   */
  if (silent) {
    try {
      const s = ls()
      const clearedAt = Number(s?.getItem('cat_cleared_at') || 0)
      if (clearedAt && Date.now() - clearedAt < 120000) {
        return { ok: false, msg: 'skip-after-clear' }
      }
    } catch { /* 忽略 */ }
  }
  const b = bridge()
  if (!b) return { ok: false, msg: t('backup.b06') }
  try {
    // ① 老用户已授权「文档」目录：照旧把文字 json 写过去（自动备份/周归档/恢复前快照都还在这里）
    if (treeReady()) {
      const r = String(b.save(exportText()) || '')
      if (r === 'ok') {
        try { ls()?.setItem(AT_KEY, String(Date.now())) } catch { /* 忽略 */ }
        // 手动那次（silent=false）才算"用户自己存过一份"，自动落盘不算
        if (!silent) markManualBackup()
        maybeArchive()
        return { ok: true, msg: t('backup.b07') }
      }
      if (r !== 'NEED_TREE') return { ok: false, msg: r || '写入失败' }
    }
    // ② 新用户不弹授权：壳支持「下载」就把自动备份文字写进 下载/AI猫记/自动备份.json
    //    （换机靠「导出备份」的 AI猫记备份.zip；这里保证自动那套不静默失效）
    if (typeof b.saveAutoText === 'function') {
      const r2 = String(b.saveAutoText(exportText()) || '')
      if (r2 === 'ok') {
        try { ls()?.setItem(AT_KEY, String(Date.now())) } catch { /* 忽略 */ }
        if (!silent) markManualBackup()
        return { ok: true, msg: t('backup.b07') }
      }
      if (r2 !== 'NO_MEDIA') return { ok: false, msg: r2 || '写入失败' }
    }
    // ③ 老壳（Android 9 及以下）：仍请用户选一次备份文件夹
    return { ok: false, msg: t('backup.b08'), needTree: true }
  } catch (e: any) {
    return { ok: false, msg: String((e && e.message) || e) }
  }
}

/** 壳是否支持免授权存进手机「下载」（Android 10+） */
export function downloadReady(): boolean {
  const b = bridge()
  if (!b || typeof b.downloadReady !== 'function') return false
  try { return !!b.downloadReady() } catch { return false }
}

function pkgFromEnvelope(raw: string): BackupPackage | null {
  if (!raw || raw === 'NEED_TREE' || raw === 'NO_MEDIA') return null
  try {
    const o = JSON.parse(raw)
    return {
      kind: o && o.kind === 'zip' ? 'zip' : 'json',
      name: String((o && o.name) || ''),
      text: String((o && o.text) || ''),
      photos: o && Array.isArray(o.photos) ? o.photos.map(String) : [],
      where: String((o && o.where) || '')
    }
  } catch { return null }
}

/** 读手机「下载」里自己导出的 zip（或自动备份 json）。没有返回 null */
export function readDownloadPackage(): BackupPackage | null {
  const b = bridge()
  if (!b || typeof b.loadDownloadPackage !== 'function') return null
  try {
    const r = pkgFromEnvelope(String(b.loadDownloadPackage() || ''))
    return r && r.text ? { ...r, where: 'downloads' } : null
  } catch { return null }
}

/** 系统分享面板发「下载」里的 AI猫记备份.zip：'ok' | 'none'（没导出过） | 'unsupported'（老壳） */
export function shareZipFile(): 'ok' | 'none' | 'unsupported' {
  const b = bridge()
  if (!b || typeof b.shareZip !== 'function') return 'unsupported'
  try { return String(b.shareZip() || 'none') === 'ok' ? 'ok' : 'none' } catch { return 'none' }
}

export function readFromPhone(): string {
  try {
    const b = bridge()
    if (!b) return ''
    const v = String(b.load() || '')
    // 未授权时原生回的是状态码，不是内容。别把它当成备份文本传给 JSON.parse
    return v === 'NEED_TREE' ? '' : v
  } catch { return '' }
}

/* ==================== 完整备份（zip：文字 + 照片/视频） ==================== */

export type PickedBackup = {
  text: string
  kind: 'zip' | 'json'
  name: string
  photos: string[]
  err?: string
}

/** 备份内容摘要：从快照文本算出来，给界面显示「包含什么 / 备份于何时」 */
export type BackupPreview = {
  at: number
  keys: number
  pets: string[]
  health: number
  reminders: number
  rx: number
  expenses: number
  moments: number
  memories: number
  chat: number
}

/**
 * 本机是不是「全新空数据」（刚装/刚清空）：≤1 只猫且没有任何记录。
 * 换机提示（首页）、数据备份页新机版、面对面发送前的旧备份保护都用它。
 */
export function isFreshLocal(): boolean {
  const p = previewText(exportText())
  if (!p) return false
  return p.pets.length <= 1 && p.health === 0 && p.reminders === 0 && p.rx === 0 && p.expenses === 0 && p.moments === 0 && p.chat <= 4
}

export function previewText(text: string): BackupPreview | null {
  try {
    const obj = JSON.parse(String(text || ''))
    const keys = obj && obj.keys
    if (!keys || typeof keys !== 'object') return null
    const J = (k: string, d: any) => { try { const v = keys[k]; return v == null ? d : JSON.parse(v) } catch { return d } }
    const sum = (o: any) => { let n = 0; try { for (const k of Object.keys(o || {})) n += Array.isArray(o[k]) ? o[k].length : 0 } catch { /* 忽略 */ } return n }
    const pets = (J('cat_pets_v1', { pets: [] }).pets || []).map((p: any) => String(p && p.name || '')).filter(Boolean)
    const he = J('cat_health_v1', [])
    const rx = J('cat_rx_v1', [])
    const mo = J('cat_moments_v1', [])
    const ch = J('cat_chat_v1', [])
    return {
      at: Number(obj.at) || 0,
      keys: Object.keys(keys).length,
      pets,
      health: Array.isArray(he) ? he.length : 0,
      reminders: sum(J('cat_reminders_v2', { byPet: {} }).byPet),
      rx: Array.isArray(rx) ? rx.length : 0,
      expenses: sum(J('cat_expenses_v2', { byPet: {} }).byPet),
      moments: Array.isArray(mo) ? mo.length : 0,
      memories: sum(J('cat_memories_v2', { byPet: {} }).byPet) + (Array.isArray(J('cat_owner_memories_v1', [])) ? J('cat_owner_memories_v1', []).length : 0),
      chat: Array.isArray(ch) ? ch.length : 0
    }
  } catch { return null }
}

export type BackupPackage = { kind: 'zip' | 'json'; name: string; text: string; photos: string[]; where?: string }

/** 读 文档/AI猫记 里的主备份完整包（优先 zip；没有则文字 json）。没授权/没有返回 null */
export function readMainPackage(): BackupPackage | null {
  const b = bridge()
  if (!b) return null
  try {
    if (typeof b.loadPackage === 'function') {
      const p = pkgFromEnvelope(String(b.loadPackage() || ''))
      if (p && p.text) return p
    } else {
      const txt = readFromPhone()
      if (txt) return { kind: 'json', name: '', text: txt, photos: [] }
    }
    // 文档目录没有 → 看「下载」里自己导出的完整备份
    return readDownloadPackage()
  } catch { return null }
}

/** Java 最近一次解 zip 出来的媒体条目名（bootBackup 用来异步补写 IndexedDB） */
export function readPendingMediaNames(): string[] {
  const b = bridge()
  if (!b || typeof b.photoNames !== 'function') return []
  try {
    const a = JSON.parse(String(b.photoNames() || '[]'))
    return Array.isArray(a) ? a.map(String) : []
  } catch { return [] }
}

const MIME_OF_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4'
}
const EXT_OF_MIME: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/mp4; codecs=avc1': 'mp4'
}
function extOfBlob(blob: Blob): string {
  const ty = String(blob.type || '').toLowerCase().split(';')[0].trim()
  return EXT_OF_MIME[ty] || 'bin'
}

/** 把一条备份文本 + 媒体名组装成返回值（手动文本没有媒体） */
function mkPicked(text: string, meta: any): PickedBackup {
  return {
    text: String(text || ''),
    kind: meta && meta.kind === 'zip' ? 'zip' : 'json',
    name: meta && meta.name ? String(meta.name) : '',
    photos: meta && Array.isArray(meta.photos) ? meta.photos.map(String) : [],
    err: meta && meta.err ? String(meta.err) : ''
  }
}

let pickResolve: ((v: PickedBackup) => void) | null = null

/**
 * 打开系统文件选择器，让用户自己挑那份备份（.zip 完整包 或 .json 文字备份）。
 * 系统选择器只给本次点击的 content:// 权限，所以从别的设备/微信存来的包也能读。
 */
export function pickFromPhone(): Promise<PickedBackup> {
  return new Promise(resolve => {
    const b = bridge()
    if (!b || typeof b.pickAndLoad !== 'function') { resolve(mkPicked('', null)); return }
    pickResolve = resolve
    ;(globalThis as any).__maoBackupPicked = (text: string, metaJson?: string | null) => {
      const fn = pickResolve
      pickResolve = null
      try { delete (globalThis as any).__maoBackupPicked } catch { /* 忽略 */ }
      let meta: any = null
      try { meta = metaJson ? JSON.parse(String(metaJson)) : null } catch { meta = null }
      if (fn) fn(mkPicked(text, meta))
    }
    try { b.pickAndLoad() } catch {
      const fn = pickResolve
      pickResolve = null
      if (fn) fn(mkPicked('', null))
    }
  })
}

/** 收集要打进 zip 的媒体：media/<momentId>__full.<ext> / __thumb.<ext> */
async function collectMediaForBackup(): Promise<{ name: string; blob: Blob }[]> {
  const out: { name: string; blob: Blob }[] = []
  try {
    for (const m of listMoments(true)) {
      if (!m || !m.id) continue
      const media = await getMomentMedia(m.id)
      if (!media) continue
      if (media.full && media.full.size > 0) out.push({ name: 'media/' + m.id + '__full.' + extOfBlob(media.full), blob: media.full })
      if (media.thumb && media.thumb.size > 0) out.push({ name: 'media/' + m.id + '__thumb.' + extOfBlob(media.thumb), blob: media.thumb })
    }
  } catch { /* 单张失败不影响整体 */ }
  return out
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const fr = new FileReader()
      fr.onload = () => {
        const s = String(fr.result || '')
        const i = s.indexOf(',')
        resolve(i >= 0 ? s.slice(i + 1) : '')
      }
      fr.onerror = () => reject(new Error('read blob failed'))
      fr.readAsDataURL(blob)
    } catch (e) { reject(e) }
  })
}

const ZIP_CHUNK_B64 = 384 * 1024 // 必须是 4 的倍数，每块可独立 base64 解码

/**
 * 把完整备份（文字 + 照片/视频）打包成 zip 写到 文档/AI猫记/AI猫记备份.zip。
 * 文字 json 由调用方先经 saveToPhone() 写好；这里只负责 zip。
 */
export async function saveFullZip(onProgress?: (done: number, total: number) => void, includeApiKey = false): Promise<{ ok: boolean; msg: string; media: number; moments: number; needTree?: boolean }> {
  const b = bridge()
  if (!b || typeof b.zipBegin !== 'function' || typeof b.zipFinish !== 'function') return { ok: false, msg: 'NO_ZIP', media: 0, moments: 0 }
  // 新流程不依赖文档目录授权：有免授权「下载」就直接打（原来这里只看 treeReady，
  // 清过数据/没授权的机器会误报 NEED_TREE 去弹目录选择器 —— 小白卡在这一步）
  if (!treeReady() && !downloadReady()) return { ok: false, msg: 'NEED_TREE', media: 0, moments: 0, needTree: true }
  let media = 0
  try {
    const files = await collectMediaForBackup()
    const ids = new Set<string>()
    for (const f of files) { const m = /^media\/([A-Za-z0-9_\-]+)__/.exec(f.name); if (m) ids.add(m[1]) }
    b.zipBegin(exportText(!!includeApiKey))
    for (let i = 0; i < files.length; i++) {
      try { onProgress?.(i, files.length) } catch { /* 忽略 */ }
      const b64 = await blobToBase64(files[i].blob)
      const r0 = String(b.zipEntryBegin(files[i].name) || '')
      if (r0 !== 'ok') { try { b.zipAbort && b.zipAbort() } catch { /* 忽略 */ } ; return { ok: false, msg: r0 || '打包失败', media, moments: ids.size } }
      for (let off = 0; off < b64.length; off += ZIP_CHUNK_B64) {
        const chunk = b64.slice(off, off + ZIP_CHUNK_B64)
        const last = off + ZIP_CHUNK_B64 >= b64.length
        const r1 = String(b.zipEntryChunk(chunk, last) || '')
        if (r1 !== 'ok') { try { b.zipAbort && b.zipAbort() } catch { /* 忽略 */ } ; return { ok: false, msg: r1 || '打包失败', media, moments: ids.size } }
      }
      media++
    }
    try { onProgress?.(files.length, files.length) } catch { /* 忽略 */ }
    const rf = String(b.zipFinish() || '')
    if (rf === 'NEED_TREE') return { ok: false, msg: 'NEED_TREE', media, moments: ids.size, needTree: true }
    if (rf !== 'ok') return { ok: false, msg: rf || '写入失败', media, moments: ids.size }
    // 完整备份成功 = 用户主动备过一份：刷新「多久没自己备份」的起算点（向导最后一步也走这里）
    try { markManualBackup() } catch { /* 忽略 */ }
    return { ok: true, msg: 'ok', media, moments: ids.size }
  } catch (e: any) {
    try { b.zipAbort && b.zipAbort() } catch { /* 忽略 */ }
    return { ok: false, msg: String((e && e.message) || e), media, moments: 0 }
  }
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const n = bin.length
  const u = new Uint8Array(n)
  for (let i = 0; i < n; i++) u[i] = bin.charCodeAt(i)
  return u
}

/**
 * 把 Java 解出来的媒体写回 IndexedDB。
 * names 来自 zip 的条目名（media/<id>__full.jpg 等）；分块向原生取 base64，再拼 Blob 入库。
 */
export async function hydrateMedia(names: string[]): Promise<{ files: number; ids: number }> {
  const b = bridge()
  if (!b || typeof b.photoChunk !== 'function' || !Array.isArray(names) || !names.length) return { files: 0, ids: 0 }
  const CHUNK = 384 * 1024
  const grouped: Record<string, { full?: Blob; thumb?: Blob }> = {}
  let files = 0
  for (const nm of names) {
    const m = /^media\/([A-Za-z0-9_\-]+)__(full|thumb)\.([a-z0-9]{2,5})$/.exec(String(nm))
    if (!m) continue
    const id = m[1]
    const which = m[2] as 'full' | 'thumb'
    const ext = m[3]
    const parts: string[] = []
    let off = 0
    for (let guard = 0; guard < 3000; guard++) {
      const c = String(b.photoChunk(nm, off, CHUNK) || '')
      if (!c) break
      parts.push(c)
      off += CHUNK
    }
    if (!parts.length) continue
    try {
      const u8 = b64ToBytes(parts.join(''))
      const blob = new Blob([u8], { type: MIME_OF_EXT[ext] || 'application/octet-stream' })
      if (blob.size <= 0) continue
      grouped[id] = grouped[id] || {}
      grouped[id][which] = blob
      files++
    } catch { /* 单张失败跳过 */ }
  }
  let ids = 0
  for (const id of Object.keys(grouped)) {
    const ok = await putMomentMedia(id, grouped[id].full || null, grouped[id].thumb || null)
    if (ok) ids++
  }
  return { files, ids }
}

/** 恢复文字后：把 IndexedDB 里「新数据里没有的」旧媒体清掉（只留 cat_moments_v1 里还在的 id） */
export async function pruneRestoredMedia(): Promise<number> {
  try {
    const ids = listMoments(true).map(m => m.id)
    return await pruneMomentMedia(ids)
  } catch { return 0 }
}


/* ==================== 自动备份 ==================== */

let timer: any = null
let suspended = false

/**
 * 每周留一份历史版本（文档/AI猫记/版本/周备份-YYYYMMDD.json，保留 4 份）。
 *
 * 为什么要有：主备份是一份滚动覆盖的文件，它只保证"至少有一份最新的"，
 * 一旦某次写进去的已经是坏数据（清空记录、改坏猫名、导入错文件），
 * 这份唯一的备份就跟着坏了。留四周历史，才有"退回上周"的余地。
 *
 * 检查很便宜（读一个时间戳），所以挂在每次落盘之后顺手看一眼，
 * 真正写文件一周最多一次。
 */
export function maybeArchive(now = Date.now()): boolean {
  const b = bridge()
  if (!b || typeof b.saveVersioned !== 'function') return false
  const s = ls()
  if (!s) return false
  let at = 0
  try { at = Number(s.getItem(ARCHIVE_KEY) || 0) || 0 } catch { /* 忽略 */ }
  if (at && now - at < ARCHIVE_DAYS * DAY_MS) return false
  if (!s.getItem('cat_pets_v1')) return false   // 空壳别归档
  try {
    const r = String(b.saveVersioned(exportText(), 'week') || '')
    if (r !== 'ok') return false
    s.setItem(ARCHIVE_KEY, String(now))
    return true
  } catch { return false }
}

function scheduleAutoSave(): void {
  if (suspended) return
  if (timer) clearTimeout(timer)
  // 聊天一条条落库，别每写一次就落盘；攒 1.5s 再写
  timer = setTimeout(() => {
    timer = null
    saveToPhone(true)
  }, 1500)
}

/**
 * 挂到 localStorage 的写入上：任何 `cat_` 键变更都触发一次延迟备份。
 * 打补丁而不是逐个业务点埋——新增功能忘了埋就丢数据，这里不用管谁在写。
 */
export function patchAutoSave(): void {
  const s = ls()
  if (!s) return
  try {
    const proto: any = Object.getPrototypeOf(s)
    if (!proto || proto.__maoBackupPatched) return
    const origSet = proto.setItem
    const origRemove = proto.removeItem
    // AT / NAG / MANUAL / ARCHIVE 是备份自己的记账，写它们不该再触发一次备份
    // 心跳运行态每次 sync 都会重写：它触发自动备份只会空转；备份记账类同理
    const skip = (k: any) => typeof k === 'string'
      && (k === AT_KEY || k === NAG_KEY || k === MANUAL_KEY || k === ARCHIVE_KEY || k === OK_KEY || k === HEART_RT_KEY)
    proto.setItem = function (k: string, v: string) {
      origSet.call(this, k, v)
      if (typeof k === 'string' && k.startsWith(PREFIX) && !skip(k)) scheduleAutoSave()
    }
    proto.removeItem = function (k: string) {
      origRemove.call(this, k)
      if (typeof k === 'string' && k.startsWith(PREFIX) && !skip(k)) scheduleAutoSave()
    }
    proto.__maoBackupPatched = true
  } catch { /* 改不动就算了，还有手动备份 */ }
}

/** 退到后台/离开页面时立刻落盘，别等 1.5s 的防抖 */
export function flushAutoSave(): void {
  if (timer) { clearTimeout(timer); timer = null }
  saveToPhone(true)
}

/**
 * 启动时调用（main.ts，早于任何业务读存储）：
 *   - 没有任何猫数据 = 刚装回来 → 尝试从手机文档目录读回上次的备份
 *   - 有数据 = 老用户 → 只开自动备份，绝不覆盖
 */
export function bootBackup(): { restored: boolean } {
  const s = ls()
  patchAutoSave()
  if (!s) return { restored: false }

  /**
   * 刚清空过就别自动备份。
   *
   * 清空会删掉 cat_pets_v1，紧接着页面 reload，migrateIfNeeded 又建一只默认猫，
   * 自动备份立刻把这份"空壳"写回文档目录 —— 用户刚点完"彻底清除"，
   * 一回头发现目录里又多了一份文件，会认为根本没删干净。
   * 给两分钟冷静期：这期间不自动写、不归档，用户主动点备份仍然可以。
   */
  try {
    const clearedAt = Number(s.getItem('cat_cleared_at') || 0)
    if (clearedAt && Date.now() - clearedAt < 120000) {
      return { restored: false }
    }
  } catch { /* 忽略 */ }

  // 七天提醒的起算点：老用户第一次跑到这一版时从今天开始算，
  // 不会一升级就弹"你 400 天没备份了"
  try {
    if (!s.getItem(MANUAL_KEY)) s.setItem(MANUAL_KEY, String(Date.now()))
  } catch { /* 忽略 */ }

  try {
    const doc: any = (globalThis as any).document
    if (doc && doc.addEventListener) {
      doc.addEventListener('visibilitychange', () => {
        if (doc.visibilityState === 'hidden') flushAutoSave()
      })
      ;(globalThis as any).addEventListener?.('pagehide', flushAutoSave)
    }
  } catch { /* 忽略 */ }

  if (!bridge()) return { restored: false }
  if (s.getItem('cat_pets_v1')) {
    // 老用户升级上来先补一份周备份，别等到下周才有历史版本
    maybeArchive()
    return { restored: false }   // 老用户，别动
  }

  // 优先完整包（文档 zip / 「下载」里的 zip），都没有再退回旧文字主备份
  let raw = ''
  try {
    const pkg = readMainPackage()
    if (pkg && pkg.text) raw = pkg.text
  } catch { /* 忽略 */ }
  if (!raw) raw = readFromPhone()
  if (!raw) return { restored: false }

  suspended = true
  const r = restoreFromText(raw)
  suspended = false
  if (!r.ok) return { restored: false }
  try { s.setItem('cat_restored_v1', '1') } catch { /* 忽略 */ }
  // 完整备份 zip：原生侧已把媒体解到私有目录（load() 里做的），这里异步取回写 IndexedDB；
  // 写完重载一次，让页面直接带上照片（重载后本地已有 cat_pets_v1，不会再进这段，不会循环）。
  try {
    const names = readPendingMediaNames()
    if (names.length) {
      void hydrateMedia(names).then(async res => {
        try { await pruneRestoredMedia() } catch { /* 忽略 */ }
        if (res.ids > 0) setTimeout(() => { try { (globalThis as any).location?.reload() } catch { /* 忽略 */ } }, 120)
      }).catch(() => { /* 忽略 */ })
    } else {
      void pruneRestoredMedia()
    }
  } catch { /* 忽略 */ }
  return { restored: true }
}
