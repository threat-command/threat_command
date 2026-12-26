# Component: `power.strikeCorridor` and `strikeRun` (`docs/components/strike-corridor.md`)

**Owner:** 2050 generals track, slice L4 · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factories are registered only for content that configures the types, so Zero Hour hashes are unchanged).

## What it does

The Skyward capstone (rank 5, solar.io 2026-12-12: "three Comets bomb along a line you draw"). It is a special power that exists in the rules; no card grants it yet (a general's card slice gives the science).

- **The press.** The power's target is the line the `specialPower` command already carries, `pos` (A) to `to` (B), the order the Comet's line run uses (`docs/components/line-run.md`). The host (the Command Hub) makes `count` (3) aircraft of `u2050.StrikeCorridorStriker` for the caster, one every `stepTicks` (24), on the map edge where the straight line back from A leaves the map, 100 above the ground, turned along the line. They fly it straight, so the approach can be read off the line the player drew, and leave at the far edge, where each is removed.
- **The bombs.** Points lie every `spacing` (40) along the line from A. Aircraft k takes points k, k + 3, k + 6 ..., so three aircraft in trail strew one strip: a 600 line has 16 points, 6 for the first aircraft and 5 each for the others (the weapon holds 6 rounds). A bomb falls the moment the aircraft's progress along the line reaches its point and is centred on that point whatever the aircraft's own track (`weapons.forceFire`, as the Comet's line run). The bomb `u2050.Weapon_StrikeCorridorBomb` is an explosion, 150 damage, radius 45: a strip about 90 wide and the whole length of the line, nothing off it.
- **The line.** At least `minLength` (120) and at most `maxLength` (600); both ends on the map. A line outside that is **refused** (`invalidTarget`), not clipped: the command layer refuses it first (the button option `needTargetLine:600`, `lineVerdict`) and the component repeats the test so a press that reaches it any other way is refused as well. The client clamps its preview to the maximum, as it does for the Comet. A refused press spends nothing and starts nothing.
- **Cover.** The aircraft carry `dropCover` (`docs/components/drop-cover.md`): from their first tick until their own first bomb leaves they cannot be targeted or damaged; after it they are ordinary targets until they leave or die. This is the only damage rule: the Comet's line run no longer has one of its own.
- **What stops it.** Nothing stops a bomb in the air: it is not one of the kinds a Canopy dome intercepts (`docs/components/dome-shield.md` R4) and a point-defence laser does not aim at it, so every bomb of the strip goes off. A dome still soaks the bomb's damage on the units under it until its pool is empty (scenario `u2050/generals/sim-strike-corridor-defended`: four 150-point hits on a covered Mason, then the dome breaks). The answers are to shoot the aircraft once their cover is gone, or not to stand on the line.
- **Orders.** The aircraft are not the player's: no command set, not selectable, and the `lineRun` status makes `World.applyCommand` refuse every order for them (`busy`).
- **Gating.** `requiredScience` `u2050.Science_StrikeCorridor`: a press without it is refused `noScience`. Recharge 300 s (`reloadMs` 300000); a press during it is refused `notReady`. The host's death cancels the aircraft not yet made; those made fly on. A disabled host, or one in a container, refuses.

## Configuration

| Component | Field | Unit | Meaning |
|---|---|---|---|
| `power.strikeCorridor` | `specialPower` | power id | `u2050.Power_StrikeCorridor` |
| `power.strikeCorridor` | `template` | object id | the aircraft, `u2050.StrikeCorridorStriker` |
| `power.strikeCorridor` | `count` | aircraft | 3 |
| `power.strikeCorridor` | `stepTicks` | ticks | between aircraft, 24 |
| `power.strikeCorridor` | `spacing` | world units | between bomb points, 40 |
| `power.strikeCorridor` | `minLength`, `maxLength` | world units | 120 and 600 |
| `strikeRun` | `slot` | weapon slot | the slot whose rounds are the bombs (`primary`) |

Content: `tools/content/archetypes/abilities.json` (`strikeCorridor`), `components.json`, `weapons.json` (`corridorBomb`), `support.json` (the striker helper); the faction line in `docs/skins/2050/argent.json`.

## State

The host's presses (line, entry point, start tick, next aircraft) and each aircraft's run (line, place in the flight, next bomb, exit point, start tick); saved, hashed only while a press or a run is under way. A checkpoint load checks them (`checkRuns`): a count or index that does not fit, or a field that is not finite, refuses the checkpoint. No random draw; square roots, comparisons and `dmath.atan2` only.

## Client

What the client sends: a `specialPower` command with `objects: [<Command Hub id>]`, `power: "u2050.Power_StrikeCorridor"`, `pos` (A) and `to` (B), 120 <= length <= 600 (the client does not shorten this power's line: a release outside that range sends nothing and the cursor says why, `packages/client/src/ui/lineTarget.ts`), both ends on the map (`lineCommand` builds it). The shortcut command `u2050.Cmd_ShortcutStrikeCorridor` takes the same target. What it can read: the maximum from the button option `needTargetLine:600`, the other numbers from the `power.strikeCorridor` component config above and the weapon's `primaryRadius` 45 (the strip is twice that wide). While dragging, the cursor draws the strip that gets bombed (a band `2 x primaryRadius` wide with a dot at each bomb point), three chevrons behind A where the aircraft come in, and, for a line that would be refused, a red line with "TOO SHORT" (and the circle to drag past) or "TOO LONG" (and the arc to stay inside) (`apps/game/src/ui/lineCursor.ts`).

## Tests

- `packages/sim/tests/combat/strikeCorridor.test.ts`: where the three aircraft are made, the 16 bomb points and who takes which, and the lines refused (under 120, over 600, an end off the map) and accepted (exactly 120 and 600).
- `packages/sim/tests/combat/lineRun.test.ts`: the one damage rule (the Comet's run no longer shelters it after its first bomb); fails on the old wrapper.
- `packages/sim/scenarios/u2050/generals/strike-corridor.json`, run by `tools/content/tests/capstonePowers.scenario.test.ts`: three Masons on the line die and two off it are untouched; the Lumen on the approach fires nothing until the first bomb and the one beside the line fires after; refused without the science, over and under the length, and while recharging. Fails without `dropCover`, without `strikeRun` and without the host component (each named); a checkpoint before, during and after the flight restores to the same hashes.
