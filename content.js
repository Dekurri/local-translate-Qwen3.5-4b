(() => {
  const MAX = 3000;
  const inPdf = location.protocol === "chrome-extension:"; // 插件自带的 PDF 阅读页
  // PDF 每行末尾都是硬换行，还会把单词拆成两半，先接回去
  const tidy = (t) => t.replace(/(\p{Ll})[-\u00AD]\s*\n\s*(\p{Ll})/gu, "$1$2").replace(/\s*\n\s*/g, " ");
  const cache = new Map();
  let enabled = true, host, box, port, current = "", range = null, timer, replace, mouseDown = false;

  chrome.storage.local.get("enabled").then((s) => { enabled = s.enabled !== false; });
  chrome.storage.onChanged.addListener((c) => {
    if (c.enabled) { enabled = c.enabled.newValue !== false; if (!enabled) hide(); }
    if (c.api) cache.clear(); // 换了翻译的模型，旧译文不再用
  });

  function build() {
    host = document.createElement("div");
    host.setAttribute("data-local-translate", "");
    host.style.cssText = "all:initial;position:fixed;left:0;top:0;z-index:2147483647;display:none";
    const root = host.attachShadow({ mode: "closed" });
    const css = `
      .box{box-sizing:border-box;width:max-content;max-width:min(620px,calc(100vw - 16px));max-height:min(600px,calc(100vh - 16px));overflow:auto;overscroll-behavior:contain;
        padding:10px 14px;border-radius:12px;background:#fff;color:#1c1c1e;border:1px solid rgba(0,0,0,.08);
        box-shadow:0 6px 24px rgba(0,0,0,.18);font:15px/1.6 "Microsoft YaHei","PingFang SC","Noto Sans CJK SC",system-ui,sans-serif;
        white-space:pre-wrap;overflow-wrap:anywhere;text-align:left}
      .box::-webkit-scrollbar{width:6px}
      .box::-webkit-scrollbar-track{margin:10px 0}
      .box::-webkit-scrollbar-thumb{border-radius:3px;background:rgba(128,128,128,.45)}
      .p{margin:0 0 .7em}.p:last-child{margin-bottom:0}
      .h{font-weight:600;font-size:1.08em}
      .f{margin:.2em 0 .9em}${wordTables.css}
      math{font-family:"Cambria Math",math;font-size:1.08em}
      .go{all:unset;display:block;margin-top:6px;color:#2f6fbe;cursor:pointer}.go:hover{text-decoration:underline}
      .box.note{color:#6e6e73}
      @media (prefers-color-scheme:dark){.box{background:#2c2c2e;color:#f2f2f7;border-color:rgba(255,255,255,.12)}.box.note{color:#aeaeb2}.go{color:#8ab8f5}}`;
    box = document.createElement("div");
    box.className = "box";
    box.setAttribute("role", "status");
    if (inPdf) { // 阅读页不允许 <style>，换一种加样式的办法
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      root.adoptedStyleSheets = [sheet];
    } else {
      const style = document.createElement("style");
      style.textContent = css;
      root.append(style);
    }
    root.append(box);
    // 点翻译框不会取消网页上的选中
    host.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
    host.addEventListener("mouseup", (e) => e.stopPropagation());
  }

  function place() {
    if (!range || !host || host.style.display === "none") return;
    const rects = [...range.getClientRects()].filter((r) => r.width && r.height);
    const all = range.getBoundingClientRect();
    if (!rects.length) {
      if (!range.startContainer.isConnected) return hide();
      // 缩放时 PDF 会重新排版，文字暂时没有位置。先藏起来，等排好再放回去
      host.style.visibility = "hidden";
      clearTimeout(replace);
      replace = setTimeout(place, 150);
      return;
    }
    if (all.bottom < 0 || all.top > innerHeight) { host.style.visibility = "hidden"; return; }
    host.style.visibility = "visible";
    const first = rects[0], gap = 8, scrolled = box.scrollTop;
    // 先看上面，再看下面；都放不下就用空间大的一边，压低高度，不挡住选中的字
    box.style.maxHeight = "";
    const above = first.top - gap - 8, below = innerHeight - all.bottom - gap - 8;
    const full = box.getBoundingClientRect().height;
    const up = full <= above || (full > below && above >= below);
    if (full > (up ? above : below)) box.style.maxHeight = Math.max(80, up ? above : below) + "px";
    box.scrollTop = scrolled;
    const b = box.getBoundingClientRect();
    const x = Math.max(8, Math.min(first.left + first.width / 2 - b.width / 2, innerWidth - b.width - 8));
    const y = Math.max(8, Math.min(up ? first.top - b.height - gap : all.bottom + gap, innerHeight - b.height - 8));
    host.style.left = Math.round(x) + "px";
    host.style.top = Math.round(y) + "px";
  }

  const MATHML = "http://www.w3.org/1998/Math/MathML";
  function drawMath([tag, attrs, kids]) {
    const e = document.createElementNS(MATHML, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    e.append(...kids.map((c) => (typeof c === "string" ? c : drawMath(c))));
    return e;
  }

  // 译文里的一段：字、公式、表格
  function fill(e, parts) {
    e.append(...parts.map((p) => (typeof p === "string" ? p : p.math ? drawMath(p.math) : wordTables.draw(p.table, (td, c) => fill(td, c.parts)))));
  }

  // 把选中的内容分成块：标题、段落、公式图、表格
  function split(text, range) {
    const found = inPdf ? globalThis.pdfBlocks?.(range) : wordTables.read(range);
    if (found?.length) return found;
    let list = (inPdf ? [tidy(text)] : text.split(/\n\s*\n/)).map((t) => t.trim()).filter(Boolean);
    const per = Math.ceil(list.length / 12); // 太碎的（比如表格）合起来翻，免得一格一格等
    if (per > 1) list = Array.from({ length: Math.ceil(list.length / per) }, (_, n) => list.slice(n * per, (n + 1) * per).join("\n\n"));
    return list.map((t) => ({ type: "text", text: t }));
  }

  function draw(blocks) {
    const ready = [];
    for (const b of blocks) {
      const d = document.createElement("div");
      if (b.type === "formula") { d.className = "p f"; d.append(b.node); ready.push(d); continue; }
      if (b.type === "table") {
        if (!b.words.size) break;
        ready.push(wordTables.draw(b, (td, c) => fill(td, b.words.get(c.text) || [c.text])));
        continue;
      }
      if (!b.parts) break; // 后面的还没翻到
      d.className = b.heading ? "p h" : "p";
      fill(d, b.parts);
      ready.push(d);
    }
    if (blocks.some((b) => b.parts || b.words?.size)) show(ready);
  }

  function show(content, note) {
    if (!host) build();
    if (!host.isConnected) document.documentElement.append(host);
    host.style.display = "block";
    box.className = note ? "box note" : "box";
    const at = box.scrollTop;
    box.replaceChildren(...[content].flat());
    box.scrollTop = at;
    place();
  }

  // 出错的原因，要改设置才能解决的，下面给个入口
  function trouble({ error, setup }) {
    if (!setup) return show(error, true);
    const go = document.createElement("button");
    go.className = "go";
    go.textContent = "打开设置";
    go.addEventListener("click", () => { chrome.runtime.sendMessage({ openSettings: true }); hide(); });
    show([error, go], true);
  }

  function hide() {
    clearTimeout(timer);
    current = ""; range = null;
    if (port) { port.disconnect(); port = null; }
    if (host) { host.style.display = "none"; box.replaceChildren(); } // 公式图也一起丢掉
  }

  const editing = () => {
    const a = document.activeElement;
    return a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  };
  // 没有外文，或者是夹着英文名字、型号的中文，就不打扰
  function foreign(t) {
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t)) return true;
    const han = (t.match(/\p{Script=Han}/gu) || []).length;
    if (!han) return (t.match(/\p{L}/gu) || []).length > 1;
    // 夹着汉字时只数普通单词：MacBook、GPU、M1 这类带大写或数字的不算
    const words = t.replace(/\p{Script=Han}+/gu, " ").split(/[\s\p{Ps}\p{Pe}\p{Pi}\p{Pf}，。、；：！？,;:!?"]+/u)
      .filter((w) => /^[\p{Ll}\p{Lo}'’-]+\.?$/u.test(w) && /\p{L}/u.test(w)).length;
    return words > 2 && words > han;
  }

  // 表格按格子记译文：重复的格子只翻一次，译法也一致
  const cellKey = (t) => "格子 " + t;
  function lookUp(b) {
    if (b.type === "text") b.parts = foreign(b.text) ? cache.get(b.text) : [b.text];
    if (b.type !== "table") return;
    const all = [...new Set(b.rows.flat().map((c) => c.text).filter(Boolean))];
    b.words = new Map(all.filter((t) => cache.has(cellKey(t))).map((t) => [t, cache.get(cellKey(t))]));
    b.cells = all.filter((t) => !b.words.has(t));
  }
  function remember(key, parts) {
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    cache.set(key, parts);
  }

  function check() {
    if (!enabled || mouseDown) return;
    const sel = getSelection();
    let text = sel && !sel.isCollapsed ? sel.toString().trim() : "";
    if (inPdf) text = tidy(text);
    if (!text || editing() || !foreign(text)) return hide();
    if (text === current) return;
    hide();
    current = text;
    range = sel.getRangeAt(0).cloneRange();
    if (text.length > MAX) return show("选得太长了，少选一点（最多 " + MAX + " 个字符）。", true);
    const blocks = split(text, range);
    blocks.forEach(lookUp);
    const todo = blocks.filter((b) => (b.type === "text" ? !b.parts : b.cells?.length));
    if (!todo.length) return blocks.some((b) => b.type !== "formula") ? draw(blocks) : show("这是一个公式，没有要翻译的文字。", true);
    show("翻译中…", true);
    const started = Date.now();
    let p;
    try { p = chrome.runtime.connect({ name: "translate" }); }
    catch { return show("插件刚更新过，刷新一下这个网页就好。", true); }
    port = p;
    let got = false;
    p.onMessage.addListener((m) => {
      if (port !== p) return;
      if (m.waiting) { if (!got && Date.now() - started > 4000) show(m.waiting, true); return; }
      got = true;
      if (m.error) return trouble(m);
      if (m.end) { port = null; return p.disconnect(); }
      const b = todo[m.n];
      if (m.cells) for (const [k, parts] of Object.entries(m.cells)) { b.words.set(b.cells[k], parts); if (m.done) remember(cellKey(b.cells[k]), parts); }
      else { b.parts = m.parts; if (m.done) remember(b.text, m.parts); }
      draw(blocks);
    });
    p.onDisconnect.addListener(() => { if (port === p) { port = null; if (!got) show("翻译中断了，再划一次试试。", true); } });
    p.postMessage({ blocks: todo.map((b) => (b.type === "table" ? { cells: b.cells } : b.text)) });
  }

  addEventListener("mousedown", (e) => { if (e.button === 0) mouseDown = true; }, true);
  addEventListener("mouseup", () => { mouseDown = false; clearTimeout(timer); timer = setTimeout(check, 60); }, true);
  addEventListener("blur", () => { mouseDown = false; });
  document.addEventListener("selectionchange", () => {
    const sel = getSelection();
    if (!sel || sel.isCollapsed) { if (current) hide(); return; }
    if (!mouseDown) { clearTimeout(timer); timer = setTimeout(check, 400); } // 用键盘选中时
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && host) { const c = current; hide(); current = c; } }, true);
  addEventListener("scroll", place, true);
  addEventListener("resize", place);
})();
