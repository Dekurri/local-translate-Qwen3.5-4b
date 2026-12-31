// 表格：把网页里选中的表格读成一行行格子；把格子画成表格
(() => {
  const NUMBER = /^[^\p{L}]*\d[^\p{L}]*(\p{L}{1,2})?$/u; // 88.3、-0.5%、2.3·10^{19}、100K
  const clean = (t) => t.replace(/\s+/g, " ").trim();

  // 真是数据表才读；拿表格来排版的网页不算
  function isData(t) {
    if (t.querySelector("table") || /^(presentation|none)$/.test(t.getAttribute("role") || "") || !t.checkVisibility()) return false;
    const rows = [...t.rows].filter((r) => r.cells.length > 1);
    return rows.length > 1 && rows.every((r) => [...r.cells].every((c) => c.textContent.length < 400));
  }

  // 只取选中的那部分字
  function part(node, range) {
    const r = document.createRange();
    r.selectNodeContents(node);
    const from = range.compareBoundaryPoints(Range.START_TO_START, r) > 0, to = range.compareBoundaryPoints(Range.END_TO_END, r) < 0;
    if (!from && !to) return node.nodeType === 3 ? node.data : node.innerText;
    if (from) r.setStart(range.startContainer, range.startOffset);
    if (to) r.setEnd(range.endContainer, range.endOffset);
    return r.toString();
  }

  function readOne(t, range) {
    const rows = [], busy = []; // busy：上面有竖着跨行的格子，这一列还要空几行
    let head = 0, top = true;
    for (const tr of t.rows) {
      const row = [], open = busy.some((n) => n > 0);
      let at = 0;
      for (const c of tr.cells) {
        while (busy[at] > 0) at++;
        const text = range.intersectsNode(c) ? clean(part(c, range)) : "", tall = Math.max(1, c.rowSpan);
        row.push({ at, span: c.colSpan, tall, text });
        for (let n = 0; n < c.colSpan; n++) busy[at + n] = tall;
        at += c.colSpan;
      }
      for (let n = 0; n < busy.length; n++) if (busy[n] > 0) busy[n]--;
      if (!range.intersectsNode(tr) || (!open && !row.some((c) => c.text))) continue; // 没选中的行只用来数跨行
      top &&= [...tr.cells].every((c) => c.tagName === "TH") || tr.parentElement.tagName === "THEAD";
      if (top) head++;
      rows.push(row);
    }
    return { type: "table", rows, head, cols: Math.max(0, ...rows.flat().map((c) => c.at + c.span)) };
  }

  // 选中的内容里有表格时，按顺序分成文字和表格；没有就返回空
  function read(range) {
    const root = range.commonAncestorContainer, el = root.nodeType === 1 ? root : root.parentElement;
    if (!el) return null;
    let list = [...el.querySelectorAll("table")].filter((t) => range.intersectsNode(t) && isData(t));
    const home = el.closest("table, td, th"); // 选区整个在一张表里，又不只是一格
    if (!list.length && home?.tagName === "TABLE" && isData(home)) list = [home];
    if (!list.length) return null;
    const out = [];
    let box = null;
    const holder = (n) => { let e = n.parentElement; while (e && /^(inline|contents)/.test(getComputedStyle(e).display)) e = e.parentElement; return e; };
    const walk = (n) => {
      if (!range.intersectsNode(n)) return;
      if (list.includes(n)) { out.push(readOne(n, range)); box = null; return; }
      if (n.nodeType === 3) {
        const text = part(n, range);
        if (!text.trim() && !box) return;
        const h = holder(n);
        if (h !== box) out.push({ type: "text", text: "" });
        box = h;
        out.at(-1).text += text;
      } else if (n.nodeType === 1 && !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(n.tagName) && n.checkVisibility()) {
        if (n.tagName === "BR" && box) out.at(-1).text += " ";
        for (const k of n.childNodes) walk(k);
      }
    };
    walk(list.includes(home) ? home : root);
    for (const b of out) if (b.type === "text") b.text = clean(b.text);
    const kept = out.filter((b) => (b.type === "text" ? b.text : b.rows.length > 1 && b.cols > 1));
    return kept.some((b) => b.type === "table") ? kept : null;
  }

  // rows 里每格：at 第几列，span 占几列，tall 占几行，text 原文；fill 往格子里放译文
  function draw({ rows, cols, head }, fill) {
    const numeric = Array.from({ length: cols }, (_, n) => {
      const own = rows.slice(head).flatMap((r) => r.filter((c) => c.at === n && c.span === 1 && c.text));
      return own.length > 0 && own.filter((c) => NUMBER.test(c.text)).length > own.length * 0.6;
    });
    const make = (tag, cls = "") => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
    const table = make("table"), busy = [];
    rows.forEach((row, n) => {
      const tr = make("tr", n < head ? "head" : "");
      for (let at = 0; at < cols;) {
        if (busy[at] > 0) { busy[at++]--; continue; }
        const c = row.find((c) => c.at === at), td = make(n < head ? "th" : "td");
        if (c) {
          fill(td, c);
          if (c.span > 1) { td.colSpan = c.span; td.className = "wide"; } else if (numeric[at]) td.className = "num";
          if (c.tall > 1) { td.rowSpan = Math.min(c.tall, rows.length - n); for (let k = 0; k < c.span; k++) busy[at + k] = c.tall; }
        }
        tr.append(td);
        for (let k = 0; k < (c?.span || 1); k++, at++) if (busy[at] > 0) busy[at]--;
      }
      table.append(tr);
    });
    const wrap = make("div", "t");
    wrap.append(table);
    return wrap;
  }

  const css = `
      .t{overflow-x:auto;margin:.3em 0 .7em}.t:last-child{margin-bottom:0}
      table{border-collapse:collapse;font-size:.95em;line-height:1.45;white-space:normal}
      th,td{padding:4px 12px 4px 0;text-align:left;vertical-align:top;overflow-wrap:break-word;border-bottom:1px solid rgba(128,128,128,.25)}
      th+th,td+td{padding-left:12px}
      th{font-weight:600}tr.head:has(+tr:not(.head))>th{border-bottom:2px solid rgba(128,128,128,.6)}
      tr:last-child>td{border-bottom:0}
      .num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.wide{text-align:center}
      .box:has(table){max-width:min(960px,calc(100vw - 16px))}`;

  globalThis.wordTables = { read, draw, css };
})();
