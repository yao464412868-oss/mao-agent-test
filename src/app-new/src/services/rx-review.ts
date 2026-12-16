/*
 * 疗程复盘：用药之后，症状比用药前多了还是少了。
 *
 * 主人真正要判断的不是「药吃得对不对」，而是「用了两三天还吐不吐」——
 * 这是「继续观察」还是「回医院」的依据。医嘱（用药）和观察（症状）原来是
 * 两套互不相干的数据，这里做唯一的交叉查询。
 *
 * 合规边界（很重要，改文案前先看）：
 *   - 只说「记了几次」「比用药前多/少」「可以联系医生」
 *   - 不说「药没效果」「病情恶化」「需要换药」「建议停药」，不做任何病名结论
 *   - 只做计数比较，不做统计显著性，不给结论
 *
 * 与 prescription.ts 分开：那边已经 800 行，且这是「医嘱 × 观察」的跨域查询，
 * 不属于任何一边。
 */
import { activePetId } from './store'
import { listEvents } from './health-event'
import { listForCurrentPet, type Prescription } from './prescription'

export type CourseOutcome = {
  rxId: string
  /** 药名（第一条写了药名的用药条目），没有就返回空串 */
  drug: string
  /** 疗程起点：这味药自己的开始时间，没有就按整张单的录入日 */
  startedAt: number
  /** 疗程天数 = 该单 medicine 条目 days 的最大值，没有就算 3 */
  windowDays: number
  /** 疗程开始到现在，症状事件数 */
  during: number
  /** 等长窗口内的症状事件数：[startedAt - windowDays, startedAt) */
  before: number
  trend: 'better' | 'same' | 'worse' | 'unknown'
}

const DAY = 86400000

/** 当天 0 点，用来数「第几天」（跟 prescription.ts 的 dateIndexOf 同口径） */
function dayStart(ts: number): number {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * 单张单子的疗程复盘。没有用药条目（复查单 / 饮食单）不是「疗程」，返回 null。
 *
 * 只有症状事件参与计数，且只算当前猫的（多猫隔离）。
 */
export function courseOutcome(p: Prescription, now = Date.now()): CourseOutcome | null {
  const meds = p.items.filter(i => i.kind === 'medicine')
  if (!meds.length) return null

  // 疗程长度：写了天数的取最大；一个都没写就按 3 天（医生默认「吃三天看看」）
  const daysList = meds
    .map(i => i.days)
    .filter((d): d is number => typeof d === 'number' && d > 0)
  const windowDays = daysList.length ? Math.max(...daysList) : 3

  // 起点：优先这味药自己的开始时间；没有就退回录入时间
  const startItem = meds.find(i => typeof i.dueAt === 'number')
  const startedAt = startItem && startItem.dueAt ? startItem.dueAt : p.createdAt

  const drug = (meds.find(i => (i.drug || '').trim()) || meds[0]).drug || ''

  // 触发时机：疗程走到 60% 才下结论。刚吃药就比，比的是「吃药前」自己
  const elapsedDays = Math.floor((dayStart(now) - dayStart(startedAt)) / DAY) + 1
  if (elapsedDays < Math.round(windowDays * 0.6)) {
    return { rxId: p.id, drug, startedAt, windowDays, during: 0, before: 0, trend: 'unknown' }
  }

  // 疗程已过就不再复盘：那张卡会永远挂在那儿，等于每天提醒一次旧结论
  if (now > startedAt + windowDays * DAY) {
    return { rxId: p.id, drug, startedAt, windowDays, during: 0, before: 0, trend: 'unknown' }
  }

  const petId = activePetId() || 'legacy'
  const symptoms = listEvents(petId).filter(e => e.kind === 'symptom')
  const from = startedAt - windowDays * DAY
  const before = symptoms.filter(e => e.at >= from && e.at < startedAt).length
  const during = symptoms.filter(e => e.at >= startedAt && e.at <= now).length

  // before 窗口一条记录都没有 → 没有可比的东西，不能下结论
  let trend: CourseOutcome['trend'] = 'unknown'
  if (before === 0) {
    // 两边都是 0 时算「差不多」，但这种单子没有信息量，下面不会进候选
    trend = during === 0 ? 'same' : 'unknown'
  } else if (during > before) {
    trend = 'worse'
  } else if (during < before) {
    trend = 'better'
  } else {
    trend = 'same'
  }

  return { rxId: p.id, drug, startedAt, windowDays, during, before, trend }
}

/**
 * 只返回「该提示」的单子，按最该提的排序：变差优先，其次症状次数多的。
 * 页面最多用 1 条 —— 医嘱区顶部只放一张卡，多了就变成仪表盘了。
 */
export function reviewCandidates(now = Date.now()): CourseOutcome[] {
  const out: CourseOutcome[] = []
  for (const p of listForCurrentPet()) {
    const r = courseOutcome(p, now)
    if (!r) continue
    if (r.trend === 'unknown') continue
    // 前后都没有记录：说了等于没说
    if (r.during === 0 && r.before === 0) continue
    out.push(r)
  }
  const rank = (r: CourseOutcome) => (r.trend === 'worse' ? 0 : r.trend === 'better' ? 1 : 2)
  out.sort((a, b) => rank(a) - rank(b) || b.during - a.during)
  return out
}
