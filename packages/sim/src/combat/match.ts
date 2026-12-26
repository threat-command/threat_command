// Owner: WP-C. Best-match selection of an armour or weapon set from condition flags (EA SparseMatchFinder.h:123):
// the most conditions in common wins, ties go to the set with the fewest conditions the object does not have, and
// remaining ties to the earlier set. A set with no conditions is the default and matches with 0 in common.

/** Index of the best set for the given active conditions, or -1 when there are no sets. */
export function bestMatch(sets: readonly (readonly string[])[], active: ReadonlySet<string>): number {
  let best = -1;
  let bestCommon = 0;
  let bestExtra = 999;
  for (let i = 0; i < sets.length; i++) {
    const conds = sets[i] as readonly string[];
    let common = 0;
    let extra = 0;
    for (const c of conds) {
      if (active.has(c)) common++;
      else extra++;
    }
    if (common > bestCommon || (common >= bestCommon && extra < bestExtra)) {
      best = i;
      bestCommon = common;
      bestExtra = extra;
    }
  }
  return best;
}
