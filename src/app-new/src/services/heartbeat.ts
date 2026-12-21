/**
 * heartbeat.ts —— 系统通知心跳的运行态封装（B0 打底）
 *
 * 和提醒共用一个原生全量对账通道：reminder-scheduler.syncNative() 里把
 * 本模块算出的心跳条目并进同一个 out 列表（id 以 hb_ 开头、带 kind:'heartbeat'），
 * 这样 sync 的全量对账不会把心跳误清，也不会和医嘱/日程互相覆盖。
 *
 * 存储（分开两个 key）：
 *   cat_heartbeat_cfg_v1  { v:1, enabled, pausedUntil } —— 偏好，随备份走
 *   cat_heartbeat_v1      { v:1, done, pending }        —— 运行态，不进备份（排除表在 backup.ts）
 * 只读本机数据（健康事件 / 跟进回答 / 宠物名 / 当天提醒数），不联网。
 */
import { rawGet, rawSet } from './store'
import { t, currentLocale } from '../locale'
import { detectDanger, type HealthEvent } from './health-event'
import {
  planHeartbeat, normalizeHeartState, normalizeHeartCfg, defaultHeartState, defaultHeartCfg,
  type HeartState, type HeartCfg, type HeartItem, type HeartFollowEvent, type HeartLabels,
} from './heartbeat-plan'

export const HEART_CFG_KEY = 'cat_heartbeat_cfg_v1'
export const HEART_KEY = 'cat_heartbeat_v1'

export function heartbeatStorageKeys(): { cfg: string; rt: string } {
  return { cfg: HEART_CFG_KEY, rt: HEART_KEY }
}

function readJson(key: string): any {
  try {
    const r = rawGet(key)
    return r ? JSON.parse(r) : null
  } catch { return null }
}

function writeJson(key: string, v: any): void {
  try { rawSet(key, JSON.stringify(v)) } catch { /* 隐私模式等：忽略 */ }
}

export function readHeartState(): HeartState {
  try { return normalizeHeartState(readJson(HEART_KEY)) } catch { return defaultHeartState() }
}

export function readHeartCfg(now = Date.now()): HeartCfg & { paused: boolean } {
  let cfg = defaultHeartCfg()
  try { cfg = normalizeHeartCfg(readJson(HEART_CFG_KEY)) } catch { /* 默认开 */ }
  return { ...cfg, paused: (cfg.pausedUntil || 0) > now }
}

function writeCfg(cfg: HeartCfg): void {
  writeJson(HEART_CFG_KEY, { v: 1, enabled: cfg.enabled !== false, pausedUntil: cfg.pausedUntil || 0 })
}

export function setHeartOn(on: boolean): void {
  const cur = readHeartCfg()
  writeCfg({ enabled: !!on, pausedUntil: on ? 0 : cur.pausedUntil })
}

/** 暂停 7 天（或指定天数）；暂停期间不排任何心跳，到点提醒不受影响 */
export function pauseHeartDays(days = 7, now = Date.now()): number {
  const cur = readHeartCfg(now)
  const until = now + Math.max(1, days) * 86400000
  writeCfg({ enabled: cur.enabled, pausedUntil: until })
  return until
}

export function resumeHeart(): void {
  const cur = readHeartCfg()
  writeCfg({ enabled: cur.enabled, pausedUntil: 0 })
}

function symptomWord(sym: string): string {
  const key = 'heart.sym.' + String(sym || '')
  let v = ''
  try { v = t(key) } catch { /* 忽略 */ }
  // 没有对应词条时 t 会回退成 key 本身 —— 用泛化说法，别把 key 显示给用户
  if (!v || v === key) {
    try { return t('heart.symOther') } catch { return '' }
  }
  return v
}

function labels(): HeartLabels {
  const hant = currentLocale() === 'zh-Hant'
  const fallback = hant ? '貓' : '猫'
  return {
    symName: symptomWord,
    fuTitle: (petName: string) => t('heart.fuTitle', [petName || fallback]),
    fuBody: (petName: string, sym: string) => t('heart.fuBody', [petName || '', sym]),
    idleBody: (petName: string, days: number) => t('heart.idleBody', [petName || fallback, String(days)]),
  }
}

/* ===== 久未记：每只猫最近一次真实记录的时间（喂食/健康/花费/护理/疫苗/记忆 取最大） ===== */
function lastRecordAt(petId: string): number {
  let last = 0
  const bump = (ts: any) => { const n = Number(ts); if (isFinite(n) && n > last) last = n }
  try {
    const fed = readJson('cat_fed_v1')
    const rec = fed && fed[petId]
    if (rec) { bump(rec.last); if (Array.isArray(rec.log)) for (const x of rec.log) bump(x) }
  } catch { /* 忽略 */ }
  try {
    const he = readJson('cat_health_v1')
    if (Array.isArray(he)) for (const e of he) if (e && e.petId === petId) bump(e.at)
  } catch { /* 忽略 */ }
  try {
    const ex = readJson('cat_expenses_v2')
    const list = ex && ex.byPet && ex.byPet[petId]
    if (Array.isArray(list)) for (const e of list) if (e) bump(e.at)
  } catch { /* 忽略 */ }
  try {
    const c = readJson('cat_care_log_v1')
    if (Array.isArray(c)) for (const e of c) if (e && e.petId === petId) bump(e.at)
  } catch { /* 忽略 */ }
  try {
    const v = readJson('cat_vaccine_v1')
    if (Array.isArray(v)) for (const e of v) if (e && e.petId === petId) bump(e.at)
  } catch { /* 忽略 */ }
  try {
    const idx = readJson('cat_pets_v1')
    const p = idx && Array.isArray(idx.pets) ? idx.pets.find((x: any) => x && x.id === petId) : null
    const legacy = !!(p && p.isLegacy) || petId === 'legacy'
    const mems = readJson(legacy ? 'cat_memories_v1' : 'cat_memories_v1_' + petId)
    if (Array.isArray(mems)) for (const m of mems) if (m && !m.wrongAt && m.kind !== 'watching') bump(m.at)
    if (legacy) {
      const v2 = readJson('cat_memories_v2')
      const list = v2 && v2.byPet && v2.byPet[petId]
      if (Array.isArray(list)) for (const m of list) if (m && !m.wrongAt && m.kind !== 'watching') bump(m.at)
    }
  } catch { /* 忽略 */ }
  return last
}

function idleList(): { petId: string; lastAt: number }[] {
  try {
    const idx = readJson('cat_pets_v1')
    let pets: { id: string }[] = idx && Array.isArray(idx.pets) ? idx.pets.filter((p: any) => p && p.id && !p.deletedAt) : []
    // 老索引还没建好：退回 legacy 一只（只当它有记录时才进候选）
    if (!pets.length) pets = [{ id: 'legacy' }]
    const out: { petId: string; lastAt: number }[] = []
    for (const p of pets) {
      const lastAt = lastRecordAt(p.id)
      if (lastAt > 0) out.push({ petId: p.id, lastAt })
    }
    return out
  } catch { return [] }
}

function countRemindersToday(now: number): number {
  try {
    const d = new Date(now)
    const day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
    const day1 = day0 + 86400000
    let n = 0
    const cnt = (list: any[]) => {
      for (const r of list || []) {
        if (!r) continue
        const st = r.status || 'pending'
        if (st !== 'pending' && st !== 'snoozed') continue
        const at = Number(r.remindAt || 0)
        if (at >= day0 && at < day1) n++
        // 多钟点：times 里今天还没到的也算
        if (Array.isArray(r.times)) {
          for (const hm of r.times) {
            const [hh, mm] = String(hm).split(':').map(Number)
            if (isFinite(hh) && isFinite(mm)) {
              const ts = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm, 0, 0).getTime()
              if (ts >= day0 && ts < day1 && ts > now && ts !== at) n++
            }
          }
        }
      }
    }
    const v2 = readJson('cat_reminders_v2')
    if (v2 && v2.byPet) {
      for (const pid of Object.keys(v2.byPet)) cnt(v2.byPet[pid])
    } else {
      const v1 = readJson('cat_reminders_v1')
      if (Array.isArray(v1)) cnt(v1)
    }
    return n
  } catch { return 0 }
}

/**
 * 重新算一遍心跳并落盘（只写运行态 key）：返回应当排进原生全量对账列表的心跳条目。
 * reminder-scheduler.syncNative() 调用它（会先 settle：把到点的挪进 done）。
 */
export function syncHeartbeat(now = Date.now()): HeartItem[] {
  try {
    const state = readHeartState()
    const cfg = readHeartCfg(now)
    const he = readJson('cat_health_v1')
    const allEvents: HealthEvent[] = Array.isArray(he) ? he.filter((e: any) => e && e.id && e.at) : []
    const events: HeartFollowEvent[] = allEvents
      .filter((e: any) => e.kind === 'symptom' && e.symptom)
      .map((e: any) => ({ id: e.id, petId: e.petId, at: e.at, kind: e.kind, symptom: e.symptom }))
    let dangerBlocked = false
    try { dangerBlocked = detectDanger(allEvents, now).length > 0 } catch { dangerBlocked = false }
    const fu = readJson('cat_health_followup_v1')
    const followDone: Record<string, any> = (fu && fu.done) || {}
    const idx = readJson('cat_pets_v1')
    const nameMap: Record<string, string> = {}
    if (idx && Array.isArray(idx.pets)) {
      for (const p of idx.pets) if (p && p.id) nameMap[p.id] = String(p.name || '')
    }
    const res = planHeartbeat({
      now,
      cfg,
      state,
      events,
      followDone,
      petNameOf: (pid: string) => nameMap[pid] || '',
      idle: idleList(),
      remindersToday: countRemindersToday(now),
      dangerBlocked,
      labels: labels(),
    })
    writeJson(HEART_KEY, res.state)
    return res.items
  } catch { return [] }
}
