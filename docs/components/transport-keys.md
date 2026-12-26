# Component: `container.transport` gen.rules/5 keys (`docs/components/transport-keys.md`)

**Code:** `packages/sim/src/contain/open.ts` (mode `transport`), `combat/weaponSet.ts` (the bonus read) · **Zero Hour:** `TransportContain.cpp`, `OpenContain.cpp:1477`, `Weapon.cpp:1828` · **Tests:** `tests/contain/transportKeys.test.ts`, `scenarios/synthetic/gla-b-transport-keys.json`
**Owner:** WP-B · **Plan:** `docs/plans/milestone-gla.md` 3.3, 6 item 2

Eight optional keys (`TransportKeysV5`); every one is off when absent, so a gen.rules/4 transport is unchanged.

| Key | Effect | EA |
|---|---|---|
| `goAggressiveOnExit` | a rider put out IDLE goes for the nearest enemy in its weapon range at once. The sim's unit AI has no attitude (the mood matrix is not ported) and `wakeUpAndAttemptToTarget` is held by the AI machine's own sleep, so this is the part of AGGRESSIVE that shows | `onRemoving` :408 |
| `delayExitInAir` | `isExitBusy` is true while the container is above its surface (strictly above, `isAboveTerrain`) | `isExitBusy` :637 |
| `weaponBonusPassedToPassengers` | a rider's weapons use the union of its own and its container's bonus conditions (`passedBonusConditions`); the container's conditions are those of its own weapons component (the sim keeps them there, so a bus that passes bonuses must have one) | `Weapon::computeBonus` :1832 |
| `scatterNearbyOnExit` | no effect: EA's TransportContain parses it and never reads it (only MobNexusContain does) | :104 |
| `orientLikeContainerOnExit` | the rider leaves with the container's yaw | :353 |
| `keepContainerVelocityOnExit` | the rider is given `applyMotiveForce(container velocity x its mass)`: its acceleration is the container's velocity. `exitPitchRate` is presentation (no pitch) and is ignored | :358 |
| `destroyRidersWhoAreNotFreeToExit` | a dying transport destroys (no death sequence) the riders that cannot get out: no AI, or a locomotor that cannot cross the water under the container (a container in the air lets anyone out). With the key off nothing changes (EA would `kill()` them: not ported, to keep the stock hashes) | `killRidersWhoAreNotFreeToExit` :536 |
| `exitPitchRateDegPerSec` | read, not used | :371 |

## Also (v5 transports)
A transport that may fire turns its firing riders to face their victims each tick (`faceRidersAtVictims`): a held rider's own locomotion does not run, and `combat/attack.ts` waits for the body to face the target, so without it a rider whose yaw is off could never shoot from a Battle Bus bunker. Older transports are untouched.

## Vectors
| Vector | Test |
|---|---|
| bonus set passed: a `playerUpgrade` +100 % rifle does 2x while inside, 1x outside; a bus without the key passes nothing | `transportKeys.test.ts`; `gla-b-transport-keys` (targetA takes 5s and 10s, targetB only 5s) |
| yaw of the container, velocity of the container (in the air) | `transportKeys.test.ts` |
| exit-busy in the air only with the key | `transportKeys.test.ts` |
| the rider without AI is destroyed with the dying bus, the walker is not; key off: nobody | `transportKeys.test.ts` |
| idle rider put out attacks at once; without the key it waits | `transportKeys.test.ts` |

## 2050: `throwRidersClearOnDeath` (the Fray Ark)
Not an EA key and not part of `TransportKeysV5`; a 2050 pack sets it, with `damagePercentToUnits` 0, on the Ark's `container.transport`. When the transport dies each rider comes out alive at the health it had and is set on a spot of its own (`throwClear` in `open.ts`). The search is a ring that starts outside the transport's and the rider's footprints. Each rider starts at its own angle, the probe is the rider's own shape (so a rider set down earlier is an obstacle to the next), only clear cells are used, and the spot must be reachable by the rider. If the ring (up to 3 times the start radius) is full the search widens to 8 times, and last of all a rider scatters as in any dead transport. The key is off by default, so every other transport (the War Rig, the Bandit, Zero Hour's) keeps its `damagePercentToUnits` and `scatter`. Tests: `packages/sim/tests/u2050/arkRiders.test.ts`; scenario `u2050/units/fray/ark-thrown-clear.json`.
