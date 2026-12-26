#!/bin/zsh
# Generate the maps "ours" is measured on: every layout family x 3 seeds at XL, roads some and many, 2 players; plus 4 players and the smaller sizes (52 maps).
# usage: tools/mapstats/gen_ours.sh [OUT_DIR] [GENERATOR_VERSION]    (defaults: .scratch/ours-u, the current generator)
# Output: OUT_DIR/<name>/ (gitignored; 1.5.0 folders also hold landuse.json). Run from the repo root.
out=${1:-.scratch/ours-u}
ver=${2:-}
extra=()
[ -n "$ver" ] && extra=(--generator-version $ver)
for layout in star ring fronts valley corridors scatter; do
  for seed in 1 2 3; do
    for roads in some many; do
      d=$out/${layout}-s${seed}-xl-${roads}
      [ -f $d/map.json ] || npm run -s map -- generate --palette u2050 --seed $seed --size XL --layout $layout --roads $roads $extra --out $d > /dev/null
    done
    d=$out/${layout}-s${seed}-xl-many-4p
    [ $seed -le 2 ] && { [ -f $d/map.json ] || npm run -s map -- generate --palette u2050 --seed $seed --size XL --players 4 --layout $layout --roads many $extra --out $d > /dev/null; }
  done
done
for size in S M L; do
  d=$out/star-s1-${size:l}-many
  [ -f $d/map.json ] || npm run -s map -- generate --palette u2050 --seed 1 --size $size --layout star --roads many $extra --out $d > /dev/null
done
ls $out | wc -l
