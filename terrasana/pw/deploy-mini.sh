#!/usr/bin/env bash
# deploy-mini.sh — stage the pull machinery on the Mac mini and (re)install the launchd job.
#   bash deploy-mini.sh            stage + npm install + plist (idempotent)
#   bash deploy-mini.sh kick       ...and start a run right now (headed, in the mini's GUI session)
set -euo pipefail
HOST="${MINI_HOST:-auto1@100.87.157.29}"
REMOTE="${MINI_DIR:-~/420blaze-pull/terrasana}"
HERE="$(cd "$(dirname "$0")" && pwd)"
KICK="${1:-}"
bash "$HERE/stage.sh" "$HOST:$REMOTE"
ssh "$HOST" "REMOTE='$REMOTE' KICK='$KICK' zsh -ls" <<'REMOTE_EOF'
set -e
eval "cd $REMOTE/pw"
mkdir -p out ../_scratch/edibles_pull
npm install --no-fund --no-audit >/dev/null 2>&1 && echo "npm ok (playwright $(node -e 'console.log(require("playwright/package.json").version)'))"
python3.11 -c "import openpyxl" 2>/dev/null || python3.11 -m pip install --user --quiet openpyxl
python3.11 -c "import openpyxl; print('openpyxl', openpyxl.__version__)"
mkdir -p ~/Library/LaunchAgents
cp com.420blazin.pw-pull.plist ~/Library/LaunchAgents/
launchctl bootout "gui/$(id -u)/com.420blazin.pw-pull" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/com.420blazin.pw-pull.plist
launchctl print "gui/$(id -u)/com.420blazin.pw-pull" | grep -E "state =|program =|last exit" | head -5
if [ "$KICK" = "kick" ]; then launchctl kickstart -k "gui/$(id -u)/com.420blazin.pw-pull" && echo "kicked"; fi
REMOTE_EOF
