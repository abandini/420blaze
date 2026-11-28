#!/usr/bin/env bash
# fetch-mini.sh — pull the code job's workbooks and run logs from the mini into ./mini/ (gitignored),
# then print the comparison report. Run on the laptop.
set -euo pipefail
HOST="${MINI_HOST:-auto1@100.87.157.29}"
REMOTE="${MINI_DIR:-~/420blaze-pull/terrasana}"
HERE="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$HERE/mini/terrasana" "$HERE/mini/out"
rsync -a --include='*.xlsx' --include='_run_counts.json' --exclude='*' "$HOST:$REMOTE/" "$HERE/mini/terrasana/"
rsync -a --exclude='profile' "$HOST:$REMOTE/pw/out/" "$HERE/mini/out/"
python3 "$HERE/compare.py" --out "$HERE/mini/report-$(date +%F).md"
sed -n 1,80p "$HERE/mini/report-$(date +%F).md"
