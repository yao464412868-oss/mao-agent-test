/**
 * wiki.ts —— 猫咪百科的检索层
 *
 * 词条表离线打包，不用任何检索库。
 * 为什么不用 MiniSearch / 向量：
 *   百来条的规模，全表线性扫一遍是 5–15ms，比建索引还快；
 *   向量方案要多吃 20MB+ 包体，还得处理 wasm 在 uni-app 里的兼容，
 *   对「离线、无网也能搜」这个目标来说是负收益。
 *
 * 检索的三层打分：标题/别名精确 > 标题/别名包含 > 二元组覆盖率。
 * 中文不用分词，bigram 自然覆盖「尾巴翘起来」这种口语变体。
 *
 * 另有一条与检索无关的安全网 looksUrgent()：
 * 即使用户的说法没命中任何词条，只要句子里出现高危词，
 * 页面顶端也会插一条「别等，直接去医院」。宁可误报，不可漏报。
 */

import bundle from '../data/wiki.v1.json'
import bundleHant from '../data/wiki.v1.hant.json'
import { currentLocale, say, t } from '../locale'

export type Kind = 'emergency' | 'symptom' | 'care' | 'signal' | 'topic' | 'problem' | 'gap'
export type Triage = 'L1' | 'L2' | 'L3' | 'NA'

export interface Section {
  h: string
  body: string
  bullets?: string[]
}

export interface SourceRef {
  url: string
  title: string
  org?: string
}

export interface Entry {
  id: string
  kind: Kind
  title: string
  aliases: string[]
  one_liner: string
  triage: Triage
  sections: Section[]
  red_flags: string[]
  sources: SourceRef[]
  updated: string
  /**
   * 「我们确实查不到」的占位条目。
   *
   * 有些问题在权威机构那边根本找不到讲这个场景的页面（比如猫记仇吗、猫瘦的原因）。
   * 这种时候宁可明确说「暂无权威科学的答案」，也不要拿常识凑一条看起来像答案的东西——
   * 用户会当真，然后再也不信这个库。gap 条目没有 sources，详情页也不显示出处区块。
   */
  gap?: boolean
}

/* 两份条目包：简体是原文，繁体是构建时用 OpenCC + 人工词表预生成的。
   运行时不转码（opencc-js 词库 6MB，打不进包里）。 */
const ENTRIES_HANS: Entry[] = (bundle as any).entries || []
const ENTRIES_HANT: Entry[] = (bundleHant as any).entries || []

/**
 * 当前语言的词条。
 *
 * 原来这里是 `export const ENTRIES`，模块加载时求值 —— 切语言后百科还是原语言。
 * 改成函数：每次调用时按当前语言取，页面重绘自然跟着换。
 */
export function entries(): Entry[] {
  return currentLocale() === 'zh-Hant' ? ENTRIES_HANT : ENTRIES_HANS
}
const REAL_ENTRIES = ENTRIES_HANS.filter(e => !e.gap)
export const WIKI_META = {
  version: (bundle as any).version || 'v1',
  builtAt: (bundle as any).builtAt || '',
  // 页脚写的是「N 条 · 每条都标注出处」，gap 条目没有出处，不能算进去
  total: REAL_ENTRIES.length
}

/* ============================================================
 * 展示元数据
 * ============================================================ */

export const TRIAGE_META: Record<
  Triage,
  { lk: string; sk: string; nk: string; tone: 'red' | 'amber' | 'green' | 'none' }
> = {
  // short 是列表徽标用的短标签。必须有：列表上原来 L2 和 L3 的徽标都写「症状 / 行为」，
  // 只靠左边圆点的颜色区分，色弱用户看不出「今天必须去」和「可以先看」的差别
  L1: { lk: 'wiki.t18', sk: 'wiki.t19', nk: 'wiki.t20', tone: 'red' },
  L2: { lk: 'wiki.t21', sk: 'wiki.t22', nk: 'wiki.t23', tone: 'amber' },
  L3: { lk: 'wiki.t24', sk: 'wiki.t25', nk: 'wiki.t26', tone: 'green' },
  NA: { lk: '', sk: '', nk: '', tone: 'none' }
}

export const KIND_META: Record<Kind, { lk: string; sk: string }> = {
  emergency: { lk: 'wiki.t27', sk: 'wiki.t27' },
  symptom: { lk: 'wiki.t28', sk: 'wiki.t29' },
  care: { lk: 'wiki.t30', sk: 'wiki.t31' },
  signal: { lk: 'wiki.t15', sk: 'wiki.t32' },
  topic: { lk: 'wiki.t16', sk: 'wiki.t33' },
  problem: { lk: 'wiki.t16', sk: 'wiki.t33' },
  gap: { lk: 'wiki.t34', sk: 'wiki.t35' }
}

/** 首屏分类：着急的情况单独一格，它是唯一需要 1 次点击可达的 */
export const CATEGORIES: Array<{ key: string; lk: string; kinds: Kind[]; urgent?: boolean }> = [
  { key: 'urgent', lk: 'wiki.t13', kinds: ['emergency'], urgent: true },
  { key: 'symptom', lk: 'wiki.t14', kinds: ['symptom'] },
  { key: 'signal', lk: 'wiki.t15', kinds: ['signal'] },
  { key: 'problem', lk: 'wiki.t16', kinds: ['problem', 'topic'] },
  { key: 'care', lk: 'wiki.t17', kinds: ['care'] }
]

/* ============================================================
 * 归一化与打分
 * ============================================================ */

const PUNC = /[\s，。！？、,.!?:：;；""''「」『』（）()【】\[\]…·—\-_/\\~`]/g
const norm = (s: string) => String(s || '').toLowerCase().replace(PUNC, '')

function bigrams(s: string): string[] {
  const out: string[] = []
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2))
  return out
}

/**
 * 用户打的是整句话时，虚词会把匹配稀释掉：
 *   「我家猫三天没拉屎了」原样去撞，八个二元组里只有三个能对上，分数掉到 50 以下就被丢了；
 *   剥成「猫三天没拉屎」立马就够得着便秘那一条。
 * 所以「包含」类判断和二元组一律改用剥过的 core。剥完不足两个字就回退原串，
 * 免得「我家有只猫」这种句子被剥成空串、反而什么都搜不到。
 */
const STOP_WORDS = [
  '我家', '家里', '我的', '这只', '那只', '别人家',
  '怎么办', '怎么处理', '怎么', '是不是', '要不要', '可不可以', '能不能',
  '可以吗', '正常吗', '严重吗', '为什么',
  '呢', '吗', '啊', '了', '的', '都', '还', '很', '太',
  /* 「要」是个纯虚的助动词：「猫要睡多久」里它不承载任何语义，
     留着会让 bigram 只对上 2/4，和撞词的「要不要给猫洗澡」同分而输在标题长度上。
     注意它必须排在「要不要」之后，否则「要不要」会被拆成「不」+「要」。 */
  '要',
  '特别', '有点', '现在', '突然', '一直', '需要', '应该'
]

function coreOf(key: string): string {
  let r = key
  for (const w of STOP_WORDS) r = r.split(w).join('')
  return r.length >= 2 ? r : key
}

/**
 * 短病名词：两三个字，但信息量远高于它的长度。
 *
 * 「别名被用户句子包含」这一档原来按别名长度加权，本意是让「胖猫不吃饭」这种
 * 更具体的说法压过泛化词。但它把短病名坑了：
 *   「猫不喝水会尿闭吗」—— 喝水太少的别名「猫不喝水」4 个字拿 88 分，
 *   尿不出来的别名「尿闭」2 个字只拿 72 分，于是 L1 急症输给 L3 护理，
 *   结果页上连红色警示都不会出现。
 * 这些词不会在口语里当修饰语用，出现就是在指某个病，所以给固定高分。
 */
const CLINICAL = new Set([
  '尿闭', '尿血', '血尿', '无尿', '抽搐', '抽风', '癫痫',
  '黄疸', '腹水', '便血', '拉血', '呕血', '吐血', '黑便',
  '脱肛', '疝气', '脓肿', '休克', '失温', '脱水', '贫血', '结石', '梗阻',
  '溃疡', '瘫痪', '败血', '脓胸', '气胸', '肺水肿', '心衰', '肾衰',
  '猫癣', '猫瘟', '传腹', '鼻支', '口炎', '青光眼', '白内障', '哮喘',
  '骨折', '窒息', '溺水', '触电', '烫伤', '中毒', '难产', '便秘', '疝'
])

/**
 * 覆盖率偏低的时候，两个字的碎片极容易撞词——
 * 「猫可以吃西瓜吗」曾经因为「吃什」撞上「幼猫吃什么」，把正确答案顶到后面去了。
 * 所以低分区额外要求：至少有一段连续三个字真的对上。
 */
function hasTriple(s: string, pool: string): boolean {
  for (let i = 0; i + 3 <= s.length; i++) {
    if (pool.includes(s.slice(i, i + 3))) return true
  }
  return false
}

export interface Hit {
  entry: Entry
  score: number
  /** 命中方式，用于结果页显示「按 XX 找到」的诚实提示 */
  via: string
}

/**
 * 检索。返回按相关度降序的结果。
 * q 为空时返回空数组，由页面决定显示什么。
 */
export function search(q: string, limit = 24): Hit[] {
  const key = norm(q)
  if (!key) return []

  // core 是剥掉虚词后的说法；和原串一样就只算一份，避免重复比对
  const core = coreOf(key)
  const alt = core === key ? '' : core
  const keyGrams = core.length >= 2 ? bigrams(core) : []
  const hits: Hit[] = []

  for (const e of entries()) {
    let score = 0
    let via = ''

    const t = norm(e.title)

    if (t === key || (alt !== '' && t === alt)) {
      score = 120; via = '标题'
    } else if (t.includes(key) || (alt.length >= 2 && t.includes(alt))) {
      score = 92; via = '标题'
    } else if (t.length >= 2 && (key.includes(t) || (alt !== '' && alt.includes(t)))) {
      score = 86; via = '标题'
    } else if (key.length === 1 && t.includes(key)) {
      // 单字：用户只会打「吐」，不能因为「呕吐」不以「吐」开头就回「没有这个条目」。
      // 单字命中含金量低，分数压低并按出现位置微调，避免抢多字查询的票。
      score = Math.max(52, 72 - t.indexOf(key) * 6); via = '标题'
    }

    for (const a of e.aliases || []) {
      const an = norm(a)
      if (!an) continue
      if (an === key || (alt !== '' && an === alt)) {
        if (score < 115) { score = 115; via = '说法' }
      } else if (an.includes(key) || (alt.length >= 2 && an.includes(alt))) {
        // 别名包含用户说法，但也可能别名叫「胖猫不吃饭」、用户只说「猫不吃饭」：
        // 这种情况下用户没提那层限定，不能算高度相关，否则「猫不吃饭」会先出脂肪肝。
        // 只要别名比用户说法更具体，就按弱相关处理：
        // 「胖猫不吃饭」不该压过「不吃东西」，用户并没有说那只猫胖
        const gain = 62
        if (score < gain) { score = gain; via = '说法' }
      } else if (an.length >= 2 && (key.includes(an) || (alt !== '' && alt.includes(an)))) {
        // 用户说「我家猫尿不出来」里含别名「尿不出来」
        // 长别名（≥4 字，往往是病名/专有说法）要压过泛化标题的包含命中：
        // 「发情后不吃东西是子宫蓄脓吗」应当落在子宫蓄脓，而不是落在「不吃东西」
        // 短病名（尿闭 / 黄疸 / 便血）例外：长度短不代表信息量低，见 CLINICAL 注释
        const gain = CLINICAL.has(an) ? 96 : an.length >= 4 ? 88 : 70 + Math.min(10, an.length)
        if (score < gain) { score = gain; via = '说法' }
      }
    }

    // 二元组覆盖率：处理「猫为啥老在半夜叫」这类没直接命中标题的说法
    if (keyGrams.length && score < 62) {
      const pool = norm([e.title, ...(e.aliases || [])].join(''))
      let ok = 0
      for (const g of keyGrams) if (pool.includes(g)) ok++
      const cover = ok / keyGrams.length
      if (cover >= 0.3 && (cover >= 0.45 || hasTriple(core, pool))) {
        const gain = 30 + cover * 48
        if (gain > score) { score = gain; via = via || '近似' }
      }
    }

    // 一句话结论里的关键词：兜底，权重最低
    if (score < 34 && key.length >= 2 && norm(e.one_liner).includes(key)) {
      score = 32; via = via || '结论'
    }

    if (score <= 0) continue

    // 急症略微提前，但不许越过精确命中：只加 4 分
    if (e.triage === 'L1') score += 4

    hits.push({ entry: e, score, via })
  }

  hits.sort((a, b) => b.score - a.score || a.entry.title.length - b.entry.title.length)

  /* gap 条目是「我们确实没有答案」的诚实声明，不是竞争者。
     它和正式条目之间，谁更匹配谁留下——否则会出现两种自相矛盾：
       · 「猫为什么抓老鼠」同时给出「狩猎本能」和「暂无答案」
       · 「猫拉屎很臭」本来落在「便便异常（暂无答案）」，
         后来被「肛门腺」用 62 分的撞词挤掉，用户就拿到了一个不相关但看起来像答案的东西
     所以只看分数：gap 更高就只留 gap（那是我们确实没写），
     正式条目更高或打平就只留正式条目（有内容永远胜过没内容）。 */
  const bestReal = hits.find(h => !h.entry.gap)?.score ?? 0
  const bestGap = hits.find(h => h.entry.gap)?.score ?? 0
  if (bestGap > bestReal) {
    const gaps = hits.filter(h => h.entry.gap)
    hits.length = 0
    hits.push(...gaps)
  } else if (bestReal >= 50) {
    const real = hits.filter(h => !h.entry.gap)
    hits.length = 0
    hits.push(...real)
  }

  /* 强弱拉开：有一条很准的命中时，把分数明显够不着的近似结果丢掉。
     原来「公猫母猫怎么分辨」除了正确结果，还会跟出一条「幼猫失温」——
     二元组撞上了「母猫」两个字。多条无关结果比没有结果更误导。 */
  if (hits.length > 1 && hits[0].score >= 100) {
    const floor = Math.max(62, hits[0].score * 0.55)
    const kept = hits.filter(h => h.score >= floor)
    if (kept.length) return kept.slice(0, limit)
  }
  return hits.slice(0, limit)
}

/** 明显不相关的截断：低于这个分数就不展示，避免「搜什么都出一堆」 */
export function filterHits(hits: Hit[], min = 50): Hit[] {
  return hits.filter(h => h.score >= min)
}

export function getEntry(id: string): Entry | undefined {
  return entries().find(e => e.id === id)
}

export function byKind(kinds: Kind[]): Entry[] {
  return entries().filter(e => kinds.includes(e.kind))
}

/* ============================================================
 * 安全网：与检索无关的高危词
 * ============================================================ */

const URGENT_WORDS = [
  '尿不出', '尿不出来', '尿闭', '一滴都', '憋尿', '蹲半天', '尿血', '血尿', '没有尿', '一天没尿',
  '张嘴呼吸', '张嘴喘', '呼吸急', '喘不上', '呼吸困难', '舌头发紫',
  '抽搐', '抽风', '痉挛', '昏迷', '站不起来', '站不稳', '走路不稳', '走路打晃', '瘫倒',
  '中毒', '误食', '吃了百合', '吃了洋葱', '吃了葱', '吃了蒜', '吃了药',
  '中暑', '烫伤', '大量出血', '吐血', '拉血', '便血', '鼻孔出血',
  '肚子胀', '肚子突然胀', '肚子胀很大', '肚子鼓起来', '干呕吐不出', '一直吐', '吐了一天',
  // 幼猫精神沉郁 / 长时间不吃：不叫不闹往往比叫唤更危险，容易被主人当成"乖"
  '一直趴着不动', '趴着不动', '几天不吃', '不吃东西几天', '几天没吃',
  // 猫瘟：本词条自带 L1，但用户常只打一个「瘟」字或直接说病名
  '猫瘟', '瘟热', '泛白细胞减少',
  // 子宫蓄脓：只要提到这个词，就不要再等
  '蓄脓', '积脓',
  // 幼猫失温：新生儿不会自己调温，凉下去就是急症
  // 注意不要收「发凉 / 冰凉」这类裸词：猫鼻子发凉是正常现象，误报会把主人吓到
  '失温', '体温低', '体温过低', '浑身冰凉', '四肢冰凉',
  // 百合：猫最经典的致命毒物，裸词也要拦
  '百合',
  // 难产：用力超过半小时生不出就是急症，不能等
  // 只收「生不出」这种专用于生产的说法，不收宽泛的「生出来」
  '难产', '生不出'
]

/** 这句话像不像急症？不判断，只做词面匹配，宁可误报 */
export function looksUrgent(q: string): boolean {
  const s = norm(q)
  if (!s) return false
  return URGENT_WORDS.some(w => s.includes(norm(w)))
}

/* ============================================================
 * 首屏推荐
 * ============================================================ */

const HOT_IDS = [
  // 按真实就诊数据排：消化（呕吐/拉稀）与泌尿（膀胱炎）是前两位，
  // 皮肤真菌是第一大皮肤问题，疫苗是新手问得最多的护理问题。
  'vomiting', 'not_eating', 'ringworm', 'cystitis_fic',
  'urine_spraying', 'diarrhea', 'vaccines', 'tail_up'
]

/**
 * 按年龄阶段挑几条「这个阶段值得看」的词条。
 *
 * 关键词匹配而不是硬编码 id：词条会增删改名，写死 id 迟早失配。
 * 不推荐 emergency 类（吓人且不该从推荐位进），gap 类也不推（那是「查不到答案」的）。
 */
const AGE_KEYS: Record<'mature' | 'senior', string[]> = {
  mature: ['体检', '体重', '牙', '肾', '饮水'],
  senior: ['肾', '甲亢', '关节', '血压', '牙', '体重', '饮水', '认知', '体检'],
}
const AGE_BAD: Kind[] = ['emergency', 'gap']
export function ageRecommended(stage: 'mature' | 'senior' | null, limit = 3): Entry[] {
  if (!stage) return []
  const keys = AGE_KEYS[stage] || []
  const scored: Array<{ e: Entry; n: number }> = []
  for (const e of entries()) {
    if (AGE_BAD.includes(e.kind)) continue
    if (e.gap) continue
    const hay = e.title + ' ' + e.one_liner + ' ' + (e.aliases || []).join(' ')
    let n = 0
    for (const k of keys) if (hay.includes(k)) n++
    if (!n) continue
    // 标题命中权重更高：标题里有「肾」比摘要里提到靠谱
    for (const k of keys) if (e.title.includes(k)) n += 1
    scored.push({ e, n })
  }
  scored.sort((a, b) => b.n - a.n)
  return scored.slice(0, limit).map(x => x.e)
}

export function hotEntries(): Entry[] {
  const out: Entry[] = []
  for (const id of HOT_IDS) {
    const e = getEntry(id)
    if (e) out.push(e)
  }
  // 词条表变动时也能凑够 8 条
  if (out.length < 8) {
    for (const e of entries()) {
      if (out.length >= 8) break
      if (!out.includes(e) && e.triage !== 'L1') out.push(e)
    }
  }
  return out
}

/**
 * 急症手排顺序：按「不处理的话多快会没」排，不按数据顺序。
 * 尿闭排第一是因为它最容易被误判成「便秘 / 心情不好」，而 24–48 小时就可能致死。
 * 这个顺序不参与检索打分，只决定「着急的情况」列表的阅读顺序。
 */
const URGENT_ORDER = [
  'urinary_obstruction',   // 分钟到小时级，且最常被误判
  'hcm',                   // 后腿瘫痪：几小时内组织就坏死
  'breathing_difficulty',  // 分钟级
  'asthma',                // 持续状态可在数小时内窒息
  'kitten_hypothermia',    // 新生儿，小时级
  'panleukopenia',         // 幼猫，天级但极快
  'pyometra',              // 闭合型数天内
  'lily_poisoning',        // 肾损伤不可逆，越早越好
  'paracetamol_poisoning',
  'permethrin_poisoning',
  'seizure',
  'heat_stroke',
  'disinfectant_toxic',
  'toxic_plants_home',
  'onion_garlic',
  'human_food_bad',
  'hepatic_lipidosis'      // 胖猫绝食数天后，相对最慢
]

/** 按危急程度取急症列表（着急的情况入口用） */
export function urgentEntries(): Entry[] {
  const rank = new Map(URGENT_ORDER.map((id, i) => [id, i]))
  // 按 triage 而不是 kind 过滤：哮喘和心肌病都标了 L1「别等」，
  // 但它们的 kind 是 symptom，用 kind 过滤会让它们进不了「着急的情况」——
  // 一个写着「立刻就医」的词条在这里找不到，本身就是误导。
  const list = entries().filter(e => e.triage === 'L1')
  return list.sort((a, b) => {
    const ra = rank.has(a.id) ? (rank.get(a.id) as number) : 99
    const rb = rank.has(b.id) ? (rank.get(b.id) as number) : 99
    return ra - rb
  })
}

/**
 * 空结果兜底。
 *
 * 两个模式，取决于用户说得有多具体：
 *  - 说了完整一句话（「猫为什么总打哈欠」）：只给真的相关的；
 *    一条都不相关就返回空数组——宁可只留「去医院」出口，
 *    也不要塞三条无关条目暗示「答案在这里」。
 *  - 只说了几个字（「喵」）：没有相关度可言，给跨类常用条目。
 */
export function fallbackEntries(limit = 3, query = ''): Entry[] {
  const key = norm(query)
  if (key.length >= 3) {
    const grams = bigrams(key)
    const scored = entries().map(e => {
      // 只比对标题和别名，**不比对一句话结论**。
      // 结论是长句，撞词概率极高：「小猫该喂什么」曾经靠绝育条目结论里的
      // 「小猫四个月左右…」加上别名里的「什么时候绝育」凑够覆盖率，
      // 于是用户问幼猫吃什么，屏幕上第一条是「绝育」。
      const pool = norm([e.title, ...(e.aliases || [])].join(''))
      let ok = 0
      for (const g of grams) if (pool.includes(g)) ok++
      return { e, ok, cover: grams.length ? ok / grams.length : 0 }
    })
      // 至少两个 bigram 命中：单个「什么」「怎么」在任何条目里都能撞上，
      // 靠它入选等于随机推荐。覆盖率同时提到 0.5。
      .filter(x => x.ok >= 2 && x.cover >= 0.5)
      .sort((a, b) => b.cover - a.cover || b.ok - a.ok)
      .slice(0, limit)
      .map(x => x.e)
    return scored
  }

  // 用户问的东西没收录时，给「症状 / 行为 / 护理」各一条，
  // 比塞三条同类（比如全是尾巴信号）有用。
  const PREF = ['vomiting', 'night_meowing', 'how_much_to_feed', 'urine_spraying']
  const out: Entry[] = []
  for (const id of PREF) {
    const e = getEntry(id)
    if (e) out.push(e)
    if (out.length >= limit) return out
  }
  for (const k of ['symptom', 'problem', 'care', 'signal'] as Kind[]) {
    const pick = entries().filter(e => e.kind === k).sort((a, b) => a.title.length - b.title.length)[0]
    if (pick && !out.includes(pick)) out.push(pick)
    if (out.length >= limit) break
  }
  return out.slice(0, limit)
}

/* ============================================================
 * 出处链接
 * ============================================================ */

export function openSource(url: string) {
  if (!url) return
  try {
    if (typeof window !== 'undefined' && (window as any).open) {
      (window as any).open(url, '_blank')
      return
    }
  } catch { /* 落到下面的复制 */ }
  uni.setClipboardData({
    data: url,
    success: () => uni.showToast({ title: say('toast.t103'), icon: 'none' })
  })
}

/**
 * 免责：分两级。
 * 通用那句要同时说清「我们是什么」和「我们不做什么」——
 * 前者是"参考"，后者是"不作诊断、不开药"。审核方看的是后者。
 * 「拿不准就去医院」这种写法不能留：它在急症页会被读成
 * "如果你拿得准，可以不去"，和顶部的「别等」互相削弱。
 */
export const DISCLAIMER = 'wiki.t36'

/** 急症条目用这句，把判断权收回去 */
export const L1_DISCLAIMER = 'wiki.t37'

export function disclaimerFor(triage: Triage): string {
  return t(triage === 'L1' ? L1_DISCLAIMER : DISCLAIMER)
}
