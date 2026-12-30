#!/bin/bash
# Removes everything install.sh put on this Mac.
set -uo pipefail
cd "$(dirname "$0")" || exit 1
. macos/language.sh
NAME="Safari Bridge"
CONFIG="$HOME/Library/Application Support/Claude/claude_desktop_config.json"

osascript -e "if application id \"local.safari-bridge.app\" is running then tell application id \"local.safari-bridge.app\" to quit" >/dev/null 2>&1
if [ -f "$CONFIG" ]; then /usr/bin/python3 macos/desktop_config.py remove "$CONFIG"; fi
for claude in "$(command -v claude)" "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" /opt/homebrew/bin/claude /usr/local/bin/claude; do
  if [ -x "$claude" ]; then "$claude" mcp remove --scope user safari-bridge >/dev/null 2>&1 && say "已从 Claude Code 移除。" "Removed from Claude Code."; break; fi
done
rm -rf "/Applications/$NAME.app" "$HOME/Applications/$NAME.app" "$HOME/Library/Application Support/$NAME"
say "已卸载。重新打开 Safari 和 Claude 后完全生效。" "Uninstalled. Restart Safari and Claude to finish."
