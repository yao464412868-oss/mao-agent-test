import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
const require = createRequire('D:/AI maomijiang/app-new/package.json')
const OpenCC = require('E:/workbuddyy/_tools/l10n/node_modules/opencc-js')
const conv = OpenCC.Converter({ from: 'cn', to: 'twp' })

const SRC = 'src/content'
const fix = (s) => {
  // 顺序有意义：先保护专有名词，再做通用词替换
  const M = [
    // 法律名称是专有名词，保留「個人信息保護法」写法
    ['個人資訊保護法', '個人信息保護法'],
    ['伺服器賬號體系', '伺服器帳號機制'],
    ['賬號', '帳號'], ['賬', '帳'],
    ['隱私政策', '隱私權政策'],
    ['使用者協議', '使用者條款'],
    ['聯繫方式', '聯絡方式'], ['聯繫', '聯絡'],
    ['郵箱', '信箱'],
    ['意見信箱', '意見信箱'],
    // 台湾用词
    ['運營', '營運'], ['運營者', '營運者'],
    ['這臺', '這台'],
    ['雲端', '雲端'], ['云端', '雲端'],
    ['個人資訊', '個人資料'],
    ['身份證', '身分證'],
    ['週歲', '歲'],
    ['採集', '蒐集'],
    ['獲取', '取得'],
    ['識別', '辨識'],
    ['許可權', '權限'],
    ['投訴', '申訴'],
    ['答覆', '回覆'],
    ['釋出', '發布'],
    ['後臺', '後台'],
    ['崩潰', '當機'],
    ['非獨佔', '非專屬'],
    ['程式碼', '程式碼'],
    ['視頻', '影片'],
    ['文件', '檔案'],
    ['目錄', '目錄'],
  ]
  for (const [a, b] of M) if (a !== b) s = s.split(a).join(b)
  return s
}
/* 专有名词：组件名、版权方、许可名一律原样保留（"面壁智能"不能被转成"面壁智慧"） */
const VERBATIM = new Set(['name', 'holder', 'license', 'version', 'en', 'effective'])
const tr = (v, key) => {
  if (typeof v === 'string') return VERBATIM.has(key) ? v : fix(conv(v))
  if (Array.isArray(v)) return v.map(x => tr(x, key))
  if (v && typeof v === 'object') {
    const o = {}
    for (const k of Object.keys(v)) o[k] = tr(v[k], k)
    return o
  }
  return v
}
const q = (s) => "'" + s.replace(/\\/g,'\\\\').replace(/'/g,"\\'") + "'"
const ser = (v, ind=0) => {
  const pad = '  '.repeat(ind+1), pad0='  '.repeat(ind)
  if (typeof v === 'string') return q(v)
  if (typeof v === 'number') return String(v)
  if (Array.isArray(v)) {
    if (!v.length) return '[]'
    return '[\n' + v.map(x=>pad+ser(x,ind+1)).join(',\n') + '\n' + pad0 + ']'
  }
  if (v && typeof v === 'object') {
    const ks=Object.keys(v); if(!ks.length) return '{}'
    const kk = (k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : "'" + k + "'")
    return '{\n' + ks.map(k=>pad+kk(k)+': '+ser(v[k],ind+1)).join(',\n') + '\n' + pad0 + '}'
  }
  return String(v)
}

async function load(file) {
  const out = 'D:/AI maomijiang/app-new/.tmp-bundle.cjs'
  require('esbuild').buildSync({ entryPoints: [file], bundle: true, platform: 'node', format: 'cjs', outfile: out })
  delete require.cache[require.resolve(out)]
  return require(out)
}

const gen = async (name, header, imports, exportsList) => {
  const mod = await load(path.join(SRC, name + '.ts'))
  let src = header
  for (const [exportName, typeName] of exportsList) {
    const val = tr(mod[exportName], '')
    src += `\nexport const ${exportName}: ${typeName} = ${ser(val)}\n`
  }
  fs.writeFileSync(path.join(SRC, name + '.hant.ts'), src, 'utf8')
  console.log('wrote', name + '.hant.ts', src.length)
}

await gen('legal', `/**
 * 法律文本 · 繁體中文（台灣用語）
 *
 * 由 gen-hant-content.cjs 從 legal.ts 機轉（OpenCC twp）＋ 人工校訂詞義產生。
 * 主體資訊〔〕仍待填寫；改簡體原文時要重新生成並複查。
 */
import type { LegalDoc } from './legal'
`, null, [['PRIVACY','LegalDoc'],['TERMS','LegalDoc']])

await gen('licenses', `/**
 * 第三方組件與授權清單 · 繁體中文（台灣用語）
 *
 * 由 gen-hant-content.cjs 從 licenses.ts 機轉 ＋ 人工校訂產生。
 * 組件名、授權名、著作權人為專有名詞，不做轉換。
 */
import type { LicenseEntry } from './licenses'
`, null, [['MODEL_ENTRIES','LicenseEntry[]'],['LIB_ENTRIES','LicenseEntry[]'],['LICENSE_ABSTRACT',"Record<'Apache-2.0' | 'MIT', string[]>"]])
