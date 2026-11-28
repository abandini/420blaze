#!/usr/bin/env bash
# refresh-feeds.sh — rebuild the flower + edible data feeds from the source
# dispensary spreadsheets and, ONLY if the built JSON actually changed, commit +
# push. Cloudflare Pages auto-deploys the push to production (420blazin.com).
#
# Idempotent by design: the two build scripts are byte-for-byte deterministic, so
# identical source spreadsheets -> identical JSON -> no diff -> no commit -> no deploy.
# It "checks for new files" implicitly: a refreshed terrasana/*.xlsx changes the
# built JSON; an unchanged source produces no commit.
#
# Scheduled 3x daily (00:00, 06:00, 12:00) via launchd:
#   ~/Library/LaunchAgents/com.420blazin.refresh-feeds.plist
# Manual run:   bash scripts/refresh-feeds.sh
# Disable auto-push (rebuild + commit locally only): set PUSH=0 in the environment.
set -euo pipefail

REPO="/Users/billburkey/CascadeProjects/420blaze"
cd "$REPO"

# launchd hands us a minimal environment — pin a usable PATH for python3/git.
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:${PATH:-}"
PY="$(command -v python3)"
PUSH="${PUSH:-1}"

mkdir -p "$REPO/logs"
LOG="$REPO/logs/refresh-feeds.log"
log(){ echo "[$(date '+%Y-%m-%dT%H:%M:%S%z')] $*" | tee -a "$LOG"; }

log "=== refresh start (push=$PUSH) ==="

# Never operate off main — a stray branch push could deploy the wrong tree.
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if [ "$BRANCH" != "main" ]; then
  log "on branch '$BRANCH', not main — aborting (won't risk a surprise deploy)"
  exit 0
fi

# Explicit pause switch: `touch data/.refresh-hold` while editing sources/scripts,
# `rm` it when done. Prevents a scheduled run from building off half-synced input.
if [ -f data/.refresh-hold ]; then
  log "data/.refresh-hold present — paused (manual work in progress); skipping"
  exit 0
fi

# Stale fallback (2026-11-28): a workbook the Cowork tasks have not refreshed in 48 h is replaced
# by the Mac mini code job's fresher copy (scripts/sync-mini-workbooks.sh). Recent Cowork output is
# never touched. Never fatal: an unreachable mini just leaves things as they are. SYNC_MINI=0 disables.
if [ "${SYNC_MINI:-1}" = 1 ]; then bash scripts/sync-mini-workbooks.sh >>"$LOG" 2>&1 || log "sync-mini-workbooks returned $? (non-fatal)"; fi

# Rebuild. Flower FIRST: edibles inherit terpene profiles from the flower feed.
if ! "$PY" scripts/build-strain-data.py >>"$LOG" 2>&1; then log "flower build FAILED"; exit 1; fi
if ! "$PY" scripts/build-edible-data.py  >>"$LOG" 2>&1; then log "edibles build FAILED"; exit 1; fi

FILES=(data/strain-terpenes.json data/edible-products.json)

if git diff --quiet -- "${FILES[@]}"; then
  log "no data change — nothing to deploy"
  log "=== refresh done ==="
  exit 0
fi

# Validation gate: never ship an implausible feed (gutted count, big drop vs the
# deployed version, bad/blank date, corrupt JSON, empty names). On failure, restore
# the last-good committed feeds and bail — a bad build must not reach production.
if ! "$PY" scripts/validate-feeds.py >>"$LOG" 2>&1; then
  log "VALIDATION FAILED — refusing to commit/deploy; restoring last-good feeds"
  git checkout -- "${FILES[@]}" 2>>"$LOG" || true
  exit 1
fi

# Regenerate the crawlable JSON-LD (Dataset/ItemList) in the two JS tools from the
# validated feeds, so AI answer engines see current terpene rows. Deterministic —
# only the <!-- TOOL-SEO --> marker block changes. On failure, restore and bail.
TOOLHTML=(strain-finder.html edibles.html)
if ! "$PY" scripts/build-tool-seo.py >>"$LOG" 2>&1; then
  log "tool-seo build FAILED — restoring feeds + tool pages"
  git checkout -- "${FILES[@]}" "${TOOLHTML[@]}" 2>>"$LOG" || true
  exit 1
fi
FILES+=("${TOOLHTML[@]}")

# Commit the two data files + the regenerated tool pages. Explicit pathspec on both
# add and commit so any other uncommitted work in the tree can never ride along.
# A stale .git/index.lock (left by a killed git, or a session that exited mid-commit) made
# every add/commit below fail silently from 2026-09-09 to 2026-09-27 while this script still
# logged "committed". If the lock is older than 10 minutes and no git process is running, it
# is orphaned: remove it and say so. A live git process means a real concurrent operation —
# bail and let the next scheduled run try again.
# 2026-10-01: a stale HEAD.lock (left by the monthly playlist refresh) did the same thing
# to the commit step, so both lock files get the same treatment.
for LOCK in .git/index.lock .git/HEAD.lock; do
  [ -f "$LOCK" ] || continue
  if pgrep -fq "git (commit|add|push|rebase|merge|stash)"; then
    log "$LOCK present and a git process is running — skipping this run"; exit 0
  fi
  if [ -n "$(find "$LOCK" -mmin +10 2>/dev/null)" ]; then
    AGE="$(stat -f '%Sm' "$LOCK" 2>/dev/null || echo 'age >10 min')"
    rm -f "$LOCK" && log "removed stale $LOCK ($AGE)"
  else
    log "fresh $LOCK (<10 min) with no git process — waiting for next run"; exit 0
  fi
done
if ! git add -- "${FILES[@]}" >>"$LOG" 2>&1; then log "git add FAILED — see above"; exit 1; fi
SUMMARY="$("$PY" - <<'EOF'
import json
f=json.load(open('data/strain-terpenes.json')); e=json.load(open('data/edible-products.json'))
print(f"flower {f['count']} strains ({f['updated']}) · edibles {e['count']} ({e['updated']})")
EOF
)"
if ! git commit -q -m "data: scheduled feed refresh — $SUMMARY" \
              -m "Automated by scripts/refresh-feeds.sh. Source: terrasana/*.xlsx. Regenerates tool JSON-LD (Dataset/ItemList) so AI engines see current rows." \
              -- "${FILES[@]}" >>"$LOG" 2>&1; then
  log "git commit FAILED — see above; nothing deployed"; exit 1
fi
log "committed: $SUMMARY"

if [ "$PUSH" != "1" ]; then
  log "PUSH disabled — commit is local only"
  log "=== refresh done ==="
  exit 0
fi

if git push -q origin main >>"$LOG" 2>&1; then
  log "pushed to origin/main — Cloudflare Pages will auto-deploy"
else
  log "push FAILED (non-fast-forward or auth) — commit is local, will retry next run"
  exit 1
fi
log "=== refresh done ==="
