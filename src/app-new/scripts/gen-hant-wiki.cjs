/**
 * 百科词条 → 繁体数据（构建前跑一次，产物提交进仓库）
 *
 * 为什么不在运行时用 opencc-js：词库 6MB，为了 314K 字的条目把它打进包里不划算，
 * 而且 App 端没有 Node 的转码能力。所以走"构建时预生成"，和台词库同一个策略。
 *
 * 只换字符串值，不动结构；aliases 保留原说法并把繁体写法追加进去，
 * 这样两种输入都能搜到同一条。
 *
 * 用法：node scripts/gen-hant-wiki.cjs
 * 产物：src/data/wiki.v1.hant.json
 */
const fs = require('fs')
const path = require('path')
const OpenCC = require('E:/workbuddyy/_tools/l10n/node_modules/opencc-js')
const conv = OpenCC.Converter({ from: 'cn', to: 'twp' })

// 通用转码后再人工校订：这些是兽医/养猫语境里的固定说法，OpenCC 的通用词表转不对
const FIX = [
  ['艾滋', '愛滋'],
  ['应激', '緊迫'],
  ['體檢', '健檢'],
  ['獸醫', '獸醫'],
  ['貓砂', '貓砂'],
  ['腹瀉', '腹瀉'],
  ['貓糧', '貓糧'],
  ['罐頭', '罐頭'],
  ['溼', '濕'],
  ['濕糧', '濕食'],
  ['主糧', '主食'],
  ['發情', '發情'],
  ['貓咪', '貓咪'],
  ['幼貓', '幼貓'],
  ['絕育', '絕育'],
  ['貓草', '貓草'],
  ['貓抓板', '貓抓板'],
  ['貓跳台', '貓跳台'],
  ['飲水機', '飲水機'],
  ['泌尿道', '泌尿道'],
  ['膀胱', '膀胱'],
  ['腎', '腎'],
  ['血糖', '血糖'],
  ['胰', '胰'],
  ['甲狀腺', '甲狀腺'],
  ['寄生蟲', '寄生蟲'],
  ['驅蟲', '驅蟲'],
  ['疫苗', '疫苗'],
  ['麻醉', '麻醉'],
  // OpenCC 在这几处选错字：癣→蘚（應為癬）、真菌（台灣說黴菌）、腎里（應為腎裡）
  ['貓蘚', '貓癬'],
  ['真菌', '黴菌'],
  ['腎里', '腎裡'],
  ['術後', '術後'],
  ['絕育手術', '絕育手術'],
  // OpenCC twp 的漏转（2026-12-17）：方位词「里」不转、多音「后」不转、干粮/丰容未选对字
  ['干糧', '乾糧'],
  ['丰容', '豐容'],
  ['耳道里', '耳道裡'],
  ['食物里', '食物裡'],
  ['淋巴里', '淋巴裡'],
  ['腸道里', '腸道裡'],
  ['肉墊里', '肉墊裡'],
  ['腎組織里', '腎組織裡'],
  ['水景里', '水景裡'],
  ['陰道里', '陰道裡'],
  ['天后', '天後'],
  ['開封后', '開封後'],
  // 第 5 轮复验（fold/tablet/base_hant）：喂→餵、OpenCC 把「發紅」误转「髮紅」、台湾用「搔癢」不是「瘙癢」
  ['喂', '餵'],
  ['皮膚髮紅', '皮膚發紅'],
  ['瘙癢', '搔癢'],
  // 第14轮：OpenCC 漏转「出厂」
  ['出厂', '出廠'],
]

const tr = (s) => {
  if (typeof s !== 'string') return s
  let out = conv(s)
  for (const [a, b] of FIX) if (a !== b) out = out.split(a).join(b)
  return out
}

const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src/data/wiki.v1.json')
const OUT = path.join(ROOT, 'src/data/wiki.v1.hant.json')

const data = JSON.parse(fs.readFileSync(SRC, 'utf8'))

const convEntry = (e) => ({
  ...e,
  title: tr(e.title),
  one_liner: tr(e.one_liner),
  // aliases 是搜索键：原说法留着，繁体写法追加，两种输入都能命中
  aliases: Array.from(new Set([...(e.aliases || []), ...(e.aliases || []).map(tr)])),
  // 字段名必须跟简体源保持一致：Section 是 { h, body, bullets }，
  // 早期版本这里写的是 p / list，源数据改名后没同步 —— 结果繁体正文全被写成空数组，
  // 界面上只剩小标题、正文一片空白。2026-12-08 修正。
  sections: (e.sections || []).map((s) => ({
    h: tr(s.h),
    body: tr(s.body || ''),
    ...(s.bullets ? { bullets: s.bullets.map(tr) } : {}),
  })),
  red_flags: (e.red_flags || []).map(tr),
  sources: (e.sources || []).map((s) => ({
    ...s,
    ...(s.title ? { title: tr(s.title) } : {}),
    ...(s.org ? { org: tr(s.org) } : {}),
  })),
})

const out = { ...data, entries: (data.entries || []).map(convEntry) }
fs.writeFileSync(OUT, JSON.stringify(out, null, 1), 'utf8')

const size = fs.statSync(OUT).size
console.log('wrote', path.relative(ROOT, OUT), (size / 1024).toFixed(0) + 'KB', out.entries.length, 'entries')
