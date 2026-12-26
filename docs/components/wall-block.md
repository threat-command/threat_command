# Wall block (`combat/wallBlock.ts`)

**Owner:** 2050 · **Status:** ported · **Zero Hour module:** none (2050 weapons only: the id prefix `u2050.`, so Zero Hour and the test-native rules never reach it and hash as before).

## What it does

Most 2050 weapons are instant-hit: `def.projectile === null`, and `fireAt` (`combat/weaponSet.ts`) deals the damage to the victim after distance / speed ticks. Nothing flies, so the collide pass
(`combat/projectileCollide.ts`) that makes a projectile explode on a structure in its way never sees a wall, and a tank shot straight through a Vigil Projector wall.

Now the shot gets the answer a projectile gets. If the straight line from the firer's centre to the aim point crosses the volume of a standing `defensiveWall`, the shot ends on the wall, where the line
enters it, and the wall takes the hit as the primary victim (its armour, friendly fire and the rest of the damage path apply; a weapon with a radius blasts there). The nearest wall along the line wins.

- **Side rule: the projectile's** (`shouldProjectileCollideWith`, the weapon's `projectileCollidesWith` mask, `structures` for every 2050 weapon): a wall of the firer's own player is passed (unless the
  mask lists `controlledStructures`); any other player's wall, an ally's or neutral's too, stops the shot. With friendly fire off an ally's wall takes the shot and is not hurt by it.
- **Height: the projectile's** (the 3D shape test): the wall is a volume from its base up by its height (20 for the Vigil and Hardline walls, 12 for a Tank Trap). A line from or to an
  aircraft passes over it where it is above that, and is stopped where it comes down inside it.
- **Not stopped:** a wall that is dead, dying or under construction; a wall that carries `hardLight` (the Hardline wall keeps its own, narrower rule, `combat/hardLight.ts`); the victim itself; a wall the
  firer stands inside; suicide weapons (`damageDealtAtSelfPosition`); every shot that flies as a projectile object (the collide pass already decides those: guided missiles, unguided rockets and
  ballistic missiles explode on the wall, a lobbed artillery shell passes over it).
- **The Tank Trap** is a `defensiveWall` like the others for shots: its `infantryPass` component (`docs/components/infantry-pass.md`) changes only who may walk through it, not what it does to a shot.
- **Pierce:** the Needle's and the Rail Battery's `pierce` runs the line on past the wall from the hit, so a rail shot hurts the wall and what stands behind it.

## State

None, no random draw. The line is read from the world at the moment of the shot; the wall is found with `partition.inRange` around the line's midpoint.

## Tests

`packages/sim/tests/combat/wallBlock.test.ts`: an Anvil shooting a Tinker behind a Vigil wall hits the wall until it is gone, then the Tinker; a side shot and a shot past the wall's end hit; the firer's own wall
passes its shots; a helicopter above passes over; one test for each delivery type of the rules. Scenario `u2050.abilities.vigil-projector` pins the end to end result (820 health to tick 1340).
