# Vertical maps: three hero maps where height decides play

solar.io's ask (2026-12-26): new maps with different terrain, "more vertical differences". This adds maps 11 to 13 on the hero-map track (`docs/plans/hero-maps.md`; its rules and traps still apply).

**Recommendation.** Build three maps with the existing kit, on data alone: no engine, generator or renderer change. Height decides play through cliffs, ramps and chokes, which the sim already enforces. A high-ground combat bonus does not exist; section 5 specifies the smallest one, as a separate slice that waits for solar.io's yes.

## 1. What the engine does with height today

| Subject | Fact | Where |
|---|---|---|
| Range of heights | 8-bit, 0.625 a step: 0 to 159. Maps use base level 60 | `packages/mapkit/src/compile/index.ts` (`heightByte`), `docs/formats/map-src.md` |
| Cliffs | A cell whose corners differ by more than 9.8 is a cliff; an author can force a cell shut or open. Cliffs grow by one cell, then a pinched ring | `packages/sim/src/path/classify.ts:3-7` |
| Ramps | Any slope under the cliff rule is ordinary ground: no ramp object. AI lanes may climb at most 0.15 (40-unit window) | `content/maps/biomes/u2050.*.json` `laneGradeMax`, `packages/mapkit/src/analyze/laneGrade.ts:69` |
| Speed on slopes | None for ordinary units; only cliff climbers slow down | `packages/sim/src/move/locomotor.ts:912-936` |
| Weapon range | Flat 2D distance; height is ignored | `packages/sim/src/combat/weaponSet.ts:262-283` |
| Sight | A flat circle of cells; height and cliffs are ignored | `packages/sim/src/vision/index.ts:235-262`, `vision/circle.ts` |
| Line of fire | Ground never blocks a shot. Only defensive walls stop instant shots; lobbed shells arc over the highest ground | `combat/wallBlock.ts:1-13`, `combat/projectiles/dumb.ts:86-115` |
| High-ground bonus | **None** (range, damage, sight or accuracy) | no hit in `packages/sim/src`, `docs/` |
| Building | Up to 10 units of height difference under a footprint, so a gentle ramp can be built on | `construction/placement.ts:156`, `u2050-rules/rules/gameData.json:259` |
| AI | Does not read terrain height. It walks the authored `center`, `flank` and `backdoor` lanes with the real pathfinder, so lanes must go up the ramps | `packages/sim/src/aiplayer/` (no height query), `docs/plans/maps-2050.md` 2.2 |
| Pathfinder | A search gives up after 30,000 cells: long detours round cliffs are a real cost | `packages/sim/src/path/astar.ts:27` |
| Editor | Has plateau, ramp, flatten and pass-open tools; it can touch up these maps | `packages/mapkit/src/editor/tools.ts:14,25` |
| Generator | Makes plateaus and graded ramps, but hero maps do not use it. **Not touched here** | `packages/mapkit/src/generate/height.ts:96-102` |
| Camera | Fixed 37.5 degree pitch; the 2050 game rises to 500 above the ground | `apps/game/src/input/camera.ts:63`, `content/games/2050.json:10` |
| Ground light | Baked by slope only. Hills cast no shadow; prop shadows are baked onto a flat plane | `packages/client/src/map/lighting.ts:3-8`, `apps/game/src/render/envShadowMask.ts:1-8` |
| Menu | Any folder in `content/maps/core/` appears by itself, in slug order | `apps/game/src/maps/client.ts:10,24`, `ui/theme2050/maps.ts` (`coreCards`) |

**Why today's maps feel flat.** I measured the ground units can drive on (1st to 99th percentile). Eight of the ten hero maps play at one level, 60; the high parts are scenery. Only Redcut (60 to 92) and Ashgrove (59 to 78) differ, and Ashgrove's median is still 60. So the change is to make the high ground *playable*.

Two consequences shape the layouts:

- A unit on a rim and one at its foot can shoot each other across the cliff. A cliff blocks movement, not fire. Rims near a base must stand farther from its yard than common weapon ranges (median 170, upper quartile 225), except where a firing ledge is the point.
- A height difference reads only if it is large. At this pitch a 40-unit cliff facing the camera is as tall on screen as about 52 units of ground. Levels here are 40 to 45 apart, against 30 on Redcut.

## 2. Shared rules for the three maps

- **Levels:** floor 45, middle 85 to 90, top 130. Never more than three. Each level is flat enough to build on.
- **Ramps:** design grade 0.13, so a 40 climb is about 310 long and a 45 climb about 350. Clear width about 150 by the analyser for main ramps, 100 for side ramps. A gravel or asphalt road runs up every ramp.
- **Cliffs:** a steep face 30 to 40 wide, cells forced shut so noise cannot open a hole.
- Every base has two ways out at least, two supply docks in its pocket, and one level for its whole build pad. No start is reached only by air.
- Every top position has at least two ramps on different sides, so it can be taken back.
- Symmetry, object cap (2,000), decor cap (20,000), objectives, civic buildings and camera spots follow `hero-maps.md`.
- Existing models only. New landmark models are a later art step, if solar.io wants them.

## 3. The maps

Names are working titles. `#` is cliff, `=` a ramp, digits are ground levels.

### 11. Stairfell: plateaus with ramps (2 players, 3,600 square, `c2`)

```
 +---------------------------+
 | P2  130 #   90    #  45   |   Each base is on the top shelf in a corner.
 |         =         =       |   Two ramps lead down to a middle terrace,
 | ###==####   ####  ###==###|   and two more from there to the floor.
 |  90     #  # 90 #  #   45 |
 |   =  45 =  = C  =  =  45 =|   C: a table hill in the middle, two ramps,
 |  45     #  #    #  #   90 |   with the cannon site and a shared dock.
 | ###==###  ####   ####==###|
 |        =         =        |
 |  45    #    90   #  130 P1|
 +---------------------------+
```

- **Decision:** hold the terrace or the table hill. The hill's ramps face the open floor, one on each side.
- **AI lanes:** centre over the table hill's foot; flank and backdoor along the two terraces.
- **Look:** green upland. Meadow on the floor, stubble and loam on the terrace, pale rock and gravel on the top.

### 12. Kestrel Vale: a valley (4 players, 2v2, 4,800 square, `c2`)

```
 +---------------------------------+
 |  P3   90    ##   90    P4       |   Two bases on each valley shoulder;
 |             ==                  |   a shoulder is one level, so allies
 | ####==###########==#######==### |   reach each other without going down.
 |  45      river, three crossings |
 | ~~~~~~=~~~~~~~~=~~~~~~~~=~~~~~~ |   The floor holds the rich docks.
 |  45                             |
 | ###==#######==###########==#### |   Three ramps climb each side, not
 |             ==                  |   opposite each other or a crossing.
 |       P1    90   ##    90   P2  |
 +---------------------------------+
```

- **Decision:** the home docks on the shoulder are safe but few; the money is on the floor, under both rims. Whoever goes down has to be able to climb back.
- **AI lanes:** centre over the middle crossing; flank and backdoor over the end crossings.
- **Look:** meadow and a shallow river below, pine and rock on the shoulders. Marked 2v2 in its description; free for all stays playable.

### 13. Razorback: ridges and chokes (4 players, 4,800 square, `c4`)

```
 +---------------------------+
 | P4  45   #90#      45  P3 |   Four ridges run in from the middle of
 |          #90#             |   each edge toward a central basin.
 |          =90=             |   A ridge top (90) is a road 200 wide:
 | ######=   gap    =####### |   a ramp at each end and one to each side.
 | 90 90 90=  45   =90 90 90 |
 | ######=   gap    =####### |   Between each ridge's inner end and the
 |          =90=             |   basin is a floor gap 150 wide: the choke
 |          #90#             |   between neighbours.
 | P1  45   #90#      45  P2 |
 +---------------------------+
```

- **Decision:** go through the gap under the ridge, or take the ridge first and come down behind the defence.
- **AI lanes:** centre through the basin; flank through the gap; backdoor over the ridge top, so the AI does use the high ground.
- **Look:** dry badlands: sand floor, clay slopes, dark rock ridge.

**As built, Razorback differs.** A ridge top 200 wide put only 4% of the drivable ground above the floor (section 6 asks 20%), and the floor beyond its outer end let units walk round it. Each ridge is now a stem 300 wide with a head 1,440 wide that runs to the map edge: five ramps (inner end, each side of the stem, each end of the head), no outer-end ramp. A solar tower stands on the west and east heads.

## 4. How it is built

**Code.** One script per map, `tools/maps/hero/{stairfell,kestrel-vale,razorback}.ts`, on `kit.ts` (`HeroMap`, `DecorPlacer`), registered in `tools/maps/hero/build.ts`. Redcut (`pitAt`, `wallShut`, `heightField`) is the model for terraces and ramps. The part all three share (flat levels, ramp corridors, cliff bands, and the paint for each) goes in a new `tools/maps/hero/levels.ts`, so `kit.ts` and the ten existing scripts keep their output. `npm run maps:hero -- <slug>` writes the source folder.

**Season and biome.** The field is `meta.biome` in `map.json`: `u2050.temperate` for Stairfell and Kestrel Vale, `u2050.arid` for Razorback. `meta.weather` stays `normal`. If the seasons work adds a season field, these maps leave it at that work's default; ground types come from each script's texture list, so a winter version would be a repaint, not a new layout.

**Making height read when fully zoomed out.** solar.io always plays fully zoomed out, so this is an acceptance test, not polish. All of it is map data:

1. **One ground colour per level,** lighter going up, with clearly different brightness and not only hue. No texture is shared between two levels.
2. **A dark cliff band** (Cliff or DesertRock paint) with cliff-rock and scree decor along the foot, and a pale worn strip two samples wide along the rim.
3. **Roads mark the ramps.** Every ramp has a road and an open mouth; no other road touches a cliff.
4. **Cliffs that face away from the camera** are hidden at the default angle. The rim strip and the change of ground colour must carry those edges alone.
5. The minimap and setup preview shade slopes already, so they gain from the same paint.

If the blockout shots fail on paint alone, the next step is a baked terrain shadow in the client. That is a renderer change for every map and needs its own decision.

## 5. Optional: a high-ground rule (needs solar.io's decision)

The smallest version that a player can see is **one effect: range**. A ground unit or building whose ground is at least 20 above its target's ground gets 20% more range against that target. At the median range of 170 that is about 34 units, or three to four cells. Nothing changes for sight, damage, accuracy or shooting uphill; aircraft neither give nor get it.

- **Only on maps that ask for it:** an optional map setting, written into the compiled map and `logicHash` only when present, as object `scale` is today. All existing maps and saves then play and hash as before.
- **Not in the ruleset.** A new entry in `gameData.json` would change `contentHash`, and a load refuses a save whose hash differs (`docs/formats/save.md`). The two numbers live in the sim code.
- **Where:** the per-target check `inRange` (`weaponSet.ts:262`). Other callers of `rangeOf` keep the plain range, so AI code needs no change. It has no state to save. Like any sim change it makes a new sim version, so an old save loads by replaying its commands instead of from a checkpoint.
- **The player must see it:** a small marker on a unit while the bonus applies, and one line in the Field Manual. Design work goes to the designer.
- **Rejected:** a damage bonus (invisible in play), and blocking sight uphill (the strongest effect, but it touches fog, targeting and the AI).

The maps must be good without it. If approved, the balance run below is repeated with it on.

## 6. Done when

**Ground and paths** (one test file per map in `tools/maps/tests/`, plus rows in `heroDocks.test.ts` and `content/maps/core/index.json`):

- The map compiles with no analyser error, including `lane-grade`, and holds its recorded pocket limits and symmetry.
- Each level holds its stated height, and at least 20% of the drivable ground is on a level other than the floor.
- **Every ramp works:** with the sim's own pathfinder a large vehicle gets from foot to head on each ramp. With all of a plateau's ramps shut, nothing reaches its top, so no cliff leaks.
- Every start reaches every other start, every dock and every objective on the ground, inside the 30,000-cell limit.

**The AI plays it:**

- `npm run maps:ai -- content/maps/core/<slug> --game 2050` passes its gate at normal and hard with all starts filled: bases built, supply delivered, enemy perimeters reached, no units stuck beside terrain.
- Added to that report: how many attackers climbed a ramp. It must be above zero for every map, and on Razorback some must cross a ridge top.
- **Games finish.** Stairfell: `npm run balance -- --maps stairfell --pairings all --seeds 3`; at least 90% end by the victory rule within 30 minutes, and neither start wins significantly more than the other. That harness plays 1v1 only, so the four-player maps use `maps:ai` with a longer limit, three seeds each, and a finish in at least two of three.
- These limits are my starting values. If an existing map (Calder Ford, Redcut) misses them on the same commands, use its result as the bar.

**It reads:** screenshots with real art at full zoom-out (`scripts/qa/lookbook/shots.mjs --mapcore <slug>`, spots with `zoom: "max"`), in colour and in greyscale. Someone who has not seen the layout can point out the high ground, the cliffs and every ramp. solar.io makes the final call.

**Nothing else moved:** the ten existing hero maps and First Light keep their hashes (`packages/mapkit/tests/coreMaps.test.ts`), the generator goldens are untouched, and the test saves pass `npm run test-saves -- --check`. `index.json` gains three rows and changes none.

## 7. Order of work

1. **Stairfell blockout** with `levels.ts`: terrain, paint, ramps, docks, lanes, tests, AI games, full zoom-out shots. solar.io looks before anything else is built.
2. **Kestrel Vale and Razorback blockouts**, using what step 1 taught.
3. **Dressing** for all three, then the final AI games and the recorded hashes. Update `hero-maps.md` and `docs/features.md`.
4. **High-ground rule**, only if approved. It touches the sim core, so it is the risky slice: full test run and its own review.

Steps 1 to 3 change only map content, map scripts and tests, plus the ramp count in the `maps:ai` report.

## 8. Risks and open questions

**Risks**

- **Ramp jams.** Large AI groups on a 150-wide ramp may queue or block each other. Step 1 exists to find this early; the fix is a wider ramp or a third one.
- **Sealed ramps.** Gentle ramps can be built on, so a player can wall one off. I have not checked how the AI reacts; step 1 should try it once.
- **Fire across cliffs** may look wrong to players, most of all direct-fire tanks shooting through a rim. Rim setbacks reduce it; only a line-of-fire rule would remove it.
- **Paint may not be enough** when zoomed out (section 4).
- **Seasons merge.** That work may touch biome files and `index.json`. Whichever lands second re-runs the core-map test.

**For solar.io**

1. High-ground range bonus: yes, no, or decide after playing Stairfell? I suggest after.
2. Sizes: one 2-player and two 4-player maps. Is a 6-player one wanted instead of Razorback?
3. Are the names all right?
