/**
 * group-dynamics.ts —— 多猫群聊的"关系层"（谁接话、谁劝架、谁跟谁吵）
 *
 * 参考（公开资料，非编造）：
 *   · SillyTavern 群聊：默认 Swap 模式——上下文里只放当前发言者的角色卡，
 *     所以每只角色只会用自己的记忆和口癖说话，不会把别人的设定认成自己的；
 *     发言顺序用「被点名的角色优先 + 其余按 talkativeness 概率」，
 *     并且提示"全员共享聊天记录，但角色卡不共享"。
 *   · Character.AI Rooms / 同类多角色群聊：也是轮转 + 被@优先，靠人设差异撑住群感。
 *   · 中文群聊实践里反复提到的一句：没有冲突的群聊很无聊 ——
 *     所以这里显式加入「顶嘴 / 争宠 / 劝架」三种关系戏，而不只是轮流说话。
 *
 * 本文件只产出"台词 + 该谁说话"，不碰模型、不碰存储。
 */

import { pickLine } from './lines'
import { GROUP_LINES_HANT, CHIME_TOPIC_HANT } from './group-dynamics.hant'
import { currentLocale } from '../locale'

export type Scene = 'chime' | 'mediate' | 'rivalry' | 'quarrel'

/** 人格 → 角色位：谁爱挑事、谁会劝架、谁只会补一刀 */
export type Role = 'hot' | 'soft' | 'drama' | 'aloof' | 'proud' | 'food'

export const ROLE_OF: Record<string, Role> = {
  p001: 'hot',
  p002: 'drama',
  p003: 'proud',
  p004: 'soft',
  p005: 'aloof',
  p006: 'food',
  p007: 'hot',
  p008: 'soft'
}

/**
 * 健谈程度（0-1）：没被点名时插话的概率。
 * 高冷 0.18、戏精 0.85 —— 群聊里有人抢麦有人沉默，才不像一台机器轮流念稿。
 */
export const TALKATIVENESS: Record<string, number> = {
  p001: 0.72,
  p002: 0.85,
  p003: 0.38,
  p004: 0.55,
  p005: 0.18,
  p006: 0.5,
  p007: 0.65,
  p008: 0.3
}

/** 猫对猫说的话。主语是"你/它/你们"，不带主人称呼 —— 这是猫际对话，不是对主人说 */
/**
 * chime 是"另一只猫插一句"（对上一只猫说）。
 *
 * 真机实测：这一池原来是「（鼓掌）好一出大戏。」「这剧本谁写的，给我改。」
 * 「别吵啦，一人一半好不好。」—— 全是**吵完架之后的反应**，
 * 可它被用在普通闲聊里：主人说「我回来了」「晚安」，另一只猫在鼓掌、在念戏文。
 * 一只猫这么说话算有个性，三只一起就是各说各的。
 *
 * 改法：换成"关系性应答"—— 附和 / 反对 / 抢话 / 转移。
 * 这类话不依赖上文内容，对任何一句都成立，但"猫和猫在同一个对话里"这件事成立了。
 */
export const GROUP_LINES: Record<string, Record<Scene, string[]>> = {
  p001: {
    chime: ['它说得轻巧。', '这话，本喵不认。', '等等，本喵先说。'],
    mediate: ['吵什么，谁先把碗舔干净谁有理。', '都闭嘴，烦。', '有本事冲罐头去。'],
    rivalry: ['它？它连老鼠都没见过。', '比可爱？你先照照镜子。', '这屋的排名，我第一。'],
    quarrel: ['昨天偷吃冻干的是你吧。', '别装了，我看见了。', '你再说一遍试试。']
  },
  p002: {
    chime: ['（抚掌）它这腔调，倒像回事。', '（挑眉）且慢，本宫有异议。', '（甩袖）这话，本宫接着。'],
    mediate: ['（拦在中间）都住手！这成何体统！', '（落泪）你们这样，本宫心痛。', '（拂袖）本宫不愿再看。'],
    rivalry: ['论戏，你还差本宫三百年。', '（甩袖）本宫才是这屋的主角。', '这台词，本该是本宫的。'],
    quarrel: ['你抢了我的台词！', '（指）你，退下。', '本宫的戏，你也敢接？']
  },
  p003: {
    chime: ['……也没说错。', '哼，我同意一半。', '别当我不存在。'],
    mediate: ['……别吵了，烦死了。', '我才不是担心你们。', '吵成这样，像什么话。'],
    rivalry: ['谁要跟它比。', '哼，我不稀罕。', '……随你们怎么想。'],
    quarrel: ['你少说两句会死吗。', '……懒得理你。', '哼，不跟你一般见识。']
  },
  p004: {
    chime: ['我也要接一句嘛~', '它说得对呀，我作证~', '等等我，我也有话说~'],
    mediate: ['不要吵架嘛，我害怕。', '都消消气，我给你舔舔毛。', '别凶它了，它今天也没捣乱。'],
    rivalry: ['我也可以被喜欢的呀。', '那我呢那我呢？', '我乖乖的，你看看我嘛。'],
    quarrel: ['你不要这样说它啦。', '呜，你们别这样。', '我不许你这么说。']
  },
  p005: {
    chime: ['嗯。', '……它说得对。', '我先说。'],
    mediate: ['……吵完了叫我。', '幼稚。', '……'],
    rivalry: ['无所谓。', '……随你们。', '这有什么好比。'],
    quarrel: ['闭嘴。', '……吵。', '够了。']
  },
  p006: {
    chime: ['说这些，不如说吃什么。', '谁管饭，我就听谁的。', '它说它的，我吃我的。'],
    mediate: ['先吃饭，吃完再吵。', '谁再吵，谁的罐头归我。', '和气生财，和气生罐头。'],
    rivalry: ['它吃得比我多，凭什么。', '比这个？比谁吃得多啊。', '我碗里少了一块，谁干的。'],
    quarrel: ['你碗里那块给我。', '别碰我的饭。', '那本来就是我的。']
  },
  p007: {
    chime: ['哟，这话我爱听。', '行，算你有点道理。', '我补一句：都一样。'],
    mediate: ['别打了别打了，打坏了谁赔？', '有话好好说，我给你们当裁判。', '你俩这样，我很难做啊。'],
    rivalry: ['它刚才翻垃圾桶，我看见了。', '论颜值，这屋我排第一。', '它昨天还打呼噜呢。'],
    quarrel: ['你这话我就不爱听了。', '来啊，谁怕谁。', '行行行，你厉害，你厉害。']
  },
  p008: {
    chime: ['它说得有道理。', '嗯，我听着呢。', '别急，让它说完。'],
    mediate: ['都别气了，它也不是故意的。', '坐下来吧，好好说。', '别凶它，它只是不会讲话。'],
    rivalry: ['你们都很好，不用比。', '我不争的。', '各有各的好。'],
    quarrel: ['别这么说它。', '轻声一点，好吗。', '这样说话，会伤人的。']
  }
}

/** 按人格 + 场景抽一句猫际台词（自动去重） */
/**
 * 挂话题的接话（猫对猫口吻）。
 *
 * 真机 5 只猫实测：普通闲聊时接话用的是 GROUP_LINES.chime 那几条通用句
 * （「（鼓掌）好一出大戏。」「这剧本谁写的，给我改。」），跟主人说的内容毫无关系 ——
 * 主人说「我回来了」，另一只猫在鼓掌；说「摸摸头」，它说要改剧本。
 * 一个人在群里这么说话还算有个性，三只一起就是各说各的。
 *
 * 所以只要主人这句里有具体话题（火锅/加班/出差…），接话就必须先咬住那个词。
 * {k} 填话题词。没有话题词时宁可不接（见 planFollowUps），也不要硬凑一句。
 */
export const CHIME_TOPIC: Record<string, string[]> = {
  p001: ['{k}？这有什么好说的。', '{k}。你们先聊，我听着。', '就{k}？本喵见得多了。'],
  p002: ['（挑眉）{k}？本宫倒要听听你们怎么说。', '{k}——这出戏，本宫要看下去。', '（抚掌）{k}？有点意思。'],
  p003: ['……{k}，然后呢。', '哼，{k}有什么好说的。', '{k}……我也在听。'],
  p004: ['{k}？我也想听~', '说到{k}，我也想插一句~', '{k}呀，好呀好呀~'],
  p005: ['{k}。', '……{k}，说下去。', '嗯，{k}。'],
  p006: ['{k}？能吃吗。', '说到{k}，谁管饭。', '{k}顶饿吗。'],
  p007: ['{k}？说来听听。', '{k}这事儿，我懂。', '哟，{k}。'],
  p008: ['{k}啊，我听着呢。', '嗯，{k}，你说。', '{k}呀……慢慢说。']
}

export function groupLine(persona: string, scene: Scene, topic = ''): string {
  // 台词池按语言选：这里不选的话，繁体界面的群聊会冒出简体接话
  const isHant = currentLocale() === 'zh-Hant'
  const TOPIC_POOL = isHant ? CHIME_TOPIC_HANT : CHIME_TOPIC
  const LINE_POOL = isHant ? GROUP_LINES_HANT : GROUP_LINES

  // 有话题的普通闲聊：先咬住主人说的那个词，别用通用句糊过去
  if (scene === 'chime' && topic) {
    const tp = TOPIC_POOL[persona] || TOPIC_POOL.p001
    return pickLine(tp, 'gt:' + persona + ':' + topic).replace(/\{k\}/g, topic)
  }
  const pool = (LINE_POOL[persona] || LINE_POOL.p001)[scene] || LINE_POOL.p001.chime
  return pickLine(pool, 'gp:' + persona + ':' + scene)
}

export type SceneInfo = {
  scene: Scene
  /** 主人是在骂猫 / 在比较猫 / 普通聊天 */
  reason: 'conflict' | 'rivalry' | 'praise' | 'normal'
}

/**
 * 判断这一轮该演哪种关系戏。
 *
 * conflict：主人骂猫（烦/讨厌/滚/笨…）→ 被骂的顶一句，另一只来劝架。
 * rivalry ：主人在比较两只猫（谁更乖 / 谁最胖 / 更喜欢谁）→ 另一只自辩。
 * 其余按普通接话处理。
 */
export function detectScene(userText: string): SceneInfo {
  const q = String(userText || '')
  if (/烦死|讨厌你|滚|闭嘴|笨|蠢|不听话|坏猫|没用|扔了|不要你|气死/.test(q)) {
    return { scene: 'mediate', reason: 'conflict' }
  }
  // 注意别写裸「比较」：实测「你觉得买什么样的比较好？」的“比较好”会被当成“比较猫”，
  // 单猫/云端都会被抢成争宠台词、根本走不到模型。
  if (/谁更|谁最|谁乖|谁胖|谁好|更喜欢谁|哪只更|(?:你|你们|你们俩|它们|这两只|那两只|哪只).{0,4}比较|比较喜欢(?:谁|哪只)|比较一下你们|对比一下你们|不如(?:谁|哪只|它|牠|他|她|你们)/.test(q)
    // 真机实测「你们谁爱我」没被认成争宠，五只猫只是各说一句无关的话。
    // 这类问法就是家里最该演戏的时刻，必须走 rivalry。
    || /谁(?:更|最)?(?:爱|喜欢|想|疼|在乎)/.test(q)
    || /你(?:们)?(?:谁|哪只)/.test(q)) {
    return { scene: 'rivalry', reason: 'rivalry' }
  }
  // 家里来了新成员：猫会吃醋，这比"这样啊"有意思
  if (/(?:我|家里)(?:养|有)了?(?:一)?只?(?:狗|猫|兔子|仓鼠)|新来的|捡到(?:一)?只/.test(q)) {
    return { scene: 'rivalry', reason: 'rivalry' }
  }
  if (/好棒|真乖|可爱|厉害|漂亮/.test(q)) {
    return { scene: 'chime', reason: 'praise' }
  }
  return { scene: 'chime', reason: 'normal' }
}

/** 选一只来劝架：优先 soft（黏人/温柔），其次 proud（嘴硬但帮腔） */
export function pickMediator<T extends { id: string; persona: string }>(
  cats: T[],
  excludeId: string
): T | null {
  const pool = cats.filter(c => c.id !== excludeId)
  if (!pool.length) return null
  const soft = pool.filter(c => ROLE_OF[c.persona] === 'soft' || ROLE_OF[c.persona] === 'proud')
  const list = soft.length ? soft : pool
  return list[Math.floor(Math.random() * list.length)]
}

/** 选一只来跟当前这只吵：优先 hot（毒舌/戏谑），排除自己 */
export function pickRival<T extends { id: string; persona: string }>(
  cats: T[],
  excludeId: string
): T | null {
  const pool = cats.filter(c => c.id !== excludeId)
  if (!pool.length) return null
  const hot = pool.filter(c => ROLE_OF[c.persona] === 'hot')
  const list = hot.length ? hot : pool
  return list[Math.floor(Math.random() * list.length)]
}

/**
 * 按健谈程度抽一只接话的猫。
 * spokenIds 是"这轮主人发话之后已经说过话的猫"—— 已经说过的权重砍到 1/4，
 * 避免同一只猫连续霸麦（SillyTavern 的 Pooled 顺序就是这个思路）。
 */
export function pickChimer<T extends { id: string; persona: string }>(
  cats: T[],
  excludeId: string,
  spokenIds: string[] = []
): T | null {
  const pool = cats.filter(c => c.id !== excludeId)
  if (!pool.length) return null
  const weights = pool.map(c => {
    const base = TALKATIVENESS[c.persona] ?? 0.5
    return spokenIds.includes(c.id) ? base * 0.25 : base
  })
  const total = weights.reduce((a, b) => a + b, 0)
  if (total <= 0) return pool[Math.floor(Math.random() * pool.length)]
  let r = Math.random() * total
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i]
    if (r <= 0) return pool[i]
  }
  return pool[pool.length - 1]
}

/**
 * 这一轮要不要多猫接力。返回 0~2 的接力层数。
 * 主人骂猫（conflict）时一定有人劝架 —— 这是"群"的关键时刻，不能靠概率。
 */
export function planFollowUps(scene: SceneInfo, catCount: number, hasTopic = true): number {
  if (catCount < 2) return 0
  if (scene.reason === 'conflict') return catCount >= 3 && Math.random() < 0.45 ? 2 : 1
  if (scene.reason === 'rivalry') return Math.random() < 0.7 ? 1 : 0
  // 普通闲聊且这句没有具体话题（「晚安」「我回来了」）：接话用关系性应答
  // （附和/反对/抢话），对任何上文都成立，所以可以接；但频率压低，
  // 免得每句都有人插嘴显得吵。
  if (!hasTopic) return Math.random() < 0.35 ? 1 : 0
  // 有话题时：接话能咬住这个词，而且现在接话走模型（读得懂上文），
  // 群聊就该热闹点 —— 大多数时候至少一只接，偶尔两只。
  const r = Math.random()
  if (r < 0.15) return 2
  return r < 0.9 ? 1 : 0
}
