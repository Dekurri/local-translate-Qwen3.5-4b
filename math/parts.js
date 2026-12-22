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
const FORMULA = /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)|\$(?=\S)([^$\n]*?[\\_^=][^$\n]*?|[A-Za-z])(?<=\S)\$|((?<![\w\\])\\?[A-Za-zα-ωΑ-Ω]{1,12}(?:[_^]\{(?:[^{}]|\{[^{}]*\})*\})+)/g;

function toParts(text, done = true) {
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
