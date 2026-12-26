# Component: `ramCharge` (`docs/components/ram-charge.md`)

**Owner:** 2050 faction identity plan task FI-6b-5 (`docs/plans/2050-faction-identity.md`, Kiln "New" items: the Ram) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none. Only 2050 content configures it (`parts/u2050.ts`, behind `has('ramCharge')`), so a Zero Hour world registers none and keeps its hashes. Code `packages/sim/src/combat/ramCharge.ts`; config `RamChargeConfig` (`packages/packs/src/simComponents2050.ts`); data `tools/content/archetypes/components.json` and `abilities.json` (`ramCharge`).

## What it does

A special power with no target (`u2050.Ability_RamCharge`, reload 30 s; like every power its first press is possible one reload after the unit is made). One press starts a charge of `seconds` (3, 90 ticks):

- **Speed.** Every locomotor of the Ram has a top speed of `speedFactor` (2) times the template's (`Locomotor.setSpeedFactor`). The factor multiplies the top speed *before* the per-instance caps, so `capSpeedPercent` and `setMaxSpeed` still win: a pin (cap 0, the Breaker's harpoon) holds a charging Ram where it is, and a wreck tow (cap 70) holds it to 70% of its normal speed, not 140%. Acceleration and braking are the template's.
- **Crusher level.** `crusherLevelOf` reads an object-level override (`setCrusherLevelOverride`, kept on `SimObject.ext`, so a checkpoint saves it) in place of the template's, set to `crusherLevel` (2) for the charge and removed at its end. No Zero Hour world ever sets one.
- **The crush.** Each tick of the charge the Anvil blade's scan (`crush/blade.ts`, `crushAhead`) runs over the enemy ground vehicles: one that is not an ally's, whose crushable level is below the Ram's crusher level (the light vehicles, 1) and that lies ahead of the nose by at most `reach` (10), across the width of the hull, dies of `crush` damage (death type `crushed`). Candidates are taken in ascending id. Aircraft, structures, allies and vehicles of crushable level 2 or more (a Ram, a Sabre) are left alone. A disabled Ram crushes nothing.

Vehicle-on-vehicle crushing is not ported otherwise (`docs/components/squish.md`), so an uncharged Ram crushes no vehicle. The Ram's template crusher level is already 2 (the shared `vehicle.mbt` archetype); the override is what the charge reads, and it matters if that level is ever tuned down.

The charge ends at its tick, when the Ram dies, or if it is destroyed; a second press while charging is refused (`invalidTarget`), and a refused press does not start the reload.

## State

Saved, hashed only while charging: the tick the charge ends (`RamCharge.until`). The locomotors' factor (hashed only when not 1) and the crusher override are saved with the object they sit on (checkpoint: `ram-charge.json` at ticks 930, 960 and 995 restores to the same hashes).

## Randomness

None. A Ram that never charges changes nothing, so the logic RNG stream stays where it was (`tests/combat/ramCharge.test.ts`, "the logic RNG stream").

## The AI

A doctrine pass (`doctrine/ramCharge.ts`, class `RamChargePass`, with the `abilities` feature on) presses the charge for a Ram that is in a fight when a crushable enemy vehicle (crushable level below the charge's crusher level) that the AI perceives stands within 200 inside 30 degrees either side of its nose, and orders the Ram to drive through that vehicle's place; the Ram takes no team order for the charge and then goes back to its team's order.

## Proof

`packages/sim/scenarios/u2050/ram/ram-charge.json`: a charging Ram runs a Dart down (`crush` damage, 130 or more units in the 60 ticks from 925 against 100 uncharged) and an uncharged Ram does not. `tools/content/tests/ramCharge.scenario.test.ts` removes the component (fails on `alive: dc alive, expected dead`), the speed and the crusher level, each on its named check, and checkpoints it mid-charge. `packages/sim/tests/combat/ramCharge.test.ts` pins the gate, the RNG stream, the cap composition, the crusher override and what the charge leaves alone.
