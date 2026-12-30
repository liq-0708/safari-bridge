# 参与开发

简体中文 · [English](CONTRIBUTING.en.md)

欢迎用中文或英文提 issue 和 pull request。

## 目录

| 位置 | 内容 |
| --- | --- |
| `extension/` | Safari 扩展：`background.js` 执行命令，`content.js` 读写网页，`popup.*` 是工具栏面板 |
| `server/server.py` | 本机服务：一头用 MCP 接 Claude，一头用 127.0.0.1 接扩展。只用 Python 3.9 标准库 |
| `macos/` | 装扩展用的外壳 App，和安装时用到的小工具 |
| `design/` | 图标和插图的 SVG 原稿，以及生成图片的脚本 |
| `tests/` | 测试 |

## 改完之后

```bash
npm install --no-save playwright && npx playwright install chromium
bash tests/run.sh          # 在 Chromium 里跑完整链路
```

- 在 Mac 上：`bash install.sh` 装上，再运行 `bash tests/mac.sh` 检查安装结果。
- 在真的 Safari 里（18.4 以上）：先运行一次 `sudo safaridriver --enable`，然后 `node tests/safari.js`。它会另开一个 Safari 窗口，不碰你自己的标签页。
- 在 Linux 上：装好 `webkit2gtk-driver` 和 `xvfb` 后，`xvfb-run -a node tests/webkit.js` 会用 WebKit 引擎跑页面脚本。
- 改了 `design/` 里的图：`node design/render.js`。改了面板或网页提示条的样子：`node design/screenshots.js`，更新 README 的图。

提 pull request 时，请写上你在哪个版本的 macOS 和 Safari 里试过。

## 翻译

文字都在这几个地方，照着已有的语言加一份就行：

- 扩展：`extension/_locales/<语言>/messages.json`
- App 窗口：`macos/<语言>.lproj/Localizable.strings`
- 安装和卸载脚本：文字直接写在脚本里，由 `macos/language.sh` 决定用哪种语言

`node tests/texts.js` 会检查有没有漏掉的文字。改了界面文字，请把中文和英文都改掉；README 等文档也有两份（`*.md` 和 `*.en.md`）。

## 几条约定

- 不引入第三方依赖，安装时不联网。
- 给 Claude 更多权限的改动，要让用户看得到、关得掉，并且默认关闭。
- 密码、银行卡号和验证码的输入框，读取和填写都要跳过。
- Safari 不把后台脚本当 UTF-8 读。源码里可以直接写中文，`macos/finish_extension.py` 会在安装时转成 `\u` 写法。
