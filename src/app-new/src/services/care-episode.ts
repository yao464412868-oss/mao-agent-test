/**
 * care-episode.ts —— 护理事件：一次医嘱 = 一个有起止的照护过程
 *
 * 为什么要这一层：
 *   医嘱卡片原来是"一叠条目"，用药 / 观察 / 复查各管各的。
 *   用户看到的是三件孤立的事：到点吃药、一个"观察 N 天"的数字、一个复查日。
 *   但医生说"观察伤口 10 天，10 天后复查"时，这三件事属于同一个过程 ——
 *   同一个起点、同一个终点、同一句原文。拆散了就丢语义（实测绝育场景观察整条被吞）。
 *
 * 设计原则：**不新存一份数据**。
 *   全部从 cat_rx_v1 的处方派生。新写一份 episode 就要处理双写、迁移、删除同步，
 *   而处方本来就是这件事的唯一真相。episode 只是一个"投影"。
 *
 * 这一层提供什么：
 *   1) 把药 / 观察项 / 复查日聚成一个 Episode
 *   2) 算"第几天 / 剩几天"（按自然日，不按小时）
 *   3) 给今日速览和动态观察表单提供统一的"今天要看什么"
 */

import { loadPrescriptions, type Prescription, type RxItem } from './prescription'
import { t } from '../locale'

export type EpisodeTask = {
  /** 对应处方的条目 id，记录时可以回指 */
  itemId: string
  /** medicine = 喂药；watch = 按医嘱观察某项 */
  kind: 'medicine' | 'watch' | 'recheck'
  label: string
  /** 观察项原文（伤口 / 精神 / 食欲…），用于生成动态记录按钮 */
  watchKey?: string
}

export type CareEpisode = {
  id: string
  petId: string
  /** 事件名：从药名或原文提炼，读起来像"绝育后护理"而不是"处方 3" */
  title: string
  /** 原文全文，永远可回看 */
  rawText: string
  rxId: string
  /** 起止（自然日 0 点） */
  from: number
  until: number | null
  days: number | null
  /** 第几天（1 起）；未开始为 0，已结束为 days+1 */
  day: number | null
  active: boolean
  tasks: EpisodeTask[]
  /** 复查时间戳（没有就不显示倒计时） */
  recheckAt: number | null
}

const DAY = 86400000

function startOfDay(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** 观察项 → 可记录按钮用的短标签。词表外的原样保留，不裁剪不改写 */
function watchLabel(raw: string): string {
  const s = (raw || '').trim()
  return s.length > 8 ? s.slice(0, 8) : s
}

function titleOf(rx: Prescription, items: RxItem[]): string {
  const med = items.find(i => i.kind === 'medicine' && i.drug)
  if (med?.drug) return med.drug.replace(/^(阿莫西林|头孢)[^ ]*/, m => m) + ' · 护理期'
  const raw = (rx.rawText || items[0]?.text || '').trim()
  const first = raw.split(/[\n，,]/)[0]
  return (first.length > 12 ? first.slice(0, 12) + '…' : first) || t('remCat.watch')
}

/**
 * 把一张处方投影成护理事件。
 * 没有已确认条目、没有观察项和复查日 → 不算事件（只是资料卡）。
 */
export function episodeOf(rx: Prescription, now = Date.now()): CareEpisode | null {
  const confirmed = rx.items.filter(i => i.confirmed)
  const meds = confirmed.filter(i => i.kind === 'medicine')
  const watches = confirmed.filter(i => i.kind === 'watch')
  const rechecks = confirmed.filter(i => i.kind === 'recheck' && i.dueAt)
  if (!meds.length && !watches.length && !rechecks.length) return null

  const watchItems = watches.flatMap(i => (i.watchItems || []).map(w => ({
    itemId: i.id,
    watchKey: w,
    label: watchLabel(w)
  })))
  // 没有结构化观察项时别丢掉整条观察医嘱：让原文自己当一项，至少用户看得见
  if (!watchItems.length && watches.length) {
    watchItems.push(...watches.map(i => ({
      itemId: i.id,
      watchKey: '',
      label: watchLabel((i.text || '').trim() || t('remCat.watch'))
    })))
  }

  const from = startOfDay(watches[0]?.watchFrom || meds[0]?.dueAt || rx.createdAt)
  const watchDays = watches.map(i => i.days || 0).filter(n => n > 0)
  const medDays = meds.map(i => i.days || 0).filter(n => n > 0)
  const days = watchDays.length ? Math.max(...watchDays) : (medDays.length ? Math.max(...medDays) : null)
  const until = days ? from + days * DAY : null

  const today = startOfDay(now)
  const day = days ? Math.floor((today - from) / DAY) + 1 : null
  const active = !!day && day >= 1 && day <= days!

  const tasks: EpisodeTask[] = [
    ...meds.map(i => ({
      itemId: i.id,
      kind: 'medicine' as const,
      label: (i.drug || '').trim() || t('rxIn.medTake')
    })),
    ...watchItems.map(w => ({ itemId: w.itemId, kind: 'watch' as const, label: w.label, watchKey: w.watchKey })),
    ...rechecks.map(i => ({
      itemId: i.id,
      kind: 'recheck' as const,
      label: t('remCat.visit')
    }))
  ]

  return {
    id: 'ep_' + rx.id,
    petId: rx.petId || '',
    title: titleOf(rx, confirmed),
    rawText: (rx.rawText || '').trim(),
    rxId: rx.id,
    from,
    until,
    days,
    day,
    active,
    tasks,
    recheckAt: rechecks.length ? Math.min(...rechecks.map(i => i.dueAt as number)) : null
  }
}

/** 某只猫进行中的护理事件，按起点倒序（最近的排前面） */
export function activeEpisodes(petId: string, now = Date.now()): CareEpisode[] {
  return loadPrescriptions()
    .filter(rx => rx.petId === petId)
    .map(rx => episodeOf(rx, now))
    .filter((e): e is CareEpisode => !!e && e.active)
    .sort((a, b) => b.from - a.from)
}

/** 该猫所有事件的复查日，供病情观察页顶部倒计时用 */
export function upcomingRecheckOf(petId: string, now = Date.now()): CareEpisode | null {
  const list = loadPrescriptions()
    .filter(rx => rx.petId === petId)
    .map(rx => episodeOf(rx, now))
    .filter((e): e is CareEpisode => !!e && !!e.recheckAt && e.recheckAt > now)
    .sort((a, b) => (a.recheckAt as number) - (b.recheckAt as number))
  return list[0] || null
}
