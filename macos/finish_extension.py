"""Finishes a copy of the extension: finish_extension.py <extension folder> <config.json>

Writes this Mac's port and token into config.js, and rewrites every script in plain
ASCII. Safari does not read an extension's background scripts as UTF-8, so Chinese text
or an arrow in them would come out garbled; a \\u escape reads the same in any encoding.
"""
import json
import os
import re
import sys

folder, config_path = sys.argv[1:3]
with open(config_path, encoding="utf-8") as handle:
    config = json.load(handle)
with open(os.path.join(folder, "config.js"), "w", encoding="utf-8") as handle:
    handle.write("globalThis.BRIDGE_CONFIG = %s;\n" % json.dumps({"port": config["port"], "token": config["token"]}))


def escape(match):
    units = match.group().encode("utf-16-be")
    return "".join("\\u%02x%02x" % (units[i], units[i + 1]) for i in range(0, len(units), 2))


for name in sorted(os.listdir(folder)):
    if not name.endswith(".js"):
        continue
    path = os.path.join(folder, name)
    with open(path, encoding="utf-8") as handle:
        source = handle.read()
    if re.search(r"\\[^\x00-\x7f]", source):
        sys.exit("%s: backslash before a non-ASCII character" % name)
    with open(path, "w", encoding="ascii") as handle:
        handle.write(re.sub(r"[^\x00-\x7f]", escape, source))
