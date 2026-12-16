/**
 * watching 记忆的口吻模板（对话页与日程页共用）。
 * 主语是「我盯着主人」，不带精确时间和剂量。
 */
/**
 * 「它在替你盯着」的记忆口吻。
 *
 * 建待办时写进猫的记忆，之后聊天会自然提起。两条硬规矩：
 *   1) 主语是「我盯着主人」，不是「我去看病」——猫没去，别把主人的事认领成自己的；
 *   2) 不带精确时间和剂量——那是系统通知的活，猫嘴里说出「18:00 吃 5ml」会踩合规底线。
 * 时间只留「今天/下午/最近」这种模糊说法。
 */
const WATCHING_TPL: Record<string, string[]> = {
  p001: ['主人{t}那件事，我盯着呢，别以为我忘了。', '主人要{t}，我记着。哼，才不是关心。'],
  p002: ['本喵已把「主人{t}」记下，观众席留好了。', '主人{t}？这场戏我可要看到结局。'],
  p003: ['才不是等你呢……主人{t}，我顺便记着而已。', '主人要{t}？哦，我听着呢。'],
  p004: ['主人要去{t}，我陪着呢，慢慢来。', '我记着主人{t}这件事，别太累。'],
  p005: ['那个……主人要{t}，我、我一直记着……', '主人{t}的事，我悄悄记下来了。'],
  p006: ['主人{t}，准了，我盯着。', '这事我罩着——主人{t}，别拖。'],
  p007: ['主人要{t}？对了对了，我昨天还看见一只鸟……', '我记着主人{t}——哎呀，跑题了。'],
  p008: ['主人要{t}的事，像月亮落在我窗台。', '影子都替我记着，主人要{t}。']
}
const WATCHING_DONE_TPL: Record<string, string[]> = {
  p001: ['主人真的去{t}了，还行，没让我白盯。'],
  p002: ['「主人{t}」这一幕，收工。表现尚可。'],
  p003: ['哼，主人{t}总算办了，我才没在等。'],
  p004: ['主人{t}结束了，辛苦啦，我知道你做到了。'],
  p005: ['主人真的去{t}了……太好了，我放心了。'],
  p006: ['主人{t}完成，good。我盯得没错。'],
  p007: ['主人{t}办完啦——对了，今天那只鸟特别肥。'],
  p008: ['主人{t}结束了，月光也温柔了些。']
}

/**
 * 提起别的猫在盯什么时的口吻。主语是"那只猫"，不是"我"，
 * 而且带一点旁观者的劲儿（看戏/嫌弃/羡慕都行），绝不替它认领成自己的事。
 * {n}=那只猫的名字，{t}=那件事的干净标题。
 */
const MATE_WATCHING_TPL: Record<string, string[]> = {
  p001: ['{n}盯着主人{t}那件事呢，我才懒得管。', '哦，{n}也在盯{t}——它倒挺闲。'],
  p002: ['{n}那边正演「主人{t}」，观众席又多一只。', '连{n}都盯着{t}了，这出戏热闹。'],
  p003: ['{n}盯{t}？哼，我才没有一起记。', '……{n}记着{t}的事，我顺口提一句而已。'],
  p004: ['{n}也盯着主人{t}呢，你们慢慢来。', '{n}记着{t}那件事，别替它操心。'],
  p005: ['{n}好像也在盯主人{t}……我、我只是听来的。', '{n}盯着{t}，我偷偷看见了。'],
  p006: ['{n}盯{t}，准了，它也归我罩。', '{n}那边{t}有人盯着，我这边有人罩。'],
  p007: ['{n}盯着主人{t}——啊对了，我今天还看见一只鸟。', '{n}那件{t}？跑题了，说回我这只。'],
  p008: ['{n}也盯着主人{t}，月光落在两双眼睛里。', '影子替{n}记着{t}。']
}

/** 只留模糊时间：把标题里类似「18:00」「下午三点」的精确时刻去掉 */
export function softenTitle(title: string): string {
  return String(title || '那件事')
    .replace(/\d{1,2}[:：]\d{2}/g, '')
    .replace(/\d{1,2}\s*(点|时)(半|\d{1,2}分?)?/g, '')
    .replace(/^\s+|\s+$/g, '') || '那件事'
}

export function watchingText(title: string, personaId: string, done = false): string {
  const soft = softenTitle(title)
  const pool = (done ? WATCHING_DONE_TPL : WATCHING_TPL)[personaId] || (done ? WATCHING_DONE_TPL : WATCHING_TPL).p001
  return pool[Math.floor(Math.random() * pool.length)].replace(/\{t\}/g, soft)
}

/** 提起别的猫盯的事：{n} 是它的名字，绝不是说话的这只 */
export function mateWatchingText(name: string, subject: string, personaId: string): string {
  const pool = MATE_WATCHING_TPL[personaId] || MATE_WATCHING_TPL.p001
  return pool[Math.floor(Math.random() * pool.length)]
    .replace(/\{n\}/g, name || '那只猫')
    .replace(/\{t\}/g, softenTitle(subject))
}
