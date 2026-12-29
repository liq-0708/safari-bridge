# Safari Bridge

让 Claude 操作你自己的 Safari，做法和 Claude in Chrome 类似：用的是你登录着的 Claude（桌面版或 Claude Code）和它的订阅额度，不需要 API key。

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

点工具栏上的 Safari Bridge 图标：

- **把当前标签页交给 Claude**：它默认只看得到你交给它的标签页，和它自己打开的。
- **允许 Claude 使用所有标签页**：省事，但它也就能看到你开着的一切。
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

卸载：运行 `uninstall.sh`。

## 开发

- `extension/` 扩展，`server/server.py` 本机服务，`macos/` 装扩展用的外壳 App。
- `bash tests/run.sh`：在 Chromium 里跑完整链路（需要 Node 和 Playwright）。
- `node tests/webkit.js`：在 Linux 的 WebKit 引擎里跑页面脚本。
