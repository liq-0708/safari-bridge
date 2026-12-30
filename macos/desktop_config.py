"""Adds or removes the bridge in Claude Desktop's config file, leaving the rest alone.

desktop_config.py add <config> <python> <server.py>
desktop_config.py remove <config>
"""
import json
import os
import shutil
import sys

KEY = "safari-bridge"
ZH = os.environ.get("BRIDGE_LANG") == "zh"
action, path = sys.argv[1:3]

try:
    with open(path, encoding="utf-8") as handle:
        text = handle.read()
except FileNotFoundError:
    text = ""
try:
    config = json.loads(text) if text.strip() else {}
    if not isinstance(config, dict) or not isinstance(config.get("mcpServers", {}), dict):
        raise ValueError("unexpected structure")
except ValueError as error:
    print(("Claude 桌面版的配置文件读不懂（%s），没有改动它：%s" if ZH else
           "Can't make sense of Claude Desktop's settings file (%s), so it was left alone: %s") % (error, path))
    sys.exit(1)

servers = dict(config.get("mcpServers", {}))
if action == "add":
    servers[KEY] = {"command": sys.argv[3], "args": [sys.argv[4]]}
else:
    servers.pop(KEY, None)

if servers != config.get("mcpServers", {}):
    config["mcpServers"] = servers
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if text:
        shutil.copy2(path, path + ".before-safari-bridge")
    # Write next to it and swap, so a crash can't leave half a file.
    with open(path + ".new", "w", encoding="utf-8") as handle:
        json.dump(config, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    os.replace(path + ".new", path)
if action == "add":
    print("已接到 Claude 桌面版。" if ZH else "Connected to Claude Desktop.")
else:
    print("已从 Claude 桌面版移除。" if ZH else "Removed from Claude Desktop.")
