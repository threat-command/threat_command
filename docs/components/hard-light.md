# Component: `hardLight` (`docs/components/hard-light.md`)

**Owner:** 2050 FI-7 A2 (Hardline) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour hashes are unchanged).

## What it does

A wall that stops direct fire. Most 2050 weapons are instant-hit (no projectile object flies), so the projectile collision pass never saw the Hardline wall and a gun fired across the line hurt its victim as if nothing stood there (solar.io's report, a river bridge, 30:59).

A direct health shot (`isDirectHealthShot`: no radius, not flame, poison, radiation, subdual or healing) by an enemy of the wall's owner at a ground victim is taken by the wall instead when the straight line from shooter to victim crosses the wall's footprint (a box, `majorRadius` along its facing, `minorRadius` across). The wall takes the hit through its own armour (600 health), so it can be shot down. The nearest wall along the line takes the shot. A dead, unfinished or disabled wall stops nothing.

**Not stopped (a design call, solar.io may override):** area and arcing fire (shells, rockets and missiles have a radius; those that fly as projectile objects already hit the wall through the collide pass), any shot by or at an aircraft (the wall is 20 high), the owner's and its allies' own shots (hard light lets friendly fire out), a shooter standing inside the wall's footprint, and a shot already in the air when its shooter died (the shooter's position is gone).

## Configuration

None (`{}`). Hosted by `u2050.HardlineWall` (`tools/content/archetypes/abilities.json`, `hardline`).

## State

None, no random draw; the only trig is `dmath`. Seam: `dealWeaponDamage` (`combat/radiusDamage.ts`) asks `hardLightFor` only in a world where some object carries the component.

## Tests

`packages/sim/scenarios/u2050/powers/argent/hardline-shot.json`: a Kiln Ram across the line from an unarmed Mender does not hurt it while the walls stand and does once they are gone. `tools/content/tests/fi7-a2.scenario.test.ts` replays it, restores checkpoints, and removes the component (the Mender dies, named check).
