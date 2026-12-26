# Component: Crates (`death.dropCrate`, `crate.money`, `crate.veterancy`, `crate.unit`) (`docs/components/crates.md`)

**Owner:** WP-C · **Status:** ported · **Phase:** normal (`onCollide` and `onDie` hooks)
**Zero Hour module:** `CreateCrateDie` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Die/CreateCrateDie.cpp`: `onDie` 75, tests 130-170, `createCrate` 172), `CrateCollide.cpp` (`onCollide` 105, `isValidToExecute` 141), `MoneyCrateCollide.cpp`, `VeterancyCrateCollide.cpp`, `UnitCrateCollide.cpp`, `ExperienceTracker.cpp` (`gainExpForLevel` 122) · **Plan:** `docs/plans/milestone-5.md` sections 3.8, 6.11

## What it does

Dead units may leave crates; a unit that touches a crate gets money, a promotion or free units, and the crate is gone.

## Configuration

`DeathDropCrateConfig`: the die filter and `crateData[]` (ids into `SimContent.crates`: `creationChance` 0..1, `veterancyLevel`, `killedByType` kinds, `killerScience`, `ownedByMaker`, weighted `crates[]`). Crate modules (`CrateCommonConfig`): `forbidOwnerPlayer`, `buildingPickup`, `humanOnly`, `pickupScience`, `requiredKindOf`, `forbiddenKindOf`; `crate.money`: `moneyProvided`, `upgradedBoost[{upgrade, amount}]`; `crate.veterancy`: `addsOwnerVeterancy`, `isPilot`, `effectRange`; `crate.unit`: `unitName`, `unitCount`.

## State

None hashed (a crate is a plain object; it is gone after the pick-up).

## Behaviour

**Dropping** (`death.dropCrate`, GEN-C-K1 to K7):

- R1 *Filter and ally.* The die filter must accept the death; a killer allied with the dying unit (itself included) gives no crate at all and draws nothing.
- R2 *Each data on its own.* For each listed crate data, in order: `rng.real(0, 1) < creationChance` (always drawn, a failed chance stops there); `veterancyLevel` equal to the dying unit's level when set; `killedByType` all present among the killer's kinds when non-empty (a missing killer fails); `killerScience` among the killer player's sciences when set.
- R3 *Pick.* One draw `rng.real(0, 1)` is cut by the running total of the weights (first entry whose total exceeds the draw); weights summing below the draw make no crate.
- R4 *Place.* The crate is made at the corpse: `findPositionAround` within 5 (the dead unit ignored), else within 125; a unit not on the ground drops it in place; the ground height; a random yaw `real(0, 2 pi)` is drawn after the position; the owner is the neutral player, or the dying unit's with `ownedByMaker`.

**Picking up** (`onCollide(crate, other)`, GEN-C-K8 to K21):

- R5 *Valid collector.* Not neutral; has AI (or `buildingPickup` and a structure); has every `requiredKindOf` kind and none of the forbidden; not dead; the crate is on the ground (unless a building picks it); not the crate's owner when `forbidOwnerPlayer`; a human player when `humanOnly`; owns `pickupScience`; is not a parachute (CrateCollide.cpp:141-192).
- R6 *Money.* `moneyProvided` plus the boost of the FIRST listed upgrade the collector's player has completed (the boosts do not add; MoneyCrateCollide 75-100), deposited with reason `crate`.
- R7 *Unit crate.* `unitCount` units of `unitName` for the collector's player, each at `findPositionAround` 0 to 20 of the collector, facing as it does.
- R8 *Veterancy crate.* The collector must be trainable, able to gain a level (not heroic), not significantly airborne, alive; a pilot also the crate's own side and not flying. Levels to gain: 1, or the carrier's own level with `addsOwnerVeterancy`. It executes only when the carrier's AI is trying to enter the collector (`enteringTarget`): a level-up crate with no AI is inert, as in the original. The collector (or, with `effectRange > 0`, every unit of its player within that range) is raised that many levels, capped at heroic (`raisedLevel`), with the experience set to the level's threshold.
- R9 *Pick-up.* An executed crate is destroyed and `crateCollected {crate, by, kind}` is emitted. A crate that cannot execute stays.
- R10 *Landed delay (2050 only; `crate.money.landedDelayMs`, absent on Zero Hour data).* `onCollide` does nothing. The crate's own update waits until it rests on the surface (`standHeight`; physics puts it exactly there), then each tick collects the objects whose 2D bounding circles overlap it, by id, that pass R5 and the crate's own check; once it has lain `landedDelayMs` the first of them takes it (R6/R9). A landed crate with no such object is destroyed at once (its building is gone). State: `landedAt` (-1 while falling), hashed and saved; a crate without the delay has none. Used by the Drop Pad's crate (1750 ms).

## Interactions

Hooks: `onDie` (dropper), `onCollide` (crates, dispatched by the collide pass, `docs/components/collide.md`). Slots: `ai`, `experience`. Services: `economy.deposit`, `partition.inRange`, `findPositionAround`. The `enter` behaviour lets a pilot "enter" a vehicle (`contain.md` R9).

## Vectors

`tests/vectors/crates.json` (`frequency`, `collection`, `levels`), `tests/crates/*.test.ts`, the real-data frequency test `tests/crates/realCrates.test.ts` (10,000 elite deaths on `EliteTankCrateData`: drops within 0.75 +- 0.02, money share within 0.75 +- 0.02; no stock unit references that data, so the test points the Crusader at it) and the scenarios `m5-c-crates` (synthetic: 1000, then 1250 with the boost upgrade; zh: a 1000 dollar crate gives exactly 1000).

| Vector | Pins | Fails when |
|---|---|---|
| GEN-C-K1 | R2 chance and R3 weights over 4,000 deaths | mutation 19: the chance is not applied |
| GEN-C-K9 | R6 first boost only | boosts add up |
| GEN-C-K17 | R8 inert level-up crate | a crate without AI promotes |

## Not covered

Notifying a computer player's AI that a crate exists (`notifyCrate`), crate animations and sounds, and parachuted drops. Experience scaling when a promotion is awarded by points (`gainExpForLevel` with `canScaleForBonus`) is replaced by setting the level.
