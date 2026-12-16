/**
 * 生成繁体台词文件（构建前跑一次，不是运行时依赖）。
 *
 * 用法：
 *   cd 到任意装了 opencc-js 的目录（本项目 scripts/ 下没有装依赖，见下）
 *   npm i opencc-js
 *   node gen-hant-lines.cjs
 *
 * 为什么用"预生成"而不是运行时转换：
 *   opencc-js 带词典有 6MB。只为转 560 句台词塞 6MB 进包里不值得。
 *   预生成后运行时零依赖、零开销，代价是改了台词要重跑这个脚本。
 *
 * 为什么不用 i18n 的 key：
 *   台词是「人格 × 场景 × 句子」的结构化数据，不是界面文案。
 *   逐条抽成 key 会让 777 行的数据文件膨胀成 2000 行，
 *   而且每加一句台词要同步改 3 个地方。
 *
 * 转换规则（twp + 手工校正）：
 *   · twp  = 台湾正体 + 词组转换（软件→軟體、服务器→伺服器）
 *   · 它 → 牠   台湾指动物用「牠」，「其他」除外
 *   · 只 → 隻   量词语境（只猫→隻貓），「只有」不动
 */
const fs = require('fs')
const path = require('path')
const OpenCC = require('opencc-js')

const ROOT = path.resolve(__dirname, '../src')
const twp = OpenCC.Converter({ from: 'cn', to: 'twp' })

function conv(s) {
  return twp(s)
    .replace(/(?!其)它/g, '牠')
    .replace(/只(?=[猫貓])/g, '隻')
}

function convBlock(text) {
  return text
    .replace(/'([^'\\\n]*[\u4e00-\u9fff][^'\\\n]*)'/g, (m, g) => "'" + conv(g) + "'")
    .replace(/"([^"\\\n]*[\u4e00-\u9fff][^"\\\n]*)"/g, (m, g) => '"' + conv(g) + '"')
}

/** 从 marker 起截到下一个顶层 export —— 只取数据块，不复制函数 */
function blockOf(src, marker) {
  const i = src.indexOf(marker)
  if (i < 0) throw new Error('找不到：' + marker)
  const rest = src.slice(i)
  const m = rest.slice(1).search(/\nexport (const|function|type|interface)/)
  return rest.slice(0, m < 0 ? rest.length : m + 1)
}

let count = 0

// ① 台词大池（560 条）
{
  const src = fs.readFileSync(path.join(ROOT, 'domain/lines-pool.ts'), 'utf8')
  const out = convBlock(src).replace(/^\/\*\*/, `/**
 * ⚠️ 自动生成，不要手改。改台词请改 lines-pool.ts 后重跑 scripts/gen-hant-lines.cjs
 * 简体原文：lines-pool.ts
 *
 * 原文件说明：`)
  fs.writeFileSync(path.join(ROOT, 'domain/lines-pool.hant.ts'), out, 'utf8')
  count++
  console.log('✓ domain/lines-pool.hant.ts')
}

// ② 兜底短句
{
  const src = fs.readFileSync(path.join(ROOT, 'domain/lines.ts'), 'utf8')
  const b = convBlock(blockOf(src, 'export const FALLBACK')).replace('export const FALLBACK', 'export const FALLBACK_HANT')
  fs.writeFileSync(path.join(ROOT, 'domain/lines-fallback.hant.ts'),
`import type { Pool } from './lines'

/**
 * ⚠️ 自动生成。原文在 lines.ts 的 FALLBACK，只复制数据，逻辑共用。
 */
${b}`, 'utf8')
  count++
  console.log('✓ domain/lines-fallback.hant.ts')
}

// ③ 群聊接话
{
  const src = fs.readFileSync(path.join(ROOT, 'domain/group-dynamics.ts'), 'utf8')
  const gl = convBlock(blockOf(src, 'export const GROUP_LINES')).replace('GROUP_LINES', 'GROUP_LINES_HANT')
  const ct = convBlock(blockOf(src, 'export const CHIME_TOPIC')).replace('CHIME_TOPIC', 'CHIME_TOPIC_HANT')
  fs.writeFileSync(path.join(ROOT, 'domain/group-dynamics.hant.ts'),
`import type { Scene } from './group-dynamics'

/**
 * ⚠️ 自动生成。原文在 group-dynamics.ts，只复制数据。
 */
${gl}
${ct}`, 'utf8')
  count++
  console.log('✓ domain/group-dynamics.hant.ts')
}

// ④ 主动发言
{
  const src = fs.readFileSync(path.join(ROOT, 'services/presence.ts'), 'utf8')
  const b = convBlock(blockOf(src, 'export const PROACTIVE')).replace('export const PROACTIVE', 'export const PROACTIVE_HANT')
  fs.writeFileSync(path.join(ROOT, 'services/presence-proactive.hant.ts'),
`import type { ProactiveKind } from './presence'

/**
 * ⚠️ 自动生成。原文在 presence.ts 的 PROACTIVE。
 */
${b}`, 'utf8')
  count++
  console.log('✓ services/presence-proactive.hant.ts')
}

console.log(`\n共生成 ${count} 个文件。改完台词记得重跑本脚本，否则繁体版是旧的。`)
