/**
 * status-mirror.ts —— 状态镜（B2）：首页 / 档案页那一行「精力 · 肚子 · 心情 + 一句为什么」
 *
 * 诚实红线（按专家评审收紧后）：
 *   · 没有任何真实记录（没记过喂食、今天没记症状、也没有跟进结果）→ 返回 null，界面不渲染这一行。
 *   · 肚子只报「记录」，不喊饿：刚喂过 / 今天喂过 / 离上次记录 N 小时或 N 天；没记过就不显示这一项。
 *   · 心情只来自记录：今天记了症状 → 不太舒服；昨天症状的跟进答了「还没/更糟」→ 还没好；否则不显示心情。
 *   · 精力只来自当前时段（presence.periodOf）——是时钟事实，不是编的测量值。
 * 纯函数，node 可测。
 */
import { periodOf } from './presence'

export type MirrorSymptom = { symptom: string; at: number; count?: number }
export type MirrorFollow = 'better' | 'same' | 'worse'

export type StatusMirrorInput = {
  now: number
  /** 今天（本地日）喂食时间戳（可空） */
  fedToday: number[]
  /** 最近一次喂食时间戳（0 = 从没记过；晚于 now 视为无效） */
  lastFedAt: number
  /** 今天（本地日）记下的症状事件（带 count 次数） */
  symptomToday: MirrorSymptom[]
  /** 昨天/前天症状的跟进结果（只有用户亲手点了 好了/还没/更糟 才有；没答/关闭 = null） */
  follow?: MirrorFollow | null
  /** follow 对应的症状码（用来写「昨天的呕吐」） */
  followSym?: string
}

export type StatusMirror = {
  energy: 'high' | 'mid' | 'low'
  /** recent=3h 内刚喂过 / today=今天记过 / hours=离上次记录 N 小时 / days=离上次记录 N 天 / none=从没记过（不显示） */
  hunger: 'recent' | 'today' | 'hours' | 'days' | 'none'
  /** hours/days 时的数字 */
  hungerN: number
  /** unwell=今天记了症状 / notyet=跟进答了还没或更糟 / none=不显示 */
  mood: 'unwell' | 'notyet' | 'none'
  fedCountToday: number
  symptomToday: MirrorSymptom[]
  why: { key: string; args?: (string | number)[] }
}

function clockOf(ts: number): string {
  const d = new Date(ts)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}
function dateShort(ts: number): string {
  const d = new Date(ts)
  return (d.getMonth() + 1) + '/' + d.getDate()
}

export function buildStatusMirror(inp: StatusMirrorInput): StatusMirror | null {
  const now = inp.now || Date.now()
  const d = new Date(now)
  const period = periodOf(d)
  const fedToday = (inp.fedToday || []).filter(x => typeof x === 'number' && x > 0).sort((a, b) => a - b)
  const syms = (inp.symptomToday || []).filter(x => x && x.symptom).sort((a, b) => a.at - b.at)
  // 上次喂食：未来时间（改了系统时间/时钟回拨）当无效，不算「刚喂过」
  const hasFeed = inp.lastFedAt > 0 && inp.lastFedAt <= now + 60000
  const follow = inp.follow === 'better' || inp.follow === 'same' || inp.follow === 'worse' ? inp.follow : null

  // 没有任何真实记录 → 不显示这一行（宁可不出现，也不拿时段充数）
  if (!hasFeed && !syms.length && !follow) return null

  let energy: StatusMirror['energy'] = 'mid'
  if (syms.length) energy = 'low'
  else if (period === 'dawn' || period === 'dusk' || period === 'night') energy = 'high'
  else if (period === 'morning') energy = 'mid'
  else energy = 'low'

  let hunger: StatusMirror['hunger'] = 'none'
  let hungerN = 0
  if (hasFeed) {
    const hours = Math.max(0, (now - inp.lastFedAt) / 3600000)
    if (hours <= 3) hunger = 'recent'
    else if (fedToday.length > 0) hunger = 'today'
    else if (hours < 24) { hunger = 'hours'; hungerN = Math.max(4, Math.floor(hours)) }
    else { hunger = 'days'; hungerN = Math.floor(hours / 24) }
  }

  const mood: StatusMirror['mood'] = syms.length ? 'unwell' : (follow === 'same' || follow === 'worse' ? 'notyet' : 'none')

  // 一句为什么：症状 → 跟进 → 喂食记录（按事实优先级；绝不写「饿/碗空了」）
  let why: StatusMirror['why']
  if (syms.length) {
    let cnt = 0
    for (const s of syms) cnt += Math.max(1, Math.round(Number(s.count) || 1))
    why = { key: 'mirror.whySymptom', args: [cnt, syms[0].symptom] }
  } else if (follow) {
    const k = follow === 'better' ? 'mirror.whyBetter' : follow === 'same' ? 'mirror.whySame' : 'mirror.whyWorse'
    why = { key: k, args: [inp.followSym || ''] }
  } else if (hunger === 'recent') {
    why = { key: 'mirror.whyRecent', args: [clockOf(inp.lastFedAt)] }
  } else if (hunger === 'today') {
    why = { key: 'mirror.whyFedToday', args: [fedToday.length, clockOf(fedToday[fedToday.length - 1])] }
  } else if (hunger === 'hours' || hunger === 'days') {
    why = { key: 'mirror.whyLastFedOn', args: [dateShort(inp.lastFedAt), clockOf(inp.lastFedAt)] }
  } else {
    why = { key: 'mirror.whySleep' }
  }

  return { energy, hunger, hungerN, mood, fedCountToday: fedToday.length, symptomToday: syms, why }
}
