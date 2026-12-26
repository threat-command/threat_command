# Component: vision (`docs/components/vision.md`)

**Owner:** WP-D · **Status:** ported (no shroud generators, no vision spying, no `m_shroudOn` switch) · **Phase:** tick step 4b (`services.vision.step()`), plus a look at creation
**Zero Hour code:** `PartitionManager.cpp:1272-1392` (cell looker counts and shroud status), `:1614-1700` (an object's shrouded status), `:3969-4070` (reveal, undo queue), `Common/DiscreteCircle.cpp`, `Object.cpp:4789-5060` (look, unlook), `:5152-5175` (clearing range) · **Plan:** `docs/plans/milestone-6.md` sections 3.5, 6.3, 7.4 · **Shroud grid format:** `shroud.md`

## What it does

Fog of war. Every player has, for every partition cell (stock 40 units), a looker count and an "explored" bit. An object looks with its `ShroudClearingRange` for its owner and its allies; a cell with lookers is **clear**, an explored cell nobody looks at is **fogged**, a cell never looked at is **shrouded**.
An object is **visible** to a player when any cell of its footprint is clear. A **structure** (or supply source) the player saw and can no longer see is **fogged**: the player keeps a ghost of how it last stood. Anything else out of sight is **hidden**.
`VisionService` is the one place the sim, the AI and the snapshot encoder ask "can this player see that".

## Configuration

`GameData.vision` (ticks, from `GlobalData.ini`): `unlookPersistTicks` (stock 5,000 ms = 150), `fogAlpha`, `shroudAlpha`, `shroudColor` (display only). `GameData.partitionCellSize` (stock 40).
Per template: `shroudClearRange` (`ShroudClearingRange`; absent in the INI means `VisionRange`, which the importer writes and the content compiler also falls back to for hand-built content), `revealToAllRange` (`ShroudRevealToAllRange`; the importer writes -1 for "none", only values above 0 count), and the kinds `structure`, `supplySource`, `revealToAll`.

## State

Hashed (`writeHash`, in this order): `cellsX`, `cellsY`, `cellSize` (u32); for each real player 1..n-1 the permanent-reveal flag (u8), the looker counts (u16 per cell, little endian) and the explored bytes (u8 per cell); the pending unlooks (count, then per entry `due` u32 and its look); the objects that currently look (count, ascending id, then per object the id and its two looks). A look is `cx`, `cy` (i32, -1 when empty), `r` (u32 cells, 0 = none), `mask` (u32 players).
Not hashed (presentation, plan 9): the per-viewer ghost tables and the "seen" memory of structures, both rebuilt deterministically from the hashed state and the objects.

## Behaviour

- **V1 The circle.** A look of range `R` covers EA's `DiscreteCircle` of radius `max(1, ceil(R / cellSize))` cells around the object's cell (`floor((pos - extent.lo) / cellSize)`), clamped to the map. The scan lines are EA's Bresenham variant, including its quirks (radius 1 is a vertical bar of 3 cells). Vectors: `tests/vectors/vision.json`.
- **V2 Who looks for whom.** The owner and every player the owner is allied with (`relationship = allies`); a `revealToAll` kind looks for everyone. The neutral player (0) neither looks nor is looked for.
- **V3 Reveal to all.** A template with `revealToAllRange > 0` also looks, for every player that is not an ally of the owner, with that range, unless the object is under construction or **stealthed and undetected and not disguised**.
- **V4 Under construction.** An object under construction looks only with its geometry's bounding circle radius (`Object.cpp:5152`), so a site sees itself.
- **V5 Who does not look.** A dying or destroyed object, and an object inside a container (`containedBy` set; garrison containers are inert in M6, so no exceptions).
- **V6 Looking is immediate, un-looking is not.** `onObjectCreated` (called by `World.create`) draws the look at once. Step 4b compares every object's wanted look with its current one (cell, radius, mask, reveal-to-all); when they differ the old look is queued for undoing and the new one is drawn. An object that vanished from the world or died queues its look likewise. A queued look is undone on the tick `queued + unlookPersistTicks + 1`: ground an object left is **clear through the 150th tick after** and fogged on the 151st. (EA: `m_data < now`, `PartitionManager.cpp:4003`.)
- **V7 Cell status.** `lookers > 0` clear; else `explored` fogged; else shrouded. No shroud generators, so a cell never returns to shrouded. `cell(player, cx, cy)` outside the grid is shrouded; the neutral player sees everything clear.
- **V8 Sight of an object** (`sightOf(player, o)`):
  1. the player's own objects and its allies' are `visible`; so is anything for the neutral viewer;
  2. an object in a container is `visible` only when the container is;
  3. a stealthed, undetected, undisguised object is `hidden` (it is "not there" for non-allies);
  4. otherwise by footprint: the cells the object's geometry touches (a circle for spheres and cylinders, the rotated rectangle for boxes; the centre cell when the footprint touches none). Any clear cell: `visible`. No clear cell, at least one explored, the object has a ghost (structure or supply source) and the viewer saw it: `fogged`. Else `hidden`.
- **V9 Ghosts.** Each step, for every structure and supply source and every non-allied player: visible sets the viewer's memory ("seen", no ghost); the step it goes from visible to fogged records a ghost from the object as it is now (template, owner, position, yaw, health fraction (at least 0.05), construction percent) and the footprint cells; a structure never seen has none. A ghost stays while the structure stands, is destroyed or is removed: it ends when a footprint cell is clear again (the viewer sees what is there now) or when the object is shrouded again. `ghosts(player)` lists them in ascending id, a fresh array.
- **V10 Reveal.** `revealAll(player, false)` explores every cell (EA `revealMapForPlayer`: add a looker and remove it; cells end fogged). `revealAll(player, true)` is permanent: every cell counts as clear for that player for good (EA `revealMapForPlayerPermanently`; the victory service uses it, and the `debug.reveal` command). It does not touch the player's allies.
- **V11 Everything goes through the service.** The snapshot encoder takes `sightOf` and `ghosts`; the control bar's build legality takes `cell` (below); automatic targeting takes `isVisible` (below); a controller reads the same through the read-only world view.
- **V12 Build legality.** `isLegalToBuild` with the `shroud` flag (EA `SHROUD_REVEALED`, `BuildAssistant.cpp:925`) is the first check after the map edge: the cell at the position must be clear for the builder's owner; only for human players (EA's AI passes no such flag).
- **V13 Targeting.** `canAutoTarget` (combat) drops candidates the seeker's owner cannot see, for human owners only (`AIUpdate.cpp:4634` sets `AI::UNFOGGED` for human players). Computer players ignore the shroud, as in EA.

## Open map and base shield (2050)

Spec for `docs/plans/base-shield.md`, packages S1 and D1. Code: `vision/index.ts` (the modes and the shield cover), `vision/baseShield.ts` (the two components), `core/world.ts` (the command gate), `combat/targeting.ts`, `snapshot/encode.ts`, `ui/events.ts`. Tests: `tests/vision/baseShield.test.ts`; scenarios `u2050-open/*` (run on the open ruleset variant, `docs/plans/base-shield.md` "Running the open map").

- **Mode.** `gameData.vision.mode` is `"open"` (the 2050 ruleset once the open map is switched on) or absent (`"shroud"`, the fog of war exactly as above). Zero Hour's data never states it, so its hashes do not move. In open mode every cell of every viewer is explored and nothing is shrouded or fogged, no ghosts are kept, and the state hash gains the shield cover.
- **Hole scale.** `gameData.vision.holeScale` multiplies every look range in open mode (2050: 2.5). A hole is the circle a viewer's own looks clear in a shield; it lingers `unlookPersistTicks` (150) after the looker leaves, like any look.
- **Strike hole scale.** `gameData.vision.strikeHoleScale` (2050: 1.25) multiplies the radius of a declared superweapon strike (`strikeSight` on the Nanite Cloud swarm and the Contagion seed, `bore` on the Fusion Silo) for the hole it opens in an enemy shield; the hole lingers `unlookPersistTicks` after the strike. Absent: `holeScale`. `docs/plans/base-shield-strike-hole.md`.
- **Shield.** `upgrade.baseShield` (config: the upgrade-mux fields plus `radius`, 400 for every faction) on each main building (Command Hub, Command Bunker, Hideout, Core). It is on while the upgrade has completed on the object and the object stands (not dying, destroyed, sold or under construction). A change of owner takes the object upgrade off, so a capture loses the shield for both sides. Low power, disable, hack and EMP do not touch it. The upgrade is "Base Stealth", $1,000, 20 s, bought once per building.
- **Cell state.** For a viewer a cell is obscured when an enemy's unbroken shield covers it and none of the viewer's looks is on it. `grid()` and `cell()` read an obscured cell as `fogged`; `shields()` lists the standing shields (`id, owner, cx, cy, r, broken` = a bitmask of the viewers a breaker has cleared it for).
- **Sight.** `ObjectSight` gains `'obscured'`: friend, container, stealthed (hidden) first, then visible if any footprint cell is clear, else obscured (off the grid: visible). Stealth is untouched: an undetected stealthed unit is hidden inside and outside a shield.
- **Breakers.** `shieldBreaker` (config `scope`) on a living object, not under construction or inside a container: `area` clears every enemy shield whose circle overlaps its own look circle (integer cell distance), `all` clears every enemy shield. For its owner and allies. Satellite Scan's eye is `area`, Signals Intercept's relay is `all`.
- **Commands.** In open mode a command that names an obscured object is refused with `commandRejected` reason `targetNotVisible` (attackObject, enter, enterAndCollide, fireWeapon, specialPower, specialPowerShortcut, combatDrop; computer players too; debug commands exempt). Orders on a place and orders already running are not gated, so an attack-move into a shield works and the units engage once a hole opens round them.
- **Targeting.** `canAutoTarget` applies the vision test to every seeker in open mode.
- **Snapshot.** An obscured object is sent with `sight` 2 (`SNAPSHOT_SIGHT_OBSCURED`): template (or disguise), owner, position, yaw, construction and model conditions; health is a fixed 1, and no turrets, veterancy, flags, garrison, heat or idle.
- **Events.** To a viewer an obscured subject's `weaponFired`, `projectileLaunched`, `objectDied`, `objectDestroyed`, `aflame`, `extinguished` and `decoyLaunched` are told (a blurred fight is seen and heard); a `weaponDetonated` in an obscured cell is told. Damage figures and everything else about an obscured object are not.
- **Client (C1, C2).** The worker sends the standing shields with each tick on an open map only; the shroud pass frosts the obscured cells (no outline is drawn round a shield on the ground), obscured rows are never pickable, and the minimap tints them and shows dots (`docs/plans/base-shield.md` "C1 and C2 as built").
- **Vectors (hand-written, `baseShield.test.ts`).** Radius 400 is 10 cells round the building's cell; a hole is ceil(2.5 x sight / 40) cells (Longbow 180: 12 cells); Base Stealth completes 600 ticks after the order and costs 1000; a hole closes 150 ticks after its looker is gone.

## Events

`eventsForViewer(world, viewer, events, {includeAi, known})` (`ui/events.ts`) is the event stream's counterpart of the snapshot filter: an event about one object is told when the viewer owns it or sees it now (or, for an object already gone, when its id is in `known`, the ids of the viewer's last snapshot); a player's money, power, radar, rank and refusals only to that player; `playerDefeated` and `gameOver` to everyone; the `ai*` and diagnostic events only with `includeAi`; scenery cleared for a new structure only where the viewer sees the ground. Tests `tests/ui/events.test.ts`, `apps/game/tests/protocolV3.test.ts`.

A power's launch (`specialPowerFired`, and the `oclRequested` of the list it runs) goes to every player, except the launch of a power that makes decoys (Ghost Army, the Mirage's Project): that names the spot the decoys stand on, so only the caster and its allies are told, and an enemy sees no marker and hears no launch sound (`DECOY_POWERS`, test `tests/ui/decoyLaunch.test.ts`).

## Stealth hook

Milestone 6b WP-B ported the real modules: `stealth` (docs/components/stealth.md), `stealthDetector` (docs/components/stealth-detector.md) and `dynamicShroudClearingRange` (docs/components/dynamic-shroud-range.md). Visibility still reads the statuses: `stealthed` without `detected` hides an object from non-allies (V3, V8.3). Per-object sight modifiers live in `vision/lookRange.ts`: `visionRangeOf` / `shroudRangeOf` (a battle plan's scalar, a dynamic-range override) and the spied mask (`setVisionSpied`): players that look through an object's eyes (spy vision) join its allies in `mask`. All of it is per-object state outside the template, so objects that never use it cost nothing.

## Interactions

Reads `world.objects()`, `players`, `relationship`, object `status`, `containedBy`, `geometry`, `constructionPercent`, `slots.body` (ghost health). Writes nothing in the world. Emits no events. Called by: `World.create` (`onObjectCreated`), tick step 4b (`step`), `snapshot/encode.ts` (`sightOf`, `ghosts`, `grid`), `construction/placement.ts` (`cell`), `combat/targeting.ts` (`isVisible`), `victory` (`revealAll`), the `debug.reveal` handler.

## Vectors

`packages/sim/tests/vectors/vision.json` (independent Python port of `DiscreteCircle`: radius 1 to 6, cell counts 3, 21, 37, 65, 97, 129; and the range to radius table). Tests: `tests/vision/circle.test.ts`, `vision.test.ts` (per rule above), `snapshot.test.ts` (what the encoder sends), `targeting.test.ts`; scenarios `synthetic/m6-d-shroud`, `zh/m6-d-shroud`.
Mutations (all shown failing): M25 unlook applied at once (no persistence) fails `moves with the object ...` and both `m6-d-shroud` scenarios; M26 allies do not share fails `share what they see` ; the viewer filter mutation M28 fails `sends the viewer its own objects ... never the ids of the ones it does not`.
