/**
 * repo.ts —— 百科 2.0 数据装载 + 内存 LRU（不写 localStorage 大缓存）
 * 只在 answer.ts / wiki 页里用；chat 首屏不引这里。
 */
import manifest from '../../data/wiki2/manifest.json'
import type { WikiHit } from './types'

export const WIKI2_VERSION = (manifest as any).version || '1.0.0'
export const WIKI2_BUILT = (manifest as any).builtAt || ''

const CACHE_MAX = 50
const cache = new Map<string, WikiHit[]>()
let rev = 0
const listeners = new Set<() => void>()

/** 版本号 + 修订号：localStorage 非响应式，写后 rev++ 并广播 */
export function bumpRev(): void {
  rev++
  listeners.forEach(fn => { try { fn() } catch { /* 忽略 */ } })
}
export function getRev(): number { return rev }
export function onWikiChanged(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function cacheGet(key: string): WikiHit[] | undefined {
  const v = cache.get(key)
  if (v) { cache.delete(key); cache.set(key, v) } // LRU 命中上浮
  return v
}
export function cacheSet(key: string, v: WikiHit[]): void {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value
    if (oldest) cache.delete(oldest)
  }
  cache.set(key, v)
}

/** flag：默认开；写 '0' 可一键回滚到旧 search（发版灰度/装载失败降级用） */
export function v2Enabled(): boolean {
  try { return localStorage.getItem('cat_wiki2_flag_v1') !== '0' } catch { return true }
}
