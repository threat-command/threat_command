# Roster filter (`docs/components/roster-filter.md`)

**Owner:** orchestrator (phase 0); the roster file is data · **Status:** ported · **Phase:** command availability
**Zero Hour source:** none: a milestone scoping device (decision M6-D4, M6-S2) · **Plan:** `docs/plans/milestone-6.md` sections 4, 6.6

## What it does

A match can carry a roster: the ruleset ids (objects and upgrades) it may build and research. Anything else is refused `notInRoster`, for a human and for the computer player alike, and its button is hidden.
M6b removes the filter (deletes the file reference), not code.

## Data

`content/rosters/zh-core-m6.json` (`gen.roster/0`, `packages/packs/src/simRoster.ts`): `{schema, id, description, objects: string[], upgrades: string[]}`, ids only, sorted and unique. 35 objects (USA: Command Center, Power Plant, Barracks, Supply Center,
War Factory, Airfield, Strategy Center, Patriot Battery, Dozer, Chinook, Ranger, Missile Defender, Humvee, Crusader, Tomahawk, Comanche, Raptor; China: Command Center, Power Plant, Barracks, Supply Center, War Factory, Airfield,
Propaganda Center, Gattling Cannon, Speaker Tower, Dozer, Supply Truck, Red Guard, Tank Hunter, Battlemaster, Gattling Tank, Overlord, MiG, Helix) and 23 upgrades (11 USA, 12 China), the lists of plan section 4. Where it comes from:
a scenario's `roster` (a path read by the CLI, or inline), or the game's skirmish setup (`SimSetup.roster`, bundled by the app).

## Rules

- **R1** `SimContent.roster` is `null` (no filter) or `{objects: Set, upgrades: Set}`; `inRoster(content, kind, id)` is true when null or the id is in the set of that kind.
- **R2** `canMakeUnit`, `canStartBuild`, `canPlaceBuild` (objects) and `canResearch` (upgrades) return `notInRoster` before every other check. The `unitBuild`, `dozerConstruct`, `playerUpgrade` and `objectUpgrade` buttons are `hidden` with reason `notInRoster`.
- **R3** The handlers and the control bar use the same verdict (decision M5-D1), so they cannot disagree; the AI asks `WorldQueries.canMakeUnit` / `canStartBuild` / `canResearch` / `inRoster` (same functions) and its commands go through the handlers.
- **R4** Objects that exist without being built (start buildings and units, map objects, spawns, OCL products, crates) are unaffected. An object in the roster is not made buildable by it: prerequisites, limits and money still apply.

## Vectors

`tests/commands/rosterFilter.test.ts` (human train, upgrade and build refused; buttons hidden; the computer player held to the same list), `tests/commands/rosterReal.test.ts` (the file against the real ruleset and the real War Factory's buttons),
`tests/scenario/runnerV2.test.ts`, scenario `m6-p0-roster`.

## Not covered

Dozer-built structures the AI places by script (`buildBuilding` goes through `canStartBuild`, so it is covered once WP-A uses it); a roster per player.
