# Looks of the army and base powers (2050 game)

What Blackout, the six capstones, the hacks, Recall, Conscription, Overclock, Lean Draw, Stand Fast and Hardline look like, and who is shown them. The powers aimed at a place on the ground (target markers, strikes, fields) are in `superweapon-tells.md`.

Source: `packages/client/src/fx/{powerLook,powerMarks}.ts` (pure: what is lit, dark or marked at a tick), `apps/game/src/render/fx/{powerLayer,powerSkin,powerMarkRenderer}.ts` (Babylon), hooks in `app.ts` (`advancePowers`, `onEvent`), `render/units.ts` (`applyPower`, `dressStructure`), `render/skin.ts` (`dress`); the sim's running-power rows in `packages/sim/src/power/runs.ts` (sent by `snapshot/encode.ts`). Tests: `packages/client/tests/fx/armyPowers.test.ts`, `packages/client/tests/fx/seededRuns.test.ts`, `packages/sim/tests/snapshot/runningPowers.test.ts`, `packages/client/tests/ui/hackNote.test.ts`.

## One treatment

A unit or building under a power wears it in its own **skin**: a pattern lit on the model's own surface. The model, its size and its side's colour stay readable, and a hundred of them add no draw call. Round it there are at most a few **marks**, all in one instanced batch. Blackout adds a **night patch**: a mesh that lies on the ground round the victim's base.

The faction gives the material, the power gives the form. Argent is thin cyan hard light, Kiln is hot amber iron, Null is red and black in hard steps, the Fray is acid green.

A look is loud for its first half second to second and then settles to a level that can stand for the whole power. Everything is judged fully zoomed out.

| Power | Look | Seconds (from the rules) |
|---|---|---|
| Blackout | The launcher fires a red column. The victim's plants burst and go out, the middle one first, then the dark rolls outward over the ground with a blocky red edge; buildings go black as it reaches them. Power back: it lifts in under a second | 10, Grid 15 |
| Final Notice | The unit turns to a black and red monolith; a red clock on the ground runs down | 15 |
| Unbroken | Every vehicle wears iron plating with molten seams; sparks when one at its last health is hit | 20 |
| Foreclosure | Tape and a seal round each building without power; a red strike each second | 30 |
| Total Network | One cyan wave runs through the army on a shared beat; lines link near units | 30 |
| Total Mobilisation | An amber siren turns on each yard; rings when it presses out a unit | 45 |
| Rapid Print Surge | Red print lines climb the factory inside a rising frame | 20 |
| Hack, Mesh, Street, Wire | Noise on the building in the hacker's own form and colour, and a sign over it for what was hit: power, supply, production, defences, radar, cash | up to 15 |
| Cash hack | The same on the headquarters for 3 s, with money streaming up out of it | 3 (client) |
| Recall | A column of light and a ring where each unit left and where it lands | 1.4 (client) |
| Conscription | An amber muster flare and a ring round the building | 3 (client) |
| Overclock | Reactors run white-hot with heat rising, then stand dead | 30, then 15 dark |
| Lean Draw | One slow red breath through the army when it starts and one when it ends, nothing between | 60 |
| Stand Fast | A pane of light runs up each wall; then a bright lattice with lit edges. Each Canopy wears the lattice and its dome gets a bright ring at its foot, gone while the dome is down | 30 |
| Hardline | Each segment rises with a white-hot edge, then keeps a quieter lattice | the wall's life |

## Who sees what

Nothing is drawn for an object that is not in the viewer's own snapshot, or is there only as a ghost, is hidden in fog, dead, or inside something. On top of that:

| Power | Who | From |
|---|---|---|
| Capstones, Overclock, Conscription, Stand Fast | everyone who sees the units | `specialPowerFired` is public |
| Blackout | the dark: everyone who sees the victim's buildings. The launch column: only a viewer who sees the launcher. The dark starts at the victim's plants, so it never points at the launcher | `blackoutStarted`, `blackoutEnded` are public |
| Foreclosure | everyone who sees the building; it is marked only where the snapshot says it has no power | pose flag |
| Total Network links | drawn only between two units the viewer sees | poses |
| Hacks | the victim and the hacker only | `hackIncoming` and `hackEnded` go to those two |
| Cash hack sum | each of the two sees its own sum | `moneyChanged` is told to its own player |
| Recall | the owner's side sees both ends; an enemy only the ends it saw | `teleported`, snapshots |
| Lean Draw | the owner and its allies only: nothing about it is visible in play, so an enemy is not told | `powerShown` |
| Hardline | everyone who sees the wall | poses |

## What the client is told of a running power

A look starts from its launch event, and a timed power that is running is also in the snapshot. Each player block carries `runs` (`PlayerBlock.runs`, snapshot layout v13, `power/runs.ts`): one row per running power with its kind, the tick it is over, the tick its after-state is over (Overclock's plants), and the object a Final Notice is on. A client that was not told of the launch (a load, a late join, a look not yet on the screen when the launch came) begins the run from its row (`PowerRuns.seed`). The start is the end less the rules' length, so the look is at the age it would have had. A run the launch event already began is kept, not doubled.

A Blackout (snapshot layout v14) has one row per victim, with its launch tick (`from`) and the victim. A hack has its launch tick, its victim, its category and the hack power's id, which gives the noise. Both come from the hack ledger (`combat/hackLedger.ts`), whose record keeps the launch as view data: it is not hashed, so the world hash is the same as before. A record from a save made before the launch was kept has no launch, so it sends no row and its look is lost as it was before (its outage and end are unchanged).

Who is sent a row follows the events: a launch is public, so every timed power goes to everyone, with three exceptions. Lean Draw goes to its owner and allies only, as its look does (`powerShown`). A Final Notice goes to a viewer only while they see the object it is on, because its row ends when the object dies. A hack goes to its hacker and its victim only, as `hackIncoming` does. A Blackout is public (`blackoutStarted`).

Checked in a dev build with Chromium: on `u2050/powers/kiln/total-mobilisation`, the layer's runs are seeded from the snapshot and the yard reads the siren skin (kind 6). With the seeding switched off in the same frame, the yard has no skin and the yellow glow is gone.

Not covered, so their look is still lost when the launch is missed:
- **Conscription, Recall and the cash hack.** Their looks are a second or three with no state behind them. (A cash hack is not in the ledger: it is taken on its launch tick.)

## Drawing rules

- The skin is a material plugin (`PowerSkinPlugin`) attached **while the model is built**, with its define off. Attaching one to a material that was already drawn makes Babylon drop the mesh until the new program is compiled: buildings blink out. Turning the define on later keeps the old program until the new one is ready. Units of one kind share a material; which mesh wears a skin is decided per mesh.
- Babylon's shader processor splits lines at `;`, in comments too. Comments are stripped from the pattern code before it is compiled.
- Marks: one batch, 1024 at most, no allocation per frame. The quality setting thins sparks and links (`density`); it never removes the skin or the sign.
- `PowerLayer.enabled = false` turns all of it off, for a before picture or a cost measurement.
- Context loss: buffers and programs are rebuilt by the engine. Checked with Total Network on 110 units and with Blackout's dark: the same picture before and after a loss.

## Cost

Whole frame (CPU plus a GPU finish), median of 200 paused frames each way, blocks alternating, on a busy machine (load 35 to 60):

| Stage | Off | On |
|---|---|---|
| Total Network, 110 units, 212 marks, 2560 x 1297, full | 39.0 ms (CPU 20.9) | 41.3 ms (CPU 21.6) |
| The same at low quality, 1792 x 907 | 20.6 ms (CPU 15.1) | 21.4 ms (CPU 15.9) |
| Unbroken, 108 vehicles, 1792 x 907, no shadows | 37.0 ms (CPU 23.1) | 37.8 ms (CPU 23.9) |
| Blackout, night patch over a base, 1792 x 907 | 18.0 ms (CPU 12.9) | 17.6 ms (CPU 13.1) |

The layer's own work for a frame between ticks (`advance` and `render`) is at most 0.2 ms at the 95th percentile.
