/**
 * gen-legal-site.mjs —— 把 App 内的法务文本生成为「可发布」的静态页
 *
 * 为什么用生成而不是手写 HTML：
 *   法务文本的真源在 src/content/legal.ts，App 内那份和商店要的那份
 *   必须是同一段话。手抄一份 HTML，改条款时必然漏改，最后两边不一致 —— 
 *   审核方看到的和你 App 里显示的可以完全不同，这是合规事故。
 *
 * 用法：
 *   1) 编辑 app-new/legal-site.config.json 填主体信息（运营者 / 邮箱 / 管辖地）
 *   2) node scripts/gen-legal-site.mjs
 *   3) 产物：E:\workbuddyy\猫语手记_打包_1206\隐私政策站点\index.html
 *
 * 占位符没填满时，页面顶部会有一条红色提示条，且 console 会警告 —— 
 * 避免"忘了填就发布"。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import esbuild from 'esbuild'

// 这个文件是 ESM（.mjs），但要把 TS 编译成 CJS 再读进来，所以借一个 require
const require_ = createRequire(import.meta.url)

// Windows 下 import.meta.url 是 file:///D:/... 且带 %20 转义，
// 直接切字符串会把 "AI maomijiang" 变成 "AI%20maomijiang"（踩过）。
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = process.env.LEGAL_OUT || 'E:/workbuddyy/猫语手记_打包_1206/隐私政策站点'
const CONFIG = path.join(ROOT, 'legal-site.config.json')

const load = (entry) => {
  const tmp = path.join(ROOT, '.tmp-legal.cjs')
  esbuild.buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', outfile: tmp })
  delete require_.cache[require_.resolve(tmp)]
  const mod = require_(tmp)
  fs.unlinkSync(tmp)
  return mod
}

const cfgRaw = fs.existsSync(CONFIG) ? JSON.parse(fs.readFileSync(CONFIG, 'utf8')) : {}
const cfg = {
  operatorName: String(cfgRaw.operatorName || '').trim(),
  contactEmail: String(cfgRaw.contactEmail || '').trim(),
  jurisdiction: String(cfgRaw.jurisdiction || '').trim(),
  siteName: String(cfgRaw.siteName || '猫语手记').trim(),
  updatedAt: String(cfgRaw.updatedAt || new Date().toISOString().slice(0, 10)),
}

/**
 * 按关键词替换占位符。不做"第 N 个占位符"这种序号匹配 —— 
 * 文案一改序号就错位，宁可认关键词。
 */
function fillDoc(doc) {
  let left = 0
  const fillText = (s) => String(s).replace(/〔[^〕]*〕/g, (m) => {
    const k = m.slice(1, -1)
    if (/名称|名稱/.test(k) && cfg.operatorName) return cfg.operatorName
    if (/邮箱|信箱/.test(k) && cfg.contactEmail) return cfg.contactEmail
    if (/所在地|管辖|管轄/.test(k) && cfg.jurisdiction) return cfg.jurisdiction
    left += 1
    return m
  })
  const sections = (doc.sections || []).map(sec => ({
    h: fillText(sec.h),
    p: (sec.p || []).map(fillText),
    list: (sec.list || []).map(fillText),
  }))
  return { ...doc, title: fillText(doc.title), sections, left }
}

const hans = load(path.join(ROOT, 'src/content/legal.ts'))
const hant = load(path.join(ROOT, 'src/content/legal.hant.ts'))

const docs = {
  'zh-Hans': { privacy: fillDoc(hans.PRIVACY), terms: fillDoc(hans.TERMS) },
  'zh-Hant': { privacy: fillDoc(hant.PRIVACY), terms: fillDoc(hant.TERMS) },
}
const missing = docs['zh-Hans'].privacy.left + docs['zh-Hans'].terms.left

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function renderDoc(doc, id) {
  const body = doc.sections.map(sec => {
    const ps = sec.p.map(p => `<p>${esc(p)}</p>`).join('\n      ')
    const list = sec.list.length ? `\n      <ul>${sec.list.map(li => `<li>${esc(li)}</li>`).join('')}</ul>` : ''
    return `<section class="sec">\n      <h3>${esc(sec.h)}</h3>\n      ${ps}${list}\n    </section>`
  }).join('\n    ')
  return `<article id="${id}" class="doc">
    <header class="doc-head">
      <p class="kicker">${esc(doc.en)}</p>
      <h2>${esc(doc.title)}</h2>
      <p class="meta">${esc(doc.version)} · ${esc(doc.effective)}</p>
    </header>
    ${body}
  </article>`
}

const nav = (lang) => {
  // 锚点必须带语言后缀：两种语言同屏存在，纯 #privacy 会撞 id 且跳错版本
  const suffix = lang === 'zh-Hant' ? 'hant' : 'hans'
  const p = docs[lang].privacy.title
  const t = docs[lang].terms.title
  return `<nav class="toc"><a href="#privacy-${suffix}">${esc(p)}</a><span>·</span><a href="#terms-${suffix}">${esc(t)}</a></nav>`
}

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(cfg.siteName)} · 隐私政策 / 用户协议</title>
<meta name="description" content="${esc(cfg.siteName)} 的隐私政策与用户协议：本产品不采集、不上传个人信息。" />
<style>
:root{--paper:#f7f4ee;--ink:#211e1a;--muted:#6b625a;--line:#e0d8cc;--rust:#a9502f;--warn:#b3261e;--warn-bg:#fdeceb}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.75 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:720px;margin:0 auto;padding:56px 24px 96px}
.top{display:flex;align-items:baseline;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:28px}
.brand{font:500 20px/1.3 Georgia,"Songti SC",serif;letter-spacing:.5px}
.switch{display:flex;gap:6px}
.switch button{border:1px solid var(--line);background:transparent;color:var(--muted);font:13px/1 inherit;padding:8px 12px;border-radius:999px;cursor:pointer}
.switch button.on{border-color:var(--rust);color:var(--rust)}
.banner{background:var(--warn-bg);border:1px solid var(--warn);color:var(--warn);border-radius:10px;padding:12px 14px;font-size:14px;margin-bottom:24px}
.toc{display:flex;gap:10px;align-items:center;font-size:14px;color:var(--muted);margin-bottom:36px}
.toc a{color:var(--rust);text-decoration:none}
.doc{margin-bottom:64px}
.doc-head{border-bottom:1px solid var(--line);padding-bottom:14px;margin-bottom:26px}
.kicker{margin:0;font:12px/1 ui-monospace,Menlo,monospace;letter-spacing:2px;color:var(--rust);text-transform:uppercase}
.doc-head h2{margin:10px 0 6px;font:500 26px/1.3 Georgia,"Songti SC",serif}
.meta{margin:0;font-size:13px;color:var(--muted)}
.sec{margin:0 0 26px}
.sec h3{margin:0 0 10px;font:500 17px/1.5 inherit}
.sec p{margin:0 0 10px}
.sec ul{margin:8px 0 0;padding-left:20px}
.sec li{margin:4px 0}
footer{border-top:1px solid var(--line);padding-top:18px;font-size:13px;color:var(--muted)}
[data-lang]{display:none}
[data-lang].on{display:block}
@media (prefers-color-scheme:dark){
  :root{--paper:#1b1917;--ink:#f2ede6;--muted:#a79e94;--line:#3a3530;--warn-bg:#3a1a17;--rust:#d98a63}
}
@media print{
  .switch,.toc{display:none}
  body{background:#fff;color:#000}
  .wrap{max-width:none;padding:0}
  [data-lang]{display:none!important}
  .print-both [data-lang]{display:block!important}
}
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <p class="brand">${esc(cfg.siteName)}</p>
    <div class="switch">
      <button type="button" data-set="zh-Hans" class="on">简体</button>
      <button type="button" data-set="zh-Hant">繁體</button>
    </div>
  </div>
  ${missing ? `<div class="banner">⚠ 还有 ${missing} 处主体信息（运营者名称 / 联系邮箱 / 所在地）没有填，此页面暂不可对外发布。填完 <code>legal-site.config.json</code> 重新生成即可。</div>` : ''}
  <div data-lang="zh-Hans" class="on">
    ${nav('zh-Hans')}
    ${renderDoc(docs['zh-Hans'].privacy, 'privacy-hans')}
    ${renderDoc(docs['zh-Hans'].terms, 'terms-hans')}
  </div>
  <div data-lang="zh-Hant">
    ${nav('zh-Hant')}
    ${renderDoc(docs['zh-Hant'].privacy, 'privacy-hant')}
    ${renderDoc(docs['zh-Hant'].terms, 'terms-hant')}
  </div>
  <footer>
    <p>最后更新：${esc(cfg.updatedAt)}${cfg.contactEmail ? ' · 联系：' + esc(cfg.contactEmail) : ''}</p>
    <p>本页内容由 App 内的法务文本直接生成，与 App 内显示完全一致。</p>
  </footer>
</div>
<script>
(function(){
  var cur = 'zh-Hans';
  try { cur = localStorage.getItem('legal-lang') || 'zh-Hans' } catch(e){}
  // ?lang=zh-Hant 方便给审核方/客服发指定语言版本的链接
  var m = /[?&]lang=(zh-Hant|zh-Hans)/.exec(location.search);
  if (m) cur = m[1];
  function apply(lang){
    cur = lang;
    document.querySelectorAll('[data-lang]').forEach(function(el){
      el.classList.toggle('on', el.getAttribute('data-lang') === lang);
    });
    document.querySelectorAll('.switch button').forEach(function(b){
      b.classList.toggle('on', b.getAttribute('data-set') === lang);
    });
    document.documentElement.lang = lang === 'zh-Hant' ? 'zh-Hant' : 'zh-CN';
    try { localStorage.setItem('legal-lang', lang) } catch(e){}
  }
  document.querySelectorAll('.switch button').forEach(function(b){
    b.addEventListener('click', function(){ apply(b.getAttribute('data-set')) });
  });
  apply(cur);
})();
</script>
</body>
</html>
`

fs.mkdirSync(OUT_DIR, { recursive: true })
const outFile = path.join(OUT_DIR, 'index.html')
fs.writeFileSync(outFile, html, 'utf8')
console.log('wrote', outFile, (Buffer.byteLength(html) / 1024).toFixed(1) + 'KB')
if (missing) console.warn(`⚠ 仍有 ${missing} 处占位符未填（运营者名称 / 邮箱 / 所在地），页面顶部会显示警告条`)
else console.log('✅ 主体信息已填满，可直接发布')
