# Production prerequisites, and the upgrade prerequisite (`docs/components/production-prerequisites.md`)

**Owner:** 2050 (Null Directive pilot) for the upgrade entry; the rest is Zero Hour's `ProductionPrerequisite`.
**Code:** `packages/sim/src/commands/availability.ts` (`prerequisitesMet`, `missingUpgradePrerequisite`, `canBuild`), `packages/packs/src/rules.ts` (`PrerequisiteV0`), `tools/content/build-rules.ts` + `tools/content/lib/model.ts` (the toolchain)
**Tests:** `packages/sim/tests/commands/upgradePrerequisite.test.ts`, scenario `u2050/generals/grid-herald-prerequisite`, `tools/content/tests/modes.test.ts`

## The entries

An object's `prerequisites[]` (ruleset `objects`) must ALL hold for the player to build it (EA `ProductionPrerequisite::isSatisfied`):

| Entry | Holds while |
|---|---|
| `{ anyOfObjects: id[] }` | a completed object of one of these templates stands (under construction does not count) |
| `{ science: id }` | the player owns the science |
| `{ upgrade: id }` (2050; optional; `gen.rules/5` and later; Zero Hour never uses it) | the player owns that **player** upgrade (`PlayerState.upgrades`). An upgrade in production does not count. |
| `{ withoutUpgrade: id }` (2050 generals; optional; `gen.rules/5` and later; Zero Hour never uses it) | the player does **not** own that player upgrade. This is how a general removes a unit: the general's upgrade makes the entry unmet. It refuses with the plain `prerequisites` (never `needsUpgrade`, since nothing can be researched to fix it), `missingPrerequisites` lists it as `{ kind: 'withoutUpgrade', id }`, and a `train` / `build` command is refused like any other unmet prerequisite. Test: `packages/sim/tests/u2050/generalsLadders.test.ts`. |

## Refusal and what the bar shows

`canBuild` refuses with `prerequisites` as before. When the ONLY unmet entries are `{ upgrade }` ones it refuses with **`needsUpgrade`** instead (`missingUpgradePrerequisite` names the first), so a unit with a missing science or building still reads "A required building or upgrade is missing". The button is `restricted` (drawn disabled, not hidden) and `CommandButtonView.requires` carries the upgrade id; the bar words it `Requires <name>`: a skirmish mode by its setup label ("Requires Aggressive mode", `upgradeName` in `apps/game/src/ui/controlBar.ts`), any other upgrade by its id ("Requires Foo Bar"). A `train` / `build` command the player sends anyway is refused with `commandRejected { reason: 'needsUpgrade' }`; nothing is queued or charged.

The client hides other players' modes (`docs/decisions.md`, "Skirmish modes"): the bar only ever draws the local player's own buttons, so the text names the viewer's own missing upgrade and reveals nothing of an opponent.

## Faction data (`tools/content/assignments.json`)

`factions.<slug>.production.<entry slug> = { at: [structure names], requiresUpgrade: "<upgrade name>" | [names] }` makes a document entry that is not a unit-built-at-a-structure (a `support` entry) buildable at those structures, and gives its object one `{ upgrade }` prerequisite per name (the upgrade as an `upgrades` mapping or a mode spells it, `Mode Aggressive`). The model checks that the entry, the structures and the upgrades exist. Without `requiresUpgrade` the entry is simply buildable there. Today: the Null Directive's Herald, at the Fabricator, `Mode Aggressive` (a walking reactor; Defensive and mode-less players cannot build it, but may still own one placed or captured).

## Vectors

Unit test (fixture world): not met without the upgrade, met once owned, not met while only in production, per player, and a science or object group unmet beside it stays `prerequisites`. Scenario: three players with Core, Reactor and Fabricator order a Herald at tick 1: the Aggressive one gets it (supply 4 + 6 + 8), the Defensive one and the mode-less one are refused `needsUpgrade`, charged nothing, and keep a supply of 10; the Defensive player's Mite is accepted.
