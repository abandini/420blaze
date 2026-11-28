#!/usr/bin/env bash
# run.sh — launchd entry point for the code job on the Mac mini (com.420blazin.pw-pull).
# Runs pull.mjs HEADED against the staged copy in ~/420blaze-pull/terrasana. Headed is not optional:
# Dutchie's Cloudflare front returns 403 "Attention Required" to headless Chrome and JSON to a real
# window from the same machine (measured 2026-11-28), so this must run inside the logged-in GUI
# session (launchd gui/<uid> domain), never over a bare ssh shell.
set -uo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
WORK="${PW_WORKDIR:-$HOME/420blaze-pull/terrasana}"
PW="$WORK/pw"
LOGDIR="$PW/out"; mkdir -p "$LOGDIR"
LOCK="$PW/.run.lock"
PY="$(command -v python3.11 || command -v python3)"
if [ -e "$LOCK" ] && kill -0 "$(cat "$LOCK" 2>/dev/null)" 2>/dev/null; then
  echo "[$(date '+%F %T')] another pull is running (pid $(cat "$LOCK")); skipping" >> "$LOGDIR/run.sh.log"; exit 0
fi
echo $$ > "$LOCK"; trap 'rm -f "$LOCK"' EXIT
cd "$PW" || exit 1
echo "[$(date '+%F %T')] start jobs=${PW_JOBS:-flower,swfl,edibles,story} python=$PY" >> "$LOGDIR/run.sh.log"
node pull.mjs --workdir "$WORK" --jobs "${PW_JOBS:-flower,swfl,edibles,story}" --channel chrome --python "$PY" --out "$LOGDIR" ${PW_EXTRA:-} >> "$LOGDIR/run.sh.log" 2>&1
rc=$?
echo "[$(date '+%F %T')] end rc=$rc" >> "$LOGDIR/run.sh.log"
exit $rc
