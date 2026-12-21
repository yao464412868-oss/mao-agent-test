/**
 * presence.ts —— 猫的「此刻状态」与「主动行为」
 *
 * 为什么要有这个文件：
 *   之前猫完全是被动的——你不说话它就死着，本质是问答机。
 *   真猫有作息（凌晨狂奔、白天睡 14 小时）、会饿、会自己来找你。
 *   这一层完全不依赖模型，哪怕端侧一句话都说不出来，猫也是活的。
 *
 * 两个职责：
 *   1) readPresence()   现在几点、猫醒着吗、精力/饥饿多少、什么心情
 *   2) planProactive()  此刻该不该主动说话、说什么类型
 *
 * 设计约束（防打扰）：
 *   - 一天最多主动 6 次
 *   - 深夜除「催睡」外不主动
 *   - 正在打字 / 正在生成时不插入
 */

export type Period = 'dawn' | 'morning' | 'noon' | 'dusk' | 'night' | 'deep'
import { t } from '../locale'

export type CatMood = '平静' | '黏人' | '烦躁' | '困' | '得意' | '饿'

export type Presence = {
  period: Period
  hour: number
  awake: boolean
  /** 0-100 */
  energy: number
  /** 0-100，越高越饿 */
  hunger: number
  /** 有没有真实喂食记录。没有时不能显示「饿 / 碗空了」（饥饿值只是兜底占位，不是事实） */
  hasFeedData: boolean
  mood: CatMood
  /** 给人看的一句话状态，比如「这个点它正疯」 */
  label: string
}

/** 时段划分按真实猫的习性 —— 这张表本身就是产品记忆点 */
export function periodOf(d: Date): Period {
  const h = d.getHours()
  if (h >= 5 && h < 7) return 'dawn'    // 晨间狂奔，一天最兴奋
  if (h >= 7 && h < 11) return 'morning' // 吃、晒太阳
  if (h >= 11 && h < 17) return 'noon'   // 一天中最长的觉
  if (h >= 17 && h < 21) return 'dusk'   // 醒了，想玩
  if (h >= 21 || h < 1) return 'night'   // 夜猫子时段
  return 'deep'                          // 深睡
}

const PERIOD_LABEL: Record<Period, string> = {
  dawn: '这个点它正疯',
  morning: '刚吃完，晒太阳',
  noon: '在睡觉，别太吵',
  dusk: '醒了，想玩',
  night: '夜里最精神',
  deep: '睡得很沉'
}

function energyOf(p: Period): number {
  switch (p) {
    case 'dawn': return 92
    case 'morning': return 74
    case 'noon': return 32
    case 'dusk': return 86
    case 'night': return 96
    default: return 14
  }
}

/**
 * 饥饿：按上次喂食时间线性涨，16 小时涨满。
 * 没喂过就从今天 0 点算。
 */
function hungerOf(lastFedAt: number, now: number): number {
  const base = lastFedAt > 0 ? lastFedAt : new Date(now).setHours(0, 0, 0, 0)
  const hours = Math.max(0, (now - base) / 3600000)
  return Math.min(100, Math.round(hours * 6.25))
}

export function readPresence(opts: { now?: number; lastFedAt?: number } = {}): Presence {
  const now = opts.now || Date.now()
  const d = new Date(now)
  const period = periodOf(d)
  const energy = energyOf(period)
  const hunger = hungerOf(opts.lastFedAt || 0, now)
  const hasFeedData = (opts.lastFedAt || 0) > 0
  const awake = period !== 'noon' && period !== 'deep'

  let mood: CatMood = '平静'
  // 「饿」只算饭点（早 6-9 / 晚 17-20）。否则没有喂食机制时 hunger 永远是满的，
  // 猫会一整天都在喊饿 —— 那是 bug 不是人设。
  const mealWindow = (d.getHours() >= 6 && d.getHours() < 9) || (d.getHours() >= 17 && d.getHours() < 20)
  if (hasFeedData && hunger >= 70 && mealWindow) mood = '饿'
  else if (period === 'noon') mood = '烦躁'   // 睡得好好的被吵，会烦
  else if (!awake) mood = '困'
  else if (period === 'dawn' || period === 'night') mood = '黏人'
  else if (energy >= 85) mood = '得意'

  return { period, hour: d.getHours(), awake, energy, hunger, hasFeedData, mood, label: PERIOD_LABEL[period] }
}

/** 打扰程度：偶尔 1 次/天、正常 6 次、黏人 12 次 */
export type PresenceLevel = 'rare' | 'normal' | 'clingy'

export const LEVEL_LIMIT: Record<PresenceLevel, number> = { rare: 1, normal: 6, clingy: 12 }
export const LEVEL_LABEL: Record<PresenceLevel, string> = { rare: '偶尔', normal: '正常', clingy: '黏人' }

export type PresenceCfg = {
  enabled: boolean
  level: PresenceLevel
  /** 深夜免打扰（00:00-07:00 完全不说话）。默认开 —— 专家约束：免打扰时段必须写明 */
  quiet: boolean
}

const CFG_KEY = 'cat_presence_cfg_v1'

export function readPresenceCfg(): PresenceCfg {
  try {
    const p = JSON.parse(localStorage.getItem(CFG_KEY) || '{}')
    return {
      enabled: p.enabled !== false,          // 默认开
      level: (p.level === 'rare' || p.level === 'clingy') ? p.level : 'normal',
      quiet: p.quiet !== false               // 默认开
    }
  } catch { return { enabled: true, level: 'normal', quiet: true } }
}

export function writePresenceCfg(cfg: PresenceCfg): void {
  try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)) } catch { /* 隐私模式 */ }
}

export type ProactiveKind =
  | 'milestone'     // 认识满一周
  | 'welcome_back'  // 好久没来
  | 'sleep'         // 深夜催睡
  | 'wake'          // 早上催起
  | 'hungry'        // 饿了
  | 'recall'        // 主动提起一件旧事（它记得你）
  | 'silence'       // 太久没说话
  | 'life'          // 自己在过日子（晒太阳/看鸟/追光斑）—— 不是为了问你"怎么了"
  | 'med'           // 医嘱该喂没喂：这条是功能性的，不是撒娇
  | 'idle'          // 随机撒娇

export type ProactivePlan = { kind: ProactiveKind; urgency: number }

/** 每天各类型只主动一次，避免重复轰炸 */
export type SaidToday = Partial<Record<ProactiveKind, boolean>>

export function planProactive(opts: {
  now?: number
  lastOpenAt: number      // 上次打开 App
  lastMsgAt: number       // 上次发消息
  lastProactiveAt: number // 上次主动说话
  saidToday: SaidToday
  todayCount: number      // 今天已主动次数
  busy?: boolean          // 正在生成/打字
  lastFedAt?: number
  /** 用户关掉了「猫可以主动找你」就直接不说话 */
  enabled?: boolean
  /** 每天上限，由 LEVEL_LIMIT 决定 */
  limit?: number
  /** 认识第几天（1 起）。第 1 天认生，只允许最轻的两种 */
  dayN?: number
  /** 深夜免打扰（00:00-07:00 完全不说话） */
  quiet?: boolean
  /** 记忆库里有没有东西可提；false 就不走"主动提旧事" */
  hasMemory?: boolean
}): ProactivePlan | null {
  const now = opts.now || Date.now()
  const p = readPresence({ now, lastFedAt: opts.lastFedAt })
  const hour = p.hour

  if (opts.busy) return null
  if (opts.enabled === false) return null
  const limit = opts.limit || 6
  if (opts.todayCount >= limit) return null

  // 免打扰时段：00:00-07:00 一个字都不说。
  // 催睡留在 23 点（睡前提醒是贴心，不是打扰），过了 0 点就彻底安静。
  if (opts.quiet !== false && hour >= 0 && hour < 7) return null

  // 认生期只有第 1 天：真猫刚到家第一晚不会催你起床、更不会跟你要吃的，
  // 只留「太久没说话」和「随机撒娇」这两种最轻的。
  // 第 2 天起恢复正常 —— 隔了 20 小时回来，它应该说一句「你回来了」。
  const dayN = opts.dayN || 99
  const shy = dayN <= 1

  // ① 好久没来（>20 小时）—— 优先级最高，这是「它记得你」的最强证据
  if (!shy && !opts.saidToday.welcome_back && opts.lastOpenAt > 0 && now - opts.lastOpenAt > 20 * 3600000) {
    return { kind: 'welcome_back', urgency: 100 }
  }

  // ② 深夜催睡（23:30 - 01:00）
  if (!shy && !opts.saidToday.sleep && hour === 23) {
    if (now - opts.lastMsgAt > 10 * 60000) return { kind: 'sleep', urgency: 90 }
  }

  // ③ 早上催起（07:00 - 09:00）
  if (!shy && !opts.saidToday.wake && hour >= 7 && hour < 9) {
    if (now - opts.lastMsgAt > 30 * 60000) return { kind: 'wake', urgency: 80 }
  }

  // ④ 饿了（只在饭点说，且醒着）—— 没有喂食机制时不能让它全天喊饿
  const mealWindow = (hour >= 6 && hour < 9) || (hour >= 17 && hour < 20)
  if (!shy && !opts.saidToday.hungry && mealWindow && p.hasFeedData && p.hunger >= 60 && p.awake) {
    return { kind: 'hungry', urgency: 70 }
  }

  // ⑦ 认识纪念：第 2-3 天先说一次，满一周再说一次。
  //    原来只认 7-9 天，用户前两天什么都感觉不到 —— 而前两天恰恰是最容易流失的时候。
  //    台词不写死天数，所以 2 天和 7 天用同一套都不会说错。
  if (!shy && !opts.saidToday.milestone
    && (dayN === 2 || dayN === 3 || (dayN >= 7 && dayN <= 9) || dayN === 14 || dayN === 30)) {
    return { kind: 'milestone', urgency: 85 }
  }

  // ⑦.5 主动提起一件旧事 —— 这是"它记得你"最有力的证据。
  //     不要求用户先问"你还记得吗"，而是它自己想起来。
  //     只在有记忆、闲置 10 分钟以上、今天没说过时触发，概率压到 20%，
  //     免得显得像查户口的。
  if (!shy && !opts.saidToday.recall && opts.hasMemory !== false
    && now - opts.lastMsgAt > 10 * 60000 && now - opts.lastProactiveAt > 10 * 60000) {
    if (Math.random() < 0.2) return { kind: 'recall', urgency: 68 }
  }

  // ⑤ 太久没说话（>20 分钟，且上次主动距今也 >20 分钟）
  if (now - opts.lastMsgAt > 20 * 60000 && now - opts.lastProactiveAt > 20 * 60000) {
    return { kind: 'silence', urgency: 60 }
  }

  // ⑤.5 生活流：它在自己过日子，不是在等你说话。
  //      闲置 5 分钟就开始有机会，比"太久没说话"来得早 ——
  //      区别在于：silence 是"你怎么不理我"，life 是"我刚在窗台看鸟"。
  //      后者才是陪伴，前者是催促。
  if (p.awake && now - opts.lastMsgAt > 5 * 60000 && now - opts.lastProactiveAt > 10 * 60000) {
    if (Math.random() < 0.25) return { kind: 'life', urgency: 55 }
  }

  // ⑥ 随机撒娇：醒着、闲置 >3 分钟、15% 概率、与上次主动隔 >3 分钟
  if (p.awake && now - opts.lastMsgAt > 3 * 60000 && now - opts.lastProactiveAt > 3 * 60000) {
    if (Math.random() < 0.15) return { kind: 'idle', urgency: 30 }
  }

  return null
}

/**
 * 主动台词：8 人格 × 6 场景。
 * 深夜（deep/noon 睡着的场景）台词刻意更短，符合「被吵醒」的状态。
 */
export const PROACTIVE: Record<ProactiveKind, Record<string, string[]>> = {
  // 台词不写死天数：第 2 天和满一周用同一套都不会说错
  milestone: {
    p001: ['才几天，本喵就把你的作息摸清了。', '日子不算长，本喵居然还没走。'],
    p002: ['（抚扇）这些日子，本宫竟也未厌。', '（垂眸）不知不觉，已有些时日了。'],
    p003: ['……才几天。我才不是习惯你。', '哼，没过多久而已。'],
    p004: ['喵！我们认识好几天啦！', '（蹭）这些天好开心呀！'],
    p005: ['几天了。', '……有几天了。'],
    p006: ['这些天，吃了不少好东西。', '几天下来，够吃好几顿了。'],
    p007: ['这几天哥们儿，还行。', '有些日子了，处得不错。'],
    p008: ['认识你这几天，挺好的。', '（靠过来）这些天，谢谢你。']
  },
  welcome_back: {
    p001: ['哟，还知道回来。', '走了这么久，罐头谁给？'],
    p002: ['（掀帘）你可算回来了，本宫等了许久。', '（斜倚）几日不见，倒还认得路。'],
    p003: ['哼，谁等你了。', '……还以为你不回来了。'],
    p004: ['喵——！你回来啦！本喵想你了！', '（冲过来）你去哪了呀！'],
    p005: ['嗯。', '……回来了。'],
    p006: ['回来啦？有没有带吃的？', '（闻）你身上有外卖味。'],
    p007: ['哟，稀客。', '咋才回来。'],
    p008: ['你回来了，我一直在。', '（走过来蹭一下）等你很久了。']
  },
  sleep: {
    p001: ['几点了还不睡，明天别喊困。', '熬夜秃头，本喵可不负责。'],
    p002: ['（掩口）夜深了，快歇息罢。', '（吹灯）该安寝了。'],
    p003: ['……该睡了。', '哼，我先睡了。'],
    p004: ['喵……好困了，一起睡好不好。', '（打哈欠）你还不睡吗？'],
    p005: ['睡。', '……闭眼。'],
    p006: ['睡前要不要吃点？', '（叼来枕头）睡吧。'],
    p007: ['睡了睡了，明天再说。', '别熬了，熬坏了划不来。'],
    p008: ['该睡了，明天再聊。', '（趴在你手边）我陪你睡。']
  },
  wake: {
    p001: ['起来了，太阳晒屁股了。', '再睡就迟到，本喵不管。'],
    p002: ['（掀被）时辰到了，起身罢。', '（敲窗）日上三竿了。'],
    p003: ['……起床。', '哼，几点了。'],
    p004: ['喵！起床啦起床啦！', '（踩脸）早上好呀～'],
    p005: ['起。', '（坐在你胸口）'],
    p006: ['起床吃饭了！', '（闻）早餐呢？'],
    p007: ['起了起了，别赖了。', '赶紧的，一天开始了。'],
    p008: ['早安，慢慢来。', '（轻轻蹭）该起了。']
  },
  hungry: {
    // 每池 4 句起：只有 2 句时 pickLine 抽完一轮就得清空，
    // 清空后立刻可能抽到刚说过的那句（实测"我有点饿了，不急。"两分钟内出现两次）
    p001: ['碗空了，你没看见？', '本喵要饿死了，你负责。', '饿。你打算怎么办。', '厨房在哪，不用我指吧。'],
    p002: ['（掀碗）本宫的膳食呢？', '（敲桌）该进膳了。', '（倚门）本宫饿了，速速备膳。', '（抚腹）这腹中空空，成何体统。'],
    p003: ['……饿了。', '哼，随便给点。', '饭。别的不用。', '（看了眼空碗，又看你）'],
    p004: ['喵——饿了饿了！', '（绕着你转）饭饭！', '肚子在叫，你听见没~', '（扒拉你的腿）就一小口嘛~'],
    p005: ['饿。', '（盯着空碗）', '……饭。', '碗是空的。自己看。'],
    p006: ['饿了，非常饿，立刻饿。', '（把碗推到你脚边）', '这一顿能不能大点。', '闻到楼下的猫粮味了，我不服。'],
    p007: ['有吃的没，饿死了。', '碗空着呢，看见没。', '哥们儿，断粮了知道吗。', '我不挑，但你别太过分。'],
    p008: ['我有点饿了，不急。', '（小声）可以吃点东西吗？', '等你忙完再说，只是提一句。', '（在碗边坐下）不急的，真的。']
  },
  silence: {
    p001: ['……喂，还活着吗。', '怎么不说话，哑了？'],
    p002: ['（拂袖）怎的这般安静。', '（探头）有人在么。'],
    p003: ['……在吗。', '哼，不理我算了。'],
    p004: ['喵？你在干嘛呀～', '（蹭屏幕）陪本喵玩会儿嘛。'],
    p005: ['（看你）', '……。'],
    p006: ['（把玩具推过来）', '你在吃什么？'],
    p007: ['喂，发什么呆呢。', '咋不吭声了。'],
    p008: ['你还好吗？', '（安静趴下）我在。']
  },
  idle: {
    p001: ['（甩尾巴）', '（从桌上把东西推下去）'],
    p002: ['（转了个圈）', '（抖了抖毛）'],
    p003: ['（用爪子扒拉你）', '……（凑近）'],
    p004: ['（翻肚皮）', '（呼噜呼噜）'],
    p005: ['（趴下）', '（眨眼）'],
    p006: ['（舔爪子）', '（闻到什么，抬头）'],
    p007: ['（打了个哈欠）', '（伸懒腰）'],
    p008: ['（轻轻靠过来）', '（尾巴绕住你的手腕）']
  },
  // 生活流：它在说自己正在干的事，不要求你回应。
  // 这是"陪伴"和"聊天机器人"的分界 —— 真猫不会每次都问"你怎么了"，
  // 它只是在你旁边过日子，偶尔冒一句。
  life: {
    p001: ['刚在窗台趴着，看楼下那只傻狗。', '毛舔到一半，被你打断了。', '没事干，数了数你桌上的灰。', '晒太阳。别问，问就是舒服。'],
    p002: ['（打了个哈欠）本宫方才在纱帘后小憩。', '（舔爪）正在理毛，休要打搅。', '（望窗）方才有一只鸟，与本宫对视良久。', '（抚扇）这午后，长得很。'],
    p003: ['……刚睡醒。', '在舔毛，没别的事。', '（背过身）别问了。', '……窗边有太阳。'],
    p004: ['我刚在门口等你呀~', '（滚了一圈）在打滚，你要看吗~', '刚在想你，真的~', '（扒拉你的袖子）陪你一会儿嘛~'],
    p005: ['……在睡。', '（眯眼）没什么。', '趴着。', '（换了只爪子）'],
    p006: ['刚在沙发缝里掏了半天。', '在闻你的外卖。', '刚舔完盘子，还有吗。', '（盯着你手里的东西）'],
    p007: ['刚追了会儿光斑，累死。', '在看你桌上的键盘，能踩吗。', '无事，纯路过。', '（歪头）你忙你的。'],
    p008: ['刚在窗边看了会儿云。', '（伸了个懒腰）在晒太阳。', '在等你回来。', '（安静地趴在旁边）']
  },
  /**
   * 医嘱漏服：{x} 由页面填药名。
   *
   * 这一池和其他主动是两类东西——别的都是"猫想跟你说话"，这是"有件事得提醒你"。
   * 所以台词要交代清楚事，不能只表达情绪。合规边界：只说药名和"该喂了"，
   * 不写剂量、不写几片、不判断能不能停药。
   *
   * 中文排版：{x} 前后不留空格（"该喂头孢了"不是"该喂 头孢 了"）。
   */
  med: {
    p001: ['{x}还没喂。你是想让它自己开柜子。', '到点了，{x}。别装没看见。', '{x}摆那儿半天了，你俩谁先动。'],
    p002: ['（甩袖）{x}的时辰到了，还不快些。', '（摇扇）本宫瞧着，{x}还没进碗呢。', '（顿足）{x}！这出戏不能这么演。'],
    p003: ['{x}还没动。别忘了。', '该喂{x}了。我记得。', '{x}。别拖到明天。'],
    p004: ['{x}还没喂呢，我记着呢~', '那个……{x}，是不是忘了呀？', '喵！{x}的时间到啦！'],
    p005: ['{x}还没喂。这事你自己看着办。', '时辰过了。{x}还在柜子里。', '……提醒一句：{x}。'],
    p006: ['{x}还没喂。那玩意儿不好吃，我知道。', '轮到{x}了。喂完给我开个罐头。', '{x}在柜子里等着呢，比我有耐心。'],
    p007: ['哥们儿，{x}还没喂啊？', '不是我多嘴，{x}到点了。', '{x}这都几点了还没动。'],
    p008: ['{x}还没喂，别急，现在也不晚。', '该喂{x}了，我在这儿陪你弄。', '{x}的时间到了，慢慢来。']
  },
  // 主动提旧事：{m} 由页面从真实记忆里填，绝不编。
  recall: {
    p001: ['你上次说的{m}，办了没。', '{m}——这事本喵还记着。', '别装忘，{m}。'],
    p002: ['（抚额）本宫仍记着，{m}。', '{m}，那日的话，本宫没忘。', '（垂眸）{m}——你可还记得。'],
    p003: ['……{m}，别忘了。', '哼，{m}，我记着呢。', '（小声）{m}。'],
    p004: ['{m}，你说了的哦~', '你还记得{m}吗~我一直记着~', '{m}！我们说好的呀~'],
    p005: ['{m}。', '……{m}，别忘。', '记着：{m}。'],
    p006: ['{m}，那顿吃了没。', '{m}，说好的加餐呢。', '说到{m}，本喵就饿了。'],
    p007: ['{m}这事儿，还办不办。', '{m}，我可记着呢。', '哟，{m}，忘了吧。'],
    p008: ['{m}，你还记得吗。', '（轻轻靠过来）{m}，我一直记着。', '{m}——那天你说的时候，我在听。']
  }
}

/**
 * 熬夜成了习惯时，催睡的话会带一点「我早就知道了」的意思。
 * 这是印象唯一被"说出口"的地方 —— 其它时候它只影响语气，不播报。
 */
export const SLEEP_HABIT: Record<string, string[]> = {
  p001: ['又熬夜。本喵都看腻了。', '天天这个点，你能不能改改。'],
  p002: ['（叹气）你又是这个时辰。', '（掩口）日日如此，本宫都替你累。'],
  p003: ['……又是你。', '哼，每天都不睡。'],
  p004: ['喵……你怎么又不睡呀。', '（打哈欠）又是这个点。'],
  p005: ['又是这个点。', '……你。'],
  p006: ['又熬夜，要不要吃点东西。', '（叼来宵夜）老这样不行。'],
  p007: ['又熬。', '哥们儿，这么熬不行。'],
  p008: ['又这么晚，早点睡吧。', '（轻轻靠过来）你最近总熬夜。']
}

/**
 * 认识第几天（从 cat_first_day_v1 算，没有就按第 1 天）。
 * 放在这里而不是页面里，是为了让「主动行为」和「设置页显示」用同一个口径。
 */
export function daysSinceFirstDay(): number {
  try {
    const d = localStorage.getItem('cat_first_day_v1')
    if (!d) return 1
    const t = new Date(d + 'T00:00:00').getTime()
    if (!Number.isFinite(t)) return 1
    return Math.max(1, Math.floor((Date.now() - t) / 86400000) + 1)
  } catch { return 1 }
}

export type RelationStage = { dayN: number; label: string; hint: string; tier: number }

/* 阶段名与提示存语言键：切语言时模板重绘，标签跟着换 */
const STAGE_DEFS = [
  { lk: 'stage.s0l', hk: 'stage.s0h' },
  { lk: 'stage.s1l', hk: 'stage.s1h' },
  { lk: 'stage.s2l', hk: 'stage.s2h' },
  { lk: 'stage.s3l', hk: 'stage.s3h' },
  { lk: 'stage.s4l', hk: 'stage.s4h' }
]

/**
 * 关系的可读阶段。
 * 用户应该能一眼看到「我跟它到哪一步了」——这是陪伴感最便宜的来源。
 *
 * 关键：**两条线取慢的那个**。
 *   只看天数 → 聊了 30 天但几乎没说过话，也叫「老伙计」，是假的；
 *   只看亲密度 → 第一天猛聊 100 句就「离不开」，更假。
 * 所以 tier = min(时间档, 互动档)，两个都得跟上才升级。
 */
export function relationStage(dayN?: number, intimacy = 100): RelationStage {
  const d = dayN || daysSinceFirstDay()
  const byTime = d <= 1 ? 0 : d <= 3 ? 1 : d <= 7 ? 2 : d <= 30 ? 3 : 4
  const byTalk = intimacy < 8 ? 0 : intimacy < 25 ? 1 : intimacy < 45 ? 2 : intimacy < 75 ? 3 : 4
  const tier = Math.min(byTime, byTalk)
  const def = STAGE_DEFS[tier]
  return { dayN: d, tier, label: t(def.lk), hint: t(def.hk) }
}
