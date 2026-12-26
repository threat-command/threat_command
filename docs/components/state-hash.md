# Component: state hash (`docs/components/state-hash.md`)

**Owner:** WP-A · **Status:** ported · **Phase:** kernel (not a component)
**Zero Hour module:** the frame CRC (`GameLogic.cpp`, `xferCRC`); the format is ours (decision D5) · **Plan:** `docs/plans/milestone-4.md` section 5.5, 5.9

## What it does

A 32-bit FNV-1a hash over a canonical little-endian byte stream of the whole mutable state. Two runs with the same
content, seed and command log have the same hash after every tick, in Node and in a browser worker; a changed hash names the
first tick at which two runs diverged. The scenario runner samples it every N ticks; recorded values are golden data.

## Hash function

FNV-1a 32: `h = 0x811c9dc5`; for each byte `h = (h ^ byte) * 0x01000193 mod 2^32`. Known answers: `""` is `0x811c9dc5`, `"a"` is
`0xe40c292c`, `"foobar"` is `0xbf9cf968` (tested).

## Byte stream (in order)

Integers are `u32` little endian; floats are the 8 IEEE-754 bytes little endian (`-0` differs from `0`); strings are `u32` length
in UTF-16 units followed by `u16` units; booleans one byte.

1. `tick` (u32).
2. RNG state: the four words s0..s3 (u32 each).
3. `player count` (u32); per player in index order: `index` (u32), `type` (u8, 1 for `computer`), `money`, `energyProduction`,
   `energyConsumption` (f64 each), `brownOut` (bool), `radarCount`, `radarDisableProofCount` (u32), `radarDisabled` (bool),
   the `upgrades`, `upgradesInProduction` and `sciences` sets (each: count u32, then the ids **sorted**, strings),
   `rankLevel` (u32), `skillPoints` (f64), `sciencePurchasePoints` (u32), `skillPointsModifier` (f64), `kills`, `losses` (u32 each).
   (Milestone 5 widened this from the M4 block of money, produced, consumed, upgrades, kills, losses; decision M5-D9.)
4. `object count` (u32); per object in ascending id: `id`, `template index`, `owner` (u32), `pos.x`, `pos.y`, `pos.z`, `yaw` (f64),
   the status words (`STATUS_WORDS` u32), the condition words (`CONDITION_WORDS` u32), the disabled words (`DISABLED_WORDS` u32),
   `constructionPercent` (f64, -1 when finished), `producer`, `builder`, `containedBy` (u32 each, 0 for none), the object's `upgrades`
   (count, then sorted ids), `commandSet` (string, empty for none), `component count` (u32), then per
   component its `nextCallTick` (f64) followed by its own `writeHash` output.
5. The pathfinder's `writeHash` (request queue), then the combat service's `writeHash` (pending delayed damage), then the build
   assistant's (objects being sold) and the resource manager's (registered warehouses and centers), when present. The economy,
   OCL runtime and find-position have no state of their own: everything they change is in the player block and the objects.
6. Milestone 6 (decision M6-D10, the one planned re-record): the vision service's `writeHash`, then the victory service's. Vision (`vision.md`): `cellsX`, `cellsY`, `cellSize` (u32 each); then for each real player
   1..n-1 a permanent-reveal flag (u8), the looker counts (u16 per cell, row-major, little endian, `2 * cellsX * cellsY` bytes) and the explored bytes (`cellsX * cellsY`); then the pending unlooks (count u32, per entry
   `due` u32, then a look = `cx` i32, `cy` i32, `r` u32, `mask` u32); then the objects that currently look (count u32, ascending id, per object the id, its own look and its reveal-to-all look). Ghost tables and the
   "seen" memory of structures are presentation and are not hashed. Victory (`victory.md`): defeated mask (u32), participants mask (u32), over (u8), end tick (u32), winner count (u32) and the winners (u32 each).
   WP-D re-recorded the golden hashes once with these services (the phase 0 stubs wrote only the grid size and one u32 0).

**The controller hash is not part of this stream.** `World.controllersHash()` is a second FNV-1a 32 over, per controller in player order, the player (u32), the controller's
private rng state (4 words) and its own `writeHash` output, preceded by the count (u32); it is 0 when there are no controllers. A game with controllers and the same game replayed from its command
log with the controllers off have the same `hash()` and different `controllersHash()` (docs/components/controllers.md). The controllers' private rng is not the logic stream above.

Every component writes all of its mutable state, in a fixed order, in `writeHash`. State a component forgets cannot be detected
by any later test, so each component spec lists its hashed fields.

## Snapshot (companion format), version 3

The per-tick snapshot for the renderer is separate from the hash. Byte layout in `src/snapshot/layout.ts` (version 3, Milestone 6, decision M6-D5; version 2 was
Milestone 5's). It is encoded **for one viewing player**: `encode(world, viewer)` (no viewer is an omniscient snapshot for tests and scenarios). Little endian.

1. Header, 32 bytes: `'GSN3'` magic, tick, object count, template-table entries, template-table bytes, player count, `viewer` (`0xFFFFFFFF` for none), shroud-block bytes (0 = unchanged since the last snapshot to this viewer).
2. Template-string table (only when it grew since the last snapshot, or `alwaysSendTable`): per string a `u16` byte length and the UTF-8 bytes, padded to 4.
3. Shroud block (only when the viewer's grid changed, or on the first snapshot to a viewer): `cellsX`, `cellsY`, `cellSize`, `runCount` (u32 each), then `runCount` words
   `(state << 24) | length` (state 0 clear, 1 fogged, 2 shrouded; row-major cells; the lengths add up to `cellsX * cellsY`).
4. Struct-of-arrays, each padded to 4 bytes, for the objects the viewer may know about in ascending id: `id u32`, `pos f32x3`, `yaw f32`, `turretYaw f32x2`, `turretPitch f32x2`,
   `conditions u32x4`, `health f32` (fraction of max), `template u16` (into the snapshot's table), `owner u8`, `veterancy u8`, `flags u8`, `construction f32`, `sight u8`, `stealthOpacity u8`.
5. One 32-byte block per player: `money`, `energyProduction`, `energyConsumption`, `skillPoints`, `sciencePurchasePoints` (i32 each), `flags u8` (brown-out 1, radar 2, defeated 4), `rank u8`,
   `kind u8` (0 human, 1 ai), `difficulty u8` (0 none, 1 easy, 2 normal, 3 hard), `color u32`, two reserved `u32`.

**Who is in the buffer.** A live object is included when `vision.sightOf(viewer, obj)` is `visible` (`sight` 0). Structures the viewer saw and no longer sees come from the viewer's ghost table
(`vision.ghosts(viewer)`): the last-seen template, pose, health and construction, `sight` 1, not selectable. A hidden or merely fogged live object is not in the buffer at all, so a
client cannot show what the viewer may not know (mutation 28). `stealthOpacity` is 128 for the viewer's own (allied) stealthed objects and 0 for everything else (WP-D refines it).
About 67 bytes per object plus 32 per player. Flag bits: dead 1, airborne 2, underpowered 4, contained 8, selectable 16, aflame 32. `construction` is -1 for a finished object,
0 to 100 while it is built and below 0 while it is sold. The decoder's stateless form returns the shroud grid only when the buffer carried one; the stateful decoder also keeps the latest in `shroudGrid`.

## Snapshot, version 4 (Milestone 6b phase 0, decision M6b-D2)

Layout in `src/snapshot/layout.ts`; magic `'GSN4'`. Version 3 stays described above; the changes are:
- The header is 40 bytes: the version 3 words plus `nameCount` and `nameBytes`.
- A **name table** (only when it grew since the last snapshot, like the template table; same encoding, `u16` length plus UTF-8, padded to 4): the science and special-power ids the per-player extras refer to by index. `SnapshotEncoder.names()` and `decodeSnapshot(buffer, previousTable, previousNames)` carry it across snapshots.
- A **garrison array** (`u8[n]`, after `stealthOpacity`; `Snapshot.garrison`): the occupant count of each object, for the fire-point display.
- The per-object `flags` byte gains `SNAPSHOT_FLAG_DETECTED` (64): a stealthed object the viewer detects.
- **Player extras**, after the 32-byte player blocks, per player in order, all `u32` words: `scienceCount`, a name index per science (sorted by id), `powerCount`, 4 words per power, `timerCount`, 4 words per public timer. A power or timer is `[name index, source object id, ready tick, flags]` (flags bit 0 paused, bits 8 to 15 the percent ready, 0 to 100). Powers are filled for the viewer's own player (every player in an omniscient snapshot) and empty for the others; public timers are in every block, so everyone sees an enemy superweapon's countdown (decision M6b-S3).
A size mismatch with the header's byte counts is reported as "does not match its header".

## Snapshot, version 7 (the superweapon view)

Magic `'GSN7'`; layout in `src/snapshot/layout.ts`. Read-only view data, nothing in the world hash. The changes to version 6:
- A power or timer's `flags` word gains bit 1, `unpowered` (the pause is a brown-out; implies bit 0). `publicTimers` now keep a paused row, with the time frozen.
- Each player's extras end with `uplinkCount` and 4 words per Particle Uplink Cannon of that player: `[source object id, PUCStatus index | (beam down ? 256 : 0), f32 bits of the beam's ground x, f32 bits of y]`, in object id order. `PlayerBlock.uplinks`.

## The world hash and the power kernel

`powers.writeHash` follows `victory.writeHash` in the byte stream and writes nothing while no module and no shared-table entry exists, so every world without special powers hashes exactly as before (decision M6b-D2). With modules it writes the module count, then per module in registration order its object id, power id, ready tick (`availableTick`), pause count, paused-on tick and paused percent, then the shared tables: player count, then per player in ascending order its power count and, per power id in sorted order, the id and the shared ready tick.

## Vectors

`tests/core/stateHash.test.ts` derives the byte stream of an empty world and of a one-object world independently from this page
and compares its FNV hash with `world.hash()`; `tests/player/economy.test.ts` changes each field of the player block alone and requires a different hash
(mutation 3 of the Milestone 5 plan: money omitted from the hash).

| Vector | Pins | Fails when |
|---|---|---|
| empty two-player world | items 1 to 4 for no objects | field order, width or the RNG words change |
| one object with a counter component | item 4 and the component hook | object fields or `nextCallTick` are dropped or reordered |
| RNG state alone changes the hash | item 2 | the RNG words are omitted (mutation 3) |
| upgrades sorted | item 3 | insertion order leaks into the hash |

## Not covered

Hash of the map (immutable, identified by the scenario instead).

## Snapshot v5 and the GLA state (GLA milestone, phase 0)
The hash gains only state written when present, so a world without GLA content hashes as before: each player's tunnel network (marker `0x7c`, `docs/components/tunnels.md`) while it has a tunnel or a passenger, and `powerSabotagedUntil` while non-zero. A build variation draws the RNG only for a template that has variations.
Snapshot magic `GSN5`: arrays `disguiseTemplate` (u16, 0 = none, else 1 + table index) and `disguisePlayer` (u8); flag `SNAPSHOT_FLAG_MASKED` (128) marks a masked object, sent to its owner only; each player block gains `tunnelMax | tunnelCount | ids`, the ids for the viewer's own player and omniscient snapshots only. An enemy viewer is told the disguise (template and owner), never the true template.

## Snapshot v6 (supply visuals)
Snapshot magic `GSN6`: arrays `supply` (u16: boxes a truck or Chinook carries, or left in a warehouse) and `gather` (u8: the docker's work at a supply dock, mode in bits 6-7 and progress through the dock action interval in bits 0-5), after `disguisePlayer`. Not hashed (derived from the dock behaviour's hashed fields); `docs/components/supply-visuals.md`.

## Snapshot v12 (the Hush's silence)
Array `silence` (u8 per object, after `deadOwner`): 0, or the whole seconds left of the object's silence rounded up, 1..255 (`combat/silence.ts` `silenceSecondsLeft`). Live objects only, every viewer that sees the object. Not hashed: read from the silence ledger, which is hashed on its own (`docs/components/silence.md`); `packages/sim/tests/snapshot/silenceByte.test.ts` pins that encoding leaves the world hash unchanged. 80 bytes per object.
