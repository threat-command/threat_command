# Weapon (runtime and bonuses)

**Owner:** WP-C · **Status:** partial (leech range, lasers, auto-reload-when-idle not ported) · **Phase:** normal
**Zero Hour source:** `Weapon.cpp` getStatus 2760, reloadWithBonus 1901, privateFireWeapon 2481, fireWeaponTemplate 762, getDelayBetweenShots 499, range 2159 · **Plan:** 3.5, 6.2
Code: `combat/weapon.ts`, `combat/bonuses.ts`, `combat/weaponSet.ts`, `combat/delayedDamage.ts`

## What it does
Each weapon slot has ammo and a fire gate. `fire` spends a round, then either waits the delay between shots or, after the last round of a clip, reloads. Damage is dealt at once, after distance/speed ticks, or by a projectile object.

## Configuration (`WeaponDef`, sim units)
`range`, `minRange`, `projectile`, `speed` (per tick), `minDelayTicks/maxDelayTicks` (ms -> `ceil(ms*3/100)`), `clipSize` (0 = unlimited), `clipReloadTicks`, `autoReload`, `preAttackTicks/Type`, `targets[]`, `scatterRadius`, `scatterRadiusVsInfantry`, `native.scatter.targets` / `targetScalar`, `native.historicBonus` (`timeTicks`, `radius`, `count`, `weapon`), `shotsPerBarrel`, `bonuses[]`.

## State (hashed)
Per slot: def id, ammo, `whenCanFireAgain`, `whenPreAttackFinished`, `lastFireTick`, waiting kind, barrel, shots for barrel, consecutive shots, last target. Component: shots fired, set index, pre-attack state, flag sets. A weapon with a scatter pattern also hashes its unused target indices. The combat service hashes the historic hit record (weapon id, then tick and place of each hit) once any historic-bonus weapon has blasted.

## Behaviour
- R1 Ready: `tick >= whenCanFireAgain` and ammo > 0; status order: pre-attack, out of ammo, ready, waiting (between shots or reloading).
- R2 Delay between shots: single value, or uniform integer from the logic RNG for a range; divided by the rate-of-fire bonus and floored (mutation 9 multiplies).
- R3 After the LAST round of a clip the weapon reloads (`floor(clipReloadTicks / rateOfFire)`) instead of waiting the delay (mutation 8 skips it); `autoReload no` stays empty. Clip 2, 9 ticks, 60 reload fires at 0, 9, 69, 78, 138, 147.
- R4 Bonuses: every field starts at 1; each active condition in the global table then the weapon's own table adds `multiplier - 1`.
- R5 Range: gap between the two 2D bounding circles (box circle = sqrt(major^2 + minor^2)); in range when `min' <= gap <= max'` with `max' = max(0, range * rangeBonus - 2.5)` and `min' = max(0, minRange - 2.5)` (EA `RATIONALIZE_ATTACK_RANGE`). Mutation 7 uses the centre distance.
- R6 Scatter: only when `scatterRadius > 0`, or `scatterRadiusVsInfantry > 0` and the victim is infantry: radius = `rng.real(0, R)`, angle = `rng.real(0, 2 pi)` (R includes the infantry part), applied to the projectile's destination; the projectile then no longer follows the victim.
- R6b Scatter targets (`ScatterTarget`, `ScatterTargetScalar`; Weapon.cpp 1888, 2608): each reload (and a raised clip) lists every pattern index as unused. While the list is not empty a shot draws one index with `rng.int(0, n - 1)` (also when one is left), aims at the target's position plus that offset times the scalar (z from the ground), with no victim object, and removes the index (the last moves into its place). When the clip has used them all, shots aim as usual. The scatter radius, if any, then applies on top. Scud Storm: 9 offsets x 120; Comanche pods: 20 x 50.
- R7 No projectile: delay = 3D distance(firer, victim positions) / speed ticks; under 1 tick: now; else queued for `ceil`. 999999 per second is instant.
- R8 Projectile: a projectile object is created at the firer's centre and launched at the (scattered) aim point; its detonation does the blast.
- R9 Pre-attack: `perShot` always, `perClip` only when the clip is full, `perAttack` only for the first shot at a target; starts only once the weapon could otherwise fire.
- R10 Model conditions: `firingX` on the firing tick, `betweenFiringShotsX`, `reloadingX`, `preattackX`.
- R11 Historic bonus (`HistoricBonusTime/Radius/Count/Weapon`; Weapon.cpp 1240): every blast of a weapon that has one (`combat/historicBonus.ts`, called first in `dealWeaponDamage`) counts the earlier blasts of the same weapon, by any firer, within `radius` (2D) and `timeTicks`; with `count - 1` or more the bonus weapon is fired from the blast's source at the blast's place (a fresh weapon, no range test; a projectile weapon launches its projectile, any other deals its damage and runs its `fireOcl`) and the record is cleared, otherwise the blast is recorded. EA also trims by the global `HistoricDamageLimit` (5000 ms in the stock data, not carried into the ruleset): hits older than the weapon's own window are dropped instead, which gives the same result while the limit is the larger. Stock: napalm missiles (3 s, 100, 8) and the Inferno Cannon (3 s, 20, 3). In Zero Hour the bonus weapons deal no damage of their own and make the fire field through `fireOcl`, which runs for every pack's weapons (docs/plans/2050-projectiles.md 3.2). EA fires a projectile weapon's blast with the projectile as the source (`handleProjectileDetonation(.., obj, ..)`), so the bonus weapon's `fireOcl` is created at the blast, which is where the firestorm appears; a weapon that deals its damage directly has its firer as source and the list is created there. Scenario `zh.m6b-c-inferno-firestorm`.

## Interactions
Slots: fills `weapons` (with `obj.slots.weapons` extended by `CombatWeaponsSlot`); creates projectile objects. Hook `onVeterancy`. Events `weaponFired`, `projectileLaunched`. Pending delayed damage is hashed by the `Combat` service.

## Vectors
`tests/vectors/weapon.json`: `schedule` (7 clip/delay/reload/bonus cases with fire ticks), `range` (centre offsets 183.5 in, 183.6 out; min range), `damageDelay` (instant, 20 ticks at 300/s over 197).
| Vector | Pins | Fails when |
|---|---|---|
| schedule clip 2 | R3 | mutation 8 |
| schedule veteran/elite/hero | R2, R4 | mutation 9 |
| range centreOffset | R5 | mutation 7 |
| damageDelay | R7 | rounding changes |

## Projectile collision
The weapon's native field `projectileCollidesWith` (a list of flag names; the importer's default is `structures`, EA's too) is read by `combat/projectileCollide.ts` when the projectile touches something: see `projectile-dumb.md` P7.

## Not covered
Leech range, contact weapons, lasers and stream weapons, `autoReloadWhenIdle`, projectile exhaust.
