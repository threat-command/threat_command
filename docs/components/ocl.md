# Component: Object creation lists (`OclRuntime`, `death.spawn`) (`docs/components/ocl.md`)

**Owner:** WP-C · **Status:** ported (`deliverPayload` and `createDebris` are not run, see Not covered) · **Phase:** `death.spawn` is `normal`; the runtime is a service
**Zero Hour module:** `ObjectCreationList.cpp` (`GenericObjectCreationNugget::reallyCreate` 1315, `doStuffToObj` 931, `calcRandomForce` 599, `FireWeaponNugget` 129, `AttackNugget` 175, `ApplyRandomForceNugget` 619), `CreateObjectDie.cpp` · **Plan:** `docs/plans/milestone-5.md` sections 6.3

## What it does

`World.services.ocl.run(list, ctx)` runs the steps of a creation list in order at a position: it makes objects and places or throws them, fires a weapon, pushes the source object or sends it to attack. Callers: `death.spawn` (a unit leaves a wreck), the M4 slow death phases, `upgrade.spawn` (WP-A), the one-shot `spawn`, crates and the containers' payloads. `ctx` is `{ source, pos, yaw, owner, target? }`: the object the list is about (or `null`), where it is centred, the yaw the offset is turned by, the owner the new objects get, and an optional second object (the killer, the target of a weapon).

## Configuration (`gen.rules/2`)

The steps are `SimContent.ocls` (`OclStep`, built by `content/economy.ts` from the ruleset's `steps[]`; durations in ticks, health in fractions, spin rates in radians per tick, a rate of -1 meaning "not given"). `death.spawn` is `DeathSpawnConfig`: the die filter (`deathTypes`, `veterancyLevels`, `exemptStatus`, `requiredStatus`; an empty list means none), `ocl` and `transferPreviousHealth`.

## State

The runtime holds none. `death.spawn` holds none. The random draws are the logic stream's and are hashed with it.

## Behaviour

`run` first emits `oclRequested` when `ctx.source` is not null (the M4 event, kept), then runs each step. A list that does not exist makes nothing and draws nothing.

**createObject**, per object (`count` times), in this order:

- R1 *Gates.* `skipIfSignificantlyAirborne`: nothing when the source is higher than 9 x |gravity| above the ground (`Thing::isSignificantlyAboveTerrain`, Thing.cpp:332). `requiresLivePlayer`: nothing when the source owner owns no live object [unverified: EA tests `isPlayerActive`, which the sim has no flag for]. No numbers are drawn when a gate stops the step. An empty name list makes nothing.
- R2 *Container.* `putInContainer` makes that object first (returned first in the id list), gives it the owner, and every created object goes in if the container accepts it; the container itself gets the placement of the last step of R10 after the loop (reallyCreate 1333-1429).
- R3 *Pick.* `rng.int(0, names-1)` is drawn for every object, also when there is one name. A name the content lacks is skipped.
- R4 *Make.* The object is created for `ctx.owner`, completed (`buildComplete`), its `producer` is the source id, and with `preserveLayer` a source that is not on the ground gives its layer (not when there is a container).
- R5 *Spread.* `spreadFormation` draws `rng.real(minDistanceA, minDistanceB)` as the ring's inner radius and asks `findPositionAround(centre, ring up to maxDistance)`; the object is then placed from that point (reallyCreate 1395-1404).
- R6 *Lifetime.* When `maxLifetime > 0` the object's `lifetime` component takes the range (`LifetimeUpdate::setLifetimeRange`), counted from now; a list without one leaves the object's own lifetime.
- R7 *Offset.* The step's offset is turned by `ctx.yaw` and added to the placement point.
- R8 *Health.* `rng.real(minHealth, maxHealth)` is drawn whether or not the object has a body; a fraction other than 1 sets the health to that fraction of its maximum (`ActiveBody::setInitialHealth`; the initial health is taken as the maximum).
- R9 *Veterancy.* `inheritsVeterancy`: a trainable object takes the source's level.
- R10 *Dispositions*, each applied when listed, in this fixed order (doStuffToObj 1037-1263): `inheritVelocity` pushes the object with the source's velocity as a force; `likeExisting` sets the source's yaw and the point; `onGroundAligned` draws a random yaw `real(0, 2 pi)` and puts the object on the ground height of the point; `sendItOut` the same, then a force of `real(-h, h)` in x and y, h = 4 x intensity, with no vertical part; `sendItFlying`, `sendItUp` and `randomForce` put the object at the point (with the offset) and, if it has physics, draw three spin values `real(-r, r)` (r = the given spin rate, else pi/32 x intensity, with the yaw, roll and pitch rates overriding) and then the force: flying x, y `real(-4i, 4i)`, z `real(0.33 x 3i, 3i)`; up x, y `real(-2i, 2i)`, z `real(0.75 x 4i, 4i)`; random `calcRandomForce`. `orientInForceDirection` turns the object toward the force. `whirling` draws three more values `real(-i, i)`. `floating` has no component to enable here. A list with no disposition leaves the object where it was made.
- R11 *calcRandomForce.* Draws, in order, angle `real(0, 2 pi)`, pitch `real(min, max)`, magnitude `real(min, max)`; the force is `mag * (cos p cos a, cos p sin a, sin p)` (ObjectCreationList.cpp:599-615).
- R12 *Contain inside the source.* `containInsideSourceObject`: the source's container takes it when it is valid for it; otherwise the object is destroyed on the spot (reallyCreate 1246-1262).
- R13 *Bad land.* `diesOnBadLand`: an object on the ground in water, or off the map, is killed [unverified: cliff and impassable cells need the pathfinder grid and are not tested].
- R14 *Not run.* The spin rates are drawn so the stream stays aligned with EA, but `PhysicsSlot` has no angular state to give them to; `ignorePrimaryObstacle`, `invulnerableTime`, `spreadFormation` blocking checks beyond what WP-B's `findPositionAround` does (it is the real ring search now: spread formation and crate positions use it, and its random start angle is one more draw, GEN-C-O11 / GEN-C-K2), `transferObjectName` and the slaved-update link are not run.

**Other nuggets.**

- R15 *fireWeapon.* The weapon deals its damage at `ctx.target`'s position (that object is damaged whatever the weapon's affects flags say), else at `ctx.pos`, attributed to the source. *applyRandomForce:* the source's physics takes `calcRandomForce`, then three spin draws `real(-spin, spin)`; nothing without physics. *attack:* the source's AI is sent to `attackPosition` at the target's position (the shot count and the weapon lock of EA are not run).

**death.spawn (CreateObjectDie).**

- R16 *Filter.* Runs only for a death the die filter accepts (`isDieApplicable`); it does not claim the death, so it runs beside `death.destroy` and the slow deaths.
- R17 *Run.* The list is run centred on the dying object (position, yaw, owner), with the killer as `target`.
- R18 *transferPreviousHealth.* The first created object takes `maxHealth - previousHealth` of the dying object as unresistable damage, `previousHealth` being the health the object had before the blow that killed it. EA also moves subdual damage and re-targets the units attacking the old object; neither is done (CreateObjectDie.cpp:75-126).

**The M4 slow death.**

- R19 *Phases run.* `runPhase` (`combat/death/common.ts`) calls `ocl.run` for the OCL it picks, so the initial, midpoint and final phase lists create their objects; the `oclRequested` events are unchanged. The pick is unchanged (one draw per list).

## Interactions

- Slots: `body` (health), `experience`, `physics`, `contain`, `ai`, `weapons` (through the content's weapon table).
- Hooks: `death.spawn` implements `onDie`. The runtime calls `World.create`, `buildComplete`, `destroy`, `partition.update`.
- Events: `objectCreated` (from `create`), `oclRequested`.
- Spec of the position finder: `docs/components/find-position.md` (WP-B); the lifetime override: `docs/components/lifetime.md`.

## Vectors

`packages/sim/tests/vectors/ocl.json` (forces and ranges, typed by hand). The tests draw the expected numbers from a second generator loaded with the world's state, in the order of R3 to R11 (`tests/ocl/ocl.test.ts`: GEN-C-O1 to O17; `tests/ocl/callers.test.ts`: GEN-C-D1 to D4).

| Vector | Pins | Fails when |
|---|---|---|
| `forceVector` | R11 geometry | the sine / cosine are swapped |
| `dispositionRanges` | R10 force ranges | an intensity factor changes |
| GEN-C-O2 | R10 `onGroundAligned` draws pick, health, yaw in that order | the order changes |
| GEN-C-O12 | R1 airborne gate draws nothing | the gate is dropped |

## Not covered

`deliverPayload` (M6 cargo planes) stays in the ruleset's `unmapped`; `createDebris` is skin. Spread formation positions wait for `findPositionAround` (WP-B). Spin rates, invulnerability, the attack shot count, subdual transfer and attacker re-targeting are listed in R14, R15 and R18.
