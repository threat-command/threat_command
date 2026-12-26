# Component: `power.lineSpawn` (`docs/components/line-spawn.md`)

**Owner:** 2050 faction identity plan task FI-7 slice F1 (`docs/plans/2050-fi7-powers.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour hashes are unchanged).

## What it does

A special power whose target is a drawn line (the button option `needTargetLine:<max>`, `docs/components/line-run.md`) and whose effect is to make objects of a template along it.

- **Objects.** `count` objects evenly from A to B (object `i` at i/(count-1) of the line; count 1 is one object at A), or one every `spacing` from A (a line of 400 at spacing 50 makes 9: at 0, 50 ... 400). Exactly one of `count` and `spacing` is set. Each object is made finished, for the caster's owner, at the ground height, turned to the line's direction (`dmath.atan2` of B - A).
- **A line that runs.** Object `i` appears `i x stepTicks` ticks after the press (object 0 on the press tick). `stepTicks` 0 makes them all on the press tick.
- **The press is refused** (`targetVerdict`, asked by the control bar, the sim and the AI alike) unless the caster is alive, finished, not disabled and not in a container, the template exists, both ends are finite numbers and differ, there is no object target, and the line makes at most 64 objects (`LINE_SPAWN_MAX_OBJECTS`; a spacing far smaller than the line is refused, not clipped). A refused press makes nothing and starts no reload.
- **The caster's death** cancels the objects not yet made. Several runs may be under way at once (kept as a list), so nothing depends on the reload keeping presses apart.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves (null: none) |
| `startsPaused`, `scriptedSpecialPowerOnly` | bool | the kernel's registration flags |
| `template` | object id | what is made |
| `count` | integer, at least 1 | objects, evenly from A to B (optional; exclusive with `spacing`) |
| `spacing` | world units | distance between objects from A (optional; exclusive with `count`) |
| `stepTicks` | ticks, 0 or more | delay between one object and the next |

## State

Per run under way: the line (start, unit direction, yaw), the distance between objects, the object count, the press tick and the next index. Saved with the class; hashed only while a run is under way. No random draw; the only trig is `dmath.atan2`.

## Client

`lineMarksFrom` (`packages/client/src/ui/lineTarget.ts`) reads the component and gives the cursor one footprint per object, as wide as the template's `geometry.majorRadius`; with `spacing` the count comes from the drawn line (`lineMarkCount`).

## Tests

`packages/sim/tests/combat/lineSpawn.test.ts` (a synthetic template on the 2050 rules): the 9 points and their facing, count mode, the tick each object appears, the verdict, a checkpoint mid-run (same hash, same objects) and a save without the run state refused. `packages/client/tests/ui/lineTarget.test.ts`: the marks.

## Used by

- **Hardline** (Argent level 2 card, `u2050.Power_Hardline`, FI-7 A2). Hosted by the Command Hub as `pw.Hardline.0`: `template` `u2050.HardlineWall`, `spacing` 60, `stepTicks` 3, the button option `needTargetLine:400`, a reload of 90 s. A wall segment is a box 60 long and 8 wide (`majorRadius` 30, `minorRadius` 4) with 600 health and the kinds `structure` and `defensiveWall`, so the pathfinder treats it as a wall, and its `hardLight` component (docs/components/hard-light.md) makes it take the instant-hit shots that cross it; it is drawn turned square to the line and stretched to 60 by 8 by 20 (`art-scale.json` `turnDeg`, `stretchTo`); its `lifetime` is 20 s. A full 400 line makes 7 segments, one every 3 ticks from A. The Argent AI draws it across the approach of enemy ground units moving on one of its structures, worth enough, ahead of that structure (`packages/sim/src/aiplayer/doctrine/hardline.ts`).
