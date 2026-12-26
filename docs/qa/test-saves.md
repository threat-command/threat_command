# Test saves

Ten 2050 games started in progress, one file each in `content/test-saves/`, made by `npm run test-saves` (`scripts/make-test-saves.ts`, specs in `scripts/testSaves/specs.ts`). Each is the game the
skirmish setup's **Start at** choice makes: the match played headless with an AI on your side too, then handed to you at the saved game time (docs/decisions.md "Start in progress").
Made from 2050 content only; no Zero Hour data.

## Loading them

- **Main menu, or Esc in a game, then Load game**: the list ends with the **Test saves** (tag "Test save"), under your own saves. Pick one and Load.
- A load replays the opening to the saved minute ("Replaying the saved game" on the load screen): from about 5 s (Early, in Node on a quiet machine) to over a minute (Late, 4 players, in a busy browser). It reaches the saved world exactly in any build with the same sim and content, in Node and in Chrome 156 alike (all ten were replayed in both; the sim and the map generator use `dmath`, not the engine's `Math.sin` and friends, docs/decisions.md "Deterministic maths across engines"). A build that plays the game differently (a sim or rules change since the save was made) is refused with "This build plays the saved game differently: the world diverged by tick T" and nothing loads (regenerate them with `npm run test-saves` after a sim or rules change, `--check` shows which load).
- Works on the dev game (`?dev-data=1`) and on a served 2050 build (`?game=2050`) alike: the files are part of the game build.
- A test save is read-only in the list (no Rename or Delete). Load it, then save over it as your own copy if you want to keep your progress.

## The ten

| # | id | You | Against | Map | Game time | Size |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `argent-1v1-hard-mid` | Argent | NullDirective hard | Medium, mirror-x, layout valley, water none, roads some | 8:00 | 91 KB |
| 2 | `kiln-1v1-normal-late` | Kiln | Fray normal | Large, rotate, layout ring, water lakes, roads many | 20:00 | 53 KB |
| 3 | `fray-1v1-hard-mid` | Fray | Argent hard | Medium, auto, layout corridors, water river, roads some | 12:00 | 37 KB |
| 4 | `argent-2v2-hard-late` | Argent (T1) | Kiln hard (T1), Fray hard (T2), Argent hard (T2) | Large, mirror-xy, layout fronts, water none, roads some | 20:00 | 116 KB |
| 5 | `kiln-ffa3-normal-mid` | Kiln | Argent normal, Fray normal | Large, auto, layout scatter, water coast, roads some | 12:00 | 66 KB |
| 6 | `fray-2v2-normal-mid` | Fray (T1) | Argent normal (T1), Kiln normal (T2), Kiln normal (T2) | Large, rotate, layout star, water lakes, roads many | 12:00 | 83 KB |
| 7 | `argent-ffa4-easy-early` | Argent | Kiln easy, Fray easy, Argent easy | Large, auto, layout scatter, water none, roads none | 5:00 | 75 KB |
| 8 | `kiln-1v1-easy-late` | Kiln | Argent easy | Small, mirror-y, layout star, water coast, roads some | 20:00 | 47 KB |
| 9 | `fray-ffa4-hard-early` | Fray | Argent hard, Kiln hard, Fray hard | Large, rotate, layout ring, water river, roads some | 5:00 | 92 KB |
| 10 | `argent-1v1-hard-mid-xl` | Argent | Argent hard | Extra large, auto, layout corridors, water lakes, roads some | 12:00 | 109 KB |
| 11 | `nulldirective-1v1-normal-mid` | NullDirective | Argent normal | Medium, mirror-x, layout valley, water none, roads some | 10:00 | 29 KB |
| 12 | `argent-ffa3-easy-hard-mid` | Argent | Kiln easy, Fray hard | Medium, auto, layout scatter, water none, roads some | 7:00 | 107 KB |
| 13 | `domination-2v2-mid` | Argent (T1) | Kiln hard (T1), Fray hard (T2), Fray hard (T2) | Medium, rotate, layout fronts, water none, roads some | 12:00 | 85 KB |

Players on one team are allies (T1, T2). Factions as human: Argent 6, Kiln 3, Fray 3.
Difficulties: Easy, Medium and Hard. Stages: Early 5:00, Mid 12:00, Late 20:00.

## What is on the field

### 1. Argent vs Null Directive, 1v1 Hard, Mid 8:00

- File: `content/test-saves/argent-1v1-hard-mid.tcsave` · map Seed 1101 (`47718d3e254f`) · opening seed 149 · opening played in 19.0 s on the machine that made it
- Look at: The standard duel: two developed bases on a mirrored medium map, armies in the field by minute 8 (the hard AI wipes most seeds out by minute 9).
- On the field at the save:
  - Argent (you): 20 structures, 16 units (6 armed), $395, rank 3, 6 sciences, 4 upgrades; structures: 5 FusionPlant, 4 ArgentWall, 2 obj.SolarTower, 2 RelayPylon, 1 CommandHub; units: 3 Ferry, 2 Sabre, 2 Mender, 2 Cipher, 2 Kite
  - NullDirective: 23 structures, 47 units (30 armed), $105, rank 3, 7 sciences, 5 upgrades

### 2. Kiln vs Fray, 1v1 Medium, Late 20:00

- File: `content/test-saves/kiln-1v1-normal-late.tcsave` · map Seed 1102 (`fc9d74338228`) · opening seed 102 · opening played in 48.7 s on the machine that made it
- Look at: A long Kiln game on a large lake map: late tech, upgrades and expansions for both sides.
- On the field at the save:
  - Kiln (you): 15 structures, 37 units (30 armed), $37,644, rank 1, 2 sciences, 5 upgrades; structures: 4 KilnWall, 3 FusionFurnace, 1 CommandBunker, 1 SupplyYard, 1 DrillYard; units: 10 Levy, 5 Pyre, 4 Thresher, 3 Hauler, 3 Breaker
  - Fray: 13 structures, 51 units (41 armed), $33,317, rank 1, 2 sciences, 4 upgrades

### 3. Fray vs Argent, 1v1 Hard, Mid 12:00

- File: `content/test-saves/fray-1v1-hard-mid.tcsave` · map Seed 1103 (`b0cb7a77bfc4`) · opening seed 103 · opening played in 33.0 s on the machine that made it
- Look at: Fray against Argent across a river, with tech buildings on the map.
- On the field at the save:
  - Fray (you): 13 structures, 54 units (41 armed), $14,625, rank 1, 2 sciences, 3 upgrades; structures: 4 TankTrap, 2 SnarePost, 1 Hideout, 1 Cache, 1 Camp; units: 13 Partisan, 7 Barb, 6 Tinker, 4 Rattler, 3 Tick
  - Argent: 22 structures, 32 units (26 armed), $419, rank 1, 2 sciences, 7 upgrades

### 4. Argent + Kiln vs Fray + Argent, 2v2 Hard, Late 20:00

- File: `content/test-saves/argent-2v2-hard-late.tcsave` · map Seed 1104 (`c114c20bcafd`) · opening seed 104 · opening played in 136.4 s on the machine that made it
- Look at: A 2v2 with an allied Kiln AI: shared fights, four developed bases, late-game armies.
- On the field at the save:
  - Argent (you): 22 structures, 66 units (53 armed), $25,005, rank 1, 2 sciences, 6 upgrades; structures: 6 FusionPlant, 4 ArgentWall, 2 RelayPylon, 1 CommandHub, 1 Depot; units: 12 SwarmDrone, 11 Warden, 6 Lancer, 5 Vigil, 4 Mender
  - Kiln: 15 structures, 37 units (30 armed), $39,708, rank 1, 2 sciences, 6 upgrades
  - Fray: 13 structures, 55 units (44 armed), $39,552, rank 1, 2 sciences, 4 upgrades
  - Argent: 22 structures, 62 units (55 armed), $21,523, rank 1, 2 sciences, 7 upgrades

### 5. Kiln vs Argent vs Fray, free-for-all 3, Mid 12:00

- File: `content/test-saves/kiln-ffa3-normal-mid.tcsave` · map Seed 1105 (`15bfabc6b081`) · opening seed 105 · opening played in 48.2 s on the machine that made it
- Look at: Three factions, nobody allied, on a coast map: all three sides against each other.
- On the field at the save:
  - Kiln (you): 15 structures, 37 units (30 armed), $10,320, rank 1, 2 sciences, 5 upgrades; structures: 4 KilnWall, 3 FusionFurnace, 1 CommandBunker, 1 SupplyYard, 1 DrillYard; units: 10 Levy, 5 Pyre, 4 Thresher, 3 Hauler, 3 Breaker
  - Argent: 21 structures, 34 units (28 armed), $3,709, rank 1, 2 sciences, 7 upgrades
  - Fray: 13 structures, 55 units (45 armed), $14,067, rank 1, 2 sciences, 4 upgrades

### 6. Fray + Argent vs Kiln + Kiln, 2v2 Medium, Mid 12:00

- File: `content/test-saves/fray-2v2-normal-mid.tcsave` · map Seed 1106 (`306bd67f06be`) · opening seed 106 · opening played in 57.8 s on the machine that made it
- Look at: Fray with an Argent ally against two Kiln AIs; high resources, so large armies by minute 12.
- On the field at the save:
  - Fray (you): 13 structures, 53 units (41 armed), $15,460, rank 1, 2 sciences, 3 upgrades; structures: 4 TankTrap, 2 SnarePost, 1 Hideout, 1 Cache, 1 Camp; units: 14 Partisan, 8 Barb, 6 Tinker, 4 Rattler, 3 Tick
  - Argent: 21 structures, 34 units (28 armed), $4,059, rank 1, 2 sciences, 6 upgrades
  - Kiln: 16 structures, 37 units (29 armed), $15,745, rank 1, 2 sciences, 6 upgrades
  - Kiln: 15 structures, 37 units (30 armed), $14,592, rank 1, 2 sciences, 6 upgrades

### 7. Argent, free-for-all 4 against Easy AIs, Early 5:00

- File: `content/test-saves/argent-ffa4-easy-early.tcsave` · map Seed 1107 (`89e91b085f38`) · opening seed 107 · opening played in 14.4 s on the machine that made it
- Look at: The early game of a four-player free-for-all: first expansions, first tech, first scouting contacts.
- On the field at the save:
  - Argent (you): 17 structures, 46 units (40 armed), $3,895, rank 2, 4 sciences, 2 upgrades; structures: 4 FusionPlant, 4 ArgentWall, 2 RelayPylon, 1 obj.MisfireCannon, 1 CommandHub; units: 12 SwarmDrone, 10 Warden, 4 Vigil, 3 Lancer, 3 Mender
  - Kiln: 14 structures, 17 units (11 armed), $4,520, rank 2, 5 sciences, 2 upgrades
  - Fray: 13 structures, 32 units (24 armed), $2,492, rank 2, 5 sciences, 4 upgrades
  - Argent: 17 structures, 6 units (3 armed), $220, rank 2, 5 sciences, 1 upgrades

### 8. Kiln vs Argent, 1v1 Easy, Late 20:00 (small map)

- File: `content/test-saves/kiln-1v1-easy-late.tcsave` · map Seed 1108 (`6b3b6fb5dbe3`) · opening seed 108 · opening played in 36.6 s on the machine that made it
- Look at: A late game on a small, hilly coast map against an Easy AI: a crowded base area and high rank.
- On the field at the save:
  - Kiln (you): 17 structures, 39 units (32 armed), $76,197, rank 1, 2 sciences, 6 upgrades; structures: 4 FusionFurnace, 4 KilnWall, 1 CommandBunker, 1 SupplyYard, 1 DrillYard; units: 10 Levy, 6 Thresher, 3 Breaker, 2 Hauler, 2 Ram
  - Argent: 22 structures, 55 units (48 armed), $27,718, rank 1, 2 sciences, 8 upgrades

### 9. Fray, free-for-all 4 against Hard AIs, Early 5:00

- File: `content/test-saves/fray-ffa4-hard-early.tcsave` · map Seed 1109 (`a26967e86533`) · opening seed 109 · opening played in 24.5 s on the machine that made it
- Look at: Fray in a four-player free-for-all against Hard AIs five minutes in: the first big attack wave is on its way.
- On the field at the save:
  - Fray (you): 14 structures, 30 units (19 armed), $327, rank 2, 5 sciences, 2 upgrades; structures: 4 TankTrap, 2 SnarePost, 1 obj.MisfireCannon, 1 obj.SolarTower, 1 Hideout; units: 8 Partisan, 6 Tinker, 5 Barb, 3 Wire, 2 Snoop
  - Argent: 17 structures, 15 units (10 armed), $171, rank 2, 4 sciences, 3 upgrades
  - Kiln: 14 structures, 29 units (21 armed), $644, rank 2, 5 sciences, 4 upgrades
  - Fray: 17 structures, 31 units (19 armed), $246, rank 3, 8 sciences, 2 upgrades

### 10. Argent vs Argent, 1v1 Hard, Mid 12:00 (extra large map)

- File: `content/test-saves/argent-1v1-hard-mid-xl.tcsave` · map Seed 1110 (`bc668f343d7b`) · opening seed 110 · opening played in 36.9 s on the machine that made it
- Look at: The largest map size with four expansions per side: long routes, many supply docks, units spread out.
- On the field at the save:
  - Argent (you): 20 structures, 19 units (9 armed), $2,615, rank 3, 8 sciences, 3 upgrades; structures: 4 FusionPlant, 4 ArgentWall, 2 RelayPylon, 1 obj.WarFactory, 1 CommandHub; units: 3 Ferry, 2 Lancer, 2 Mender, 2 Cipher, 2 Warden
  - Argent: 19 structures, 19 units (14 armed), $961, rank 3, 6 sciences, 5 upgrades

### 11. Null Directive vs Argent, 1v1 Medium, Mid 10:00

- File: `content/test-saves/nulldirective-1v1-normal-mid.tcsave` · map Seed 1111 (`d759d631322c`) · opening seed 111 · opening played in 21.2 s on the machine that made it
- Look at: The Null Directive in play: its units and structures are present and selectable (voices, selects, brownout tiers, Blackout), against an Argent AI.
- On the field at the save:
  - NullDirective (you): 19 structures, 44 units (29 armed), $22,615, rank 1, 2 sciences, 4 upgrades; structures: 14 Reactor, 2 Fabricator, 1 Core, 1 Intake, 1 Blackout; units: 12 Stalker, 10 Mite, 8 Ripper, 5 Packet, 4 Mandate
  - Argent: 20 structures, 34 units (28 armed), $159, rank 1, 2 sciences, 3 upgrades

### 12. Argent vs Kiln Easy vs Fray Hard, free-for-all 3, Mid 7:00

- File: `content/test-saves/argent-ffa3-easy-hard-mid.tcsave` · map Seed 1112 (`9b64743141ac`) · opening seed 112 · opening played in 25.8 s on the machine that made it
- Look at: A mixed match: one Easy and one Hard AI against you. Your Easy-level help (more damage dealt, less damage taken) counts against the Easy Kiln AI only, not against the Hard Fray AI.
- On the field at the save:
  - Argent (you): 20 structures, 13 units (6 armed), $1,235, rank 4, 10 sciences, 3 upgrades; structures: 5 FusionPlant, 4 ArgentWall, 2 RelayPylon, 1 obj.MisfireCannon, 1 obj.DroneTower; units: 3 Ferry, 2 Needle, 2 Kite, 1 Mason, 1 Wraith
  - Kiln: 10 structures, 15 units (10 armed), $2,820, rank 2, 5 sciences, 2 upgrades
  - Fray: 14 structures, 17 units (10 armed), $353, rank 2, 5 sciences, 4 upgrades

### 13. Argent + Kiln vs Fray + Fray, 2v2 Hard, Mid 12:00, Domination

- File: `content/test-saves/domination-2v2-mid.tcsave` · map Seed 1113 (`292e3407f453`) · opening seed 113 · opening played in 67.8 s on the machine that made it
- Look at: Ways to win, Domination: eight objectives on the map to hold for 3:00 to win (no hold runs at the save). Esc, then Surrender and confirm, to see the score screen and the replay.
- On the field at the save:
  - Argent (you): 21 structures, 53 units (41 armed), $930, rank 1, 2 sciences, 6 upgrades; structures: 5 FusionPlant, 4 ArgentWall, 2 RelayPylon, 1 CommandHub, 1 Depot; units: 12 SwarmDrone, 8 Warden, 4 Lancer, 4 Mender, 3 Ferry
  - Kiln: 15 structures, 36 units (29 armed), $13,167, rank 1, 2 sciences, 6 upgrades
  - Fray: 13 structures, 51 units (40 armed), $16,697, rank 1, 2 sciences, 4 upgrades
  - Fray: 13 structures, 56 units (45 armed), $12,532, rank 1, 2 sciences, 4 upgrades

## When they stop loading

A save names the rules (content hash), the sim build and the map generator it was made with. After a change to any of them a save is refused ("different game content") or replayed
(sim build changed) and may report "diverged". Run `npm run test-saves` to make them again (about 570 s here), and `npm run test-saves -- --check` to see which load.
The test `apps/game/tests/save/testSaves.test.ts` loads every committed file and fails with the id of the one that does not.
The maker and the page build the sim setup's `skirmish` block with one function (`rulesSkirmishOf`, `apps/game/src/sim/rulesSkirmish.ts`), so a setting the page sends reaches the saves by construction; `apps/game/tests/save/rulesSkirmish.test.ts` holds the Easy/Hard handicap of both to hand-written values.
