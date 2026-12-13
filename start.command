#!/bin/bash
# Mac launcher: double-click to start the planner.
cd "$(dirname "$0")" || exit 1
if command -v python3 >/dev/null 2>&1; then
  python3 run.py "$@"
else
  echo "Python 3 was not found on this Mac."
  echo "Install it from https://www.python.org/downloads/ and then double-click start.command again."
fi
echo
read -r -p "Press Enter to close this window."
