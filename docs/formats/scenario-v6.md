# `gen.scenario/6`: a map by reference

`gen.scenario/6` is `gen.scenario/5` plus one map form:

```json
"map": { "ref": "gen.first-light", "logicHash": "3b831f07e4debc80eedfb13c25a71886090a708ebc3c4700a9751dad5f4c8fad" }
```

`ref` is a map id; `logicHash` the SHA-256 of the map's decoded logic content (`docs/formats/map-src.md`, "Identity"). A document that names no such map is valid at v5 unchanged, and a `ref` map in any document but a v6 one is refused (`map.ref`).

The sim reads no files and cannot hash a map file, so the runner gets maps from a library: `refMapBuilder(maps, base)` takes a `Map<id, { source, logicHash }>` that the map tools fill. It refuses a map whose hash differs from the recorded one with a message that names both hashes (and a map that was not loaded, naming the ref and the hash it needs). A replay is never played on a map that is close enough.

The command line resolves the core maps with `--map-refs packages/mapkit/cli/mapRefs.ts`:

```
npm run scenario -- packages/mapkit/scenarios/first-light-ai.json --map-refs packages/mapkit/cli/mapRefs.ts
```

## Missions (Campaign)

A `gen.scenario/6` document may carry `mission`, a compiled mission (`compileMission`, `docs/formats/mission.md`). The runner then makes the world with `SimConfig.mission`, places the mission's start groups after the skirmish block, and installs the mission director unless `run.controllers` is `"off"`. Scenario player `n` is the mission's slot `n`; a script player is a scenario player with no objects. A world without `mission` is exactly the v5 world.

Three more command types name no objects and act for the neutral player the mission stands for (`player` is any scenario player id): `mission.spawnTeam` `{ team, area }`, `mission.objective` `{ id, state }` and `mission.end` `{ result }`. The sim accepts them only from `source: "ai"` (the director's); from `"player"` it refuses them `missionOnly`. A log of a director's run replays with `run.controllers: "off"` and `logToScenarioCommands` (which writes `mission.spawnTeam`'s area as `area`) to the same world hash at every tick. The `victory` check's `cause` may be `mission`.
