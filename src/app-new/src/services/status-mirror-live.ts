/**
 * status-mirror-live.ts —— 状态镜的运行态：从本机真实数据拼出 buildStatusMirror 的输入 + 文案翻译。
 * 与纯函数 status-mirror.ts 分开，方便 node 只测纯逻辑。
 */
import { t } from '../locale'
import { rawGet } from './store'
import { listFeedTimes, readLastFedAt } from './feeding'
import { listEvents } from './health-event'
import { buildStatusMirror, type StatusMirror, type MirrorSymptom, type MirrorFollow } from './status-mirror'

const SYM_WORD_KEY: Record<string, string> = {
  vomit: 'mirror.symVomit', diarrhea: 'mirror.symDiarrhea', not_eating: 'mirror.symNotEating', lethargy: 'mirror.symLethargy',
  urine: 'mirror.symUrine', scratch: 'mirror.symScratch', hairball: 'mirror.symHairball', sneeze: 'mirror.symSneeze',
}
const SYM_NOUN_KEY: Record<string, string> = {
  vomit: 'diary.symNounVomit', diarrhea: 'diary.symNounDiarrhea', not_eating: 'diary.symNounNotEating', lethargy: 'diary.symNounLethargy',
  urine: 'diary.symNounUrine', scratch: 'diary.symNounScratch', hairball: 'diary.symNounHairball', sneeze: 'diary.symNounSneeze',
}

function symWord(code: string): string {
  const key = SYM_WORD_KEY[code] || ''
  if (key) { const v = t(key); if (v && v !== key) return v }
  return t('mirror.moodUnwell')
}
function symNoun(code: string): string {
  const key = SYM_NOUN_KEY[code] || ''
  if (key) { const v = t(key); if (v && v !== key) return v }
  return t('diary.symNounOther')
}

function readJson(key: string): any {
  try { const r = rawGet(key); return r ? JSON.parse(r) : null } catch { return null }
}

export function readStatusMirror(petId: string, now = Date.now()): StatusMirror | null {
  const d = new Date(now)
  const day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const day1 = day0 + 86400000
  let fedToday: number[] = []
  let lastFedAt = 0
  let events: any[] = []
  try { fedToday = listFeedTimes(petId, day0, day1) } catch { /* 忽略 */ }
  try { lastFedAt = readLastFedAt(petId) } catch { /* 忽略 */ }
  try { events = listEvents(petId) as any[] } catch { events = [] }
  const symptomToday: MirrorSymptom[] = events
    .filter(e => e && e.kind === 'symptom' && e.symptom && e.at >= day0 && e.at < day1)
    .map(e => ({ symptom: String(e.symptom), at: e.at, count: Number(e.count) || 1 }))

  // 跟进结果：只看今天亲手答过的「好了/还没/更糟」（结构化 cat_health_followup_v1.done；closed 不算）
  let follow: MirrorFollow | null = null
  let followSym = ''
  try {
    const fu = readJson('cat_health_followup_v1')
    const done = (fu && fu.done) || {}
    let bestAt = 0
    for (const id of Object.keys(done)) {
      const rec = done[id]
      if (!rec || !rec.at || rec.at < day0 || rec.at >= day1) continue
      const a = rec.a
      if (a !== 'better' && a !== 'same' && a !== 'worse') continue
      if (rec.at >= bestAt) {
        bestAt = rec.at
        follow = a
        const ev = events.find((e: any) => e && e.id === id)
        followSym = ev && ev.symptom ? String(ev.symptom) : ''
      }
    }
  } catch { /* 忽略 */ }

  return buildStatusMirror({ now, fedToday, lastFedAt, symptomToday, follow, followSym })
}

/** 「一句为什么」翻成人话（参数里的症状码换成词） */
export function mirrorWhyText(m: StatusMirror): string {
  const w = m.why
  const args = w.args || []
  if (w.key === 'mirror.whySymptom') {
    const n = args[0] != null ? args[0] : 1
    const code = args[1] != null ? String(args[1]) : ''
    return t('mirror.whySymptom', [String(n), symWord(code)])
  }
  if (w.key === 'mirror.whyBetter' || w.key === 'mirror.whySame' || w.key === 'mirror.whyWorse') {
    const code = args[0] != null ? String(args[0]) : ''
    return t(w.key, [code ? symNoun(code) : t('diary.symNounOther')])
  }
  return t(w.key, args.map(String))
}

export function mirrorEnergyText(m: StatusMirror): string {
  return t(m.energy === 'high' ? 'mirror.energyHigh' : m.energy === 'mid' ? 'mirror.energyMid' : 'mirror.energyLow')
}
export function mirrorMoodText(m: StatusMirror): string {
  if (m.mood === 'unwell') return t('mirror.moodUnwell')
  if (m.mood === 'notyet') return t('mirror.moodNotYet')
  return ''
}
export function mirrorHungerText(m: StatusMirror): string {
  if (m.hunger === 'recent') return t('mirror.hungerRecent')
  if (m.hunger === 'today') return t('mirror.hungerToday')
  if (m.hunger === 'hours') return t('mirror.hungerHours', [String(m.hungerN)])
  if (m.hunger === 'days') return t('mirror.hungerDays', [String(m.hungerN)])
  return ''
}
