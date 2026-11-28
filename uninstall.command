#!/bin/bash
# Double-click to remove Ghost Overlay completely: the app, its saved keys and this folder.
DIR="$(cd "$(dirname "$0")" && pwd)"
echo "This will remove Ghost Overlay completely:"
echo "  1. Quit the app if it is running"
echo "  2. Delete saved settings and API keys ($HOME/Library/Application Support/ghost-overlay)"
echo "  3. Delete this folder ($DIR)"
echo
read -r -p "Type YES to continue: " answer
if [ "$answer" != "YES" ]; then
  echo "Cancelled. Nothing was removed."
  exit 0
fi

pkill -f "ghost-overlay/node_modules/electron" >/dev/null 2>&1
pkill -f "Ghost Overlay.app" >/dev/null 2>&1
sleep 1
rm -rf "$HOME/Library/Application Support/ghost-overlay"
rm -rf "$HOME/Library/Application Support/Ghost Overlay"
rm -f /tmp/ghost-overlay.log

case "$DIR" in
  */ghost-overlay) cd "$HOME" && rm -rf "$DIR" ;;
  *) echo "Folder name is not ghost-overlay, so I left it in place: $DIR" ;;
esac

echo "Done. Ghost Overlay has been removed."
echo "Optional: remove it from System Settings > Privacy & Security (Microphone, Screen Recording)."
