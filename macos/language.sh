# Read by install.sh and uninstall.sh: they speak Chinese or English, whichever this Mac prefers.
# BRIDGE_LANG=zh or BRIDGE_LANG=en picks one.
if [ -z "${BRIDGE_LANG:-}" ]; then
  case "$(defaults read -g AppleLanguages 2>/dev/null | sed -n 2p)" in *zh*) BRIDGE_LANG=zh ;; *) BRIDGE_LANG=en ;; esac
fi
export BRIDGE_LANG
say() { if [ "$BRIDGE_LANG" = zh ]; then printf '%s\n' "$1"; else printf '%s\n' "$2"; fi; }      # say <Chinese> <English>
