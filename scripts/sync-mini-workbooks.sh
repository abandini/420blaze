#!/usr/bin/env bash
# sync-mini-workbooks.sh — STALE-FALLBACK ONLY. For each feed workbook in terrasana/ that the Cowork
# tasks have not refreshed in MAX_AGE_H hours, copy the Mac mini code job's fresher copy
# (~/420blaze-pull/terrasana on auto1@mini, written nightly at 03:00 by com.420blazin.pw-pull).
#
# A workbook the Cowork tasks DID refresh recently is never touched, so the Claude Desktop tasks keep
# producing what the site ships and the week-long comparison stays clean. This only fills a hole:
# first case 2026-11-28, the SW Florida task has not written workbooks since 2026-09-27 and the
# Story task runs every few days. Everything copied is logged to logs/sync-mini.log and the
# validate-feeds gate in refresh-feeds.sh still decides whether a build ships.
#
#   bash scripts/sync-mini-workbooks.sh            # copy what is stale
#   DRY=1 bash scripts/sync-mini-workbooks.sh      # report only
#   SYNC_MINI=0 in the environment disables it from refresh-feeds.sh.
set -uo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
T="$REPO/terrasana"
HOST="${MINI_HOST:-auto1@100.87.157.29}"
REMOTE="${MINI_DIR:-420blaze-pull/terrasana}"
MAX_AGE_H="${MAX_AGE_H:-48}"
LOG="$REPO/logs/sync-mini.log"; mkdir -p "$REPO/logs"
log(){ echo "[$(date '+%Y-%m-%dT%H:%M:%S%z')] $*" | tee -a "$LOG"; }

now=$(date +%s); limit=$((MAX_AGE_H*3600))
stale=()
for f in "$T"/*.xlsx; do
  [ -f "$f" ] || continue
  age=$(( now - $(stat -f %m "$f") ))
  [ "$age" -gt "$limit" ] && stale+=("$(basename "$f")")
done
if [ ${#stale[@]} -eq 0 ]; then log "nothing stale (all workbooks < ${MAX_AGE_H}h old)"; exit 0; fi

# what the mini has, with mtimes (epoch) — one ssh call
listing=$(/usr/bin/ssh -o ConnectTimeout=10 -o BatchMode=yes "$HOST" "cd $REMOTE 2>/dev/null && stat -f '%m %N' *.xlsx 2>/dev/null") || { log "mini unreachable; leaving ${#stale[@]} stale workbook(s) as they are: ${stale[*]}"; exit 0; }

copied=0
for name in "${stale[@]}"; do
  rm_m=$(printf '%s\n' "$listing" | awk -v n="$name" '$2==n{print $1}')
  loc_m=$(stat -f %m "$T/$name")
  if [ -z "$rm_m" ]; then log "stale, mini has no copy: $name"; continue; fi
  if [ "$rm_m" -le "$loc_m" ]; then log "stale, mini copy not newer: $name"; continue; fi
  if [ "${DRY:-0}" = 1 ]; then log "DRY would copy $name (local $(date -r "$loc_m" +%F), mini $(date -r "$rm_m" +%F))"; continue; fi
  if /usr/bin/rsync -t -q "$HOST:$REMOTE/$name" "$T/$name.minitmp" && [ -s "$T/$name.minitmp" ]; then
    mv -f "$T/$name.minitmp" "$T/$name"
    log "copied from mini: $name (local was $(date -r "$loc_m" +%F), mini $(date -r "$rm_m" +'%F %H:%M'))"; copied=$((copied+1))
  else
    rm -f "$T/$name.minitmp"; log "copy FAILED: $name"
  fi
done
log "done: ${#stale[@]} stale, $copied copied"
