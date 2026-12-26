# Component: `projectileStream` (`docs/components/projectile-stream.md`)

**Owner:** WP-C · **Status:** ported (drawing is the client's) · **Phase:** normal
**Zero Hour module:** `ProjectileStreamUpdate` (`ProjectileStreamUpdate.cpp:47-207`) · **Plan:** `docs/plans/milestone-6b.md` 5.10

## What it does

The Dragon's flame and the Inferno cannon's burst are a line drawn through the projectiles in flight. A weapon with a stream (the weapon's native field `projectileStreamName`, from the INI's `ProjectileStreamName`) makes one stream object per firer and weapon slot; each projectile it launches is added; the object only remembers their ids and the client draws `points()`.

## Configuration

None (`{}`). The weapon carries the template name.

## State (hashed)

the ids (0 = a hole), owner, target object, target position.

## Behaviour

- R1 *Add* (`combat/projectileStream.ts` `trackProjectileStream`, called by `weaponSet.fireAt` after a projectile launch): the first projectile fixes the owner; a victim other than the last target (or a new target position) inserts a hole so the drawn line breaks; the list is a ring of 20 (19 usable).
- R2 *Update:* chews dead ids off the front (holes in the middle stay); dies when no projectile is left and the owner is dead (an empty stream sleeps 15 ticks at a time; a new projectile wakes it).
- R3 *Points:* the projectiles' positions, holes as (0, 0, 0); near a vehicle owner a point is lifted to the roof.

## Collision

The stream object itself never collides with anything in EA: its line is drawn through the projectiles, and each flame is a missile (`ai.missile`, `TryToFollowTarget = No`, `GarrisonHitKill*`) that collides on its own (`missile.md` C1) with whatever its weapon's `ProjectileCollidesWith` names. That is what makes the Dragon burn: before the collide pass handled projectiles the flames flew through the target and no flame ever hit (`zh/m6b-c-dragon`). A flame that has hit is destroyed, so the stream's list loses it from the front as usual.

## Vectors

`tests/fire/firestorm.test.ts` ("projectileStream": one stream per firer, a hole on a target change, death with the firer), scenario `m6b-c-dragon`.
