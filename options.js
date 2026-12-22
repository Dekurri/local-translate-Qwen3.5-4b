const $ = (id) => document.getElementById(id), form = $("form"), state = $("state"), save = form.querySelector("button");
const SAMPLE = "Good morning. Did you sleep well?";

function tell(text, kind = "") { state.className = kind; state.textContent = text; }
function lights() {
  const online = form.way.value === "online";
  $("online").hidden = !online;
  $("local").hidden = online;
}

// 走一遍真正的翻译，和划词时用的是同一条路
function tryOut() {
  return new Promise((done) => {
    const port = chrome.runtime.connect({ name: "translate" });
    let parts = [];
    port.onMessage.addListener((m) => {
      if (m.waiting) return tell(m.waiting);
      if (m.parts) parts = m.parts;
      if (!m.error && !m.end) return;
      port.disconnect();
      done(m.error ? { error: m.error } : { text: parts.filter((p) => typeof p === "string").join("") });
    });
    port.onDisconnect.addListener(() => done({ error: "测试中断了，再点一次试试。" }));
    port.postMessage({ blocks: [SAMPLE] });
  });
}

form.addEventListener("change", lights);
form.addEventListener("input", () => tell(""));
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  save.disabled = true;
  await chrome.storage.local.set({ api: { online: form.way.value === "online", url: $("url").value.trim(), model: $("model").value.trim(), key: $("key").value.trim() } });
  tell("已保存，正在试译一句…");
  const started = performance.now(), r = await tryOut();
  if (r.error) tell("已保存，但没通：" + r.error, "bad");
  else tell("已连通，用了 " + Math.round(performance.now() - started) + " 毫秒。" + SAMPLE + " → " + r.text, "ok");
  save.disabled = false;
});

chrome.storage.local.get("api").then(({ api = {} }) => {
  form.way.value = api.online ? "online" : "local";
  for (const id of ["url", "model", "key"]) $(id).value = api[id] || "";
  lights();
});
