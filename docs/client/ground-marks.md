# Ground marks: treads, tyre lines and footprints (2050)

2050 units mark the ground they cross. A tracked vehicle leaves two cleated bands, a wheeled one two thin lines, a walker blunt pads left and right of its line, a soldier small boot prints. The marks are a picture only: they are made from what the viewer's screen already draws, nothing reads them back, and the sim and its hashes never see them. Zero Hour's own tread marks (`trackLayer.ts`, [look-b.md](look-b.md)) are a separate system and are unchanged.

| Piece | Source |
|---|---|
| Rules, numbers, wear, the pool | `packages/client/src/render/groundMarks.ts` |
| What a model stands on, measured from its art | `apps/game/src/render/footing.ts` |
| Following the units, the shader, the one mesh | `apps/game/src/render/groundMarks.ts` |
| Ground type and light at a point (`lookLink.ground`) | `apps/game/src/render/mapLayer.ts` `surfaces` |
| Feeding | `units.ts`, one `follow` per drawn unit beside the wheel dust, one `update` at the end of the frame |

## What each unit leaves

`footingOf` reads the model once per unit type, so a rebuilt model leaves its own marks with nothing to keep in step: belts from `TREADSL*`/`TREADSR*`, tyres from `TIRE_*`, a stride from the walk clip's gait and the soles of its `LEG_*` nodes. Art with none of these (a hover hull) leaves nothing, and neither does a unit in the air, inside a transport, dead or in tow. A vehicle that jumps a crest leaves a gap while it is off the ground.

| Kind | Life, seconds | Why |
|---|---|---|
| Belt | 24 | the heaviest mark, it still shows where a push came from |
| Walker pad | 20 | |
| Tyre | 17 | |
| Boot | 12 | shows where a squad is heading, no more |

A mark is at full strength for the first half of its life, then fades and breaks up in patches. The clock is game time: a pause holds the marks, and game speed scales them. Soldiers' prints are drawn over boot size, because at true size they are specks from the height the game is played at. On grass they are 1.6 times larger again: a boot treads the blades flat round it, and a bare sole there is lost.

## Which ground takes them

| Ground | Mark |
|---|---|
| Sand, dirt, clay, grass, snow | in full, each with its own pressed colour (dark sand, dark earth, torn soil, blue-grey snow) |
| Gravel, rock, ice, cliff, gravel roads | 70% |
| Asphalt, cobbles, paving | belts at 30%, a scuff; no tyre lines and no prints |
| Water, bridge decks, off the map | none |

Paving keeps clean because hard ground does not print, and because a road has to stay easy to read from the top of the zoom range. The colour is multiplied by the terrain's own baked light, so marks darken with the ground on a shaded slope or a dark map.

## An army does not scribble

`Wear` keeps how worn each 8-unit spot is. Every further mark there starts fainter, and the spot recovers in about 12 seconds, so a column leaves one worn path instead of a stack of black lines.

## Fairness

- An enemy's mark shows only while the viewer sees both of its ends now. It is checked when the mark is laid and again each time the sight grid changes (`shroudRev`). On the 2050 open map that hides them under an enemy base shield, and in a game with the fog of war it hides them in the fog.
- A unit the viewer was not shown for a frame starts a new trail, so no line joins the two places it was seen at.
- A stealthed, detected, masked or obscured unit leaves none, on its owner's screen too: a trail there would look like one the enemy can follow.
- A decoy or a disguised unit leaves the marks of what it is drawn as, for everyone. A decoy tank without tracks would give itself away.

## Cost

One mesh, one draw call, no texture. The pool is fixed at 24,000 marks (about 5 MB). A mark is uploaded once, when it is laid; age, fade and pattern are the shader's work. When the pool is full the oldest marks go first, faded out over the last tenth of the ring, so a very large battle gets shorter trails and never a longer frame. Off on Low detail: nothing is recorded and the mesh is not drawn.

`__game.app.units.groundMarks.hidden = true` hides the marks without forgetting them, for before and after pictures of one frame; `counters()` gives the marks alive and shown.

## Tests

`packages/client/tests/render/groundMarks.test.ts` (rules, wear, pool) and `apps/game/tests/groundMarks.test.ts` (through `UnitLayer.sync`: widths, strides, who leaves none, enemy sight, disguise, roads and water, pause, Low detail).
