# 2050 go-forward plan: from pet project to a game people enjoy

Status: plan. solar.io's decisions of 2026-12-12 (review page "Threat Command 2050: go-forward plan, 43 decisions", answered 16:52 CST) are recorded in section 1. The page and its sources are kept in the go-forward review folder of 2026-12-12, outside the repo. The outside reviews it consolidates are in `agent-feedback/`.

Brief (solar.io, 2026-12-12): "The goal is to move this from a pet project to something people will really enjoy playing." And: "I want to break this up over multiple sessions running multiple agents. I have a lot of extra usage available right now so it's a good idea to push the concurrency."

## 1. Decisions

Where a line carries a quote, that is solar.io's comment on the card.

### Phase 1: solid

| id | item | decision |
|---|---|---|
| A1 | Bug batch, 16 defects | Do it |
| A2 | Units that do not fight back | Do it |
| A3 | Prove the picture stays up (soak on aeryn) | Do it |
| A4 | Field Manual truth pass | Do it. "We should figure out if the features are something we should build or not. They may be good ideas that were never completed." Each promised-but-missing feature is sorted into build or cut and sent to solar.io as a card; builds go into the faction passes. |
| A5 | Dart with Tungsten Rounds retune | **Dropped.** Brought back only if the harness flags it once the AI buys the upgrade on time. |
| A6 | Late-game slowdown in the sim | Do it |
| A7 | Models for the Audit and the Veto | Do it |
| A8 | Split the test suite into fast and slow | Do it, first |
| A9 | Small setup and lobby fixes | Do it. "There is one dock that argent can get to, but not other players. I'm ok with that." Saltreach stays as it is. |

### Phase 2: every unit earns its place

| id | item | decision |
|---|---|---|
| B1 | Capturable neutral structures | Add four, solar.io's set: a capturable gun emplacement ("some type of cannon or other offensive/defence capturable unit"), a station that heals the units of whoever holds it or drains the others, a neutral factory "that releases units related to whoever controls it", and slow income generators. |
| B2 | Anti-air units with no aircraft to shoot | Point defence |
| B3 | Mite Tap does not work on Fray | Do it |
| B4 | Mire does nothing to machines | Do it |
| B5 | Kiln's Defensive mode | Cool defences |
| B6 | Nanite Cloud is weak | Do it, solar.io's way: "make the cloud wider and increase the damage so it is meaningful." No armour rule. |
| B7 | Second rank choice for Fray and Null Directive | Wait for doctrines. "I think we need to go back through the promotions as a whole. I have primarily played as agent and I don't even bother with them because they weren't meaningful." Promotions are rebuilt inside the generals design (section 3). |
| B8 | Hacking overhead | Simplify the upgrades |
| C1 | Argent pass | Starred items only |
| C2 | Kiln pass | Starred items only |
| C3 | Fray pass | Starred items only |
| C4 | Null Directive pass: abilities that spend power | The whole pass |
| C5 | Null Directive ranged siege unit | Add the siege walker. "The null directive units all look too small compared to there units... Making them a little larger could add a cool factor to that faction." Scale the faction's models up. |
| C6 | Roster size | Upgrade, cut three (Sweeper, Barricade, Scrapyard) |
| C7 | Price and stat outliers, on the harness | Do it, **after D2** (the harness only measures what the AI builds) |

### Phase 3: reasons to come back

| id | item | decision |
|---|---|---|
| D1 | A guided first game | Do it |
| D2 | The AI plays the whole roster | Do it. Moved up to start with Phase 1: see section 5. |
| D3 | AI personalities | Four, after D2. "In zero hour some of this was driven by unit changes... the air force general got 2-3 specific units, lost 1-2, and the health and damage changed to favor air units. Players got to choose these different generals as well." |
| D4 | Doctrines | Three per faction. "I think is ok to keep these selections at before the start. Please see my note on D3 on this because they relate." D3, D4, B7 and E6 are one design: generals (section 3). |
| D5 | Ways to win | Surrender, Decapitation, Domination |
| D6 | Superweapons you can see coming and see land | Do it. "For any superweapon I want the shield to clear where the action is taking place": the base shield (`docs/plans/base-shield.md`) opens over the target area for the strike so both sides see it land. Built (`docs/plans/base-shield-strike-hole.md`): the Nanite Cloud, Contagion and Deep Bore each open the shield for their owner and allies, 1.25 times the strike radius, for the strike and 5 s after. |
| D7 | Units worth keeping alive | Kill counts, markings, MVP. "I think the visual aspect could be really cool for something other than the military rankings": veterancy is shown by a look per faction instead of chevrons (Argent gold trim and a brighter Mesh ring, Kiln glowing vents and scorched plating, Fray bolted-on trophies and paint, Null Directive extra lights and antennae). |
| D8 | Challenge scenarios | Do it |
| D9 | Replays | Do it |
| D10 | Profile, history and medals | Do it |
| D11 | Sound for moving units | Do it |
| E4 | Weather and battlefield events | A cheap variety pass only: "change the coloring to be more of a sunset... Some color shading, background sounds, and a few background visuals could give us a little more variety without redoing all our 3d models." |

### After Phase 3

| id | item | decision |
|---|---|---|
| E7 | Other people play | After Phase 3 |
| E2 | Campaign | After everything else, before multiplayer. "I think Campaigns are a better investment." |
| E1 | Multiplayer | Last. "If we don't have enough players there is no one to play against anyhow." |
| E3 | Destruction that changes the map | Later |
| E5 | Modular bases | Dropped |
| E6 | One extraordinary mechanic per faction | Folded into the generals |
| F1 | Phase order | Solid, units, replay |

## 2. Order

1. Phase 1 (solid) and D2 (AI roster), in parallel.
2. Phase 2 (units, map objectives), then C7 on a harness whose AI builds everything.
3. Phase 3 (generals and promotions, first game, victory modes, challenges, replays, profile, audio, variety).
4. Other people play.
5. Campaign.
6. Multiplayer.

## 3. Generals: the one large design item

D3 + D4 + B7 + E6. Three generals per faction, picked in the lobby before the match. Each adds two or three units, removes one or two, and tilts health and damage toward its style. Computer players pick a general and play to it, which is what gives them a personality. Promotions are rebuilt in the same design so that each rank is a choice worth making; today's Defensive and Aggressive mode units move into a general.

This reverses "path picked at first promotion" (`docs/plans/2050-originality.md` §8, solar.io 2026-10-26); solar.io's comment on D4 above is the newer decision.

The design is written first and goes to solar.io as a decision page (12 generals, the promotion ladder) before any build. It grows the unit count, so the art track needs the list early.

## 4. How the work runs

- **Tracks.** Each track is its own session in its own channel (`~/.buzz/tools/fork-track`), with its own worktree and branch, running its own coders and testers. Tracks are split by subsystem so two never edit the same files.
- **One merge owner.** Every track reports back in the Threat_Command channel with its branch, the commit it tested and what it ran. The main session reviews and merges; a track never merges to main and never deploys.
- **Generated files.** A track edits the authored sources (`docs/skins/2050/*.json`, rules sources) and rebuilds the pack in its branch when it needs to. Test saves and recorded hashes are regenerated once at merge, by the merge owner, from the merged tree, never hand-merged.
- **Tests.** While iterating, the tests of the package touched. After A8: `npm test` (the fast run) per change, and `npm run test:gate` (the slow list, the AI matches among it) at merge. Before reporting, `npm run test:full` (both) once on the commit being handed over. A bug fix shows its test failing on the old code.
- **Balance.** A change that moves stats or AI behaviour is judged on the gate set (`npm run balance -- --gate`, 768 games, about 30 minutes at 12 jobs on hoth), not on smaller sets, per `docs/plans/2050-fi8-balance.md` §3.
- **Standing rules** from `AGENTS.md` hold in every track: no EA data in git, nothing written to the Zero Hour install, Zero Hour hashes do not move, shippable licences only, `Signed-off-by: solar.io` and no other attribution, a `changes/` entry where the repo asks for one.
- **Production.** Nothing goes to bespin without solar.io asking for it.

## 5. Tracks

### Wave 1, starting now

| track | items | owns |
|---|---|---|
| `combat` | A2, and the sim-side defects of A1 | `packages/sim` outside AI and vision |
| `picture` | A3, and the render-side defects of A1 | `apps/game/src/render`, the aeryn soak |
| `perf-tests` | A8 first, then A6 | test configuration; aura and world-scan code in the sim (agreed file by file with `combat`) |
| `lobby-manual` | A9, A4 (the fixes, the generated lines, the three checks), the UI defects of A1 | `apps/game/src/ui`, `docs/skins/2050` help text, `content/help/u2050` |
| `ai-roster` | D2, the AI defects of A1 | 2050 AI code and `skirmishAi.json` |
| main session | generals and promotions design, B1 structure spec, A4 build-or-cut card, merges | `docs/plans` |

Art (A7, the Null Directive scale-up, then the siege walker and the four capturable structures) starts as the sixth track when one of the five lands.

D2 starts now, ahead of its phase, because the balance harness measures only what the computer builds. On 2026-12-12, at `0b4690e9`, 192 normal games showed 27 units and buildings never built and five powers never fired (Blind, Recall, Ghost Army, Conscription, Smoke Line), with Kiln and Null Directive holding 64% and 55% of their money idle (`.scratch/balance/2026-12-12T21-59-18/report.md`).

### Wave 2: Phase 2, as wave 1 tracks land

| track | items |
|---|---|
| `objectives` | B1: rules, placement on the core maps and in the generator, the AI contesting them |
| `argent` | C1, B2, B6 |
| `kiln` | C2, B5 |
| `fray` | C3, B4 |
| `null` | C4, C5, B3 |
| `hacking-roster` | B8, C6 |
| `art` | models for the above |
| last | C7 on the gate set |

Wave 2 as it runs (2026-12-14). solar.io, 16:22, asked what to build next: "Phase 2 unit passes next". He had asked at 16:18 to slow down on the Anthropic account until Tuesday morning, so the builds run on GPT - Sol 6.2 and the merge owner reviews and merges.

- `objectives`: on main (`db0f2fd94`); the towers and cannons moved onto the key routes on all ten core maps (`5688c3209`, Ironvale `099ffa010`). The generator places them on the routes since 1.10.0 to 1.12.0 (`abfdde3b9`).
- `kiln` and `null`: assigned to Sol on 2026-12-14, in parallel, each handed over item by item.
  - `kiln` item 1, the Brand, is on main (`b61c181aa`): the jet scorches enemy ground units within 12 of its target (3 flame, the target still takes 6) and Thermal Purge spends all stored heat in one blast (0.4 flame per point of heat inside 50, reload 12 seconds). The manual's "wall of fire" line is replaced by what the unit does. Open on `kiln`: Pyre Slag, Thresher, Splicer, Rotary Turret, B5, Breaker thermite, Fusion Furnace, Levy and Ram.
  - `null`, the Spindle's High-Draw mode, is on main (`3e5fb14fc`): a toggle that costs 2 extra power, extends its range from 230 to 322 and trades infantry damage for damage to light vehicles and structures. Every High-Draw mode on a grid switches off before a brown-out tier is worked out, and recovery does not turn it back on.
- `fray` and `argent`: running since 2026-12-14 evening in their own channels, each item handed over alone.
  - `fray` item 8, the Ark, is on main (`65c9dcf6f`): its riders are thrown clear and unhurt when it is destroyed, as the Field Manual says.
- `hacking-roster`: after `kiln` and `null` are on main, because it edits every faction's upgrade list and the AI plans.
- Play notes from solar.io queue behind the passes unless he marks one to do now.

### Wave 3: Phase 3

| track | items |
|---|---|
| `generals` | the build of section 3, one sub-track per faction |
| `first-game` | D1, D8 |
| `victory` | D5, D6 |
| `replays-profile` | D9, D10 |
| `feel` | D7, D11, E4 |

D9, D10 and D11 touch nothing in waves 1 and 2 and can be pulled forward when a slot is free.

## 6. Estimates, in agent time

| phase | work | wall time at five to six tracks |
|---|---|---|
| 1 plus D2 | about 20 agent-days | 3 to 4 days |
| 2 | about 50 agent-days | 8 to 10 days |
| 3 | about 75 agent-days (generals add units and art) | 12 to 14 days |

The merge owner is the limit on concurrency, not the coders.

## 7. Done when

- **Phase 1:** every A1 defect has a test that failed before its fix; solar.io's "units do not fight back" cases are reproduced in scenarios and pass; one clean long soak on aeryn at solar.io's load; the manual holds no promise the game does not keep; the fast test run takes minutes; a late six-player save holds its tick time.
- **D2:** on the gate set no buildable unit or building is "never built" and no power is "never fired", and idle money is under 25% for every faction.
- **Phase 2:** every unit has a job no other unit does better at its price; all six cross pairings are inside 40 to 60% on the gate set and unfinished games are at most 3%.
- **Phase 3:** a new player finishes the guided first game without the manual; a match can be surrendered, replayed and found in the history; each faction has three generals that play differently in the harness.

## 8. Added by solar.io after the first page (2026-12-12, evening)

| item | solar.io | where it runs |
|---|---|---|
| Units stacking on one spot | "Multiple units should not occupy the exact same spot. For example, argent mantis will sit in the exact same spot when created. Then, when an enemy fires they all get damage at the same time." | `combat` |
| Friendly fire | "I think we should ignore friendly fire. Wrecks should be able to be destroyed by anyone though." | `combat` |
| Field Guide pictures | "In the field guide there are no pictures next to the description of the units. That should be fixed." | `lobby-manual` |
| Base shield look | "I want the fog of war to only be around each faction, but the UI design of the shield looks a little odd." The rule stays; three looks (fog patch, energy dome, signal static) are built behind `?shieldlook=` for solar.io to pick from screenshots. | branch `track/shield-look` |
| Generals, promotions, capturable structures | Decided on the second page: `docs/plans/2050-generals.md`. | `generals-argent`, `objectives`, `art` |
| Airfields | Too large, aircraft sink to the ground, production past four aircraft appears broken; any number owned, four rearm at a time. | `generals-argent` |

Tracks added the same evening: `generals-argent` (the Argent proof, the five-rank ladder, airfields), `objectives` (the four capturable structures), `art` (Audit and Veto, larger Null Directive units, turret nodes on the Sabre, Anvil and Vigil, models for the capturable structures and Argent's general units).

Found by the `picture` track on the first evening: test saves refuse to load in a browser on main `afbc61c06` ("the world diverged by tick 300") while the headless check passes. The fix and a check of the page's own start path are with that track.

## 9. solar.io's later decisions (2026-12-12, night)

### Field Manual: build or cut

The manual promised things the game does not do. solar.io picked, line by line, whether to build the behaviour or cut the line.

| build (faction pass in wave 2 unless a track is named) | solar.io |
|---|---|
| Kite detects stealth; Vigil point defence; Conductor Swarm Expansion (Drone Plating and Rapid Fabrication are cut); Mender heals passengers | Build. Running in `generals-argent` as slice C2. |
| Comet | Build. "I think it should be able to drop bombs without getting hit. After it drops the bombs it could be hit though. There should be upgrades for armor that applies to all aircraft that would help it get back." Protected again on each sortie. Argent pass, with the Skyward general. |
| Breaker thermite, Brand fire wall, Pyre heat zone, Fusion Furnace explodes, Levy and Ram crowd bonus | Build. `kiln`. |
| Fabricator is the fastest factory | Build. `null`. |
| Warden and Partisan garrison buildings | Build, against the recommendation to cut. All four line infantry garrison (Warden, Partisan, Levy, Stalker). `objectives`, slice O5. |
| Ark | Riders are thrown clear when it is destroyed. `fray`. |

Cut from the manual (`lobby-manual`): Lancer laser paint, Lumen ground paint, Mantis salvo racks, Kiln broadcast networks, Vesper vehicle disable, Razor rider swap, Rattler rocket upgrade, Hideout hole, Ark bunker, Hailstorm "crowd of soldiers", Herald wording, Auger escort. Mire drops the Spike. Ghost Army keeps its decoys; the line saying decoys cannot be targeted is fixed.

### Generals and promotions

| question | solar.io |
|---|---|
| A general's new units | Arrive as a rank 2 card |
| Capstone at rank 5 | One of three |
| A random AI general | No: the AI always plays a real general |
| Conductor upgrades | Swarm Expansion for all Argent; the other two become Netrunner cards |
| Ranks 4 and 5 for factions without a finished ladder | Take a card they passed over earlier |
| Airfields | Any number owned; four aircraft rearm or repair at a time; smaller, and aircraft rest on top |

### Capturable structures

| question | solar.io |
|---|---|
| Can they be destroyed | No, they only change hands |
| Drone tower | "The tower should always attack everyone except for whoever captured it. Once captured it will still attack other factions, but also heal the faction that captured it." |
| Count on big maps | Fair: 3 of each on 6-player maps, 4 of each on 8-player maps |
| Garrison | All four line infantry |

### Smaller picks

| item | solar.io |
|---|---|
| Base shield look | Energy dome in the owner's colour, at the most see-through of three steps (`DOME_SEE_THROUGH = 0.9`). On main. |
| Easy help in a mixed match | "Only against the Easy AI itself": the bonus applies per opponent, not from the weakest AI in the match. The rule is written in `docs/decisions.md` (2026-12-12). |
| Concurrency | Hold at eight tracks, add none. On provider concurrency errors, cut tracks to one coder each before pausing a track. |
| Balance | "With all of the changes the balances will have to be run again." The gate runs after every merge that changes rules or the AI; C7 tuning comes last. |

### Rulings by the merge owner (override freely)

- **Vigil point defence** guards its neighbours rather than itself, so it is not a copy of the Zero Hour Paladin; the originality ratchet stays at 0.
- **Null Directive movement** follows the models: the Mandate, Tote and Herald walk on legs, the Auger runs on tracks. Speeds stay as they are. `null` pass.
- **The neutral cannon does not fire into a standing base shield**, whoever owns the shield.
- **Tests:** `npm test` is the fast set, `npm run test:gate` the slow list, `npm run test:full` both. Merges run the full set once on the merged tree.

## 10. What is on main (reconciled 2026-12-13 12:15, main `5f2bfb48b`)

Written by the merge owner after the merges. Proof for each merge is in `logs/verification.log` under its date.

| item | what landed | merge on main |
|---|---|---|
| A8 | test suite split into a fast run and a gate | `5bd85daa7` |
| A2, sim side of A1 | units fight back, walls stop instant shots, stacked aircraft spread, friendly fire off, wrecks can be destroyed | `ade9cf836` |
| A6 | cheaper victim search and aura sweeps, tick bench tool | `c7c5c368e` |
| A3 | soak on solar.io's Mac; resolution no longer drops for memory; the game climbs back to full resolution after a second loaded save | `2ca4c3e60`, `d65f76367`, `5a92162ad` |
| A9, A4, UI side of A1 | lobby defaults, superweapon limit, hidden-unit cue, rank needed for Ghost Army and Hardline, Mine Sweep buttons cut, Field Manual pictures and generated facts | `946b2e903` (pins repaired in `5e675944a`) |
| section 8, Easy help | Easy and Easiest help is aimed at that AI alone in a mixed match; the Field Manual says what it gives | `0f76f707c`, `d54cab4d7` |
| D6, shield part | the base shield opens where Nanite Cloud, Contagion or Deep Bore lands | `0f76f707c` |
| D2, AI side of A1 | the AI builds and uses the whole roster, buys upgrades, fires every power | `b510a9535` |
| speed | Hardline lookup, shield lookup (1.8% to 0.5% of a tick on the late save) | `0f76f707c`, `5a92162ad` |
| speed, doctrine steps A to D | the AI doctrine reads each enemy's own object list, builds the tap threat picture and the neutral list on first use, keeps one unit-power list per AI and sorts only the sources due that tick; the hot status checks read a resolved bit (26.6 ms to 23.8 ms CPU per tick on the late six-player save; 673 scenario results identical) | `9d972ba33` |
| solar.io, "units walk away under fire" | a turreted 2050 vehicle keeps firing while it obeys a move order (twelve vehicles); turret pivots re-rigged on eight | `9ab0d8733` |
| A7 | the Audit and the Veto drawn as their own models (pack `u2050-null-directive-ext`, rebuilt from Wiro pictures and Tripo models) | `a212032b3`, `de131c3b2` |
| large groups | a 2050 group move gives every unit a goal spot of its own (the search looks at up to 2,500 cells) | `ceb5ab781` |
| tests | 300 s limit on six slow whole-match tests; the Blackout match re-pinned to seed 10; the tech-structure seed set re-pinned to 2, 4, 5 | `e77848b69`, `50e15a731`, `38e053880` |
| D3, D4 | Argent generals: Skyward, Hardlight and Netrunner, picked in the lobby; five ranks with three cards at each rank-up; airfields as refill stations with a waiting line; the Talon, Stratos, Rookery and Canopy with their own models (pack `u2050-argent-generals`); the computer plays each general | `4a8818eb6`, `731a6b48e`, `b5f003974` (on main as `38e053880`) |
| small fix | a stalled art download is abandoned after 30 s and asked for again every minute while the match runs | `5f2bfb48b` |
| Skyward | the Stratos carries a gun (7 damage, range 190, every 0.4 s, ground units and drones; two muzzles firing in turn; fires on the move) and Skyward no longer builds the Kite; the computer playing Skyward against Kiln went from 33.3% to 44.8% over 96 matched games | `5ec84e375` |
| airfields | every 2050 airfield holds up to 10 aircraft and services 4 at a time: aircraft needing repair or ammo take a pad ahead of ones only parking, the rest wait in the air, the 11th purchase is refused, and aircraft of a lost field move to a friendly field with room; the airfield's panel shows aircraft and pads in use (`airfieldTen.test.ts`). All 768 balance games kept their winner | `3d5221848` |
| walk cycles | a 2050 walker's walk cycle follows its ground speed and drawn size, so a planted foot stays put (before, an infantryman's feet slid about 25 of his 34 world units a second); it stops with Pause, plays one tick on Step and follows 0.5x / 1x / 2x. The cycle is capped at 4 a second at normal speed (`WALK_CYCLES_PER_SECOND_MAX`), which holds the Mite, Tick, Herald and Spindle below a flicker and leaves their feet some slip; the other 24 walkers are planted. Render only, no sim speed or art changed | `423465de4` |
| Hardlight AI | the computer playing Hardlight buys Standard Argent's defences (its own fortress steps are gone: 9 Relay Pylons, 4 Interceptors, 2 Rail Batteries, the two-entry front ring); Canopy teams, cards, the 20% defence discount and unit stats are unchanged, and a human Hardlight player is not affected. Over 96 matched games a row: against Standard Argent 29.0% to 44.2%, Kiln 92.6% to 52.7%, Null Directive 86.5% to 56.8%, Fray 55.2% to 57.3% (solar.io, 2026-12-13, "Make it the real change"). The 12 test saves are regenerated. Stand Fast is still used (a press in 40 of 384 games against 52 before) and the Argent use gate has a fixed six-game Defensive Kiln row that proves it | `b4bff4e2f` |
| D7 | a selected unit of your own shows its kills in the panel; the score screen names a most valuable unit per side (a fallen unit can earn it); a veteran 2050 unit wears a look per faction instead of chevrons, one fitted mesh per veteran unit, measured from its hull (first pass: Kiln and Fray marks are plain blocks and want a refinement) | `56b68691e` |
| D9 | a finished skirmish is kept as a replay (the last 20); Replays opens from the main menu and the score screen; playback has pause, four speeds, a scrub bar, a view per player or of everything, a free camera and an exit | `a5370f5f9` |
| D7, veteran look | the fitted per-faction veteran mesh is removed again (solar.io: no change to the units); overhead chevrons are back until the hover marker he picks is built | `240096bc2` |
| B1, objectives | four capturable structures on the 2050 maps (Solar Tower pays its holder $40 every 10 s; War Factory sends its holder a group of that faction's units every 60 s; Drone Tower heals and repairs its holder's infantry and vehicles; Misfire Cannon fires for its holder), hostile to everyone until held and never destroyed; neutral buildings that infantry can occupy; holder ring, claim arc, notices, capture cursor and minimap marks; the computer claims and retakes them; the four models rebuilt from Wiro pictures and Tripo models (pack `u2050-objectives`) | `db0f2fd94` |
| Airfields | the Flight Deck and the Airstrip rebuilt small, four round pads each (the Airstrip built at 127 long: 124 to 126 does not clear a parked Flint); on these two airfields a fixed-wing jet rises straight up off its pad, flies, and comes straight down onto it, and jets ordered up together lift about half a second apart; helicopters, the Flint's rough-field landing and every Zero Hour airfield are unchanged | `81a613c96` |
| D11 | moving 2050 units make a sound: six looping sounds by how a unit moves (tracked, wheeled, walker, infantry steps, hover, jet), pitched 0.75 to 1.20 by its speed, quieter and narrower when the camera is zoomed out, silent in fog, when paused and off screen; at most four play at once inside the six ambient slots, so combat sounds are never pushed out. The Forward Relay's beam has a firing sound and a shot-down sting when it kills a visible missile; the Shade's dive has a missile impact. The recordings are edits of existing CC0 and CC BY 4.0 sounds (credited in `content/packs/u2050-audio/CREDITS.md`); tread clatter and rotors have no recording of their own yet | `b18096338` |
| E4 | every 2050 map has one of three looks, fixed per map by its id: clear morning, sunset (the golden look, now a stronger orange with long shadows) or overcast haze; a quiet background sound goes with each and stops on pause, at the score screen and in the menus. Of the ten core maps five are clear (Coldwater Basin, Hollow Pines, Marrowdyke, Redcut Quarry, Saltreach), three sunset (Ashgrove Interchange, Calder Ford, Ironvale Yards) and two haze (Brightmesa, Hollowmere). Before this every map was golden (solar.io, 2026-12-05). `?atmos=clear|golden|haze` previews one look, `?atmos=off` turns it off. Not in it: new background visuals | `13eadf820` |
| Objectives on the key routes | solar.io, 2026-12-14: "the drone tower and cannon need to be right on key paths to be effective." On nine of the ten core maps the Drone Towers and Misfire Cannons moved onto the shortest drivable routes between neighbouring bases: 39 of 42 such routes now pass a tower or a cannon, up from 10. Ashgrove's underpass decks moved 16 and its street bend 20 to make room. Ironvale followed at `099ffa010` (on its odd rails the Drone Tower and the War Factory swapped bays, the outer recess grew to fit the factory): 42 of 42. Open: generated maps still place by the old rule; on the 4 and 6 player maps the route through the middle to the opposite base passes an armed structure only on Saltreach | `5688c3209` |

A1, recounted against main on 2026-12-13: every defect named in the track briefs has its fix or its test on main.

| defect | commit |
|---|---|
| Hail: Flak Kit repeated the Piercer Kit's bonus | `eb6076ae3` |
| a perched Mantis lifted off while harpooned | `2da870c64` |
| disabled units kept working: Mesh, jam and Faraday auras; Shrike reload; Flint rearm; Deep Bore | `c5fa2b12b`, `c81bfce7b`, `bd5132f36`, `26cc9223b` |
| disabled point defence | test `packages/sim/tests/combat/pointDefenseDisabled.test.ts` |
| Tap ignored Plasma Injectors; double-drained a leased Reactor | `8a40da471`, `fa31cb3c0` |
| Forge Works immune to EMP | `2fcb862d5` |
| Snoop carried an infantry-only component | `3afbd169e` |
| overlapping Contagion cleared early | `8acdb1354` |
| shift-queued attack-move replaced the queue | `6751d054a` |
| AI bought Mires against the Null Directive | `d39343578` |
| AI never flushed a Tap | test `952e942de` shows the shipped Null Directive plan flushing an enemy Tap; hacker flush budget fixed in `6c1bdd7ff` |
| AI aimed Blind at units it had not seen | `b13117100` |
| Easy help followed the weakest AI in a mixed match | merge `0f76f707c` |
| Ghost Army and Hardline usable below their rank | `98d80c031`, `57efb1e5c` |
| Economy page showed the wrong start money | `10a00c8d4` |
| Mine Sweep buttons with no mines in the game | `b3b6e2f87` |

The plan counts sixteen; the briefs name the rows above. No render-side A1 defect was written into the picture brief, so if the sixteenth was one, it is not accounted for here.

Balance on main before the generals, AI against AI (768 games, Defensive, $10,000, 2026-12-13, after the large-group fix): Argent 30.0%, Fray 57.3%, Kiln 53.0%, Null Directive 59.7%; 48 games reach the 30-minute cap. Argent against Kiln fell from 54% to 25% (28% after the turret merge) when Hardline began to need its rank (the AI had been using it without the card, about 20 points) and the Mine Sweep buttons were cut (5 to 9 points); both changes are intended, so this is an item for the final balance pass (C7), not a defect.

Balance with the generals (hand-over run on `123e4a81a`, 96 games a row, Argent's win rate). The target of 40 to 60% is not met; the merge went ahead so the balance pass can work on main:

| side | v Fray | v Kiln | v Null Directive | v Standard Argent |
|---|---|---|---|---|
| Standard | 37.5% | 39.4% | 20.8% | |
| Skyward | 36.8% | 33.3% | 26.0% | 41.1% |
| Hardlight | 55.2% | 92.6% | 86.5% | 29.0% |
| Netrunner | 41.7% | 83.3% | 50.0% | 41.7% |

Since that run, 96 matched games a row: Skyward against Kiln 44.8% with the armed Stratos (`5ec84e375`); Hardlight 57.3% / 52.7% / 56.8% / 44.2% in the table's column order with Standard's defence orders (`b4bff4e2f`). The cause of Hardlight's 29.0% was the computer's purchases, not a stat: about $6.0k on defences by minute 10 where Standard spends $3.5k.

Known fault found on the way: the 2050 AI waits about four minutes when an enemy unit stands on its build site (Standard Argent against Fray, sim seed 3: Ops Center refused at 3:04, placed at 7:19). Sim seed 3 is out of `packages/mapkit/tests/techBuildings.test.ts` until it is fixed. Fixed in `2d9bcd940`: after 30 seconds of refusal the AI builds on the nearest safe legal spot; sim seed 3 is back for the Ops Center deadline.

Not on main yet:

- The generals balance pass: Hardlight is done (above); Standard, Skyward and Netrunner rows outside 40 to 60% remain.
- `debugCommands` off in the shipped host; the top bar at 390 px; the AI's blocked build site; the Sentinel's slab about 15 degrees off square.
- Phase 2 and Phase 3 items not named above.

Art made with a local image model on 2026-12-12 was ruled out by solar.io and rebuilt from Wiro pictures and Tripo models (1,520 Tripo credits).

Dev (`hoth`, port 7111) runs main with content release `2026.12.14-2`. Bespin is unchanged.

