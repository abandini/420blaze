#!/usr/bin/env bash
# stage.sh — copy the pull machinery (scripts only, never the workbooks) into a working directory.
#   bash stage.sh <dest>                 local copy, e.g. a scratch dir for a test run
#   bash stage.sh auto1@host:~/420blaze-pull/terrasana   remote (rsync over ssh)
# The copy is what pull.mjs runs against (--workdir). Builders write their xlsx into it, so the
# production terrasana/ in the repo is never touched by a code-job run.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${1:?dest required}"
case "$DEST" in *:*) ;; *) mkdir -p "$DEST";; esac
rsync -a --delete-excluded \
  --include='_*.py' --include='_*.js' --include='_run_counts.json' --include='README.md' \
  --include='pw/' --include='pw/*.mjs' --include='pw/*.js' --include='pw/*.json' --include='pw/*.sh' --include='pw/*.py' --include='pw/*.plist' --include='pw/*.md' --include='pw/.gitignore' \
  --exclude='pw/node_modules' --exclude='pw/out' --exclude='pw/profile' --exclude='pw/mini' \
  --exclude='*' \
  "$SRC/" "$DEST/"
echo "staged $SRC -> $DEST"
