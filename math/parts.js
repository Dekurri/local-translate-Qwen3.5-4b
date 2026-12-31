// 把译文拆成“文字”和“公式”，公式转成浏览器能直接画的结构（MathML）
const TAGS = /^(math|semantics|mrow|mi|mn|mo|ms|mtext|mspace|msup|msub|msubsup|mfrac|msqrt|mroot|mover|munder|munderover|mmultiscripts|mprescripts|none|mtable|mtr|mtd|mpadded|mphantom|menclose|mstyle|merror)$/;
const known = new Map();

function toTree(node) {
  if (node.text !== undefined) return node.text;
  const kids = (node.children || []).flatMap((c) => { const t = toTree(c); return Array.isArray(t) && t[0] === "" ? t[2] : [t]; });
  if (!node.type) return ["", {}, kids];
  if (!TAGS.test(node.type)) return ["mrow", {}, kids];
  const attrs = {};
  for (const [k, v] of Object.entries(node.attributes || {})) if (!/^(on|href|src|style|class|id)/i.test(k)) attrs[k] = String(v);
  return [node.type, attrs, kids];
}

function math(tex) {
  if (known.has(tex)) return known.get(tex);
  let tree = null;
  try { tree = toTree(temml.__renderToMathMLTree(tex, { throwOnError: true, trust: false })); } catch { /* 写错的公式就原样显示 */ }
  if (tree && JSON.stringify(tree).includes('"merror"')) tree = null;
  if (known.size > 500) known.clear();
  known.set(tex, tree);
  return tree;
}

// 依次认：\[…\]  $$…$$  \(…\)  $…$（要像公式，免得把价钱当公式）  没包起来的 h_{t-1}
const FORMULA = /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)|\$(?=\S)([^$\n]*?[\\_^=][^$\n]*?|[A-Za-z])(?<=\S)\$|((?<![\w\\])\\?(?:[A-Za-z\u0370-\u03ff]{1,12}|\d+)(?:[_^]\{(?:[^{}]|\{[^{}]*\})*\})+)/g;

// 模型自己写成 | 甲 | 乙 | 的表格，拆成一格一格，好画出来
const RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;
function toTable(text, done) {
  const lines = text.split("\n"), rule = lines.findIndex((l, n) => n > 0 && RULE.test(l) && lines[n - 1].includes("|"));
  if (rule < 0) return null;
  const cells = (l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").replace(/\*\*|<br\s*\/?>/g, " ").trim());
  const cols = cells(lines[rule]).length, top = cells(lines[rule - 1]);
  const extra = top.splice(0, Math.max(0, top.length - cols)).join(" "); // 表头前面粘着表格标题
  let end = rule + 1;
  while (end < lines.length && lines[end].includes("|")) end++;
  const rows = [top, ...lines.slice(rule + 1, end).map(cells)].map((r) => r.slice(0, cols).map((t, at) => ({ at, span: 1, text: t, parts: toParts(t, done) })));
  return { before: [...lines.slice(0, rule - 1), extra].join("\n").trim(), table: { rows, cols, head: 1 }, after: lines.slice(end).join("\n").trim() };
}

function toParts(text, done = true) {
  const t = toTable(text, done);
  if (t) return [...(t.before ? toParts(t.before, done) : []), { table: t.table }, ...(t.after ? toParts(t.after, done) : [])];
  // 模型偶尔一边用英文引号、一边用中文引号，配成一对
  text = text.replace(/"([^"“”\n]{1,80})”/g, "“$1”").replace(/“([^"“”\n]{1,80})"/g, "“$1”");
  // 还没写完的公式先不显示，免得闪
  if (!done) text = text.replace(/(\\\((?:(?!\\\))[\s\S])*|\\\[(?:(?!\\\])[\s\S])*|\\)$/, "");
  const parts = [];
  const push = (t) => { if (t) typeof parts.at(-1) === "string" ? parts.push(parts.pop() + t) : parts.push(t); };
  let last = 0;
  for (const m of text.matchAll(FORMULA)) {
    push(text.slice(last, m.index));
    last = m.index + m[0].length;
    const tex = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]).trim();
    const tree = math(tex);
    if (tree) parts.push({ math: tree });
    else push(m[5] ? m[0] : tex);
  }
  push(text.slice(last));
  return parts;
}
