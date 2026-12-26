# Targeting (`Targeting.find`)

**Owner:** WP-C · **Status:** ported for auto-acquire · **Phase:** n/a (service)
**Zero Hour source:** `AIUpdateInterface::getMoodTarget` (scan range semantics [unverified: confirmed by plan 6.2 only]) · **Plan:** 6.2
Code: `combat/targeting.ts`

## What it does
`find(obj, range, query?)` returns the closest enemy the seeker can attack with some weapon, within `range` of its centre, ordered by (distance^2, id). It does not check weapon range; the AI approaches.

## Behaviour
- T1 Candidates come from `partition.closest(pos, range, 'center2d', filter)`.
- T2 Filter: not the seeker; not `destroyed` or `dying`; not kind `unattackable`; relationship `enemies`; `weapons.chooseFor` is not null; and the optional `query.filter`.
- T3 A seeker without a `weapons` slot finds nothing.

## Vectors
`targeting.test.ts`: range 140 edge included/excluded, equal distance goes to the lower id, allies/neutrals/dying/unattackable/air (no anti-air) excluded.
| Vector | Pins | Fails when |
|---|---|---|
| edge at exactly the range | T1 inclusive | strictness changes |
| equal distance | ordering by id | tie rule changes |

## Not covered
Stealth, shroud (`visibleTo` is always true in M4), mood/aggressiveness, threat scoring.
