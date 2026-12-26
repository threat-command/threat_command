#!/bin/bash
# Refreshes packages/reporter/src from the report-intake checkout (packages/reporter/VENDORED.md).
# REPORT_INTAKE_DIR: the report-intake checkout (default: ../report-intake next to this repo).
set -euo pipefail
REPO="$(cd "$(dirname "$0")/.." && pwd)"
SRC_ROOT="${REPORT_INTAKE_DIR:-$REPO/../report-intake}"
SRC="$SRC_ROOT/reporter/src"
[[ -d "$SRC" ]] || { echo "sync-reporter: no $SRC (set REPORT_INTAKE_DIR to the report-intake checkout)" >&2; exit 1; }
DEST="$REPO/packages/reporter"
rm -f "$DEST"/src/*.ts
mkdir -p "$DEST/src"
cp "$SRC"/*.ts "$DEST/src/"
{ git -C "$SRC_ROOT" rev-parse HEAD 2>/dev/null || echo unknown; } > "$DEST/UPSTREAM"
echo "sync-reporter: copied $(ls "$DEST/src" | wc -l | tr -d ' ') files from $SRC (upstream $(cut -c1-10 "$DEST/UPSTREAM"))"
