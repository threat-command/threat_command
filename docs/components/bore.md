# Component: `bore` (`docs/components/bore.md`)

**Owner:** 2050 faction identity plan task FI-7 slice S2 (`docs/plans/2050-fi7-powers.md` section S2) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type)

## What it does

The Kiln Fusion Silo's Deep Bore (`u2050.Power_DeepBore`, `needTargetLine:1200`). The target is a drawn line from A (`pos`) to B (`to`). A bore object (the trail, `template`, owned by the silo's owner) is made at A. The charge drills in at A for `drillSeconds`, then moves along the line at `speed` units a second, and the trail follows it on the ground. Every structure whose footprint comes within `reach` of the path travelled so far takes one hit from the weapon `weapon`, once per run. Every ground unit whose footprint comes within `reach` of the path loses `unitFraction` (0.2) of its maximum health, once per run. At B the trail is destroyed and the run is over.

- **Collapse.** The path is the segment each tick covers, so no structure is missed between two ticks. Structures are walked in ascending id order, distances are compared squared. Structures of the silo's own owner and its allies are not hit.
- **Crush (units).** The same segment, a second pass after the structures, in ascending id order. Every owner's units are hit, the silo's own and its allies' included (solar.io, 2026-11-25: "any units"). The hit is `unresistable`, `maxHealth x unitFraction`, source the silo; a unit at or below that share dies. A unit is hit at the moment the head passes it, once per run (its id is in the same `hit` list as the structures'), so one that walks onto the seam later, or drives along it, is not hit again. Not hit (`isBoreUnitTarget`): structures, wrecks, props, projectiles, `inert` and `unattackable` helpers (the trail, a Nanite Cloud), a unit inside a building or transport (the building takes the collapse), and an aircraft in the air.
- **What counts as a structure.** Kind `structure`, and not `wreck`, `prop` or `unattackable`. A destroyed Depot's wreck is therefore not collapsed a second time.
- **The press is refused** (`targetVerdict`, asked by the control bar, the sim and the AI alike) while a run is under way, while the silo is dead, disabled or inside another object, when the template is missing, and for a line that is not finite or has no length.
- **A run ends with the silo.** Its death (`onDie`) or its removal (`onDestroy`) cancels the run and destroys the trail.
- **A disabled silo loses the run** (power lost, a hack, EMP), and its owner is told (`specialPowerRunLost`).
- **The trail is an ordinary object** (`u2050.DeepBoreTrail`, unattackable, vision 100), so anyone with vision sees it coming. It does not open a hole in an enemy base shield (the superweapon sight of the Lance and the Hailstorm does; the bore does not, as the plan asks for no such hole).

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves (null: none) |
| `template` | object id | the trail (`u2050.DeepBoreTrail`) |
| `weapon` | weapon id | the collapse hit (`u2050.Weapon_DeepBoreCollapse`, 2500 unresistable) |
| `drillSeconds` | seconds | the drill-in at A (3) |
| `speed` | units a second | the charge's travel (60, so 2 units a tick) |
| `reach` | world units | how far from the path a footprint may lie and still be hit (50) |
| `unitFraction` | fraction of max health | what each unit on the path loses, once (0.2; the rules key is `unitFraction`, not `unitPercent`: a key ending in `Percent` is converted on load) |

## State

Per run under way: the line (A, unit direction, length), the press tick, the trail's id, how far the charge has travelled and the structures and units already hit. Saved with the class; hashed only while a run is under way. No random draw; the only trig is `dmath.atan2`, for the trail's facing.

## Damage

Each hit is a `makeDamageInfo` from the silo (source: the silo, `sourcePlayer`: its owner, the weapon's damage type and death type). The `damaged` event carries the silo as source, the structure as victim, the damage type `unresistable`, and the amount clipped to what was left.

## AI

`packages/sim/src/aiplayer/doctrine/deepBore.ts`. The line that crosses the most enemy structure value: three lines (through each of the three most valuable enemy structures, one per cluster, `SEPARATE` 120), each starting `LEAD` 200 short of the structure on the side of the AI's headquarters and `LENGTH` 600 long. The score is the build cost of every perceived enemy structure whose footprint lies within `REACH` 50 of the line, each counted once. The best line is fired at 3000 or more, and only after the power's own verdict accepts it. `LEAD`, `LENGTH` and the 3000 threshold are placeholders to be tuned.

## Client

The control bar's line cursor is the one the Lance and the line powers use, with the 1200 cap. The launch's `specialPowerFired` carries `to` (the far end) as well as `pos`, so the client draws the whole lane where the bore will hit as soon as it is fired. It also draws the drill crater, the seam behind the head and a plume on each building the collapse hits (the `bore` look, `docs/client/fx.md` "FI-7 power looks"). The generic power tell is not drawn for a launch with `to`, because the lane replaces it.

## Tests

- `packages/sim/tests/combat/bore.test.ts` (the real 2050 rules, the power's reload zeroed in memory): the drill holds the charge at A for 90 ticks, then 2 units a tick until the trail is gone; each structure on the line is hit once, the one 120 off and the own Depot are not; an enemy Sabre on the line (even driving along it) and an own unit each lose exactly 48 of 240 once, a unit 120 off, a unit that steps onto the seam after the head passed, a garrisoned soldier and an aircraft in the air lose nothing; a second press and a zero-length line are refused; destroying the silo mid-bore takes the trail with it.
- `packages/sim/tests/aiplayer/deepBoreAbilities.test.ts`: the rule picks the line through the production row (two Foundries) over the lone Depot on another line, and the sim accepts it; it stays quiet while the value a line could collapse is below 3000; of two rows of equal building value it takes the one the enemy units stand on (a fifth of their cost is added) and shuns the one its own units stand on.
- `tools/content/tests/fi7-s2.scenario.test.ts`: `powers/kiln/deep-bore.json` passes with its recorded hashes; a checkpoint mid-bore (9050, 9200) restores; the collapse weapon zeroed fails on the Depots standing (`alive s1..s3`); the reach widened to 200 fails on the Depot 120 off the line (`damaged where victim off`); the unit share zeroed fails on the Sabre's and the own Jack's health.
