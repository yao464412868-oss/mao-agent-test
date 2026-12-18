import { t } from '../locale'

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
 * 亲密度、引擎配置……），导出成一段 JSON。引擎 Key 也在里面——它本来就是
 * 用户自己的东西，换机要带走；导出文本时界面会提示"里面含 API Key"。
 *
 * 没有原生壳（H5 预览、小程序）时自动退化成纯文本导出/导入，不报错。
 */

const PREFIX = 'cat_'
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

export function snapshot(): Snapshot {
  const s = ls()
  const keys: Record<string, string> = {}
  if (s) {
    try {
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i)
        if (!k || !k.startsWith(PREFIX)) continue
        if (k === AT_KEY || k === NAG_KEY || k === MANUAL_KEY || k === ARCHIVE_KEY) continue
        const v = s.getItem(k)
        if (v != null) keys[k] = v
      }
    } catch { /* 隐私模式 */ }
  }
  return { v: 1, app: 'maoyan', at: Date.now(), keys }
}

export function exportText(): string {
  return JSON.stringify(snapshot())
}

export type BackupStat = {
  count: number
  bytes: number
  /** 上次成功写进手机的时间（0 = 还没备份过） */
  at: number
  /** 上次用户主动备份的时间（0 = 还没主动备过） */
  manualAt: number
  /** 上次每周归档的时间（0 = 还没归档过） */
  archiveAt: number
  native: boolean
}

export function backupStat(): BackupStat {
  const snap = snapshot()
  let at = 0
  let manualAt = 0
  let archiveAt = 0
  try { at = Number(ls()?.getItem(AT_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { manualAt = Number(ls()?.getItem(MANUAL_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { archiveAt = Number(ls()?.getItem(ARCHIVE_KEY) || 0) || 0 } catch { /* 忽略 */ }
  let bytes = 0
  try { bytes = JSON.stringify(snap).length } catch { /* 忽略 */ }
  return { count: Object.keys(snap.keys).length, bytes, at, manualAt, archiveAt, native: nativeReady() }
}

/* ==================== 该提醒了吗 ==================== */

export type NagStat = {
  need: boolean
  /** 距离上一次成功落盘过了多少天 */
  days: number
  /** 上次成功落盘的时间（0 = 从没成功过） */
  at: number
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
  if (!s) return { need: false, days: 0, at: 0 }
  let at = 0
  let manualAt = 0
  let nagAt = 0
  try { at = Number(s.getItem(AT_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { manualAt = Number(s.getItem(MANUAL_KEY) || 0) || 0 } catch { /* 忽略 */ }
  try { nagAt = Number(s.getItem(NAG_KEY) || 0) || 0 } catch { /* 忽略 */ }
  // 还没开始计时（首启会写一次 MANUAL_KEY），别在第一天就催
  if (!manualAt) return { need: false, days: 0, at: 0 }
  const days = Math.floor((now - manualAt) / DAY_MS)
  if (days < NAG_DAYS) return { need: false, days, at }
  if (nagAt && now - nagAt < NAG_DAYS * DAY_MS) return { need: false, days, at }
  return { need: true, days, at }
}

/** 记下"已经提醒过"，七天内不再出现 */
export function markNagShown(now = Date.now()): void {
  try { ls()?.setItem(NAG_KEY, String(now)) } catch { /* 忽略 */ }
}

/** 用户自己复制了一段备份文本带出 App，也算主动备份 */
export function markManualBackup(now = Date.now()): void {
  try { ls()?.setItem(MANUAL_KEY, String(now)) } catch { /* 忽略 */ }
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
  let n = 0
  for (const k of Object.keys(keys)) {
    // 备份自己的记账不参与恢复：把旧的 MANUAL_KEY 搬回来，
    // 会让"七天没备份"的计时从一个过期时间点起算，一恢复就弹提醒。
    if (!k.startsWith(PREFIX) || k === AT_KEY || k === NAG_KEY || k === MANUAL_KEY || k === ARCHIVE_KEY) continue
    try { s.setItem(k, String((keys as any)[k])); n++ } catch { /* 单条失败不影响其它 */ }
  }
  return n
    ? { ok: true, count: n, msg: t('backup.b04', [n]) }
    : { ok: false, count: 0, msg: t('backup.b05') }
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
    const r = String(b.save(exportText()) || '')
    if (r === 'ok') {
      try { ls()?.setItem(AT_KEY, String(Date.now())) } catch { /* 忽略 */ }
      // 手动那次（silent=false）才算"用户自己存过一份"，自动落盘不算
      if (!silent) markManualBackup()
      maybeArchive()
      return { ok: true, msg: t('backup.b07') }
    }
    // 还没选过备份位置：交给界面去弹授权，别在这里瞎猜
    if (r === 'NEED_TREE') return { ok: false, msg: t('backup.b08'), needTree: true }
    return { ok: false, msg: r || '写入失败' }
  } catch (e: any) {
    return { ok: false, msg: String((e && e.message) || e) }
  }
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

let pickResolve: ((v: string) => void) | null = null

/**
 * 打开系统文件选择器，让用户自己挑那份备份。
 *
 * 为什么重装后非得点这一下：Android 11 起 App 只能读自己写进 MediaStore 的文件，
 * 卸载后文件的主人变成"无主"，新装的进程查不到、也打不开。系统没给任何
 * 免权限的口子，所以这里只能借用户这一下点击，把文件以 content:// 的方式交给我们。
 */
export function pickFromPhone(): Promise<string> {
  return new Promise(resolve => {
    const b = bridge()
    if (!b || typeof b.pickAndLoad !== 'function') { resolve(''); return }
    pickResolve = resolve
    ;(globalThis as any).__maoBackupPicked = (text: string) => {
      const fn = pickResolve
      pickResolve = null
      try { delete (globalThis as any).__maoBackupPicked } catch { /* 忽略 */ }
      if (fn) fn(String(text || ''))
    }
    try { b.pickAndLoad() } catch {
      const fn = pickResolve
      pickResolve = null
      if (fn) fn('')
    }
  })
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
    const skip = (k: any) => typeof k === 'string'
      && (k === AT_KEY || k === NAG_KEY || k === MANUAL_KEY || k === ARCHIVE_KEY)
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

  const raw = readFromPhone()
  if (!raw) return { restored: false }

  suspended = true
  const r = restoreFromText(raw)
  suspended = false
  if (!r.ok) return { restored: false }
  try { s.setItem('cat_restored_v1', '1') } catch { /* 忽略 */ }
  return { restored: true }
}
