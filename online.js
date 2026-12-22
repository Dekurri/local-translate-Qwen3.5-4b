// 在线翻译：OpenAI 兼容接口。设置存在 chrome.storage.local 的 api 里，由设置页写入
class Trouble extends Error { constructor(message, setup = false) { super(message); this.setup = setup; } } // 能直接给用户看的话；setup：要去设置页才能解决

const loadApi = async () => ({ online: false, url: "", model: "", key: "", ...(await chrome.storage.local.get("api")).api });

// 填到 /v1 就行，后面的自动补上。Key 会跟着请求走，所以只许加密的地址，或者这台电脑自己
function chatUrl(text) {
  let to;
  try { to = new URL(text.trim().replace(/\/+$/, "").replace(/(\/chat\/completions)?$/, "/chat/completions")); } catch { return null; }
  return to.protocol === "https:" || (to.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(to.hostname)) ? to : null;
}

// 一行一行地读，边到边给
async function* linesOf(r) {
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    buf += done ? "\n" : value;
    const lines = buf.split("\n");
    buf = lines.pop();
    for (const line of lines) if (line.trim()) yield line.trim();
    if (done) return;
  }
}

// 有的模型会把思考过程写在 <think> 里，不给用户看
const noThink = (t) => t.replace(/<think>[\s\S]*?(<\/think>|$)/g, "");

// 接口自己说的出错原因，截短，并去掉可能带出来的 Key
async function reason(r, key) {
  try {
    const { error } = await r.json();
    let s = String(error?.message ?? error ?? "").replace(/\s+/g, " ").trim();
    if (key) s = s.replaceAll(key, "***");
    return s && "：" + (s.length > 90 ? s.slice(0, 90) + "…" : s);
  } catch { return ""; }
}

async function askOnline({ url, model, key }, messages, onText, signal) {
  if (!url.trim() || !model.trim()) throw new Trouble("在线 API 还没填好接口地址和模型名。", true);
  const to = chatUrl(url);
  if (!to) throw new Trouble("接口地址要以 https:// 开头。", true);
  const body = { model: model.trim(), messages, stream: true, temperature: 0.1 };
  if (to.hostname === "api.deepseek.com") body.thinking = { type: "disabled" }; // 翻译用不着先思考；别家不认这个字段，不发

  const slow = new AbortController(), timer = setTimeout(() => slow.abort(), 60000);
  let r;
  try {
    const send = () => fetch(to, {
      method: "POST", signal: AbortSignal.any([signal, slow.signal]), credentials: "omit", redirect: "error",
      headers: { "Content-Type": "application/json", ...(key && { Authorization: "Bearer " + key }) },
      body: JSON.stringify(body),
    });
    r = await send();
    if (r.status === 400) { delete body.temperature; r = await send(); } // 有的模型不许改这一项
  } catch (e) {
    if (signal.aborted) throw e;
    throw new Trouble(slow.signal.aborted ? "在线接口太久没回应，过会儿再划一次。" : "连不上在线接口，检查一下网络和接口地址。", !slow.signal.aborted);
  } finally { clearTimeout(timer); }

  if (r.status === 401 || r.status === 403) throw new Trouble("在线接口不认这个 Key（" + r.status + "）。", true);
  if (r.status === 402 || r.status === 429) throw new Trouble("在线接口说请求太多或额度不够（" + r.status + "）" + await reason(r, key));
  if (r.status === 404) throw new Trouble("在线接口说找不到，检查接口地址和模型名（404）" + await reason(r, key), true);
  if (!r.ok) throw new Trouble("在线接口出错了（" + r.status + "）" + await reason(r, key), r.status < 500);

  const strange = new Trouble("在线接口的回答看不懂，可能不是 OpenAI 兼容接口。", true);
  if (!/event-stream/i.test(r.headers.get("content-type") || "")) { // 不支持边翻边给的接口，会一次给完
    let j; try { j = await r.json(); } catch { throw strange; }
    if (typeof j.choices?.[0]?.message?.content !== "string") throw strange;
    return noThink(j.choices[0].message.content);
  }
  let out = "";
  for await (const line of linesOf(r)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") break;
    let j; try { j = JSON.parse(data); } catch { throw strange; }
    if (j.error) throw new Trouble("在线接口出错了" + await reason({ json: async () => j }, key));
    const more = j.choices?.[0]?.delta?.content;
    if (more) { out += more; if (noThink(out).trim()) onText(noThink(out)); }
  }
  return noThink(out);
}
