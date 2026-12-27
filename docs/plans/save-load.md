# Saving and loading games

Oct 23, 2026 · design, stage 1 and stage 2 · format: `docs/formats/save.md` · decisions: `docs/decisions.md` "Save and load" (SL-D1 to SL-D13)

## 1. Summary

A saved game is a **replay**: how the game started (map, players, seed, start overlays), every command the sim applied, the world hash every 300 ticks, and the hash
at the save tick. Loading starts the same game and fast-forwards the sim in the worker, feeding the logged commands at their ticks with the AI controllers running,
checks each recorded hash as it passes, and stops at the save tick paused. The camera, selection, control groups, game speed and a thumbnail ride along.

This is exact by construction (the sim is deterministic, and the hashes prove each load), small (a 60-minute game is about 100 KB), and works today on every system the
sim has, with no change to any component. Its cost is load time, which grows with the length and size of the game: 10 s to 2.5 minutes for a 10-minute game in the
measurements below. **Stage 2 (section 10) adds a full-state checkpoint to every save**: a load by the same build restores it in well under a second (Tournament City at 60
minutes: 0.5 s in Node, against 272 s of replay), and the replay stays in the save as the oracle that proves the checkpoint and as the fallback for any other build.

## 2. Measurements: how long a fast-forward takes

`scripts/measure-replay.ts` runs the worker's own `SimHost` in Node (the same V8 as Chrome's worker) and steps it the way a load does (quiet: no snapshots, no UI
answers). Every slot is a Hard AI (the human slot under autopilot), so the game keeps moving without input. crichton (M-series Mac), Node 24, Oct 23 2026.

| Game | Map | Objects (10 / 60 min) | 10 min (18,000 ticks) | 30 min | 60 min (108,000 ticks) |
| --- | --- | --- | --- | --- | --- |
| 2050, 4 players | generated M, seed 4242 | 78 / 64 | 9.6 s | 22.0 s | 32.6 s |
| Zero Hour, 2 players | Tournament Desert | 98 / 90 | 11.9 s | 22.0 s | 34.6 s |
| Zero Hour, 4 players | Tournament City | 553 / 549 | 143.6 s | 216.7 s | 272.3 s |

Times are cumulative from tick 0, so the 60-minute column is the load time of a 60-minute save. The first ten minutes are the most expensive per tick (base building:
placement and path searches), 0.5 to 8 ms per tick; late game falls to 0.3 to 2.5 ms per tick. The Zero Hour 4-player city map is the worst case found: its 400-odd
civilian structures and props are sim objects.

In Chrome's worker (the stage 1 browser proof, a 2-player 2050 game with a small battle): 1,964 ticks replayed in 0.6 s and 3,752 ticks in 2.8 s, the whole load from the
click to a running game 6.4 s.

## 3. Format decision: replay now, full-state checkpoints next

| | Replay-based (chosen for stage 1) | Full state serialization |
| --- | --- | --- |
| Exactness | Exact: the same code and inputs give the same world, and every 300-tick hash proves it during the load | Exact only if every piece of state is written; a missed field diverges silently, and the hash covers only part of the state |
| Work | One protocol message pair and a replay loop in `SimHost`; no component changes | Every component's private state is in closures across 98 factory files (53,000 lines of sim): each needs a save and restore, plus controllers, AI states, path caches, the scheduler's wake ticks, pending events and the RNG streams |
| Risk | Load time grows with game length and size (section 2) | High: months of "loaded game behaves slightly differently" bugs, and every new component must remember to persist |
| Size | ~100 bytes per command; 60 min with four AIs is ~2,100 commands, about 100 to 250 KB | Proportional to the world: hundreds of KB to MB per save |
| Across builds | Loads on any build whose sim behaves the same for this game (the hashes say so); refuses cleanly when it does not | Breaks on any change to any component's state layout, needs a migration per change |
| Multiplayer | Is what lockstep multiplayer sends anyway (setup + command stream) | Needed later for join-in-progress, not for lockstep |

**Decision:** replay-based saves in stage 1, because they are exact and safe today. Full-state checkpoints are stage 2 (section 10), justified by the Tournament City
numbers: a 10-minute save of a 4-player Zero Hour city map takes 2.4 minutes to load. The replay stays the oracle in stage 2: a checkpoint is accepted only when the hash
of the world it restores equals the replay's hash at that tick, and continuing from it gives the same hashes as continuing the replay.

## 4. Correctness

- **Hash equality.** `World.hash()` and `World.controllersHash()` at the save tick are in the save; after the load the worker computes both and the load fails unless both
  match. Every 300th tick's world hash is checked on the way, so a build that plays the game differently fails at the first divergent checkpoint, not after the whole replay.
- **Continue equality.** Continuing N ticks after a load gives the same hashes as continuing the original game N ticks without saving (tests in
  `apps/game/tests/save/`).
- **AI controllers run during the load.** The log holds the AIs' commands (`source: 'ai'`), but a replay with the controllers off would leave each AI with no memory of its
  plan. The load runs the controllers, skips the logged `ai` commands (the controllers issue them again, identically, and the drain logs them again), and checks
  `controllersHash()` at the save tick.
- **Commands in flight.** A command sent in the last tick before the save is queued for the next tick and not yet in the log. The host keeps those (`pending`), the save
  carries them, and the load re-queues them so they apply on the tick after the save tick, as they would have.
- **Setup commands.** The guard orders `SimHost.init` issues for spawns are in the log; a load does not issue them again.
- **The player's live settings.** The retaliation option is a command and is in the log; after a load the client sends the current option again, as it does after a start.

## 5. Versioning

A save names everything a load depends on (`docs/formats/save.md`):

| Field | Checked when | On mismatch |
| --- | --- | --- |
| `schema` `gen.save/1` | before anything | refuse: "made by a newer build" or "not a save" |
| `game` (`zh`, `2050`, fixture) and the start path | before anything | refuse: this build cannot start that kind of game |
| `contentHash` (the compiled ruleset after start overlays, `SimContent.contentHash`) | in the worker, before the first tick | refuse: the ruleset, importer or start overlays (mods) changed. The player is told it was made with different mods or content, the mod that is on now, and to set the mods back (the save records only the hash, so not which mod it was made with) |
| map `logicHash` (where the start path has one: generated and library 2050 maps) | after the map is made, before the sim starts | refuse: the map changed |
| `build` (git sha) | recorded only | informational: a different build still loads when the hashes agree |
| `checkpoints` and `hash`, `controllersHash` | during and after the replay | refuse: "this build plays the game differently (diverged by tick T)" |

So a save migrates to any build that plays its game the same way, and refuses cleanly on one that does not. There is no field-by-field migration in stage 1: a
`gen.save/2` reader would be the place for one.

## 6. What a save holds

- **Sim:** start descriptor, seed, start overlays, command log, pending commands, checkpoints, tick, hashes, content hash.
- **Client:** camera pose, selection, control groups (1-9), game speed. The game always loads paused and resumes when the load screen closes.
- **Metadata:** title (editable), map name and id, game, players (side, AI difficulty, colour), game time, wall-clock date, `kind` (`manual`, `autosave`, `quicksave`),
  build id, a 320 x 180 JPEG thumbnail of the 3D view.
- **Not saved:** the player's options (sound, picture, controls) are the player's, not the game's, and are already kept by `settings.ts`.

## 7. Where saves live

`SaveLibrary` (`packages/client/src/save/library.ts`) over the same content store the map library uses (`openMapStore`: the library folder the player chose on Chromium,
OPFS elsewhere, memory in a window with no storage):

```
saves/library.json            gen.save-library/0: id -> metadata (fast listing without reading every save)
saves/<id>/save.json          the save
saves/<id>/thumb.jpg          its thumbnail
```

Writes take the store's `lock.json` like `MapLibrary`. Save, list, load, delete, rename; `.tcsave` export (one JSON file with the thumbnail inline) and import.

- **Autosave:** every 5 game-minutes while a game is live, three rotating slots (`autosave-1..3`, the oldest is overwritten).
- **Quicksave / quickload:** F5 / F9 (one `quicksave` slot). EA's Zero Hour has no quicksave key (`MetaEvent.cpp` has no save message; its F-keys are camera
  bookmarks, Ctrl+F1..F8 to set), so the common PC pair is used; F1 to F3 stay the debug overlays.

## 8. UI

- **Zero Hour (`.wnd` UI):** the quit menu's Save/Load button is enabled and opens EA's `PopupSaveLoad.wnd` (games list, Save, Load, Delete, Back, with its overwrite,
  description, load and delete confirmations). The main menu's Load (Solo Play) opens `SaveLoad.wnd` for loading. Where the install's skin has no such layout, the plain HTML
  save/load dialog stands in.
- **Zero Hour (HTML UI)** and the fixture games: the plain HTML dialog from the HUD bar's Saves button (the bar is hidden in a skirmish layout, so there it is F5 and F9).
- **2050:** a Save/Load screen in the shell's theme, from the Escape menu (Save game, Load game) and the main menu (Load game). Stage 3 (10.6): the list in groups (your
  saves, the autosave history, the test saves), a search, filter chips by group and four orders.
- Loading shows the game's own load screen; the 2050 bar says "Replaying the saved game" and moves with the replay.

## 9. Multiplayer readiness

Nothing here assumes one human: commands carry their player, the log and setup are what a lockstep peer would exchange, and the client state is per viewer. The local
player is still player 1 (`LOCAL_PLAYER`), as everywhere in the client.

## 10. Stages

**Stage 1 (this change):** replay saves, worker restore with hash checks, the save library with autosave and quicksave, export and import, both UIs, tests, browser proof.

**Stage 2: full-state checkpoints (done, see 10.1 to 10.5).**

**Stage 3:** save browser polish (sorting, search, per-game filters) and the designer's pass on the 2050 screen; a "save replay" on the score screen (the same file). See 10.6.

## 10.1 Stage 2: what a checkpoint is

The sim's state lives in closures across about 98 factory files, which is why stage 1 replays. Stage 2 serializes it without a per-component field list, so a field cannot be
forgotten by leaving it out of a list (decisions SL-D8 to SL-D10):

- **One generic codec** (`packages/sim/src/persist/codec.ts`) writes everything reachable from the world's roots by reflection: the kernel's own record (`core/world.ts` keeps its
  tick, ids, object table, controllers, previous events, per-world `World.persistent` records in one object), the command queue, the event buffer, the logic rng, the players,
  every object with its components and slots, the services (pathfinder, combat, partition, terrain, economy, OCL, build assistant, resources, vision, victory, powers) and the
  controllers. Shared references and cycles survive (each object is one node). Live objects, components, players, services, the world, registered constants and content are
  written as tokens, so a checkpoint never copies the ruleset or the map (`docs/formats/save.md` has the encoding).
- **State is made reachable.** A closure's changing values live in one record its holder publishes with `withState(holder, record)` (about 60 factories and services were moved,
  mechanically, by a codemod over the binding analysis); module tables keyed by world or object became `World.persistent` records and `SimObject.ext` fields; closure objects
  made while the game runs (AI behaviours) are made by `recipe`, which a load calls again; module constants that state points at are `persistConstant`; caches that cannot change
  results are `persistTransient` (emptied on a load). Classes are registered with `persistClasses`; the codec refuses an instance of any other.
- **A load rebuilds, then writes in** (`packages/sim/src/persist/checkpoint.ts`): the world is built from the same setup as the game was; each saved object is rebuilt by its
  factories and `onCreate` (an object an `onCreate` would make is detached and dropped); every saved node is matched to the rebuilt object it is (by place, else by search in a
  list: the same class, the same function sources, the same owners) and written into in place, so the closures keep holding their own records. Content, map, constants and the
  world are never written. The restored world's world and controller hashes must be the checkpoint's.
- **Pathfinding caches**: the grid (its obstacles change), zones, unit cells, layers, the queued and the in-progress search are state and are saved; the zone class tables and the
  squish flag per template are caches and are not. A search in progress keeps its attack acceptance as data (`AttackAccept`), not a closure.

## 10.2 Stage 2: why a forgotten field cannot pass

1. **The capture check** (`packages/sim/tests/persist/captures.test.ts`, scanner `captureScan.ts`) parses every sim source and synthetic-engine file and fails on: a captured
   `let` a closure changes; a captured container a closure fills or hands to a function; a captured instance, factory result or parameter with methods; a creation-time value a
   closure keeps (a tick or an rng draw, or a value computed from one); module state a function changes; a class not registered for checkpoints. Each finding names file, line and
   binding. A reviewed `// persist: <kind> - <why>` note (`transient`, `cache`, `derived`, `setup`, `immutable`, `shell`, `explicit`) accepts one; a stale note fails too. The test
   also proves each rule on a small source of its own. It found 486 candidates at the start of stage 2 and finds none now.
2. **The codec refuses** what a load could not restore, naming the path: an unregistered class, a symbol, a WeakMap, a reference to a removed object, a function the rebuilt
   world lacks or has with other code. A refused checkpoint falls back to the replay (the game still loads, slower, and the player is told).
3. **The conformance check** (SL-D11): `npm run scenario -- <dir> --checkpoint 4` (and `packages/sim/tests/persist/conformance.test.ts` in-process over every synthetic scenario)
   checkpoints at four ticks, sends the checkpoint through JSON, builds a second world from the same setup and restores it, requires both hashes and the whole state graph to
   agree, then runs both worlds 300 ticks with the scenario's commands requiring the same hashes every tick and the same graph at the end. A difference is named by path
   (`kernel.objects[0](#1).components[1](emp).$state.dieTick: 15 (original) vs missing (restored)`), or, when the graphs agree and the hash does not, by the hash part that differs.
   Results: synthetic 169 of 169, Zero Hour 185 of 185, 2050 3 of 3, native 1 of 1, map kit 1 of 1.
4. **Mutation proofs.** `--checkpoint-omit <type>.<field>` (and the conformance test's own mutation cases) leave one field of one component out: `body.active.health` fails at the
   restore with a hash difference naming `components[0](body.active).health`; the EMP pulse's unhashed `emp.$state.dieTick` fails the state check naming it. Putting the EMP's
   ticks back into closure constants fails the capture check (`emp.ts:55 dieTick (variant)`) and the conformance run (hash at tick 9, `emp.$state.fired`).

Recorded scenario hashes did not move: no hashed state was changed (all 185 Zero Hour, 169 synthetic and 3 2050 scenarios pass on their recorded hashes; the 2050 ones also with
`--replay`).

## 10.3 Stage 2: format, versioning and the fallback

`gen.save/2` (`docs/formats/save.md`): `sim.state` carries the checkpoint at the save tick as gzip + base64 JSON with the sim version and checkpoint format; every save has one
(manual, autosave, quicksave). The command log is left out of the checkpoint (the replay half has it; the load checks its length and hash). A load takes the latest checkpoint at
or before the save tick whose sim version and format are its own, restores it and replays only what follows (none, for a checkpoint at the save tick). The sim version is a hash
of the sim's sources, the pack schemas, the worker host and the end-screen tracker (`virtual:gen-sim-version`); a different version, a different format, unreadable data or
hashes that differ after the restore make the load replay the whole log and say why (`RestoreResult.via` / `fallback`, a line on screen). `gen.save/1` loads by replay.
The loader takes older checkpoints too, so periodic checkpoints for autosaves need only the save side; none are written yet (one keeps saves small).

## 10.4 Stage 2: measurements

`scripts/measure-saveload.ts` (the worker's `SimHost` in Node, crichton, Oct 23 2026), the same games as section 2. Save = the worker's checkpoint plus the page's packing; load =
unpack + world build + restore, through the same `init` and pump as the worker, checked to come back by the checkpoint with the save's hashes.

| Game | Mark | Replay load (stage 1) | Checkpoint load | Save | Checkpoint JSON / gzip / in the save |
| --- | --- | --- | --- | --- | --- |
| 2050, 4 players | 10 min | 9.6 s | 83 ms | 146 ms | 8.8 MB / 367 KB / 489 KB |
| | 30 min | 22.0 s | 66 ms | 131 ms | 8.8 MB / 388 KB / 518 KB |
| | 60 min | 32.6 s | 57 ms | 125 ms | 8.9 MB / 392 KB / 523 KB |
| Zero Hour Tournament City, 4 players | 10 min | 143.6 s | 515 ms | 550 ms | 32.4 MB / 1.5 MB / 2.0 MB |
| | 30 min | 216.7 s | 538 ms | 517 ms | 32.4 MB / 1.9 MB / 2.5 MB |
| | 60 min | 272.3 s | 511 ms | 495 ms | 32.5 MB / 1.9 MB / 2.6 MB |

After stage 3a (section 10.6, decisions SL-D14 and SL-D15; hoth, Dec 17 2026), the same games, "in the save" = the checkpoint in the document, "save file" = the stored `save.json` (checkpoint, command log and hash list; gzip):

| Game | Mark | Checkpoint JSON / gzip / in the save | Save file plain / gzip | Load |
| --- | --- | --- | --- | --- |
| 2050, 4 players | 10 min | 11.7 MB / 461 KB / 615 KB | 764 KB / 445 KB | 207 ms |
| | 30 min | 12.4 MB / 478 KB / 637 KB | 2,085 KB / 526 KB | 265 ms |
| | 60 min | 12.4 MB / 476 KB / 635 KB | 6,853 KB / 719 KB | 312 ms |
| Zero Hour Tournament City | 10 min | 28.3 MB / 773 KB / 1,031 KB | 1,143 KB / 710 KB | 739 ms |
| | 30 min | 27.4 MB / 720 KB / 960 KB | 1,164 KB / 664 KB | 665 ms |
| | 60 min | 26.9 MB / 605 KB / 806 KB | 1,049 KB / 550 KB | 595 ms |

Tournament City, checkpoint in the save: 2,192 / 2,182 / 2,223 KB before, 1,031 / 960 / 806 KB after (-53 / -56 / -64%); whole save file 2,303 / 2,386 / 2,466 KB before, 710 / 664 / 550 KB after. All loads by checkpoint with equal hashes.

A Tournament City load is about 50 ms unpacking, 260 ms building the world and 200 ms restoring. The world build was 1.5 s until stage 2 found that the pathfinding grid's
water test checked every water polygon for four corners of every cell; a bounding box per water area gives the same answers in a twentieth of the time (`map/terrain.ts`), which
also shortens every new game's start. Most of the checkpoint JSON is typed arrays (the pathfinding grid, the shroud), which compress about 20 to 1.

In the browser (QA server, Agent Brave): a 2050 battle quicksaved at tick 6252 (hash 0130fc18, controllers c10924cf), page reloaded, F9: the worker restored in 35 ms, 0.9 s from
the key to the running game, same tick and hashes, the fight went on, and two loads gave the same hash 378 ticks later (5f23e1f1 at 6630). Zero Hour Tournament City (two Hard AIs,
585 objects) quicksaved mid-fight at tick 12319 (hash 52150a83), page reloaded, F9: restored in 282 ms, 3.4 s from the key to the running game (most of it the page rebuilding
the city's scene), same hashes, and the continued game hashed as the original did at 12750 (fffb701f) and 13020 (3eba14c1). Fast-forwarding that game to tick 12000 took 82 s.

## 10.5 Acceptance criteria (stage 2)

1. Every scenario folder passes the conformance check at four ticks per scenario (restore hashes, whole state, 300-tick continuation): met (section 10.2).
2. A field left out of a checkpoint fails the check, naming the component and field: met (mutation proofs).
3. A save of the same build loads by its checkpoint, at the save tick with the save's hashes, and continues as the original; a save of another build, another format, or a
   checkpoint that does not restore to the save's hashes, loads by replay and says why (`apps/game/tests/save/checkpoint.test.ts`): met.
4. Tournament City at 10, 30 and 60 minutes loads in under about 2 seconds: 0.5 s in Node, 3.4 s from the key in the browser (the page's own scene rebuild included).
5. F5 / F9, autosave and the save screens keep working; the 2050 load screen says "Restoring the saved game" while a checkpoint is restored.

## 10.6 Stage 3a: smaller checkpoints (design)

Dec 17, 2026 · built (measurements in 10.4) · autosave history: `AUTOSAVE_SLOTS` is 5, chosen from the measured cost (a Tournament City 60-minute save file is about 0.55 MB, so five per game is about 2.8 MB; ids `<game>-autosave-n` unchanged, rotation still empty slot first, then oldest; decision SL-D15). Designed and measured on hoth with `scripts/measure-saveload.ts` (before) and throwaway prototypes over dumped checkpoints (after); the same games as 10.4.

**Where the bytes go.** The A\* searcher's scratch arrays (`services.pathfinder.$state1.searcher`) are most of every checkpoint after gzip. They are stamped per search
(`stamp === gen`) or per slice (`scanStamp === slice`), so every cell left over from an earlier search holds dead values: high-entropy numbers no code reads again.
Tournament City at 10 minutes (577 objects, 377k path cells):

| Part | JSON | gzip | Note |
| --- | --- | --- | --- |
| Whole checkpoint | 32.9 MB | 1,644 KB | 2,192 KB in the save (base64) |
| Typed arrays (1,767) | 27.4 MB (81%) | 994 KB | as base64 inside the JSON |
| of which A\* `parent`, `cost`, `total`, `seqOf`, `stamp` | 9.8 MB | 540 KB | dead outside the current search: 1 of 377k cells live at this mark, 5,062 at 30 min |
| of which A\* `scanStamp`, `lineStamp` (+ bits) | 4.7 MB | ~70 KB | dead between ticks by construction (reset every `run` slice) |
| of which grid, zones, unit cells | 12 MB | ~60 KB | real state, compresses 100:1 already |
| Objects, components, services, controllers (non-array) | 6.3 MB | 641 KB | spread wide: components 75 KB, partition cells 54 KB, obstacle cells 29 KB, no single lever |

2050 (4 players, 144k cells) has the same shape: arrays 78% of 13.8 MB JSON, the A\* scratch about 370 of 992 KB gzip. The 2050 checkpoint has grown since 10.4: 1,323 / 1,375 /
1,373 KB in the save at 10 / 30 / 60 min, not 489 to 523 KB. Hypotheses checked: base64 inside gzip costs 30 to 40% on the arrays (gzip of base64 vs gzip of raw bytes), but
once the dead scratch is gone that is 5 to 9% of the checkpoint; the outer base64 adds 33%.

**Decision: make the searcher's state canonical in the sim, not in the codec** (piece 1), then **gzip the stored save file** (piece 2).

| Mark | Checkpoint in the save: before | After piece 1 | Whole save file before | After 1 + 2 (gzip file) |
| --- | --- | --- | --- | --- |
| TC 10 min | 2,192 KB | 1,039 KB (-53%) | 2,303 KB | 711 KB (-69%) |
| TC 30 min | 2,182 KB | 947 KB (-57%) | 2,386 KB | 650 KB (-73%) |
| TC 60 min | 2,223 KB | 810 KB (-64%) | 2,466 KB | 549 KB (-78%) |
| 2050 10 min | 1,323 KB | 614 KB (-54%) | 1,472 KB | 445 KB (-70%) |
| 2050 60 min | 1,373 KB | 634 KB (-54%) | 7,590 KB | 719 KB (-91%) |

("Whole save file" = the checkpoint plus the command log and hash list, without `start` and `meta`; a 2050 save also carries about 0.3 MB of map source. the 2050 60-minute log alone is 63,857 AI commands, 6.2 MB of JSON, which gzips about 15:1.)
Pack time falls with the bytes (TC: about 400 to 170 ms in `CompressionStream`); load time is unchanged or a little shorter.

**Piece 1: canonical A\* scratch** (`packages/sim/src/path/astar.ts`; no format change).
- The searcher keeps a list of the cells the current search touched (bounded by the cell cap, growable). `begin()` first zeroes every per-cell array (`stamp`, `state`, `parent`,
  `cost`, `total`, `seqOf`, `allyBlocked`) at the previous search's cells and zeroes those list entries, then starts the new one. Every per-cell write in the file follows `touch()`
  (checked: lines 429-748), so after `begin()` only the current search's cells are nonzero, which are exactly the live ones. Equivalent by construction: those cells fail
  `stamp === gen` after `gen++` anyway.
- `scanStamp`, `scanBits`, `lineStamp`, `lineBlocked` become `persistTransient` (the existing mechanism for caches that cannot change results). The reset must allocate zeroed arrays
  of `stamp.length`, not the shell's size: a bridge layer grows the grid (`ensureCapacity`), and `ensureCapacity` only checks `stamp`.
- Why not mask in the codec instead (a per-class hook that writes only live cells): same bytes, but the encoded graph would stop being the state, and the conformance graph
  compare would compare two masked graphs, so a wrong mask could hide. Here the state itself is small, and the codec, the graph compare and the stage-2 guards are unchanged.

**Piece 2: the stored save is gzip** (`packages/client/src/save/library.ts`, `pack.ts`). `saves/<id>/save.json` and the `.tcsave` export are written as gzip of the same
`gen.save/2` JSON (the document, `sim.state.encoding` and `parseSave` do not change); reading sniffs the gzip magic (`1f 8b`) and takes plain JSON as before. `library.json` stays
plain. Lands on its own, before or after piece 1.

**Format, versions, back-compat.** No schema bump: the document is still `gen.save/2`, `CHECKPOINT_FORMAT` stays 1 (the codec's tags and root shape do not change). `gen.save/1`
loads by replay, as now. A `gen.save/2` from an earlier build loads by replay with the existing "made by another build" line: `astar.ts` is in the sim version hash, so its checkpoint is
refused by version before it is read (the contract for any sim change; nothing to migrate, and a checkpoint missing the four transient arrays never reaches a build that would
read it). Saves of this build restore by checkpoint. Plain-JSON `save.json` and `.tcsave` files keep loading (piece 2). Assumption: an older build cannot read a gzip save;
dev and prod have separate stores, so that only bites a downgrade.

**Files.** Piece 1: `packages/sim/src/path/astar.ts`; `packages/sim/tests/path/astar.test.ts`; `packages/sim/tests/persist/conformance.test.ts` (plus a synthetic scenario only if
none is checkpointed mid-search); docs 10.4, `docs/formats/save.md` sizes, decisions SL-D14. Piece 2: `packages/client/src/save/library.ts`, `pack.ts`,
`packages/client/tests/save/library.test.ts`, `apps/game/tests/save/` (an old plain save loads), `docs/formats/save.md` library layout and export, decisions SL-D15.

**Proof (risky tier: user save data).**
1. Recorded scenario hashes do not move: all Zero Hour, synthetic and 2050 scenarios pass (the clear must not change a result); `tests/path/hashNeutral.test.ts` passes.
2. Conformance: `conformance.test.ts` over every synthetic scenario and `npm run scenario -- <dir> --checkpoint 4` over Zero Hour and 2050 pass, and at least one in-process
   checkpoint is taken while a search is mid-run (asserted, not assumed; add a synthetic scenario with a budget-limited long path if none is).
3. Mutation proofs: the existing `body.active.health` and `emp.dieTick` omissions still fail naming the field; a new omission of `AStar.parent` at the mid-search checkpoint fails
   naming `services.pathfinder.$state1.searcher.parent`; skipping one cell in the clear fails the compactness test (after a finished search and a new `begin()`, the nonzero cells
   of the seven arrays are exactly the new search's).
4. `scripts/measure-saveload.ts` at 10 / 30 / 60 min: TC and 2050 within about 10% of the "after piece 1" column, loads by checkpoint with equal hashes; `scripts/measure-replay.ts`
   TC 10 min no more than about 3% slower (the clear is on the path-search hot path).
5. Piece 2: a library round trip writes gzip and reads it back; a plain-JSON `save.json` and a plain `.tcsave` from before still load; the browser F5 / reload / F9 walk of 10.4 on
   Tournament City still restores by checkpoint with the same hashes.

Not chosen: a binary side table for typed arrays with byte shuffle (`CHECKPOINT_FORMAT` 2, a binary worker-page message): 5 to 9% after piece 1, for a new protocol and parser.
A diff against the freshly rebuilt world: the arrays that mattered are zeros in a fresh world, so it saves what piece 1 saves, at a second world build per save (0.3 to 0.5 s TC)
or a kept 20 MB copy. Dropping repeated content-like fields (`otherDefs`, `normalDefs`, locomotor sets: 750 KB raw but 4 to 8 KB gzip each). Stronger compression:
`CompressionStream` has no level and no brotli everywhere, and the packages take no compression dependency.

## 10.7 Stage 3: the save browser and Save replay

- **Groups, not games.** Every list is already one game's (`SaveService.list` takes the page's game), so the "per-game filter" is a filter by kind of save
  (`apps/game/src/save/arrange.ts`): *Your saves* (manual saves, the quicksave, the graphics recovery save), *Autosaves* (the `<game>-autosave-<n>` slots, newest first,
  the newest tagged Latest, the note reading `AUTOSAVE_SLOTS` and `AUTOSAVE_EVERY_TICKS`, so a different N needs no UI change) and *Test saves* (`test:` ids, load only). A
  chip is shown for each group that has saves, with what the search leaves in it; one group or none hides the chips.
- **Search and order.** The search matches every word against the name, the map and the sides' faction names, ignoring case and accents. Orders: newest, oldest, name
  (numbers in order, so 5:00 before 10:03) and game time. Each visit starts on the whole list; the order is kept. The plain dialog has the same search and order (a native
  select), no filter.
- **Save replay is the replay file, not a save.** The score screen's Save replay downloads the match's `gen.replay/0` record, the same record the replay library keeps, as a
  `.tcreplay` file; Replays > Open file plays it back. The file is not imported into the library: `ReplayLibrary.write` does nothing for an id it still lists (a rotated-out
  match keeps its summary row), so importing that match would be dropped, and a file from another computer would join this profile's history. Like a library recording, the file plays only on the same simulation version. Save replay is offered once the match is
  recorded (it ends); a player out of a match the AIs play on is told it will be offered with the final scores.

## 11. Acceptance criteria (stage 1)

1. Loading a save gives `World.hash()` and `World.controllersHash()` equal to those at the save tick (test fails when either check is removed).
2. Continuing 300 ticks after a load gives the same per-tick hashes as continuing without the save, including a command in flight at the save.
3. A save whose content hash, schema or a checkpoint does not match refuses with a reason naming what differs.
4. Autosave writes every 5 game-minutes and keeps exactly 3 (5 since stage 3a, SL-D15); quicksave overwrites one slot.
5. In the browser: save mid-battle, reload the page, load: same tick, units and hash, and the game continues.
