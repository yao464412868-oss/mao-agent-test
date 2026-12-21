/**
 * meow-selector.ts
 * 自适应召唤叫声选择引擎 + 学习反馈闭环
 *
 * 科学依据：成年猫约 16 种语音模式（闭嘴音/开口音/强张力音）。
 * 本引擎只使用温柔喵、讨食喵、呼噜等"友好音"，
 * 永远排除低吼/嘶/哈气/发情嚎叫等强张力音与繁殖叫声。
 *
 * 所有数据仅存本机 localStorage，不联网、不上传。
 */

/* ================= 数据类型 ================= */

export type Gender = 'male' | 'female' | 'unknown'
export type AgeStage = 'kitten' | 'adult' | 'senior' | 'unknown'
export type NeuterStatus = 'yes' | 'no' | 'unknown'
export type Temper = 'timid' | 'clingy' | 'aloof' | 'independent' | 'active' | 'unknown'

/** 年龄精度：精确生日 > 估算值 > 只选了阶段 */
export type AgePrecision = 'exact' | 'estimated' | 'stage'
/** 估龄来源，显示时要标出来，别让"约"伪装成"精确" */
export type AgeSource = 'owner' | 'vet' | 'shelter' | 'adoption' | 'observed'

export interface CatProfile {
  name?: string
  breed?: string
  gender?: Gender
  age?: AgeStage
  /** 选阶段时的时间戳，旧数据靠它推「幼年→成年」 */
  ageSetAt?: number
  /** 精确生日 'YYYY-MM-DD'。有它就以它为准，阶段由日期派生 */
  birthDate?: string
  /** 生日精确到哪一级：只记得年份 / 记得年月 / 记得具体哪天 */
  birthAccuracy?: 'day' | 'month' | 'year'
  /** 估算年龄：岁 + 月。知道大概几岁但不知道生日时用 */
  ageYears?: number
  ageMonths?: number
  agePrecision?: AgePrecision
  ageSource?: AgeSource
  /** 里程碑提醒过的记录（时间戳）。同一里程碑只提醒一次，别反复弹 */
  ageMilestone?: { mature?: number; senior?: number }
  neutered?: NeuterStatus
  temper?: Temper
  /** 体重（kg，选填）—— 喂奶量/热量换算用（93 号 P1） */
  weightKg?: number
}

/** 由精确年龄（岁）定阶段 —— 依据 AAHA/AAFP 2021：<1 / 1-6 / 7-10 / >10 */
export function stageOfYears(years: number): AgeStage {
  if (years < 1) return 'kitten'
  if (years < 7) return 'adult'
  if (years <= 10) return 'adult'   // 7-10 属 mature adult，App 合并到成年档
  return 'senior'
}

/** 照护里程碑：到点该做什么，而不是干巴巴报个岁数 */
export type AgeMilestone = 'mature' | 'senior'

/**
 * 当前年龄对应的最高里程碑。
 * 依据 AAHA/AAFP 2021：7 岁进入成熟成猫（开始建血检基线），>10 岁进入老年。
 */
export function milestoneOfYears(years: number): AgeMilestone | null {
  if (years >= 10) return 'senior'
  if (years >= 7) return 'mature'
  return null
}

/**
 * 还没提醒过的里程碑。返回最高那个 —— 一只 12 岁的猫不该先弹 7 岁的提示。
 * 命中后调用 markMilestone() 记住，避免每次进页面都弹。
 */
export function pendingMilestone(p: Pick<CatProfile,
  'age' | 'ageSetAt' | 'birthDate' | 'birthAccuracy' | 'ageYears' | 'ageMonths' | 'agePrecision' | 'ageSource' | 'ageMilestone'
>, now = Date.now()): AgeMilestone | null {
  const view = resolveAgeView(p, now)
  if (!view.stage || view.stage === 'unknown') return null
  // 用可用的精确年龄判断，只有阶段时退回阶段本身
  let years: number | null = null
  if (p.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(p.birthDate)) {
    const [y, m, d] = p.birthDate.split('-').map(Number)
    const born = new Date(y, m - 1, d, 12).getTime()
    if (Number.isFinite(born) && born <= now) years = (now - born) / (365.25 * 24 * 3600 * 1000)
  }
  if (years == null && p.agePrecision === 'estimated') {
    const base = Number(p.ageYears || 0) + Number(p.ageMonths || 0) / 12
    const elapsed = p.ageSetAt ? Math.max(0, (now - p.ageSetAt) / (365.25 * 24 * 3600 * 1000)) : 0
    years = base + elapsed
  }
  if (years == null) {
    // 只知道阶段：幼年不可能到 7 岁；老年直接算已到 senior
    if (view.stage === 'senior') years = 10
    else return null
  }
  const m = milestoneOfYears(years)
  if (!m) return null
  const done = p.ageMilestone || {}
  if (m === 'senior') return done.senior ? null : 'senior'
  return done.mature || done.senior ? null : 'mature'
}

export type AgeView = {
  /** 主显示文本，如「3岁7个月」/「约3岁」/「幼年」 */
  text: string
  /** 当前生命阶段 */
  stage: AgeStage
  /** 精度和来源的补充说明 */
  note: string
  precision: AgePrecision
  /** 是否由幼年推进到了成年（用于提示用户） */
  advanced: boolean
  /** 距下一个阶段的年份；没有下一阶段为 null */
  nextIn: number | null
}

/**
 * 年龄统一派生：一个锚点，所有展示由它算出来。
 *
 * 精度优先级：birthDate(精确) > ageYears/Months(估算) > age+ageSetAt(阶段兜底)。
 * 绝不把"约"伪装成精确 —— 估算值一律带「约」和来源。
 */
export function resolveAgeView(p: Pick<CatProfile,
  'age' | 'ageSetAt' | 'birthDate' | 'birthAccuracy' | 'ageYears' | 'ageMonths' | 'agePrecision' | 'ageSource'
>, now = Date.now(), lk: (key: string, args?: any[]) => string = k => k): AgeView {
  const empty: AgeView = { text: '', stage: 'unknown', note: '', precision: 'stage', advanced: false, nextIn: null }

  // ① 精确生日（可能只精确到月或年）
  if (p.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(p.birthDate)) {
    const [y, m, d] = p.birthDate.split('-').map(Number)
    const born = new Date(y, m - 1, d, 12).getTime()
    if (Number.isFinite(born) && born <= now) {
      const acc = (p as any).birthAccuracy || 'day'
      const years = (now - born) / (365.25 * 24 * 3600 * 1000)
      const wholeY = Math.floor(years)
      const wholeM = Math.floor((years - wholeY) * 12)
      // 只知道年/月时，年龄只能给"约"，不能伪装成精确到天
      const approx = acc !== 'day'
      // 只填到年份时连月份都不该报：2022-01-01 和 2022-12-31 差 12 个月，
      // 说"约4岁5个月"是虚假精度，只能说"约4岁"
      const showMonths = acc !== 'year'
      const text = wholeY < 1
        ? lk(approx ? 'age.aboutMonths' : 'age.monthOld', [Math.max(1, Math.round(years * 12))])
        : showMonths && wholeM > 0
          ? lk(approx ? 'age.aboutYearMonth' : 'age.yearMonth', [wholeY, wholeM])
          : lk(approx ? 'age.aboutYear' : 'age.year', [wholeY])
      const stage = stageOfYears(years)
      const note = acc === 'year' ? lk('age.bornYear', [`${y}年`])
        : acc === 'month' ? lk('age.bornMonth', [`${y}年${m}月`])
          : lk('age.bornOn', [`${y}年${m}月${d}日`])
      const nextIn = stage === 'kitten' ? 1 - years : stage === 'adult' && years < 7 ? 7 - years : stage === 'adult' && years <= 10 ? 10 - years : null
      return { text, stage, note, precision: approx ? 'estimated' : 'exact', advanced: false, nextIn }
    }
  }

  // ② 估算年龄：按设定时间推进
  const yearsAtSet = Number(p.ageYears || 0) + Number(p.ageMonths || 0) / 12
  if (p.agePrecision === 'estimated' && Number.isFinite(yearsAtSet) && yearsAtSet >= 0) {
    const elapsed = p.ageSetAt ? Math.max(0, (now - p.ageSetAt) / (365.25 * 24 * 3600 * 1000)) : 0
    const years = yearsAtSet + elapsed
    const wholeY = Math.floor(years)
    const wholeM = Math.floor((years - wholeY) * 12)
    const text = wholeY < 1
      ? lk('age.aboutMonths', [Math.max(1, Math.round(years * 12))])
      : wholeM > 0 ? lk('age.aboutYearMonth', [wholeY, wholeM]) : lk('age.aboutYear', [wholeY])
    const SOURCE_LK: Record<string, string> = {
      owner: 'age.sourceOwner', vet: 'age.sourceVet', shelter: 'age.sourceShelter',
      adoption: 'age.sourceAdoption', observed: 'age.sourceObserved'
    }
    const src = p.ageSource && SOURCE_LK[p.ageSource] ? lk(SOURCE_LK[p.ageSource]) : ''
    const setYmd = p.ageSetAt ? new Date(p.ageSetAt) : null
    const when = setYmd ? `${setYmd.getFullYear()}年${setYmd.getMonth() + 1}月` : ''
    const note = [src, when].filter(Boolean).join(' · ')
    const stage = stageOfYears(years)
    const nextIn = stage === 'kitten' ? 1 - years : stage === 'adult' && years < 7 ? 7 - years : stage === 'adult' && years <= 10 ? 10 - years : null
    return { text, stage, note, precision: 'estimated', advanced: elapsed >= 1, nextIn }
  }

  // ③ 阶段兜底：只推确定的一步（幼年满 1 年 → 成年）
  const stage: AgeStage = p.age || 'unknown'
  const since = p.ageSetAt
  if (!since || !Number.isFinite(since)) return { ...empty, stage }
  const years = (now - since) / (365.25 * 24 * 3600 * 1000)
  if (stage === 'kitten' && years >= 1) {
    const d = new Date(since)
    return { ...empty, stage: 'adult', note: lk('age.wasKitten', [`${d.getFullYear()}年${d.getMonth() + 1}月`]), advanced: true }
  }
  const d = new Date(since)
  return { ...empty, stage, note: lk('age.setAt', [`${d.getFullYear()}年${d.getMonth() + 1}月`]), nextIn: null }
}

export type SoundKey = 'softmew' | 'mewfood' | 'mewpurr' | 'purrsleepy' | 'meow'

export interface SoundAsset {
  key: SoundKey
  file: string
  /** 语言键：音色名与一句话说明都在 locale 里，切语言时跟着换 */
  lk: string
  dk: string
}

/** 5 个真实 CC0 WAV（static/audio/），全部为友好音，无强张力/发情音 */
export const SOUNDS: Record<SoundKey, SoundAsset> = {
  softmew: {
    key: 'softmew', file: 'cat_softmew.wav', lk: 'meow.lSoft',
    dk: 'meow.dSoft'
  },
  mewfood: {
    key: 'mewfood', file: 'cat_mewfood.wav', lk: 'meow.lFood',
    dk: 'meow.dFood'
  },
  mewpurr: {
    key: 'mewpurr', file: 'cat_mewpurr.wav', lk: 'meow.lPurr',
    dk: 'meow.dPurr'
  },
  purrsleepy: {
    key: 'purrsleepy', file: 'cat_purrsleepy_loop.wav', lk: 'meow.lSleepy',
    dk: 'meow.dSleepy'
  },
  meow: {
    key: 'meow', file: 'meow.wav', lk: 'meow.lPlain',
    dk: 'meow.dPlain'
  }
}

export type Activity = 'sleeping' | 'relaxed' | 'active' | 'hiding' | 'unknown'

export interface SelectContext {
  /**  behaviours: 睡觉 / 放松 / 活跃 / 躲起来；缺省按时间推断 */
  activity?: Activity
  /** 是否配合零食（投喂彩蛋） */
  withSnack?: boolean
  /** 当前小时 0-23；缺省读系统时间 */
  hour?: number
}

export interface MeowChoice {
  asset: SoundAsset
  /** 给用户看的一句话科普 + 个性化依据 */
  reason: string
  /** 各音效得分，便于调试与展示 */
  scores: Record<SoundKey, number>
}

/* ================= 本地存储（H5 localStorage，隐私模式静默失败） ================= */

const PROFILE_KEY = 'cat_profile_v1'
const FEEDBACK_KEY = 'cat_meow_feedback_v1'
const NAME_KEY = 'cat_name_v1'

function storage(): any {
  try { return (globalThis as any).localStorage || null } catch { return null }
}

/* ---------------- 猫资料读写 ---------------- */

/**
 * 按猫分域 key：档案资料也要跟着当前猫切换。
 * 这里直接读 store 的 activePetId，避免和 profile 页形成循环依赖。
 * legacy 猫沿用老 key，老用户数据不丢。
 */
import { activePetId, listPets, patchPetProfile } from './store'
import { t } from '../locale'
import { rawGet as readStore, rawSet as writeStore } from './store'
function scopedProfileKey(): string {
  const id = activePetId()
  const p = listPets().find(x => x.id === id)
  return p && p.isLegacy ? PROFILE_KEY : PROFILE_KEY + '_' + id
}

export function loadCatProfile(): CatProfile {
  let p: CatProfile = {}
  const raw = readStore(scopedProfileKey())
  if (raw) {
    try { p = (JSON.parse(raw) as CatProfile) || {} } catch { p = {} }
  }
  const n = readStore(NAME_KEY)
  if (!p.name && n) p.name = n
  // 没设置过的维度统一按"未知"，保证档案页四行永远有默认选中项
  return { gender: 'unknown', age: 'unknown', neutered: 'unknown', temper: 'unknown', ...p }
}

/** 按指定猫读档案。多猫群聊里 speaker 可能不是当前激活猫，不能只看 activePetId */
export function loadCatProfileOf(petId: string): CatProfile {
  const p = listPets().find(x => x.id === petId)
  const key = p && p.isLegacy ? PROFILE_KEY : PROFILE_KEY + '_' + petId
  const raw = readStore(key)
  let prof: CatProfile = {}
  if (raw) { try { prof = (JSON.parse(raw) as CatProfile) || {} } catch { prof = {} } }
  return prof
}

/**
 * 给对话用的年龄简述。没填年龄返回空串（宁可不提，也别让猫瞎猜）。
 * 形如「8 岁 7 个月，算成熟猫了」。
 */
export function ageBriefOf(petId: string, now = Date.now()): string {
  const prof = loadCatProfileOf(petId)
  const v = resolveAgeView(prof, now, t)
  if (!v.text) return ''
  const stageWord = v.stage === 'kitten' ? '还是只小猫' : v.stage === 'senior' ? '算老年猫了' : '正当壮年'
  const approx = v.precision === 'estimated' ? '（大致）' : ''
  return v.text + approx + '，' + stageWord
}

/**
 * 给对话用的档案身份（性别 / 绝育 / 品种）：档案里填过才给，没填返回空串（宁可不提，也别让猫瞎猜）。
 * 形如「性别：母猫（已绝育）；品种：布偶猫」。
 */
export function identityBriefOf(petId: string): string {
  const prof = loadCatProfileOf(petId)
  const parts: string[] = []
  const g = prof.gender === 'male' ? '公猫' : prof.gender === 'female' ? '母猫' : ''
  if (g) {
    const n = prof.neutered === 'yes' ? '（已绝育）' : prof.neutered === 'no' ? '（未绝育）' : ''
    parts.push('性别：' + g + n)
  } else if (prof.neutered === 'yes' || prof.neutered === 'no') {
    parts.push('绝育：' + (prof.neutered === 'yes' ? '已绝育' : '未绝育'))
  }
  const breed = String(prof.breed || '').trim()
  if (breed && breed !== 'unknown') parts.push('品种：' + breed.slice(0, 16))
  return parts.join('；')
}

/**
 * 极简年龄，给端侧小模型用：只要「9岁」这种。
 * 0.6B 的 prompt 越短越稳，多一个字都是噪音。
 */
export function ageShortOf(petId: string, now = Date.now()): string {
  const prof = loadCatProfileOf(petId)
  const v = resolveAgeView(prof, now, t)
  if (!v.text) return ''
  // 去掉「约」和月份，只留整数岁，避免 0.6B 念成报告
  const m = v.text.match(/(\d+)\s*岁/)
  if (m) return m[1] + '岁'
  const mm = v.text.match(/(\d+)\s*个月/)
  if (mm) return mm[1] + '个月大'
  return ''
}

/** 这只猫现在的岁数（有锚点才有值）。百科按阶段推荐要用它区分 7-10 和 10+ */
export function ageYearsOf(petId: string, now = Date.now()): number | null {
  const p = loadCatProfileOf(petId)
  if (p.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(p.birthDate)) {
    const [y, m, d] = p.birthDate.split('-').map(Number)
    const born = new Date(y, m - 1, d, 12).getTime()
    if (Number.isFinite(born) && born <= now) return (now - born) / (365.25 * 24 * 3600 * 1000)
  }
  if (p.agePrecision === 'estimated') {
    const base = Number(p.ageYears || 0) + Number(p.ageMonths || 0) / 12
    const el = p.ageSetAt ? Math.max(0, (now - p.ageSetAt) / (365.25 * 24 * 3600 * 1000)) : 0
    return base + el
  }
  // 只有阶段：老年按 10 岁算，其它返回 null（不硬猜）
  if ((p.age as string) === 'senior') return 10
  return null
}

/** 记住"这个里程碑已经提醒过"，避免每次进档案页都弹 */export function markMilestone(m: AgeMilestone, now = Date.now()): CatProfile {
  const cur = loadCatProfile()
  const prev = cur.ageMilestone || {}
  return saveCatProfile({ ageMilestone: { ...prev, [m]: now } })
}

export function saveCatProfile(patch: Partial<CatProfile>): CatProfile {
  const next: CatProfile = { ...loadCatProfile(), ...patch }
  writeStore(scopedProfileKey(), JSON.stringify(next))
  if (next.name) writeStore(NAME_KEY, next.name)
  // 同步到宠物索引：健康对比页读的是那份，不写它那边永远是空的
  const pid = activePetId()
  if (pid) patchPetProfile(pid, {
    breed: next.breed,
    age: next.age,
    birthDate: next.birthDate,
    birthAccuracy: next.birthAccuracy,
    ageYears: next.ageYears,
    ageMonths: next.ageMonths,
    agePrecision: next.agePrecision,
    ageSource: next.ageSource,
    ageSetAt: next.ageSetAt,
    gender: next.gender,
    neutered: next.neutered,
    temper: next.temper,
  })
  return next
}

/* ---------------- 反馈数据读写 ---------------- */

export type FeedbackResult = 'came' | 'ignored'

export interface FeedbackRow { success: number; ignore: number; lastAt: number }
export interface FeedbackRecord { sound: SoundKey; result: FeedbackResult; at: number }
export interface FeedbackStore {
  version: 1
  bySound: Record<SoundKey, FeedbackRow>
  history: FeedbackRecord[]
}

function emptyFeedback(): FeedbackStore {
  const bySound = {} as Record<SoundKey, FeedbackRow>
  ;(Object.keys(SOUNDS) as SoundKey[]).forEach(k => {
    bySound[k] = { success: 0, ignore: 0, lastAt: 0 }
  })
  return { version: 1, bySound, history: [] }
}

export function loadFeedback(): FeedbackStore {
  const raw = readStore(FEEDBACK_KEY)
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as FeedbackStore
      if (parsed && parsed.version === 1 && parsed.bySound) {
        const base = emptyFeedback()
        ;(Object.keys(SOUNDS) as SoundKey[]).forEach(k => {
          const row = parsed.bySound[k]
          base.bySound[k] = {
            success: Number(row && row.success) || 0,
            ignore: Number(row && row.ignore) || 0,
            lastAt: Number(row && row.lastAt) || 0
          }
        })
        base.history = Array.isArray(parsed.history) ? parsed.history.slice(-50) : []
        return base
      }
    } catch { /* 数据损坏则重建 */ }
  }
  const fresh = emptyFeedback()
  writeStore(FEEDBACK_KEY, JSON.stringify(fresh))
  return fresh
}

/** 召唤后用户点“来了 / 没理我”：加权写回本地 */
export function recordFeedback(sound: SoundKey, result: FeedbackResult): FeedbackStore {
  const store = loadFeedback()
  const row = store.bySound[sound] || { success: 0, ignore: 0, lastAt: 0 }
  if (result === 'came') row.success += 1
  else row.ignore += 1
  row.lastAt = Date.now()
  store.bySound[sound] = row
  store.history.push({ sound, result, at: Date.now() })
  if (store.history.length > 50) store.history = store.history.slice(-50)
  writeStore(FEEDBACK_KEY, JSON.stringify(store))
  return store
}

/** 档案页“它最吃这套”：返回有效次数最多的音效 */
export function getBestSound(): { sound: SoundKey; label: string; success: number; ignore: number } | null {
  const store = loadFeedback()
  let best: SoundKey | null = null
  let max = 0
  const keys = Object.keys(SOUNDS) as SoundKey[]
  for (const k of keys) {
    const s = store.bySound[k]?.success || 0
    if (s > max) { max = s; best = k }
  }
  const winner: SoundKey | null = best
  if (!winner) return null
  return {
    sound: winner,
    label: t(SOUNDS[winner].lk),
    success: store.bySound[winner].success,
    ignore: store.bySound[winner].ignore
  }
}

/* ================= 选择引擎 ================= */

/** 通用基础优先级：softmew 最安全，purrsleepy 是循环音默认不用 */
const BASE: Record<SoundKey, number> = {
  softmew: 3,
  mewfood: 0.5,
  mewpurr: 1,
  purrsleepy: -0.5,
  meow: 1.5
}

function add(scores: Record<SoundKey, number>, key: SoundKey, delta: number): void {
  scores[key] += delta
}

/**
 * 根据猫资料 + 当前上下文选择最合适的召唤叫声。
 * 规则全部来自声学行为学文献结论；强张力音与发情音永远不在候选集里。
 */
export function selectMeow(profile: CatProfile, context: SelectContext = {}): MeowChoice {
  const scores: Record<SoundKey, number> = { ...BASE }
  const hits: string[] = []

  const temper = profile.temper || 'unknown'
  // 年龄必须走统一派生：填了生日或估算值时 profile.age 是空的，
  // 直接读它会让"幼猫用高频声、老年猫低音量慢节奏"这两条规则静默失效。
  const age: AgeStage = resolveAgeView(profile, Date.now(), t).stage || 'unknown'
  const neutered = profile.neutered || 'unknown'
  const hour = typeof context.hour === 'number' ? context.hour : new Date().getHours()
  const activity: Activity = context.activity || (hour >= 22 || hour < 6 ? 'sleeping' : 'unknown')

  /* 1. 性格：决定“友好请求 / 给理由 / 亲近安抚” */
  if (temper === 'timid') {
    add(scores, 'softmew', 4)
    add(scores, 'mewpurr', 2)
    add(scores, 'meow', -2)
    add(scores, 'mewfood', -1)
    hits.push(t('meow.h01'))
  } else if (temper === 'clingy') {
    add(scores, 'mewpurr', 4)
    add(scores, 'softmew', 2)
    add(scores, 'purrsleepy', 1)
    hits.push(t('meow.h02'))
  } else if (temper === 'aloof' || temper === 'independent') {
    add(scores, 'mewfood', temper === 'aloof' ? 4 : 3)
    add(scores, 'meow', 2)
    hits.push(t('meow.h03'))
  } else if (temper === 'active') {
    add(scores, 'mewfood', 2)
    add(scores, 'meow', 2)
    hits.push(t('meow.h04'))
  }

  /* 2. 年龄：幼猫高频声触发照顾本能；老年猫要低音量慢节奏 */
  if (age === 'kitten') {
    add(scores, 'softmew', 3)
    add(scores, 'mewfood', 1)
    hits.push(t('meow.h05'))
  } else if (age === 'senior') {
    add(scores, 'purrsleepy', 3)
    add(scores, 'mewpurr', 2)
    add(scores, 'softmew', 1)
    hits.push(t('meow.h06'))
  }

  /* 3. 绝育：未绝育成年猫慎用幼猫声；已绝育避开发情联想 */
  if (neutered === 'no' && age === 'adult') {
    add(scores, 'softmew', 2)
    add(scores, 'meow', 1)
    add(scores, 'purrsleepy', -1)
    hits.push(t('meow.h07'))
  } else if (neutered === 'yes') {
    add(scores, 'softmew', 1)
    add(scores, 'mewpurr', 1)
    add(scores, 'meow', 1)
    hits.push(t('meow.h08'))
  }

  /* 4. 状态 / 时段：睡觉时段用呼噜，不打扰 */
  if (activity === 'sleeping' || hour >= 22 || hour < 6) {
    add(scores, 'purrsleepy', 5)
    add(scores, 'mewpurr', 3)
    add(scores, 'softmew', 1)
    add(scores, 'mewfood', -3)
    add(scores, 'meow', -2)
    hits.push(t('meow.h09'))
  } else if (activity === 'relaxed') {
    add(scores, 'mewpurr', 2)
    add(scores, 'purrsleepy', 2)
    add(scores, 'softmew', 1)
  } else if (activity === 'hiding') {
    add(scores, 'softmew', 3)
    add(scores, 'mewfood', 2)
    hits.push(t('meow.h10'))
  } else if (activity === 'active') {
    add(scores, 'mewfood', 2)
    add(scores, 'meow', 1)
  }

  /* 5. 配合零食：食物联想让讨食喵效果翻倍 */
  if (context.withSnack) {
    add(scores, 'mewfood', 4)
    hits.push(t('meow.h11'))
  }

  /* 6. 学习闭环：上次“来了”加分，“没理我”降权，下次自动换一个 */
  const fb = loadFeedback()
  ;(Object.keys(SOUNDS) as SoundKey[]).forEach(k => {
    const row = fb.bySound[k]
    const weight = Math.max(-2.5, Math.min(4, (row.success - row.ignore) * 0.6))
    scores[k] += weight
  })

  /* 7. 取最高分；平局时 softmew 优先（最安全通用兜底） */
  const tieOrder: SoundKey[] = ['softmew', 'mewpurr', 'mewfood', 'meow', 'purrsleepy']
  let best: SoundKey = 'softmew'
  for (const k of tieOrder) {
    if (scores[k] > scores[best]) best = k
  }

  const asset = SOUNDS[best]
  const nm = t(asset.lk)
  const ds = t(asset.dk)
  const reason = hits.length
    ? t('meow.r1', [nm, hits.slice(0, 2).join('；'), ds])
    : t('meow.r2', [nm, ds])

  return { asset, reason, scores }
}

/** 给档案页用的短科普文案（不带时段上下文，反映“常态选择”） */
export function profileHint(profile: CatProfile): string {
  return selectMeow(profile, { hour: 12, activity: 'unknown' }).reason
}
