/**
 * offline-lock.ts —— 「完全不联网」总开关（默认开）
 *
 * 为什么要有：
 *   大多数用户会选「完全不联网、不接外部 API」。默认版必须让这件事成为
 *   代码事实，而不只是设置里的一句文案。
 *
 * 口径（对外统一）：
 *   App 自己不会发起联网：聊天、百科 AI、连接测试全部走本机；填了 Key 也不发。
 *   用户主动点的系统能力（打开官网/地图、导出备份、局域网传备份）由原生层完成，
 *   不属于「App 偷偷联网」，点击时会明确离开 App。
 *
 * 默认值迁移：
 *   · 新用户 / 没用过云端的人：开（'1'）。
 *   · 已配置云端 + Key 的老用户：视为曾经明确同意，迁移为关（'0'），不打断既有用法；
 *     迁移只做一次，之后以用户手动开关为准。
 *
 * 纯 TS、零依赖（不 import ai-engine，避免循环引用）。
 */

const LOCK_KEY = 'cat_offline_lock_v1'
const ENGINE_KEY = 'cat_engine_v1'

function ls(): Storage | null {
  try { return (globalThis as any).localStorage || null } catch { return null }
}

/** 首次读取时的默认值：老云端用户视为已同意，其余一律锁定 */
function migratedDefault(): '1' | '0' {
  const s = ls()
  if (!s) return '1'
  try {
    const raw = s.getItem(ENGINE_KEY)
    if (raw) {
      const p = JSON.parse(raw)
      if (p && p.engine === 'cloud' && typeof p.apiKey === 'string' && p.apiKey.trim()) return '0'
    }
  } catch { /* 坏数据按默认锁定 */ }
  return '1'
}

/** 是否处于「完全不联网」状态。默认开；读取时落盘迁移值（只做一次） */
export function isOfflineLocked(): boolean {
  const s = ls()
  if (!s) return true
  try {
    const v = s.getItem(LOCK_KEY)
    if (v === '1') return true
    if (v === '0') return false
    const def = migratedDefault()
    s.setItem(LOCK_KEY, def)
    return def === '1'
  } catch { return true }
}

/** 设置页切换：写盘 + 尝试通知原生层（壳没实现时静默跳过） */
export function setOfflineLocked(on: boolean): void {
  const s = ls()
  try { if (s) s.setItem(LOCK_KEY, on ? '1' : '0') } catch { /* 隐私模式忽略 */ }
  syncOfflineToNative()
}

/** 把当前锁状态同步给原生壳（可选能力：NativeApp.setOffline） */
export function syncOfflineToNative(): void {
  try {
    const app = (globalThis as any).NativeApp
    if (app && typeof app.setOffline === 'function') app.setOffline(isOfflineLocked())
  } catch { /* 忽略 */ }
}
