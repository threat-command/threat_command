# Saved games: `gen.save/2` (and `gen.save/1`)

A saved game is a replay: how the game started, every command the sim applied, and the world hash every 300 ticks. Since stage 2 (`gen.save/2`) it also carries the world's
full state at the save tick (`sim.state`): a load by the same build restores that in a moment instead of replaying; any other build, or a checkpoint that does not restore to
the save's hashes, replays the log as before (design: `docs/plans/save-load.md`). Reader and checks: `packages/client/src/save/format.ts` (`parseSave`); packing:
`packages/client/src/save/pack.ts`; library: `packages/client/src/save/library.ts`. `gen.save/1` documents (no `sim.state`) still load, by replay.

## Document

One JSON object.

| Field | Type | Meaning |
| --- | --- | --- |
| `schema` | `"gen.save/2"` or `"gen.save/1"` | A `gen.save/N` with N > 2 is refused as "made by a newer build". A `gen.save/1` document has no `sim.state`. |
| `meta.title` | string | What the lists show; the player may rename it. |
| `meta.kind` | `manual` \| `autosave` \| `quicksave` | |
| `meta.game` | string | The game (`content/games/<id>.json` id: `zh`, `2050`). A page lists and loads its own game's saves only. |
| `meta.map` | `{ id, label, logicHash }` | `logicHash` is null where the start path does not know it (Zero Hour stock maps). |
| `meta.players` | `{ player, kind, difficulty, faction, color, start, team? }[]` | |
| `meta.guided` | `true`, optional | The game was the guided first game (`start.guided`), which the lists mark. Absent on every other save and on saves from before the mark. |
| `meta.tick` | integer | The save tick, 30 per second. Equals `sim.tick`. |
| `meta.savedAt` | ISO 8601 | Wall clock. |
| `meta.build` | string \| null | `__GEN_BUILD__.id` of the build that saved it. Informational only. |
| `start.kind` | string | The launcher that starts the game again: `setup.skirmish`, `2050.skirmish`, `fixture.skirmish`. |
| `start.prelude` | `{ ticks, difficulty, seed, quiet? }`, optional | A game started in progress (below): the opening the sim played before the person took over. `ticks` is the handover tick, `difficulty` the controller's, `seed` the sim seed that opening was played with (it may differ from the one first tried: a lost opening is played again), `quiet` that the AIs held their attacks. |
| `start.*` | launcher's own | `setup.skirmish`: `model` (the setup screen's `SetupModel`), `request` (the slots it resolved to, Random sides and starts drawn), `autopilot`. `2050.skirmish`: `setup` (`Setup2050`, the map pick inside it), `slots` (resolved). `fixture.skirmish`: `params` (the URL query). All carry `map`. |
| `start.guided` | `true`, optional | `2050.skirmish`: started as the guided first game. A game loaded from the save keeps it (it is the same match), without the coach. |
| `start.mission` | `MissionStart` (`{ id, difficulty, mission }`), optional | `2050.skirmish`: the campaign mission this game plays, the compiled `gen.mission/0` inline (docs/formats/mission.md), so a load rebuilds the world with no mission registry and an old mission version still loads. Passed back into the launch as `SkirmishSetup.mission`; absent in every other game, which then starts and hashes as before. Read with `missionStartOf` (`apps/game/src/save/missionStart.ts`), which refuses a malformed one. |
| `start.mapSource` | `{ v: 1, sourceHash, data }`, optional | `2050.skirmish`: the map's source folder (`map.json`, `height.png`, `paint.png`, `passability.png`; docs/formats/map-src.md) as a ustar, gzip, base64 (`apps/game/src/save/mapSource.ts`), for a generated, core or library map. A load compiles it and plays that map when it has the save's `logicHash`; a save without one (made before it existed), or one that cannot be read or compiles to another map, makes the map again from its pick as before. Measured: 0.3 MB of JSON for the 2-player map of a test save. Zero Hour saves have none. |
| `sim.tick` | integer | |
| `sim.contentHash` | string | `SimContent.contentHash` of the compiled ruleset after the start overlays. |
| `sim.hash` | 8 hex | `World.hash()` at the save tick. |
| `sim.controllersHash` | 8 hex | `World.controllersHash()` at the save tick (`00000000` without AI). |
| `sim.checkpointEvery` | integer | 300. |
| `sim.checkpoints` | `[tick, hex8][]` | `World.hash()` at every multiple of 300 the game passed. |
| `sim.log` | `{ tick, source, command }[]` | `World.commandLog()`: each command with the tick it was applied on and `player` / `ai` source, in tick order. |
| `sim.pending` | same | Commands queued for the tick after the save (sent, not yet applied). |
| `sim.state` | object, optional | `gen.save/2`: the full-state checkpoints (below). Absent when the worker could not make one; the save then loads by replay. |
| `client.camera` | `{ x, y, zoom, yaw, pitchDeg? }` | |
| `client.selection` | object ids | |
| `client.groups` | `{ "1".."9": ids }` | Control groups. |
| `client.speed` | number | Game speed. |

## `sim.state` (gen.save/2)

| Field | Type | Meaning |
| --- | --- | --- |
| `simVersion` | string | The sim build that made the checkpoints: a hash of `packages/sim/src`, `packages/packs/src`, `apps/game/src/sim` and the end-screen tracker (`virtual:gen-sim-version`, `packages/client/src/dev/simVersionPlugin.ts`). A load takes a checkpoint only when this is its own. |
| `format` | integer | The checkpoint layout (`CHECKPOINT_FORMAT` of `@threat-command/sim`, 1). |
| `encoding` | `"json+gzip+base64"` | |
| `checkpoints` | `{ tick, hash, controllersHash, bytes, packed, data }[]` | Ascending tick, none after `sim.tick`; a save writes one, at the save tick. `data` is the checkpoint JSON, gzip-compressed (`CompressionStream`), base64. `bytes` is the JSON's size, `packed` the gzip's. `hash` and `controllersHash` are the world's at `tick`. |

The checkpoint JSON is `{ world, host }`. `world` is the sim's `WorldCheckpoint` (`packages/sim/src/persist/checkpoint.ts`):

| Field | Meaning |
| --- | --- |
| `format`, `tick`, `hash`, `controllersHash` | As above. |
| `objects` | `[id, template, owner][]`: every live object, ascending id, which the load rebuilds from its factories before it writes the state in. |
| `log` | `{ length, hash }` of the command log at `tick` (the log itself is `sim.log`, cut at `tick`; the load requires the same length and FNV hash). |
| `handlers`, `behaviours` | The command handler types and AI behaviour kinds the world registered; a world that registers others refuses the checkpoint. |
| `live` | Milestone 7: the last accepted `overlay.apply` stack and its counters, re-applied to the fresh world's content first; null without live content. |
| `externals` | Paths into `World.content` and `World.map` that `['x', k]` tokens name. |
| `graph` | `{ nodes, root }`: the world's reachable state. A value is `null`, a boolean, a string, a finite number, or an array with a tag: `['u']` undefined, `['n', 'NaN' \| 'Inf' \| '-Inf' \| '-0']`, `['r', i]` node `i`, `['f', h]` a function (the FNV of its source; the rebuilt world must have it), `['g']` an accessor, `['o', id]` a live object, `['c', id, i]` component `i` of an object, `['p', i]` a player, `['s', name]` a service, `['W']` the world, `['V']` the controllers' view, `['k', name]` a registered constant, `['x', k]` content. A node is `['A', ...items]`, `['O', class \| null \| '-', key, value, ...]` (a registered class name, a plain object, a null prototype; a `~key` is non-enumerable), `['M', k, v, ...]`, `['S', ...items]` or `['T', ctor, base64]` (a typed array). Root keys: `kernel` (the world's own record: tick, next id, objects, controllers, per-world `persistent` records ...), `pending`, `events`, `rng`, `players`, `relations`, `services`. |

`host` is the worker host's own part (`HostCheckpoint` in `apps/game/src/sim/protocol.ts`): the end-screen numbers so far and whether the local player's defeat was already told.

Sizes (Node, `scripts/measure-saveload.ts`, decision SL-D14): a 4-player 2050 game 11.7 to 12.4 MB of JSON, 0.46 to 0.48 MB gzipped, 0.62 to 0.64 MB in the save; Tournament City (4 players, 450 to 580 objects) 27 to 28 MB, 0.6 to 0.8 MB gzipped, 0.8 to 1.0 MB in the save.
Most of the JSON is typed arrays (the pathfinding grid, the shroud), which compress well. The A* searcher's scratch arrays hold only the current search's cells (`begin()` zeroes the previous search's), and its per-slice scan caches are not saved.

## Load

The running game is taken (in memory) before it is left for the load. If the load fails it is started again; if that fails too it is written as `<game>-recovery` ("Before a failed load").

1. `parseSave`; the page's game must equal `meta.game`; a launcher for `start.kind` must exist; `checkpointEvery` must be 300.
2. The launcher starts the game as its start path does, and checks the map's `logicHash` when the save has one (2050). For a generated 2050 start without a matching embedded map, it tries the current generator first, then tries 1.9.0 once if the current hash differs. The older map is used only if its hash matches exactly. New games use the default generator. A bundled test save refused for a map-hash mismatch does not play a fresh opening.
3. The worker builds the world and refuses a different `contentHash` before the first tick.
4. The worker replays: before each tick it queues the logged `player` commands of that tick; the AI controllers run and issue their own commands (the logged `ai` ones are skipped).
   At each checkpoint tick the world hash must equal the save's, else the load stops with "diverged by tick T".
5. At `sim.tick` both hashes must match; the `pending` commands are queued for the next tick; the world is paused and the page restores the view, then resumes.

With `sim.state` (gen.save/2), between steps 3 and 4: the page unpacks the checkpoints; the worker, on its first pump, takes the latest one at or before `sim.tick` whose
`simVersion` and `format` are its own, restores it into the fresh world (with the log cut at its tick, and the commands queued at its tick dropped: they come again from the
log or `pending`), and requires the restored world's hashes to be the checkpoint's (and the save's own hash list's at that tick). Then step 4 replays only the commands after
that tick (none, for a checkpoint at the save tick). A refused checkpoint is followed by the next older one; with none left the worker builds a fresh world and replays the whole
log. The result says which (`via: 'checkpoint' | 'replay'`, `from`, `fallback`), and the page tells the player when a checkpoint was refused.

Determinism across engines. A replay reaches the saved hashes in any JavaScript engine, because the sim and the map generator use `dmath` (docs/decisions.md "Deterministic maths across engines"); the ten test saves replay in Node 24 and Chrome 156 alike.
A save made before a change to the sim, the rules or the generator may no longer replay (the same refusal as any build that plays the game differently): the load stops at the first checkpoint that differs with "This build plays the saved game differently: the world diverged by tick T" and starts nothing. A save made by the headless harness (`scripts/testSaves/lib.ts`) before it passed the map's roads has no bridges in its world, so on a map with a river it is refused in the page the same way; `npm run test-saves` makes them again.

A game loaded and saved again has the same log, checkpoints and pending commands as the save it came from, and (loaded from its checkpoint) the same checkpoint.

## Games started in progress

A game started with the setup's **Start at** choice (docs/decisions.md "Start in progress") has `start.prelude`. The start path builds the world with `SkirmishSetup.prelude`: player 1 is a
`computer` player with a controller of `prelude.difficulty` (and, when `quiet`, a no-rush window that lasts to `prelude.ticks`), and the sim host takes the controller away and makes the
player a `human` one once the step of tick `prelude.ticks` is done (`SimHost.maybeHandOver`: the same place in the live loop, a load's replay and a restore). So the log holds
`ai` commands for player 1 up to the handover tick and none after it, the world hash changes at that tick (the player's type is hashed), and the hash list records the handed-over
world's hash at the handover tick when that is a checkpoint tick. A load by replay builds the same world and replays across the handover; a load by checkpoint made after the handover
makes the fresh world a handed-over one first (no controller for player 1, a human player) and restores into it. The save needs nothing else: the opening is the setup's own play.

## Library layout

In the content store the map library uses (the chosen folder, or the browser's private storage):

```
saves/library.json        gen.save-library/0: { saves: { <id>: <meta> + { bytes, thumb } } }
saves/<id>/save.json      the document above, gzip of its JSON (SL-D15); a plain-JSON file from an earlier build still reads (the reader checks for the gzip header 1f 8b)
saves/<id>/thumb.jpg      320 x 180 JPEG of the 3D view, optional
```

Ids: `s-<yyyymmddhhmmss>-<4 hex>` for manual saves, `<game>-autosave-1..5` (rotating: an empty slot first, else the oldest; slots 1 to 3 of earlier builds stay valid), `<game>-quicksave`. The index is written last. Writes take `lock.json`.

## Export file (`.tcsave`)

The document plus `thumbnail`: a `data:image/jpeg;base64,...` URL or null, as gzip of the JSON (SL-D15); import also reads a plain-JSON file. Import parses it, takes the thumbnail out, and saves it as a new `manual` save.

## Backup file (`.tcsaves`)

"Export all" on the saves screen: gzip of `{ "schema": "gen.save-backup/1", "saves": [ <.tcsave document>, ... ] }`, every readable save of the game. Import checks every member before it writes any, and adds each as a new `manual` save.
