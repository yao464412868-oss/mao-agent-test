// 旧 WebView（Android 10 及更早自带 Chrome 74 / iOS < 14.5）不支持 flex 容器的 gap，
// 导致「PRESCRIPTION医嘱卡片」「DAILY今天怎么样」这类眉标+标题+副标题零间距粘连（实机已复现）。
//
// 2026-12-20 改法：
//   现代内核（Chrome 84+ / iOS 14.5+）直接保留原生 gap —— 原生 gap 不会像 margin 模拟那样
//   影响 align-items:stretch / center：此前在换行容器里给「非最后一项」加 margin-bottom，
//   最后一枚胶囊会比同排其它胶囊高 8px、居中的一行非末项整体上移半个间距（用户截图实测）。
//   旧内核才用 margin 模拟：JS 里检测到旧 WebView 时给 <html> 加 .legacy-flexgap，
//   这里只生成带该前缀的回退规则，现代内核永远不命中。
// 幂等：重复执行不会重复插入回退规则。
import postcss from 'postcss';
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] || 'dist/build/h5/assets';

// 这些选择器自身没写 flex-direction，但基础规则定为 column（只在 media 里覆盖 gap）
const COLUMN_SELECTORS = [/\.composer(\[|$|\.|\s)/, /\.think\.wake(\[|$|\.|\s)/];

// 顶层逗号切分（忽略括号内的逗号）
function splitSelectors(sel) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map(s => s.trim()).filter(Boolean);
}

const isZero = v => !v || /^[+-]?0(\.0+)?(px|rem|em|%|rpx|vw|vh)?$/.test(v.trim());
const PREFIX = '.legacy-flexgap';

let files = 0, rules = 0, emitted = 0, skipped = 0;
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.css'))) {
  const fp = path.join(dir, f);
  const css = fs.readFileSync(fp, 'utf8');
  if (!/\bgap\s*:/.test(css) && !/(row|column)-gap\s*:/.test(css)) continue;
  const root = postcss.parse(css);
  // 先清掉上一次构建遗留的回退规则，避免脚本重复运行叠加
  root.walkRules(r => { if (r.selector.includes(PREFIX)) r.remove(); });
  let changed = false;
  root.walkRules(rule => {
    if (rule.selector.includes(PREFIX)) return;
    const p = rule.parent;
    if (p && p.type === 'atrule' && /keyframes$/i.test(p.name)) return;
    let gap = null, row = null, col = null, dirv = '', has = false;
    rule.walkDecls(d => {
      if (d.prop === 'gap') { gap = d.value.trim(); has = true; }
      else if (d.prop === 'row-gap') { row = d.value.trim(); has = true; }
      else if (d.prop === 'column-gap') { col = d.value.trim(); has = true; }
      else if (d.prop === 'flex-direction' || d.prop === 'flex-flow') { dirv = d.value; }
    });
    if (!has) return;
    let gRow = '', gCol = '';
    if (gap) {
      const parts = gap.split(/\s+/);
      gRow = parts[0];
      gCol = parts[1] || parts[0];
    }
    if (row !== null) gRow = row;
    if (col !== null) gCol = col;
    const isColumn = /column/.test(dirv) || COLUMN_SELECTORS.some(re => re.test(rule.selector));
    let wrap = '';
    rule.walkDecls(d => { if (d.prop === 'flex-wrap' || d.prop === 'flex-flow') wrap = d.value; });
    /* 横向不换行的行：row-gap 永远不生效，绝不能补 margin-bottom —— 否则 align-items:stretch 下
       非最后一个子项会比其它项矮（日程胶囊/按钮不等高）。注意 'nowrap' 里也含 'wrap' 子串，
       必须按独立单词判断，不能写 /wrap/.test(wrap)。 */
    const wraps = /(^|\s)wrap(\s|$)/.test(wrap);
    const needRow = wraps || isColumn;
    const decls = [];
    if (!isColumn && !isZero(gCol)) decls.push(['margin-right', gCol]);
    if (needRow && !isZero(gRow)) decls.push(['margin-bottom', gRow]);
    // 保留原生 gap 给现代内核；不再删除
    changed = true;
    rules++;
    if (!decls.length) return;
    const sels = splitSelectors(rule.selector);
    let anchor = rule;
    for (const s of sels) {
      if (s === '*') continue;
      // 同一规则的多条都插在规则后，保持原有顺序
      const legacySel = `${PREFIX} ${s} > *:not(:last-child)`;
      if (root.some(r => r.type === 'rule' && r.selector === legacySel)) { skipped++; continue; }
      const nr = postcss.rule({ selector: legacySel });
      for (const [prop, value] of decls) nr.append(postcss.decl({ prop, value }));
      anchor.parent.insertAfter(anchor, nr);
      anchor = nr;
      emitted++;
    }
  });
  // 即使没有新增，只要清掉了历史遗留也要写回（changed 或内容变化）
  const outCss = root.toString();
  if (outCss !== css) {
    fs.writeFileSync(fp, outCss, 'utf8');
    files++;
  }
}
console.log(`[fix-flex-gap] ${files} css files, ${rules} gap rules kept, ${emitted} legacy fallbacks emitted${skipped ? ', ' + skipped + ' skipped' : ''}`);
