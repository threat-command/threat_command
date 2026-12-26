# Component: `dropCover` (`docs/components/drop-cover.md`)

**Owner:** 2050 generals track, slice C1 · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour hashes are unchanged).

## What it does

The Comet's bombing-run rule (solar.io, 2026-12-12: "I think it should be able to drop bombs without getting hit. After it drops the bombs it could be hit though."; the cover is for a bombing run and nothing else, 2026-12-15). Three rules:

1. **Covered only on a bombing order.** The Comet cannot be targeted or damaged while it is on a bombing order (an attack on an object or a place, a hunt or attack-area, or a line run), from the first tick of its pad rise (or from the order, if it is already up) until its first bomb leaves. A move, an attack-move, a guard, a stop, no order, or an order that has run out gives no cover. Replacing a bombing order with one of those ends the cover on the next tick, and it does not come back until a new bombing order is given.
2. **A cap.** The cover of one sortie ends `COVER_CAP_TICKS` (1,000 ticks, 33 seconds; `combat/dropCover.ts`) after the sortie began (the pad rise, or the order that took a vacated aircraft up again) even if no bomb has left, so giving a bombing order again and again cannot keep a Comet covered for ever. The number is the longest run the game allows plus about 8 percent: measured on the committed rules (a Comet from a Flight Deck pad, flat map), the rise to the first bomb takes 170 ticks for a target 1,200 away, 298 for 2,400 and 526 for 4,525 on an attack order, and 921 ticks for a 1,600 line run whose first bomb is 4,525 away (the approach is flown at the normal speed, not the attack speed); 4,525 is the longest base-to-base distance on a shipped 2050 map (ashgrove, marrowdyke, redcut, saltreach; the 600-cell six-player maps' longest is 4,400). The cap is a constant beside the component because no cover number lives in the rules data (the configuration is `{}`).
3. **From the first bomb to the landing the Comet is an ordinary target**, and on its next sortie it is covered again.

A line run (status `lineRun`, set by `combat/lineRun.ts` and by the Strike Corridor's aircraft) refuses every other order and ends by its own limits (an approach of at most 1,800 ticks, a run of at most 600), so it counts as a bombing order throughout and is not capped. The Strike Corridor's Comets, made in the air on a line, are covered from their first tick to their first bomb; they cannot be re-ordered, so there is nothing to re-target.

- **Sortie** = the aircraft is on layer `air`, or in its pad rise (flight state `takingOff`, about 14 ticks before the jet controller sets layer `air`; a rise that only frees a pad, `isVacated`, is not a sortie). The jet controller sets `air` when the take-off sequence completes and `ground` when the landing completes (`ai/jet/control.ts`).
- **Drop** = the object's first shot of the sortie (`weapons.shotsFired` grows). The line run's bombs are shots too. A sortie that ends without a shot (the cap, a replaced order, a flight home) ends the cover too; the next take-off starts a new one.
- **Bombing order** = `JetControl.onBombingOrder()`: the order in hand is an attack on an object or a place, or a hunt or attack-area (`seeking`, which the AI slot keeps and `mostRecent` does not), and it is under way, pending or waiting for the pad rise to end. The computer's orders are `hunt`, `attackArea` and `attackObject`, all bombing orders; its `attackMove`, `move` and guard orders (staging) are not. A hunt given to a parked jet is held while the jet rises (`holdSeekOrder`) and the computer gives it again once the jet is up, so the rise is covered by the held order and the cover returns when the order is given again; the few ticks between are uncovered.
- An aircraft that is heading home or waiting in the air for a pad is not on a sortie to bomb, so its cover ends there too: flight state `returning`, `landingAwait` or `landing` (this includes a Comet made in the air because every pad was taken), or `JetControl.isVacated()` (a parked aircraft that rose to free its pad for one in line and holds over the deck with no order since). A vacated Comet that is given a bombing order while aloft, with its bomb still aboard, starts a covered sortie from that order (phase `VACATED` to covered, `shotsAtLift` and `since` taken then); given a move order it is not covered.

Two seams read the state:

- `combat/weaponSet.ts` `chooseFor` returns no weapon against a covered victim, so automatic acquisition, an ordered attack and a computer player's engagement all refuse it, and a shot under way at it stops.
- `Body.attemptDamage` (`combat/body.ts`) drops damage that comes from a weapon or a field (`weapon` set, or `laidBy`) while the object is covered, which covers blast radius and a missile already in the air. Healing and unresistable damage are never refused (a script's kill, a sale, the death sequence), nor is damage with neither a weapon nor a field.

**One rule.** The Comet's line run (`combat/lineRun.ts`, FI-6a-10) used to refuse weapon damage for the whole of its run; that refusal is gone (slice L4), so the sortie rule above is the only one: a Comet on its line is covered until its first bomb leaves and an ordinary target after it. The Strike Corridor's aircraft (`docs/components/strike-corridor.md`) follow it too.

## Configuration

None (`{}`). Hosted by `u2050.Comet` through the `supersonic` ability template (`tools/content/archetypes/abilities.json`), the Comet's "Cannot be targeted or damaged from take-off until its first bomb leaves" line.

## State

`phase` (on the ground, covered, exposed, vacated, waiting with no bombing order), `shotsFired` at take-off and the tick the sortie began (hashed while the cap still reads it); all are hashed and saved. `JetControl` adds two hashed flags, `vacated` and `seeking`. No random draw. The component updates every tick; only Comets carry it.

## Tests

- `packages/sim/scenarios/u2050/generals/strike-corridor.json` (`tools/content/tests/capstonePowers.scenario.test.ts`): the same rule on the Strike Corridor's aircraft, made in the air; a Lumen on their approach is silent until their first bomb and fails the named check when `dropCover` is taken out.
- `packages/sim/tests/combat/lineRun.test.ts`: on the Comet's line run, a Lumen does nothing before the first bomb and hurts the Comet during the rest of the run.
- `packages/sim/tests/combat/dropCover.test.ts`: the rule on a fixture, including healing, unresistable damage, the next sortie and the gate.
- `packages/sim/tests/combat/cometPadCover.test.ts`: the real Comet, Flight Deck and jet controller: parked, rise, the covered run to the first bomb, the exposed run home and landing, the second sortie, and the Comets waiting in the air for a pad (made in the air, or lifted off to make room), the rise, a vacated Comet that is then ordered to bomb or to move, and the cover's limits: a move order from the pad or in the air, one move order and then none, a bombing order replaced by a move (and by a new bombing order), a hunt given again, and a bombing order given again and again past the cap.
- `packages/sim/scenarios/u2050/air/comet-cover.json`, replayed by `tools/content/tests/cometCover.scenario.test.ts`: an enemy Lumen on the Comet's path fires nothing from take-off to the drop in either sortie, fires after the drop, and does fire at the Comet in the same run when the component is removed (named check).
