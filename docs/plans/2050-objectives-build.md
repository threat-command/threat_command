# 2050 objectives: capturable structures and garrisonable buildings (build design)

Status: design for the `objectives` track, written against main `6742a0ab8`. Decided product design: `docs/plans/2050-generals.md` (S1 to S5, "What solar.io's comments change") and `docs/plans/2050-go-forward.md` (B1, D5, section 8). This note says how to build it. 2050 only: Zero Hour rules and hashes do not move.

**Recommendation.** Build the four structures almost entirely from engine pieces that already exist: Zero Hour's tech-building modules (`autoDeposit`, `techBuilding`), `autoHeal`, ordinary weapons, and the capture powers the Warden, Partisan, Stalker and Levy already have. Add one small 2050 component, `objective`. It says what kind of objective a structure is, makes it hostile to everyone while nobody holds it, swaps its weapons when it is captured, and runs the factory. Make the civic props that are already on the maps into garrisonable variants, using the Zero Hour garrison that is already ported. Ready to implement: slices O1, O2 and O6a can start now.

## 1. What exists today (from reading the code)

| Piece | State | Where |
|---|---|---|
| Neutral player | Player 0 is always present. Every map placement whose owner is `neutral` or `civilian` belongs to it. Game players are 1..N. Relations default to `neutral`. | `packages/sim/src/core/players.ts`, `setup/mapObjects.ts:28-31`, `setup/skirmish.ts:150-170` |
| Infantry capture | `infantryCaptureBuilding` on the Warden, Partisan and Stalker (`u2050.Ability_*Capture`, 6 s). The Levy's Claim building is `holdToClaim` (30 s hold, contested by enemy infantry; 10 s on the cannon and the drone tower, see the merge-owner ruling of 2026-12-12 below). | `specialAbility/index.ts` (capture at :539-553), `combat/claims.ts`, `docs/components/hold-to-claim.md` |
| Who may be captured | All four 2050 capture commands carry only `needTargetNeutralObject`, so **an enemy's structure can never be captured**. As things stand, recapture is impossible. `holdToClaim` likewise takes only structures that are neutral to the claimer by their base owner. | `content/packs/u2050-rules/rules/commands.json`, `commands/availability.ts:346-375`, `combat/claims.ts` verdict |
| Capture rule | `captureAllowed` (EA `canCaptureBuilding`) refuses props, wrecks and supply docks when `neutralBuildings` is set. Only the AI calls it. The player's command path checks the relation and nothing else, so a capture order on a neutral civic prop or supply dock looks as if it is accepted (I read this, I did not run it; O2's first test settles it). | `specialAbility/captureTarget.ts`, `aiplayer/doctrine/abilities.ts:163`, `commands/availability.ts:363-371` |
| Capturable things on maps | **None.** On core maps every neutral is a prop (`u2050.prop.*`, kind `prop`), a tree or rock, or a `u2050.SupplyDock`. Props are built in `tools/content/build-rules.ts:575-597` ("Nothing here is selectable or garrisonable"). **The lobby-manual finding is right.** The only pinned 2050 capture is `scenarios/u2050/capture/neutral-by-infantry.json`, which captures a third player's Depot. That scenario must keep passing. | `content/maps/core/*/map.json` |
| Tech buildings | Ported from Zero Hour and usable from 2050 content: `techBuilding` (sets the `captured` condition while a player owns it), `autoDeposit` (pays its owner every period, starts only after capture, restarts on capture, emits `cashReceived`), `periodicSpawn` (an OCL per owner's faction). | `packages/sim/src/tech/index.ts`, `docs/components/tech-buildings.md`, library rows in `tools/content/archetypes/components.json:405-406` |
| Area heal | `autoHeal` with a radius heals only objects allied to the owner (`heal/autoHeal.ts:81`). An unheld (player 0) tower therefore heals nobody, and a held one heals its holder's side. That is exactly what we want. | `heal/autoHeal.ts`, `autoHeal.field` library row |
| Hostile to all | **Nothing.** Automatic targeting asks `relationship === 'enemies'` (`combat/targeting.ts:23`), and nothing is ever an enemy of player 0. An armed neutral structure fires at nobody, which is how Zero Hour's Artillery Platform behaves. | `combat/targeting.ts` `canAutoTarget` |
| Damage from player 0 | `combat-ff`'s `friendlyFireBlocked` (branch `track/combat-ff`) drops a hit only when the victim is allied to the shooter. `relationship(p, 0)` is `neutral`, so damage from a neutral objective reaches everyone. Radius damage needs the weapon's affects mask to include neutrals. | `track/combat-ff:packages/sim/src/combat/friendlyFire.ts`, `combat/radiusDamage.ts:101-103` |
| Garrison | Zero Hour's `GarrisonContain` is fully ported. Occupants fire out. While anyone is inside, the building belongs to the first occupant's player and goes back to its owner when it empties. `DAMAGE_KILL_GARRISONED` (the Needle) kills occupants. `damagePercentToUnits` hurts riders when the building dies. The kind `garrisonableUntilDestroyed` keeps riders in until the building dies. In 2050 only Kiln's Blockhouse (allies only) uses it. **No 2050 infantry has `noGarrison`, so any infantry can enter.** The 2050 AI already garrisons empty neutral buildings near an attack. | `contain/garrison/index.ts` (header :1-18, admission :145), `docs/components/garrison.md`, `aiplayer/doctrine/support.ts:3` |
| Victory | A player loses with no live structure of kind `mpCountForVictory`. On defeat, `killPlayer` kills **everything** the player owns. | `victory/index.ts:28-29, 47-53` |
| Generator | Stage 10 "tech" places palette tech buildings, owned by `civilian`, at lane spots. The setting defaults to `none` and the u2050 palette's `tech` is empty. Placement is by symmetry orbit (`ObjectSink.addOrbit`). Generator 1.8.0, versioned: older versions reproduce. | `packages/mapkit/src/generate/tech.ts`, `generate.ts:136`, `frame.ts:8-9`, `objects.ts` |
| Core maps | 2-player c2: calder-ford, hollow-pines. 4-player c4: ashgrove, marrowdyke, redcut, saltreach. 6-player c6: brightmesa, coldwater, hollowmere, ironvale. `s1-first-light` (no symmetry, 10 docks). Each is written by `tools/maps/hero/<slug>.ts` through `kit.ts`. There are no 8-player core maps. | `content/maps/core/index.json`, `tools/maps/hero/` |

**Victory counting (the D5 question).** The code is right. The Null Directive Reactor has no `mpCountForVictory`; only the Core, Fabricator and Intake count for that faction. The confusion comes from two different decisions both called "D5". In `2050-fi8-balance.md` §8, D5 is "Do Reactors count for victory?" and it was carried out (step C4a): Reactors do not count. Its first sentence still describes the state before the change. In `2050-go-forward.md`, D5 is the ways-to-win card. Victory-mode work should use `countsForVictory` in `victory/index.ts`. A fix for the stale fi8 sentence can go to the merge owner.

## 2. The four structures

Template ids are fixed here so the map and content slices can start in parallel. All four share these kinds: `structure`, `selectable`, `immobile`, `capturable`, `objective`, `unattackable`. They are **not** `mpCountForVictory` and **not** `prop`. Body: `body.immortal`, so they cannot be destroyed (open question Q3). Components: `techBuilding` (the `captured` condition for the art) and `objective` (new).

| Id | Unheld (player 0) | Held | Built from |
|---|---|---|---|
| `u2050.obj.MisfireCannon` | Fires on every player's ground units and buildings in range: slow, with a wide scatter (it misfires). | Fires on the holder's enemies only, accurately. | Weapons with two sets that `objective` swaps on capture. Start numbers: range 480 (twice the Sentinel's 240), minimum range 120, 120 damage with a 30 radius, reload 6 s accurate and 8 s misfiring, 80 scatter. The misfire weapon affects enemies and neutrals; the accurate one affects enemies. Turret AI like the Sentinel's. |
| `u2050.obj.DroneTower` | Its drones attack every player's ground units within 180: three short-range weapon slots, about 12 damage a second each. | No attack. Heals and repairs the holder's and allies' infantry and vehicles within 200 (6 hp/s). | A weapon set for the unheld state (the held set is empty) plus `autoHeal` (radius, `requiredKindOf` infantry and vehicle). The drones are part of the model and the effects, not sim objects. A second structure (the drain mast) can be added later as another `objective` role using the same data shape. |
| `u2050.obj.WarFactory` | Idle. | Every 60 s sends the holder's faction group to the factory's rally point (the units stand beside it if no rally is set). Recapture switches to the new holder's faction and restarts the clock. | `objective` role `factory`. Data: `spawns[faction] = { default: [{template, count}], byGeneral: {} }`. `byGeneral` is the slot the generals track fills later; when it has an entry, that entry wins. Start groups: Argent 2 Warden + Dart; Kiln 4 Levy + Breaker ($800, value parity with the other groups; it was 3 Levy, $300, after the Hark was dropped from the group when the factory was redrawn at 1.6 times: its drawn size, 34 wide and 43 high, does not pass the door; the Breaker is infantry and fits); Fray 4 Partisan + Razor; Null Directive 4 Stalker + 2 Ripper. Has a rally-point command. |
| `u2050.obj.SolarTower` | Pays nobody. | Pays the holder 40 every 10 s (the leased Reactor's yardstick). | `autoDeposit` (10,000 ms, 40, no capture bonus). |

Free Null Directive units still draw upkeep, so a held factory can push that side into a brown-out. That is the faction's normal rule. Watch for it in the gate.

### The `objective` component (new, `packages/sim/src/objectives/`)

- **Config:** `role` (`cannon | droneTower | factory | solar`), `hostileWhileUnheld` (bool), `heldWeaponSetFlag` (the weapon-set condition turned on while a player holds it), and for the factory `periodSeconds`, `spawns` and the rally behaviour.
- **Hostility.** `hostileToAll(seeker, candidate)` is true when the seeker (the structure, or anything it fires through) is owned by player 0, carries `objective` with `hostileWhileUnheld`, and the candidate belongs to a player (`owner > 0`). `canAutoTarget` gets this as one `||` beside the enemies test. The neutral seeker skips the shroud test, since player 0 has no sight, and uses range alone. It still refuses a stealthed target that has not been detected, and anything under a base shield. Any other seeker is unaffected, which covers every Zero Hour object.
- **On capture** (`onOwnerChanged`): set or clear the weapon-set flag. Factory: restart the clock and send to the new holder's rally point. Nothing else is needed: `autoDeposit`, `autoHeal` and `techBuilding` already follow the owner.
- **Who holds what:** `objectiveHolders(world): { id, template, role, owner }[]`, in ascending id order and derived from owners, so it adds no state. Exported from the sim. Domination (D5) and promotion for holding (generals) read this function and the existing `ownerChanged` event with reason `capture`. Nothing new is needed for either.
- **State:** only the factory's next tick, which is saved and hashed. A world with no objective hashes exactly as before.

### Capture and recapture (rule changes)

- **Infantry capture.** Add the option `capture2050` plus `needTargetEnemyObject` to the four 2050 capture commands. With `capture2050` the verdict is `captureAllowed(player, rel, target, garrisoned, neutralBuildings = true)`, except that an enemy's structure is allowed **only if it is `capturable`**. This keeps the Depot scenario passing, opens recapture of objectives only, and stops capture of props and docks. Zero Hour commands do not carry the option and are unchanged.
- **Levy.** The `holdToClaim` verdict also accepts an enemy-held `capturable` structure, with the same contest rules.
- **Defeat.** In `killPlayer`, the eliminated player's `objective` structures go back to player 0 (`changeOwner(..., 'revert')`) and become hostile again. They are not killed.

## 3. Garrisonable neutral buildings

- **Variants, not a new mechanism.** For each civic prop in the list below, the build also emits `u2050.garrison.<Prop>`: the same model and geometry, plus `container.garrison` with `allowNeutralInside` and `allowAlliesInside`, `damagePercentToUnits: 50` (solar.io: riders survive at reduced health), `garrisonableUntilDestroyed`, `immuneToCapture` (you take it by entering), `selectable`, and no `prop` or `unattackable`. Capacity is 3 for class `building` and 5 for `building-large`. A map places a variant in place of the prop for the chosen instances. The renderer draws a variant with the prop's model.
- **Candidate props:** PoliceStation, FireStation, Hospital, Church, Supermarket, CivBlock, RowShop, CivShop, CivWarehouse, TownHouse, CivHouse, Farmhouse, Barn, SkiLodge, Motel, CivCottage (the forest maps have little else).
- **Who enters:** a new kind `garrisoner`, with `allowInsideKindOf: ['garrisoner']`. Default: the Warden, Partisan, Levy and Stalker, the four line infantry (Q1). Heroes, machines such as the Phalanx and Ripper, hackers and Tinkers do not enter. Kiln's Blockhouse keeps `infantry`.
- **How many:** 2 per start (4 / 8 / 12 / 16), chosen by symmetry orbit from candidates outside the base pads and in the contested band, so a map does not become all bunkers. A map with fewer candidates places fewer and its report says so.
- **Showing the owner:** an occupied building shows a flag or banner in the owner's colour, plus pips for the occupants. That is client work (O11).
- **AI:** clearing works with no new AI code. An occupied building belongs to an enemy, so it is auto-targeted (props are attackable, hp > 0), and Needle shots kill occupants. O5 proves this in a scenario. The AI's existing `garrison` support will also start entering neutral buildings near an attack. That is a behaviour change the gate must see.

## 4. Placement

Every count and position must be **fair to every start**: for each type, the straight-line distance from each start to its nearest instance stays within 5% of the others (route distance within 10% where the analyser has routes). On a rotationally symmetric map, 2 objects cannot be fair to 6 or 8 starts, so the count is the smallest fair count at or above solar.io's number (Q2):

| Map (symmetry) | Cannon | Drone tower | Factory | Solar | How |
|---|---|---|---|---|---|
| 2p, c2 | 1 (centre) | 2 | 2 | 2 | The centre is the only point c2 leaves fixed. The other types go in 180° pairs on the bisector, the flank lanes. |
| 2p, mirror | 1 | 1 | 1 | 2 | On the mirror axis. Solar at both ends of the axis, near the edge. |
| 3p c3, 4p c4/d4/mxy | 3 / 2 | 3 / 2 | 3 / 2 | 3 / 2 | 120° and 180° sub-orbits on the bisectors between adjacent starts. Each type is turned one sector from the last, so each start borders one of each. |
| 6p c6 | 3 | 3 | 3 | 3 | c3 sub-orbit between adjacent starts, types alternating by sector. |
| 8p c8 | 4 | 4 | 4 | 4 | c4 sub-orbit. |
| 5p, 7p (c5, c7) | 1 (centre) | n | n | n | A prime-order group allows only 1 or n. |
| No symmetry ("wild") | 2 each | | | | Search for the fairest spots and report the spread. A type whose spread is over 15% is dropped with a warning. |

- **Between the bases** (cannon, drone tower, factory): on the bisector between adjacent starts, at 35% to 60% of the start-ring radius from the centre, beside a lane (the `SITE_OFFSET` rule `tech.ts` uses). They stay at least 250 outside every base pad, at least 150 from supply docks and at least 200 from each other. The cannon's range plus 50 must not reach any base pad.
- **Armed structures on the key routes (solar.io, 2026-12-14: "the drone tower and cannon need to be right on key paths to be effective").** On the ten core maps the Drone Towers and Misfire Cannons no longer follow the band above: each stands where a shortest drivable route between two neighbouring starts passes under it. Held by `tools/maps/tests/objectivesCoreRoutes.test.ts`: a Drone Tower has at least 300 of route inside its 180 circle and a cannon at least 600 inside its 120 to 480 ring (lower floors, each with its reason in the test: tower 280 on Brightmesa, Hollowmere and Marrowdyke; cannon 525 on Coldwater). The same test holds a floor of drawn road (the map's `roads`, what a player sees) inside each firing zone, reported as `roadCoverage` beside `routeCoverage`: tower 300, cannon 600 (500 on Coldwater, whose cannons keep their bays 348 from the road). To meet it Redcut's and Saltreach's towers moved and Saltreach and Ironvale each gained a short gravel lane or crossing road where the shortest route and the drawn road part company. Pad reach, the 150 dock gap, 200 apart, route width and a cannon-free way round between every neighbouring pair still hold. The measurement is in the analyser report (`routeCoverage`, `docs/components/map-analyser.md`). The War Factory and Solar Tower keep their rules. Generated maps (generator 1.9.0) still use the band rule.
- **Outskirts** (solar): at least 75% of the way from the map centre to the playable edge in its direction, at least 1.5 base-pad radii from every start, on reachable ground, on the bisector between adjacent starts.
- **Generator:** a new stage-10 placer (`generate/objectives.ts`) behind **generator 1.9.0** with a setting `objectives: none | standard` (default `standard`). Versions up to 1.8.0 produce byte-identical maps. The placement draws no random numbers; it is derived from starts, lanes and the symmetry group. Props then avoid the new footprints through the existing `avoid` lists. The garrison swaps are a later pass over placed civic props (O6b).
- **Core maps:** hand-placed in each hero script through a `kit.ts` helper. The helper registers each footprint before props and decor so they keep clear, and follows the rules above. `s1-first-light` gets none by default (Q4).
- **Analyser:** a new `objectives` section in the map report: counts by type, each start's distance to the nearest instance of each type, the spread, and the outskirts and base-pad checks. The generator and the core-map slices are judged on it.

## 5. AI, at minimum

- **Free today:** the AI's `capture` rule (`doctrine/abilities.ts:162-166`) already takes any undefended capturable structure within 350 of a Warden, Partisan or Stalker. Through `fits` → `powerTargetVerdict` it also follows the new recapture rule. Kiln has **no** AI rule for `holdToClaim` (FI-6b-AI was never built), so until O10 lands the Kiln AI cannot capture objectives at all.
- **O10, built on ai-roster's D2 once it merges.** An objectives mission:
  - Value: solar = factory > drone tower > cannon, scaled down by distance from the AI's base. Skip an objective with enemy armour within 400.
  - Send one capturer with its team as escort, or two capturers to an unheld cannon or drone tower so that one survives the fire.
  - A Levy rule for `holdToClaim` on objectives.
  - Count unheld cannons and drone towers as guns when choosing routes, so units do not idle under them.
  - Until O10, the structures must only **not break** an AI match. O4 checks this with one `maps:ai` run.

## 6. What victory modes need (for the `victory` track)

- Objectives never count for victory (no `mpCountForVictory`). An eliminated player's objectives revert to neutral (O2).
- `objectiveHolders()` and `ownerChanged` (reason `capture`) are the whole interface. Domination's own rule and timer belong to the victory track, and it must turn itself off on a map with no objectives.
- The Reactor question: the code is right (section 1).

## 7. What moves

| Thing | Moves? | Who regenerates |
|---|---|---|
| Zero Hour rules, scenarios and hashes | **No.** Every new branch fires only for objects with `objective` or commands with `capture2050`. Check with the ZH capture and garrison unit tests and a ZH scenario subset (not the full 10 to 30 minute suite on hoth). | n/a |
| `content/packs/u2050-rules/**` | Yes (O4, O5). It is generated, so merge conflicts are resolved by rebuilding, never by hand. | Each slice rebuilds; the merge owner rebuilds after merge. |
| 2050 scenario hashes | Possibly. New templates may shift indices, and the targeting branch is off for worlds without objectives. | Merge owner re-records once. |
| Core map `logicHash` (all 10 except s1) and `index.json` | Yes (O7 to O9). | The slices themselves (maps are authored sources). |
| Generated maps | Only at 1.9.0. | n/a |
| Test saves (`content/test-saves`) | Yes: the rules change, and new maps if the saves use the latest generator. | Merge owner: `npm run test-saves`. |
| Balance | Yes, both for the structures and for AI garrison use. | Gate set on kamino, at O10 and close-out. |

## 8. Build plan

Each slice is about two hours of coder time. Risk tiers follow the user's table. Every sim slice keeps a Zero Hour test green and shows its new test failing without the change.

| # | Slice | Files owned | Depends on | Done when (observable) | Risk |
|---|---|---|---|---|---|
| O1 | `objective` component and hostility | new `packages/sim/src/objectives/{index,hostility}.ts`; `combat/targeting.ts` (one predicate); `parts/u2050.ts` (register); `packages/packs/src/simComponents2050.ts` (schema row); `packages/sim/src/index.ts` (export); new `docs/components/objective.md`; tests | none | Unit world with a synthetic objective: while unheld it acquires units of players 1 and 2. After `changeOwner(→1)` it acquires only player 2's. The weapon-set flag flips. `objectiveHolders` reports the owner. A stealthed, undetected unit is not acquired. A Zero Hour turret's targeting is unchanged. A save made mid-state round-trips. | Risky (shared targeting hot path, hashes) |
| O2 | Capture, recapture, defeat | `commands/availability.ts` (`capture2050`); `combat/claims.ts` (claim verdict); `victory/index.ts` (revert); tests | none | A Warden recaptures an enemy-held `capturable` structure. A Warden ordered at a neutral prop or supply dock is refused (this test fails on old code). A Levy claims an enemy-held objective. A defeated player's objective returns to player 0 alive. The Depot scenario passes. | Risky (victory, command verdict) |
| O6a | Analyser and generator placement | new `packages/mapkit/src/analyze/objectives.ts`, `generate/objectives.ts`; `generate/generate.ts` (stage 10 hook); `generate/frame.ts` (1.9.0 and setting); `content/maps/palettes/u2050.json`; tests | ids from section 2 | `npm run map -- generate --seed N --players 2/4/6/8 --report` shows the section 4 counts, each spread ≤ 5%, solar in the outskirts band, nothing within base pads. A 1.8.0 seed hashes as before. A 100-map fuzz subset passes. | Ordinary |
| O3 | Factory role | `objectives/factory.ts`; tests | O1 | The holder gets its faction's group every 60 s at its rally point. An unheld factory spawns nothing. Recapture switches the faction and restarts the clock. A `byGeneral` entry wins when present. A save made mid-period round-trips. | Ordinary |
| O5 | Garrisonable variants | new `tools/content/garrisons.json` and `tools/content/lib/garrisons.ts`; one call in `build-rules.ts`; `garrisoner` kind on the four infantry; a one-line prop-model alias in `apps/game/src/render` (picture area); rebuilt pack; scenarios in `packages/sim/scenarios/u2050/garrison/` | none | Scenarios: a Warden and a Partisan enter a neutral Police Station, it turns player 1's and fires out. Player 2's units auto-attack it. A Needle shot kills one rider. When the building dies the riders come out at 50% health. Evacuate works. A Phalanx is refused. | Ordinary |
| O7 | Core maps, 2-player, and kit helper | `tools/maps/hero/kit.ts` (helper); `calder-ford.ts`, `hollow-pines.ts`; their `content/maps/core/*` folders; `index.json` | O6a (analyser) | First, `maps:hero` reproduces each committed map unchanged. Then the analyser report shows the section 4 counts with spread ≤ 5% and garrison counts per section 3, and `maps:build` is clean. | Ordinary |
| O4 | Rules for the four structures | new `tools/content/objectives.json`, `tools/content/lib/objectives.ts`; one call in `build-rules.ts`; capture command options; placeholder rows in `tools/content/art-index.json`; rebuilt pack; scenarios in `packages/sim/scenarios/u2050/objectives/` plus their test | O1, O2, O3 | Scenarios on real content: the cannon hits players 1 and 2 before capture and only player 2 after player 1 takes it. The tower damages both, then heals player 1's damaged units and stops attacking. Solar pays player 1 40 every 10 s only after capture, then player 2 after recapture. The factory spawns each faction's group. A recapture flips each one. One `maps:ai` run on calder-ford finishes. | Ordinary |
| O8 | Core maps, 4-player | `ashgrove`, `marrowdyke`, `redcut`, `saltreach` (script and folder); `index.json` | O7 | As O7. | Ordinary |
| O9 | Core maps, 6-player | `brightmesa`, `coldwater`, `hollowmere`, `ironvale`; `index.json` | O7 | As O7. | Ordinary |
| O6b | Generator garrison swaps | `generate/objectives.ts` (garrison pass) | O6a, O5 | At 1.9.0, reports show 2 garrison buildings per start, by orbit, outside the pads. Fuzz subset passes. | Ordinary |
| O10 | AI contests objectives | new `aiplayer/doctrine/objectives.ts` plus a hook where ai-roster puts it (ai-roster area) | ai-roster D2 merged, O4 | In `maps:ai` on calder-ford and a generated 4-player map, every faction's AI (Kiln too) holds at least one objective by 10:00 in most games, and no unit idles under an unheld cannon. On the gate set, unfinished games are no higher than baseline and no pairing moves more than 14 points. | Risky (AI and balance gate) |
| O11 | Client: owner and state | `apps/game/src/render` (owner flag and ring, drone and misfire effects, minimap icons; picture area); `apps/game/src/ui` (info text, capture and lost notices, capture cursor only on what `capture2050` allows; lobby-manual area) | O4, O5; picture and lobby-manual merged | The brief's browser walkthrough on a 2-player core map and a generated 4-player map: each structure can be seen, acts as described before and after capture, changes hands on recapture, and the counts match. Occupied buildings show their owner. | Ordinary (designer) |
| O12 | Field Manual | `content/help/u2050` (lobby-manual area): the four structures, garrisoning | O4, O5 | Entries read true against the scenarios. | Trivial |
| — | Close-out (merge owner) | — | all | `npm run test:full` and `balance -- --gate` on kamino; test saves regenerated; 2050 hashes re-recorded. | — |

**Parallel groups (at most three at once):**
1. O1, O2, O6a. Their file sets do not overlap.
2. O3 (after O1), O5, and O7 (after O6a).
3. O4 (after O1 to O3), O8, O9.
4. O6b, then O12. O11 when picture and lobby-manual have merged. O10 when D2 has merged.

**Other tracks: the one-line agreements to post** (I did not post them; the merge owner relays):
- **combat:** "Damage from player 0 (an unheld objective) is never friendly fire. `friendlyFireBlocked` already passes it; please keep that. Objectives add one predicate to `canAutoTarget` and small edits to `combat/claims.ts` and `victory/index.ts`."
- **lobby-manual:** "Objectives adds an option, `capture2050`, in `buttonTargetVerdict` (`commands/availability.ts`), and the two capture command rows in `tools/content`. Field Manual entries come later (O12)."
- **ai-roster:** "Objectives' AI (O10) builds on D2, in a new `doctrine/objectives.ts`. Your capture rule already picks objectives up. Kiln needs a `holdToClaim` rule."
- **picture:** "Objectives needs a prop-model alias for `u2050.garrison.*` (O5) and, later, owner markers and objective effects (O11)."
- **generals:** "The factory reads `spawns[faction].byGeneral[general]` first. Holding is read from `objectiveHolders()` and `ownerChanged` (reason `capture`)."
- **art:** the list in section 9.

## 9. New art (for the `art` track)

| Item | Rough size (footprint × height, world units) | Moving parts | States |
|---|---|---|---|
| Misfiring cannon (`u2050.obj.MisfireCannon`) | 40 × 40 × 35. An old coastal gun on a concrete base. | Turret yaw, barrel pitch, recoil, a muzzle bone | Unheld: misfiring, with sparks, smoke, flickering warning lights and rust. Held: owner-colour band, steady lights. |
| Drone tower (`u2050.obj.DroneTower`) | 30 × 30 × 60. A mast with three drone docks. | 3 small drones (separate models) that orbit and sortie; a heal beam and an attack beam | Unheld: red sensors, drones attacking. Held: owner colour, drones healing. |
| War factory (`u2050.obj.WarFactory`) | 60 × 50 × 35 | A large roll-up door (opens on each spawn), an exit bone | Unheld: dormant and dark. Held: lit, owner colour. |
| Solar tower (`u2050.obj.SolarTower`) | 30 × 30 × 70. A tower with a circular solar array on top. It must read differently from the existing `prop.SolarArray`. | The array tracks slowly | Unheld: stowed and dim. Held: tracking, owner-colour ring. |
| Garrison marker | Small enough to sit on any civic roof | A flag or banner, and occupancy pips | Hidden when empty; owner colour when occupied. A rubble state for any candidate prop that has none. |
| Icons | — | — | 4 portraits or close-ups and 4 minimap icons for the structures. |

Placeholders until the art lands: O4 points the four art-index rows at existing models. Garrison variants use their prop's model.

How the four structures are built (v2, 2026-12-12, after solar.io asked whether they had as much detail as everything else; rebuilt 2026-12-13 from new concepts): the faction buildings' recipe. A concept render per structure made like every faction's (Wiro, Google Nano Banana 2.1 Advanced; `docs/skins/2050/neutral/art/`, URLs in `docs/skins/2050/neutral/concept-urls.txt`) goes through Tripo views, model and, for the cannon and the solar tower, segmentation, then `bl_unit.py`, all run by `python3 tools/skin-art/build_units.py run tools/skin-art/objectives-batch.json` (paid; it stops at each review). `python3 tools/skin-art/build_objectives.py [--only misfirecannon,...]` (Blender, no credits) then adds what the generator cannot make (`bl_objective_parts.py`: the lamps of each state, the three drones, the factory door and exit, the solar beacon), keys the clips and writes the pack `.scratch/objv2/candidates/u2050-objectives`; `npm run ship -- build --src .scratch/objv2/candidates --base packs/2050-dist ...` releases it. Review renders: `bl_objective_sheet.py`. The cannon never points down: it fires on anyone in range while unheld (solar.io, 2026-12-12), so its two states differ by colour and lamps only. The drone tower has no platforms; its drones are always in the air. The models are in metres, so their art-index rows take an art-scale of 4.5 (the 2050 units' world units a metre). Each has two visual states: `[]` (unheld) and `['captured']` (held), which hide each other's one-state parts. Clips: `dronetower.idle` (both states), `solartower.track` (held) and `solartower.rest` (unheld), and `warfactory.door` (the roll-up door, 4.8 s; not tied to a state, for the condition that opens the door on a spawn). Nodes: the cannon's `TURRET`, `BARREL`, `MUZZLE01`; the drones' `MUZZLE01` to `MUZZLE03` (under `DRONES` / `DRONE01` to `DRONE03`); the factory's `DOOR` and `EXIT01`; the solar tower's `ARRAY` (its tilt is in `ARRAY`'s own rotation; there is no `ARRAY_TILT` node).
Ownership, one rule on all four (2026-12-12 look pass): held, the hazard stripes, the orange and a wide band take the holder's colour (the body's team mask takes hue up to the stripes' yellow, `team_mask.hue_hi` 62 to 70; `TRIM_MESH`, a ring round the pad's top edge, on all four, wider on the drone tower and solar tower; `BAND_MESH`, a painted course round the body, on the cannon (on the factory a band stood off its stepped roof, so its wide pad trim and door rail carry it); the factory door's hazard rail), and the lamps turn white. Unheld shows the model's own paint, with no orange anywhere: the orange the mask covers is repainted hazard yellow (`glb_retint.py hazard`, the masks are made before it and do not change), and `TRIM_MESH` and `BAND_MESH` are yellow-and-black blocks whose yellow is the holder's paint; grey concrete and red lamps. That needs the game to pass no house colour for an unowned structure: `colorOf(0)` is grey today, which greys the stripes. The solar tower's concept is already tall with graphite panels, so the stem stretch (`glb_stretch.py`, `objective.stem`) and the panel retint (`glb_retint.py graphite`, `objective.panels`) are no longer used on it (both stay available). Its array is tilted toward the front at rest, so `solartower.track` adds no further tilt (`objective.tilt` 0; default 24 degrees) and only turns it about the vertical.

## 10. Open questions for solar.io (product intent; each has a default)

1. **Should Kiln's Levy and the Null Directive's Stalker also garrison, for fairness?** Default: yes. All four line infantry garrison (Warden, Partisan, Levy, Stalker), and no other unit does.
2. **Counts on 6- and 8-player maps.** Two of each cannot be equally far from every start once a map has 6 or 8 starts. Default: fairness wins, so 6-player maps get 3 of each and 8-player maps 4 of each. On 2-player maps the cannon sits alone in the centre and the other three come in pairs (solar.io's "at least one of each" holds).
3. **Can the structures be destroyed?** Default: no. They only change hands, and they go back to neutral and hostile when their holder is eliminated.
4. **The first-game map (`s1-first-light`).** Default: no structures there until the guided first game decides otherwise.
5. **The drain half of "two structures".** Default: one drone tower now. A draining mast can be added later as a second `objective` role with no rework.

## solar.io's answers to the open questions (2026-12-12)

1. **Who garrisons:** all four line infantry (Warden, Partisan, Levy, Stalker); no other unit.
2. **Counts on large maps:** fairness first: 3 of each on 6-player maps, 4 of each on 8-player maps.
3. **Destroying the structures:** no. They only change hands, and return to neutral when their holder is eliminated.
4. **The drone tower, in his words:** "The tower should always attack everyone except for whoever captured it. Once captured it will still attack other factions, but also heal the faction that captured it." This replaces the earlier reading (attack until captured, then heal only): a held drone tower keeps its attack, aimed at everyone not on the holder's side, and heals the holder's side. One tower; no second draining structure.
5. **`s1-first-light`:** not asked; the default stands (no structures on the first-game map).

## Merge-owner ruling of 2026-12-12 (overridable by solar.io): the Levy claims the two armed structures in 10 seconds

solar.io's request, on the drone tower: "The tower should always attack everyone except for whoever captured it." His design is that every faction's infantry can capture every structure. The merge owner's ruling, which solar.io can overrule: the Levy's claim takes **10 seconds on the cannon and the drone tower**, the two armed structures, and still 30 on the war factory and the solar tower.

- **Why.** An unheld drone tower deals 36 damage a second and kills a Levy (125 health) in about 3.5 seconds, and a 30-second claim needs the Levy to stand beside it that long: about 9 Levies' worth of lives. The other factions capture in seconds and need 2 or 3 soldiers. At 10 seconds Kiln needs about 3 Levies, the same as the Fray Partisan. (Measured on the real rules: with four Levies standing beside the tower at the start, one is dead before the press at tick 196 and one is left to finish at tick 495; with three the tower wins.)
- **How.** The time is data on the structure: the `objective` component's optional `claimSeconds` (cannon and drone tower: 10; the factory and the solar tower say nothing). A claim opened on a structure takes `claimSeconds` when it has one and the Levy's own `seconds` (30) when it does not. Claim Crews still halves whichever it is (5 s on the armed two). Contest, drain and the rest of hold-to-claim are unchanged. `tools/content/objectives.json` carries the numbers.
- **Zero Hour.** Unchanged: `holdToClaim` and `objective` are 2050-only components, and no Zero Hour pack carries either, so no Zero Hour rule or hash can move.
