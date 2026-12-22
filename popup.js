// 点工具栏图标弹出的小面板：开关、现在用什么翻译、去设置
const $ = (id) => document.getElementById(id);

async function draw() {
  const { enabled = true, api = {} } = await chrome.storage.local.get(["enabled", "api"]);
  $("enabled").checked = enabled;
  const empty = api.online && !(api.url && api.model);
  $("way").className = empty ? "bad" : "";
  $("way").textContent = !enabled ? "已关闭，选中外文不会翻译" : empty ? "在线 API 还没填好，点下面的设置" : api.online ? "正在用在线 API：" + api.model : "正在用本机 Qwen（不联网）";
}

$("enabled").addEventListener("change", (e) => chrome.storage.local.set({ enabled: e.target.checked })); // 图标上的“关”字由 background.js 更新
$("settings").addEventListener("click", async () => { await chrome.runtime.openOptionsPage(); window.close(); });
chrome.storage.onChanged.addListener(draw);
draw();
