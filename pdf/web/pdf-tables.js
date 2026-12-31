// 按字的位置认出 PDF 里的表格，分好行和列。认不准就不认，当普通文字翻。
(() => {
  const LABEL = /^([•◦‣▪–-]|\(?\w{1,3}[.)]|\[\d+\]|\d+(\.\d+)*\.?)$/; // 列表、参考文献、章节前面的记号
  const NUMBER = /^[(<>~≈±+\-−–$€£¥]*\d[\d.,:/×·^{}+\-−–±()\s]*[%‰KMBx×)*†‡]*$/u;
  const CAPTION = /^(table|figure|fig\.?|表|图|圖)\s*[A-Z]?\d+\s*[:.：。]/i;
  const words = (t) => (t.match(/\p{L}{2,}/gu) || []).length;
  const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.x, b.x) > 0.5;

  // 一行里离得远的字，分成一格一格
  function split(line, join) {
    const cells = [];
    for (const i of [...line.items].sort((a, b) => a.x - b.x)) {
      const last = cells.at(-1);
      if (last && i.x - last.right < line.size * 0.7) { last.items.push(i); last.right = Math.max(last.right, i.x + i.w); }
      else cells.push({ items: [i], x: i.x, right: i.x + i.w });
    }
    for (const c of cells) c.text = stack(c.items, line.size).map(join).join(" ");
    return cells;
  }

  // 一格里上下叠着两行字的（表头常这样），从上往下分开；上下标跟着离得近的那行
  function stack(items, size) {
    const mid = (i) => i.y + i.h / 2, rows = [];
    for (const i of items.filter((i) => i.size > size * 0.85).sort((a, b) => mid(a) - mid(b))) {
      const last = rows.at(-1);
      if (last && mid(i) - last.mid < size * 0.6) last.items.push(i);
      else rows.push({ mid: mid(i), items: [i] });
    }
    if (rows.length < 2) return [items];
    for (const i of items.filter((i) => i.size <= size * 0.85)) rows.reduce((a, b) => (Math.abs(b.mid - mid(i)) < Math.abs(a.mid - mid(i)) ? b : a)).items.push(i);
    return rows.map((r) => r.items);
  }

  // 从上到下排好，一样高的并成一行
  function order(rows) {
    const out = [];
    for (const { line, cells } of rows.sort((a, b) => a.line.y - b.line.y)) {
      const last = out.at(-1);
      if (last && line.y - last.line.y < line.size * 0.4) last.cells = [...last.cells, ...cells].sort((a, b) => a.x - b.x);
      else out.push({ line, cells });
    }
    return out;
  }

  // 一串行能不能摆成表格；能就给出每行每列的字
  function grid(rows) {
    const full = rows.filter((r) => r.cells.length > 1);
    if (full.length < 2) return null;
    // 横跨几列的格子（比如“BLEU”下面分两列），先不拿来分列
    for (const r of rows) for (const c of r.cells) c.wide = full.some((o) => o !== r && o.cells.filter((d) => meet(c, d)).length > 1);
    const cols = [];
    for (const c of full.flatMap((r) => r.cells).filter((c) => !c.wide).sort((a, b) => a.x - b.x)) {
      const last = cols.at(-1);
      if (last && c.x < last.right) last.right = Math.max(last.right, c.right);
      else cols.push({ x: c.x, right: c.right });
    }
    if (cols.length < 2) return null;
    const out = rows.map((r) => {
      const row = [];
      for (const c of r.cells) {
        const at = cols.map((k, n) => (meet(c, k) ? n : -1)).filter((n) => n >= 0);
        if (r.cells.length === 1 && at.length !== 1) return [{ at: 0, span: cols.length, text: c.text }]; // 单独一行的小标题，横跨整张表
        if (!at.length) return null;
        const apart = c.text.split(" "); // 列挨得很近时，几个数字会连成一串：个数正好对上就分开
        if (at.length > 1 && apart.length === at.length && apart.every((t) => NUMBER.test(t) || /^[-–—]$/.test(t))) { apart.forEach((text, n) => row.push({ at: at[n], span: 1, text })); continue; }
        const old = row.find((o) => at[0] >= o.at && at[0] < o.at + o.span);
        if (old) old.text += " " + c.text;
        else row.push({ at: at[0], span: at.at(-1) - at[0] + 1, text: c.text });
      }
      return row;
    });
    return out.includes(null) ? null : { rows: out, cols: cols.length };
  }

  // 一格里的字写成两行的，接回上一行
  function fold({ rows, cols }) {
    const out = [];
    for (const row of rows) {
      const up = out.at(-1), head = out.length === 1 && !up.some((c) => NUMBER.test(c.text));
      const over = (c) => up?.find((o) => o.at === c.at && o.span === 1 && c.span === 1);
      const rest = up && row[0].at > 0 && row.length <= cols * 0.6 && row.every(over) && (head || !row.some((c) => /\d/.test(c.text)));
      if (rest) for (const c of row) over(c).text += " " + c.text;
      else out.push(row);
    }
    return { rows: out, cols };
  }

  // 像不像表格。拿不准就算不像
  function sound({ rows, cols }) {
    const cells = rows.flat(), numbers = cells.filter((c) => NUMBER.test(c.text)).length;
    if (cols < 2 || rows.length < 2 || (rows.length < 3 && numbers < cells.length * 0.4)) return false;
    if (rows.filter((r) => r.length > 1).length < rows.length * 0.6) return false;
    // 列和列之间的空当，绝大多数行都要让开；正文里碰巧拉宽的几处空格做不到
    for (let n = 1; n < cols; n++) {
      const crossed = rows.filter((r) => r.some((c) => c.at < n && c.at + c.span > n)).length;
      if (crossed > (rows.length < 5 ? 1 : rows.length * 0.4) || (crossed && rows.length < 6 && !numbers)) return false;
    }
    const column = (n) => rows.flatMap((r) => r.filter((c) => c.at === n && c.span === 1)).map((c) => c.text);
    if (cols === 2 && [0, 1].some((n) => column(n).every((t) => LABEL.test(t)) && !column(1 - n).some((t) => NUMBER.test(t)))) return false; // 列表、章节标题、带编号的公式
    if (cells.some((c) => /[\uE000-\uF8FF]|^[[\](){}|\s]+$/.test(c.text))) return false; // 拆散的大括号
    if (cells.filter((c) => /[=∑∏∫√≤≥]/.test(c.text)).length > cells.length * 0.2) return false; // 公式
    return cells.filter((c) => words(c.text) > 7).length <= cells.length * 0.25; // 并排的两栏正文
  }

  // lines：已经排好的行。返回 [{ from, to, rows, cols, head }]
  globalThis.pdfTables = (lines, join) => {
    const found = [];
    const rows = lines.map((line) => ({ line, cells: split(line, join) }));
    const tag = (r) => r.cells.length === 1 && r.cells[0].text.length < 9; // “(A)”这种管着好几行的标记，会先冒出来，离得远
    const prose = (r) => CAPTION.test(r.cells[0].text) || (r.cells.length < 3 && r.cells.some((c) => words(c.text) > 5)); // 表格标题、正文，到这里就断开
    const near = (a, b) => !prose(b) && a.line.page === b.line.page && Math.abs(b.line.y - a.line.y) < a.line.size * (tag(b) ? 12 : 3.2);
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].cells.length < 2 || prose(rows[i])) continue;
      let to = i;
      for (let k = i + 1, last = rows[i]; k < rows.length && k <= to + 2 && near(last, rows[k]); k++) {
        if (!tag(rows[k])) last = rows[k];
        if (rows[k].cells.length > 1) to = k;
      }
      for (let end = to; end > i; end--) { // 尾巴上混进了正文，就少算几行再试
        if (rows[end].cells.length < 2) continue;
        const g = grid(order(rows.slice(i, end + 1))), t = g && fold(g);
        if (!t || !sound(t)) continue;
        const plain = (r) => !r.some((c) => NUMBER.test(c.text));
        const first = t.rows.findIndex((r, n) => !plain(r) || (n > 0 && r[0].span === t.cols));
        found.push({ from: i, to: end, ...t, head: first < 0 ? 1 : Math.min(first, 3) }); // 头几行没有数字的是表头
        i = end;
        break;
      }
    }
    return found;
  };
})();
