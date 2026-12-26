# Experience / veterancy (`experience` component)

**Owner:** WP-C · **Status:** ported (experience sinks and the built-in veterancy upgrades are M5) · **Phase:** normal
**Zero Hour source:** `ExperienceTracker.cpp`, `Object.cpp:2914` scoreTheKill, `:3088` onVeterancyLevelChanged, `ActiveBody.cpp:1412` · **Plan:** 3.5, 6.2
Code: `combat/experience.ts`, `combat/body.ts` (`scoreTheKill`)

## What it does
Tracks experience points and the veterancy level (regular, veteran, elite, heroic), earns points from kills, and tells the rest of the object when the level changes. Synthesised from the object's `experience {value[4], required[4], trainable}`.

## Configuration
`value[level]` (what a killer earns for destroying THIS object at that level), `required[level]` (total points at which the level starts), `trainable`.

## State (hashed)
Level `u8`, points `f64`, scalar `f64`.

## Behaviour
- V1 A kill by an enemy of a non-construction victim adds `trunc(victim.value[victimLevel] * killer.scalar)` to a trainable killer. Allies and neutrals earn nothing.
- V2 Level = the highest with `points >= required[level]`; a change emits `veterancyChanged` and calls `world.notifyVeterancy`.
- V3 `setLevel` puts points at that level's minimum and changes the level (works downward too).
- V4 Effects of a level: body max health bonus (body R9), armour flag, weapon set flag and weapon bonus conditions (`veteran/elite/hero`: rate of fire 120/140/160%, damage 110/120/130%), model conditions `weaponsetVeteran/Elite/Hero`.
- V5 Plan fixture: Crusader values 100/100/200/400, required 0/200/300/600: two regular kills veteran, three elite, six heroic.

## Vectors
`experience.test.ts`: kill sequence levels `regular, veteran, elite, elite, elite, heroic`; victim worth 100/100/200/400 by level; scalar 1.5 gives 150, 33 gives 49.
| Vector | Pins | Fails when |
|---|---|---|
| kill sequence | V2 thresholds | mutation E1 (`>` for `>=`) |
| ally kills earn nothing | V1 | mutation E2 |
| 480 -> 576 health | V4/body R9 | mutation E3 |

## Not covered
Experience sinks (`experienceSink`), built-in veterancy upgrade grants (M5), `gainExpForLevel`.
