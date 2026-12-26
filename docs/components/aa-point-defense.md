# Component: `aaPointDefense` (`docs/components/aa-point-defense.md`)

**Owner:** 2050 (Argent pass, card B2) · **Status:** ported (the shot is skin) · **Phase:** normal
**Zero Hour module:** none. The class is the Interceptor's (`docs/components/interceptor-defense.md`, `combat/pointDefense.ts`) with a narrower beat: it works only while no enemy aircraft is near.

## What it does

The second job of an anti-air unit that has no aircraft to shoot. While no enemy aircraft is within `clearRange` of the carrier, it shoots down an enemy projectile of a listed kind (artillery shell, ballistic missile, guided or unguided missile or rocket) that is aimed at the carrier or at a friendly unit or building within `scanRange` of it. With an enemy aircraft that near it does nothing, and the unit is the anti-air unit it always was. Carriers: the Argent Lumen (free shot), the Null Directive Packet (the shot spends its rocket).

## Configuration (`AaPointDefenseConfig`)

The fields of `InterceptorDefenseConfig` (`weapon`, `primaryTargetTypes`, `secondaryTargetTypes`, `scanRateMs`, `scanRange`, `predictTargetVelocityFactor`, `slot`) with `slot` allowed to be null (a free shot), plus `clearRange`. Lumen (`tools/content/archetypes/components.json`, `weapons.json` `lumenPointShot`): kinds `smallMissile`, `ballisticMissile`, `artilleryShell`; `scanRange` 230, `clearRange` 230, `slot` null; the shot's `range` 230 and `delayMs` 300. Packet (`u2050.Packet`, `weapons.json` `packetPointShot`): the same kinds; `scanRange` 220, `clearRange` 220, `slot` `primary` (its one rocket, a clip of 1 that reloads in 4 s); the shot's `range` 220 and `delayMs` 500, the rocket's own.

## Behaviour

- R1 *Which shots.* The Interceptor's guard rule (`interceptorDefense` R1): the projectile's intended victim is the carrier or a live friendly object within `scanRange`; a shot at the ground, at an enemy's object or at a friend farther away is left alone.
- R2 *Near.* `clearRange` is the carrier's own anti-air weapon range (Lumen 230; the same number as `scanRange` and the shot's range, pinned by `tests/combat/aaPointDefense.test.ts`): an enemy aircraft any nearer is one the weapon can fire at, so the weapon is for it. "Aircraft" is an enemy object that is airborne, of kind `aircraft`, not `unattackable`, not a projectile, and seen (a stealthed aircraft nobody has detected does not count). The rule reads the sky on every scan and again just before each shot; it keeps no state. A friendly aircraft, an aircraft farther than `clearRange`, an unattackable aircraft (the Nanite Cloud swarm, `u2050.DroneCloudSwarm`: no weapon can fire at it) and a drone do not switch the defence off.
- R3 *Drones.* A drone (kind `drone`: the Argent Swarm Drone, the only one the four factions field) is not an aircraft here. Both the Lumen's laser and the Packet's rocket already hit it as an airborne vehicle (measured on the real rules: a Lumen kills a Swarm Drone in under 150 ticks; a Packet with no aircraft near damages one, `tests/combat/aaPointDefense.test.ts`), so there is nothing to add to "engage drones"; the drone does not stop the point defence.
- R4 *The price.* With `slot` null the shot is free (a weapon with no clip). With a `slot`, each shot spends one round of that clip as `interceptorDefense` R2 does and the round that empties it starts the clip's reload; with no round ready it takes no shot.
- R5 *Off.* The module does not run while the carrier is disabled (EMP, Blackout, Contagion, Trojan) or under construction.
- R6 *Everything else* (scan cadence, the shot, the `weaponFired` event with slot `tertiary`, the four hashed fields) is the point-defence laser's.

## Vectors

`tests/combat/aaPointDefense.test.ts`, the Lumen and the Packet (a volley of five shells at a neighbour is shot down with no aircraft near; with an aircraft near it is not; an aircraft at 250 does not stop it and one at 220 does; a friendly aircraft and a drone do not; the defence is back when the aircraft is gone; shots at the ground, an enemy or a far friend are left alone; shell, ballistic and guided missile alike; the kinds come from the rules; disabled; the anti-air job still runs with an aircraft near), scenarios `argent/lumen-point-defence` and `argent/packet-point-defence` with `tools/content/tests/argentB2.scenario.test.ts` (mutations: no point defence; the clear radius removed; for the Packet also a free shot), and the computer's own Lumens and Packets in `packages/mapkit/tests/aiAaPointDefense.test.ts`.

## The computer

The sim runs the defence; the AI only has to field the unit. The Argent anti-air wave (a Lumen) no longer waits for an enemy aircraft: it is asked for from escalation 14 (`tools/content/ai/build-orders/argent.json`). The Null Directive's anti-air wave (3 to 5 Packets) still waits for an enemy aircraft (`requiresEnemyAir`), so the computer fields Packets only against a side that flies; without that gate the second job would happen against the Fray and the Null Directive too (measured on the real matches: Null Directive v Fray seed 3, 15 Packets built, 62 shots).

## Not covered

The look and sound of the interception (it reuses the laser kind's fire and impact effects). The Mesh's range bonus widens the Lumen's weapon but not `clearRange`, which is fixed at the base range.
