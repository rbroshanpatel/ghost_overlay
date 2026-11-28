#!/bin/bash
# Double-click to start Ghost Overlay. The first run installs what it needs (1-2 min).
cd "$(dirname "$0")" || exit 1
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1

pause() { read -n 1 -s -r -p "Press any key to close this window."; echo; }

if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js is not installed."
  echo "Install the LTS version from https://nodejs.org and double-click this file again."
  pause
  exit 1
fi

if [ ! -d node_modules/electron ]; then
  echo "First run: installing Electron. This takes a minute or two..."
  if ! npm install; then
    echo "Install failed. Check your internet connection and try again."
    pause
    exit 1
  fi
fi

if pgrep -f "ghost-overlay/node_modules/electron" >/dev/null 2>&1; then
  echo "Ghost Overlay is already running. Press Ctrl+Opt+H to show it."
  pause
  exit 0
fi

nohup npm start >/tmp/ghost-overlay.log 2>&1 &
disown
echo "Ghost Overlay is starting. You can close this window."
echo "Show/hide: Ctrl+Opt+H     Quit: Ctrl+Opt+Q"
echo "If nothing appears, see /tmp/ghost-overlay.log"
sleep 2
