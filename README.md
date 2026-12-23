# 划词翻译

在 Chrome 里选中外文，上方自动弹出中文译文。

- **在线或本机，二选一**：自己的在线大模型 API（什么都不用装），或者本机 Qwen（不联网、免费，要装 Ollama）
- 网页和 PDF 都能划，译文按原文分段
- 句子里的小公式正常显示，单独成行的大公式直接用原文画面
- 点工具栏图标弹出小面板：开关翻译、看现在用的是在线还是本机、打开设置

## 安装

1. 在 [Releases](https://github.com/Dekurri/local-translate-Qwen3.5-4b/releases) 下载 `huaci-translate.zip`，解压到一个不会删的地方
2. 打开 `chrome://extensions`，开启“开发者模式”，点“加载已解压的扩展程序”，选解压出来的 `huaci-translate` 文件夹
3. 在自动打开的设置页里选一种方式，点“保存并测试”：
   - **在线 API**：填接口地址、模型名和 Key，见下面
   - **本机 Qwen**：安装 [Ollama](https://ollama.com)，运行 `ollama pull qwen3.5:4b`
4. 想在电脑里的 PDF 上划词，到插件“详细信息”里打开“允许访问文件网址”

需要 Chrome 128 或更新版本。更新时用新文件覆盖原来的文件夹，再点插件上的刷新按钮，设置会保留。

## 在线 API

| 要填的 | 说明 |
| --- | --- |
| 接口地址 | OpenAI 兼容接口，以 `https://` 开头，一般到 `/v1` 为止 |
| 模型名 | 照服务商文档里的写法填，不用能看图 |
| Key | 存在这个 Chrome 的插件数据里，没有加密，只会发给上面填的地址 |

- 开着时，选中外文就会自动发给这个接口，选到聊天、邮件这类内容也会发。介意的话先点图标，在小面板里关掉
- 段落多时会一段一段发，并带上前一段，让用词前后一致
- 用 DeepSeek 官方接口时，会自动关掉它的“思考”，直接翻

## 已知限制

- 扫描版 PDF、嵌在网页里的 PDF 不能划词
- 小公式由模型书写，偶尔会错，要紧的地方请核对原文

## 文件

- `online.js`：在线接口；`background.js`：本机 Qwen 和 PDF 转接；`content.js`：划词和翻译框；`popup.*`：点图标弹出的小面板；`options.*`：设置页；`prompt.json`：翻译指令
- `pack.py`、`dist/`：运行 `python3 pack.py` 打成 `huaci-translate.zip`。仓库里只有简单图标；本机有 `skin/icons` 文件夹（不上传）时，会换成里面的图

## 致谢

安装包里的图标，形象来自 **B 站 @小伙伴Ko**，经作者同意使用，感谢！形象版权归作者所有，不在 MIT 授权范围内，请不要拿去另用。仓库里不放这些图。

## 协议

本项目自己的代码用 [MIT](LICENSE) 协议。以下内容不属于 MIT 授权范围，或沿用各自的协议：

- `pdf/`：[PDF.js](https://github.com/mozilla/pdf.js) 6.5.438，Apache-2.0，删减了部分文件，并修改了 `web/viewer.html`；其中的字体等资源见各自的 LICENSE 文件。`web/boot.js` 和 `web/pdf-blocks.js` 是本项目的代码
- `math/temml.min.js`：[Temml](https://github.com/ronkok/Temml) 0.14.1，MIT，见 `math/LICENSE`
