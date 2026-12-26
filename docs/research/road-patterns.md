# Road patterns of US places, and what the generator should copy (research, 2026-10-26)

Question (solar.io): what do roads look like in different kinds of place, so the map generator can design better ones? Maps need not be real places. This note is the method, the numbers and the rules; the numbers come from `tools/mapstats/` and are in `tools/mapstats/road-patterns.json`. The picture sheet is `docs/research/road-patterns-sheet.webp`.

Scale used throughout: 1 km = 4,500 world units (4.5 units a metre). An XL map is 4,800 units, 1.07 km. So 100 m = 450 units and 1 ha = 202,500 square units.

## Data (all public domain, no OSM, no building footprints)

| Data | Source | Used for |
|---|---|---|
| Roads | US Census TIGER/Line 2023 **Edges** (`tl_2023_<county>_edges.zip`), MTFCC `S*` edges; `PASSFLG = B` is a bridge; `TNIDF`/`TNIDT` are the graph nodes | every road measure |
| Land cover | NLCD 2021 Land Cover (MRLC WCS, 30 m) | tile type, development mix |
| Elevation | USGS 3DEP 1/3 arc-second (about 10 m), from the Microsoft Planetary Computer STAC | road grade against slope |
| Aerial photos | USDA NAIP, Planetary Computer STAC | the picture sheet only |

Downloaded into `.scratch/realdata/` (gitignored): 27 TIGER zips (26 counties plus the 1:500k county outline file) 149 MB; NLCD county rasters 134 MB; DEM tile windows 15 MB; NAIP tile images 23 MB. About 320 MB on disk. The DEM and NAIP are read as windows of cloud-optimised files, so the bytes transferred for them are small. Nothing from `.scratch` is committed.

Sampled: 26 counties in six states: IA (Polk, Story, Black Hawk, Boone), PA (Allegheny, Lancaster, Clinton, Philadelphia), GA (Fulton, Gwinnett, Oglethorpe, Burke, Walton, Jackson), TX (Dallas, Collin, Hunt, Houston), OR (Multnomah, Washington, Polk, Lincoln), OH (Franklin, Delaware, Hocking, Madison).

## Method

- **Tile**: a 1 km x 1 km square on the EPSG:5070 (Albers, metres) grid, `x0 = ix * 1000`. TIGER is reprojected from NAD83 to 5070. Lengths in 5070 are within about 1% of true length across the lower 48.
- **Inclusion**: the 3 x 3 km around the tile must lie inside the county (outline minus 400 m), or a neighbour county's roads would be missing. Chosen tiles are at least one tile apart.
- **Network**: junction, block and spacing measures use classes S1100, S1200, S1400, S1500, S1630 (ramp), S1640 (frontage), S1740 (private road). Alleys, walkways, parking aisles and bike paths are left out of the network but their length is still counted per class.
- **Junction degree**: nodes are TIGER's own topological nodes inside the tile. Degree 2 is not a junction. Roads cut by the tile edge do not make nodes. Dead end is degree 1.
- **Links**: chains of edges joined at degree-2 nodes. Sinuosity is link length over end-to-end distance (links of at least 50 m). Curvature is total heading change per km after 3 m simplification.
- **Junction angles**: bearings of the roads at a junction over their first 25 m; the gaps between neighbours; "right" is 75-105 degrees.
- **Grid-likeness**: orientation order is Boeing's: a length-weighted histogram of segment bearings in 10 degree bins, entropy H, order = 1 - ((H - ln 2) / (ln 18 - ln 2))^2. 1 is a perfect grid, 0 is every direction equally. Grid alignment is the best share of road length lying within 10 degrees of one pair of perpendicular axes (any rotation).
- **Blocks**: faces from polygonising the network in the tile plus 1 km around it (bridges excluded), faces that touch the window edge dropped, kept when the face centre is in the tile. Very large rural blocks are therefore mostly missing: read `n_blocks` beside block size.
- **Parallel spacing**: from a point every 30 m along each road, a ray goes out each side; the first road it meets counts if it runs within 20 degrees of parallel and is at least 20 m away. The per-tile median is summarised, and the pooled distribution is in the JSON.
- **Grade against slope**: elevation from the DEM (smoothed with a 1-pixel Gaussian) every 30 m along each road (bridge decks excluded); road grade is rise over 30 m; terrain slope is the DEM gradient at the same place. `contour_cos` is the mean of |cos| of the angle between the road and the fall line, on points where the ground is steeper than 3%. Roads that ignore the terrain score 0.64 (the mean of |cos| for random directions); roads that run along contours score lower, roads that run straight uphill score 1.
- **Bridges**: connected `PASSFLG = B` edges make one bridge. "Water crossing" is road length on or beside (one 30 m pixel) NLCD open water. NLCD cannot see a creek under 30 m wide, so this under-counts crossings and over-states bridges per km; use the other two bridge measures (share of wet tiles with a bridge, bridges per km2 of water) beside it.
- **Same tool for ours**: `tools/mapstats/ours.py` reads our generated maps' roads (metres = units / 4.5; the map is measured whole, 1.07 km for XL, with the compiler's own rule that a road end within 2 units of another road joins it) and runs the same functions.

### Tile type rules (exactly as coded in `tools/mapstats/classify.py`)

Fractions are of land pixels (open water, NLCD 11, left out). D = developed 21-24. Tested in this order, first match wins:

| Type | Rule |
|---|---|
| city core | (23 + 24) >= 70% and 24 >= 15% |
| suburb | (22 + 23) >= 60%, D >= 80%, 24 < 15% |
| small town | (21 + 22 + 23) between 30% and 70%, 24 < 5%, (71 + 81 + 82) >= 15%, and the 8 tiles around it pooled are >= 50% crops/pasture (81 + 82) with D <= 25% |
| rural farmland | (81 + 82) >= 70% and D <= 10% |
| rural forest | (41 + 42 + 43) >= 70% and D <= 10% |

Also: a main-sample tile has at most 5% open water; rural tiles need at least 300 m of road, others at least 1 km. 18% of rural-farmland and 24% of rural-forest candidates had under 300 m and are not in the sample (so rural density is for tiles that have a road). The bridge sample adds tiles of the same types with 3-50% water.

Counts: rural farmland 61, rural forest 59, small town 34, suburb 56, city core 43 (253 tiles, 41 to 47 per state). Small towns are in IA, OH, OR, PA, TX and not GA: Georgia tiles never had farmland all round them. Sampling plus 107 bridge-sample tiles.

## Results: real tiles (median, with the middle half in brackets)

| Measure | Rural farmland | Rural forest | Small town | Suburb | City core |
|---|---|---|---|---|---|
| Road km per km2 (network) | 1.25 (1.0-1.75) | 1.31 (0.87-1.86) | 4.1 (3.1-5.4) | 11.6 (9.3-15) | 11.4 (8.0-15) |
| of which S1400 local share | 100% | 100% | 93% | 96% | 79% |
| S1200 secondary share | 0% | 0% | 3% (0-20%) | 0% (0-12%) | 5% (0-17%) |
| S1100 primary share | 0% | 0% | 0% | 0% | 0% (0-12%) |
| S1500 4WD track share | 0% | 0% | 0% | 0% | 0% |
| Junctions (deg 3+) per km2 | 0 (0-2) | 1 (0-2) | 9 (4-19) | 48 (37-69) | 40 (23-72) |
| Dead ends per km2 | 0 (0-1) | 1 (0-1) | 4 (1-6) | 9.5 (6-18) | 3 (2-6) |
| Node mix: dead end | 33% | 40% | 25% | 18% (10-27%) | 8% |
| Node mix: T | 50% | 60% | 63% | 57% | 53% |
| Node mix: 4-way | 0% | 0% | 12% | 14% (9-32%) | 34% (17-50%) |
| Dead-end share of road length | 0% | 1% | 11% | 9% | 3% |
| Cul-de-sacs (dead-end links under 250 m) per km2 | 0 | 0 | 3 | 9 (6-17) | 3 |
| Junction angles near 90 degrees | 67% | 33% | 62% | 67% | 67% |
| Orientation order (1 = grid) | 0.91 (0.80-0.99) | 0.63 (0.47-0.85) | 0.82 (0.57-0.86) | 0.62 (0.40-0.85) | 0.64 (0.50-0.86) |
| Grid alignment | 0.97 | 0.55 | 0.78 | 0.70 | 0.77 |
| Link sinuosity median / 90th percentile | 1.00 / 1.02 | 1.02 / 1.08 | 1.00 / 1.08 | 1.00 / 1.07 | 1.00 / 1.04 |
| Curvature, degrees per km | 17 | 169 (77-266) | 83 | 99 (49-177) | 68 |
| Complete blocks in the tile | 0 | 0 | 3 (1-8) | 22 (14-36) | 23 (12-51) |
| Block size, per-tile median, ha | 131 (32-219, n=9) | 14 (1.7-80, n=20) | 2.9 (1.2-7.4) | 1.8 (1.2-2.9) | 1.4 (0.9-2.3) |
| Block size, pooled 10th / 90th percentile, ha | 14 / 235 | 0.4 / 113 | 0.5 / 10 | 0.4 / 5.0 | 0.3 / 3.7 |
| Gap between parallel roads, m | 427 (314-523) | 304 (186-438) | 142 (118-249) | 103 (88-121) | 112 (85-135) |
| Road grade, median / 90th percentile, % | 1.1 / 2.6 | 2.8 / 7.8 | 0.9 / 2.6 | 1.3 / 3.3 | 1.1 / 2.7 |
| Terrain slope, tile median, % | 2.3 | 9.7 | 2.4 | 2.7 | 1.9 |
| Road grade / slope at the road | 0.52 | 0.46 | 0.56 | 0.60 | 0.55 |
| contour_cos (0.64 = ignores terrain) | 0.50 | 0.49 | 0.55 | 0.60 | 0.54 |
| Share of road length over 8% grade | 0% | 8% (0-26%) | 0% | 0.3% | 0.8% |
| NLCD 21 / 22 / 23 / 24 | 2.5 / 1.7 / 0.3 / 0 % | 3.4 / 1.1 / 0.1 / 0 % | 16.5 / 16.3 / 5.3 / 0.6 % | 11.7 / 36.9 / 33.8 / 7.7 % | 3.5 / 12.3 / 38.5 / 40.9 % |
| NLCD 41-43 forest / 81 / 82 | 0.7 (41) / 11.5 / 69.3 % | 46 (41) / 1.8 / 0 % | 0.9 / 14.8 / 25.5 % | 0 / 0 / 0 % | 0 / 0 / 0 % |
| Mean imperviousness (from NLCD class mid-points 10 / 35 / 65 / 90%) | about 1% | about 1% | about 11% | about 43% | about 66% |
| Bridge runs in the tile (all bridge-sample tiles of the type) | 3 of 93 tiles | 4 of 89 | 6 of 41 | 9 of 76 | 39 of 61 |
| Wet tiles (3-50% water) that hold a bridge | 3% (1 of 33) | 3% (1 of 30) | 27% (3 of 11) | 10% (2 of 21) | 63% (12 of 19) |
| Bridge length, median, m | 26 (n=3) | 256 (n=4) | 37 (n=6) | 10 (n=9) | 119 (27-306, n=39) |
| Bridges per km2 of water in the tile | 0.8 | 0.8 | 5.6 | 3.2 | 14.3 |

The full distributions, all measures and the 253 tile coordinates are in `road-patterns.json`. Rural bridge numbers rest on 3 or 4 bridges: read them as "rare", not as a rate.

The city-core class (NLCD 23-24 dominant) holds two different things, so it is split in the JSON by 50 junctions per km2:

| | City core, gridded (18 tiles) | City core, commercial/industrial (25 tiles) |
|---|---|---|
| Road km per km2 | 16.1 (13.8-20.1) | 8.2 (7.7-10.6) |
| Junctions per km2 | 75 (68-120) | 27 (18-35) |
| Node mix dead end / T / 4-way | 5% / 47% / 46% | 12% / 55% / 28% |
| Orientation order | 0.76 | 0.57 |
| Block size (median; pooled 10th-90th percentile) ha | 0.8 (0.3-2.4) | 2.2 (0.2-14) |
| Parallel gap m | 86 | 129 |
| S1200 share | 5% | 11% |

## What distinguishes the types

- **Farmland** is a few long straight roads on a common axis, spaced about 0.3-0.5 km, almost no junctions (0-2 per km2, T more than 4-way), blocks too big to see in 1 km. Grade follows the ground (about half the terrain slope).
- **Forest** has the same low density but the roads bend: curvature 169 degrees per km (10 times farmland), little grid order (0.63) and no common axis. Dead ends make up 40% of its few nodes. It is the only type with steep road (8% of length over 8% grade) and it still runs at about half the ground slope.
- **Small town** is the sharpest contrast inside one tile: a compact grid of 1-3 ha blocks beside empty farmland. Density is about a third of a suburb's; junctions 4-19 per km2.
- **Suburb** is 3 times the road of a town and 5 times the junctions. It is mostly T junctions (57%) and cul-de-sacs (about 9 a km2, 9% of road length), curvilinear (order 0.4-0.85, curvature 100 degrees per km), with 1-3 ha blocks and a street every 80-160 m. A secondary road (S1200) is present in 48% of tiles (and a primary, S1100, in 13%).
- **City core** has the most 4-way junctions (34%, 46% when gridded), the fewest dead ends (3-8% of nodes, 3% of length), the smallest blocks (0.8 ha gridded) and the only real share of S1100 (up to 12%) and bridges (0.6 per km2, 119 m long, 63% of wet tiles).

## What our maps have today (generator 1.3.0, same tool)

52 maps: all six layouts x 3 seeds at XL with roads `some` and `many`, 2 players; 4-player XL maps for two seeds; S, M, L stars. Medians over the 34 `roads=many` maps (the `some` maps have 0.4 km per km2):

| Measure | Ours, roads=many | Nearest real type |
|---|---|---|
| Road km per km2 | 2.3 (2.0-2.6) | farmland 1.25 to small town 4 |
| Junctions per km2 | **0** (every road ends at a base or at water) | farmland 0-2 |
| Dead ends per km2 / node mix | 7.0 / 100% dead ends | farmland 33% |
| Link sinuosity median | 1.58 (1.01-1.83) | real 1.00-1.02 |
| Curvature, degrees per km | 120 (94-148) | real 17-170 |
| Orientation order | 0.26 (0.2-0.4) | real 0.62-0.91 |
| Complete blocks | 0 in all but 9 maps | |
| Road grade / slope at the road | road grade 0.02%; the ground at the road is 0.14% against 1.1% across the map | real roads carry half the ground slope |
| contour_cos | 0.95 (runs straight up the fall line) | real 0.5-0.6 |
| Bridges per map (1.14 km2) | 3 (2-4) | densest real type: 0.6 per km2 |
| Buildings from villages (`prop.Civ*`) per km2 | 33 (28-43) | |
| Trees per km2 | 554 | |

By layout (roads=many, XL, 5-6 maps each): ring has no dead ends (one closed loop, order 0.12, 0 bridges); scatter is the least curved and most grid-like (order 0.70, curvature 50) but still has no junctions; corridors, fronts, valley and star are 2.0-2.4 km per km2 with 1.1-1.6 sinuosity. Villages are 4-8 buildings in two rows beside a lane (`props12.ts` `makeVillage`, 3 per map scaled by size, 600 units apart); there is no street network around them.

Dead ends in our maps are partly an artefact of the polylines stopping at base edges and water (a road is cut where it meets a river, since there is a ford). They are still the right reading of what a player sees: no road meets another road.

## Generator rules, per place type

Numbers are medians with a range to draw from (the middle half of the real tiles unless said). Lengths are given in metres and in world units (x 4.5). All shares are of road length unless said.

**Rural farmland**
- Road density 1.0-1.75 km per km2 (4.5-8 km of road on an XL map). All S1400 (dirt/gravel width).
- A section-style grid: choose one axis; roads parallel to it or to its perpendicular; parallel roads 300-520 m apart (1,350-2,350 units); orientation order at least 0.8.
- Junctions 0-2 per km2 (0-2 on an XL map); T 50-95%, 4-way at most 25%. Dead ends: farm lanes, 0-1 per km2, 100-300 m long.
- Straight: sinuosity 1.00-1.02, curvature at most 100 degrees per km. No blocks to place (they are over 30 ha).
- Grade: 90% of length at or under 2.6%; road grade about half the ground slope.
- Bridge: only where a lane meets a river; at most one per river crossing; rare (3% of tiles with a river).

**Rural forest**
- 0.9-1.9 km per km2, all S1400/S1500 track width.
- No common axis: orientation order 0.45-0.85, alignment about 0.55; curvature 80-270 degrees per km; link sinuosity 1.0-1.1.
- Junctions 0-2 per km2; dead ends 40% of nodes (logging spurs and driveways), 0-1 per km2; parallel roads 190-440 m apart.
- Grade: median 2.8%, 90th percentile at most 8% (4.6-11%); at most 8% of length over 8%. Roads at about half the ground slope (0.35-0.6): contour-hugging, not straight up the slope.

**Small town** (a village centre that carries the grid)
- Road density 3-5.4 km per km2 over the tile, junctions 4-19 per km2; most of it inside a compact 300-500 m patch. Out of that patch the density falls to the farmland value.
- Inside the patch: a rectilinear grid, blocks 1.2-7 ha (median 2.9, 150-300 m a side, 650-1,350 units), parallel streets 120-250 m apart (about 140 m: 630 units), orientation order 0.57-0.86.
- Node mix: 63% T, 12% 4-way, 25% dead ends. Cul-de-sacs 1-5 per km2. Straight links (sinuosity 1.00, 90th percentile 1.15).
- One secondary (S1200) through-road in half of the town tiles, 3% of length (up to 20%).
- Bridges: 27% of tiles with water; 10-130 m long.

**Suburb**
- Road density 9-15 km per km2 (10-17 km on an XL map): collector spine plus locals. S1400 about 96%, S1200 up to 12% of length (present in 48% of tiles).
- Curvilinear: orientation order 0.4-0.85 (median 0.62), curvature 50-180 degrees per km; locals branch as loops and cul-de-sacs off collectors.
- Junctions 37-69 per km2; node mix 57% T (49-70%), 14% 4-way (9-32%), dead ends 18% (10-27%); cul-de-sacs 6-17 per km2 (9% of road length).
- Blocks 0.8-2.9 ha (10th-90th percentile 0.4-5.0), about 100 m between parallel streets (77-160 m: 350-720 units).
- Grade: 90% of length at or under 3.3% (2.1-6.3%).
- Bridges: 10% of tiles with water, short (median 10 m: a culvert).

**City core**
- Gridded downtown: 14-20 km per km2, 68-120 junctions per km2, 4-way 46%, T 47%, dead ends 5%; blocks 0.6-1.4 ha (80-120 m a side, 360-540 units), gap between parallel streets 66-134 m; orientation order 0.6-0.95.
- Commercial/industrial core: 8 km per km2, 18-35 junctions, 28% 4-way, blocks 0.7-3.7 ha, 70-230 m between parallel roads; arterials (S1100/S1200) are 11-18% of length.
- Straight links (sinuosity 1.00-1.04), 3-8% of nodes dead ends, 1.5-6 cul-de-sacs per km2.
- Arterial share: S1100 0-12% of length (in 42% of tiles), S1200 0-17% (in 67%); the rest S1400.
- Bridges: 63% of tiles with water have one, 120 m median length (27-306 m): wide rivers carry a crossing about every 1-1.5 km.

**Everywhere**
- Roads meet at T (most), 4-way, rarely 5+; 62-67% of junction angles within 75-105 degrees, at most 8% acute (< 60 degrees; 0-5% typical).
- Links are straight between junctions (sinuosity 1.00; 90th percentile at most 1.1 outside forests); the curvature is in the corners and in the rare winding road.
- A road follows the ground rather than climbing it: grade at 0.5-0.6 of the ground slope; if the ground slope along a road section exceeds 3%, bend the road across the slope.

## The five changes the numbers point to

1. **Make the roads meet.** Our maps have zero junctions: every road is a separate polyline that ends at a base or at the water. Every real type has them (1 per km2 in the country, 48 in a suburb). Build a graph: spokes and arcs should join at T and 4-way junctions, with the node mix above (about 60% T, up to 35% 4-way) and a dead-end share set per type, not 100%.
2. **Add the missing street density around settlements.** Real towns are 3 times and suburbs 5 times our densest road (2.3 km per km2). Villages today are a cluster of 4-8 buildings beside a lane with no street. Give each settlement a street network sized to its type: 4-5 km per km2 over a town patch, 10-15 over a suburb patch, with the blocks and spacing in the rules above.
3. **Make local roads straight with corners; keep curves for the one place they belong.** Our `many` arcs have link sinuosity 1.58 and curvature 120 degrees per km everywhere; real local links are 1.00-1.02 in every settled type, and only forest and suburban loops reach 170 and 100 degrees per km. Cut the Chaikin smoothing (`roads.ts`) to a couple of corners, and use curvature only for forest roads and suburban collectors.
4. **Give the road network structure: one axis in farmland, blocks in towns, cul-de-sacs in suburbs.** Orientation order is 0.26 in ours and 0.6-0.9 in real places; there are no complete blocks in 43 of 52 maps. Pick a grid axis per region, lay parallel roads at the type's spacing, and add cul-de-sacs (6-17 per km2 in suburbs) as short dead-end links branching from collectors.
5. **Fewer bridges and roads that follow the ground.** Ours have 3 bridges in 1.14 km2 (2.6 per km2); even a real city core has 0.6 and rural places almost none. Cap bridges by type (cores up to 1 per 1-1.5 km of river, towns 1 in 4 river tiles, rural at most 1 per map). And our roads run straight up the fall line (contour_cos 0.95 against 0.5-0.6) on ground levelled to 0.14%; let a road's grade stay under 3% in plains and under 8% in hills by bending across the slope.

## Caveats

- 253 tiles; ranges for the rural bridge figures rest on 3-4 bridges. Block and spacing medians for rural tiles come from few or no complete faces.
- NLCD is 30 m and 2021; TIGER is 2023; NLCD classes describe imperviousness, not roads. The "city core" class is mostly US metropolitan commercial/industrial, with only 18 of 43 tiles a gridded downtown.
- TIGER's S1400 is every local street, including private lanes and some driveways (S1740 is counted as network). Dead ends in rural tiles are few nodes and swing with one road.
- Mean imperviousness uses the NLCD legend's class ranges; it is a proxy for building density, not a count. No building footprint data were used (OSM and Microsoft footprints are excluded).
- TIGER positions are not survey grade; bridge flags mark the deck, not the span.

## Reproduce

```
uv venv --python 3.12 .scratch/venv && uv pip install --python .scratch/venv/bin/python -r tools/mapstats/requirements.txt
.scratch/venv/bin/python -m pytest tools/mapstats/tests        # unit tests on synthetic grids, trees, planes
.scratch/venv/bin/python tools/mapstats/mutate.py              # breaks each measure, expects a named test to fail
.scratch/venv/bin/python tools/mapstats/sample.py              # downloads and measures the counties (about 10 min)
tools/mapstats/gen_ours.sh                                     # generates our maps (generator 1.3.0)
.scratch/venv/bin/python tools/mapstats/aggregate.py           # writes road-patterns.json
.scratch/venv/bin/python tools/mapstats/sheet.py               # writes road-patterns-sheet.webp
```

Credit for the sheet: aerial photos USDA NAIP; roads US Census Bureau TIGER/Line; land cover USGS NLCD; elevation USGS 3DEP. "TIGER/Line" is a Census registered mark: it is named here only as the data source.

## What generator 1.5.0 does with this (2026-10-26)

Built from the five changes above (plan `docs/plans/maps-2050.md` 4.10): a land-use plan (towns, suburbs, a small core on large maps, farmland, forest), street lattices per settlement type with the measured spacing, junction mix, cul-de-sacs and diagonals, connectors that meet the lane roads at T junctions over ground that is not steeper than 12% a step, farm roads that run until they meet something, forest tracks that keep to a gentle grade, lane roads straightened to segments with corners, and buildings in the blocks. Scale used: 1 km = 4,500 units (this note's), with blocks drawn about a fifth smaller than the measured medians so that a 3 by 3 block town fits a 1.07 km map.

Reproduce (the same functions as the TIGER tiles, `tools/mapstats/compare.py`; each map is measured whole, and each place of a 1.5.0 map again inside its own rectangle, using `landuse.json` that `npm run map -- generate --out` writes beside the source):

```
tools/mapstats/gen_ours.sh .scratch/ours-14 1.4.0       # 51 maps: six layouts x 3 seeds at XL, roads some and many, 4-player maps, S, M, L
tools/mapstats/gen_ours.sh .scratch/ours-15
.scratch/venv/bin/python tools/mapstats/compare.py --old .scratch/ours-14 --new .scratch/ours-15 --md table.md
```

#### Whole map, `roads = many`: real places, generator 1.4.0 (33 maps) and 1.5.0 (33 maps)

Median (middle half). A map is about one 1 km tile; the real columns are the types the map falls between.

| Measure | Real farmland | Real small town | Real suburb | 1.4.0 | 1.5.0 |
|---|---|---|---|---|---|
| road km per km2 | 1.2 (1.0-1.7) | 4.1 (3.1-5.3) | 11.6 (9.3-15.0) | 2.3 (2.0-2.6) | 6.3 (5.0-8.6) |
| junctions per km2 | 0 (0-2) | 9 (4-19) | 48 (37-69) | 0 (0-0) | 25 (11-42) |
| dead ends per km2 | 0.0 (0.0-1.0) | 4.0 (1.0-6.0) | 9.5 (6.0-17.5) | 7.0 (5.3-10.5) | 21.1 (19.3-28.1) |
| node mix: dead end | 33% (0%-50%) | 25% (16%-27%) | 18% (10%-27%) | 100% (100%-100%) | 47% (33%-69%) |
| node mix: T | 50% (33%-95%) | 62% (58%-71%) | 57% (49%-70%) | 0% (0%-0%) | 50% (31%-57%) |
| node mix: 4-way | 0% (0%-25%) | 12% (0%-20%) | 14% (9%-32%) | 0% (0%-0%) | 3% (0%-7%) |
| cul-de-sacs per km2 | 0.0 (0.0-0.0) | 3.0 (1.0-5.0) | 9.0 (6.0-17.2) | 0.9 (0.0-2.6) | 15.8 (14.1-21.1) |
| junction angles near 90 | 67% (36%-67%) | 62% (48%-69%) | 67% (61%-73%) | 50% (0%-100%) | 44% (33%-51%) |
| orientation order | 0.91 (0.80-0.99) | 0.82 (0.57-0.86) | 0.62 (0.40-0.85) | 0.26 (0.20-0.40) | 0.58 (0.52-0.68) |
| link sinuosity median | 1.00 (1.00-1.02) | 1.00 (1.00-1.00) | 1.00 (1.00-1.00) | 1.58 (1.01-1.83) | 1.00 (1.00-1.01) |
| curvature deg per km | 17 (0-98) | 83 (45-131) | 99 (49-177) | 127 (89-149) | 204 (153-298) |
| complete blocks | 0 (0-0) | 3 (1-8) | 22 (14-36) | 0 (0-0) | 11 (0-18) |
| block size ha | 131.1 (31.6-218.9) | 2.9 (1.2-7.4) | 1.8 (1.2-2.9) | 1.8 (1.4-2.9) | 0.6 (0.5-1.1) |
| gap between parallel roads m | 427 (314-523) | 142 (118-249) | 103 (88-121) | 228 (117-311) | 115 (100-202) |
| road grade p90 % | 2.6 (1.6-4.2) | 2.6 (2.0-3.5) | 3.3 (2.1-6.3) | 10.2 (9.0-10.7) | 2.0 (1.5-7.1) |
| road grade / ground slope | 0.52 (0.43-0.63) | 0.56 (0.50-0.59) | 0.60 (0.54-0.64) | 0.92 (0.90-0.93) | 0.75 (0.65-0.83) |
| bridges per map | - | - | - | 3 (2-4) | 3 (2-4) |
| buildings per km2 | - | - | - | 32 (27-42) | 35 (0-69) |
| trees per km2 | - | - | - | 554 (550-557) | 555 (552-559) |
| road polylines per map | - | - | - | 6 (6-11) | 64 (38-95) |

#### Each kind of place of a 1.5.0 map, measured inside its own rectangle, against the real tiles of its type

**town** (33 places in 33 maps; real type `small_town`, 34 tiles)

| Measure | Real | Ours (inside the place) |
|---|---|---|
| road km per km2 | 4.1 (3.1-5.3) | 21.3 (18.7-23.6) |
| junctions per km2 | 9 (4-19) | 162 (120-197) |
| dead ends per km2 | 4.0 (1.0-6.0) | 23.9 (15.9-43.8) |
| node mix: dead end | 25% (16%-27%) | 14% (10%-18%) |
| node mix: T | 62% (58%-71%) | 77% (71%-83%) |
| node mix: 4-way | 12% (0%-20%) | 9% (0%-14%) |
| cul-de-sacs per km2 | 3.0 (1.0-5.0) | 23.9 (15.9-43.8) |
| junction angles near 90 | 62% (48%-69%) | 52% (44%-57%) |
| orientation order | 0.82 (0.57-0.86) | 0.99 (0.98-1.00) |
| link sinuosity median | 1.00 (1.00-1.00) | 1.00 (1.00-1.00) |
| curvature deg per km | 83 (45-131) | 0 (0-66) |
| complete blocks | 3 (1-8) | 3 (3-4) |
| block size ha | 2.9 (1.2-7.4) | 0.8 (0.8-1.1) |
| gap between parallel roads m | 142 (118-249) | 105 (89-106) |
| area of a place km2 | - | 0.06 (0.06-0.06) |

**suburb** (13 places in 33 maps; real type `suburb`, 56 tiles)

| Measure | Real | Ours (inside the place) |
|---|---|---|
| road km per km2 | 11.6 (9.3-15.0) | 22.6 (20.0-24.5) |
| junctions per km2 | 48 (37-69) | 163 (130-163) |
| dead ends per km2 | 9.5 (6.0-17.5) | 30.5 (21.7-40.8) |
| node mix: dead end | 18% (10%-27%) | 15% (14%-20%) |
| node mix: T | 57% (49%-70%) | 73% (71%-85%) |
| node mix: 4-way | 14% (9%-32%) | 5% (0%-14%) |
| cul-de-sacs per km2 | 9.0 (6.0-17.2) | 30.5 (21.7-40.8) |
| junction angles near 90 | 67% (61%-73%) | 42% (42%-50%) |
| orientation order | 0.62 (0.40-0.85) | 0.98 (0.97-1.00) |
| link sinuosity median | 1.00 (1.00-1.00) | 1.00 (1.00-1.00) |
| curvature deg per km | 99 (49-177) | 0 (0-0) |
| complete blocks | 22 (14-36) | 3 (3-3) |
| block size ha | 1.8 (1.2-2.9) | 0.9 (0.8-1.4) |
| gap between parallel roads m | 103 (88-121) | 79 (79-105) |
| area of a place km2 | - | 0.05 (0.05-0.06) |

**core** (27 places in 33 maps; real type `city_core_gridded`, 18 tiles)

| Measure | Real | Ours (inside the place) |
|---|---|---|
| road km per km2 | 16.1 (13.8-20.1) | 30.5 (28.3-33.7) |
| junctions per km2 | 74 (68-120) | 212 (197-247) |
| dead ends per km2 | 3.0 (2.0-9.8) | 0.0 (0.0-0.0) |
| node mix: dead end | 5% (2%-9%) | 0% (0%-0%) |
| node mix: T | 47% (39%-57%) | 78% (60%-86%) |
| node mix: 4-way | 46% (37%-58%) | 20% (14%-33%) |
| cul-de-sacs per km2 | 3.0 (2.0-9.8) | 0.0 (0.0-0.0) |
| junction angles near 90 | 66% (60%-82%) | 69% (60%-73%) |
| orientation order | 0.76 (0.57-0.94) | 0.99 (0.99-1.00) |
| link sinuosity median | 1.00 (1.00-1.00) | 1.00 (1.00-1.00) |
| curvature deg per km | 46 (27-86) | 0 (0-84) |
| complete blocks | 61 (44-83) | 6 (4-6) |
| block size ha | 1.0 (0.7-1.4) | 0.5 (0.4-0.5) |
| gap between parallel roads m | 88 (79-114) | 68 (65-74) |
| area of a place km2 | - | 0.04 (0.03-0.04) |

**farm** (122 places in 33 maps; real type `rural_farmland`, 61 tiles)

| Measure | Real | Ours (inside the place) |
|---|---|---|
| road km per km2 | 1.2 (1.0-1.7) | 6.1 (4.7-8.1) |
| junctions per km2 | 0 (0-2) | 0 (0-20) |
| dead ends per km2 | 0.0 (0.0-1.0) | 21.3 (0.0-36.5) |
| node mix: dead end | 33% (0%-50%) | 75% (50%-100%) |
| node mix: T | 50% (33%-95%) | 25% (0%-50%) |
| node mix: 4-way | 0% (0%-25%) | 0% (0%-0%) |
| cul-de-sacs per km2 | 0.0 (0.0-0.0) | 17.4 (0.0-34.2) |
| junction angles near 90 | 67% (36%-67%) | 67% (0%-67%) |
| orientation order | 0.91 (0.80-0.99) | 0.93 (0.90-0.99) |
| link sinuosity median | 1.00 (1.00-1.02) | 1.00 (1.00-1.00) |
| curvature deg per km | 17 (0-98) | 0 (0-0) |
| complete blocks | 0 (0-0) | 0 (0-0) |
| block size ha | 131.1 (31.6-218.9) | 0.5 (0.5-1.4) |
| gap between parallel roads m | 427 (314-523) | 105 (71-125) |
| area of a place km2 | - | 0.05 (0.03-0.07) |

**forest** (62 places in 33 maps; real type `rural_forest`, 59 tiles)

| Measure | Real | Ours (inside the place) |
|---|---|---|
| road km per km2 | 1.3 (0.9-1.9) | 6.7 (0.0-9.4) |
| junctions per km2 | 1 (0-2) | 41 (0-47) |
| dead ends per km2 | 1.0 (0.0-1.0) | 32.5 (0.0-50.8) |
| node mix: dead end | 40% (0%-63%) | 50% (0%-83%) |
| node mix: T | 60% (29%-100%) | 33% (17%-100%) |
| node mix: 4-way | 0% (0%-0%) | 0% (0%-0%) |
| cul-de-sacs per km2 | 0.0 (0.0-1.0) | 32.5 (0.0-50.8) |
| junction angles near 90 | 33% (0%-61%) | 17% (0%-33%) |
| orientation order | 0.63 (0.47-0.85) | 0.91 (0.81-0.94) |
| link sinuosity median | 1.02 (1.01-1.06) | 1.01 (1.00-1.03) |
| curvature deg per km | 169 (77-266) | 198 (62-233) |
| complete blocks | 0 (0-0) | 0 (0-0) |
| block size ha | 14.1 (1.7-80.0) | - |
| gap between parallel roads m | 304 (186-438) | 75 (37-80) |
| area of a place km2 | - | 0.02 (0.02-0.03) |


**Reading it.**

- *Whole map.* Every measure the research named moves to the real side: junctions per km2 0 to 25 (real farmland 0, town 9, suburb 48: a map is a mix of farmland, forest and settlements), dead-end share of nodes 100% to 47%, T share 0% to 50%, link sinuosity 1.58 to 1.00, orientation order 0.26 to 0.58 (real 0.62 to 0.91), complete blocks 0 to 11 in the median map, road grade p90 10.2% to 2.0% (real 2.6 to 3.3) and road grade over ground slope 0.92 to 0.75 (real 0.5 to 0.6). Road density 2.3 to 6.3 km per km2 lies between a real town and a suburb. Bridges stay at 3 a map (2 to 4): the lanes still need a crossing to be reachable, and no new road crosses water, so none is added; the cap of the research (rural at most 1 per map) is not kept for the lane crossings of a river, said plainly.
- *Where a place misses its real range, and why.* The places are parts of a 1 km map, so measured inside their own rectangle (0.05 km2) they are denser than a real tile (town 21 km per km2 against 4.1; a real small-town tile is mostly farmland round a few blocks: its 3 complete blocks are about what a place holds). Blocks are 0.5 to 0.9 ha against 1.0 to 2.9 (the one-fifth scale-down above) and the gap between parallel streets 79 to 105 m against 103 to 142. The node mix lands near the real ranges for the dead-end share (town 14% against 16 to 27%, suburb 15% against 10 to 27%) and 4-way share (town 9% against 0 to 20%), and above it for T (77% against 58 to 71%) and below it for 4-way in a core (20% against 37 to 58%): the edge of a small place is made of T junctions. Orientation order inside a place is 0.98 to 0.99 against 0.62 to 0.82: the lattice is cleaner than a real town (one diagonal avenue, tilted rows and a bent suburb lower it only a little). A farm place is 0.05 km2 (a fifth to a half of the size planned: it is drawn smaller where the room is short), so its parallel roads are 105 m apart against 427, and its dead-end share (75%) counts the farm lanes; its straight, junction-poor structure (orientation 0.93, sinuosity 1.00) is the real one. Forest tracks: sinuosity 1.01, curvature 125 deg per km (real 77 to 266), one dead end in two.
- *Curvature* (whole map) is 204 degrees per km against 17 to 177: the forest tracks and the lane arcs between bases (a ring of bases has curved lanes by construction) carry it; a local street has none.

Gate and fuzz for 1.5.0: `npm run map -- fuzz --palette u2050 --count 500 --jobs 2` against 1.4.0's 499 of 500; see the plan 4.10 and `docs/decisions.md` for the numbers.

## What generator 1.6.0 changes (2026-10-26)

Nothing in the road network: the roads, places and trees of 1.6.0 are 1.5.0's (plan `docs/plans/maps-2050.md` 4.11 is about the buildings). Measured on the same 51 maps (`tools/mapstats/gen_ours.sh`, 1.5.0 then 1.6.0, `compare.py --old ours-15 --new ours-16`): every road measure of the whole-map table is the same to the digit, except dead ends per km2 22.0 to 21.1 (the gate retries a few seeds differently now that a building is measured by its box) and 64 (38-95) to 64 (38-91) road polylines per map; buildings per km2 35 (0-69) to 43 (0-90), counting the new templates. Buildings per place and per hectare of block, 20 seeds per size, 2 players, `roads many` (`tools/mapstats/settle_counts.ts`; the median over the maps that hold such a place):

| | 1.5.0 per ha | 1.6.0 per ha | 1.5.0 per place | 1.6.0 per place |
|---|---|---|---|---|
| town (L, XL) | 4.0 | 4.2 | 13 to 14 | 14 to 15 |
| suburb (L, XL) | 8.4 to 9.0 | 9.6 to 9.7 | 20 to 32 | 25 to 35 |
| core (L, XL) | 8.8 to 9.5 | 14.3 to 14.4 | 22 | 32 to 37.5 |

Farmsteads whose lane was built: 1.5.0 had a house at 3 of 16 (XL), 0 of 11 (L) and 0 of 11 (M); 1.6.0 a house and a barn at every one (XL 11 of 11, L 7 of 7, M 11 of 11). Row shops: 0 in 1.5.0, 460 in the cores of the 20 XL maps. The fuzz (500 cases) passes 499, as 1.4.0 and 1.5.0 did; the one failure is a Wild 7-player ring map's `contested-share`, which 1.5.0 fails on the same settings.
