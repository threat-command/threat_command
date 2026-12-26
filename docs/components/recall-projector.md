# Component: `recall` and `projector` (`docs/components/recall-projector.md`)

**Owner:** 2050 faction identity plan task FI-6a-8 (`docs/plans/2050-faction-identity.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)

## What they do

Two Argent special powers, neither with a target. **Recall** (the Mender): the infantry it carries are put out and stand at the exit of the nearest own Muster Point. **Projector** (the Vigil): a
hard-light wall appears 30 ahead of the Vigil for 15 seconds; it stops movement and shells. Each is a special power (`power.ability` plus a `SpecialPowerUpdate`) with its own reload (Recall 45 s,
Projector 30 s), started only by an accepted press; a refused press costs nothing. Both start their first reload when the unit is made.

Recall reuses `teleportTo` (`spatial/teleport.ts`, the move the Wraith's Blink makes) and `findPositionAround` (`spatial/findPosition.ts`). The wall is an ordinary object whose own `lifetime` ends it.

## Configuration

| Component | Field | Unit | Meaning |
|---|---|---|---|
| `recall` | `specialPower` | power id | the power it serves |
| `recall` | `destinationKinds` | kinds | a building qualifies when it has all of them (`structure`, `fsBarracks`: the Muster Point) |
| `recall` | `spread` | world units | farthest a rider is placed from the exit point (60) |
| `projector` | `specialPower` | power id | the power it serves |
| `projector` | `wall` | template id | the wall made (`$object:Wall` in the ability template: `u2050.VigilWall`) |
| `projector` | `forward` | world units | how far ahead of the caster its centre stands (30) |

The wall (`helper.wall`) is a `structure` and `defensiveWall` with 600 health, wall armour, a box 30 by 4 and 20 high, and a `lifetime` of 15 s (450 ticks, minimum equal to maximum). It wears the
Argent wall art (`$entryId:argent-wall`).

## State

None in either component (`writeHash` writes nothing). The reload is the power slot's; the wall's life is its `lifetime` component, which is saved with the object.

## Behaviour

1. **Verdict.** `queries.powerTargetVerdict` asks the component's `targetVerdict` (control bar, sim and AI alike).
2. **Recall verdict** (`invalidTarget` otherwise): the caster is free (not contained, dead or under construction); it carries somebody; an own finished building has all `destinationKinds` and an exit;
   the first passenger has a free standing point round that exit.
3. **Recall.** The destination is the nearest such building to the caster (squared distance, the lower id on a tie). Each passenger, in list order, is removed from the container and placed by
   `teleportTo` at the first free point round the exit (`findPositionAround`, fixed start angle, out to `spread`). One with no room left stays aboard. One `teleported` event per rider; then
   `markTriggered` starts the reload.
4. **Projector verdict:** `invalidTarget` when the caster is not free; `illegalLocation` when the wall's site is blocked. The site is `forward` ahead of the caster's heading with its long side across it
   (yaw plus a quarter turn). It is clear when the terrain is open and nothing stands in the footprint but the caster (contained, airborne and no-collision objects are ignored).
5. **Projector.** The wall is created for the caster's owner and completed at once (`world.create` then `buildComplete`, so no OCL path and no random draw). Its footprint becomes a pathfinder obstacle,
   so units go round it, and a projectile that touches it detonates on it; an instant-hit shot (no projectile object) whose line crosses it ends on it (`combat/wallBlock.ts`, `docs/components/wall-block.md`). It ends 450 ticks later by its own lifetime, whatever happens to the Vigil. `markTriggered` starts the reload.
6. No random draw anywhere.

## Vectors and proofs

- Scenarios `u2050.abilities.mender-recall` and `u2050.abilities.vigil-projector` (`packages/sim/scenarios/u2050/abilities/`). The second sends a Kiln Anvil to shell the Vigil: the Vigil keeps its full
  820 health while the wall stands (to tick 1340) and is hit once it has gone. Checkpoints inside the wall's life (950, 1100, 1340) and around the Recall (1390, 1402) conform.
- Unit tests `packages/sim/tests/combat/recallProjector.test.ts` (the gate, verdict tables, nearest building, spread, reload, wall position and life, no random draw) and
  `packages/sim/tests/aiplayer/recallProjectorAbilities.test.ts` (the AI rules).
- Scenario mutations in `tools/content/tests/abilities.scenario.test.ts`: no `ab.MenderRecall.` component (fails "w1 is inside m at tick 1405"), no `ab.VigilProjector.` (fails "0 VigilWall at tick 910"),
  a wall without its lifetime (fails "1 VigilWall at tick 1400"), and a save that leaves out `lifetime.dieTick` (fails the tick 1100 checkpoint naming the lifetime component).

## AI

`recall` and `projector` unit rules (`aiplayer/doctrine/abilities.ts`). Recall: the carried infantry hold under half of their health between them (the sum of health over the sum of maximums), or the Mender is
under 30% of its own, and the verdict allows it. Projector: the Vigil is not walking (its team may be attack-moving or guarding: a stopped Vigil is fighting), and at least one perceived enemy ground vehicle stands in its front 120 degrees, each inside its own weapon range
of the Vigil, and the verdict allows it; the Vigil then stays put (`TOGGLES`). Both go through the same verdict as the sim, so the AI makes no refused press.

## Known limits

- The wall is a single piece 60 long: a Vigil does not build a line, and a second press while the first stands is allowed once the reload is done.
- The wall's centre is 30 from the Vigil's centre, so a very large unit in front of it blocks the site and the press is refused.
- A rider is never moved when no free point exists round the exit; the press is refused only when not even the first has one.
