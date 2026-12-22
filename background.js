importScripts("math/temml.min.js", "math/parts.js", "online.js");

const OLLAMA = "http://127.0.0.1:11434";
// 从上往下挑第一个已安装的模型
const MODELS = ["qwen3.5:4b", "qwen3.5:9b", "qwen3.5:2b", "qwen3.5:0.8b", "qwen3:4b-instruct", "qwen3:4b"];
const KEEP_ALIVE = "30m"; // 多久不用就释放显存
// 翻译指令和示范例子都在 prompt.json 里，想调整译法改那个文件就行
const promptReady = fetch(chrome.runtime.getURL("prompt.json")).then((r) => r.json());

// Ollama 默认拒绝浏览器插件的请求。只改本插件自己发出的请求，别的网页不受影响。
const ruleReady = chrome.declarativeNetRequest.updateSessionRules({
  removeRuleIds: [1],
  addRules: [{
    id: 1,
    action: { type: "modifyHeaders", requestHeaders: [{ header: "origin", operation: "remove" }] },
    condition: { urlFilter: "|" + OLLAMA + "/", initiatorDomains: [chrome.runtime.id], resourceTypes: ["xmlhttprequest"] },
  }],
});

// 打开 PDF 时换成插件自带的阅读页，这样才能划词。插件关闭时用回 Chrome 自带的。
const VIEWER = chrome.runtime.getURL("pdf/web/viewer.html");
async function syncPdfRules(enabled) {
  const toViewer = { type: "redirect", redirect: { regexSubstitution: VIEWER + "?DNR:\\0" } };
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [1, 2, 3],
    addRules: !enabled ? [] : [
      { // 网站要求下载的 PDF，照常下载
        id: 1, priority: 2, action: { type: "allow" },
        condition: { urlFilter: "*", resourceTypes: ["main_frame"], responseHeaders: [{ header: "content-disposition", values: ["attachment*"] }] },
      },
      { // 网上的 PDF
        id: 2, priority: 1, action: toViewer,
        condition: { regexFilter: "^https?://.*$", resourceTypes: ["main_frame"], excludedRequestMethods: ["post"],
          responseHeaders: [{ header: "content-type", values: ["application/pdf", "application/pdf;*"] }] },
      },
      { // 电脑里的 PDF（要在插件详情里打开“允许访问文件网址”才生效）
        id: 3, priority: 1, action: toViewer,
        condition: { regexFilter: "^file://.*\\.pdf$", resourceTypes: ["main_frame"] },
      },
    ],
  });
}

// 翻译框里点了“打开设置”
chrome.runtime.onMessage.addListener(({ openSettings }) => { if (openSettings) chrome.runtime.openOptionsPage(); });

// 阅读页打不开某个 PDF 时，在这个标签页里改用 Chrome 自带的阅读器
chrome.runtime.onMessage.addListener(({ openNative: url }, sender) => {
  if (!url || !sender.tab || !sender.url?.startsWith(VIEWER)) return;
  const id = sender.tab.id, ruleId = id + 10;
  chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [ruleId],
    addRules: [{ id: ruleId, priority: 10, action: { type: "allow" }, condition: { tabIds: [id], urlFilter: "|" + url, resourceTypes: ["main_frame"] } }],
  }).then(() => chrome.tabs.update(id, { url }));
});

async function showState() {
  const { enabled = true } = await chrome.storage.local.get("enabled");
  await chrome.action.setBadgeText({ text: enabled ? "" : "关" });
  await chrome.action.setBadgeBackgroundColor({ color: "#777777" });
  await chrome.action.setTitle({ title: enabled ? "划词翻译：已开启（点一下关闭，右键可设置）" : "划词翻译：已关闭（点一下开启，右键可设置）" });
  await syncPdfRules(enabled);
}
chrome.runtime.onInstalled.addListener(({ reason }) => {
  showState();
  if (reason === "install") chrome.runtime.openOptionsPage(); // 第一次装好，先选用哪种方式翻译
});
chrome.runtime.onStartup.addListener(showState);
chrome.action.onClicked.addListener(async () => {
  const { enabled = true } = await chrome.storage.local.get("enabled");
  await chrome.storage.local.set({ enabled: !enabled });
  await showState();
});

async function pickModel(signal) {
  const r = await fetch(OLLAMA + "/api/tags", { signal });
  if (!r.ok) throw new Error("http " + r.status);
  const names = (await r.json()).models.map((m) => m.name);
  return MODELS.find((m) => names.includes(m));
}

// 一段一段翻：段落不会乱，公式图也能放回原位
async function translate(blocks, api, send, signal) {
  let ask;
  if (api.online) ask = (messages, onText) => askOnline(api, messages, onText, signal);
  else {
    await ruleReady;
    let model;
    try { model = await pickModel(signal); }
    catch (e) {
      if (signal.aborted) return;
      return send({ error: "Ollama 没有打开。从开始菜单打开它，再划一次；不想装 Ollama，可以改用在线 API。", setup: true });
    }
    if (!model) return send({ error: "还没装翻译用的模型。在 cmd 里运行：ollama run qwen3.5:4b，或者改用在线 API。", setup: true });
    ask = (messages, onText) => askOllama(model, messages, onText, signal);
  }

  let before = null; // 带上前一段，让用词前后一致
  for (const [n, text] of blocks.entries()) {
    const out = await translateOne(ask, text, before, (m) => send({ ...m, n }));
    if (!out) return;
    before = { text, out };
  }
  send({ end: true });
}

async function translateOne(chat, text, before, send) {
  const prompt = await promptReady, ask = prompt.at(-1);
  const fill = (t) => ({ ...ask, content: ask.content.replace("{text}", () => t) });
  const messages = [...prompt.slice(0, -1), ...(before ? [fill(before.text), { role: "assistant", content: before.out }] : []), fill(text)];
  let out;
  try { out = (await chat(messages, (t) => send({ parts: toParts(t.trim(), false) }))).trim(); }
  catch (e) {
    if (!(e instanceof Trouble)) throw e;
    return void send({ error: e.message, setup: e.setup });
  }
  if (!out) return void send({ error: "模型没有给出译文，再划一次试试。" });
  send({ parts: toParts(out), done: true });
  return out;
}

async function askOllama(model, messages, onText, signal) {
  const r = await fetch(OLLAMA + "/api/chat", {
    method: "POST", signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model, stream: true, think: false, keep_alive: KEEP_ALIVE,
      options: { temperature: 0.1 },
      messages,
    }),
  });
  if (!r.ok) throw new Trouble("模型出错了（" + r.status + "）。可以退出 Ollama 再打开试试。");
  let out = "";
  for await (const line of linesOf(r)) {
    const j = JSON.parse(line);
    if (j.error) throw new Trouble("模型出错了：" + j.error);
    out += j.message?.content || "";
    onText(out);
  }
  return out;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "translate") return;
  const ctl = new AbortController();
  // 第一次加载模型可能要几十秒，定时报个信，免得浏览器把后台关掉
  let waiting = "正在把模型叫醒，第一次会慢一些…";
  const beat = setInterval(() => port.postMessage({ waiting }), 5000);
  const stop = () => { clearInterval(beat); ctl.abort(); };
  port.onDisconnect.addListener(stop); // 取消选中就停止翻译，不白占显卡
  port.onMessage.addListener(async ({ blocks }) => {
    const send = (m) => { if (!ctl.signal.aborted) port.postMessage(m); };
    try {
      const api = await loadApi();
      if (api.online) waiting = "在线接口还没回应，再等等…";
      await translate(blocks, api, send, ctl.signal);
    }
    catch (e) { send({ error: "翻译中断了，再划一次试试。" }); }
    clearInterval(beat);
  });
});
