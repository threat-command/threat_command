# Component: `escortLaser` (`docs/components/escort-laser.md`)

**Owner:** 2050 (Argent, generals build C2) · **Status:** ported (beam is skin) · **Phase:** normal
**Zero Hour module:** none. The class is the `pointDefenseLaser` class (`docs/components/point-defense.md`, `combat/pointDefense.ts`) with one narrowing rule.

## What it does

The Vigil's roof laser. It scans and fires exactly like the point-defence laser (same config, same state, same hash fields), but it guards its neighbours, not its carrier: it shoots an enemy projectile of a listed kind only when that shot was aimed at ANOTHER friendly unit (the same owner or an ally) that stands within `scanRange` of the carrier. A shot aimed at the carrier, at the ground, or at an enemy's own unit is left alone. The enemy's answer is to shoot the Vigil first.

## Configuration (`EscortLaserConfig`)

The fields of `PointDefenseLaserConfig` (`weapon`, `primaryTargetTypes`, `secondaryTargetTypes`, `scanRateMs`, `scanRange`, `predictTargetVelocityFactor`). Only 2050 content names the type, so no Zero Hour object is touched.

## Behaviour

- R1 *Which shots.* The point-defence scan's own tests first (an enemy projectile of a primary type in `scanRange`, seen, in line for the weapon's `targets`), then the escort rule: the projectile's `intendedVictim` is a live friendly unit other than the carrier, and the victim stands within `scanRange` (centre distance) of the carrier.
- R2 *Intended victim.* A projectile remembers the object its shooter chose (`ProjectileLaunch.aimedAt`), also for a scattered shell whose flight has no victim. It is read, never hashed, and it steers nothing.
- R3 *Everything else* (cadence, range, reload, the shot and its event) is the point-defence laser's.

## Vectors

Scenario `u2050.argent.vigil-point-defence` (a Vigil, an Anvil 80 east of it, a Longbow firing at each; the Anvil is untouched, the Vigil is hit). `tools/content/tests/argentC2.scenario.test.ts` runs it again with the laser removed and with the laser turned back into the plain point-defence laser; each must fail on a named check.
