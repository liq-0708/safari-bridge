<div align="center">
  <img src="extension/images/icon-256.png" width="128" alt="">
  <h1>Safari Bridge</h1>
  <p><b>让 Claude 操作你自己的 Safari。</b><br>用你登录着的 Claude 和它的订阅额度，不需要 API key。</p>
  <p>
    <a href="https://github.com/liq-0708/safari-bridge/actions/workflows/check.yml"><img src="https://github.com/liq-0708/safari-bridge/actions/workflows/check.yml/badge.svg?event=push" alt="自动检查"></a>
    <img src="https://img.shields.io/badge/macOS-13%2B-1b7561" alt="macOS 13 以上">
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b7561" alt="MIT 许可证"></a>
  </p>
</div>

![Claude 正在阅读一个网页，工具栏面板显示这个标签页已交给它](docs/hero.png)

- **只看你给的**：默认只能用你交给它的标签页，和它自己打开的。
- **随时喊停**：Claude 操作时，网页上会显示它在做什么，旁边就是「停止」按钮。
- **不碰密码**：读取和填写工具会跳过密码、银行卡号和验证码的输入框。
- **都在本机**：没有服务器，没有统计，安装时不下载任何东西。

> **English:** Safari Bridge lets the Claude you are already signed in to (Claude Desktop or Claude Code) work in your own Safari, much like Claude in Chrome. It is a Safari web extension plus a small local MCP server; no API key is needed. Claude only sees the tabs you hand over and the ones it opens. Run `bash install.sh` on a Mac with Apple's Command Line Tools. The interface is in Chinese for now; translations are welcome.

## 它怎么工作

```
Claude 桌面版 / Claude Code  ⇄  本机小服务（MCP）  ⇄  Safari 扩展  ⇄  网页
```

扩展和小服务只在这台 Mac 上互相通信。网页内容会进入你和 Claude 的对话，这一点和你自己复制粘贴给它一样。

## 安装

需要 macOS 13 以上，以及苹果的命令行工具（没有的话，脚本会帮你弹出安装窗口）。不需要完整的 Xcode。

1. 点本页的 Code → Download ZIP 下载并解压，打开「终端」，输入 `bash `（后面有个空格），把 `install.sh` 拖进窗口，回车。
2. Safari → 设置 → 高级，打开「显示网页开发者功能」；再到 设置 → 开发者，勾选「允许未签名的扩展」（Allow unsigned extensions）。
3. Safari → 设置 → 扩展，勾选 **Safari Bridge**，并允许它访问网站。
4. 完全退出 Claude（⌘Q）再打开。Claude Code 则开一个新会话。

然后对 Claude 说：「用 Safari 打开 example.com，告诉我上面写了什么」。

### 免去每次勾选

没有证书时，Safari 每次退出都会重置「允许未签名的扩展」，要重新勾一次。用免费 Apple ID 申请一张开发证书，应该就不用再勾：

1. 从 App Store 安装 Xcode，打开它 → Settings → Accounts，登录你的 Apple ID。
2. 选中账号 → Manage Certificates → 左下角 **+** → **Apple Development**。
3. 重新运行 `install.sh`，它会自动用这张证书签名。之后可以删掉 Xcode。

依据是苹果文档：Safari 忽略的是「没有用开发证书签名」的扩展。文档没有专门提到免费账号。

## 使用

点工具栏上的 Safari Bridge 图标，桥洞里的月亮亮着，就是连上了：

![工具栏面板：已连接、没有连上、深色模式](docs/panel.png)

- **把当前标签页交给 Claude**：它默认只看得到你交给它的标签页，和它自己打开的。
- **允许使用所有标签页**：省事，但它也就能看到你开着的一切。
- **暂停**：立刻停手。Claude 操作时，网页底部也有「停止」按钮。

Claude 能做的事：开关标签页、跳转、读网页结构和正文、查找、截图、点击、输入、填表、按键、滚动、等待、运行 JavaScript。

## 安全

- 密码、银行卡号、验证码的输入框，读取和填写工具都会跳过，请你自己输入。识别靠网页自己的标注，没标注的卡号框认不出来；「运行 JavaScript」这个工具也不受这条限制。
- 网页里可能藏着写给 AI 的指令。Claude 被要求不听从它们，但没有哪种防护是万无一失的。网银之类的标签页，最好不要交给它。
- 本机服务只监听 127.0.0.1，每条消息都用这台 Mac 上生成的密钥签名，网页不能冒充。

## 做不到的事

- 点击是脚本模拟的，不是真实鼠标。少数网站会拒绝；选择文件和部分弹窗也必须你来点。
- 截图时标签页要短暂切到前台，窗口不能最小化。
- 网页弹出 alert 对话框时，要你来关。
- Claude 网页版和云端会话连不到你的 Mac，只有 Mac 上的 Claude 桌面版和 Claude Code 可以用。
- 同一时间只服务一个 Safari 个人资料，可以在图标面板里切换。

## 出问题时

| 现象 | 怎么办 |
| --- | --- |
| 扩展列表里没有 Safari Bridge | 重新勾选「允许未签名的扩展」；还没有就打开一次「应用程序」里的 Safari Bridge |
| 面板显示「没有连上 Claude」 | 完全退出 Claude 再打开，等几秒 |
| 面板显示「配对不匹配」 | 重新运行 `install.sh`，再重启 Claude 和 Safari |
| Claude 说没有权限访问这个网站 | 在那一页点 Safari Bridge 图标，选「总是允许」 |
| 端口被占用 | `PORT=41999 bash install.sh` |

卸载：和安装时一样，在「终端」里输入 `bash `，把 `uninstall.sh` 拖进窗口，回车。

## 开发

欢迎提问题和改进，先看 [CONTRIBUTING.md](CONTRIBUTING.md)。安全问题请照 [SECURITY.md](SECURITY.md) 私下报告。

每次提交都会自动在 Chromium 里跑一遍完整链路，并在 macOS 15 上编译、安装一次。Safari 本身没法自动测试，README 里的图也是用 Chromium 生成的，和 Safari 里可能略有出入。

## 许可证

[MIT](LICENSE)：可以自由使用、修改和再发布，保留版权声明就行。

---

这是个人开源项目，与 Anthropic 和 Apple 无关，也没有得到它们的认可。Claude 是 Anthropic 的商标，Safari 和 macOS 是 Apple 的商标。
