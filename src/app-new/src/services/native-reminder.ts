/**
 * native-reminder.ts —— 系统闹钟 + 通知的 JS 侧封装
 *
 * 为什么必须存在：1.0.0 的提醒链路是
 *   「原生插件（没装）→ uni.showLocalNotification（H5 里是空实现）→ 页面内气泡」
 * 结果是锁屏/后台完全不响，只有 App 正在前台才冒一句气泡。
 * 现在改走壳里的 NativeReminder（AlarmManager + NotificationManager）。
 *
 * 分工写死：
 *   · JS 是唯一真源（提醒列表存在 localStorage）
 *   · Java 只负责"照着排闹钟"，并在开机时用自己那份副本重排
 *   · 每次增删/启动都调 sync() 全量对账，避免幽灵闹钟
 */

export type NativeReminderResult = 'ok' | 'noPermission' | 'error' | 'absent'
export type PermState = 'granted' | 'denied' | 'unavailable'

function bridge(): any {
  const b = (globalThis as any).NativeReminder
  return b && typeof b.sync === 'function' ? b : null
}

export function hasNativeReminder(): boolean {
  return !!bridge()
}

export function reminderPermission(): PermState {
  const b = bridge()
  if (!b) return 'unavailable'
  try {
    const s = String(b.permission() || '')
    if (s === 'granted' || s === 'denied' || s === 'unavailable') return s
  } catch { /* 桥异常当不可用 */ }
  return 'unavailable'
}

/**
 * 申请通知权限。Android 13+ 才会真的弹框；
 * 结果不在返回值里（系统回调是异步的），调用方稍后复查 reminderPermission()。
 */
export function requestReminderPermission(): void {
  const b = bridge()
  if (!b) return
  try { b.requestPermission() } catch { /* 忽略 */ }
}

/** 'allowed' | 'denied' | 'unavailable' —— 精确闹钟能力 */
export function exactAlarmState(): string {
  const b = bridge()
  if (!b) return 'unavailable'
  try { return String(b.exactAlarm() || 'unavailable') } catch { return 'unavailable' }
}

export function openExactAlarmSettings(): void {
  const b = bridge()
  if (!b) return
  try { b.openExactAlarmSettings() } catch { /* 忽略 */ }
}

export function openNotificationSettings(): void {
  const b = bridge()
  if (!b || typeof b.openNotificationSettings !== 'function') return
  try { b.openNotificationSettings() } catch { /* 忽略 */ }
}

export function isBatteryWhitelisted(): boolean {
  const b = bridge()
  if (!b) return false
  try { return String(b.batteryOptimized() || '') === 'ignoring' } catch { return false }
}

export function openBatterySettings(): void {
  const b = bridge()
  if (!b) return
  try { b.openBatterySettings() } catch { /* 忽略 */ }
}

interface SyncItem { id: string; title: string; content: string; at: number }

/** 全量对账：把"现在所有未到期提醒"推给原生，多余的会被撤掉 */
export function syncNativeReminders(items: SyncItem[]): NativeReminderResult {
  const b = bridge()
  if (!b) return 'absent'
  try {
    const r = String(b.sync(JSON.stringify(items)) || 'error')
    return (r === 'ok' ? 'ok' : 'error') as NativeReminderResult
  } catch {
    return 'error'
  }
}

export function scheduleNativeReminder(id: string, title: string, content: string, at: number): NativeReminderResult {
  const b = bridge()
  if (!b) return 'absent'
  try {
    const r = String(b.schedule(id, title, content, at) || 'error')
    if (r === 'ok' || r === 'noPermission') return r as NativeReminderResult
    return 'error'
  } catch {
    return 'error'
  }
}

export function cancelNativeReminder(id: string): void {
  const b = bridge()
  if (!b) return
  try { b.cancel(id) } catch { /* 忽略 */ }
}

/** 调试：原生侧当前排了几条 */
export function nativeReminderInfo(): string {
  const b = bridge()
  if (!b) return 'absent'
  try { return String(b.info() || '') } catch { return 'error' }
}
