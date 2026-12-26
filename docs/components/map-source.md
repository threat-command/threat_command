# Component: `MapSource` and terrain (`docs/components/map-source.md`)

**Owner:** WP-B · **Status:** ported (bridges and layers: Milestone 3b, see the end of this page) · **Phase:** n/a (data)
**Zero Hour module:** `BaseHeightMapRenderObjClass::getHeightMapHeight` (`GameEngineDevice/.../BaseHeightMap.cpp:860-944`), `TerrainLogic::isUnderwater` (`GameLogic/Map/TerrainLogic.cpp:2143, 2184`), `WorldHeightMap::setCellCliffFlagFromHeights` (`WorldHeightMap.cpp:2313-2329`) · **Plan:** `docs/plans/milestone-4.md` section 8

## What it does

`MapSource` is everything the simulation knows about a map: height samples, cliff bits, water, placed objects and waypoints. `createTerrain(map)` answers ground height, normal and under-water at any point. Builders: `map/synthetic.ts` (formats: [sim-map.md](../formats/sim-map.md)); stock maps: `map/m3Adapter.ts`.

## Layout

Sample `(i, j)` is at world `(fullExtent.lo + 10 (i, j))`. A cell `(cx, cy)` spans samples `(cx, cy)` to `(cx+1, cy+1)` and its stored cliff bit is `cliff(cx, cy)`. `extent` is the playable area; `fullExtent` (the sample grid) adds a border the pathfinder also covers.

## Behaviour

- **R1 Height.** Two triangles per cell split on the diagonal from sample `(i, j)` to `(i+1, j+1)`. With `fx, fy` the fractions in the cell: if `fy > fx`, `h = p3 + (1 - fy)(p0 - p3) + fx (p2 - p3)`; else `h = p1 + fy (p2 - p1) + (1 - fx)(p0 - p1)` (p0 = `(i,j)`, p1 = `(i+1,j)`, p2 = `(i+1,j+1)`, p3 = `(i,j+1)`). Queries outside clamp to the nearest edge cell (EA returns a clip height there).
- **R2 Normal.** From the plane of the triangle, normalised, `z > 0`.
- **R3 Water.** A point is under water when it lies inside a water polygon (even-odd, the point rounded with `floor(x + 0.5)` as EA does) and the ground there is below that area's height; the highest area wins.
- **R4 Cliff.** `cliff(i, j)` returns the stored bit; `null` means derive it: a cell is a cliff when `max - min` of its four corner heights is greater than 9.8 (`isCliffCell`).

## Vectors

`tests/map/terrain.test.ts` (each expectation is worked out in its comment): triangle values at `fx, fy = (.25, .75) -> 10` and `(.75, .25) -> 5` on a cell with corners 0, 10, 0, 20; the diagonal agrees from both triangles; ridge, wall and pool builders; the 9.8 threshold from both sides; stored bits override. `tests/map/m3Adapter.test.ts`: sample placement with a border, image orientation, height step 0.625.

| Vector | Pins | Fails when |
|---|---|---|
| triangle values | R1 | the diagonal is flipped |
| cliff threshold | R4 | `>` becomes `>=`, or the slope limit changes |

## Not covered

Flip bits of the terrain mesh (EA's logic ignores them too), wall layers.

## Milestone 6 additions (phase 0)

- `MapSource.areas?: readonly MapArea[]` — polygon triggers (`InnerPerimeter<n>`, `OuterPerimeter<n>`, `CombatZone`, water) from a `gen.map/1` pack's `areas`, a `gen.sim-map/0` file's `areas`, or the builders'
  `areas` extra. Absent or empty on a `gen.map/0` map. `map/areas.ts`: `areaByName`, `pointInPolygon` (even-odd, a point on an edge is inside; plain arithmetic), `waypointsWithLabel`.
- `MapWaypoint` gains `labels?` (path labels `Center1`, `Flank2`, `BackDoor1`), `links?` (names of the waypoints it leads to; the pack's ids are turned into names by the adapter, a link to a
  waypoint that is not there is dropped) and `biDirectional?`. Walking a path (ordering by links, the closest waypoint of a path) is WP-A's, in its own files.

## Milestone 3b additions: bridges

- `MapSource.bridges?: readonly MapBridge[]` and `bridgeTemplates?: Readonly<Record<string, MapBridgeTemplate>>`: a bridge is its template id, the two end points (x, y), `scale`, the deck's `minY` / `maxY` across (model units, EA `m_minY`, `m_maxY`), an optional `name` and `healthPercent`; a template names the object ids of the four corner towers and the scaffold and scaffold support. Built from a `gen.map/3` pack's `bridges` joined with `roads.json` (`m3Adapter.ts`, `RoadTypesInput`) or a `gen.sim-map/0` file's `bridges` and `bridgeTemplates`; absent on an older map.
- `WorldTerrain` (`map/terrain.ts`) owns the bridge set (`bridge/set.ts`): `layerHeightAt(x, y, layer, clip)` (EA `getLayerHeight`: the terrain on layer 0, the higher of the terrain and the deck elsewhere; `clip` false extends the deck plane past its edges), `layerForDestination` (the layer a point and height belong to), `highestLayerForDestination` (the highest open deck at or below a point; `onlyHealthy` skips a closed bridge). The end points of a map bridge are the terrain height plus `BRIDGE_FLOAT_AMOUNT` (0.25). Component docs: [bridges.md](bridges.md).

