# Component: bridges (`bridge`, `bridgeTower`, `bridgeScaffold`; `docs/components/bridges.md`)

**Owner:** Milestone 3b · **Status:** partial (death effects and OCLs, attack points; see "Not ported") · **Phase:** normal
**Zero Hour modules:** `BridgeBehavior` (`GameLogic/Object/Behavior/BridgeBehavior.cpp`), `BridgeTowerBehavior`, `BridgeScaffoldBehavior`, `Bridge` / `BridgeInfo` / `TerrainLogic` bridge list (`GameLogic/Map/TerrainLogic.cpp`), `PathfindLayer` and `Pathfinder::addBridge`, `changeBridgeState`, `updateLayer`, `findBrokenBridge` (`GameLogic/AI/AIPathfind.cpp`), `W3DBridgeBuffer` (draw) · **Plan:** the Milestone 3b brief; decisions M3b-D1 to D6

## What it does

A bridge is a deck above the terrain that ground units walk on and under. Each bridge is a **pathfinder layer**: ground units path onto it at its two ends, stand at deck height, and pass over units standing on the ground below. A bridge can be destroyed (everything on it falls and dies, the layer closes) and a dozer can repair it, working under a scaffold at one of its towers. Map-placed bridges come from `gen.map/3` (`docs/formats/maps-v3.md`); landmark bridges are ordinary placed objects whose deck is their box.

## Configuration

| Module | Field | Unit | Meaning |
|---|---|---|---|
| `bridge` | `lateralScaffoldSpeedPerSec`, `verticalScaffoldSpeedPerSec` | per second in the ruleset, per tick in the sim | how fast a scaffold piece slides along the deck and rises (`GenericBridge`: 100 and 70) |
| `bridgeTower`, `bridgeScaffold` | none | | the tower follows its bridge, a scaffold piece follows `bridge` |

Template facts of the bridge (towers, scaffold, scaffold support) come from `MapSource.bridgeTemplates` (the pack's `roads.json`). `GameData.bridgeRepair` (default true) switches player repair on; false restores the shipped game, where `ActionManager::canRepairObject` refuses bridges and towers. All three types are registered only for content that configures them (`parts/m3b.ts`), so a `gen.rules/4` pack from before this milestone is unchanged.

## The layer in the pathfinder

Cell indexes: ground cells first, then each bridge layer's cells (`PathGrid.layers[]` windows, `layerOf`, `connect`, `cellOn(layer, cx, cy)`, which falls back to the ground cell outside the window, as EA's `getCell` does). Classification (`path/layers.ts`, `PathfindLayer::classifyLayerMapCell`): a cell with all four corners on the deck is **clear**; a cell on the deck's side line is **bridge-impassable** (type 6, `PATH_CELL_BRIDGE_IMPASSABLE`); a cell on an end line is clear; an **entry** cell is clear and links to the ground cell beside it, in both directions. **Clearance rule:** where the ground is less than 10 (`LAYER_Z_CLOSE_ENOUGH`) below the deck, the ground cell under a deck cell becomes bridge-impassable (the unit stands on the deck, not under it) unless it is an obstacle. A **closed** layer (rubble, or repaired under a scaffold) has every cell bridge-impassable and its links cut.

- **A\*** moves between the two linked cells when a cell is closed (`changeLayers`); path nodes carry a layer. The optimizer looks at most 3 nodes across a change between ground and a bridge (`ALLOWED_STEPS`), as EA does.
- **Zones:** one zone per layer, unioned with the ground zone at every clear connected ground cell, for every locomotor. A closed layer joins nothing, so `reachable` falls to false and the AI can ask `findBrokenBridge` which closed bridge would join two points.
- **Pinched ring (not in EA, deviation 5):** a clear deck cell touching a bridge-impassable cell of the same layer is marked pinched, so the route keeps to the middle of a diagonal deck. Without it a group of eight tanks jammed on the edge cells of Final Crusade's arch bridge.

## The object layer

`SimObject.pathLayer` (0 = ground, k = the k-th bridge). `Pathfinder.updateLayer(obj, layer)` (EA `updateLayer`): the object is put on the layer only if it is really on that bridge (`BridgeSet.interacts`), else on the ground; locomotion calls it every tick while the object or its path is on a layer, so a unit that walks off the end of a deck is back on the ground. On a deck the unit stands at the deck plane plus 2.5 (`BRIDGE_STAND_RAISE`, EA's "for bridges that are too high"); the deck is level across and slopes along the bridge between the end points (`bridge/geometry.ts`: corners from the end points, `normal = (-dy, dx)`, `fromLeft = from + normal * maxY * scale`; landmark corners from the object's box). Units on different layers do not hold, slow, push or collide with each other (`unitAhead`, `holdBack`, `keepApart`, the collide pass). `relativeToHighestLayer` fliers (the drones) hover over the highest open deck under them (`highestLayerForDestination`), reading the deck height past its edge (`clip` false) so the height does not drop as they slide off. A unit on a deck that finds the way straight out of an overlap blocked by the side cells slides out sideways (not in EA).

`debug.kill` on a bridge or tower goes through its body (so the layer closes and the units on it die) instead of destroying the object.

## The bridge, its towers and the scaffold

- **Map bridges** become one `GenericBridge`-style object each (`setup/mapObjects.ts spawnMapBridges`, before the placed objects), registered with the terrain and the pathfinder when the pathfinder is built. Its body is immortal in Zero Hour's data and it has no towers.
- **Landmark bridges** (`kinds: landmarkBridge`) register their deck from their box when created and get four towers, one per corner, pulled out along the end line by half a tower. Their body is a real structure body.
- **Damage and healing** pass between the bridge and its towers in proportion (a hit of 10 percent of the bridge's maximum is 10 percent of each tower's). Towers have an immortal 1 hit point body, so the **bridge's** body is what a dozer repairs (`repairedObject`).
- **Rubble** (`onDamageState` to rubble): the layer closes, everything on the deck dies with unresistable damage and the `splatted` death, and every unit whose route crosses the deck plans again (`invalidateRoutes`). Leaving rubble ("coming back from the dead", `Body.heal` and `attemptDamage` allow a dead bridge or tower: "revivable") reopens the layer unless a scaffold is up.
- **Scaffold:** `createScaffolding` closes the layer and sends scaffold pieces up and across the deck; `removeScaffolding` reverses and sinks them and the layer opens when they are gone. Pieces rise at the vertical speed, slide at the lateral speed, and are in motion until both are done (the dozer waits).

## Dozer repair

The dozer is sent (`repair` command on the bridge or a tower) to the nearest reachable tower, raises the scaffold, waits until no piece is in motion, then heals the bridge's body at its repair rate (`repairHealthPercentPerSecond`: on the fixture 2 percent a second, 1000 hit points in 1,500 ticks) and removes the scaffold when the repair task ends (`WorkerAIUpdate.cpp:855`).

## The skirmish AI

`aiplayer/bridges.ts` (ports of `AISkirmishPlayer::checkBridges`, `AIPlayer::repairStructure`, `updateBridgeRepair`): before a team follows an approach path, `checkBridges` walks the path from the team's position; at the first waypoint the team cannot reach on the ground, a destroyed bridge whose two ends are on the two sides (`Pathfinder.findBrokenBridge`) goes on a queue of two. Once a second the AI sends the nearest idle dozer to repair the front of the queue, asks for a dozer to be trained when there is none, waits while it works, and when the bridge is whole sends the dozer home.

## Hash

An object on a layer writes `0xb7` and its layer after its other state, only when the layer is not 0; the pathfinder writes its bridge state only when the world has bridge layers; the AI writes its repair state only while a repair is in play. A world with no bridge hashes as before.

## Drawing (`packages/client/src/map/bridgeLayer.ts`, `roadLayer.ts`)

A bridge's model has three sub-objects, BRIDGE_LEFT, BRIDGE_SPAN, BRIDGE_RIGHT, each with its own transform. The layer lays them out as `W3DBridge::getIndicesNVertices` does: the end points are the terrain height plus 0.25 (`BRIDGE_FLOAT_AMT`); the number of spans is `floor((spannable + spanLength / 2) / spanLength)` with `spannable = length - (modelLength - spanLength)` (at least 0); the whole model is stretched along the bridge to fit and its width and height scaled by the template's `scale`; a model whose sections do not meet within 5 percent is a fixed bridge (the left mesh alone, stretched). One model per damage state (pristine, damaged, really damaged, broken); the game shows the state that the bridge object's conditions name (`damaged`, `reallyDamaged`, `rubble`). Materials are drawn two-sided (the arch bridge's deck shows only its underside with culling on). A model-less template is drawn from a kit (three pieces laid as abutment, whole segments, abutment, stretched to the length, `kitPieces` in `bridgeLayer.ts`): the 2050 templates (`u2050.bridge.Span`, `u2050.bridge.SpanTowers`) from the code kit of `bridgeKit2050.ts` in all four damage states, with a pier at each segment joint over water more than 6 deep and, for SpanTowers, a tower at each corner where `createTowers` puts the tower objects (`docs/plans/map-props-art.md` 3); any other template from a release glb kit in its pristine state, else a plain procedural deck. A map bridge has no sim object in the 2050 ruleset, so it is drawn pristine; `MapLayer.setBridgeState` shows the other states. Roads: straight strips with EA's vertex layout (`loadFloat4PtSection`: a column every 10 units, rows across, floating above the highest cell corner, `u = U / (4 width)`, `v = row - V / (4 width)` on the road's atlas picture).

## Not ported

Bridge death effects and OCLs (the Tsing Ma tank column) are not played; `getBridgeAttackPoints` targeting is not ported (a bridge is attacked at its own position); the road intersection geometry of `W3DRoadBuffer` (curve insertion, tees, Ys, Hs, the 4-way, cross-type joins, alpha-join end caps) is drawn as overlapping straight strips; a bridge's `health` from the map is carried and unused; the deck is not shown with a hole when part of it is damaged (the models of the four states are the whole picture, as in EA).

## Deviations from EA, reasoned

1. Zero Hour's shipped data makes every map-placed bridge indestructible (`GenericBridge` has an immortal body, `no_BRIDGE_TOWERS`) and `canRepairObject` refuses bridges. The mechanisms are ported and work for landmark bridges and objects with a real body; player repair is `GameData.bridgeRepair` (default true).
2. The scaffold comes down when the repair task ends (`WorkerAIUpdate.cpp:855`); the `DozerAIUpdate` call is commented out in the shipped source, which would leave the bridge closed for ever.
3. Everything on a bridge that goes to rubble dies with unresistable damage and the `splatted` death (EA: `DAMAGE_FALLING`).
4. A unit on a deck slides out sideways when straight out is blocked.
5. The pinched ring on deck cells (see above).
