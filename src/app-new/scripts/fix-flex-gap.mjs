// 旧 WebView（Android 10 及更早自带 Chrome 74 / iOS < 14.5）不支持 flex 容器的 gap，
// 导致「PRESCRIPTION医嘱卡片」「DAILY今天怎么样」这类眉标+标题+副标题零间距粘连（实机已复现）。
// 构建后把所有 gap 声明改写成等价的子项 margin，现代浏览器与旧 WebView 表现一致。
// 幂等：只会处理还带 gap 声明的规则，重复执行无副作用。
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

let files = 0, rules = 0, emitted = 0;
for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.css'))) {
  const fp = path.join(dir, f);
  const css = fs.readFileSync(fp, 'utf8');
  if (!/\bgap\s*:/.test(css) && !/(row|column)-gap\s*:/.test(css)) continue;
  const root = postcss.parse(css);
  let changed = false;
  root.walkRules(rule => {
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
       非最后一个子项会比其它项矮 8px（日程「记医嘱/记观察」两枚药丸不等高，用户实测）。 */
    const needRow = /wrap/.test(wrap) || isColumn;
    const decls = [];
    if (!isColumn && !isZero(gCol)) decls.push(['margin-right', gCol]);
    if (needRow && !isZero(gRow)) decls.push(['margin-bottom', gRow]);
    // 无论值是否为零，都把 gap 去掉（避免残留声明误导后人）
    rule.walkDecls(d => {
      if (d.prop === 'gap' || d.prop === 'row-gap' || d.prop === 'column-gap') d.remove();
    });
    changed = true;
    rules++;
    if (!decls.length) return;
    const sels = splitSelectors(rule.selector);
    // 插在规则之后（同优先级的后续规则可覆盖）；同一规则的多条同时插入保持顺序
    let anchor = rule;
    for (const s of sels) {
      if (s === '*') continue;
      const nr = postcss.rule({ selector: `${s} > *:not(:last-child)` });
      for (const [prop, value] of decls) nr.append(postcss.decl({ prop, value }));
      anchor.parent.insertAfter(anchor, nr);
      anchor = nr;
      emitted++;
    }
  });
  if (changed) {
    fs.writeFileSync(fp, root.toString(), 'utf8');
    files++;
  }
}
console.log(`[fix-flex-gap] ${files} css files, ${rules} gap rules rewritten, ${emitted} fallback rules emitted`);
