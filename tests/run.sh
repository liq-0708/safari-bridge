#!/bin/bash
# Checks the translations, then runs the end-to-end test in independent groups at the same time:
# each has its own port and browser profile.
cd "$(dirname "$0")/.." || exit 1
node tests/texts.js || exit 1
groups=(
  "en:handshake,tab_open,read_page,click by ref,a covered,wait_for,find"
  "en:type and fill,passwords,keys,scroll,screenshot"
  "en:target=_blank,run_javascript,navigation,dialog"
  "en:the user's tabs,Stop button,second Claude,strangers"
  "en:sleeping"
  "zh:the user's tabs,Stop button"
)
logs=$(mktemp -d); pids=(); status=0
for i in "${!groups[@]}"; do UI="${groups[$i]%%:*}" ONLY="${groups[$i]#*:}" node tests/e2e.js > "$logs/$i" 2>&1 & pids+=($!); done
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
cat "$logs"/*; rm -r "$logs"; exit $status
