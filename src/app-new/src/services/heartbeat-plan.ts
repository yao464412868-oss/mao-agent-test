/**
 * heartbeat-plan.ts —— 系统通知心跳的纯逻辑（B0 打底；不依赖 uni/localStorage，node 可测）
 *
 * 纪律（126 号终版 3.5）：
 *   · 独立命名空间（id 以 hb_ 开头），但并入同一个原生全量对账列表（syncNative 里合并）
 *   · 不与 Feed/提醒混存：不进 cat_reminders_v2（否则 rollRepeats / 待办计数 / 删猫都会碰它）
 *   · 静音 22:30–7:00：任何心跳都排不进这个窗口（落在里面就顺延到 07:05）
 *   · 每天最多 1 条心跳；与当天普通提醒合计不超过 2 条（通知统一每日上限）
 *   · 事件类只发一次（每个事件 1 条，用户答过/关过就不再发）；不预写未来多天
 *   · 没有真实事件、或当天有危险信号 → 不发（不编「饿/碗空了/你回来晚了」）
 *
 * 配置（enabled / pausedUntil）属于偏好，随备份走；
 * 运行态（done / pending）只在本机，不进备份（见 backup.ts 排除表）。
 *
 * 信号（高信号白名单；到期提醒走已有的 care-plan / vaccine-plan 提醒系统，这里不重复发）：
 *   1) 「健康跟进」—— 昨天/前天记过症状（symptom 事件），12–48h 内、用户还没回答 →
 *      早上 09:30 问一句「昨天说 X，今天好些了吗？」（优先级最高）
 *   2) 「久未记」—— 连续 ≥3 天没有任何真实记录 → 早上 10:00 说一句「N 天没记新东西了」；
 *      同一只猫 3 天内最多 1 条、不内疚式（每 3 天最多 1 条）
 */

export const HEART_PAUSE_DAYS = 7
export const HEART_QUIET_START_MIN = 22 * 60 + 30   // 22:30
export const HEART_QUIET_END_MIN = 7 * 60           // 07:00
export const HEART_MORNING_MIN = 9 * 60 + 30        // 09:30：健康跟进问一句
export const HEART_IDLE_MIN = 10 * 60               // 10:00：久未记提醒
export const HEART_IDLE_AFTER_DAYS = 3
export const HEART_MAX_PER_DAY = 1
export const HEART_TOTAL_DAY_CAP = 2

export type HeartFollowEvent = { id: string; petId: string; at: number; kind?: string; symptom?: string }
export type HeartIdlePet = { petId: string; lastAt: number }
export type HeartPending = { key: string; id: string; at: number; kind: string }
/** 运行态（不进备份） */
export type HeartState = {
  v: 1
  /** 已经发过（到点过）的事件 key → 到点时间 */
  done: Record<string, number>
  /** 上次排程仍有效的（未到点）条目；下一次排程时到点的挪进 done */
  pending: HeartPending[]
}
/** 偏好（随备份走） */
export type HeartCfg = { enabled: boolean; pausedUntil: number }
export type HeartItem = { id: string; title: string; content: string; at: number; kind: string; key: string }
export type HeartLabels = {
  symName: (sym: string) => string
  fuTitle: (petName: string) => string
  fuBody: (petName: string, sym: string) => string
  /** 久未记正文：{petName, 天数} */
  idleBody: (petName: string, days: number) => string
}
export type HeartInput = {
  now: number
  cfg?: Partial<HeartCfg> | null
  state?: Partial<HeartState> | null
  events: HeartFollowEvent[]
  /** 跟进卡已回答/关闭的标记：eventId → {a, at} */
  followDone: Record<string, any>
  petNameOf: (petId: string) => string
  /** 久未记候选：每只「有过记录」的猫最近一次真实记录时间（从没记过的猫不要放进这个数组） */
  idle?: HeartIdlePet[]
  /** 今天（本地日）已排的普通提醒条数（统一每日上限用） */
  remindersToday: number
  /** 今天健康数据里有危险信号（depend: detectDanger）→ 不发可爱心跳，让位给医疗提醒 */
  dangerBlocked?: boolean
  labels: HeartLabels
}

export function defaultHeartCfg(): HeartCfg {
  return { enabled: true, pausedUntil: 0 }
}

export function normalizeHeartCfg(s: any): HeartCfg {
  const o = s && typeof s === 'object' ? s : {}
  return {
    enabled: o.enabled !== false,
    pausedUntil: typeof o.pausedUntil === 'number' && isFinite(o.pausedUntil) && o.pausedUntil > 0 ? o.pausedUntil : 0,
  }
}

export function defaultHeartState(): HeartState {
  return { v: 1, done: {}, pending: [] }
}

export function normalizeHeartState(s: any): HeartState {
  const o = s && typeof s === 'object' ? s : {}
  return {
    v: 1,
    done: o.done && typeof o.done === 'object' && !Array.isArray(o.done) ? o.done : {},
    pending: Array.isArray(o.pending) ? o.pending.filter((p: any) => p && typeof p.at === 'number' && p.at > 0) : [],
  }
}

const pad2 = (n: number) => (n < 10 ? '0' + n : '' + n)

/** 本地日 key：YYYY-MM-DD（按设备本地时区；跨天/时区都由它兜底） */
export function ymdLocal(ts: number): string {
  const d = new Date(ts)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}

export function minuteOf(ts: number): number {
  const d = new Date(ts)
  return d.getHours() * 60 + d.getMinutes()
}

/** 22:30–7:00 静音：22:29 可、22:30 拒、06:59 拒、07:00 可 */
export function isQuietMinute(min: number): boolean {
  return min >= HEART_QUIET_START_MIN || min < HEART_QUIET_END_MIN
}

/** 同一天内的某个钟点（本地时区） */
export function atMinuteOfDay(ts: number, minOfDay: number): number {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(minOfDay / 60), minOfDay % 60, 0, 0).getTime()
}

/** 如果落在静音窗（22:30–7:00）里，顺延到下一个 07:05 */
export function nextNonQuiet(ts: number): number {
  const m = minuteOf(ts)
  if (m >= HEART_QUIET_START_MIN) return atMinuteOfDay(ts, HEART_QUIET_END_MIN + 5) + 86400000
  if (m < HEART_QUIET_END_MIN) return atMinuteOfDay(ts, HEART_QUIET_END_MIN + 5)
  return ts
}

/**
 * 某个症状事件该在什么时候问一句（必须落在事件后 12–48h 的窗口内，且不在静音窗）：
 *   1) 今天 09:30 还没到 → 排今天 09:30（但不得早于事件后 12h，太早就等到 12h 整）；
 *   2) 今天 09:30 已过、还在 48h 内 → 尽快（now+2 分钟；撞上静音窗顺延到 07:05）；
 *   3) 超过 48h 或顺延后超窗 → 不排（宁可不问，也不半夜或隔两天再问）。
 */
export function followTarget(ev: { at: number }, now: number): number | null {
  if (!ev || !ev.at) return null
  const lo = ev.at + 12 * 3600000
  const hi = ev.at + 48 * 3600000
  if (now + 60000 >= hi) return null
  const morningToday = atMinuteOfDay(now, HEART_MORNING_MIN)
  if (morningToday > now && morningToday >= lo) return morningToday <= hi ? morningToday : null
  let at = Math.max(now + 2 * 60000, lo)
  at = nextNonQuiet(at)
  // 整分钟对齐：通知时间不写秒；本来就在整分钟就不动它
  if (at % 60000 !== 0) at = Math.ceil(at / 60000) * 60000
  return at >= lo && at <= hi ? at : null
}

/** 到点的 pending 挪进 done（每个事件只发一次；done 只留最近 100 条） */
export function settleHeart(state: HeartState, now: number): HeartState {
  const pend = Array.isArray(state.pending) ? state.pending : []
  const due = pend.filter(p => p && p.at <= now)
  if (!due.length) return state
  const done: Record<string, number> = { ...(state.done || {}) }
  for (const p of due) done[p.key] = p.at
  const keys = Object.keys(done).sort((a, b) => done[b] - done[a]).slice(0, 100)
  const nd: Record<string, number> = {}
  for (const k of keys) nd[k] = done[k]
  return { ...state, done: nd, pending: pend.filter(p => p && p.at > now) }
}

function safeId(s: string): string {
  return String(s || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 24) || 'x'
}

/** 每天固定时点的下一次：今天还没到就今天，过了就「现在+2 分钟」（撞静音窗顺延 07:05） */
export function nextDailyTarget(now: number, minOfDay: number): number {
  const t0 = atMinuteOfDay(now, minOfDay)
  if (t0 > now) return t0
  let at = nextNonQuiet(now + 2 * 60000)
  if (at % 60000 !== 0) at = Math.ceil(at / 60000) * 60000
  if (at < now + 60000) at = Math.ceil((now + 60000) / 60000) * 60000
  return at
}

export function planHeartbeat(inp: HeartInput): { state: HeartState; items: HeartItem[] } {
  const now = inp.now
  const cfg = normalizeHeartCfg(inp.cfg)
  const settled = settleHeart(normalizeHeartState(inp.state), now)
  const items: HeartItem[] = []
  // 关闭 / 暂停中 / 今天有危险信号：不排任何心跳（并把上次未到点的清掉 → 原生对账会撤闹钟）
  if (!cfg.enabled || (cfg.pausedUntil || 0) > now || inp.dangerBlocked) {
    return { state: { ...settled, pending: [] }, items }
  }

  const today = ymdLocal(now)
  const todayBlockedByTotal = (inp.remindersToday || 0) >= HEART_TOTAL_DAY_CAP
  const pending: HeartPending[] = []
  const dayHas = (ts: number): boolean => {
    const dk = ymdLocal(ts)
    for (const k of Object.keys(settled.done)) if (ymdLocal(settled.done[k]) === dk) return true
    for (const p of pending) if (ymdLocal(p.at) === dk) return true
    return false
  }
  /** 这一天是否还能排心跳（每天 1 条；今天还要看普通提醒有没有占满总上限） */
  const dayFree = (ts: number): boolean => {
    if (dayHas(ts)) return false
    if (ymdLocal(ts) === today && todayBlockedByTotal) return false
    return true
  }

  type Cand = {
    key: string
    at: number
    hi: number
    priority: number
    kind: string
    minOfDay: number
    idKey: string
    build: (at: number) => { title: string; content: string }
  }
  const DAY = 86400000
  const cands: Cand[] = []
  const followDone = inp.followDone || {}
  // 1) 健康跟进（优先级最高）
  for (const ev of inp.events || []) {
    if (!ev || ev.kind !== 'symptom' || !ev.symptom || !ev.id || !ev.at) continue
    if (followDone[ev.id]) continue
    const key = 'fu:' + ev.id
    if (settled.done[key] !== undefined) continue
    const at = followTarget(ev, now)
    if (at == null) continue
    const petName = inp.petNameOf(ev.petId) || ''
    const sym = inp.labels.symName(String(ev.symptom || ''))
    cands.push({
      key, at, hi: ev.at + 48 * 3600000, priority: 0, kind: 'follow', minOfDay: HEART_MORNING_MIN, idKey: ev.id,
      build: () => ({ title: inp.labels.fuTitle(petName), content: inp.labels.fuBody(petName, sym) }),
    })
  }
  // 2) 久未记：连续 ≥3 天没有任何真实记录；同一只猫 3 天内最多 1 条（done[key] 记上次发出时间）
  for (const it of inp.idle || []) {
    if (!it || !it.petId || !it.lastAt) continue
    if (now < it.lastAt) continue
    if (now - it.lastAt < HEART_IDLE_AFTER_DAYS * DAY) continue
    const key = 'idle:' + it.petId
    const lastSent = settled.done[key] || 0
    if (lastSent && now - lastSent < HEART_IDLE_AFTER_DAYS * DAY) continue
    const petName = inp.petNameOf(it.petId) || ''
    const days = Math.max(HEART_IDLE_AFTER_DAYS, Math.floor((now - it.lastAt) / DAY))
    cands.push({
      key, at: nextDailyTarget(now, HEART_IDLE_MIN), hi: Number.MAX_SAFE_INTEGER, priority: 1, kind: 'idle',
      minOfDay: HEART_IDLE_MIN, idKey: it.petId,
      build: () => ({ title: inp.labels.fuTitle(petName), content: inp.labels.idleBody(petName, days) }),
    })
  }
  cands.sort((a, b) => a.priority - b.priority || a.at - b.at)
  for (const c of cands) {
    let at = c.at
    if (!dayFree(at)) {
      // 当天排不下（已有 1 条 / 普通提醒占满）：顺延到下一个同钟点（follow 仍须在 48h 窗口内）
      const alt = atMinuteOfDay(at, c.minOfDay) + DAY
      if (alt <= c.hi && dayFree(alt)) at = alt
      else continue
    }
    const dk = ymdLocal(at)
    const id = 'hb_' + c.kind + '_' + safeId(c.idKey) + '_' + dk.replace(/-/g, '')
    const txt = c.build(at)
    items.push({ id, title: txt.title, content: txt.content, at, kind: c.kind, key: c.key })
    pending.push({ key: c.key, id, at, kind: c.kind })
  }
  return { state: { ...settled, pending }, items }
}
