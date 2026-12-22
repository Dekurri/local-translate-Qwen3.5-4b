// 接住浏览器转过来的 PDF 地址，交给 pdf.js 打开。打不开就退回 Chrome 自带的阅读器。
(() => {
  const MARK = "?DNR:";
  const raw = location.search.startsWith(MARK) ? location.search.slice(MARK.length) : "";
  const url = raw.includes("://") ? raw : decodeURIComponent(raw);
  // 地址里带 &file= 时，pdf.js 会误当成自己的参数，先包起来
  if (raw.includes("://") && /&file=/i.test(raw)) history.replaceState(null, "", MARK + encodeURIComponent(raw) + location.hash);
  const usable = /^(https?|file):\/\//i.test(url) && window.top === window;

  document.addEventListener("webviewerloaded", () => {
    const app = window.PDFViewerApplication, options = window.PDFViewerApplicationOptions;
    options.set("disablePreferences", true); // 用下面这些设置，不读 pdf.js 自己存的那份
    options.set("defaultUrl", "");
    options.set("enableScripting", false); // 不运行 PDF 里夹带的脚本
    if (!usable) return;
    app.initializedPromise
      .then(() => app.open({ url, withCredentials: true }))
      .catch(() => chrome.runtime.sendMessage({ openNative: url }));
  }, { once: true });
})();
