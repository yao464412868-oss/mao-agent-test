/**
 * pet-identity.ts —— 按当前猫读名字 / 称呼的唯一出口
 *
 * 背景：档案页加了「左右滑切猫」后，名字若还写死在 cat_name_v1 全局 key，
 * 会出现「档案页换了猫，对话页和记录页还叫旧名字」的割裂。
 *
 * 规则：
 *   - legacy 猫沿用老 key（cat_name_v1），老用户数据不丢
 *   - 新猫用 cat_name_v1_<petId>，各自独立
 *   - 所有页面读写都走这里，保证切猫后全 App 一致
 */

import { activePetId, listPets } from './store'
import { t } from '../locale'

function store(): any {
  try { return (globalThis as any).localStorage || null } catch { return null }
}
function rawGet(k: string): string | null {
  try { const s = store(); return s ? s.getItem(k) : null } catch { return null }
}
function rawSet(k: string, v: string): void {
  try { const s = store(); if (s) s.setItem(k, v) } catch { /* 隐私模式 */ }
}

function isLegacy(id: string): boolean {
  const p = listPets().find(x => x.id === id)
  return !!(p && p.isLegacy)
}

/** 当前猫的 key：legacy 用老 key，新猫带 id 后缀 */
function scopedKey(base: string): string {
  const id = activePetId()
  return isLegacy(id) ? base : base + '_' + id
}

/**
 * 读名字。
 *
 * 优先级必须**先 idle 索引里的名字**（`listPets()`），再退到按猫存的名字。
 * 原来反着来，踩过一个坑：legacy 猫用的是**不带后缀的老键** `cat_name_v1`，
 * 那个键里可能存着别的猫名（迁移/改名历史遗留），于是切到 legacy 猫时
 * 读出来还是上一只猫的名字——用户看到的现象就是"切了半天没反应"。
 * 索引里的 name 是加猫/改名时写的，才是权威。
 */
export function readPetName(fallback = t('engineFix.defaultPetName')): string {
  const id = activePetId()
  const p = listPets().find(x => x.id === id)
  if (p && p.name) return p.name
  const v = rawGet(scopedKey('cat_name_v1'))
  if (v) return v
  return fallback
}

export function writePetName(name: string): void {
  rawSet(scopedKey('cat_name_v1'), name)
}

export function readAddressName(fallback = t('engineFix.defaultAddressName')): string {
  return rawGet(scopedKey('cat_address_v1')) || fallback
}

export function writeAddressName(name: string): void {
  rawSet(scopedKey('cat_address_v1'), name)
}

/** 切猫后调用：把当前猫名同步进老 key，
 *  兼容尚未迁移的读取点（如本地模型服务端 prompt 拼装只认全局 key）。 */
export function syncLegacyName(): void {
  rawSet('cat_name_v1', readPetName())
}
