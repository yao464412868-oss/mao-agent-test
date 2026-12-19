/**
 * nearby.ts —— 「面对面传备份」的 H5 侧桥接（原生实现见 NativeNearby.java）
 *
 * 原生通过 window.__nearbyEvent(JSON串) 把状态推上来：
 *   发送：waiting / request / sending / done / error
 *   接收：scanning / devices / code / receiving / received / error
 * 这里只做薄的封装 + 事件分发，零依赖；H5 预览没有原生桥时 available() 返回 false。
 */

export type NearbyEvent = {
  dir: 'send' | 'recv'
  state: string
  [k: string]: any
}

type Listener = (e: NearbyEvent) => void
const listeners = new Set<Listener>()
let hooked = false

function nb(): any {
  const n = (globalThis as any).NativeNearby
  return n && typeof n.startSend === 'function' ? n : null
}

function ensureHook(): void {
  if (hooked) return
  hooked = true
  ;(globalThis as any).__nearbyEvent = (raw: any) => {
    let e: any = raw
    if (typeof raw === 'string') {
      try { e = JSON.parse(raw) } catch { return }
    }
    if (!e || typeof e !== 'object') return
    listeners.forEach(fn => { try { fn(e as NearbyEvent) } catch { /* 单个监听出错不影响其它 */ } })
  }
}

export function nearbyAvailable(): boolean {
  return !!nb()
}

export function nearbyNetKind(): 'wifi' | 'cell' | 'none' {
  const b = nb()
  if (!b || typeof b.netKind !== 'function') return 'wifi'
  try {
    const k = String(b.netKind() || '')
    return k === 'wifi' || k === 'cell' || k === 'none' ? k : 'wifi'
  } catch { return 'wifi' }
}

export function nearbyDeviceName(): string {
  const b = nb()
  if (!b || typeof b.deviceName !== 'function') return ''
  try { return String(b.deviceName() || '') } catch { return '' }
}

export function nearbySetAwake(on: boolean): void {
  const b = nb()
  if (!b || typeof b.setAwake !== 'function') return
  try { b.setAwake(!!on) } catch { /* 忽略 */ }
}

export function nearbyOn(fn: Listener): () => void {
  ensureHook()
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** 发送：summary = { pets: string[], count, moments }；zip 必须已由「导出备份」逻辑写好 */
export function nearbyStartSend(summary: { pets: string[]; count: number; moments: number }): boolean {
  const b = nb()
  if (!b || typeof b.startSend !== 'function') return false
  try { b.startSend(JSON.stringify(summary || {})); return true } catch { return false }
}

export function nearbyConfirmSend(): void {
  const b = nb()
  if (!b || typeof b.confirmSend !== 'function') return
  try { b.confirmSend() } catch { /* 忽略 */ }
}

export function nearbyRejectSend(): void {
  const b = nb()
  if (!b || typeof b.rejectSend !== 'function') return
  try { b.rejectSend() } catch { /* 忽略 */ }
}

export function nearbyCancelSend(): void {
  const b = nb()
  if (!b || typeof b.cancelSend !== 'function') return
  try { b.cancelSend() } catch { /* 忽略 */ }
}

export function nearbyStopSend(): void {
  const b = nb()
  if (!b || typeof b.stopSend !== 'function') return
  try { b.stopSend() } catch { /* 忽略 */ }
}

export function nearbyStartScan(): boolean {
  const b = nb()
  if (!b || typeof b.startScan !== 'function') return false
  try { b.startScan(); return true } catch { return false }
}

export function nearbyRequestReceive(deviceKey: string): void {
  const b = nb()
  if (!b || typeof b.requestReceive !== 'function') return
  try { b.requestReceive(String(deviceKey || '')) } catch { /* 忽略 */ }
}

export function nearbyCancelRequest(): void {
  const b = nb()
  if (!b || typeof b.cancelRequest !== 'function') return
  try { b.cancelRequest() } catch { /* 忽略 */ }
}

export function nearbyStopScan(): void {
  const b = nb()
  if (!b || typeof b.stopScan !== 'function') return
  try { b.stopScan() } catch { /* 忽略 */ }
}

export type NearbyReceived = { text: string; kind: 'zip' | 'json'; name: string; photos: string[]; err?: string }

/** 收完校验通过后取回信封（同 pickFromPhone 的返回值形状），解压失败返回 err */
export function nearbyTakeReceived(): NearbyReceived {
  const b = nb()
  const empty: NearbyReceived = { text: '', kind: 'zip', name: 'AI猫记备份.zip', photos: [], err: 'empty' }
  if (!b || typeof b.takeReceived !== 'function') return empty
  try {
    const raw = String(b.takeReceived() || '')
    if (!raw) return empty
    const o = JSON.parse(raw)
    return {
      text: String(o.text || ''),
      kind: o.kind === 'json' ? 'json' : 'zip',
      name: String(o.name || 'AI猫记备份.zip'),
      photos: Array.isArray(o.photos) ? o.photos.map(String) : []
    }
  } catch { return empty }
}

export function nearbyStopAll(): void {
  const b = nb()
  if (!b || typeof b.stopAll !== 'function') return
  try { b.stopAll() } catch { /* 忽略 */ }
  try { nearbySetAwake(false) } catch { /* 忽略 */ }
}

/** 字节数转小白文案：12.3 MB / 684 KB */
export function fmtBytes(n: number): string {
  const v = Number(n) || 0
  if (v >= 1024 * 1024 * 1024) return (v / 1024 / 1024 / 1024).toFixed(1) + ' GB'
  if (v >= 1024 * 1024) return (v / 1024 / 1024).toFixed(1) + ' MB'
  if (v >= 1024) return Math.round(v / 1024) + ' KB'
  return Math.max(0, Math.round(v)) + ' B'
}
