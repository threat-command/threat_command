# Map props, bridges and water: the art contract (generator 1.2.0)

For the graphics session. Written by the core map-builder lane; the generator, rules and instanced stand-ins that follow this contract are in the same branch. Every number is a world unit (1 pathfinding cell = 10; an infantry unit is 12 tall with a footprint radius of 10; a tank is about 32 long; the Argent HQ footprint is 60 across). "Metres at unit scale" in the art means 1 model unit = 1 world unit after the release's `scale` binding.

Checked first: `packs/2050-dist/index.json` (release 2026.10.25-1) has 227 entries, all units, structures and wrecks. There is **no tree, bush, rock, building, car, fence or bridge art**, so everything below is new. Water needs no new geometry, only a look (section 5).

## 0. How a prop reaches the screen

- The generator writes each prop as a neutral map object whose `template` is `u2050.prop.<Name>` (rules built by `npm run content -- build`, `tools/content`). The sim treats the template exactly like any other object; the **client draws props as thin instances** (`apps/game/src/render/propLayer.ts`), never as per-object meshes.
- One mesh per **template variant part**, drawn as thin instances. Variety is per instance: yaw, uniform scale in 0.85 to 1.15, and a tint colour in the instance buffer. No per-object material or texture clones, no team colour, no house-colour mask on any prop.
- 2 to 4 mesh variants per template. The instance's variant is `hash(uid) % variants`. Variants must share the template's footprint and (within 10%) its height, so the blocking footprint stays honest.
- **The provider carries the materials** (`PropMeshProvider`, `apps/game/src/render/propLayer.ts`). For each variant it returns parts: a Babylon `Mesh` or `{ vertexData, material }` with UVs and tangents (computed when absent), and a material per variant: the family texture set (colour, normal, ORM) plus an **alpha-test flag** for leaf cards and fences. The depth and shadow passes must honour the alpha test (Babylon does when the material's `transparencyMode` is `MATERIAL_ALPHATEST` and the diffuse texture has alpha), or tree shadows become solid blobs. `PropLayer` itself only does thin instances, the tint buffer, culling and the destroyed swap.
- **The shared atlas is deduplicated by family.** Each variant is its own glb, so gltfpack embeds the family atlas in each one; the provider caches textures per **family** and uploads once. Each `units["u2050.prop.*"]` entry of `index.json` carries a `family` key (`trees`, `rocks`, `village`, `vehicles`, `fences`; bridge pieces `bridge`) and the provider dedupes on it. The stand-ins do the same: one material per (family, surface), shared by every variant.
- **Tint through a mask.** Vertex colour red is the tint weight: 1 on painted body, walls and roof, 0 on glass, tyres, chrome and windows; 1 when the colour attribute is absent. The shader multiplies the instance tint by it. The stand-ins split the mask into separate parts (a part is tinted or not) because their material is a plain `StandardMaterial`; real art uses the vertex colour and its own material.
- The stand-ins now in the repo are procedural, merged per class, in the same coordinate conventions, and go through the same provider path (material per family, dedupe, mask default 1), so real art drops in with a provider swap and no placement or sim change.
- Conventions: pivot at ground centre of the footprint, +Y up, front = +Z, 1 unit = 1 world unit at scale 1. Give a **blocking footprint** (the sim's geometry, drawn as a cylinder or box) and **visual bounds** (the mesh) separately. The footprint is what units collide with; canopies and roofs overhang it.
- Shared atlases, one texture set per family: `trees+bushes`, `rocks`, `village` (buildings), `vehicles` (cars and wrecks), `fences`, `bridge`. Colour + normal + ORM, KTX2 UASTC, 2048 max. Whole prop set at most 150 MB on the GPU.
- Release binding: add each template to the release `index.json` as `units["u2050.prop.<Name>"] = { pack, group: "prop:<Name>", closeup: null, family }` with its variants as separate glTF files `models/prop/<Name>_<n>.glb` (n = 0..variants-1), plus `<Name>Wreck` where section 2 asks for one. `npm run content -- build` binds them like units (`unit-bindings.json`, `scale`).

## 1. Triangle and texture budgets (game LOD, in line with the 2050 unit budgets)

| Class | LOD0 triangles | Far LOD | Notes |
|---|---|---|---|
| Tree | 3k to 6k, alpha leaf cards | about 300 (crossed billboards) | far LOD from 400 units |
| Bush | at most 1.5k | none (culled past 300 units) | |
| Rock | 0.5k to 3k | none | |
| Civilian building | 6k to 15k (the 1.2.0 village set); 2k to 4k for the 1.5.0 houses, 4k to 6k for the row shop and the barn (4.1) | about 450, from 600 units | far LODs added 2026-10-26 for every building, old and new (4.1) |
| Car or wreck | 4k to 8k | none | |
| Fence segment | at most 500 | none | |
| Bridge span segment | at most 8k | none | |

## 2. The templates

`Block` = the sim footprint (what pathing and collision use). `Bounds` = visual width x depth x height. "Crush" and "Destroy" say what the sim does, because behaviour depends on them.

### Trees (family `trees+bushes`, biome `u2050.temperate`)

| Template | Variants | Block | Bounds | Behaviour | Shadow |
|---|---|---|---|---|---|
| `u2050.prop.TreePine` | 3 | cylinder r 5 | 28 x 28 x 36 to 52 | blocks movement; indestructible; not crushable | casts |
| `u2050.prop.TreeOak` | 3 | cylinder r 6 | 40 x 40 x 30 to 44 | blocks; indestructible; not crushable | casts |
| `u2050.prop.TreeBirch` | 2 | cylinder r 4 | 24 x 24 x 28 to 38 | blocks; indestructible; not crushable | casts |
| `u2050.prop.TreeDead` | 2 | cylinder r 3 | 18 x 18 x 22 to 34 | blocks; indestructible; not crushable | no |
| `u2050.prop.BushLow` | 3 | none | 16 x 16 x 4 to 8 | does not block; decor | no |
| `u2050.prop.BushTall` | 2 | none | 20 x 20 x 9 to 14 | does not block; decor | no |

Trees are not toppled or burned (the 2050 ruleset has no tree behaviour); a later "burnt tree" variant would be a swap of `TreeDead`.

### Rocks (family `rocks`)

| Template | Variants | Block | Bounds | Behaviour | Shadow |
|---|---|---|---|---|---|
| `u2050.prop.RockSmall` | 3 | none | 14 x 14 x 4 to 9 | decor | no |
| `u2050.prop.RockMedium` | 3 | cylinder r 10 to 14 | 26 x 26 x 10 to 18 | blocks; indestructible | no |
| `u2050.prop.Boulder` | 2 | cylinder r 18 to 26 | 50 x 50 x 20 to 32 | blocks; indestructible | no |

### Civilian buildings (family `village`)

Neutral (owner `civilian`), placed in small villages beside roads, never on a lane or in a base. They block movement, are destroyable by deliberate attack (the AI never targets them) and leave a rubble wreck.

| Template | Variants | Block (box, half extents) | Bounds | Behaviour | Shadow |
|---|---|---|---|---|---|
| `u2050.prop.CivCottage` | 3 | 18 x 15 | 36 x 30 x 22 to 28 | blocks; destroy: 400 hp then `CivCottageWreck`; garrison: no | casts |
| `u2050.prop.CivHouse` | 3 | 23 x 17 | 46 x 34 x 28 to 34 | blocks; destroy: 600 hp then `CivHouseWreck`; garrison: no | casts |
| `u2050.prop.CivShop` | 2 | 28 x 20 | 56 x 40 x 26 to 32 | blocks; destroy: 700 hp then `CivShopWreck`; garrison: no | casts |
| `u2050.prop.CivWarehouse` | 2 | 35 x 23 | 70 x 46 x 24 to 30 | blocks; destroy: 900 hp then `CivWarehouseWreck`; garrison: no | casts |
| `u2050.prop.CivBlock` | 2 | 22 x 22 | 44 x 44 x 56 to 70 | blocks; destroy: 1200 hp then `CivBlockWreck`; garrison: no | casts |

Wrecks (`...Wreck`): a collapsed-rubble mesh of the same footprint, 2 to 8 tall, in the `village` atlas, no collision. The client swaps a destroyed prop to its wreck (`PropLayer.sync`); the sim just removes the object. **Garrison:** not garrisonable. The 2050 ruleset's `container.garrison` is on player structures and refuses neutral units inside (`allowNeutralInside: false`); a civilian building here has no container. The art needs no usable windows or doors.

### Vehicles (family `vehicles`)

Parked or abandoned along roads. Block movement, destroyable by attack (not auto-targeted), crushable: **no** (the 2050 ruleset has no crush behaviour for neutral objects).

| Template | Variants | Block (box, half extents) | Bounds | Behaviour | Shadow |
|---|---|---|---|---|---|
| `u2050.prop.CarSedan` | 4 (body styles; colour is the instance tint) | 11 x 5 | 22 x 10 x 7 | destroy: 150 hp then `CarWreck` | no |
| `u2050.prop.CarTruck` | 2 | 15 x 5.5 | 30 x 11 x 11 to 13 | destroy: 250 hp then `CarWreck` | no |
| `u2050.prop.CarWreck` | 2 | 11 x 5 | 22 x 10 x 5 to 7 | burnt shell; indestructible | no |

The wreck/destroyed variants above are the swap target: same atlas, no tint.

### Fences (family `fences`)

| Template | Variants | Block | Bounds | Behaviour | Shadow |
|---|---|---|---|---|---|
| `u2050.prop.FenceSegment` | 2 (wire, wood) | a box 40 long (Z, along the heading) and 3 wide: a structure footprint, so units cannot pass | 40 x 3 x 5 | indestructible | no |

A fence run is a chain of segments end to end, each turned to the run's heading, so the segment's ends must meet cleanly at 40 units (pivot at the segment's centre).

## 3. Bridges: a modular kit (family `bridge`)

The sim's bridge is a deck between two points on the terrain (`gen.map` `bridges[]`: `from`, `to`, template). It is a pathfinder layer: units walk over it and under it. `u2050.bridge.Span`, the template the generator places, is **non-destructible** (a walkable span; its `towers` are all null). `u2050.bridge.SpanTowers` is the same deck with four corner towers, for a hand-made map that wants a bridge that can go down (its sim objects are not in the ruleset yet: see "The 2050 kit in code" below). The generator places bridges of whole segments:

- Bridge template id: `u2050.bridge.Span` (an entry of `content/packs/u2050-world/roads.json` `bridges`; `minY = -30`, `maxY = 30`, `scale = 1`, so the **deck is 60 wide**).
- Kit pieces, each its own glTF, pivot at the piece's ground centre line, front = +Z, running along +Z:
  - `AbutmentFrom` and `AbutmentTo` (mirror of each other): 25 long, 60 wide, the ramp-less end block on the bank, deck height as below, with wing walls 6 either side that sink into the bank.
  - `Segment`: **50 long**, 60 wide, tiles end to end (kerbs, rails 8 high, a road surface matching `u2050.road.Asphalt` width 36 centred, deck thickness 4). Two variants (plain, with a lamp post pair).
  - `Pier` (optional, one per Segment joint when the water is deeper than 6): a column from the deck underside to the bed.
- A bridge of `k` segments is `from` .. `to` with length `25 + 50 k + 25`, `k >= 1`. Its two end points are the centres of the outer faces of the abutments.
- **Deck height:** the deck top is level and sits 0.25 above the terrain at the `from` point (EA's bridge float), which is about 2.75 above the water surface and 14.75 above the river bed at its centre (the generator cuts the river bed 12 below the water). Rivers are 56 to 140 wide on S to XL, so `k` runs from 1 to 3.
- **Walkable deck polygon (what pathing uses):** the rectangle from `from` to `to`, 60 wide, with the outer 4 either side impassable (rails): the pathing cells inside are clear. Art and pathing agree if the rails are inside the outer 4 units of each side.
- Every piece has its four damage states (pristine, damaged, reallyDamaged, broken) so a destructible template can show them; `Span` only ever shows pristine.
- Casts a shadow (Segment and Abutment); Segment triangle budget 8k.

### The 2050 kit in code (`packages/client/src/map/bridgeKit2050.ts`, `bridgeKitArt.ts`)

The kit is modelled in code and fed through the same `BridgeKit` path the glb kit uses, and it wins over a release glb kit for the two 2050 templates (decision in `docs/decisions.md`, 2026-12-19). What it is, so a later artist can replace it piece for piece:

- **Cross-section** (x across from the centre line, y up from the road surface): the road `|x| < 18` at 0 (36 wide, `u2050.road.Asphalt`), kerbs 18 to 18.6, paved footpaths to 26.5 at 0.5 up, a chamfered concrete upstand 26.5 to 28.5 rising to 2.6, a dark steel railing on it at x 27.5 (posts every 2.5, a handrail at 8, a mid rail, bar infill), the cornice and fascia at 30, a box girder 4 deep under the middle 44 with cantilevered wings. Everything that stands up from the deck is at `|x| >= 26.4`, outside the walkable band; drains in the gutters, a steel finger joint at each segment joint.
- **Pieces:** `Segment` 50 long (variant 1 carries a lamp pair: a slim tapered post on a plinth, an arm over the road edge, an unlit LED lens); `AbutmentFrom`/`AbutmentTo` 25 long with end pillars, the bearing block down into the bank and wing walls flaring from x 30 to 36 (1.6 thick, coping, top falling from the cornice to 9 below); `Pier` a wall pier with rounded noses along the flow and a hammerhead cap under the girder, down to 60 below the deck, placed by the layer at each segment-to-segment joint where the water (`map.waterAreas`) is more than 6 deeper than the ground (an overpass gets none; a joint against an abutment is carried by the abutment).
- **Damage:** damaged (soot and cracks, a broken railing bay, a chipped upstand, a broken lamp lens), reallyDamaged (more soot, a crater with a ring of broken slab and rebar, a parapet breach with exposed rebar, spalled fascia, a lamp knocked outward over the river), broken (each segment has dropped at mid-span, its halves hanging from their supports into the river with ragged ends and rebar, rubble on the bed and breaking the water; abutments, piers and towers stand). Debris on a standing deck stays under 1.5, which units drive over; nothing leans over the walkable band.
- **SpanTowers:** the abutments carry a square concrete pylon at each corner, centred on the end line `KIT_TOWER_RADIUS` (3.5) outside the deck edge, where the sim's `createTowers` puts the tower objects (corner plus the tower object's major radius), 16 high with steel bands, a steel cap and an amber beacon (dark when broken).
- **Surfaces:** one 1024 x 1024 sheet painted once per session at map load (about 0.2 s): the road from the world pack's own asphalt picture at the road strip's mapping, the footpaths from its paving tile (both CC0, ambientCG: Asphalt031, PavingStones006), weathered precast concrete (formwork joints, pits, rain streaks; the low parts wet, green-brown, with an efflorescence line), painted steel with worn spots, soot, cracks, the railing bars, the joint plate and a drain grate; an ORM sheet beside it. No lettering, markings or logos. Three materials for every bridge: PBR opaque, PBR alpha-tested (railing infill, soot, cracks), and the unlit lamp lens (left out of the shadow map). Vertex colour carries baked shade and soot.
- **Budgets:** a segment is 420 triangles plain, 524 with lamps, up to about 1,250 broken; an abutment about 300 (420 with towers); a pier 56. A 200-long bridge is about 2,000 triangles in three draw calls.
- **Checked by** `packages/client/tests/bridgeKitDeck.test.ts`: the kit laid by the real `BridgeLayer` over straight, diagonal, stretched and sloped bridges is read back and compared with the deck the sim builds from the same end points (`cornersFromEndpoints`, `BridgeGeometry.heightAt`): a walkable surface within 0.6 of the deck everywhere in the band, nothing from 1.5 to 12 above it inside the band, every standing vertex in the outer 4 units, the deck gone at mid-segment when broken.

## 4. Where and how many (placement rules the art can rely on)

Props are placed in Poisson-clustered groups outside bases (base radius is 1.5 times the old pad: 390 units), off every lane corridor (140 wide; blocking props keep another 60 clear), off supply sites and tech buildings (80), and off water and steep ground. Dense forests lie between lanes, village clusters beside roads, cars on road verges, rocks on rises and shores. A symmetric map has symmetric props.

Expected instance counts per map (targets; the generator caps the total; the numbers are for the default density 50):

| Class | S (2400) | M (3200) | L (4000) | XL (4800) |
|---|---|---|---|---|
| Trees (all four) | 200 | 330 | 470 | 630 |
| Bushes | 120 | 190 | 270 | 365 |
| Rocks (all three) | 55 | 80 | 125 | 155 |
| Civilian buildings | 12 to 20 | 20 to 30 | 28 to 50 | 40 to 80 |
| Cars and wrecks | 20 | 32 | 48 | 64 |
| Fence segments | 2 to 8 | 4 to 12 | 8 to 16 | 8 to 16 |
| Bridge segments (total) | 2 to 6 | 2 to 8 | 4 to 12 | 6 to 20 |

(Measured on generated maps at the default density 50, the stand-in provider: seed 5 M had 664 props in all, of which about 80 were drawn in one view.) A bridge is `1 + k` pieces beyond its two abutments, `k` from 1 to 3 (rivers are 50 to 130 wide).

Draw calls: roughly **60 visible variants on screen** (one draw per variant part), plus their shadow-pass draws. The layer culls by distance: bushes past 480 units, rocks 560, cars and wrecks 760, fences 900, boulders 1,400, trees 2,200 (dead trees 1,800), buildings 3,600 to 4,200 (`DRAW_DISTANCE` in `propStandIns.ts`), and everything outside the camera's ground radius. The graphics session measures with `__game.perf` once the art is in.

### 4.1 Generator 1.5.0: places, streets and building densities (input for new building types)

From 1.5.0 the buildings stand in the **blocks of settlements** (a land-use plan, docs/plans/maps-2050.md 4.10) and at **farmsteads**, not in free-standing villages beside a lane. A block is the ground between four streets; a building's centre stands on a lot line `LOT_SETBACK = 56` units from the street centre line (a street is 36 wide, so 38 units from its kerb to the footprint's near face for a 17-deep house), `LOT_FRONTAGE = 80` apart, 64 clear of a junction, turned along the street (`angle` = the street's heading; the front is +Z, so the art's front faces the road when the art is turned a quarter: the generator adds a quarter turn to one building in eight). **From 1.6.0 the six settlement buildings below are what stands in them (and the 1.2.0 set only where there is no place: `roads: none`), turned to face the street, not along it: see the paragraphs after the table and `docs/plans/maps-2050.md` 4.11.**

What the research measured (docs/research/road-patterns.md: NLCD imperviousness of the real tiles) and what a generated block holds (`BUILD_DENSITY` in `props12.ts`; per hectare of block, 1 ha = 202,500 square units; the larger class is a shop, a warehouse or a block):

| Place | Real imperviousness | Buildings per ha of block | Share of the larger class (`building-large`) | Block (units) | A place holds |
|---|---|---|---|---|---|
| Small town | about 11% | 4 | 10% | 440 to 540 across | 3 by 3 blocks: about 15 to 30 buildings |
| Suburb | about 43% | 9 | 3% | 400 to 450 by 560 to 660 | 4 by 3 blocks: about 60 to 90 |
| City core (L and XL only) | about 66% | 14 | 35% | 330 to 380 square | 4 by 3 blocks: about 60 to 80 |
| Farmstead | 1% | one house and a barn at the end of each farm lane (1 to 3 per farm) | one in two | - | 2 to 6 |

Densities below are the 1.5.0 targets and are met by 1.6.0 (medians over 20 XL maps: town 4.2, suburb 9.7, core 14.4 per hectare of block). The generated places are **sparser than the real ones** (a real suburb block has 20 to 30 lots; these are capped by the buildings' footprint radii of 30 and 42 and by the draw budget). The budget: at most `BUILDING_CAP_XL = 300` buildings on an XL map, scaled by the area (L 208, M 133, S 75); the total prop cap of 1,600 is unchanged. Whole-map medians over 51 sample maps: 35 buildings per km2 with 1.4.0's villages, a few hundred in the places of a map with several. The graphics session's questions to answer with the numbers above: (1) a low-triangle **town house** and **suburban house** (2k to 4k triangles; the town and the suburb carry most of the 300), (2) a **row shop** (a core's larger class, 28 by 20 half extent), (3) a **farmhouse** and a **barn** (the farmstead pair), (4) **street furniture** is not placed (no lamps, no hydrants): the streets are plain.

**The settlement buildings (graphics lane, 2026-10-26).** Six new templates of the `village` family answer (1) to (3), in `tools/content/props.json` and the ruleset; generator 1.6.0 places them by place kind (`settle.ts`; palette classes `town-house`, `ranch`, `suburb-house`, `row-shop`, `farmhouse`, `barn`, radii 26, 34, 29, 36, 30, 33 from the footprints). They are American, not the European village set: the town's gable-front house with a porch and a foursquare, the suburb's ranch houses and a two-storey house with a garage wing, a brick main-street row of shops and a mixed-use strip, a white farmhouse and a red gambrel barn.

| Template | Class | Variants | Block (half extents: depth x frontage) | Visual bounds (frontage x depth x height) | Triangles near / far | hp | Wreck | Goes in |
|---|---|---|---|---|---|---|---|---|
| `u2050.prop.TownHouse` | building | 2 (gable-front with a porch; foursquare) | 20 x 16 | 32 x 40 x 29 to 30 | 3,000 / 450 | 600 | `TownHouseWreck` | town, core |
| `u2050.prop.SuburbRanch` | building | 2 (side-entry garage; front-gable garage) | 17 x 29 | 58 x 34 x 18 | 3,000 / 450 | 500 | `SuburbRanchWreck` | suburb, town |
| `u2050.prop.SuburbHouse` | building | 1 (two storeys and a garage wing) | 16 x 24 | 48 x 32 x 32 | 3,500 / 450 | 600 | `SuburbHouseWreck` | suburb |
| `u2050.prop.RowShop` | building-large | 2 (three brick shopfronts with flats over; four storefronts under a canopy with offices over) | 19 x 30 | 60 x 38 x 35 | 5,000 / 450 | 900 | `RowShopWreck` | core, town |
| `u2050.prop.Farmhouse` | building | 1 | 20 x 22 | 43 x 40 x 34 | 3,500 / 450 | 600 | `FarmhouseWreck` | farmstead |
| `u2050.prop.Barn` | building-large | 1 (doors in both gable ends) | 26 x 20 | 40 x 56 x 35 (the doors' rails overhang the block) | 5,000 / 450 | 800 | `BarnWreck` | farmstead |

- **Their front (+Z) is the street facade** (door, porch, garage, shopfronts), unlike the 1.2.0 buildings, whose front is a gable end. 1.6.0 places them with `angle` = the direction from the lot to the street, `atan2(-n)` for the block side's inward normal `n` (`dmath.atan2`), as the designer asked; checked against the renderer (`instanceMatrix` turns the art's front to the object's `angle`) and the sim (a box footprint's `majorRadius` lies along `angle`). A direction to the street survives every symmetry image, mirrors included. The one-in-eight quarter turn is gone for them. A farmhouse faces its lane (the direction from the house to the lane's end); the barn's doors (its +Z) face the house across the yard.
- **They fit the lots.** A building is placed as its box (depth by frontage, the table's half extents), not as a circle: a facade stands 38 from the street centre line (20 from its kerb), neighbours along a side keep 26 apart (10 in a core, where row shops make a near-continuous front), the first face 26 from the cross street, and the box keeps the road's half width and 6 more from every road. The gate measures the same box. The earlier circle rule could not hold a shop (class radius 42 needs 66 of road, a lot gave 56); a core now carries about 14 buildings per hectare of block, 60 to 70% of them row shops. A farmhouse stands 62 beyond the end of its lane (further, or beside the lane's last stretch, when that ground is taken), the barn beside it 80 to the side.
- **What a place mixes (generator 1.6.0):** town: town houses, with a row shop at a corner (30% of corner lots), on a main street (12%) or a cross street (4%); suburb: ranches and suburban houses, half each, no shops; core: rows of row shops (a side is a row of them with chance 0.6) between town houses; farmstead: one `Farmhouse` and one `Barn`. `CivBlock` and the other 1.2.0 buildings are not placed in a place.
- **Far LODs.** Every building, the 1.2.0 set included, has a far level of detail of about 450 triangles (`<Name>_<n>_far.glb`) that it draws past 600 units from the camera's ground point (`PROP_FAR_FROM_CLASS`, `apps/game/src/render/propArt.ts`), so every building in view is its full model up to EA's widest camera (310 high), and the 2050 camera's widest view (500 high, the one a game opens with) draws its top band, where a building is about a hundred pixels or less, with the far models. The far meshes share one small texture sheet (docs/tools/map-props.md).
- **Wrecks** are the existing rubble heaps turned and refitted to each footprint (no new texture).

Trees follow the plan too: a forest place has at least twice the density of the open ground, a field a tenth of it, a settlement about a third (yard trees). Cars are parked on the verge of the streets and roads (3 times as often on a street as on a lane road); 25 to 37 units from the centre line.

### 4.2 Landmarks (hero maps place them by hand)

Four singleton buildings for Calder Ford (map 01), family `village`, 1 variant each. No palette class names them: a hero map's script places them (`P('GrainElevator')`), and the random generator never does. Their front (+Z) faces the street or the rail side; turn them with `angle`.

| Template | Class | Block (half extents: depth x frontage; the tower a cylinder) | Visual bounds (frontage x depth x height) | Triangles near / far | hp | Wreck |
|---|---|---|---|---|---|---|
| `u2050.prop.GrainElevator` | building-large | 64 x 36 | 72 x 128 x 107 (eight silos in two rows, the head house and the shed at the +Z end) | 12,000 / 600 | 3,000 | `GrainElevatorWreck` (72 x 128 x 12) |
| `u2050.prop.Church` | building-large | 32 x 19 | 38 x 64 x 73 (steeple at the +Z gable end) | 8,000 / 600 | 900 | `ChurchWreck` |
| `u2050.prop.WaterTower` | building | radius 16 | 34 x 34 x 95 | 6,000 / 600 | 700 | `WaterTowerWreck` |
| `u2050.prop.GasStation` | building-large | 24 x 28 | 56 x 48 x 20 (canopy and pumps on the +Z side, shop behind) | 8,000 / 600 | 600 | `GasStationWreck` |

Tripo H3.1 models from original concepts, 80 credits each (320 in all, 2026-12-05); the wrecks are derived heaps (no credits); one shared far set, `LandmarkFar`.

### 4.3 Civic buildings (hero maps place them by hand)

Eight more singleton buildings, family `village`, 1 variant each, no palette class (a hero map's script places them, the random generator never does). Their front (+Z) faces the street; turn them with `angle`. Colours are muted real-world ones (buff and brown brick, pale concrete, grey metal, weathered timber); the concepts forbid bright red, blue or green walls, signs, lettering and logos. The supermarket's car park is not part of the model.

| Template | Class | Block (half extents: depth x frontage) | Visual bounds (frontage x depth x height) | Triangles near / far | hp | Wreck |
|---|---|---|---|---|---|---|
| `u2050.prop.Supermarket` | building-large | 26 x 27 | 55 x 52 x 24 (single storey, glass front on the +Z side, rooftop plant and solar) | 12,000 / 600 | 1,200 | `SupermarketWreck` |
| `u2050.prop.Hospital` | building-large | 28 x 21 | 42 x 56 x 42 (three storeys, a taller wing, the emergency canopy on the +Z side) | 14,000 / 600 | 2,500 | `HospitalWreck` |
| `u2050.prop.PoliceStation` | building-large | 16 x 21 | 42 x 33 x 30 (two storeys, roof mast, garage wing and yard gate) | 8,000 / 600 | 1,200 | `PoliceStationWreck` |
| `u2050.prop.FireStation` | building-large | 13 x 18 | 36 x 26 x 30 (three bay doors on the +Z side, hose tower) | 8,000 / 600 | 1,200 | `FireStationWreck` |
| `u2050.prop.PowerPlant` | building-large | 46 x 52 | 104 x 92 x 71 (gas plant: turbine hall, two stacks, boiler, tanks, transformer yard, on a slab) | 14,000 / 600 | 4,000 | `PowerPlantWreck` |
| `u2050.prop.WaterTreatment` | building-large | 19 x 20 | 41 x 38 x 16 (three round clarifier tanks, pump building, pipes, on a slab) | 12,000 / 600 | 1,500 | `WaterTreatmentWreck` |
| `u2050.prop.ParkGazebo` | building | radius 11 | 22 x 22 x 19 (hexagonal timber bandstand on a stone base) | 4,000 / 600 | 150 | `ParkGazeboWreck` |
| `u2050.prop.Playground` | building | 11 x 13 | 26 x 22 x 14 (climbing frame with slide, swings, rocker and roundabout on a sand bed) | 6,000 / 700 | 150 | `PlaygroundWreck` |

The visual size is what the model fits to once the batch's fit box (`bounds`, `fill` 1.35) has been applied; the block is that size, so the blocking footprint matches the art. Tripo H3.1 models from original concepts, 80 credits each (640 in all, 2026-12-05); the wrecks are derived heaps (no credits); one shared far set, `CivicFar`.

### 4.4 Landmarks of maps 02 to 04 (hero maps place them by hand)

Five singleton landmarks for Hollow Pines (02), Saltreach (03) and Marrowdyke (04), family `village`, 1 variant each, no palette class (the hero scripts place them by name, `landmark.*`; the random generator never does). The finish is the 2050 village one: weathered timber, rusted and grey metal, white paint, no lettering, badges or logos. Their front (+Z) is named in the table; turn them with `angle`.

| Template | Class | Block (half extents: depth x frontage; round ones a cylinder) | Visual bounds (frontage x depth x height) | Triangles near / far | hp | Wreck |
|---|---|---|---|---|---|---|
| `u2050.prop.Sawmill` | building-large | 45 x 33 | 66 x 90 x 50 (timber mill shed, rusted roof with solar panels, dust cyclone on a stand; the +Z gable faces the yard) | 12,000 / 600 | 2,000 | `SawmillWreck` |
| `u2050.prop.FireLookout` | building | radius 12 | 24 x 24 x 100 (steel lattice tower, a timber cab with a gallery on top) | 8,000 / 600 | 700 | `FireLookoutWreck` |
| `u2050.prop.GantryCrane` | building-large | 29 x 24 | 48 x 58 x 104 (a portal on four legs, a slewing cab, the lattice jib over the +Z side) | 10,000 / 600 | 1,500 | `GantryCraneWreck` |
| `u2050.prop.Lighthouse` | building | radius 28 | 56 x 56 x 95 (white tower with a red band, lantern and gallery, keeper's store, on a round stone plinth) | 8,000 / 600 | 1,500 | `LighthouseWreck` |
| `u2050.prop.FishingBoat` | building | 20 x 9 | 18 x 40 x 26 (a small trawler hauled out: hull, wheelhouse, mast and boom; the long axis along +Z) | 8,000 / 600 | 300 | `FishingBoatWreck` |

The batch fits each to its natural proportions (`fill` 1.0, `fit_mode` height), so the visual size is the block. Tripo H3.1 models from original concepts, 80 credits each (400 in all, 2026-12-08; the first gantry crane and fishing boat concepts were rejected before any spend and stay in the ledger); the wrecks are derived heaps (no credits); one shared far set, `TimberHarbourFar`. Where they stand and what the maps keep from the kit: docs/plans/hero-maps.md.

### 4.5 Landmarks for Ashgrove, Redcut and Brightmesa (maps 05 to 07)

Five singleton models, family `village`, 1 variant each, no palette class (the hero maps' scripts place them). Their front (+Z) is the door side for the motel and the mobile home, the cab end for the haul truck and one end of the row for the solar array; turn them with `angle`. The concepts are original designs in the units' 2050 finish (`style_ref` CivHouse): muted real-world colours, weathering, no signs, lettering, logos or brand colours.

| Template | Class | Block (half extents: depth x frontage) | Visual bounds (frontage x depth x height) | Triangles near / far | hp | Wreck |
|---|---|---|---|---|---|---|
| `u2050.prop.Motel` | building-large | 19.5 x 51 | 102 x 38 x 34 (two storeys of rooms along an open walkway, the office at one end) | 10,000 / 600 | 1,500 | `MotelWreck` (102 x 38 x 10) |
| `u2050.prop.RockCrusher` | building-large | 47 x 51.5 | 103 x 94 x 80 (crusher house, raised tipping wall and hopper, screen deck, two conveyor galleries to stone heaps) | 12,000 / 600 | 3,000 | `RockCrusherWreck` (103 x 94 x 14) |
| `u2050.prop.HaulTruck` | building | 29.5 x 17 | 34 x 59 x 32 (a parked mining dump truck, the cab at the +Z end) | 8,000 / 600 | 1,000 | `HaulTruckWreck` (34 x 59 x 16) |
| `u2050.prop.SolarArray` | building | 40 x 10.5 | 21 x 80 x 14 (one 80-long section of a single-axis tracker row of tilted panels on posts; rows are laid as sections 4 apart) | 2,500 / 600 | 300 | `SolarArrayWreck` (21 x 80 x 5) |
| `u2050.prop.MobileHome` | building | 10.5 x 26 | 52 x 20 x 20 (a skirted single-wide trailer home, a small deck and steps at the door) | 4,000 / 600 | 400 | `MobileHomeWreck` (52 x 20 x 6) |

Tripo H3.1 models from original concepts, 80 credits each (400 in all, 2026-12-08); every one was the first attempt, so nothing was rejected. The wrecks are derived refits of existing heaps (`CivWarehouseWreck` for the crusher and the solar row, `CarWreck` for the truck, `CivShopWreck` and `CivHouseWreck` turned a quarter for the motel and the mobile home; no credits); one shared far set, `LandmarkFarB`. The crusher was first fitted to 60 high (77 x 70 in plan) and read small beside the yard's blocks, so it was rebuilt from the same model at 80 high. The crusher is a building, not a rock: the hero kit's `isRock` test skips `RockCrusher`.

Not modelled, and why: the overpass section (the bridge kit already draws the underpass decks), the truck stop (a gas station, a warehouse and trucks from the kit). The billboard (map 05), the conveyor and site office (map 06) and the substation and tank farm (map 07) stayed `placeholder.*` stand-ins under this batch's 400-credit cap; they came in the second round (4.7).

### 4.6 Landmarks of maps 08 to 10 (Ironvale Yards, Coldwater Basin, Hollowmere)

Five singleton props, 1 variant each, no palette class (the map scripts place them, the random generator never does). Their front (+Z) is the side named below; turn them with `angle`. Muted real-world colours (brown brick, pale concrete, weathered timber and stone, grey and rust-brown metal); the concepts forbid lettering, numbers, logos and bright livery. The train cars are `building-large` in the `vehicles` family (wrecks swap like a building's), and Ironvale stands them on the track bed with `blocking: false`.

| Template | Map | Class / family | Block (half extents: depth x frontage) | Visual bounds (frontage x depth x height) | Triangles near / far | hp | Wreck |
|---|---|---|---|---|---|---|---|
| `u2050.prop.FactoryHall` | 08 | building-large / village | 44 x 34 | 68 x 88 x 76 (brick hall under a five-ridge sawtooth roof, the steel sliding door in the +Z gable, the chimney (the yard's smokestack) at the back) | 12,000 / 600 | 2,500 | `FactoryHallWreck` (68 x 88 x 11) |
| `u2050.prop.Locomotive` | 08 | building-large / vehicles | 35 x 5.5 | 11 x 70 x 15 (diesel-electric hood unit, the cab at +Z) | 9,000 / 600 | 800 | `LocomotiveWreck` (11 x 70 x 9) |
| `u2050.prop.FreightWagon` | 08 | building-large / vehicles | 22.5 x 5.5 | 11 x 45 x 13 (flat wagon with two shipping containers end to end) | 7,200 / 600 | 500 | `FreightWagonWreck` (11 x 46 x 8) |
| `u2050.prop.TurbineHall` | 09 | building-large / village | 37 x 44 | 88 x 75 x 28 (concrete powerhouse: tall windows and three tailrace arches on the +Z long side, a transformer yard at one end, two penstocks running 43 back along the ground) | 12,000 / 600 | 3,000 | `TurbineHallWreck` (88 x 75 x 12) |
| `u2050.prop.SkiLodge` | 10 | building-large / village | 28 x 33 | 66 x 56 x 48 (stone ground floor, timber upper floors, the glass gable and balcony on +Z, a snow-dusted metal roof) | 12,000 / 600 | 1,200 | `SkiLodgeWreck` (66 x 56 x 12) |

Tripo H3.1 models from original concepts, 80 credits each (400 in all, 2026-12-08, no rejected attempts); the wrecks are derived heaps (no credits); far sets `HeroFar08to10` (the three buildings) and `TrainFar` (the two cars). Fits: the buildings `fit_mode: height` at their model's own proportions (the height stretched 1.1 at most), the cars `squash` (the locomotive model came out short, so its length is stretched 1.84 and the wagon's 1.33). The turbine hall's walls were squared by hand (`--allow-skew`, yaw -118.25): its penstocks set the low plan's least-area box 36 degrees off the hall. Not modelled: the dam wall and spillway (shaped crest ground with a decor parapet of concrete barriers), the chapel (the existing `Church`), and, for the credit cap, the power pylons, the chairlift pylons and the snowplough, which came in the second round (4.7) with a free-standing smokestack beside each factory hall.

### 4.7 The second round of landmarks (maps 05 to 10)

The nine landmarks the first rounds left as `placeholder.*` stand-ins. Singleton props, family `village`, 1 variant each, no palette class (the map scripts place them). Their front (+Z) is the side named below; turn them with `angle`. Original designs in the 2050 village finish (`style_ref` CivHouse): muted real-world colours, weathering, no lettering, numbers, logos or brand colours (the billboard's face is a faded landscape picture with no words).

| Template | Map | Class | Block (half extents: depth x frontage) | Visual bounds (frontage x depth x height) | Triangles near / far | hp | Wreck |
|---|---|---|---|---|---|---|---|
| `u2050.prop.Billboard` | 05 | building | 11 x 20 | 40 x 22 x 42 (a picture panel high on one round pole, a catwalk with floodlight arms, solar panels along the top; the picture on +Z, the bracing grid behind) | 4,000 / 600 | 300 | `BillboardWreck` (40 x 22 x 5) |
| `u2050.prop.Conveyor` | 06 | building | 39.5 x 8 | 16 x 79 x 33 (one level section of an overland belt on three trestles, a hood over half the belt, the drive at one end; the belt runs along the depth, sections laid end to end 80 apart) | 5,000 / 600 | 400 | `ConveyorWreck` (16 x 80 x 6) |
| `u2050.prop.SiteOffice` | 06 | building | 11.7 x 18 | 36 x 23 x 21 (two storeys of stacked site cabins, the stair and the upper walkway on +Z) | 5,000 / 600 | 500 | `SiteOfficeWreck` (36 x 24 x 7) |
| `u2050.prop.Substation` | 07 | building-large | 55 x 55 | 110 x 110 x 76 (a gravel slab: two transformers, lattice gantries with insulator strings, breakers, a control house and two lightning masts; no fence, the map keeps its own) | 12,000 / 600 | 2,000 | `SubstationWreck` (110 x 110 x 10) |
| `u2050.prop.TankFarm` | 07 | building-large | 45 x 55 | 110 x 90 x 56 (three tanks of three sizes inside a bund wall, a pipe rack, the pump shed on +Z) | 8,000 / 600 | 1,500 | `TankFarmWreck` (110 x 90 x 10) |
| `u2050.prop.Smokestack` | 08 | building-large | 16.4 x 11 | 22 x 33 x 140 (a tapering brick chimney with steel bands, a caged ladder and a top gallery on a brick plinth; the bricked-up arch on +Z, the flue duct entering from the side) | 4,000 / 600 | 1,200 | `SmokestackWreck` (22 x 33 x 12) |
| `u2050.prop.PowerPylon` | 09 | building | 13 x 20 | 40 x 26 x 100 (a four-legged lattice tower, three cross arms across the frontage with insulator strings; no cables, so the line runs along the depth) | 6,000 / 600 | 600 | `PowerPylonWreck` (40 x 26 x 8) |
| `u2050.prop.ChairliftPylon` | 10 | building | 20 x 12 | 24 x 40 x 50 (one round column, a cross arm across the frontage, the sheave trains and cut rope stubs running 20 along the line either way, snow on the arm) | 3,000 / 600 | 300 | `ChairliftPylonWreck` (24 x 40 x 5) |
| `u2050.prop.Snowplough` | 10 | building (batch class `car`) | 20 x 8 | 16 x 40 x 17 (a three-axle truck, the ochre cab and the plough blade at +Z, the grey spreader body behind) | 7,000 / 800 | 600 | `SnowploughWreck` (16 x 40 x 8) |

Tripo H3.1 models from original concepts, 80 credits each (720 in all, 2026-12-08); every one was the first attempt, so nothing was rejected. The conveyor's model was made from two of its four views (front and right): the other two drew the belt on an incline. Fits keep each model's own proportions (`fit_mode: height`, `fill` 1.0; 1.2 for the substation and the tank farm), the height stretched 1.25 at most (the smokestack 1.23, the pylon 1.25); the snowplough is `uniform`. The first boxes, drawn from the concepts, squashed several models (the billboard came out 18 wide in a 40 box, the tank farm's tanks at 0.6 of their height), so each was rebuilt from its own model at its natural size (no credits). The wrecks are derived refits of existing heaps (`CivWarehouseWreck` for the billboard, conveyor, substation and both pylons, `CivBlockWreck` for the tank farm and the smokestack, `CivShopWreck` turned a quarter for the site office, `CarWreck` for the snowplough; no credits); one shared far set, `LandmarkFarC`.

Where they stand: two billboards by the motorways in each quarter of Ashgrove; on Redcut a conveyor of three sections from each works yard toward its pit and six site offices per quarter (three round the office lot, one on the pit floor, one either side of the shared dock); the substation in the middle of Brightmesa's dry lake inside its hex fence and a tank farm in each sixth where the solar farm meets the cliff; a smokestack beside each Ironvale yard's factory hall; three power pylons up each Coldwater main valley; three chairlift pylons behind each Hollowmere lodge and a snowplough by each shore road.

## 5. Water (look only; geometry comes from the map)

Rendering is `packages/client/src/map/water.ts`. The Zero Hour game keeps EA's look there (`waterGeometry.ts`: standing quads, river meshes, shore by depth, sparkle); the 2050 game draws the same map water with its own look (built 2026-10-26, `water2050.ts` and `water2050Material.ts`, docs/client/water-2050.md): a mesh of whole cells wherever a water polygon has ground below the surface, depth colour, flow along the river courses below, sky reflection, the 2050 sun's glint, a wet bed and lapping foam at the shore. The map supplies, per body:

- **Surface height:** `waterAreas[].height` (a single constant per map, `base - 2.5` rounded to 0.625, 30 to 150 in the temperate biome).
- **Shore depth:** from the terrain (the bed is cut 12 below the surface at the centre of a river or lake; the bank slope is a smoothstep, so depth rises smoothly from 0 at the waterline).
- **River centreline, width and flow:** every river body also carries `flow` in the map source (`water[].flow`: `{ centerline: [[x, y], ...], width, closed }`), and the compiled pack writes them to `maps/<slug>/rivers.json` (`gen.map-rivers/0`: `{ rivers: [{ water: uid, centerline, width, closed }] }`, beside `map.json`, never hashed); the centreline runs in the direction of flow, counter-clockwise for the ring river; `width` is the nominal wet width in world units). Lakes carry no `flow`. For the ring river the two traced outline polygons (outer and inner bank) both carry the same `flow`. The 2050 look reads `rivers.json` (`terrainInput.ts` `readRivers`) and advects its ripples along the centreline, fastest mid-stream and at `900 / width` units a second (clamped 4 to 12); lakes drift slowly with the wind.

## 6. Stand-ins in this branch (replace with art)

- `apps/game/src/render/propLayer.ts`: `PropLayer` makes one mesh per template variant part and draws the placements as thin instances (matrix and tint colour per instance, distance culling, the destroyed swap). `PropMeshProvider` is the seam: `build(template, variant, scene) => { vertexData, material, tint, name }[]` (Y-up geometry; the layer turns it Z-up) and `buildWreck(template, scene)`. `propStandIns.ts` builds the procedural shapes (a conifer is a trunk and stacked cones, an oak a lumpy crown, a birch alpha-tested leaf cards, a house walls and a gable roof, a car a body, a cabin and tyres) with a tint flag and a family per part; `propProvider.ts` turns them into Babylon vertex data and one `StandardMaterial` per (family, surface). The leaf-card surface is alpha-tested (`MATERIAL_ALPHATEST`), so a depth or shadow pass that honours the material's alpha test gets holes in the crown. Real art is a provider that loads the glTF variants of section 0; the layer, the generator and the sim do not change. The layer exposes `meshes` for the shadow pass: it casts no sun shadow itself (`render/shadows.ts` caps casters at 36 and is the graphics session's).
- Bridges: `BridgeLayer` draws the template's `models.pristine` when a glTF exists; a model-less template gets its kit (the code kit of section 3 for the two 2050 templates in every damage state, else a release glb kit in its pristine state) and, without one, a procedural deck in plain boxes.

## 6.1 A living town: lit windows and animated parts (client render only)

Nothing here is in the sim, a hash or a save: it is a function of the prop's uid and the render clock (`apps/game/src/render/liveTown.ts`).

- **Lit windows.** Each building of a windowed template (houses, shops, flats; not the landmarks, barns or warehouses) gets a pattern from its uid: 20% dark, 18% all lit, the rest a mix of a quarter to three quarters of its windows. The layer packs it into the instance colour's alpha (`4 + seed * 256 + share`). Which texels are glass comes from a baked mask, never from the shader's guess: `tools/skin-art/window_mask.py` finds the windows in 3D, and writes an RGBA mask per page (R glass, G window rank, B height in the window, A position across it) that ships beside the page. `propTint.ts` lights a window when its rank is below the share (so a share lights that fraction of the windows, whole), as a warm, white or blue emissive with a bright-to-dim gradient, a frame and curtains. A page with no mask lights nothing. Design and numbers: `docs/plans/window-lighting.md`.
- **Animated parts, by name.** A glb node (or stand-in part) named exactly `rotor`, `lamp_red`, `lamp_amber`, `lamp_green` or `lamp_light` (the layer's index suffix is ignored) is animated and kept a mesh of its own. `rotor` turns about its hub with its axis along the art's +Z; the hub is the part's `pivot` (stand-ins) or else the centre of the part's bounding box, so a rotor's hub must be at its bounding box's centre (three blades alone are not: add a hub disc or a balancing tip). `lamp_*` parts are drawn unlit in the colour the layer gives them: the signal lamp that is on at full colour, the other two a tenth of it; a traffic light cycles green 8 s, amber 2 s, red 10 s (20 s, so a light half a cycle behind is red exactly while the other is green or amber), half-cycle chosen by uid. `lamp_light` is always on.
- **Templates.** `StreetLight`, `TrafficLight`, `WindTurbine` and `FarmWindmill` (family `fixtures`, hand-placed, no palette class) are built procedurally in `propStandIns.ts` and are their real models; front +Z is the way the arm, the signal head and the rotor face.

## 7. Biome membership

All templates above belong to biome `u2050.temperate` (`content/maps/palettes/u2050.json` `props["u2050.temperate"]`). A later biome (desert, snow) adds its own `props[<biome>]` list with the same class names (`tree`, `bush`, `rock`, `building`, `car`, `fence`) and a new atlas for the same template ids or new ids; no placement rule changes.

## 8. Clutter kit (family `clutter` and `works`; placed as map decor)

Small street, yard and field objects for the map placers (2026-12-05). The random generator never draws them (no palette class); a hand-built map places them as render-only `decor` (docs/formats/map-src.md, `DecorPlacer` in tools/maps/hero/kit.ts), not as map objects, so they never block and never count against the object cap. Calder Ford carries about 2,900 pieces (2026-12-05); the `blocks` column below describes the art's footprint, not a sim effect. The batch is `tools/skin-art/props-clutter.json`, the pack `u2050-props-clutter` (a partial pack that merges over `u2050-props` in the release), the content rows are in `tools/content/props.json`.

Sources. `Poly Haven` = a CC0 model fetched by pinned URL, cut, reduced and re-baked by `bl_prop.py` (`phmodel` builder). `PH tex` = shapes from our own code (`work` builder) with Poly Haven CC0 textures. Licences and pinned assets: `docs/licensing.md`. Poly Haven has no pallet or mailbox, so those two are code.

| Template | Footprint (x, y, z, world units) | Variants | Triangles | Source | Class | Blocks |
|---|---|---|---|---|---|---|
| Barrel | 4.8 x 4.8 x 6.2 | 3 | 899 | Poly Haven | clutter | no |
| Crate | 7.0 x 4.0 x 4.4 | 3 | about 1000 | Poly Haven | clutter | no |
| Bench | 12.0 x 4.2 x 6.5 | 2 (with and without a back) | 1500 / 1100 | Poly Haven | clutter | no |
| PicnicTable | 13.0 x 9.6 x 4.5 | 1 | 1799 | Poly Haven | clutter | no |
| Planter | 8.0 x 3.6 x 4.6 | 3 | 1500 | Poly Haven | clutter | no |
| TrashBin | 3.8 x 3.8 x 6.2 | 2 (clean, rusted) | about 1400 | Poly Haven | clutter | no |
| Hydrant | 2.6 x 2.6 x 5.4 | 2 (fresh, aged) | 1400 | Poly Haven | clutter | no |
| UtilityPole | 9.0 x 6.4 x 44 | 3 | about 2400 | Poly Haven | fixture | no |
| UtilityBox | 2 box cabinets | 2 | about 900 | Poly Haven | clutter | no |
| PropaneTank | a cylinder | 1 | 900 | Poly Haven | clutter | no |
| TrashBags | a heap | 1 | 900 | Poly Haven | clutter | no |
| Tyre | lies flat | 1 | 800 | Poly Haven | clutter | no |
| StoneWall | 24 long | 1 | 320 | PH tex (stacked_stone_wall) | wall | yes |
| Hedge | 24 long | 1 | 364 | code (leaf texture painted in code) | wall | yes |
| PicketFence | 40 long | 1 | 658 | PH tex (rough_wood) | fence | yes |
| Sandbags | 16 long | 1 | 1584 | PH tex (hessian_380) | wall | yes |
| RubbleHeap | a pile | 1 | 440 | PH tex (concrete_debris) | clutter | no |
| ConcreteBarrier | 16 long | 1 | 28 | PH tex (concrete_wall_007) | wall | yes |
| Pallet | flat | 2 | 204 | PH tex (rough_wood) | clutter | no |
| Mailbox | post and box | 2 | 72 | PH tex and flat colours | clutter | no |

Rules the art and the placers can rely on:

- **Linear pieces** (StoneWall, Hedge, PicketFence, Sandbags, ConcreteBarrier) run along their heading (heading 0 is +x); place the next piece one length on. Their ends are square so the joints close. PicketFence keeps `FenceSegment`'s joint rule (the pickets stay inside the start post's box).
- **Culling.** Two new draw distances in `propLayer`/`propStandIns`: `clutter` 460 and `wall` 760 world units; `fence` and `fixture` keep 900. There is no far LOD: past those distances the thin instances are simply not drawn, which suits objects of this size.
- **Shadows.** None cast any (`SHADOW_CLASSES` is only tree, building, building-large).
- **hp** is 0 for all of them (scenery); the five linear pieces block movement, nothing else does.
- **Stand-ins.** Every template has a stand-in in `propStandIns.ts`, so the game runs without the release.
- **Deviations from the brief.** Pallet and Mailbox are procedural because Poly Haven has no model of either. No far LODs (see culling). The kit is its own pack so `u2050-props` is untouched.
- **Building the release.** `build_props.py run|atlas|pack tools/skin-art/props-clutter.json`, then `npm run ship -- build --src .scratch/props/candidates-clutter --out <scratch release> --base packs/2050-dist --audio none`. Never write `packs/2050-dist`; the owner applies the release.

## 9. Cliff rocks (family `cliffs`; placed as map decor)

Rock geometry on the bluffs (Track R of the look plan, 2026-12-05): the heightmap's cliff texture reads as flat from the play camera, so a map's decor list stands scans of real rock on the steep faces, along the crest, as outcrops on the top and as scree at the foot. Render only, like section 8: never a map object, so the sim, its object count and `logicHash` do not see them.

| Template | Variants | Bounds (x, depth, height) | Source (Poly Haven, CC0) | Class | Tris |
|---|---|---|---|---|---|
| `CliffRock` | 4 | 38 x 38 x 30 | boulder_01, namaqualand_boulder_03, _04, _06 | boulder (draws to 1,400, casts a shadow) | 2,600 |
| `CliffSlab` | 2 | 46 x 38 x 24 | rock_face_01, rock_face_02 | boulder | 2,800 |
| `Scree` | 3 | 10 x 20 x 5 to 30 x 18 x 10 | rock_09, rock_07, namaqualand_boulder_02 | rock (draws to 560) | 700 to 1,100 |

- **Art.** `tools/skin-art/props-rocks.json` (`phmodel` builder, family `cliffs`, pack `u2050.props-rocks`): scans fetched by pinned URL, graded to a muted grey, reduced and re-baked into one 2048 x 1024 page. Each mesh has a **root** (`root` in the batch, `add_root` in `bl_prop.py`): the lowest 30% of the scan is drawn down 12 units (3 for scree) below the pivot, so a block standing on a 50 degree face has buried stone under its downhill half and does not hang in the air; on level ground the root is underground. The release adds about 6.3 MB of textures and 0.3 MB of models.
- **Catalogue.** `tools/content/props-decor.json` (same shape as `props.json`; read by the prop layer beside it, never by `build-rules.ts`). They are not ruleset objects, so adding them moved no ruleset hash and no saved game. A map's `decor` names them like any clutter template (`MAP_DECOR_TEMPLATES`).
- **Placement (Calder Ford, `bluffRocks` in `tools/maps/hero/calder-ford.ts`).** On base 1's bluff and mirrored by `DecorPlacer.pair`, from a generator of its own so the rest of the decor is unchanged: blocks and slabs half buried in the faces (steep cells only, scale 0.5 to 0.85), a rim of larger ones along the crest edge, a few slabs on the crest top, scree in small groups at the foot where a steep cell is within 46 units. Rocks may stand inside the `bluff` zone (`dp.clear(..., { rocksOk: true })`) and on a steep cell; every other zone still holds: mouths, lanes, fords, yards, roads, buildings, water. None stands on level ground away from a cliff.
- **Cost.** Draw calls +24 and +0.1 ms synced frame time at zoom 520 on the bluffs (181 rock instances in view at most).
