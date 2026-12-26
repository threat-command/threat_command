# Component: `generateMinefield` and `minefield` (`docs/components/mines.md`)

**Owner:** WP-B · **Status:** ported (scoot on bridge layers, `RandomJitter`, FX not ported) · **Phase:** normal
**Zero Hour modules:** `GenerateMinefieldBehavior` (`:378-457`), `MinefieldBehavior` (`:275-335`) · **Plan:** section 5.7

## What it does

A Chinese bunker/barracks (with the mines upgrade) lays a ring of mines around itself; each mine holds several virtual mines and sets one off when an enemy drives over it. Dozers clear mines with a disarm weapon.

## Configuration

`generateMinefield`: mux upgrade, `mineName`, `upgradedMineName`, `upgradable`, `upgradedTriggeredBy`, `distanceAroundObject`, `minesPerSquareFoot`, `randomized`, `smartBorder`, `smartBorderSkipInterior`, `alwaysCircular`, `generateOnlyOnDeath`. `minefield`: `detonationWeapon`, `detonatedBy`, `scootFromStartingPointMs`, `repeatDetonateMoveThresh`, `numVirtualMines`, `regenerates`, `stopsRegenAfterCreatorDies`, `degenPercentPerSecondAfterCreatorDies`.

## State (hashed)

minefield: virtual mines left, next death check, scoot frames and vectors, ignore-damage flag, regenerates, draining, detonators (id, x, y, z), immunes (id, collide tick). generateMinefield: generated, upgraded, target, mine list.

## Behaviour

1. R1 (MN1) one ring: radius = footprint radius + mine radius; `ceil(2 PI r / mine diameter)` mines at equal angles (10 at radius 86.85 for the Barracks fixture), owned by the creator's player, produced by it. It runs once.
2. R2 (MN2) no mine on water, on a cliff, or mostly under a structure; mines not placed are drawn as nothing.
3. R3 (MN4) an enemy or neutral object overlapping a mine sets off one virtual mine (weapon damage 100, `mineDetonated`, health follows `left / total`); an object that set one off must move more than `repeatDetonateMoveThresh` before it sets off another.
4. R4 (MN5) allies, an infantry+dozer worker, and anything dying do not.
5. R5 (MN6) a regenerating mine re-arms as it heals; a mine at zero stays at 0.1 health, `rubble` and `masked`. A non-regenerating one is destroyed at zero.
6. R6 (MN7) after the creator dies a regenerating mine drains `degenPercent` of its max health per second (901 updates for 100 hp at 3.33%) from its next 30-tick creator check, then goes.
7. R7 (MN8) a scooting mine cannot detonate.
8. R8 (MN9) a unit attacking with an anti-mine (`disarm`) weapon is immune while it keeps colliding (two ticks); the disarm sets the mine to 0 left without detonating. The dozer finds stealthed mines through its detector (`extraRequiredKindOf mine`) and uses the mine-clearing weapon set from the fire-weapon button.

## Interactions

`stealth` (mines stealth), `stealthDetector`, `weapons` (`hasDisarmWeapon`, `noAttackFromAi`), `body` (disarm hook), `commands/weapon` (`nearestMine`), the OCL/object create path.

## Vectors

`tests/vectors/mines.json` (ring count/radius, 100 damage, 87.5 health after one, drain 901..932 ticks), `tests/mines/mines.test.ts` (MN1..MN9).

| Vector | Pins | Fails when |
|---|---|---|
| ring | 10 mines at 86.85 | ring geometry changes |
| mine | 100 damage, 87.5 left | health sync changes |
| drain | 901..932 ticks | the degeneration rate changes |
| MN9 | the dozer finds and disarms | the detector kind filter breaks (mutation 11) |

## Not covered

Scoot on bridge layers, `RandomJitter`, generation FX.
