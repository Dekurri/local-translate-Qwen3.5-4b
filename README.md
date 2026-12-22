# 本机划词翻译

在 Chrome 里选中外文，上方自动弹出中文译文。翻译由自己电脑上的 Qwen 完成，文字不会发到网上。

- 网页和 PDF 都能划，译文按原文分段
- 句子里的小公式正常显示，单独成行的大公式直接用原文画面
- 点一下工具栏图标可以开关

## 安装

1. 安装 [Ollama](https://ollama.com)，运行 `ollama pull qwen3.5:4b`
2. 打开 `chrome://extensions`，开启“开发者模式”，点“加载已解压的扩展程序”，选这个文件夹
3. 想在电脑里的 PDF 上划词，到插件“详细信息”里打开“允许访问文件网址”

需要 Chrome 128 或更新版本。

## 已知限制

- 扫描版 PDF、嵌在网页里的 PDF 不能划词
- 小公式由模型书写，偶尔会错，要紧的地方请核对原文

## 协议

本项目自己的代码用 [MIT](LICENSE) 协议。以下内容不属于 MIT 授权范围，或沿用各自的协议：

- `pdf/`：[PDF.js](https://github.com/mozilla/pdf.js) 6.5.438，Apache-2.0，删减了部分文件，并修改了 `web/viewer.html`；其中的字体等资源见各自的 LICENSE 文件。`web/boot.js` 和 `web/pdf-blocks.js` 是本项目的代码
- `math/temml.min.js`：[Temml](https://github.com/ronkok/Temml) 0.14.1，MIT，见 `math/LICENSE`
- `icons/`：图标里的角色形象版权归原作者
