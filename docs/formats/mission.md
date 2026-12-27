# `gen.mission/0`: a campaign mission

One JSON file per mission: `content/campaign/act<n>/<id>.json` (mission 1.1 is `content/campaign/act1/landfall.json`). The text a mission shows lives beside it in `content/campaign/words/<id>.md`, keyed by the lines the triggers name. Plan: `docs/plans/campaign.md`; design: `docs/plans/campaign-2050.md`.

Types and compiler: `packages/packs/src/mission.ts` (pure, runs in the browser). The validator, `validateMission`, is `packages/packs/src/missionValidate.ts`.

## Document

```json
{
  "schema": "gen.mission/0",
  "id": "landfall", "version": 1, "number": "1.1", "act": 1, "words": "landfall",
  "map": { "core": "first-light" },
  "difficulty": { "default": "easy" },
  "setup": { "cash": 5000, "noRushMinutes": 5, "superweapons": "none" },
  "players": [ ... ], "areas": [ ... ], "units": [ ... ], "teams": [ ... ],
  "objectives": [ ... ], "triggers": [ ... ]
}
```

| Field | Meaning |
|---|---|
| `id` | Stable key for progress, the URL and saves. |
| `version` | Bump when the content changes. |
| `number` | What the player sees ("1.1"). |
| `act` | Act number. |
| `words` | Id of the words file. |
| `map.core` | Core map slug. |
| `difficulty.default` | `easy`, `normal` or `hard`. |
| `startView` | (optional) The area the camera opens on when a new game starts, where the start building is not the force to look at. The client's alone: not compiled. |
| `names` | (optional) `{ template: name }`: what this mission calls a template on screen. The client's alone: not compiled. |
| `marks` | (optional) `{ while, after?, until?, at, r?, name? }[]`: a ring on the ground and the radar, with `name` over it, while one of the `while` objectives is active (`after`: only once one of those is complete; `until`: gone once one is). `at` is an area id or `[x, y]` with `r`. The client's alone: not compiled, so it never changes a hash. Use it wherever a line or a hint sends the person somewhere they cannot see; `apps/game/tests/campaign/signposts.test.ts` holds spoken promises to it. |
| `setup` | `cash` at the start; `noRushMinutes` (AI attacks nothing before it; a number or a `Scaled` per difficulty); `superweapons: "none"` bans them; `overrideTheft: { power, kinds }` (optional) lets that special power (the Jack's `u2050.Ability_JackJackOverride`) also take enemy objects of those kinds and keep them until they die (the mission-only theft switch of `setOverrideTheft`, docs/components/blink-override.md; written at the start, and a mission without it writes nothing); `powerHackHold: { from, to }` (optional, game seconds) refuses a power hack on slot 1 inside the window, so the hacker launches it after `to`. |
| `feats` | Reserved (E9). Absent or `[]`. |

Optional fields (Act 1; every one is absent when unused, and a mission that uses none compiles to the same hash as before):

| Field | Meaning |
|---|---|
| `timers` | `{ id, shown }[]`. A shown timer's label is the words key `<words>.timer.<id>`. |
| `objects` | `{ team, owner, template, at: [x, y], yaw? }[]`: single objects placed at the start and recorded under `team`. `owner` may be `0` (neutral: a prop or capturable; the spacing check ignores it). `later: true` (optional) holds the object back: it is not placed at the start but by a `placeObjects` for its `team` (a team may mix start and later objects). A mission with no `later` object compiles and plays as before. |
| `without` | (optional) `{ template, at: [x, y] }[]`: neutral objects of the map this mission leaves out (4.1 drops the Drone Tower over the ground beside its start). Absent when unused. |
| `after` | Mission ids that must be won first. The board reads it; it is not compiled, so it never reaches the sim or the hash. |

A `Scaled` number is either a number or `{ "easy": n, "normal": n, "hard": n }`.

### Players

`slot` is the 1-based player index in the match. Exactly one `human`, at slot 1.
- `human`: `faction`, `general`, `start` (start position on the map), `team`. `general` may be `"pick"` (the person chooses; the compile takes the pick). `base: "none"` starts the player with no base. `deny?: string[]` lists templates the person may not build (slot 1 only; AI slots are unaffected; absent when unused).
- `ai`: the same, plus `level` = `{ easy, normal, hard }`, the AI level used at each difficulty.
- `script`: `faction`, `team`, and either `colorOf` (a slot player whose colour it wears) or `color` (a palette index). No start, no controller; the director spawns its units and the victory service never counts it.

### Sides

For a finale where the person picks their faction. `sides?: string[]` (two or more faction ids) is the list they pick from; it is never compiled. With it:
- slot 1's `faction` may be `"pick"`; the compile writes the picked side there.
- `side?: string[]` on any entry of `players`, `units`, `teams`, `objects` and `triggers` keeps the entry only for those sides, and the list never reaches the compiled form (as a trigger's `difficulty` list does). An entry with no `side` is kept for every side. Two player entries may share a slot if their `side` lists do not overlap (the other sides' allies, for instance).
- `compileMission(doc, difficulty, general, side)`: `side` defaults to the first of `sides`. A document with no `sides` compiles exactly as before, so every committed mission keeps its pinned hash. Each side compiles to its own concrete players and its own hash.
- Words: the briefing reads `<words>.brief.<side>` before `<words>.brief`, and the debrief reads `<words>.debrief.win.<side>` before `<words>.debrief.win`.

### Areas, groups and teams

- `areas`: `{ id, circle: [x, y, r], shown?: true, name?: string }` in map units. `name` (shown areas only; client only) is written over the ring (and over a map structure's badge, where one stands there), and its first word on the radar. `shown` draws the area as a ring on the ground (client only; never compiled, so it never reaches the sim or the hash).
- `units`: groups placed at the start (setup, not commands): `{ team, owner, at: <area id>, units: [{ template, count: Scaled }] }`.
- `teams`: groups a trigger spawns later: `{ id, owner, units: [...] }`.
- Result cards: `<words>.debrief.win` and `<words>.debrief.lose`; `<words>.debrief.lose.<line>` (optional) is read instead when that line was said as the mission was lost, to give the reason.
- `objectives`: `{ id, kind: "primary" | "optional", start: "hidden" | "active", tally?, choiceOf? }`. `choiceOf` names the primary objective this one is one way to complete (3.2's crossings): a won mission's result card leaves out the ways not taken, and lists no primary as still to do. `tally` names a flag some action sets; the objective panel then counts towards it ("2 of 4"), from the `atLeast` of `teamDestroyed` conditions in the first trigger of this difficulty that sets the flag.

### Triggers

`{ id, difficulty?, when: Condition[], do: Action[] }`. Conditions are ANDed. A trigger is checked at most once a tick, in file order, and fires once. `difficulty` (a list of distinct `easy`, `normal`, `hard`) keeps the trigger to those difficulties: the others compile without it, so their hash is what it would be without the trigger. An `end` inside such a trigger does not count as the mission's way to win or lose.

| Condition | Holds when |
|---|---|
| `time { atLeast }` | game seconds reached |
| `owns { player, template \| team, count, packed?, forSeconds?, timer? }` | exactly one of `template` and `team`: the player has at least `count` live, finished objects of the template, or of the team's recorded members. `packed: true` (with `template`) also counts an object packed up from that template, which unpacks into it again (a Hideout on the road as a Caravan). `forSeconds` and `timer` hold as for `areaHas` (top level of `when` only) |
| `atLeast { count, of }` | at least `count` (1 to the list's length) of the inner conditions hold. Pure; no timed condition inside |
| `teamDestroyed { team, left? }` | the team had members and none is alive, or, with `left`, at most that many are |
| `playerDefeated { player }` | the victory service has defeated the player |
| `objective { id, is }` | the objective is in that state |
| `flag { name }` | a trigger has set the flag |
| `areaHas { area, player \| team, template?, count, forSeconds?, timer? }` | exactly one of `player` and `team`; `template` (not with `team`) counts only objects of that template: at least `count` live, finished objects inside the circle (aircraft overhead count). With `forSeconds` it holds only once that test has held without a break for that many game seconds, and resets the moment it fails; allowed only at the top level of a trigger's `when`. `timer` (only with `forSeconds`) names a declared shown timer the director starts when a hold begins and clears when it breaks |
| `not { of }` | the inner condition does not hold |
| `all { of, forSeconds, timer? }` | every inner condition holds together, without a break, for `forSeconds`: one hold with one clock, so any of them failing restarts it and clears `timer`. Use it where one shown timer must count a win made of several conditions. Top level of `when` only; no timed condition inside. An inner `owns` or `areaHas` may carry `brokenSay`, a `say` line said when that condition breaks a running hold |
| `timerDone { timer }` | the timer ran out; false until it has been started |
| `any { of }` | any of the conditions holds |
| `standing { player, atMost }` or `standing { team, atMost }` | with `player`: the player still has at least one object that counts for victory (a structure of kind `mpCountForVictory`, or a Fray Caravan, as the victory service counts them), and no more than `atMost`; with `team`: the team still has at least one live member, and no more than `atMost`. Exactly one of `player` and `team` |
| `noKills { player, forSeconds }` | the player's kill count has not risen for `forSeconds` game seconds, counted from the start of the mission (the director keeps a watch on each player a `noKills` names) |

| Action | Effect |
|---|---|
| `spawnTeam { team, at }` | creates the team at the area centre (`mission.spawnTeam`) |
| `orderTeam { team, order, to, via? }` | `attackMove`, `move` or `guard` to the area centre, for the recorded ids; issued the tick after a spawn. `via` (area ids to pass through first) is allowed only with `move` and `attackMove` |
| `startTimer { timer, seconds }` | starts the timer (`mission.timer`); starting a running one restarts it |
| `powerCut { player, seconds }` | cuts the player's power (`mission.powerCut`) |
| `placeObjects { team }` | places the team's `later` objects in file order, complete, at their exact points, and records them under the team (`mission.placeObjects`). A unit standing in a placed footprint can still leave. Refused at load: a `later` that is not `true`, a team with `later` objects that no `placeObjects` names, a `placeObjects` whose team has none, two `placeObjects` for one team. Each hostile `later` object is spaced under S2, never S1 |
| `camera { to }` | pans the client to the area centre (`missionCamera`) |
| `ping { to }` | one radar mark at the area centre, the camera left alone; a client event only (`missionPing`) |
| `pingStanding { player }` or `pingStanding { team }` | marks on the radar each object that the same `standing` would count: the player's objects that count for victory (in id order), or the team's live members (in the order recorded); a client event only (`missionPing`, one per object) |
| `objective { id, state }` | `active`, `complete` or `failed` (`mission.objective`) |
| `say { line }` | a words key; a client event only (`missionSay`) |
| `setFlag { name }` | sets a flag |
| `end { result }` | `win` or `lose` (`mission.end`) |

## Compiled form

`compileMission(doc, difficulty = doc.difficulty.default, general?, side = doc.sides?.[0]): CompiledMission` (`general` replaces a human `"pick"`; `side` picks the entries named in `side` lists and replaces a human faction `"pick"`) resolves each `Scaled` to a number, each area to `{ id, x, y, r }`, and each AI level to the one for `difficulty`, and leaves out a trigger whose `difficulty` list does not name it (the list itself is never compiled). Slot players come first, then script players, each in file order. `hash` is FNV-1a 32 over the canonical JSON (`stableJson`) of every other field. The sim only ever sees `CompiledMission` (`SimConfig.mission`); the difficulty choice stays in the client. The compiler does not validate.

`MissionStart = { id, difficulty, mission: CompiledMission, general?, side? }` is what a game start carries (`SkirmishSetup.mission`, and a save's `start.mission`).

## Sim contract

The director is not a `Controller` (it acts for every player). It issues commands with source `'ai'` and `player: 0`:
- `mission.spawnTeam { team, at }`, `mission.objective { id, state }`, `mission.end { result }`.
- Any `mission.*` command from another source is refused `missionOnly`.
- `mission.placeObjects { team }` (from the director only, like every `mission.*`).
- `mission.timer { timer, seconds }` and `mission.powerCut { target, seconds }` (seconds already resolved for the difficulty).
- Events: `missionSay { line }`, `missionObjective { id, state }`, `missionCamera { x, y }`, `missionPing { x, y }` (the radar draws it as a ring in the 2050 signal for 12 s); none is hashed.
- The director's record (fired triggers, flags, held orders) folds into `controllersHash()`. Its timed-`areaHas` holds and its `noKills` watches (`{ player, count, since }`) exist, and are hashed behind their own tags, only in a mission that uses them.
- `MissionView.timers` and `MissionWorldState.timers` (`{ id, end }[]`) are absent when the mission declares no timers; they fold into `hash()` behind a tag only then.
- `mission.end` calls `VictoryService.declare`; the game over carries `VictoryCause 'mission'`.
- `World.mission()` returns the read-only `MissionView` (objective states, how it ended), or null without a mission.

A world without `SimConfig.mission` behaves and hashes exactly as before.
