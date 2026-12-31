// PDF 里只有一个个散开的文字块，没有段落。这里按位置和字号把选中的内容还原成：标题、段落、单独成行的公式、表格（怎么认表格在 pdf-tables.js）。
(() => {
  const SYMBOL = /[=≤≥≈≠≡∈∑∏∫√×·→←∞∂∇⊕⊗±∼]|\(\d{1,3}[a-z]?\)\s*$/;
  const PROSE = /(?<![A-Za-z])[A-Z]?[a-z]+[,;:]?\s+[A-Z]?[a-z]{2,}(?![A-Za-z(])/g;
  const median = (a) => (a.length ? [...a].sort((p, q) => p - q)[a.length >> 1] : 0);
  const pairs = (t) => (t.match(PROSE) || []).length;

  // 一行里占地最宽的字号就是正文字号
  function measure(line, tallest) {
    const width = new Map();
    for (const i of line.items) width.set(i.size, (width.get(i.size) || 0) + i.w);
    line.size = tallest ? Math.max(...width.keys()) : [...width].sort((a, b) => b[1] - a[1])[0][0];
    const main = line.items.filter((i) => i.size > line.size * 0.9 && i.size < line.size * 1.1);
    line.y = median(main.map((i) => i.y));
    line.mid = median(main.map((i) => i.y + i.h / 2));
    line.x = Math.min(...line.items.map((i) => i.x));
    line.right = Math.max(...line.items.map((i) => i.x + i.w));
    line.top = Math.min(...line.items.map((i) => i.y));
    line.bottom = Math.max(...line.items.map((i) => i.y + i.h));
    line.raw = join(line, false);
  }

  // 拼成一行文字；比正文小、又偏上或偏下的字写成 ^{…} 或 _{…}，上下叠着的写成分数
  function join(line, scripts) {
    const sorted = [...line.items].sort((a, b) => a.x - b.x), size = line.size;
    const small = (i) => scripts && i.size < size * 0.85;
    const off = (i) => (i.y + i.h / 2 - line.mid) / size;
    let out = "", end = null;
    for (let k = 0; k < sorted.length;) {
      const i = sorted[k];
      const gap = end !== null && i.x - end > size * (i.space ? 0.08 : 0.2);
      if (!small(i)) {
        out += (gap ? " " : "") + i.str;
        end = Math.max(end ?? -Infinity, i.x + i.w);
        k++;
        continue;
      }
      const group = [];
      let right = i.x;
      while (k < sorted.length && small(sorted[k]) && sorted[k].x - right < size * 0.25) {
        right = Math.max(right, sorted[k].x + sorted[k].w);
        group.push(sorted[k++]);
      }
      end = Math.max(end ?? -Infinity, right);
      // 上标自己的下标（更小一号的字）跟着它紧挨着的那个字走
      const top = Math.max(...group.map((g) => g.size)), lead = group.filter((g) => g.size > top * 0.85);
      const kin = (g) => (lead.includes(g) ? g : lead.reduce((a, b) => (Math.abs(b.x + b.w - g.x) < Math.abs(a.x + a.w - g.x) ? b : a)));
      const up = group.filter((g) => off(kin(g)) < -0.15), rest = group.filter((g) => !up.includes(g));
      const down = rest.filter((g) => off(g) > 0.12), root = rest.find((g) => g.str.trim() === "√");
      const stacked = up.length && rest.length && (down.length || root) &&
        Math.min(...up.map((g) => g.x)) < Math.max(...rest.map((g) => g.x + g.w)) && Math.min(...rest.map((g) => g.x)) < Math.max(...up.map((g) => g.x + g.w));
      const attached = !gap && /[\p{L}\p{N})\]}|]$/u.test(out);
      if (stacked && !attached) out += (gap ? " " : "") + "(" + inner(up) + ")/(" + inner(rest) + ")";
      else if (!out || !(up.length || down.length) || (gap && !up.length)) out += (gap ? " " : "") + inner(group);
      else out += (rest.length ? "_{" + inner(rest) + "}" : "") + (up.length ? "^{" + inner(up) + "}" : "");
    }
    return out
      .replace(/([A-Za-z]{3,}[.,;:)]?)\^\{\s*[\d,*∗†‡§¶\s]+\}/g, "$1") // 脚注记号不用翻
      .replace(/(\d)\^\{(st|nd|rd|th)\}/g, "$1$2")
      .replace(/\s+/g, " ").trim();
  }

  // 几个字块单独拼成一句，带上下标
  const inner = (items) => { const l = { items }; measure(l, true); return join(l, true); };

  function toLines(items) {
    const lines = [];
    let space = false;
    // 浏览器给的文字框高度随字体变，统一换算成字号那么高
    items = items.map((i) => ({ ...i, y: i.y + (i.h - i.size) / 2, h: i.size }));
    for (const it of items) {
      if (!it.str.trim()) { space ||= it.str.length > 0; continue; }
      if (it.rot) continue;
      const i = { ...it, space };
      space = /\s$/.test(it.str);
      const mid = i.y + i.h / 2;
      let best = null;
      for (let k = lines.length - 1; k >= 0 && k >= lines.length - 6; k--) {
        const l = lines[k];
        if (l.page !== i.page || Math.abs(l.mid - mid) > 3 * l.size) break;
        const fits = mid > l.y - 0.4 * l.size && mid < l.y + 1.4 * l.size && i.x >= l.right - 0.5 * l.size;
        if (fits && (!best || Math.abs(l.mid - mid) < Math.abs(best.mid - mid))) best = l;
      }
      if (best) best.items.push(i);
      else lines.push(best = { page: i.page, items: [i] });
      measure(best);
    }
    // 行内分数、根号会掉出来自成一行，放回它所在的那行正文
    for (let k = 0; k < lines.length; k++) {
      const l = lines[k];
      if (pairs(l.raw) || l.raw.length > 25) continue;
      const home = [k - 1, k + 1, k - 2, k + 2, k - 3, k + 3].map((n) => lines[n]).find((h) => h && h.page === l.page && pairs(h.raw) &&
        l.mid > h.y - 0.45 * h.size && l.mid < h.y + 1.45 * h.size && l.x > h.x && l.right < h.right + 2 * h.size);
      if (!home) continue;
      home.items.push(...l.items);
      measure(home);
      lines.splice(k--, 1);
    }
    return lines;
  }

  function layout(items) {
    const lines = toLines(items);
    if (!lines.length) return [];
    // 换栏或换页时，下一行会跳到上面去
    let col = 0;
    lines.forEach((l, n) => {
      const p = lines[n - 1];
      if (p && (p.page !== l.page || l.mid < p.mid - 4 * l.size)) col++;
      l.col = col;
    });
    for (const t of pdfTables(lines, inner)) for (const l of lines.slice(t.from, t.to + 1)) l.table = t;
    for (let c = 0; c <= col; c++) {
      const own = lines.filter((l) => l.col === c && !l.table), prose = own.filter((l) => pairs(l.raw));
      const base = prose.length ? prose : own;
      if (!base.length) continue;
      const left = Math.min(...base.map((l) => l.x)), right = Math.max(...base.map((l) => l.right));
      const size = median(base.map((l) => l.size));
      const steps = base.slice(1).map((l, n) => l.y - base[n].y).filter((d) => d > 0.5 * size);
      const step = Math.min(median(steps) || 1.5 * size, 1.5 * size);
      for (const l of own) Object.assign(l, { left, colRight: right, body: size, step });
      // 单独成行的公式：缩进、有数学符号、没有连续的普通单词
      for (const l of own) {
        l.math = prose.length > 0 && SYMBOL.test(l.raw) && l.x > left + 1.5 * size &&
          pairs(l.raw) - (/^(where|and|with|if|for)\b/.test(l.raw) ? 1 : 0) <= 0;
      }
      for (let again = true; again;) { // 分子、分母、上下限跟着公式走
        again = false;
        own.forEach((l, n) => {
          if (l.math || pairs(l.raw) || l.raw.length > 60) return;
          for (const m of [own[n - 1], own[n + 1]]) {
            if (!m?.math || l.math) continue;
            const over = Math.min(l.bottom, m.bottom) - Math.max(l.top, m.top);
            if (over > 0.2 * l.size || (l.x > left + 1.5 * size && over > -0.5 * size)) l.math = again = true;
          }
        });
      }
    }

    const blocks = [];
    let cur = null;
    lines.forEach((l, n) => {
      const p = lines[n - 1];
      if (l.table) {
        if (l.table !== p?.table) blocks.push(cur = { type: "table", ...l.table });
        return;
      }
      if (l.math) {
        if (cur?.type !== "formula" || p.page !== l.page) blocks.push(cur = { type: "formula", page: l.page, lines: [] });
        cur.lines.push(l);
        return;
      }
      const numbered = /^(\d+(\.\d+)*|[A-Z](\.\d+)+)\.?\s+[A-Z]/.test(l.raw) && l.raw.length < 80;
      const big = l.size > l.body * 1.12;
      let fresh = cur?.type !== "text";
      if (!fresh) {
        const ended = /[.!?:。？！]["”’)\]]*$/.test(p.raw);
        if (p.col !== l.col) fresh = ended || big;
        else {
          fresh = l.y - p.y > l.step * 1.3 || Math.abs(l.size - p.size) > 0.1 * l.body ||
            /^([•◦‣▪–]|\(?\d{1,2}[.)])\s/.test(l.raw) ||
            (ended && l.x > l.left + 0.8 * l.size && p.x < l.left + 0.5 * l.size) ||
            (ended && p.right < l.colRight - 0.25 * (l.colRight - l.left));
        }
      }
      if (fresh) blocks.push(cur = { type: "text", lines: [] });
      cur.lines.push(l);
      cur.heading = cur.lines.length <= 2 && l.raw.length < 120 && !/[.,;]$/.test(l.raw) && (big || (numbered && cur.lines.length === 1));
    });

    return blocks.map((b) => {
      if (b.type === "table") return { type: "table", rows: b.rows, cols: b.cols, head: b.head };
      if (b.type === "formula") {
        const x = Math.min(...b.lines.map((l) => l.x)), y = Math.min(...b.lines.map((l) => l.top));
        return { type: "formula", page: b.page, x, y, w: Math.max(...b.lines.map((l) => l.right)) - x, h: Math.max(...b.lines.map((l) => l.bottom)) - y, raw: b.lines.map((l) => l.raw).join(" ") };
      }
      let text = "";
      for (const l of b.lines) {
        const t = join(l, true);
        const broken = text.match(/(\S*\p{Ll})[-\u00AD]$/u);
        // 行末拆开的单词接回去；state-of-the-art 这种本来就带连字符的保留
        if (broken && /^\p{Ll}/u.test(t)) text = /-/.test(broken[1]) || /^[^\s]*-/.test(t) ? text + t : text.slice(0, -1) + t;
        else text += (text ? " " : "") + t;
      }
      return { type: "text", heading: b.heading, text };
    }).filter((b, n, all) => b.type !== "text" || (b.text && (all.length === 1 || !/^\d+$/.test(b.text)))); // 页码不要
  }

  // 从选区里取出每个文字块的内容和位置
  function collect(range) {
    const root = range.commonAncestorContainer, items = [];
    if (root.nodeType === 3) return null; // 只选了一行里的几个字，不用分段
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const part = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!range.intersectsNode(n) || !n.parentElement?.closest(".textLayer")) continue;
      const from = n === range.startContainer ? range.startOffset : 0;
      const to = n === range.endContainer ? range.endOffset : n.length;
      if (to <= from) continue;
      part.setStart(n, from); part.setEnd(n, to);
      const r = part.getBoundingClientRect(), size = parseFloat(getComputedStyle(n.parentElement).fontSize);
      items.push({ str: n.data.slice(from, to), x: r.left, y: r.top, w: r.width, h: r.height, size, page: n.parentElement.closest(".page"),
        rot: r.height > 2.5 * size });
    }
    return items;
  }

  // 把页面上已经画好的公式原样画一份，只留在内存里，框关掉就没了
  function copy(b) {
    const pad = 4, x = b.x - pad, y = b.y - pad, w = b.w + 2 * pad, h = b.h + 2 * pad, dpr = Math.max(2, devicePixelRatio);
    const c = document.createElement("canvas");
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    let drawn = false;
    for (const src of b.page.querySelectorAll(".canvasWrapper canvas")) {
      const r = src.getBoundingClientRect();
      if (!r.width || !src.width) continue;
      g.drawImage(src, (r.left - x) * dpr, (r.top - y) * dpr, r.width * dpr, r.height * dpr);
      drawn = true;
    }
    c.style.cssText = "display:block;margin:0 auto;max-width:100%;height:auto;border-radius:6px;width:" + Math.round(w) + "px";
    return drawn ? c : null;
  }

  globalThis.pdfBlocks = (range) => {
    const items = collect(range);
    if (!items?.length) return null;
    return layout(items).map((b) => {
      if (b.type !== "formula") return b;
      const node = copy(b);
      return node ? { type: "formula", node } : { type: "text", text: b.raw };
    });
  };
  Object.assign(globalThis.pdfBlocks, { layout, collect }); // 测试用
})();
