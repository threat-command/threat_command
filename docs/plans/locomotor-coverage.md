# Locomotor coverage (Milestone 7, "support all locomotions")

solar.io, 2026-10-19: every locomotor is supported and edited (`docs/decisions.md`). This file inventories what the stock data uses, says what the sim ran before and now, and ends with one row per
appearance, surface, Z behaviour, set condition and notable field: **ported**, **partial** (with the reason) or **not used by stock data**.

Source of the numbers: the real import of the stock install (`threat-command import --profile stock`), `rules/locomotors.json` (182 locomotors, 170 of them held by at least one object) and
`rules/objects.json` (2,114 objects, 630 with locomotor sets). "Used by" counts objects whose sets hold a locomotor with that value.

## 1. Inventory

### Appearance
| Value | Locomotors | Used | Objects | Examples |
|---|---:|---:|---:|---|
| `fourWheels` | 43 | 39 | 186 | Humvee, Dozer, Avenger, supply trucks, transports |
| `treads` | 33 | 29 | 122 | tanks, the Chinook's and jets' taxi locomotors |
| `twoLegs` | 28 | 27 | 178 | infantry, Colonel Burton's ground locomotor, civilians (Wander, Panic) |
| `thrust` | 26 | 23 | 44 | every missile (all `ai.missile`) |
| `wings` | 22 | 22 | 68 | jets |
| `hover` | 20 | 20 | 53 | helicopters, parachutes, drones, boats, amphibious transport, fire wall |
| `motorcycle` | 6 | 6 | 11 | Combat Bike (ground + cliff), the Terrorist bike |
| `climber` | 3 | 3 | 9 | Colonel Burton, Saboteur (cliff locomotors) |
| `other` | 1 | 1 | 2 | WaveGuide |

### Surfaces
| Value | Locomotors | Used | Objects | Examples |
|---|---:|---:|---:|---|
| `ground` | 110 | 101 | 504 | every ground unit |
| `air` | 65 | 62 | 158 | aircraft, missiles, parachutes, flares, helicopters (and the `hover` drones) |
| `rubble` | 29 | 28 | 189 | infantry, motorcycles (never tanks) |
| `cliff` | 7 | 6 | 20 | Burton, Saboteur, Combat Bike cliff locomotors |
| `water` | 4 | 3 | 7 | BasicBoat (Ferry, PTBoat), BasicAmphibious (Amphibious Transport), the Spy Drone; Avalanche (unused) |

### Z behaviour
| Value | Locomotors | Used | Objects |
|---|---:|---:|---:|
| `noZMotiveForce` | 139 | 128 | 543 |
| `surfaceRelativeHeight` | 38 | 37 | 106 |
| `relativeToHighestLayer` | 4 | 4 | 13 (the battle, scout and Hellfire drones) |
| `absoluteHeight` | 1 | 1 | 2 (WaveGuide) |
| `seaLevel`, `fixedSurfaceRelativeHeight`, `fixedAbsoluteHeight`, `fixedRelativeToGroundAndBuildings` | 0 | 0 | 0 |

### Locomotor-set conditions (object sets)
`normal` 630 · `panic` 141 · `wander` 129 · `taxiing` 44 (33 jets, 11 Chinooks) · `normalUpgraded` 18 · `sluggish` 15 (5 jets, 10 bikes) · `freefall` 13 (parachutes and parachuting units) · `supersonic` 5 (Aurora).
Sets with more than one locomotor: Burton `normal` (ground + cliff; 5 objects and the CINE one), Combat Bike `normal` (ground + cliff, 10 + 1), Terrorist bike `sluggish` (10), Saboteur `normal` (3).

### Notable fields (locomotors with a non-default value / used by objects)
`minSpeed` > 0: 49 (46 used, 114 objects: all `wings` and `thrust`, plus the fire wall's hover; no `twoLegs`) · `circlingRadius` 12 · `maxThrustAngle` 27 · `wanderWidthFactor` 2 (Wander and Panic human; 27 objects) ·
`wanderAboutPointRadius` 1 (Wander human) · `closeEnoughDist3D` 6 (parachutes, drones) · `stickToGround` 31 · `canMoveBackwards` 19 · `allowAirborneMotiveForce` 69 · `apply2DFrictionWhenAirborne` 39 ·
`turnPivotOffset` 50 · `slideIntoPlaceTime` 3 (Chinook, Helix) · `speedLimitZ` below the default 4 used (parachutes 15, flares 8) · `worksWhenDead` 26 · `downhillOnly` 1 (Avalanche, no object).

## 2. What the sim ran before, and what it runs now

| Gap (earlier reports) | Before | Now |
|---|---|---|
| thrust behaved as `other` | missiles are `ai.missile` and fly kinematically; the locomotor's thrust function did not exist | `Locomotor.moveThrust` ported with a 3-D heading; **partial**: nothing flies through it yet (see the table) |
| legs with `minSpeed > 0` deferred | `moveTowardsAngle` always turned in place | the minimum-speed branch is ported (no stock legs locomotor has one; the fire wall's hover does) |
| climber on cliffs | the pathfinder already took cliff cells for a cliff locomotor and `chooseLocomotor` already switched by cell, but the climber ran the legs function | verified (test `the climber locomotor takes the cliff cells ...`); `moveTowardsPositionClimb` ported (slope-limited speed, backing down) |
| water surfaces | worked (hover on water, boats stay in water, ground units cannot cross) but untested | tests: amphibious hover, boat, boat to land, tank across water |
| rubble | `rubble` was dropped from every locomotor's surfaces and no cell was ever rubble | `PATH_CELL_RUBBLE`: a structure that falls into rubble while it still stands turns its cells to rubble; ground+rubble locomotors cross, others do not; zones merge as in EA |
| `panic`, `wander` sets | not chosen by anything | the legs weave (`WanderWidthFactor`) ported and tested; the states that choose the sets are not ported (see the table) |
| `taxiing`, `supersonic`, `sluggish` | chosen by the Chinook and jet AI | verified by tests (supersonic through a real attack, sluggish and taxiing by the set switch) |
| `freefall` | not chosen by anything (ParachuteContain is unported: the pack carries it with an empty config) | the set, the two stock parachute locomotors and the vertical speed limit are tested with a stand-in driver |
| also found | the pack's `speedLimitZ` (per second, no suffix) was never read: `locomotorFromContent` looked for `speedLimitZPerTick`, so every real locomotor had no vertical limit | read now (parachutes 15, flares 8); no golden moved |
| also found | `LocomotorSetUpgrade` replaced the set by name; a later request for `normal` (after a taxi or an attack set) dropped the upgrade | `Locomotion.setUpgraded`: EA's `m_upgradedLocomotors` flag |
| also found | `CloseEnoughDist3D` ignored | the arrival test is 3-D for those locomotors |
| also found | `SlideIntoPlaceTime` (3 locomotors) ignored | the ultra-accurate slide is ported |

## 3. EA behaviour ported (citations are `GeneralsMD/Code/GameEngine/Source/GameLogic/...`)

| Port | EA source |
|---|---|
| climber function: `CLIMBING` flag when the goal is a cell above or below, speed / (4 x slope), backing down | `Object/Locomotor.cpp` `moveTowardsPositionClimb` 1714-1843, dispatch 1086 |
| legs wander offset, `DownhillOnly` | `Locomotor.cpp` 1620-1656; constructor draws the start offset 671-673 |
| the blocked turn is skipped for a weaving walker | `Locomotor.cpp` 1055-1060 |
| `moveTowardsAngle` at `minSpeed` > 0 | `Locomotor.cpp` `locoUpdate_moveTowardsAngle` 871-915 |
| ultra-accurate slide into place | `Locomotor.cpp` `moveTowardsPositionOther` 2375-2392 |
| thrust: speed clamp, preferred height, thrust direction, heading follows velocity | `Locomotor.cpp` `moveTowardsPositionThrust` 1915-2030, `calcDirectionToApplyThrust` 199-274, `tryToRotateVector3D` 115-173, `tryToOrientInThisDirection3D` 176-190 |
| thrust holds a position | `Locomotor.cpp` `maintainCurrentPositionThrust` 2504 |
| acceleration cap (`setMaxAcceleration`) | `Locomotor.cpp` `getMaxAcceleration` 828 |
| rubble cells | `AI/AIPathfind.cpp` `setTypeAsObstacle` 1444-1474, `removeObstacle` 1493-1505, `validLocomotorSurfacesForCellType` 4757-4781, ground+rubble zones 2110-2115; `Object/Body/ActiveBody.cpp` `setCorrectDamageState` 207-230 |
| zone merge precedence (ground+cliff, then ground+water, then ground+rubble) | `AI/AIPathfind.cpp` `getEffectiveZone` 2064-2122 |
| the upgraded-set flag | `Object/Update/AIUpdate.cpp` `setLocomotorUpgrade`, `chooseLocomotorSet` 806-822 |
| 3-D arrival distance | `Object/Update/AIUpdate.cpp` `getLocomotorDistanceToGoal` 2472-2481 |

Not copied from EA: its RNG draws in the `Locomotor` constructor (three per locomotor; the sim draws only for a weaving one), and `fixInvalidPosition` (the sim's `backOntoTerrain` stays).

## 4. Coverage table

Tests are in `packages/sim/tests/move/locomotor{Appearances,Surfaces,Z,SetConditions,Overlay}.test.ts`. Every behaviour a test pins was removed once and a named test failed (section 5).

| Dimension | Value | Status | Test | Note |
|---|---|---|---|---|
| appearance | `treads` | ported | `appearance: treads, four wheels, hover, wings` and `kinematics.test.ts` | |
| appearance | `fourWheels` | ported | same, `cannot turn at rest` | |
| appearance | `motorcycle` | ported | `appearance: motorcycle` | same function as wheels, as in EA |
| appearance | `twoLegs` | ported | `appearance: two legs` (turn first, weave, reversal at the limit, downhill-only) | |
| appearance | `climber` | ported | `appearance: climber` (slope speed, backing down) and `surface: cliff` | |
| appearance | `hover` | ported | `surface: water`, `kinematics.test.ts` (height), `Z behaviour` | EA's "sloppy hover arrival" (flight distance for ground hovercraft, `AIUpdate.cpp` 2436-2446) is **not** ported |
| appearance | `wings` | ported | `wings.test.ts`, the jet suites | M6 |
| appearance | `thrust` | **partial** | `appearance: thrust` (direction solver, rotation, force, heading, hold) | the locomotor function is ported and tested. All 44 users are `ai.missile`, which steers kinematically (`docs/components/missile.md`), so no stock object runs it. Wiring it moves every missile trajectory and hash; left as the next step |
| appearance | `other` | ported | `appearance: other` | |
| surface | `ground` | ported | every movement test | |
| surface | `water` | ported | `surface: water` (hover craft, boat, boat to land, tank) | |
| surface | `cliff` | ported | `surface: cliff (Colonel Burton)` | |
| surface | `air` | ported | jet, heli and missile suites; `arrival: CloseEnoughDist3D` | |
| surface | `rubble` | ported | `surface: rubble` | a structure's cells turn to rubble when its body reaches the rubble state while it still stands (a slow death); EA also lowers the geometry height, not ported |
| Z behaviour | `noZMotiveForce` | ported | `Z behaviour` | |
| Z behaviour | `surfaceRelativeHeight` | ported | `Z behaviour` (over water), `kinematics.test.ts` | |
| Z behaviour | `relativeToHighestLayer` | ported | `Z behaviour`, `relativeToHighestLayer: settles preferred height above the deck of a bridge it is over` (Milestone 3b) | the highest layer under the object is the deck of a bridge it is over (`highestLayerForDestination`, deck height read past its edge), else the ground; the drones hover over a bridge the way EA's do |
| Z behaviour | `absoluteHeight` | ported | `Z behaviour` | |
| Z behaviour | `seaLevel`, three `fixed*` | not used by stock data | `Z behaviour` | implemented and tested anyway |
| set | `normal` | ported | `locomotor set: normal and normalUpgraded` | |
| set | `normalUpgraded` | ported | same, `upgrades.test.ts`, `live` | the flag is new |
| set | `taxiing` | ported | `locomotor set: taxiing, supersonic, sluggish`; chinook and jet suites | chosen by the Chinook and jet AI |
| set | `supersonic` | ported | `supersonic in a jet's attack` | chosen by `AttackLocomotorType` |
| set | `sluggish` | **partial** | set switch (speed 0.5 per tick) | jets reach it through `ReturnForAmmoLocomotorType` (same code as supersonic, tested for supersonic only); the bikes reach it through `RiderChangeContain` (unported, 10 objects) |
| set | `freefall` | **partial** | `locomotor set: freefall (a parachute)` | the locomotors and the switch work; the driver, `ParachuteContain` (`container.parachute`), is unported: the pack holds it with an empty config and `unmapped` lines, so paradrops do not parachute |
| set | `wander` | **partial** | `wander and panic (civilians)` | the weave and the slow set work; chosen by `AIWanderInPlaceState` / the mob members, unported |
| set | `panic` | **partial** | same | chosen by `AIMoveAwayFromRepulsorsState`, `AIPanicState`, `SlavedUpdate`, `MobMemberSlavedUpdate`, `SpectreGunshipUpdate`; none ported (civilians flee only from enemy armed units, and skirmish maps place few) |
| field | `minSpeed` for legs | ported (not used by stock data) | `minimum speed turning` | |
| field | `circlingRadius`, `maxThrustAngle` | ported | wings suite; `appearance: thrust` | |
| field | `wanderWidthFactor` / `wanderLengthFactor` | ported | weave tests | |
| field | `wanderAboutPointRadius` | partial | none | read, used only by the wander states (unported) |
| field | `closeEnoughDist3D` | ported | `arrival: CloseEnoughDist3D` | |
| field | `stickToGround`, `canMoveBackwards`, `allowAirborneMotiveForce`, `apply2DFrictionWhenAirborne`, `turnPivotOffset` | ported | before this work | |
| field | `slideIntoPlaceTime` | ported | `ultra accurate slides into place` | |
| field | `speedLimitZ` | ported | the parachute drop tests | was never read (see section 2) |
| field | `downhillOnly` | ported (not used by stock data) | `a downhill-only walker does not climb` | |
| field | `worksWhenDead` | **partial** | none | read as a native, not consulted: a dying aircraft is moved by its slow-death logic, not by a still-running locomotor |
| field | rudder / elevator correction, wheel and pitch fields | presentation | `aircraftPose`, client | not simulation |

## 5. Mutation evidence

`python3 mutate.py` style run (each row: the behaviour removed, the named test that failed, the mutation reverted): 29 mutations of the locomotor, locomotion, pathfinder, body and zone code, all
killed. The list is in the report of this change; the pattern for any future check is: break the mechanism in `packages/sim/src/move/*`, run the file named in the table, watch the named test fail.

## 6. Overlays edit every locomotor of the set

`locomotorOverlay.test.ts`: an overlay that sets Burton's speed (both locomotors patched in place, or both cloned and his list swapped) changes his ground and cliff locomotor in the sim, live and before the game. The Forge bridge
writes exactly these shapes, and since the Forge branch `feat/engine-overlay-export` Forge's `.big` planner edits the same set of locomotors by the same clone-or-share rule (`forge.real.test.ts` compares the two on the real
profile: Burton's two locomotors read 9000 on both sides).
