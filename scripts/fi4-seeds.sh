#!/bin/bash
# Many matches instead of one: scripts/fi4-seeds.sh <dir-A> <dir-B> "<seeds>" [env-A] [env-B]   (default seeds 1..8)
# For each seed runs A then B back to back (same host load), ticks 4801..5400, and prints per run: total, pathfinder and rest ms/tick (scrapMatchTick.ts), then the mean over seeds.
# A single seed is one chaotic game (the AI's choices fork with any rule), so the gate is judged on the mean over seeds and on the rest column.
# env-A / env-B are env assignments for the two runs, e.g. "SCRAP_OFF=1" to run the branch without wrecks.
set -u
A=$1; B=$2; SEEDS=${3:-"1 2 3 4 5 6 7 8"}; EA=${4:-X=0}; EB=${5:-X=0}
parse() { sed -E 's/.*mean ([0-9.]+) path ([0-9.]+) rest ([0-9.]+) .*/\1 \2 \3/'; }
n=0; t1=0; p1=0; r1=0; t2=0; p2=0; r2=0
for s in $SEEDS; do
  read -r a1 a2 a3 <<<"$(cd "$A" && env "$EA" npx tsx packages/mapkit/cli/scrapMatchTick.ts "$s" | parse)"
  read -r b1 b2 b3 <<<"$(cd "$B" && env "$EB" npx tsx packages/mapkit/cli/scrapMatchTick.ts "$s" | parse)"
  echo "seed $s: A total $a1 path $a2 rest $a3 | B total $b1 path $b2 rest $b3 | load $(uptime | sed -E 's/.*load averages?: //')"
  t1=$(echo "$t1 + $a1" | bc -l); p1=$(echo "$p1 + $a2" | bc -l); r1=$(echo "$r1 + $a3" | bc -l)
  t2=$(echo "$t2 + $b1" | bc -l); p2=$(echo "$p2 + $b2" | bc -l); r2=$(echo "$r2 + $b3" | bc -l)
  n=$((n + 1))
done
f() { echo "$1 / $n" | bc -l | cut -c1-6; }
echo "mean over $n seeds: A total $(f $t1) path $(f $p1) rest $(f $r1) | B total $(f $t2) path $(f $p2) rest $(f $r2) | B/A total $(echo "$t2 / $t1" | bc -l | cut -c1-5) rest $(echo "$r2 / $r1" | bc -l | cut -c1-5)"
