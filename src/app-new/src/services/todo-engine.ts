/**
 * todo-engine.ts —— 待办识别引擎（P0）
 *
 * 设计依据：方案文档 2B.4 / 2B.5（两段式判定 + 中文时间补丁）。
 * 当前实现：纯 TypeScript 规则层，零依赖、零联网、离线可用。
 *
 * TODO（未装依赖，预留接口，见文件末尾）：
 *   1) chrono-node 中文强化 fork 接入 parseNaturalTime()
 *   2) LLM 结构化抽取 extractTodoByLLM()（复用现有对话引擎，但用独立抽取 prompt）
 *   3) 规则 + LLM 融合决策
 */

export type TodoExtraction = {
  is_todo: boolean;
  title: string;
  time_text: string;
  remind_at: number | null;
  category: 'care' | 'buy' | 'medical' | 'other';
  confidence: number;
};

/* ==================== 中文数字 / 星期 ==================== */

const CN_DIGITS: Record<string, number> = {
  '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '兩': 2, '三': 3, '四': 4,
  '五': 5, '六': 6, '七': 7, '八': 8, '九': 9
};

const WEEKDAY: Record<string, number> = {
  '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 0, '天': 0
};

function parseCNNum(s: string): number | null {
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const n = parseInt(s, 10);
    return Number.isFinite(n) ? n : null;
  }
  if (CN_DIGITS[s] != null) return CN_DIGITS[s];
  if (s === '十') return 10;
  let m = /^十([零一二三四五六七八九兩两])$/.exec(s);
  if (m) return 10 + CN_DIGITS[m[1]];
  m = /^([二兩两三四五六七八九])十([零一二三四五六七八九兩两])?$/.exec(s);
  if (m) return CN_DIGITS[m[1]] * 10 + (m[2] ? CN_DIGITS[m[2]] : 0);
  return null;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

/* ==================== 日期补丁 ==================== */

type DateHit = { date: Date; text: string; index: number };
type TimeHit = { hour: number; minute: number; text: string; index: number };

function matchDatePart(text: string, now: Date): DateHit | null {
  const base = startOfDay(now);
  const addDays = (n: number): Date => {
    const d = new Date(base);
    d.setDate(d.getDate() + n);
    return d;
  };
  /** weekOffset: 0=本周 1=下周 2=下下周；返回该周最近的未来目标日 */
  const weekDay = (target: number, weekOffset: number): Date => {
    const cur = base.getDay();
    const diff = (target - cur + 7) % 7;
    const d = new Date(base);
    d.setDate(d.getDate() + diff + weekOffset * 7);
    return d;
  };
  const pick = (re: RegExp, fn: (m: RegExpExecArray) => Date | null): DateHit | null => {
    const m = re.exec(text);
    if (!m) return null;
    const d = fn(m);
    if (!d) return null;
    return { date: d, text: m[0], index: m.index };
  };

  // 1) 大后天 / 后天 / 明天 / 今天（繁体 後天/大後天 同义）
  let hit = pick(/(大[后後]天|[后後]天|明天|今天)/, (m) => {
    const map: Record<string, number> = { '今天': 0, '明天': 1, '后天': 2, '後天': 2, '大后天': 3, '大後天': 3 };
    return addDays(map[m[0]]);
  });
  if (hit) return hit;

  // 1.5) 这个月 / 本月 / 下个月 + X 号（日）
  hit = pick(/(下个?月|下個?月|这个?月|這個?月|本月|这月|這月)\s*([0-3]?\d)\s*[号號]/, (m) => {
    const which = m[1] || '';
    const day = Math.max(1, Math.min(31, Number(m[2])));
    const next = /^下/.test(which);
    const d = new Date(base.getFullYear(), base.getMonth() + (next ? 1 : 0), day);
    // 「这个月 N 号」说的时候已经过了 → 顺延下个月同一天（不排一个过去的闹钟）
    if (!next && d.getTime() < base.getTime()) d.setMonth(d.getMonth() + 1);
    return d;
  });
  if (hit) return hit;

  // 2) 周末 / 周未 → 本周六（方案 2B.5；时刻由时间补丁补 09:00）
  hit = pick(/[周週]末|[周週]未/, () => weekDay(6, 0));
  if (hit) return hit;

  // 3) 下下周X / 下周X / 这周X / 本周X
  hit = pick(/(下下[周週]|下[周週]|这周|這[周週]|本周|本[周週]|这|這|本)[周週]?([一二三四五六日天])/, (m) => {
    const offset = /下下/.test(m[1]) ? 2 : /^下/.test(m[1]) ? 1 : 0;
    return weekDay(WEEKDAY[m[2]], offset);
  });
  if (hit) return hit;

  // 4) 单独“周X / 週X” → 最近的未来周X
  hit = pick(/[周週]([一二三四五六日天])/, (m) => weekDay(WEEKDAY[m[1]], 0));
  if (hit) return hit;

  // 5) X天后 / X天後 / X周后 / X週後
  hit = pick(/(\d+|[零一二三四五六七八九十两兩]{1,3})天[后後]/, (m) => {
    const n = parseCNNum(m[1]);
    return n == null ? null : addDays(n);
  });
  if (hit) return hit;
  hit = pick(/(\d+|[零一二三四五六七八九十两兩]{1,3})[周週][后後]/, (m) => {
    const n = parseCNNum(m[1]);
    return n == null ? null : addDays(n * 7);
  });
  if (hit) return hit;

  // 6) 月底 / 月初
  hit = pick(/月底/, () => new Date(base.getFullYear(), base.getMonth() + 1, 0));
  if (hit) return hit;
  hit = pick(/月初/, () => new Date(base.getFullYear(), base.getMonth() + 1, 1));
  if (hit) return hit;

  // 7) M月D日 / M/D（方案示例 “12/10 10:00”）
  hit = pick(/(\d{1,2})月(\d{1,2})[日号]?/, (m) => {
    const mo = parseInt(m[1], 10), da = parseInt(m[2], 10);
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    const d = new Date(base.getFullYear(), mo - 1, da);
    return d < base ? new Date(base.getFullYear() + 1, mo - 1, da) : d;
  });
  if (hit) return hit;
  hit = pick(/(\d{1,2})\/(\d{1,2})/, (m) => {
    const mo = parseInt(m[1], 10), da = parseInt(m[2], 10);
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
    const d = new Date(base.getFullYear(), mo - 1, da);
    return d < base ? new Date(base.getFullYear() + 1, mo - 1, da) : d;
  });
  if (hit) return hit;

  return null;
}

/* ==================== 时刻补丁 ==================== */

function matchTimePart(text: string): TimeHit | null {
  // 1) HH:MM
  const colon = /(\d{1,2}):(\d{2})/.exec(text);
  if (colon) {
    const h = parseInt(colon[1], 10), mi = parseInt(colon[2], 10);
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
      return { hour: h, minute: mi, text: colon[0], index: colon.index };
    }
  }

  // 2) 上午/下午/晚上 + 数字点（含“3点半 / 三点十五分”）
  //    「大一点」「有一点」「快一点」「一点点」里的“一点”不是 01:00 —— 逐个匹配并校验上下文，
  //    不合法就继续找后面的真正时刻（「大一点，明天下午三点提醒我」仍能命中三点）。
  const clockRe = /(上午|早上|早晨|中午|下午|傍晚|晚上|夜里|晚)?\s*(\d{1,2}|[零一二三四五六七八九十两兩]{1,3})\s*[点时點](\d{1,2}|[零一二三四五六七八九十两兩]{1,3})?\s*(分|半)?/g;
  const DEG_BEFORE = /[大小多少好差早晚快慢高低远近老新强弱长短轻重深浅贵便宜有太更最这那哪吃喝玩睡走跑拿做买看些]/;
  let cm: RegExpExecArray | null;
  while ((cm = clockRe.exec(text))) {
    const rawNum = cm[2];
    const period = cm[1] || '';
    // 「一点」且无时段词：前一字是程度/动词（大一点/有一点/吃一点…）或后面紧跟“点/些/儿” → 不是时刻
    if (rawNum === '一' && !period) {
      const before = cm.index > 0 ? text[cm.index - 1] : '';
      const after = text[cm.index + cm[0].length] || '';
      if (DEG_BEFORE.test(before) || /[点點些儿兒]/.test(after)) { clockRe.lastIndex = cm.index + 1; continue; }
    }
    let h = parseCNNum(rawNum);
    if (h == null) { clockRe.lastIndex = cm.index + 1; continue; }
    let mi = cm[3] ? (parseCNNum(cm[3]) ?? 0) : 0;
    if (cm[4] === '半') mi = 30;
    if ((period === '下午' || period === '傍晚' || period === '晚上' || period === '夜里' || period === '晚') && h < 12) h += 12;
    if (period === '中午' && h < 11) h += 12;
    if (h > 23) h %= 24;
    if (mi > 59) mi = 0;
    return { hour: h, minute: mi, text: cm[0], index: cm.index };
  }
  // 3) 只有时段词 → 合理默认值
  const p = /(上午|早上|早晨|中午|下午|傍晚|晚上|夜里|晚)/.exec(text);
  if (p) {
    const defaults: Record<string, [number, number]> = {
      '上午': [9, 0], '早上': [9, 0], '早晨': [9, 0],
      '中午': [12, 0], '下午': [14, 0], '傍晚': [18, 0],
      '晚上': [20, 0], '夜里': [21, 0], '晚': [20, 0]
    };
    const hit = defaults[p[1]] || [9, 0];
    return { hour: hit[0], minute: hit[1], text: p[0], index: p.index };
  }

  return null;
}

/**
 * 中文口语时间 → 绝对时刻（规则补丁，零依赖）。
 * 例：周末→本周六09:00；明天下午3点→明天15:00；下周三→下周三09:00。
 */

/**
 * 相对时间：「两分钟后」「半个小时以后」「3 小时后」「明天」「下午三点」里，
 * 前三种不是"日期 + 时刻"，而是"从现在起偏移多少"——必须单独处理。
 *
 * 为什么加这条：用户实测说的就是「两分钟后提醒我喝水」，
 * 旧的 matchChineseColloquial 只认日期/整点，直接漏了，猫回一句「嗯？」，
 * 提醒根本没建。日常口语里"X 分钟后"是最自然的说法之一。
 */
function matchRelativeOffset(text: string, now: Date): { date: Date; text: string } | null {
  const cn: Record<string, number> = {
    '零': 0, '一': 1, '两': 2, '兩': 2, '二': 2, '三': 3, '四': 4, '五': 5,
    '六': 6, '七': 7, '八': 8, '九': 9, '十': 10, '半': 0.5,
  }
  const num = (raw: string): number => {
    if (!raw) return 0
    if (/^\d+(\.\d+)?$/.test(raw)) return Number(raw)
    if (raw === '半个' || raw === '半個' || raw === '半') return 0.5
    if (raw.indexOf('十') === 0) {
      const tail = raw.slice(1)
      return 10 + (tail ? (cn[tail] ?? 0) : 0)
    }
    if (raw.indexOf('十') === 10 || /^[一二两兩三四五六七八九]十/.test(raw)) {
      const head = cn[raw[0]] ?? 1
      const tail = raw.slice(2)
      return head * 10 + (tail ? (cn[tail] ?? 0) : 0)
    }
    return cn[raw] ?? NaN
  }

  // 分钟：两分钟后 / 半小时后 / 30 分钟以后
  const mMin = /(半个?|半個?|[0-9]+|[零一两二兩三四五六七八九十]+)\s*分钟?(?:以)?[后後]/.exec(text)
  if (mMin) {
    const n = num(mMin[1])
    if (Number.isFinite(n) && n > 0) return { date: new Date(now.getTime() + n * 60000), text: mMin[0] }
  }

  // 小时：一小时后 / 1.5 小时后 / 两个钟头后
  const mHour = /(半个?|半個?|[0-9]+(?:\.[0-9]+)?|[零一两二兩三四五六七八九十]+)\s*(?:个|個)?\s*(?:小时|小時|钟头|鐘頭)(?:以)?[后後]/.exec(text)
  if (mHour) {
    const n = num(mHour[1])
    if (Number.isFinite(n) && n > 0) return { date: new Date(now.getTime() + n * 3600000), text: mHour[0] }
  }

  // 天：三天后 / 3天後（"明天"等走日期分支，不在这里）
  const mDay = /([0-9]+|[零一两二兩三四五六七八九十]+)\s*天(?:以)?[后後]/.exec(text)
  if (mDay) {
    const n = num(mDay[1])
    if (Number.isFinite(n) && n > 0) return { date: new Date(now.getTime() + n * 86400000), text: mDay[0] }
  }

  return null
}

/**
 * 口语时间解析：先试相对偏移（X 分钟后），再试"日期 + 时刻"的组合。
 */export function matchChineseColloquial(text: string, now: Date): { date: Date; text: string } | null {
  if (!text || !now) return null;
  const rel = matchRelativeOffset(text, now);
  if (rel) return rel;
  const dHit = matchDatePart(text, now);
  const tHit = matchTimePart(text);
  if (!dHit && !tHit) return null;

  const base = dHit ? dHit.date : startOfDay(now);
  const hour = tHit ? tHit.hour : 9;
  const minute = tHit ? tHit.minute : 0;
  const date = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute, 0, 0);

  // 只给时刻没给日期（如“下午3点”），且今天已过 → 顺延到明天
  if (!dHit && tHit && date.getTime() <= now.getTime()) {
    date.setDate(date.getDate() + 1);
  }

  // 按原文顺序拼接命中的时间片段，作为 time_text
  const parts = [dHit, tHit].filter(Boolean) as Array<{ text: string; index: number }>;
  parts.sort((a, b) => a.index - b.index);
  return { date, text: parts.map(p => p.text).join('') };
}

/* ==================== 规则快筛 ==================== */

const TODO_KEYWORDS = [
  '记得', '提醒', '别忘了', '别忘', '待会', '一会儿', '待会儿',
  '周末', '周未', '明天', '后天', '下周', '这周', '本周', '改天',
  '约了', '要去', '得去', '记得买'
];
/**
 * 「得 / 该」只能在后面紧跟动作时才算待办意图：
 *   「我得去买猫粮」「该给猫驱虫了」✅；「觉得买什么样的比较好」「记得」的“得”❌
 * （原来把单字放进 includes 数组，导致「你觉得…」被当成待办反问「啥时候」）
 */
const TODO_INTENT_RE = /(?:得|该|該)(?=去|回|给|給|把|买|買|交|做|洗|吃|喂|餵|打|约|約|看|找|办|辦|收拾|准备|準備|换|換|修)/;

/**
 * 这句是不是在说「猫现在状态不对」？（蔫 / 只吃几口 / 吐 / 拉稀 / 躲起来…）
 *
 * 为什么单独拎出来：实测「汤圆今天有点蔫，罐头只吃了几口」被 quickScreenTodo 判成待办
 * （动作表里有名词「罐头」+ 命中「今天」）→ 抽出标题「罐头只吃了几口」，
 * 猫还回「行，我记着了。」。用户最需要「记观察」提示的一句，变成了垃圾待办。
 * 症状陈述不是安排，永远不该进待办；对话层据此改走「记观察」引导。
 *
 * 排除「安排类」（明天/提醒/记得/去医院…）——「明天带它去医院复查呕吐」仍是待办。
 * 纯字符串规则，简繁都覆盖，不依赖网络。
 */
export function looksLikeHealthReport(text: string, petNames: string[] = []): boolean {
  const s = String(text || '').trim();
  if (!s) return false;
  // 计划/叮嘱类：不是状态报告（「明天带它去医院复查呕吐」仍是待办）
  if (/明天|后天|後天|下周|下週|周末|週末|待会|待會|一会儿|一會兒|等会|等會|改天|提醒|记得|記得|别忘了|別忘了|别忘|別忘|要去|得去|约了|約了|打算|准备|準備|安排|带它去|帶牠去|带牠去|去医院|去醫院|复查|復查|复诊|複診/.test(s)) return false;
  // 在说「吃不吃药」的：交给医嘱/模型那条链路，别被「不吃」抢成症状（「不肯吃药怎么办」）
  if (/药|藥/.test(s) && /吃|服|喂|餵|滴/.test(s)) return false;
  // 得先有「谁」：句子里是「我」而且没有任何猫的线索 → 主人在说自己（「我今天不想吃饭」不能引去记观察）
  const petCue = /猫|貓|它|牠|主子|毛孩子/.test(s) || (petNames || []).some(n => !!n && s.includes(n));
  if (/我|俺/.test(s) && !petCue) return false;

  const sym = /蔫|没精神|沒精神|没劲儿|沒勁兒|没劲|沒勁|没力|沒力|没有力气|沒有力氣|不吃不喝|不吃|不想吃|不肯吃|不愿吃|不願吃|拒食|不太爱吃|不太愛吃|不爱吃|不愛吃|不太爱吃东西|没怎么吃|沒怎麼吃|没吃饭|沒吃飯|只吃.{0,4}(?:口|幾口|几口)|吃得少|吃的少|吃不下|没胃口|沒胃口|胃口.{0,2}(?:差|不好|不行)|食欲.{0,3}(?:差|不好|下降|沒|没)|食慾.{0,3}(?:差|不好|下降|沒|没)|呕吐|嘔吐|吐了|吐黄水|吐黃水|干呕|乾嘔|拉稀|拉肚子|腹泻|腹瀉|软便|軟便|便血|便秘|不拉|没拉|沒拉|躲起来|躲起來|发抖|發抖|打喷嚏|打噴嚏|咳嗽|流口水|流鼻涕|眼屎|不喝水|喝水少|尿不出|尿血|尿频|尿頻|走路.{0,2}(?:不稳|不穩|瘸)|一瘸一拐|抓耳朵|挠耳朵|撓耳朵|舔秃|舔禿|喘得|喘气|喘氣|嗜睡|一直睡|不爱动|不愛動|不愿动|不願動|不对劲|不對勁|不太对|不太對|不舒服/.test(s);
  return sym;
}

/**
 * 第一层：规则快筛。判断这句话是否“可能”是待办，并预提取时间。
 * likely = 命中关键词且（明确意图/动作/时间）或（时间词 + 动作词，如“晚上8点喂猫”）
 */
export function quickScreenTodo(text: string): { likely: boolean; timeHit?: string } {
  if (!text) return { likely: false };
  // 症状陈述不是待办（见 looksLikeHealthReport）
  if (looksLikeHealthReport(text)) return { likely: false };
  const kw = TODO_KEYWORDS.some(k => text.indexOf(k) >= 0) || TODO_INTENT_RE.test(text);
  // 明确在要求记提醒：只要有这些词，问句/金额都不拦（「明天三点提醒我交100元电费」仍是待办）
  // 「记得」后面要跟动作/时间才算要记提醒；「你还记得…吗」是回忆问句，不算
  const explicitReminder = /提醒|別忘|别忘|闹钟|鬧鐘|叫我|喊我|盯一下|记一下|記一下|记得(?=给|給|买|買|带|帶|交|要|吃|喝|明|后|後|去|回|早上|晚上|下午|上午|中午|周|週|月|点|點)/.test(text);
  // 咨询/征求意见（「你觉得买什么样的比较好？」「推荐哪款？」）且没有明确提醒意图 → 不是待办
  const consult = /[?？]|吗|嗎|呢|怎么样|怎麼樣|怎样|怎樣|怎么办|怎麼辦|咋办|咋辦|什么样|什麼樣|哪种|哪種|哪款|哪个|哪個|哪里|哪裡|什么好|什麼好|买什么|買什麼|推荐|推薦|建议|建議|好不好|行不行|值不值|要不要|该不该|該不該|可以吗|可以嗎|怎么选|怎麼選|如何选|如何選/.test(text);
  if (!explicitReminder && consult) return { likely: false };
  // 已经发生的消费陈述（「今天花了 89 块买猫粮」）→ 交给记账建议与正常聊天，不进待办
  const hasMoney = /(?:\d+(?:\.\d+)?|[零一二两兩三四五六七八九十百千万]+)\s*(?:块|塊|元|毛|角|rmb|¥|￥)/i.test(text);
  const spent = /花了|花掉|付了|支付了|消费了|消費了|支出|刚买|剛買|买了|買了/.test(text);
  if (!explicitReminder && hasMoney && spent) return { likely: false };
  // 「今天花了 89 买猫粮」没有「块/元」也要认成消费：带「花了/付了/支出」+ 数字，不建待办（原来会建出「买猫粮」提醒）
  if (!explicitReminder && /花了|花掉|付了|支付了|消费了|消費了|支出/.test(text) && /\d/.test(text)) return { likely: false };
  // 已经做完的陈述（「我今天已经喂过了」「刚才已经带它打疫苗了」）不是待办；「已经…明天要…」这类含新计划词的不拦
  if (!explicitReminder && /已经|已經|刚刚|剛剛|刚才|剛才/.test(text) && /(了|过|過)/.test(text) && !/要|得|该|該|别忘|別忘|记得|記得|提醒/.test(text)) return { likely: false };
  // 带「过了/过了…」的完成陈述（「我今天喂过了」「刚刚洗过了」）同样不是待办
  if (!explicitReminder && /(喂|餵|买|買|洗|带|帶|去|做|打|吃|剪|驱|驅|梳|喂过|喂過)了?过[了啦]?$/.test(text) && /今天|今日|刚才|剛才|刚刚|剛剛|已经|已經/.test(text)) return { likely: false };

  const strongIntent = /记得|提醒|别忘了|别忘|我要|要去|得去|约了/.test(text);
  // 动作表不能只收"买/去/看"这类，还得覆盖日常安排；
  // 但也绝不能宽到「赶」「起」这种 —— 那会把「明天要早起赶飞机」判成待办。
  // 「罐头 / 猫粮」这种名词也不许进来：「今天只吃了几口罐头」会靠它过筛成待办。
  const action = /买|去|看|洗|打|带|约|交|拿|取|送|寄|喂|餵|换|換|修|做|办|辦|收拾|遛|剪|给|給|驱|驅|梳|医院|醫院|开会|開會|上班|上课|上課|面试|面試|见面|見面|聚餐|出差|搬家|体检|體檢|挂号|掛號|报名|報名|缴费|繳費/.test(text);
  const time = matchChineseColloquial(text, new Date());

  // 去掉时间后的残余太短（如“明天吧”“知道了”）→ 不是新待办
  // 小数点不能当句号切：2.5mg / 0.5ml 会被切成两段（iOS 复验 2.5mg→2）
  const kept = protectDecimals(time ? text.split(time.text).join(' ') : text)
  const rest = kept.replace(/[，。！？、；：,;:\s]|\.(?!\d)/g, '');
  if (restoreDecimals(rest).length < 2 && !strongIntent) return { likely: false };

  // 只有时间（「明天」「下周」）不算待办 —— 必须还有动作或明确意图。
  // 之前是 (kw && time) 就成立，导致「明天要早起赶飞机」这种纯陈述被当成"记住这事"，
  // 猫回一句「行，我记着了。」，驴唇不对马嘴。
  const likely = (kw && (strongIntent || action)) || (!!time && action);
  return { likely, timeHit: time ? time.text : undefined };
}

/* 小数点保护：2.5mg 的「.」不是句号 */
const DEC_DOT = '\u0001'
function protectDecimals(s: string): string { return s.replace(/(\d)\.(\d)/g, `$1${DEC_DOT}$2`) }
function restoreDecimals(s: string): string { return s.split(DEC_DOT).join('.') }

/* ==================== 事项抽取 / 分类 ==================== */

function extractTitle(text: string, timeText: string): string {
  // 先保护小数点（2.5mg/0.5ml），再按标点切；否则剂量被切成两截、标题只剩前半
  let core = protectDecimals(timeText ? text.split(timeText).join(' ') : text);
  core = core.replace(/[，。！？、；：,!?;:]|\.(?!\d)/g, ' ');
  // split 掉时间片段后句首常留一个空格；不去掉的话下面的 ^ 前缀剥离全部失效，
  // 结果就是「两分钟后提醒我喝水」被记成「提醒我喝水」这种半截标题。
  core = core.replace(/^[\s，。]+/, '');
  core = core.replace(/^(那个|然后|就|呆会|待会|待会儿|等下|等我|记得|提醒我|提醒我一下|提醒|别忘了|别忘|帮我|给我|我说|我跟你说|跟我说)/g, '');
  core = core.replace(/\s+/g, ' ').trim();
  core = restoreDecimals(core);

  // 多片段时优先取含动作动词的那一段
  const segs = core.split(' ').filter(Boolean);
  if (segs.length > 1) {
    const withAction = segs.find(s => /买|去|看|洗|打|带|约|交|拿|取|送|寄|喂|换|修|做|办|收拾|遛|剪|医院|猫粮|罐头/.test(s));
    if (withAction) core = withAction;
  }
  core = core.replace(/^(帮我|给我|把)/, '').slice(0, 24).trim();
  return core || text.slice(0, 12);
}

function classifyCategory(text: string): TodoExtraction['category'] {
  if (/医院|看病|看医生|医|打针|体检|吃药|疫苗|药/.test(text)) return 'medical';
  if (/买|购|下单|粮|罐|采购|快递|取件/.test(text)) return 'buy';
  if (/洗|喂|铲|猫砂|带它|遛|陪|抱|剪|清洁|梳|擦/.test(text)) return 'care';
  return 'other';
}

/**
 * 主力抽取：纯规则实现。命中待办关键词即 is_todo=true；
 * 时间缺失时 remind_at=null，由对话页反问补全（方案 2B.4）。
 */
export function extractTodoByRules(userText: string, now?: Date): TodoExtraction | null {
  const at = now || new Date();
  const screen = quickScreenTodo(userText);
  if (!screen.likely) return null;

  const time = matchChineseColloquial(userText, at);
  const remind_at = time ? time.date.getTime() : null;
  const title = extractTitle(userText, time ? time.text : '');
  const category = classifyCategory(userText);

  let confidence = time ? 0.9 : 0.72;
  if (/记得|提醒|别忘了|别忘|要去|得去|带它/.test(userText)) {
    confidence = Math.min(0.98, Math.round((confidence + 0.05) * 100) / 100);
  }

  return {
    is_todo: true,
    title,
    time_text: time ? time.text : (screen.timeHit || ''),
    remind_at,
    category,
    confidence
  };
}

/* ==================== TODO：将来接入 chrono 中文 fork + LLM 精判 ====================
 *
 * 1) chrono 集成（本机未安装，切勿 import，否则编译失败）：
 *      import * as chrono from 'chrono-node'
 *      const results = chrono.parse(text, { instant: now, timezone: '+08:00' },
 *                                   { forwardDate: true })
 *      if (results.length) {
 *        return { date: results[0].start.date(), matchedText: results[0].text,
 *                 source: 'chrono' }
 *      }
 *    规则补丁（matchChineseColloquial）仍作为 chrono 的前置补丁保留。
 *
 * 2) LLM 精判：复用现有对话引擎链路（本地模型优先），但必须用独立抽取 prompt
 *    （方案 2B.4），禁止污染正常对话。预留签名：
 *      export async function extractTodoByLLM(
 *        userText: string, nowISO: string,
 *        engine: 'local' | 'cloud' | 'preset'
 *      ): Promise<TodoExtraction | null>
 *
 * 3) 融合决策（拍板）：
 *      - 规则.likely && LLM.is_todo && LLM.confidence >= 0.6  → 入库（双确认）
 *      - 规则.likely && !LLM.is_todo                          → 不入库（防误打扰）
 *      - !规则.likely && LLM.is_todo && LLM.confidence >= 0.85 → 入库（抓隐性待办）
 *      - 规则/chrono 与 LLM 时间不一致                        → 以规则/chrono 为准
 *      - remind_at 为空                                       → 不入库，猫反问补全
 *                                                                （当前 index.vue 已实现）
 *
 * 现阶段 extractTodoByRules 纯规则即主力，覆盖方案 2B.4 的 80% 典型表达。
 */

export function parseNaturalTime(
  text: string,
  now: Date
): { date: Date | null; matchedText: string; source: 'rule' | 'llm' } {
  // TODO: 将来优先 chrono 中文 fork，失败再回落 LLM；现在只用规则补丁。
  const patch = matchChineseColloquial(text, now);
  if (patch) return { date: patch.date, matchedText: patch.text, source: 'rule' };
  return { date: null, matchedText: '', source: 'llm' };
}
