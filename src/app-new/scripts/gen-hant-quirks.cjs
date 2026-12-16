/**
 * quirks（猫的个体癖好 + 癖好台词）→ 繁体数据
 *
 * 走"构建时预生成"：癖好文本同时是 localStorage 里的缓存键，
 * 运行时不改键、只改展示，切语言不会丢已生成的癖好组合。
 *
 * 产物：src/services/quirks.hant.ts
 *   QUIRK_TEXT_HANT  简体原文 → 繁体（按 text 查表，不改存储格式）
 *   QUIRK_TPL_HANT / QUIRK_REPLY_HANT  8 个人格各自的癖好台词
 */
const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')
const OpenCC = require('E:/workbuddyy/_tools/l10n/node_modules/opencc-js')
const conv = OpenCC.Converter({ from: 'cn', to: 'twp' })

const FIX = [
  ['貓糧', '貓糧'],
  ['罐頭', '罐頭'],
  ['紙箱', '紙箱'],
  ['吸塵器', '吸塵器'],
  ['雷射筆', '雷射筆'],
  ['本宮', '本宮'],
  ['喂', '餵'],
  ['溼', '濕'],
]

const tr = (s) => {
  let o = conv(s)
  for (const [a, b] of FIX) if (a !== b) o = o.split(a).join(b)
  return o
}

const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'src/services/quirks.ts')
const OUT = path.join(ROOT, 'src/services/quirks.hant.ts')
const BUNDLE = path.join(ROOT, '.tmp-quirks.cjs')

esbuild.buildSync({ entryPoints: [SRC], bundle: true, platform: 'node', format: 'cjs', outfile: BUNDLE })
const mod = require(BUNDLE)

const q = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"

const mapLines = mod.QUIRK_POOL.map(x => `  ${q(x.text)}: ${q(tr(x.text))},`).join('\n')
const tplLines = Object.entries(mod.QUIRK_TPL).map(([k, arr]) =>
  `  ${k}: [${arr.map(x => q(tr(x))).join(', ')}],`).join('\n')
const repLines = Object.entries(mod.QUIRK_REPLY).map(([k, arr]) =>
  `  ${k}: [${arr.map(x => q(tr(x))).join(', ')}],`).join('\n')

const src = `/**
 * ⚠️ 自动生成，别手改。原文在 services/quirks.ts，改完跑：
 *    node scripts/gen-hant-quirks.cjs
 *
 * 表是按「简体原文」做键：癖好文本同时是 localStorage 的缓存值，
 * 换键会导致用户已生成的癖好组合失效。所以运行时只换展示、不动键。
 */
export const QUIRK_TEXT_HANT: Record<string, string> = {
${mapLines}
}

/** 癖好台词（{q} 癖好 / {k} 用户提到的东西） */
export const QUIRK_TPL_HANT: Record<string, string[]> = {
${tplLines}
}

export const QUIRK_REPLY_HANT: Record<string, string[]> = {
${repLines}
}
`
fs.writeFileSync(OUT, src, 'utf8')
fs.unlinkSync(BUNDLE)
console.log('wrote', path.relative(ROOT, OUT), src.length, 'chars,', mod.QUIRK_POOL.length, 'quirks')
