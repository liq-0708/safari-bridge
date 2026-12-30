#!/bin/bash
# Checks an installation on a real Mac, after install.sh: files, signature, the window and the server.
set -euo pipefail
cd "$(dirname "$0")/.."
APP="/Applications/Safari Bridge.app"
[ -d "$APP" ] || APP="$HOME/Applications/Safari Bridge.app"
APPEX="$APP/Contents/PlugIns/Safari Bridge Extension.appex"
SUPPORT="$HOME/Library/Application Support/Safari Bridge"

echo "== files"
plutil -lint "$APP/Contents/Info.plist" "$APPEX/Contents/Info.plist" "$APP"/Contents/Resources/*.lproj/Localizable.strings
file "$APP/Contents/MacOS/Safari Bridge" "$APPEX/Contents/MacOS/Safari Bridge Extension"
test -s "$APP/Contents/Resources/AppIcon.icns"
test -s "$APP/Contents/Resources/banner-on.png"
[ "$(stat -f %Lp "$SUPPORT/config.json")" = 600 ]

echo "== compiles for Apple silicon and Intel"
OUT=$(mktemp -d)
for arch in arm64 x86_64; do
  xcrun swiftc -O -target "$arch-apple-macos13.0" -parse-as-library -module-name SafariBridge macos/App.swift -o "$OUT/app-$arch"
  xcrun swiftc -O -target "$arch-apple-macos13.0" -parse-as-library -module-name SafariBridgeExtension -application-extension \
    -Xlinker -e -Xlinker _NSExtensionMain macos/Handler.swift -o "$OUT/extension-$arch"
done
file "$OUT"/*
rm -r "$OUT"

echo "== signature"
codesign --verify --deep --strict --verbose=1 "$APP"
codesign -d --entitlements - "$APPEX" 2>/dev/null | grep -a app-sandbox

echo "== macOS knows the extension"
for _ in 1 2 3 4 5; do
  pluginkit -m -i local.safari-bridge.app.Extension | grep . && break
  sleep 2
done

echo "== server"
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"check","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' |
  /usr/bin/python3 "$SUPPORT/server.py" | /usr/bin/python3 -c '
import json, sys
replies = {r.get("id"): r for r in map(json.loads, sys.stdin)}
assert replies[1]["result"]["serverInfo"], replies
print(len(replies[2]["result"]["tools"]), "tools")'

echo "== window, in both languages"
for language in en zh-Hans; do
  pkill -f "Safari Bridge.app/Contents/MacOS" && sleep 1
  open "$APP" --args -AppleLanguages "($language)"
  sleep 4
  pgrep -f "Safari Bridge.app/Contents/MacOS/Safari Bridge" >/dev/null
  # Reading another app's window needs the Accessibility permission. Without it, look at the picture.
  text=$(osascript -e 'with timeout of 10 seconds' -e 'tell application "System Events" to tell process "Safari Bridge" to get value of static texts of window 1' -e 'end timeout' 2>&1) || true
  echo "$language: $text"
  screencapture -x "app-window-$language.png" || echo "no screenshot"
done
