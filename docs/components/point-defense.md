# Component: `pointDefenseLaser` (`docs/components/point-defense.md`)

**Owner:** WP-C · **Status:** ported (beam is skin) · **Phase:** normal
**Zero Hour module:** `PointDefenseLaserUpdate` (`PointDefenseLaserUpdate.cpp:79-369`) · **Plan:** `docs/plans/milestone-6b.md` 5.8

## What it does

A short-range, fast-firing laser (Avenger, Paladin, Raptor, the Air Force Chinook, the Point-Defense Drone) that shoots incoming projectiles, and as a second choice other listed kinds. It scans a large radius every `ScanRate` ticks, remembers the best target and fires at it when it is within the weapon's range.

## Configuration (`PointDefenseLaserConfig`)

`weapon`, `primaryTargetTypes`, `secondaryTargetTypes` (kinds), `scanRate` (ticks), `scanRange`, `predictTargetVelocityFactor` (read and kept: EA's prediction recomputes the same distance, so it has no effect). Live content: `restart`.

## State (hashed)

`best` id, `nextScan`, `nextShot`, `inRange`.

## Behaviour

- R1 *Scan.* Closest enemy (relationship from the module's owner) within `scanRange` (centre distance) whose kinds match a primary type, else a secondary type; a non-airborne object is skipped when the weapon cannot hit the ground (`targets` lacks `ground`); stealthed + undetected + undisguised objects are skipped. Order of preference: closest primary in range, closest secondary in range, closest primary out of range, closest secondary out of range.
- R2 *Fire* (`fireWhenReady`): in range when the centre distance < the weapon's range; a target that left the range after being in it forces a new scan in 0-3 ticks; while the reload (`delayBetweenShots`) runs nothing fires; a shot is `weaponFired` (slot tertiary) plus the weapon's damage on the target (the beam is skin); the reload is the weapon's delay; a dead target forces a new scan in 0-3 ticks.
- R3 *Cadence.* Between scans only the tracked target is serviced; with nothing tracked the module sleeps until the next scan (the reload counter is brought forward by the sleep).

## Interactions

Reads the combat runtime's weapon table; no slot. Events: `weaponFired`; damage through `dealWeaponDamage`.

## Vectors

`tests/combat/pointDefense.test.ts` (first scan kills a missile in range, scan then fire on approach, a bomb and a far missile ignored, a friend's missile spared, the reload, secondary infantry only for a ground-capable weapon), scenario `m6b-c-point-defense`. Mutation 20 (every kind a primary target) fails "ignores a projectile whose kind is not a target type" and the scenario (bomb dead).

## Not covered

The beam / FX.
