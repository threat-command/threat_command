# Component: `power.recallUnits` (`docs/components/recall-units.md`)

**Owner:** 2050 faction identity plan task FI-7 slice A3 (`docs/plans/2050-fi7-powers.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour hashes are unchanged).

## What it does

Argent's Recall (level 2 card). Up to 6 selected units return to the Command Hub. The button has no cursor: pressing it sends the player's current selection.

- **The command field (a Zero Hour seam, additive).** `specialPower` and `specialPowerShortcut` take an optional list `objs` (`PowerTarget.objs`). A button option `needSelection:<max>` makes a power take it (`selectionCapOf`, `packages/packs/src/simComponents2050.ts`; the sim, the AI and the client read the option through that one function). Every other button refuses a command that carries `objs` (`invalidTarget`), and a selection button refuses a position, an object or a line, so no Zero Hour button ever reads the field.
- **The list is untrusted** (it comes from replays and the network). `powerTargetVerdict` checks its shape before anything is looked up: an array of 1 to `max` distinct safe non-negative integers. A string, `NaN`, `Infinity`, a fraction, a negative number, a repeat, a null entry, a non-list or a seventh id is refused. The module checks it again, then looks each id up.
- **The module's verdict** (`targetVerdict`, asked by the control bar, the sim and the AI alike) refuses the whole press (`invalidTarget`, nobody moves) when the caster is not free (dead, under construction, disabled, contained), when any id is not an **own**, alive, finished, uncontained ground unit or infantry (an enemy's, an ally's, a structure, an aircraft, a rider inside a transport, a dead unit, an id that names nothing), when no own finished `hubTemplate` stands, or when not even the first unit has a free point to stand on. A refused press starts no reload.
- **The move.** Each unit goes to the Hub nearest where it stands (squared distance, the lower id on a tie; a hub under construction is not a destination), at the first free standing point within `spread` of that hub's exit (its centre when it has none), by `teleportTo` (`spatial/teleport.ts`, shared with the Wraith's Blink): health, veterancy and upgrades are kept, the unit's order is cancelled and a `teleported` event is told. Units go in list order, so each search sees the units placed before it. A unit with no room left stays where it is.
- **The reload** (90 s) is the power slot's. As for every power, it starts when the host is made, so the Hub's first 90 s are the first cooldown.
- **The button.** The power is shortcut-only (`shortcutOnly` in the power template, `tools/content/lib/archetypes.ts`): a button on the Hub would have the Hub itself selected, so it would always be refused.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves (filled by the content build) |
| `startsPaused`, `scriptedSpecialPowerOnly` | bool | the kernel's registration flags |
| `maxUnits` | integer, at least 1 | the longest list (6); the button's `needSelection:<max>` is the same number |
| `hubTemplate` | object id | the destination: `u2050.CommandHub` |
| `spread` | world units | how far from the hub's exit a free point is searched (120) |

## State

None. No random draw. The power is registered again by `onCreate` after a checkpoint load.

## Client

`targetSpecOf` (`packages/client/src/ui/powerModel.ts`) reads `needSelection:<max>` as `{ kind: 'selection', max }`. `immediateCommand` (`packages/client/src/ui/targeting.ts`) sends the first `max` ids of the selection as `objs` on the shortcut command, at once on the click (no targeting mode, no cursor).

## AI

A doctrine pass (`aiplayer/doctrine/recallUnits.ts`, registered in `passes.ts`): in a lost fight (the enemy value within 400 of the unit at least 1.5 times the own value there, the unit counted) up to 6 own ground units under 40% health and further than 800 from their nearest hub are recalled, the most valuable first (the lower id on a tie). The press goes through `selectionPowerVerdict` (the sim's verdict) first; a ready module of an own object that holds the science is the host. Test `packages/sim/tests/aiplayer/recallAbilities.test.ts`.

## Tests

- `packages/sim/tests/combat/recallUnits.test.ts`: six Sabres 1300 away within 120 of the Hub the tick after the press, distinct spots, the reload; nearest hub, unfinished hub skipped; a seventh id (`seventh id refused`), an enemy id (`enemy id refused`), an ally id, malformed lists, a structure, an aircraft, a dead unit, a rider in a Mender, no science; only a selection button takes a list.
- `packages/sim/scenarios/u2050/powers/argent/recall.json` with `tools/content/tests/fi7-a3.scenario.test.ts`: the same on the real rules, a replay from the command log, a checkpoint after the refusals and after the recall, and the run without the module (it fails on the named checks).
