/**
 * triage.ts —— 急症红线同步层（chat 首屏只引这个，数 KB）
 *
 * 约束（93 号方案）：
 *   1) 只做「词面命中 + 固定映射」，不 import 词条库、不 import 数据 JSON
 *   2) 只产出 L1（致命/立刻就医）；L2 的有毒食物（洋葱/葡萄/酒精…）走食物卡的「不能吃 + 就医」文案，不弹红横幅
 *   3) 命中即返回 UrgentHit，调用方必须固定话术 + 打开对应分诊卡，不可降级
 *   4) 与旧 wiki.looksUrgent 完全兼容：旧语义是 boolean，这里升成带 cardId 的 hit
 */
import type { UrgentHit } from './types'

const PUNC = /[\s，。！？、,.!?:：;；""''「」『』（）()【】\[\]…·—_\-/\\~`]/g
// 同音/形近错字归一：尿吳出 → 尿不出、唔舒服 → 不舒服（只在急症词面匹配层用）
const norm = (s: string) => String(s || '').toLowerCase().replace(PUNC, '').replace(/[吳吴唔]/g, '不')
const isHantT = () => { try { return (localStorage.getItem('cat_locale_v1') || '') === 'zh-Hant' } catch { return false } }

/** L1 词表：只有真正「立刻去医院」的说法才进来 */
const L1_WORDS = [
  '尿不出', '尿不出来', '尿闭', '一滴都', '憋尿', '没有尿', '一天没尿',
  '张嘴呼吸', '张嘴喘', '呼吸急', '喘不上', '呼吸困难', '舌头发紫', '一直喘',
  '抽搐', '抽风', '痉挛', '昏迷', '站不起来', '突然站不起来', '突然瘫', '后腿瘫', '瘫倒',
  '巧克力', '百合', '老鼠药', '感冒药', '扑热息痛', '对乙酰氨基酚', '布洛芬', '阿司匹林', '人用药',
  '吃了线', '吃到了线', '吃了线头', '吞了线', '误食线', '吃到线', '吞了线', '酒精', '消毒液', '昏过去', '误食', '中毒', '误服',
  '中暑', '烫伤', '大量出血', '吐血', '拉血', '便血', '鼻孔出血',
  '猫瘟', '瘟热', '蓄脓', '积脓', '失温', '体温过低', '生不出', '难产',
  // 2026-12-21 补：电池/电线/门夹/车祸/坠落/烫伤/化学品/异物/鼻血/昏倒（原来这些致命场景直接空态）
  '电池', '电线', '触电', '电击', '门夹', '被车撞', '车祸', '摔下来', '从高处', '坠楼',
  '喝了酒', '喝酒', '饮酒', '蚊香液', '杀虫剂', '蟑螂药', '指甲油',
  '吞了塑料', '吞了针', '吞了橡皮筋', '吞了异物', '流鼻血', '鼻子流血', '昏倒', '休克', '烫到', '烧伤', '喝了开水'
]

/** 词 → 分诊卡/词条（只映射 L1；没找到就给通用急诊页） */
const CARD_MAP: Array<{ words: string[]; entryId?: string; cardId?: string; reason: string }> = [
  { words: ['尿不出', '尿不出来', '尿闭', '一滴都', '憋尿', '没有尿', '一天没尿', '蹲不出'], entryId: 'urinary_obstruction', cardId: 't_urine', reason: 'urine' },
  { words: ['张嘴呼吸', '张嘴喘', '呼吸急', '喘不上', '呼吸困难', '舌头发紫', '一直喘'], entryId: 'breathing_difficulty', cardId: 't_breath', reason: 'breath' },
  { words: ['抽搐', '抽风', '痉挛', '昏迷', '一直抽', '昏过去'], cardId: 't_seizure', reason: 'seizure' },
  { words: ['站不起来', '突然站不起来', '突然瘫', '后腿瘫', '瘫倒'], entryId: 'sudden_unsteady', cardId: 't_unsteady', reason: 'unsteady' },
  { words: ['巧克力', '可可'], entryId: 'chocolate', cardId: 't_choc', reason: 'chocolate' },
  { words: ['酒精', '消毒液', '漂白水', '洗洁精'], cardId: 't_poison', reason: 'poison' },
  { words: ['百合'], entryId: 'lily_poisoning', cardId: 't_lily', reason: 'lily' },
  { words: ['吃了线', '吃到了线', '吃了线头', '吞了线', '误食线', '吃到线', '吞了线'], cardId: 't_line', reason: 'line' },
  { words: ['感冒药', '扑热息痛', '对乙酰氨基酚', '布洛芬', '阿司匹林', '人用药', '误食人药'], entryId: 'paracetamol_poisoning', cardId: 't_medicine', reason: 'medicine' },
  { words: ['中暑'], cardId: 't_heat', reason: 'heat' },
  { words: ['电池'], cardId: 't_battery', reason: 'battery' },
  { words: ['电线', '触电', '电击', '咬电'], cardId: 't_electric', reason: 'electric' },
  { words: ['门夹', '被门', '夹到', '被压', '压到'], cardId: 't_crush', reason: 'crush' },
  { words: ['被车撞', '车撞', '车祸'], entryId: 'hit_by_car', reason: 'car' },
  { words: ['摔下来', '高处摔', '坠楼', '楼上摔'], entryId: 'fall_injury', reason: 'fall' },
  { words: ['烫伤', '烫到', '烧伤', '喝了开水', '开水烫'], entryId: 'burn', reason: 'burn' },
  { words: ['蚊香液', '蚊香', '杀虫剂', '蟑螂药', '指甲油', '喝了酒', '喝酒', '饮酒'], cardId: 't_poison', reason: 'chem' },
  { words: ['吞了塑料', '吞了针', '吞了橡皮筋', '吞了异物', '误食了硬币', '吞了硬币', '吃了异物', '吞了玩具'], cardId: 't_foreignbody', reason: 'foreign' },
  { words: ['流鼻血', '鼻子流血', '鼻血'], cardId: 't_nosebleed', reason: 'nosebleed' },
  { words: ['吐血', '拉血', '便血', '大量出血', '鼻孔出血'], cardId: 't_vomit', reason: 'bleed' },
  { words: ['猫瘟', '瘟热'], entryId: 'fip', reason: 'fip' },
  { words: ['蓄脓', '积脓'], entryId: 'pyometra', reason: 'pyometra' },
  { words: ['失温', '体温过低'], entryId: 'kitten_hypothermia', reason: 'hypothermia' },
  { words: ['生不出', '难产'], reason: 'dystocia' }
]

/** 老语义：只看词表，给 boolean（供 rx-intent 等旧调用方无缝用） */
export function looksUrgent(text: string): boolean {
  const s = norm(text)
  if (!s) return false
  return L1_WORDS.some(w => s.includes(norm(w)))
}

/** 新语义：返回该跳哪张分诊卡；命中词但没具体卡 → 通用急诊页 */
export function detectUrgent(text: string): UrgentHit | null {
  const s = norm(text)
  if (!s) return null
  for (const m of CARD_MAP) {
    if (!m.words.some(w => s.includes(norm(w)))) continue
    return {
      level: 'L1',
      entryId: m.entryId,
      cardId: m.cardId,
      reason: m.reason,
      script: isHantT() ? '先別在家觀察。這個可能很急，我現在就把對應的處理卡翻給你看——照上面做，同時聯絡醫院。' : '先别在家观察。这个可能很急，我现在就把对应的处理卡翻给你——照上面做，同时联系医院。'
    }
  }
  if (!looksUrgent(s)) return null
  return { level: 'L1', reason: 'general', script: isHantT() ? '先別在家觀察。這個可能很急，我現在就把急診那頁翻給你看，先看「別等」那幾條。' : '先别在家观察。这个可能很急，我现在就把急诊那页翻给你，先看「别等」那几条。' }
}
