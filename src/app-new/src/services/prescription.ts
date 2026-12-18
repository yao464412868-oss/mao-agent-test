/**
 * prescription.ts —— 医嘱卡片（S-MVP 手填版）
 *
 * 合规边界（专家裁决，不可放宽）：
 *   1) 这是全 App 唯一「输入医疗结论」的地方，但只允许「记录兽医给的」，不允许「我们给」
 *   2) 来源分级：有原图 = 处方原文（图片）；纯文字 = 用户自行录入，未经核验
 *   3) 提醒文案不带剂量；猫不主动念剂量
 *   4) 原图 + rawText 永久保留；删卡片二次确认 + 级联取消提醒
 *   5) 物理隔离：cat_rx_v1 不进百科检索池、不进 AI 重述链路
 *   6) 数字字段未逐条确认前不生成任何提醒
 *
 * 本版不做 OCR（原生壳走不通）：拍照只存证，字段全部手填。
 */

import { activePetId } from './store'
import { t } from '../locale'
import {
  loadReminders, saveReminders, scheduleReminder, cancelReminder,
  type Reminder
} from './reminder-scheduler'

const RX_KEY = 'cat_rx_v1'

/**
 * 「刚存好的那张卡」要跳到哪去。
 *
 * 录入页存完写这个 key，日程页 onShow 读它并把列表滚到那一行、短暂高亮。
 * 为什么要这个：原来存完只是 `navigateBack()`，**只回上一页**——
 * 从对话页附近进来（或任何非日程入口）就会被扔回对话页，
 * 用户根本不知道卡片存哪了。实测踩到。
 */
export const RX_FOCUS_KEY = 'cat_rx_focus_v1'

export type RxKind = 'medicine' | 'recheck' | 'diet' | 'watch' | 'forbid'

export type RxItem = {
  id: string
  kind: RxKind
  /** 原文，确认后锁定，不改写不换算 */
  text: string
  /** 结构化字段（手填），全部可选 */
  drug?: string
  dose?: string
  freq?: string
  days?: number
  dueAt?: number
  /** 每天几次（由 freq 解析得出，1 = 一天一次） */
  perDay?: number
  /** 一天内的钟点 HH:mm；为空时按 dueAt 或默认 09:00 */
  times?: string[]
  /**
   * 自动来源：保存时由原文规则抽取、高置信自动确认的条目，这里存**命中的原文片段**
   * （如 `bid`、`一天 2 次`、`每月一次`）。空 = 用户手填 / 自己拆的。
   *
   * 为什么必须留这个：自动排了提醒却不能解释「凭什么」，用户只能全盘信任或全盘不信。
   * 卡片上标「自动 · 来源「BID」」，就是让这句话有出处、可点开改。
   */
  autoFrom?: string
  /**
   * 观察类医嘱：医生要盯的项目（精神 / 食欲 / 伤口…）。
   * 原来整条只有一句原文，日程页和今日速览都无从跟进。
   */
  watchItems?: string[]
  /** 观察期起始日（当天 0 点）；没有就按卡片创建日算 */
  watchFrom?: number
  /** 逐字段确认：未确认不生成提醒 */
  confirmed: boolean
}

export type Prescription = {
  id: string
  petId?: string
  createdAt: number
  /** 有原图=处方原文（图片）；纯文字=用户自行录入，未经核验 */
  source: 'photo' | 'text'
  /** 原图路径，只存 moments 的索引 id，不存 base64（localStorage 5MB 上限） */
  imageMomentId?: string
  /** 用户手填的原文全文（不做 OCR） */
  rawText?: string
  clinic?: string
  doctor?: string
  visitDate?: string
  /**
   * 从「就诊记录」发起录入时记下来源事件 id（health-event 里 kind='vet' 的那条）。
   * 老数据没有这个字段 → 读的时候必须当可选，不做迁移。
   */
  vetEventId?: string
  items: RxItem[]
  confirmedAt?: number
  /**
   * 喂药记录：每次点「喂了」记一个时间戳。
   * 竞品（PetDesk / AyuX / GoodPill）全有"打卡"，我们只有提醒没有打卡 ——
   * 但用户真正想要的是"我喂了，记一下"，就诊时能给医生看。
   * 只留最近 30 条，避免无限增长。
   */
  givenLog?: number[]
}

/* label 与提醒分类共用一套词（remCat.*），hint 用 rxmeta.*；渲染处自行 t() 一次 */
export const RX_KIND_META: Record<RxKind, { label: string; hint: string }> = {
  medicine: { label: 'remCat.medicine', hint: 'rxmeta.medicineH' },
  recheck:  { label: 'remCat.visit', hint: 'rxmeta.recheckH' },
  diet:     { label: 'remCat.diet', hint: 'rxmeta.dietH' },
  watch:    { label: 'remCat.watch', hint: 'rxmeta.watchH' },
  forbid:   { label: 'remCat.forbid', hint: 'rxmeta.forbidH' }
}

function ls(): any {
  try { return (globalThis as any).localStorage || null } catch { return null }
}

/** 物理隔离：独立 key，不进 wiki.ts 的 ENTRIES，也不进 AI payload */
export function loadPrescriptions(): Prescription[] {
  const s = ls()
  let raw: string | null = null
  try { raw = s ? s.getItem(RX_KEY) : null } catch { /* 隐私模式 */ }
  if (!raw) return []
  try {
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr as Prescription[] : []
  } catch { return [] }
}

/**
 * 写盘是否失败。隐私模式、配额写满、存储被禁用时 setItem 会抛，
 * 原来 catch 掉就当没事发生 —— 用户看到「存好了」，其实什么都没存进去。
 * 这里留一个可查询的标记，由调用方决定怎么告诉用户。
 */
let writeFailed = false
export function storageWriteFailed(): boolean { return writeFailed }

const RX_INTERVAL_MIGRATED = 'cat_rx_interval_migrated_v1'

/**
 * 一次性补齐医嘱派生待办的重复间隔。
 *
 * 旧版本把「大宠爱 每月一次」存成了"每天"（repeat=daily、times=['09:00']、没有 intervalDays）。
 * 只改生成逻辑不迁移数据的话，升级后那些旧条目照样天天响 —— 用户会觉得"根本没修"。
 * 只动 source=rx 的用药待办，用处方条目原文重算；认不出就不动，绝不猜。
 */
export function migrateRxIntervalsOnce(): number {
  let s: any = null
  try { s = ls() } catch { /* 隐私模式 */ }
  if (!s) return 0
  try { if (s.getItem(RX_INTERVAL_MIGRATED)) return 0 } catch { return 0 }

  let n = 0
  try {
    const list = loadReminders()
    const rxs = loadPrescriptions()
    for (const r of list) {
      if (r.source !== 'rx' || r.category !== 'medicine') continue
      if (!r.rxId || !r.repeat || r.repeat === 'none') continue
      if (r.intervalDays && r.intervalDays > 1) continue
      const rx = rxs.find(p => p.id === r.rxId)
      if (!rx) continue
      // 按药名对上条目：标题形如「吃药 · 大宠爱」
      const it = rx.items.find(i =>
        i.kind === 'medicine' && i.confirmed && i.drug && r.title.indexOf(i.drug) >= 0)
      if (!it) continue
      const period = periodOfFreq(it.freq)
      if (period <= 1) continue
      r.intervalDays = period
      r.times = undefined      // 清掉"每天两个钟点"的表，否则还会被按天展开
      r.perDay = 0
      n++
    }
    if (n) saveReminders(list)
    s.setItem(RX_INTERVAL_MIGRATED, '1')
  } catch (e) {
    console.warn('[rx] 用药重复间隔迁移失败', e)
  }
  return n
}

function saveAll(list: Prescription[]): void {
  const s = ls()
  if (!s) { writeFailed = true; return }
  try {
    s.setItem(RX_KEY, JSON.stringify(list))
    writeFailed = false
  } catch {
    writeFailed = true
  }
}

/**
 * 记一次"喂了"。竞品（PetDesk / AyuX / GoodPill）都有打卡，我们只有提醒。
 * 用户真正想记的是"我喂了"，不是"我设了提醒"。
 * 只留最近 30 条，避免 localStorage 无限增长。
 */
/** 这一次打卡会不会落在已经记过的那一顿上（按 slotOf 同一套归槽）。
 *  「记一次 / ✓」重复点时要据此提示「这顿已经记过了」而不是悄悄覆盖：
 *  否则用户连点两次只留一条，再点撤销就把今天唯一那条也删了（第 17 轮 iOS 复验 major）。 */
export function givenSlotTaken(p: Prescription, at = Date.now()): boolean {
  const meds = (p.items || []).filter(i => i.kind === 'medicine' && i.confirmed)
  const need = Math.max(0, ...meds.map(i => freqPerDay(i.freq)))
  const slots = DOSE_SLOTS[need] || []
  if (!slots.length) return false
  const t = slotOf(at, slots)
  return (p.givenLog || []).some(x => {
    const s = slotOf(x, slots)
    return s.day === t.day && s.idx === t.idx
  })
}

export function markGiven(rxId: string, at = Date.now()): Prescription | null {
  const list = loadPrescriptions()
  const rx = list.find(p => p.id === rxId)
  if (!rx) return null
  const need = Math.max(0, ...(rx.items || [])
    .filter((i: any) => i.kind === 'medicine' && i.confirmed)
    .map((i: any) => freqPerDay(i.freq)))
  const log = Array.isArray(rx.givenLog) ? rx.givenLog.slice() : []
  /* 按顿记录（能算出频次）：同一顿不堆多条 —— 再按一次就是「把这一顿的时间改成这次」。
     这样点「记一次」/补记「现在」/「喂了」永远不会"点了没反应"，也不会一天 2 次的药
     在同一个槽里攒出 3 条被周表算成记满（两次复验 major）。
     归槽用 slotOf：凌晨 00:17 记的是前一晚最后一顿，不是今早 09:00。 */
  const slots = DOSE_SLOTS[need] || []
  if (slots.length) {
    const target = slotOf(at, slots)
    const hit = log.findIndex(t => {
      const s2 = slotOf(t, slots)
      return s2.day === target.day && s2.idx === target.idx
    })
    if (hit >= 0) log.splice(hit, 1)
  }
  // 补记会插入一个**过去**的时刻，不能直接 push：
  // 「上次喂药」取的是最后一条，append 会让 14:00 补记的排在 09:00 之后。
  log.push(at)
  log.sort((a, b) => a - b)
  rx.givenLog = log.slice(-30)
  saveAll(list)
  return rx
}

/**
 * 撤销刚刚那一次打卡（列表行和抽屉都会弹 5 秒撤销条）。
 *
 * 为什么必须有：打卡是误触成本最低、污染性最高的一步——手指抖一下就往
 * givenLog 里塞一条，而这份记录正是复诊时给医生看「有没有按时喂」的依据。
 * 只撤最近写的那一条：用户点的就是"刚刚那次"。
 * 但补记时间后数组是**按时间排好**的，末尾那条不一定是刚写的那次，
 * 所以补记路径要带上 at，按值精确撤掉（同值只撤一个）。
 */
export function unmarkGiven(rxId: string, at?: number): Prescription | null {
  const list = loadPrescriptions()
  const rx = list.find(p => p.id === rxId)
  if (!rx || !Array.isArray(rx.givenLog) || !rx.givenLog.length) return null
  const log = rx.givenLog.slice()
  let idx = log.length - 1
  if (typeof at === 'number') {
    const found = log.lastIndexOf(at)
    if (found >= 0) idx = found
  }
  log.splice(idx, 1)
  rx.givenLog = log
  saveAll(list)
  return rx
}

export function listForCurrentPet(): Prescription[] {
  const list = loadPrescriptions()
  const pid = activePetId()
  return pid ? list.filter(p => !p.petId || p.petId === pid) : list
}

export function newId(): string {
  return 'rx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)
}

/** 新建卡片；items 默认全部未确认 */
/**
 * 「每天 2 次 / bid / q8h」→ 每天几次。
 * 解析不出来返回 1：宁可当成一天一次，也不要凭空多排几条。
 */
export function perDayOfFreq(freq?: string): number {
  const f = (freq || '').trim()
  if (!f) return 1
  const cn = /每天\s*([一二两三四1-4])\s*次/.exec(f) || /一天\s*([一二两三四1-4])\s*次/.exec(f)
  const map: Record<string, number> = { '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '1': 1, '2': 2, '3': 3, '4': 4 }
  if (cn) return map[cn[1]] || 1
  if (/qid|每天\s*4/i.test(f)) return 4
  if (/tid|每天\s*3/i.test(f)) return 3
  if (/bid|q12h|每天\s*2/i.test(f)) return 2
  if (/qd|每天\s*1/i.test(f)) return 1
  return 1
}

/**
 * 频次 → 每几天一次（1 = 每天）。
 *
 * 为什么单独有这个：`perDayOfFreq('每月 1 次')` 会兜底返回 1，
 * 于是驱虫药「大宠爱 每月一次」被当成「每天 9 点喂一次」—— 实测的 bug。
 * 「每天几次」和「隔几天一次」是两个维度，不能塞进同一个数里。
 */
export function periodOfFreq(freq?: string): number {
  const s = String(freq || '')
  if (!s) return 1
  if (/每月|每个月|一个月一次|一月一次/.test(s)) return 30
  if (/每\s*(?:隔|隔)?\s*(?:两|2)\s*周|每两周|两週/.test(s)) return 14
  if (/每周|每週|一周一次|一星期一次|每\s*7\s*天/.test(s)) return 7
  if (/隔天|隔日|每\s*(?:两|2)\s*天/.test(s)) return 2
  return 1
}

/** 次数 → 默认钟点。用户改过一次作息就整套沿用（现在是固定默认，P1 接偏好） */
export function timesForPerDay(perDay: number, firstTime?: string): string[] {
  if (perDay >= 4) return ['08:00', '12:00', '16:00', '20:00']
  if (perDay === 3) return ['08:00', '14:00', '20:00']
  if (perDay === 2) return ['09:00', '21:00']
  return [firstTime || '09:00']
}

/** 从 now 之后、按 times 找到下一次该响的时刻（跨天也算） */
export function nextAtFromTimes(times: string[], now = Date.now()): number {
  const list = (times && times.length ? times : ['09:00'])
    .map(t => {
      const [h, m] = t.split(':').map(Number)
      return { h: h || 0, m: m || 0 }
    })
    .sort((a, b) => a.h - b.h || a.m - b.m)
  for (let d = 0; d < 8; d++) {
    for (const t of list) {
      const at = new Date(now)
      at.setDate(at.getDate() + d)
      at.setHours(t.h, t.m, 0, 0)
      if (at.getTime() > now) return at.getTime()
    }
  }
  return now + 86400000
}

export function createPrescription(input: {
  /** 归属猫：必须由调用方在**打开表单时**锁定并传入，不能用"保存那一刻"的当前猫 */
  petId?: string
  source: 'photo' | 'text'
  imageMomentId?: string
  rawText?: string
  clinic?: string
  doctor?: string
  visitDate?: string
  vetEventId?: string
}): Prescription {
  const p: Prescription = {
    id: newId(),
    // 显式传入优先；缺省仍回落到当前猫（老调用方兼容），但新表单必须传
    petId: input.petId || activePetId() || undefined,
    createdAt: Date.now(),
    source: input.source,
    imageMomentId: input.imageMomentId,
    rawText: input.rawText || '',
    clinic: input.clinic || '',
    doctor: input.doctor || '',
    visitDate: input.visitDate || '',
    vetEventId: input.vetEventId || undefined,
    items: []
  }
  const list = loadPrescriptions()
  list.unshift(p)
  saveAll(list)
  return p
}

export function addItem(rxId: string, item: Omit<RxItem, 'id' | 'confirmed'>): RxItem | null {
  const list = loadPrescriptions()
  const rx = list.find(p => p.id === rxId)
  if (!rx) return null
  const it: RxItem = {
    id: 'i_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
    ...item,
    confirmed: false
  }
  rx.items.push(it)
  saveAll(list)
  return it
}

export function confirmItem(rxId: string, itemId: string): void {
  const list = loadPrescriptions()
  const rx = list.find(p => p.id === rxId)
  const it = rx?.items.find(x => x.id === itemId)
  if (!rx || !it) return
  it.confirmed = true
  if (rx.items.every(x => x.confirmed)) rx.confirmedAt = Date.now()
  saveAll(list)
}

export function updateItem(rxId: string, itemId: string, patch: Partial<RxItem>): boolean {
  const list = loadPrescriptions()
  const rx = list.find(p => p.id === rxId)
  const it = rx?.items.find(x => x.id === itemId)
  if (!rx || !it) return false
  // 改动已确认的字段 → 退回未确认，必须重新核对（留痕语义）
  Object.assign(it, patch)
  it.confirmed = false
  rx.confirmedAt = undefined
  saveAll(list)
  return true
}

/**
 * 为已确认的条目生成待办（记录页「它盯着的日子」里看到的就是这些）。
 *
 * 合规边界不变：
 *   - 只写药名 / 频次 / 时间，**绝不写剂量**，也不写"该吃多少、能不能停"
 *   - 未核对的条目不生成任何待办
 *   - 文案只说"这是医生开的"，不替兽医下判断
 *
 * 相比上一版的变化：
 *   - 标题从「该喂药了，看医嘱卡片」改成「吃药 · 阿莫西林」——原来自动同步过来
 *     一条也叫不出是哪张单子的哪件事，用户看不出这是医嘱派生的
 *   - 用药按「天数」算出疗程截止时间（until），吃完就自动不再出现
 */
export async function buildReminders(rxId: string): Promise<number> {
  const rx = loadPrescriptions().find(p => p.id === rxId)
  if (!rx) return 0
  const list = loadReminders()
  let n = 0
  /** 本张单子里已经建过提醒的复查日：两个「复查」条目填同一天时只建一条 */
  const builtRecheckDays = new Set<string>()

  const hhmm = (ts: number) => pad2(new Date(ts).getHours()) + ':' + pad2(new Date(ts).getMinutes())
  const mdh = (ts: number) => {
    const d = new Date(ts)
    return pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + hhmm(ts)
  }

  for (const it of rx.items) {
    if (!it.confirmed) continue

    let title = ''
    let timeText = ''
    let remindAt = 0
    let repeat: Reminder['repeat'] = 'none'
    let until: number | undefined
    let intervalDays: number | undefined

    if (it.kind === 'medicine') {
      const drug = (it.drug || '').trim()
      title = drug ? t('rxIn.medTake') + ' · ' + drug : t('rxIn.medTake')
      /* 一天几次 → 一组钟点。
         以前这里要求 `it.dueAt`（用户必须手填"几点"，而且只能一个钟点），
         所以「BID 一天两次」在旧模型里根本表达不了。 */
      const perDay = it.perDay || perDayOfFreq(it.freq)
      // 没有频次就不排：原来这里算出 0 后回落到 timesForPerDay(0) → 默认每天 09:00，
      // 把「一天几次？」还没填的药静默排成每天一次（复验 major）
      if (!perDay) continue
      const period = periodOfFreq(it.freq)
      const times = (it.times && it.times.length)
        ? it.times
        : timesForPerDay(perDay, it.dueAt ? hhmm(it.dueAt) : undefined)
      const courseStart = it.dueAt || Date.now()
      remindAt = it.dueAt || nextAtFromTimes(times)
      repeat = 'daily'   // 语义是"要重复"，具体步长看 intervalDays
      // 吃 7 天就排 7 天。没有这个截止，药停了提醒还会一直响
      if (it.days && it.days > 0) until = courseStart + it.days * 24 * 60 * 60 * 1000 - 60000

      if (period > 1) {
        /* 隔天 / 每周 / 每两周 / 每月：**不写 times**。
           times 一旦有值，原生侧会按"每天"把接下来 7 天全展开一次 ——
           每月一次的药会变成连响 7 天。这里只保留一个钟点 + 间隔天数。 */
        intervalDays = period
        timeText = times[0]
        ;(it as any).__perDay = 0
      } else {
        timeText = times.length > 1 ? times.join(' / ') : times[0]
        ;(it as any).__times = times
        ;(it as any).__perDay = times.length
      }
    } else if (it.kind === 'recheck' && it.dueAt) {
      // 就诊记录那边可能已经建过同一天的复查提醒了，别再来一条（到点响两次）
      const dayKey = new Date(it.dueAt).toDateString()
      if (builtRecheckDays.has(dayKey) || findRecheckSameDay(it.dueAt, rxId)) continue
      builtRecheckDays.add(dayKey)
      title = t('remCat.visit')
      timeText = mdh(it.dueAt)
      remindAt = it.dueAt
    } else if (it.kind === 'watch' && it.days && it.days > 0) {
      /* 观察期：不刷屏排 N 条每日闹钟。只排「开始」和「到期」两条，
         中间每天的跟进放在病情观察页的今日速览里（用户打开就见，不主动打扰）。 */
      const from = it.watchFrom || rx.createdAt
      const d0 = new Date(from); d0.setHours(0, 0, 0, 0)
      const itemsText = (it.watchItems && it.watchItems.length)
        ? it.watchItems.join('、')
        : ((it.text || '').trim() || t('remCat.watch'))
      const mk = (rTitle: string, at: number): Reminder => ({
        id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
        title: rTitle,
        originalText: ((it as any).raw || it.text || '').trim() || rTitle,
        // 带日期：只写 09:00 的话，列表上两条观察期结束分不出是哪天（实测 320px 只看到 09:00）
        timeText: mdh(at),
        remindAt: at,
        createdAt: Date.now(),
        status: 'pending',
        repeat: 'none',
        category: 'watch',
        source: 'rx',
        rxId,
        petId: rx.petId
      })
      const startAt = d0.getTime() + 9 * 3600000
      // 下午才写医嘱就别补一条"今天 9 点"的过去闹钟（AlarmManager 会直接丢）
      if (startAt > Date.now()) {
        const r = mk(t('rxIn.watchRemind', [itemsText]), startAt)
        list.push(r)
        await scheduleReminder(r).catch(() => {})
        n++
      }
      const endAt = d0.getTime() + it.days * 86400000 + 9 * 3600000
      if (endAt > Date.now()) {
        /* 标题必须自己说清"哪件事结束"，而且要能把同一只猫的两张单子区分开：
           原来标题里塞的是观察项「精神、呕吐（7 天）」，两张单子在 320px 上都被截成
           「观察期结束 · 精神、呕吐（7 …」，看不出是哪张医嘱、什么药、哪天结束。
           现在改成带上这张单的主药名；日期由 timeText（12/23 09:00）和列表行展示。 */
        const medItem = rx.items.find(i => i.kind === 'medicine' && !!(i.drug || '').trim())
        const srcDrug = medItem && medItem.drug ? medItem.drug.trim() : ''
        // 药名 + 观察项都要在标题里：只有药名，两条同药不同症状的单子还是分不出
        const wi = (it.watchItems || []).join('、')
        const title = (srcDrug && wi)
          ? t('rxIn.watchFinishSrcItems', [srcDrug, wi, String(it.days)])
          : srcDrug
            ? t('rxIn.watchFinishSrc', [srcDrug, String(it.days)])
            : (wi
              ? t('rxIn.watchFinishNamed', [it.days, wi])
              : t('rxIn.watchFinish', [it.days]))
        const r = mk(title, endAt)
        list.push(r)
        await scheduleReminder(r).catch(() => {})
        n++
      }
      continue
    }
    // diet / forbid 仍然不生成定时待办：
    //   diet 会变成护理建议；forbid 是「阻止行为」，App 不替兽医执法。

    if (!title || !remindAt) continue

    const r: Reminder = {
      id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      title,
      originalText: (it.text || '').trim() || title,
      timeText,
      remindAt,
      createdAt: Date.now(),
      status: 'pending',
      repeat,
      intervalDays,
      until,
      category: it.kind === 'recheck' ? 'visit' : 'medicine',
      source: 'rx',
      rxId,
      petId: rx.petId,
      times: (it as any).__times,
      perDay: (it as any).__perDay
    }
    list.push(r)
    // 多钟点交给 syncNative 按 7 天窗口展开成多条一次性闹钟；
    // 这里再排一次会和展开出来的某一条撞在同一时刻，弹两条一样的通知。
    // 间隔 >1 天的（隔天/每周/每月）走 syncNative 的 intervalDays 分支，同理不再单排。
    const many = (Array.isArray(r.times) && r.times.length > 1)
      || (r.intervalDays != null && r.intervalDays > 1)
    if (!many) await scheduleReminder(r).catch(() => {})
    n++
  }
  saveReminders(list)
  return n
}


/** 「同一天」的判定：按自然日，不按小时。医生说的复查是"哪天去"，不是"几点几分"。 */
function sameNaturalDay(a: number, b: number): boolean {
  const da = new Date(a); da.setHours(0, 0, 0, 0)
  const db = new Date(b); db.setHours(0, 0, 0, 0)
  return da.getTime() === db.getTime()
}

/**
 * 同一天是否已经有一条待办的复查提醒。
 *
 * 为什么需要：复查有两条建提醒的路——
 *   ① 记就诊时填了复查日 → 健康页 createRecheckReminder 建一条（source: 'manual'）
 *   ② 医嘱里的「复查」条目 → buildReminders 建一条（source: 'rx'）
 * 同一天两边都填，就会建两条，到点响两次；删掉其中一张，另一条还在响。
 * 这里做唯一的查重入口，两边都调它。
 *
 * excludeRxId：编辑医嘱重新生成提醒时，别把自己上次建的那条当成"别人的"。
 */
export function findRecheckSameDay(at: number, excludeRxId?: string): Reminder | null {
  for (const r of loadReminders()) {
    if (r.category !== 'visit') continue
    if (r.status !== 'pending') continue
    if (excludeRxId && r.rxId === excludeRxId) continue
    if (sameNaturalDay(r.remindAt, at)) return r
  }
  return null
}

/** 取单张（编辑入口用） */
export function getPrescription(id: string): Prescription | null {
  return loadPrescriptions().find(p => p.id === id) || null
}

/**
 * 改卡片抬头字段。条目走 replaceItems —— 条目有增删顺序，
 * 用 patch 合并反而容易漏。
 */
export function updatePrescription(id: string, patch: Partial<Pick<Prescription,
  'source' | 'imageMomentId' | 'rawText' | 'clinic' | 'doctor' | 'visitDate' | 'vetEventId'
>>): Prescription | null {
  const list = loadPrescriptions()
  const rx = list.find(p => p.id === id)
  if (!rx) return null
  Object.assign(rx, patch)
  saveAll(list)
  return rx
}

/** 整体替换条目（编辑保存用）：保留每条自己的 id，确认状态以传入的为准 */
export function replaceItems(id: string, items: RxItem[]): void {
  const list = loadPrescriptions()
  const rx = list.find(p => p.id === id)
  if (!rx) return
  rx.items = items
  rx.confirmedAt = items.length && items.every(i => i.confirmed) ? Date.now() : undefined
  saveAll(list)
}

/** 清掉某张卡片派生的提醒。重建前必须先调，否则 buildReminders 会越堆越多。 */
export function clearRemindersOf(rxId: string): void {
  const reminders = loadReminders()
  const related = reminders.filter(r => r.rxId === rxId)
  if (!related.length) return
  related.forEach(r => { if (r.notifyId) void cancelReminder(r.notifyId).catch(() => {}) })
  saveReminders(reminders.filter(r => r.rxId !== rxId))
}

/**
 * 删除卡片：二次确认由 UI 负责；这里做级联——取消所有关联提醒。
 * 原图由调用方决定是否一并删（moments.removeMoment）。
 */
export function deletePrescription(rxId: string): void {
  const list = loadPrescriptions()
  const rx = list.find(p => p.id === rxId)
  if (!rx) return

  // 级联取消提醒，不留孤儿
  clearRemindersOf(rxId)

  saveAll(list.filter(p => p.id !== rxId))
}


/* ===== 条目的一行摘要 =====
   原来详情里把「结构化字段 + 原文」直接拼成一句：
   `阿莫西林 0.5ml 每天 2 次 ×7天阿莫西林克拉维酸钾 0.5ml 每天2次 7天`
   同一件事说了两遍，还贴在一起看不出边界。
   有结构化字段就只显示字段；原文只在"确实有别的内容"时另起一行。 */

export function rxItemLine(it: RxItem): string {
  /* 观察条目原来走通用分支：drug/dose/freq 都是空，只剩 days，
     于是渲染成「观察 3 天」—— 把"看什么"整句吞掉了。
     用户打开抽屉根本不知道要看呕吐还是伤口。 */
  if (it.kind === 'watch') {
    const items = (it.watchItems || []).filter(Boolean)
    // 有结构化观察项就用它；没有就从原文里去掉末尾的「N天」，别和后面的天数重复
    const what = items.length
      ? t('remCat.watch') + ' ' + items.join('、')
      : (it.text || '').replace(/[，,]?\s*\d+\s*天[\s\S]*$/, '').trim() || t('remCat.watch')
    if (it.dueAt) { const d = new Date(it.dueAt); return what + ' · ' + t('rxIn.watchEndOn', [pad2(d.getMonth() + 1) + '/' + pad2(d.getDate())]) }
    return it.days ? what + ' · ' + t('rxIn.nDays', [it.days]) : what
  }
  /* 复诊原来回落到原文「3天后复诊」，没有具体日期。
     病历里"3 天后"是废信息，医生要知道哪天。 */
  if (it.kind === 'recheck') {
    if (it.dueAt) {
      const d = new Date(it.dueAt)
      return t('remCat.visit') + ' · ' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) +
        ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
    }
    return (it.text || '').trim() || t('remCat.visit')
  }
  const parts = [it.drug, it.dose, it.freq].filter(Boolean).join(' ')
  if (it.days) return parts ? parts + ' · ' + t('rxIn.nDays', [it.days]) : t('rxIn.nDays', [it.days])
  return parts
}

/** 原文和结构化字段重复时返回空串，不再重复显示 */
export function rxItemRaw(it: RxItem): string {
  const text = (it.text || '').trim()
  if (!text) return ''
  const line = rxItemLine(it)
  if (!line) return text
  const norm = (x: string) => String(x).replace(/\s+/g, '')
  const t = norm(text)
  const fields = [it.drug, it.dose, it.freq, it.days ? String(it.days) : ''].filter(Boolean) as string[]
  // 原文整句等于某一个字段（最常见：text 和 drug 都是药名）→ 一个字新信息都没有
  if (fields.some(v => norm(v) === t)) return ''
  const covered = fields.every(v => t.includes(norm(v)))
  return covered ? '' : text
}

/** 来源标注文案：纯文字绝不叫「处方原文」 */

/* ===== 卡片摘要 =====
   原来的标题是 `p.visitDate || '未写日期'` 拼 `sourceLabel(p)`，
   两个字段缺一个就退化成「未写日期 · 用户自行录入 · 未经核验」——
   同时录入页根本没有 visitDate 的输入框，所以这张脸永远长这样，
   两张卡片的标题完全一样，用户根本分不出哪张是哪张。
   现在改成"说内容"：医院 + 日期 → 首个药名 → 录入时间，三层兜底。 */

function pad2(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

/**
 * 「无信息量」判定：拿这种字符串当标题等于没有标题。
 * 实测踩过：两张卡片的标题分别是 `2026-12-02 · 1` 和 `123456789` ——
 * 用户随手敲的数字被当成药名直接印在卡片上，两张卡完全分不出来。
 * 一个中文或字母都没有、长度不足 2、纯数字日期标点，都算没信息。
 */
function isJunk(s: string): boolean {
  const t = (s || '').trim()
  if (t.length < 2) return true
  if (!/[\u4e00-\u9fa5A-Za-z]/.test(t)) return true
  return false
}

/** 卡片主标题：永远给出一句能区分这张卡的信息 */
/** 截断加省略号：直接 slice 会让长标题看起来像被裁掉的 bug */
function clip(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n) + '…' : t
}

export function rxTitle(p: Prescription): string {
  const clinic = (p.clinic || '').trim()
  const date = (p.visitDate || '').trim()
  if (clinic && !isJunk(clinic)) return date ? date + ' · ' + clinic : clinic
  const first = p.items.find(i => !isJunk(i.drug || '') || !isJunk(i.text || ''))
  if (first) {
    const raw = isJunk(first.drug || '') ? (first.text || '') : (first.drug || '')
    const name = clip(raw.trim(), 18)
    return date ? date + ' · ' + name : name
  }
  if (p.rawText && !isJunk(p.rawText)) return (date ? date + ' · ' : '') + clip(p.rawText.trim(), 18)
  // 什么都认不出来时，唯一还有意义的标识就是「什么时候记的」。
  // 只到日不够：同一天存两张（一张只有照片、一张只有原文）会重名，带上分钟。
  if (date) return date + ' 就诊'
  const d = new Date(p.createdAt)
  return t('rxIn.recordedAt', [pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())])
}

/** 来源徽章：一个词，不参与"核没核"的讨论 */
export function rxSourceBadge(p: Prescription): string {
  return p.source === 'photo' ? t('rxIn.badgePhoto') : t('rxIn.badgeText')
}

/**
 * 卡面时间语义。
 * 医嘱卡片上最该被看到的是「接下来要做什么、什么时候」，
 * 原来整个卡面一个时间都没有，用户必须点进去才知道 —— 列表就白摆了。
 * 合规：只写「用药/复诊 + 时间」，绝不带药名和剂量。
 */
function dueLabel(p: Prescription): string {
  const now = Date.now()
  const upcoming = p.items
    .filter(i => (i.kind === 'medicine' || i.kind === 'recheck') && i.dueAt && i.dueAt > now)
    .sort((a, b) => (a.dueAt as number) - (b.dueAt as number))
  if (upcoming.length) {
    const it = upcoming[0]
    const d = new Date(it.dueAt as number)
    const tail = pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes())
    // 术语和记录页保持一致：待办叫「吃药」，卡片上也别叫「用药」
    return (it.kind === 'recheck' ? t('remCat.visit') : t('rxIn.medTake')) + ' ' + tail
  }
  const past = p.items.filter(i => i.dueAt).sort((a, b) => (b.dueAt as number) - (a.dueAt as number))[0]
  if (past) {
    const d = new Date(past.dueAt as number)
    return t('rxIn.lastTime') + ' ' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate())
  }
  return ''
}

/** 副标题：时间 + 条数 + 核对状态（和来源分开表达，不再出现"未经核验"配"已核对"） */
export function rxMeta(p: Prescription): string {
  const n = p.items.length
  // 「已核对」是 App 在替用户背书；核对这个动作是用户做的，措辞必须归位
  const state = p.confirmedAt ? t('galleryIn.t05') : t('galleryIn.t06')
  const parts = [dueLabel(p), n ? t('galleryIn.t102', [n]) : t('rxIn.noItems'), state]
  return parts.filter(Boolean).join(' · ')
}

/** 抽屉里的来源说明：完整合规措辞放这里，列表上只留一个词 */
export function rxSourceFull(p: Prescription): string {
  return p.source === 'photo' ? t('rxIn.srcPhoto') : t('rxIn.srcText')
}

export function sourceLabel(p: Prescription): string {
  return p.source === 'photo' ? t('rxIn.srcPhoto') : t('rxIn.srcText')
}

/* ==================== 服药依从：漏服判定 + 按天回顾 ==================== */

/**
 * 每天几次。从频次文案解析。
 *
 * 返回 0 表示「不按天算」——每月一次（驱虫）、隔天、需要时，这些都不该天天催。
 * 解析不出来也返回 0：宁可少催一次，也不要在用户没设频次的时候瞎催。
 */
export function freqPerDay(freq?: string): number {
  const s = String(freq || '')
  // 「每週」「兩週」「需要時」这些是繁体用户会写/选的写法，一起认
  if (/每月|每周|每週|隔天|隔日|需要时|需要時|必要时|必要時|按需|两周|兩週/.test(s)) return 0
  if (/\bbid\b/i.test(s)) return 2
  if (/\btid\b/i.test(s)) return 3
  if (/\bqd\b/i.test(s)) return 1
  const m = s.match(/(?:每天|每日|一日|一天)\s*([0-9一二三四五六兩两])?\s*次/)
  if (!m) return 0
  if (!m[1]) return 1
  const cn = '一二三四五六'
  const n = cn.indexOf(m[1]) >= 0 ? cn.indexOf(m[1]) + 1 : (m[1] === '兩' || m[1] === '两' ? 2 : Number(m[1]))
  return n >= 1 && n <= 6 ? n : 0
}

/**
 * 一天里第 k 次要喂，大致落在几点。取的是"人正常作息里最可能的分布"，不是医学建议。
 * 必须和 timesForPerDay 完全同一套钟点：提醒写 09:00/21:00、卡片格子却按 08/20 归顿，
 * 用户 21:25 点「晚」会被记成 20:00（实测）。
 */
const DOSE_SLOTS: Record<number, number[]> = {
  1: [9],
  2: [9, 21],
  3: [8, 14, 20],
  4: [8, 12, 16, 20]
}

function startOfDay(now: number): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * 一条打卡时刻归到哪个「槽日 + 槽位」。
 * 凌晨（早于第一顿 4 小时以上，比如 00:17 对 09:00/21:00 的药）算**前一天最后一顿**：
 * 原来直接按当天 00:17 的钟点归槽 → 00:17 被记成「今早 09:00 那顿已经喂了」
 * （复验 major：「未到 09:00 就能把早顿标记为已喂」）。凌晨喂的其实是昨晚那顿。
 */
function slotOf(ts: number, slots: number[]): { day: number; idx: number } {
  const d = new Date(ts)
  const hh = d.getHours() + d.getMinutes() / 60
  const day0 = startOfDay(ts)
  if (slots.length && hh < slots[0] - 4) {
    return { day: day0 - 86400000, idx: slots.length - 1 }
  }
  let idx = 0
  for (let i = 1; i < slots.length; i++) {
    const mid = (slots[i - 1] + slots[i]) / 2
    if (hh >= mid) idx = i
  }
  return { day: day0, idx }
}

/**
 * 一顿药的状态。
 *
 * 为什么要有这个：卡片原来只写「今天已喂 1 次 · 一天 2 次」，
 * 而「早喂了」和「晚 20:15 喂了」这个数字都是 1/2 ——
 * 用户站在猫面前问"今晚喂了没"，这个数字一点用都没有。
 * 把 givenLog 的时刻归到最近的钟点槽，才答得上"是哪顿喂的、几点喂的"。
 */
export type DoseSlot = {
  /** 该顿的钟点（9 = 09:00，与 timesForPerDay 一致） */
  hour: number
  /** 该顿已喂的实际时刻；没记就是 0 */
  at: number
  /** 到点了但还没记 —— 卡片上标琥珀的就是它 */
  due: boolean
  /** 此刻最该关注的那顿（第一个到点未记的，否则第一个未到点的） */
  next: boolean
}

export type DoseState = {
  rxId: string
  /** 这张单属于哪只猫 —— 漏服提醒必须由它自己说，别的猫不替它讨药 */
  petId?: string
  /** 主要在吃的那味药，用于开口时点名。合规边界：只说药名，不带剂量 */
  drug: string
  /** 今天该喂几次 */
  need: number
  /** 今天已记几次 */
  given: number
  /** 按现在几点，此刻该有几次 */
  expected: number
  /** 该喂没喂 */
  overdue: boolean
  /** 已过当天最后一个用药点 2 小时仍未完成——晚饭后还没喂，是真忘了 */
  serious: boolean
  lastAt: number
  /** 按钟点拆开的今日状态；算不出频次时是空数组 */
  slots: DoseSlot[]
  /** 这份状态对应的「用药日」起点（凌晨取的是前一天）：与日历日不同时文案要说「昨天」 */
  doseDay: number
  /**
   * 此刻最该补的那一顿的钟点（第一个到点未记的）。0 = 没有该补的顿。
   * 漏服提醒按它去重：一天三次的药，早顿催过不代表晚顿不用催。
   */
  dueSlot: number
}

/**
 * 某张单子今天的服药状态。
 *
 * 粒度是整张单：一次打卡 = 这一单今天喂过一轮。一张单子里有几种药时，
 * 按最多的那种频次算该喂几次——因为用户是按顿喂的，不是按药喂的。
 */
/**
 * 钟点 → 「早 / 中 / 下午 / 晚」。
 * 放在 service 里是因为日程卡片、抽屉、病情观察页三处都要用同一套称呼；
 * 各写一份出了偏差，用户会看到"晚"和"晚上"指同一件事。
 */
export function slotLabelOf(hour: number): string {
  if (hour < 11) return t('gallery.rxSlotMorning')
  if (hour < 15) return t('gallery.rxSlotNoon')
  if (hour < 18) return t('gallery.rxSlotAfternoon')
  return t('gallery.rxSlotEvening')
}

/** 由钟点表和"每顿实喂时刻"拼出状态；next 标出此刻最该关注的那顿 */
function buildSlots(hours: number[], at: number[], curHour: number): DoseSlot[] {
  const list: DoseSlot[] = hours.map((h, i) => ({
    hour: h,
    at: at[i] || 0,
    due: curHour >= h && !at[i],
    next: false
  }))
  /* next = "现在这一顿"，不是"第一个漏掉的顿"。
     原来标第一个 due，于是晚上 8 点会写「早这顿还没记」——用户明明刚喂了晚药，
     却被告知早上还欠着，一眼看去像系统没跟上。
     和归槽用同一个中点算法，保证"标出来的"和"记进去的"是同一顿。 */
  let idx = 0
  for (let i = 1; i < hours.length; i++) {
    const mid = (hours[i - 1] + hours[i]) / 2
    if (curHour >= mid) idx = i
  }
  if (list[idx]) list[idx].next = true
  return list
}

/** 某次打卡属于「按顿」的哪一顿（钟点）——与 doseStateOf 的槽位同一套 slotOf 规则。
 *  记录页显示「早/晚」必须用它，不能拿自然钟点：01:57 补记的那笔归「晚」，钟点却是 1 点
 *  （第 16 轮 iOS 复验 major：卡片写晚、记录列表写早）。 */
/** 某次打卡属于哪个用药日（slotOf 的槽日；没有频次时退化为自然日）。记录页按它分组，与卡片一致。 */
export function givenDoseDay(p: Prescription, ts: number): number {
  const meds = p.items.filter(i => i.kind === 'medicine')
  const need = Math.max(0, ...meds.map(i => freqPerDay(i.freq)))
  const slots = DOSE_SLOTS[need] || []
  if (!slots.length) return startOfDay(ts)
  return slotOf(ts, slots).day
}

export function slotHourAt(p: Prescription, ts: number): number {
  const meds = p.items.filter(i => i.kind === 'medicine')
  const need = Math.max(0, ...meds.map(i => freqPerDay(i.freq)))
  const slots = DOSE_SLOTS[need] || []
  if (!slots.length) return 0
  return slots[slotOf(ts, slots).idx]
}

export function doseStateOf(p: Prescription, now = Date.now()): DoseState | null {
  const meds = p.items.filter(i => i.kind === 'medicine' && i.confirmed)
  if (!meds.length) return null

  const need = Math.max(0, ...meds.map(i => freqPerDay(i.freq)))
  if (!need) return null

  // 疗程之外不催：吃 7 天的药，第 8 天还催就是打扰
  const ends = meds
    .filter(i => i.dueAt && i.days)
    .map(i => (i.dueAt as number) + (i.days as number) * 86400000)
  if (ends.length && now > Math.max(...ends)) return null

  // 还没到开始时间也不催（今天刚开的单、医生让明天开始吃）
  const starts = meds.filter(i => i.dueAt).map(i => i.dueAt as number)
  if (starts.length && now < Math.min(...starts)) return null

  const log = Array.isArray(p.givenLog) ? p.givenLog : []
  const slotHours = DOSE_SLOTS[need] || []

  /* 「用药日」而不是日历日：凌晨（早于首顿 - 4h，与 slotOf 同一阈值）仍算前一用药日。
     原来 dayStart 取日历日：01:0x 打卡 → slotOf 把记录归到昨晚最后一顿 → 槽日 != 今天
     → 全部丢弃，抽屉里 早「—」晚「—」、共 N 次却加 1（第 14 轮 iOS 复验 major）。
     现在任一刻度都按 slotOf(now) 的槽日取数：凌晨看到的是「昨晚那一顿已记 / 今早还没开始」，
     和 00:17 不该标「早顿已喂」的约束一致。 */
  const nowSlot = slotHours.length ? slotOf(now, slotHours) : null
  const dayStart = nowSlot ? nowSlot.day : startOfDay(now)

  /* 把记录归到"最近的那一顿"槽：早 09:12 归早，晚 21:30 归晚；凌晨归前一晚最后一顿。
     只有「槽日 === 当前用药日」的才算这一天的顿。 */
  const slotAt: number[] = slotHours.map(() => 0)
  for (const tt of log) {
    if (tt > now) continue
    if (slotHours.length) {
      const sl = slotOf(tt, slotHours)
      if (sl.day !== dayStart) continue
      if (tt > slotAt[sl.idx]) slotAt[sl.idx] = tt
    }
  }
  // 今天已喂 = 今天几个顿已被填（不是日志条数：同一顿重复记不会算成两次）
  const given = slotHours.length
    ? slotAt.filter(x => x > 0).length
    : log.filter(t => t >= dayStart && t <= now).length

  const slots = DOSE_SLOTS[need] || []
  const hour = new Date(now).getHours() + new Date(now).getMinutes() / 60
  const expected = slots.filter(h => hour >= h).length
  const lastSlot = slots.length ? slots[slots.length - 1] : 0

  const drug = meds.map(i => (i.drug || '').trim()).filter(Boolean)[0] || ''

  /* 刚录完不到 30 分钟的单不催。
     实测：上午录一条「每天 1 次」的药，9 点那顿已经过了，dueDose 立刻判定 overdue，
     用户存完卡片就被猫指着鼻子说「你还没喂药」—— 明明是他刚照医生的单子录进来的。
     只压 overdue / serious，不动 given/expected/slots：卡片上的进度照样是对的。 */
  const grace = now - (p.createdAt || 0) < 30 * 60000
  const builtSlots = buildSlots(slotHours, slotAt, hour)
  const firstDue = builtSlots.find(s => s.due && !s.at)

  return {
    rxId: p.id,
    petId: p.petId,
    drug,
    need,
    given,
    expected,
    overdue: !grace && given < expected,
    serious: !grace && given < need && hour >= lastSlot + 2,
    lastAt: log.length ? log[log.length - 1] : 0,
    slots: builtSlots,
    dueSlot: firstDue ? firstDue.hour : 0,
    doseDay: dayStart
  }
}

export type RxLineStatus = {
  /** 到点了还没喂（和抽屉里的 .due 同一口径） */
  due: boolean
  /** '今天还没喂 · 一天 3 次' / '今天已喂 1 次 · 一天 3 次'；算不出频次时为空串 */
  doseText: string
  /** '第 2/7 天'；这单没写 days 时为空串 —— 不猜 */
  courseText: string
  /** 有用药条目、且已过「开始日 + 天数」：疗程结束 */
  done: boolean
  /** 当前用药日不是日历日（凌晨窗口，显示的是「昨天」那一轮） */
  prevDay?: boolean
  /** 今天还能不能打卡：有在吃的药、疗程没结束（复查单 / 饮食单 / 已结束都不行） */
  canMark: boolean
  /** 按顿的今日状态；算不出频次 / 疗程已结束都是空数组 */
  slots: DoseSlot[]
}

/** 本地"第几天"的整数刻度，用自然日相减，不受时刻影响 */
function dateIndexOf(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * 列表行上那一行：今天喂了几次 / 疗程第几天。
 *
 * 口径和抽屉里的 rxTodayText 一致——只说"记了几次、一天几次"，
 * 不写"够了 / 还差一次"：频次是用户自己填的，差几次这种判断不该由 App 下。
 * 疗程天数按这张单自己算（不用 courseDays，那个是跨单聚合的最早开始日）。
 */
export function rxLineStatus(p: Prescription, now = Date.now()): RxLineStatus {
  const meds = p.items.filter(i => i.kind === 'medicine' && i.confirmed)

  // 疗程结束：所有写了「开始日 + 天数」的药都过点了
  const ends = meds
    .filter(i => i.dueAt && i.days)
    .map(i => (i.dueAt as number) + (i.days as number) * 86400000)
  const done = ends.length > 0 && now > Math.max(...ends)

  const st = done ? null : doseStateOf(p, now)
  /* 凌晨窗口里 doseStateOf 的用药日是前一天：文案跟着说「昨天」，不要写「今天已喂」 */
  const prevDay = !!(st && st.doseDay < startOfDay(now))
  let doseText = ''
  if (st && st.need) {
    doseText = st.given === 0
      ? t(prevDay ? 'rxIn.doseNotYetPrev' : 'rxIn.doseNotYet', [st.need])
      : t(prevDay ? 'rxIn.doseGivenPrev' : 'rxIn.doseGiven', [st.given, st.need])
  } else {
    /* 非每日频次（每月一次 / 每周一次 / 单次）：按顿算不出来，
       但卡片上必须写清"多久一次" —— 否则「大宠爱」这张卡只剩
       「复诊 12/16 · 3 条 · 你已核对」，用户不知道这药怎么喂。 */
    const f = meds.map(i => (i.freq || '').trim()).filter(Boolean)[0]
    if (f) doseText = f
  }

  let courseText = ''
  const withDays = meds.filter(i => typeof i.days === 'number' && (i.days as number) > 0)
  // 疗程结束后不再数到第几天：那时行上只说「疗程已结束」，再挂一句"第 7/7 天"是噪声
  if (!done && withDays.length) {
    const total = Math.max(...withDays.map(i => i.days as number))
    // 从哪天开始吃：优先这味药自己的 dueAt，没有就按整张单的录入日
    const startItem = withDays.find(i => typeof i.dueAt === 'number')
    const start = startItem && startItem.dueAt ? startItem.dueAt : p.createdAt
    const elapsed = Math.max(1, Math.round((dateIndexOf(now) - dateIndexOf(start)) / 86400000) + 1)
    courseText = t('gallery.rxCouse', [String(Math.min(elapsed, total)), String(total)])
  }

  return {
    due: !!(st && st.overdue),
    doseText,
    courseText,
    done,
    canMark: meds.length > 0 && !done,
    slots: st ? st.slots : [],
    prevDay
  }
}

/**
 * 现在有没有"该喂没喂"的单子。挑最该提的那一张：严重漏服优先，其次欠得多的优先。
 * 没有就返回 null——**没到点不催、疗程结束不催、没设频次不催**。
 *
 * skip 是今天已经催过的单子：一天里两张单子各催一次，不互相顶掉。
 */
export function dueDose(now = Date.now(), skip: string[] = []): DoseState | null {
  let best: DoseState | null = null
  for (const p of listForCurrentPet()) {
    if (skip.includes(p.id)) continue
    const st = doseStateOf(p, now)
    if (!st || !st.overdue) continue
    if (
      !best
      || (st.serious && !best.serious)
      || (st.serious === best.serious && st.expected - st.given > best.expected - best.given)
    ) best = st
  }
  return best
}

export type GivenDay = {
  /** 2026-12-06 */
  ymd: string
  /** 今天 / 昨天 / 12-04 */
  label: string
  /** 当天每次打卡的时刻，HH:MM */
  times: string[]
  /** 那天该喂几次（0 = 不按天算） */
  need: number
  /** 记的次数少于该喂次数 */
  short: boolean
}

/**
 * 按天回看打卡记录。
 *
 * 「记了几次」不等于「实际喂了几次」——用户可能喂了没记。所以这里只呈现记录，
 * 缺口标注成"没记"，不写成"漏服"，App 没有资格替用户认定他没喂。
 */
export function givenHistory(p: Prescription, limit = 14): GivenDay[] {
  const log = Array.isArray(p.givenLog) ? p.givenLog : []
  if (!log.length) return []

  const need = Math.max(0, ...p.items.filter(i => i.kind === 'medicine').map(i => freqPerDay(i.freq)))
  const today = startOfDay(Date.now())
  /* 按用药日分桶（与 doseStateOf / 周表同一套 slotOf）：凌晨那笔归前一晚，不再落到日历上的新一天 */
  const hSlots = DOSE_SLOTS[need] || []

  const byDay = new Map<string, number[]>()
  for (const t of log) {
    const d = new Date(t)
    const key = ymdOf(hSlots.length ? slotOf(t, hSlots).day : t)
    if (!byDay.has(key)) byDay.set(key, [])
    byDay.get(key)!.push(d.getHours() * 60 + d.getMinutes())
  }

  return [...byDay.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .slice(0, limit)
    .map(([key, mins]) => {
      const dayMs = startOfDay(new Date(key + 'T00:00:00').getTime())
      const diff = Math.round((today - dayMs) / 86400000)
      const label = diff === 0 ? '今天' : diff === 1 ? '昨天' : diff === 2 ? '前天' : key.slice(5).replace('-', '-')
      const times = mins
        .sort((a, b) => a - b)
        .map(m => pad2(Math.floor(m / 60)) + ':' + pad2(m % 60))
      return { ymd: key, label, times, need, short: need > 0 && times.length < need }
    })
}

/** 本地日期键。不能用 toISOString —— UTC+8 早上 8 点前会被算成前一天 */
function ymdOf(ts: number): string {
  const d = new Date(ts)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}

/* ==================== 这一周喂得怎么样 ==================== */

export type WeekCell = {
  ymd: string
  /** 0=周日 … 6=周六（Date.getDay 原值），表头按「一…日」排版时用 (dow+6)%7 */
  dow: number
  /** 那天该喂几次（0 = 不在疗程内，画成空） */
  need: number
  given: number
  /** full 记满 / part 记了一部分 / none 一次没记 / na 不在疗程（含未开始、已结束） */
  state: 'full' | 'part' | 'none' | 'na'
  /** 完成比例 0–1。一天喂 3 次、只记了 1 次时要能看出是"三分之一"而不是"一半" */
  ratio: number
  isToday: boolean
}

export type WeekRow = {
  rxId: string
  /** 主药名。空白时不显示药名，只显示"这张单" */
  drug: string
  /** 一天该喂几次（取这张单里最多的那种） */
  need: number
  cells: WeekCell[]
  givenTotal: number
  targetTotal: number
}

/**
 * 近 7 天（含今天）每张用药单的完成情况。
 *
 * 这是给复诊时看的：医生关心的是"有没有按时吃、漏在哪天"，
 * 不是"你今天点了没"。所以按天铺开，而不是只给一个总数。
 *
 * 两个口径上的讲究：
 *   - 今天的分母用「此刻应有几次」而不是「一天几次」：早上 9 点拨开，
 *     晚上 8 点那顿还没到，不能算成漏
 *   - 疗程外（还没开始 / 已经吃完）画成空，不计入分母——
 *     否则吃 7 天的药在第 8 天会把这一周的完成率拖低
 */
export function weekReview(now = Date.now(), days = 7): WeekRow[] {
  const todayStart = startOfDay(now)
  return rangeReview(todayStart - (days - 1) * 86400000, now, now)
}

/** 整个疗程有多长（天）。给"从开药到现在"那个区间用 */
export function courseDays(now = Date.now()): number {
  let earliest = 0
  for (const p of listForCurrentPet()) {
    const meds = p.items.filter(i => i.kind === 'medicine')
    if (!meds.length) continue
    const starts = meds.filter(i => i.dueAt).map(i => i.dueAt as number)
    const s = starts.length ? Math.min(...starts) : p.createdAt
    if (s && (!earliest || s < earliest)) earliest = s
  }
  if (!earliest) return 7
  const n = Math.round((startOfDay(now) - startOfDay(earliest)) / 86400000) + 1
  return Math.max(1, Math.min(60, n))
}

/**
 * 任意区间的服药情况。
 *
 * 「近 7 天」只是最常用的那个，不是唯一答案——复诊间隔常常不是 7 天，
 * 医生想看的是「上次开药到现在」。所以区间要能传进来。
 *
 * 返回的 cells 从 from 开始、到 to 所在日为止，**按时间正序**。
 */
export function rangeReview(from: number, to: number, now = Date.now()): WeekRow[] {
  const todayStart = startOfDay(now)
  const fromStart = startOfDay(from)
  const toStart = startOfDay(to)
  // 天数按日差算，最少 1 天，避免传反了算出 0 列
  const days = Math.max(1, Math.round((toStart - fromStart) / 86400000) + 1)
  const out: WeekRow[] = []

  for (const p of listForCurrentPet()) {
    const meds = p.items.filter(i => i.kind === 'medicine')
    const need = Math.max(0, ...meds.map(i => freqPerDay(i.freq)))
    if (!need) continue

    const starts = meds.filter(i => i.dueAt).map(i => i.dueAt as number)
    const startAt = starts.length ? Math.min(...starts) : p.createdAt
    const ends = meds
      .filter(i => i.dueAt && i.days)
      .map(i => (i.dueAt as number) + (i.days as number) * 86400000)
    const endAt = ends.length ? Math.max(...ends) : 0

    const log = Array.isArray(p.givenLog) ? p.givenLog : []
    /* 每天「记了几顿」= 当天归槽后的已填顿数（凌晨那笔归前一晚最后一顿） */
    const rSlots = DOSE_SLOTS[need] || []
    const filledByDay: Record<number, number> = {}
    if (rSlots.length) {
      for (const tt of log) {
        const sl = slotOf(tt, rSlots)
        filledByDay[sl.day] = (filledByDay[sl.day] || 0) + 1
      }
    }
    const cells: WeekCell[] = []
    let givenTotal = 0
    let targetTotal = 0

    for (let i = days - 1; i >= 0; i--) {
      const dayStart = fromStart + (days - 1 - i) * 86400000
      const isToday = dayStart === todayStart
      const d = new Date(dayStart)
      const inCourse = dayStart + 86400000 > startAt && (!endAt || dayStart < endAt)

      if (!inCourse) {
        cells.push({ ymd: ymdOf(dayStart), dow: d.getDay(), need: 0, given: 0, state: 'na', ratio: 0, isToday })
        continue
      }

      /* 分母一律按整天的「该喂几次」，今天也不例外。
         原来今天只算"此刻之前已到点的顿数"：每天 2 次（早/晚）的药下午打开
         分母=1，只喂一次显示「1 / 1 次 · 记满」，再补记一次变成不可能的「2 / 1 次」
         （17 台真机测试 major）。目标是每天几次就是几次，少记标「记了一部分」。 */
      const denom = need
      const given = rSlots.length
        ? Math.min(need, filledByDay[dayStart] || 0)
        : log.filter(t => t >= dayStart && t < dayStart + 86400000).length

      let state: WeekCell['state']
      if (denom === 0) state = 'na'          // 不按天算的药（解析不出频次）
      else if (given >= denom) state = 'full'
      else if (given > 0) state = 'part'
      else state = 'none'

      if (state !== 'na') {
        // 汇总的分子不超过分母：一天多补记的条数不能让周报出现 3/2
        givenTotal += Math.min(given, denom)
        targetTotal += denom
      }
      cells.push({
        ymd: ymdOf(dayStart), dow: d.getDay(), need: denom, given, state,
        ratio: denom > 0 ? Math.min(1, given / denom) : 0,
        isToday
      })
    }

    // 整周都不在疗程内（还没开始 / 早就吃完）→ 不占版面
    if (cells.every(c => c.state === 'na')) continue

    out.push({ rxId: p.id, drug: (meds.find(i => i.drug)?.drug || '').trim(), need, cells, givenTotal, targetTotal })
  }

  return out
}
