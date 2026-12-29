#!/bin/bash
# Runs the end-to-end test in independent groups at the same time: each has its own port and browser profile.
cd "$(dirname "$0")/.." || exit 1
groups=(
  "handshake,tab_open,read_page,click by ref,a covered,wait_for,find"
  "type and fill,passwords,keys,scroll,screenshot"
  "target=_blank,run_javascript,navigation,dialog"
  "the user's tabs,Stop button,second Claude,strangers"
  "sleeping"
)
logs=$(mktemp -d); pids=(); status=0
for i in "${!groups[@]}"; do ONLY="${groups[$i]}" node tests/e2e.js > "$logs/$i" 2>&1 & pids+=($!); done
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
cat "$logs"/*; rm -r "$logs"; exit $status
