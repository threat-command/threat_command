#!/bin/bash
# Median and quartiles of the per-seed B/A ratios from a scripts/fi4-seeds.sh log: scripts/fi4-summary.sh <log>
# The mean over seeds is dragged by a few seeds where one search floods (see scrapMatchTick.ts); the median per-seed ratio is not.
set -u
LOG=$1
q() { sort -n | awk '{a[NR]=$1} END {printf "median %.3f  p25 %.3f  p75 %.3f  (n=%d)\n", (NR%2 ? a[(NR+1)/2] : (a[NR/2]+a[NR/2+1])/2), a[int((NR+3)/4)], a[int((3*NR+1)/4)], NR}'; }
echo -n "total ms/tick, B/A per seed: "; grep '^seed' "$LOG" | awk '{print $13 / $5}' | q
echo -n "rest (no pathfinder), B/A:   "; grep '^seed' "$LOG" | awk '{print $17 / $9}' | q
