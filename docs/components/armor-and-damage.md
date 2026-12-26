# Armour, damage and radius damage

**Owner:** WP-C · **Status:** ported · **Phase:** n/a (data and functions)
**Zero Hour source:** `Armor.cpp:62` adjustDamage, `Weapon.cpp:1221` dealDamageInternal, `Damage.h` · **Plan:** 3.5, 6.2
Code: `combat/armor.ts`, `combat/damage.ts`, `combat/radiusDamage.ts`, `combat/data.ts`

## What it does
Armour multiplies damage per damage type. A weapon's blast hurts every object whose 3D bounding sphere is within its radius, with primary damage close in and secondary damage farther out.

## Configuration
`ArmorDef.coefficients[damageType]` (multiplier, absent = 1; built from `damagePercent / 100`). Weapon: `primaryDamage/Radius`, `secondaryDamage/Radius`, `damageType`, `deathType`, `affects[]` (`allies enemies neutrals self suicide notSimilar notAirborne`), bonuses `damage`, `radius`.

## Behaviour
- A1 `adjust = damage * coefficient`, floored at 0. `unresistable` and `subdualUnresistable` skip armour.
- A2 Blast centre: the primary victim's position when there is one, else the given point.
- A3 Candidates: objects with bounding-sphere distance (centre at position + z delta, radius per geometry, never negative) <= `max(primaryRadius, secondaryRadius) * radiusBonus`. Radius 0: only the primary victim.
- A4 Amount: distance^2 <= (primaryRadius * radiusBonus)^2 gives `primaryDamage * damageBonus`, else secondary. The primary victim sits at distance 0, so it takes primary damage (mutation 11 swaps the two).
- A5 Filters apply to every candidate except the primary victim: the firer and its projectile are skipped unless `self`; same-template allies with `notSimilar`; airborne with `notAirborne`; relationship must be listed (`allies`, `enemies`, `neutrals`). With `suicide`, the firer takes 999999.
- A6 Damage is attributed to the firer (the launcher when a projectile detonates). If the source object is gone, the stored source player is used for the relationship test (EA skips the filters; this is a deliberate difference).

## Vectors
`tests/vectors/armor.json` (`adjust`): armour-piercing 60 -> 60; small arms 40 at 25% -> 10; explosion 30 at 50% -> 15; unlisted flame 20 -> 20; unresistable 100 at "10%" -> 100; subdualUnresistable 100 -> 100; negative coefficient -> 0.
| Vector | Pins | Fails when |
|---|---|---|
| armor.json adjust unresistable | A1 | mutation 10 |
| radiusDamage.test distance table | A3/A4 edges (centre 5, 6, 6.2, 11, 11.2 of sphere radius 1) | radius or inclusive comparison changes |
| "target at the centre takes primary" | A4 | mutation 11 (also every TTK row with a splash weapon) |
| relationship tests | A5 | filters removed |

## Not covered
Shock waves, cone damage (`radiusDamageAngle`), `damageDealtAtSelfPosition`, lasers. (Historic bonus weapons: weapon.md R11.)

## 2050: the `stripped` status (FI-7 S1)

An object with the status `stripped` (set only by the Drone Cloud's aura, `drone-cloud.md`) takes at least the full damage of every type: `ActiveBody.attemptDamage` and `armorAdjust` raise a multiplier below 1 to 1. A weakness (above 1) stays, healing is untouched. No Zero Hour object has the status.
