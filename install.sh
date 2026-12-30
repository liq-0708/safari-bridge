#!/bin/bash
# Builds Safari Bridge on this Mac, installs it, and registers it with Claude.
# Nothing is downloaded. Run it again after changing anything, or to repair an installation.
set -euo pipefail
cd "$(dirname "$0")"
. macos/language.sh

NAME="Safari Bridge"
SUPPORT="$HOME/Library/Application Support/$NAME"
DESKTOP_DIR="$HOME/Library/Application Support/Claude"
PYTHON=/usr/bin/python3
step() { printf '\n\033[1m'; say "$@"; printf '\033[0m'; }
stop() { { printf '\n\033[31m'; say "$@"; printf '\033[0m'; } >&2; exit 1; }

step "1/5 检查环境" "1/5 Checking this Mac"
[ "$(uname)" = Darwin ] || stop "这个脚本要在 Mac 上运行。" "This script has to run on a Mac."
if ! xcode-select -p >/dev/null 2>&1 || ! xcrun --find swiftc >/dev/null 2>&1; then
  xcode-select --install >/dev/null 2>&1 || true
  stop "还缺少苹果的命令行工具（Command Line Tools）。刚才应该弹出了安装窗口，装完后再运行一次本脚本。" \
    "Apple's Command Line Tools are missing. A window should have opened to install them. Run this script again when that is done."
fi
SDK=$(xcrun --sdk macosx --show-sdk-path) || stop "找不到 macOS SDK。请运行 xcode-select --install 重装命令行工具。" \
  "No macOS SDK found. Run xcode-select --install to reinstall the Command Line Tools."
"$PYTHON" -c 'import sys; sys.exit(sys.version_info < (3, 9))' || stop "$PYTHON 用不了。如果装了完整版 Xcode，请先打开一次并同意许可协议。" \
  "$PYTHON does not work. If you have the full Xcode, open it once and accept its licence."
echo "macOS $(sw_vers -productVersion), $(xcrun swiftc --version 2>/dev/null | head -1)"

step "2/5 生成配对密钥" "2/5 Creating the pairing key"
mkdir -p "$SUPPORT"
chmod 700 "$SUPPORT"
cp server/server.py "$SUPPORT/server.py"
BUILD=$(mktemp -d)
trap 'rm -rf "$BUILD"' EXIT
APP="$BUILD/$NAME.app"
APPEX="$APP/Contents/PlugIns/$NAME Extension.appex"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources" "$APPEX/Contents/MacOS"
cp -R extension "$APPEX/Contents/Resources"
# The token stays the same across installs, so Claude windows that are open keep working.
BRIDGE_PORT="${PORT:-}" "$PYTHON" - "$SUPPORT/config.json" <<'PY'
import json, os, secrets, sys
path = sys.argv[1]
try:
    with open(path, encoding="utf-8") as handle:
        config = json.load(handle)
    assert len(config["token"]) >= 32
except (OSError, ValueError, KeyError, TypeError, AssertionError):
    config = {"token": secrets.token_hex(32), "port": 41928}
if os.environ.get("BRIDGE_PORT"):
    config["port"] = int(os.environ["BRIDGE_PORT"])
with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as handle:
    json.dump(config, handle)
os.chmod(path, 0o600)
print(("端口 %d，密钥只保存在这台 Mac 上。" if os.environ.get("BRIDGE_LANG") == "zh" else "Port %d. The key stays on this Mac.") % config["port"])
PY
"$PYTHON" macos/finish_extension.py "$APPEX/Contents/Resources" "$SUPPORT/config.json"

step "3/5 编译并签名" "3/5 Compiling and signing"
TARGET="$(uname -m)-apple-macos13.0"
xcrun swiftc -O -sdk "$SDK" -target "$TARGET" -parse-as-library -module-name SafariBridge \
  macos/App.swift -o "$APP/Contents/MacOS/$NAME"
xcrun swiftc -O -sdk "$SDK" -target "$TARGET" -parse-as-library -module-name SafariBridgeExtension -application-extension \
  -Xlinker -e -Xlinker _NSExtensionMain macos/Handler.swift -o "$APPEX/Contents/MacOS/$NAME Extension"
cp macos/App-Info.plist "$APP/Contents/Info.plist"
cp macos/Extension-Info.plist "$APPEX/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"
ICONS="$BUILD/AppIcon.iconset"
mkdir "$ICONS"
cp macos/images/banner-*.png "$APP/Contents/Resources/"
cp -R macos/*.lproj "$APP/Contents/Resources/"
for size in 16 32; do cp "macos/images/icon-$size.png" "$ICONS/icon_${size}x${size}.png"; done
for size in 128 256 512; do cp "extension/images/icon-$size.png" "$ICONS/icon_${size}x${size}.png"; done
cp macos/images/icon-32.png "$ICONS/icon_16x16@2x.png"
cp extension/images/icon-256.png "$ICONS/icon_128x128@2x.png"
cp extension/images/icon-512.png "$ICONS/icon_256x256@2x.png"
cp macos/images/icon-1024.png "$ICONS/icon_512x512@2x.png"
iconutil -c icns "$ICONS" -o "$APP/Contents/Resources/AppIcon.icns" 2>/dev/null || say "（图标没有生成，不影响使用）" "(The icon could not be made. Everything works without it.)"

# Files from a downloaded zip are marked as quarantined, which codesign refuses.
xattr -cr "$APP"
IDENTITY=$(security find-identity -v -p codesigning 2>/dev/null | awk '/"(Apple Development|Mac Developer): / && !id { id = $2 } END { print id }' || true)
if [ -n "$IDENTITY" ]; then
  say "用你的 Apple Development 证书签名。如果弹出钥匙串窗口，输入开机密码并选「始终允许」。" \
    "Signing with your Apple Development certificate. If a keychain window opens, enter your login password and choose Always Allow."
else
  say "没有找到开发证书，使用本机临时签名。" "No developer certificate found, so signing for this Mac only."
fi
for bundle in "$APPEX" "$APP"; do
  codesign --force --sign "${IDENTITY:--}" --timestamp=none --entitlements macos/Sandbox.entitlements "$bundle"
done
codesign --verify --deep --strict "$APP"

step "4/5 安装 App" "4/5 Installing the app"
DEST=/Applications
[ -w "$DEST" ] || { DEST="$HOME/Applications"; mkdir -p "$DEST"; }
osascript -e "if application id \"local.safari-bridge.app\" is running then tell application id \"local.safari-bridge.app\" to quit" >/dev/null 2>&1 || true
rm -rf "${DEST:?}/$NAME.app"
ditto "$APP" "$DEST/$NAME.app"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST/$NAME.app" 2>/dev/null || true
say "已安装到 $DEST/$NAME.app" "Installed in $DEST/$NAME.app"

step "5/5 接到 Claude" "5/5 Connecting it to Claude"
FOUND=""
if [ -d "$DESKTOP_DIR" ] || [ -d /Applications/Claude.app ]; then
  if "$PYTHON" macos/desktop_config.py add "$DESKTOP_DIR/claude_desktop_config.json" "$PYTHON" "$SUPPORT/server.py"; then FOUND=1; fi
fi
CLAUDE=$(command -v claude || true)
for guess in "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" /opt/homebrew/bin/claude /usr/local/bin/claude; do
  [ -n "$CLAUDE" ] || { [ -x "$guess" ] && CLAUDE="$guess"; } || true
done
if [ -n "$CLAUDE" ]; then
  "$CLAUDE" mcp remove --scope user safari-bridge >/dev/null 2>&1 || true
  if "$CLAUDE" mcp add --scope user safari-bridge -- "$PYTHON" "$SUPPORT/server.py" >/dev/null; then
    say "已接到 Claude Code。" "Connected to Claude Code."; FOUND=1
  else
    say "没能自动接到 Claude Code，请手动运行：" "Could not connect Claude Code automatically. Please run:"
    echo "  claude mcp add --scope user safari-bridge -- $PYTHON \"$SUPPORT/server.py\""
  fi
fi
[ -n "$FOUND" ] || say "没有找到 Claude 桌面版或 Claude Code。装好其中一个后，再运行一次本脚本。" \
  "Found neither Claude Desktop nor Claude Code. Install one of them, then run this script again."

open "$DEST/$NAME.app" || true

step "装好了，还差几步要你来点" "Installed. A few clicks are left for you"
n=1
if [ -z "$IDENTITY" ]; then
  say "$n. Safari → 设置 → 高级，打开「显示网页开发者功能」；再到 设置 → 开发者，勾选「允许未签名的扩展」。" \
    "$n. Safari → Settings → Advanced: turn on 'Show features for web developers'. Then Settings → Developer: tick 'Allow unsigned extensions'."
  say "   （每次退出 Safari 后都要重新勾选。想一劳永逸，看 README.zh.md 的「免去每次勾选」。）" \
    "   (Safari forgets this whenever it quits. README.md says how to avoid that, under 'Tick it only once'.)"
  n=$((n + 1))
fi
say "$n. Safari → 设置 → 扩展，勾选 Safari Bridge，并允许它访问网站。" "$n. Safari → Settings → Extensions: tick Safari Bridge and allow it on websites."
say "$((n + 1)). 完全退出 Claude（⌘Q）再打开。Claude Code 则开一个新会话。" "$((n + 1)). Quit Claude with ⌘Q and open it again. In Claude Code, start a new session."
say "$((n + 2)). 对 Claude 说：「用 Safari 打开 example.com，告诉我上面写了什么」。" "$((n + 2)). Tell Claude: 'Open example.com in Safari and tell me what it says.'"
echo
say "如果是更新，请把 Safari 也退出再打开，它才会载入新版扩展。" "If this was an update, quit and reopen Safari too, so that it loads the new version."
