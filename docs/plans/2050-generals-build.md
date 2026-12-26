# 2050 generals: how they are built (Argent first)

Status: build design for track `generals-argent`. The product design is `docs/plans/2050-generals.md` (decided by solar.io, 2026-12-12) with his later notes in `docs/plans/2050-go-forward.md` section 8. This page decides how it is built and splits the build into slices. Names of new units, cards and upgrades are placeholders; every number is a starting point for the balance harness.

## The shape in one paragraph

A general is **a player upgrade granted at tick 0**, exactly as today's Defensive and Aggressive modes are. Everything a general does hangs off that one upgrade with machinery that mostly exists: object prerequisites add units, a new negative prerequisite removes them, a command-set swap on the factory changes the bar, `upgrade.*` components and a new `playerEffects` block on the upgrade apply the tilt, and a per-general ladder of purchase sets on the faction gives it its own cards. The authored source is one data file per faction's generals; the content toolchain compiles it into the rules pack. The sim learns six small, optional, data-gated things and nothing about any particular general, so the other nine generals are data. Zero Hour's packs never write the new fields, so its rules, behaviour and hashes do not move.

Rejected: a first-class `PlayerState.general` with a `GeneralDef` the sim interprets (adds/removes/tilt evaluated in code). It would duplicate what upgrades already do (hashing, saves, scenarios, the upgrade mux, the AI's prerequisite checks) and give every effect two code paths.

## 1. Data model

### Authored source

`tools/content/generals.json` (new, ours alone), one entry per general:

| field | meaning |
|---|---|
| `key` | `skyward`; what the lobby, a save, a URL and the harness call it |
| `faction` | `argent` (faction slug) |
| `label`, `tagline`, `desc` | lobby and Field Manual words |
| `adds` | `[{ "slug": "talon", "from": "start" }, { "slug": "stratos", "from": "card" }]`; an existing entry (`forward-relay`) or a new one in the faction document |
| `removes` | `["vigil", "longbow"]` |
| `grants` | upgrade-hung effects on existing objects, in the same form as `assignments.json` `upgrades` mappings (this is how the armed Relay Pylon moves from `Mode Defensive` to Hardlight) |
| `tilt` | the closed vocabulary below |
| `cards` | `{ "2": [...], "3": [...], "4": [...], "5": [...] }`, three card names per rank, each a power, a unit (`unit:<slug>`) or a trait defined in the file's `traits` table |
| `ai` | `{ "style": "raider", "buildOrder": "argent.skyward" }` |

**Standard** is not an entry. It is the faction with no general upgrade: today's full roster, the faction document's own promotion rows, no tilt.

### Tilt vocabulary (closed list; covers all twelve tilts in the design)

| tilt | compiled to | needed by |
|---|---|---|
| `health: [{ kinds or objects, percent }]` | `upgrade.maxHealth` on each matching template, triggered by the general's upgrade (exists) | Skyward, Ironclad, Firestorm, Colossus, Grid |
| `cost: [...]` | `playerEffects.cost` on the upgrade (new, section 3) | all twelve |
| `buildTime: [...]` | `playerEffects.buildTime` (new) | Hardlight |
| `speed: [...]` | `upgrade.locomotorSet` or a speed factor; built when Ironclad needs it | Ironclad |
| `quantity: { object: n }` | the production quantity the toolchain already writes (`effects.quantity`) | The Host, Swarm |
| `factors: { "mesh.reach": 1.25, ... }` | `playerEffects.factors`: named per-player multipliers a faction mechanic reads (new) | Skyward (`air.rearm`), Netrunner (`mesh.reach`, `mesh.bonus`), later heat, scrap, upkeep, tap |

A general's escape hatch is `grants`: any `upgrade.*` component (stealth while still, weapon bonus, armour set) triggered by its upgrade. The toolchain refuses a tilt key it does not know.

### What the toolchain writes into the rules pack

- One player upgrade per general, `u2050.Upgrade_General<Key>`: `type: player`, cost 0, `builtin: true`, in the roster, with `playerEffects` from the tilt.
- Added objects: an `{ upgrade: <general upgrade> }` prerequisite (the path `production.requiresUpgrade` uses today). An added object only one general can field gets `general: "u2050.General<Key>"` in the field every object already carries (null today); the mod app already groups by it.
- Removed objects: a new `{ withoutUpgrade: <general upgrade> }` prerequisite.
- The bar: each producing structure whose list changes under a general gets an `upgrade.commandSet` triggered by that general's upgrade, pointing at a generated set (`u2050.Set_Foundry_Skyward`) without the removed buttons and with the added ones. Removed units disappear from the bar instead of showing greyed; no UI code changes. The build fails if such a structure already carries another `upgrade.commandSet` (the swaps would fight).
- `FactionDef.generals: [{ id, label, upgrade, purchaseScienceSets }]` (new optional field), so the sim knows each general's ladder.
- Strings (`general.<key>.name/.desc`), the draft report rows, and `content/games/2050.json` `setup.generals: [{ key, faction, label, upgrade }]`, which the lobby reads before any ruleset compiles (the modes precedent). A toolchain test fails when the manifest and the rules disagree.

## 2. Adding, removing and tilting, in the sim

- **Add.** Existing `{ upgrade }` prerequisite plus the command-set swap.
- **Remove.** `PrerequisiteDef` gains `{ withoutUpgrade: string }`: met while the player does not own that upgrade. `prerequisitesMet`, `missingPrerequisites` and the refusal wording in `commands/availability.ts` read it; the refusal is the plain `prerequisites` one (the bar never shows the button anyway). This also stops the AI and direct commands from building a removed unit.
- **Tilt.** See the vocabulary. Effects derive at read time from the player's owned upgrades and the content, so there is no new hashed state beyond the upgrade itself.

## 3. Six sim additions (all optional, absent in Zero Hour packs)

1. `PrerequisiteDef` `{ withoutUpgrade }`.
2. `FactionDef.generals[]`. A player's **active ladder** is the purchase sets of the general whose upgrade they own, else the faction's own sets (Standard, and Kiln, Fray and Null Directive today). The promotion panel (`ui/panel.ts`) shows only the active ladder; `canPurchaseScience` refuses a science that is on no active set, but only for a faction that has `generals` (so every other faction and Zero Hour behave exactly as now).
3. Purchase-set rank widens from `1 | 2 | 3 | 5` to `1..5` in `packages/packs/src/rules.ts`, the sim contract and `packages/client/src/ui/promotionModel.ts`. Zero Hour's 1/3/5 sets keep their numbers.
4. `ScienceDef.grantsUpgrades?: string[]`: owning the science grants those player upgrades. This is how a **trait card** works: card science, then a player upgrade, then the same `upgrade.*` components and `playerEffects` a general uses.
5. `UpgradeDef.playerEffects?: { cost?, buildTime?, factors? }`. `cost` and `buildTime` entries select by `kinds` or `objects`; `costFactor` (`tech/costModifiers.ts`) multiplies them in alongside the refinery table, and build time gets the same treatment where `economy.ts` applies `assist.buildTime`. `factors` are read through one accessor, `playerFactor(world, player, name)` (product over owned upgrades, 1 when none). Three readers for Argent: `air.rearm` in the jet's reload state (`ai/jet/control.ts`), `mesh.reach` and `mesh.bonus` in the Mesh aura (`combat/aura.ts`).
6. Rank thresholds stay ruleset-wide data (`gameData.ranks`), now five rows for 2050. Points for objectives come from the `objectives` track's structures calling the existing `economy.addSkillPoints`; nothing new here beyond agreeing the amount with that track.

The `noSuperweapons` field the `lobby-manual` track adds to `SimConfig` is unrelated and does not interact.

## 4. The five-rank ladder

- **Ranks.** `tools/content/archetypes/defaults.json` `ranks`: five rows, purchase points 0/1/1/1/1, so **four picks at ranks 2 to 5**, which is what P2's "three or four picks" counts. Starting thresholds 120 / 350 / 700 / 1200, tuned in the last slice so a gate match reaches ranks 2 to 5 at about 3, 7, 12 and 18 minutes (the harness reports median time to each rank per side).
- **What earns rank (P3).** Kills as today; buildings count more (`STRUCTURE_SKILL_RATE` in `tools/content/lib/veterancy.ts` from 0.02 to about 0.06 of cost); holding a captured structure pays skill points on a timer (objectives track, see above).
- **A card** is a science of cost 1 with a `Science_RankN` prerequisite, on its rank's purchase set, with the other two cards of the same set in `excludes`. Its kind decides what it unlocks: a **power** (the power's `requiredScience`, as today), a **unit** (the object's `{ science }` prerequisite, plus the general prerequisite), or a **trait** (`grantsUpgrades`). The parser (`tools/content/lib/abilities.ts` `parsePromotions`) and `build-abilities.ts` stop insisting on two cards and on ranks 2 and 3.
- **Rank 5** holds the general's capstone among its three cards.
- **Kiln, Fray and the Null Directive** until their generals exist: their existing cards stay at ranks 2 and 3, and the `excludes` between them are dropped, so the point from rank 4 and 5 buys the card passed over earlier. No new content, every rank-up still offers a pick, and their AI build orders keep their current sets (now longer). This moves their balance; the gate measures it.
- **The pick on screen (P4).** On `rankChanged` for the local player with a point to spend, three large cards slide in at the side with a sound (a new `ui.rankUp` cue in `packages/client/src/audio/cues.ts`, an original or already-cleared 2050 sound per `docs/licensing.md`). The game keeps running. The cards stay until one is picked (the ordinary `purchaseScience` command); two unspent ranks queue lowest first. The existing promotion panel stays as the list of what is owned.

### Argent card set (starting point; slice L3 owns the final words and numbers)

Built only from: existing powers, `unit:` cards, and traits made of `health`, `cost`, `buildTime`, weapon bonus (`weaponBonus` with `playerUpgrade`), start veterancy (`onCreate.veterancy`) and the three factors. New powers are only the three capstones.

| | rank 2 | rank 3 | rank 4 | rank 5 |
|---|---|---|---|---|
| Standard | Relay Drop · Blind · Wide Mesh (Mesh reach +25%) | Hardline · Recall · Veteran Crews (vehicles leave the Foundry Veteran) | Hardened Plating (vehicles and infantry +10% health) · Long Optics (weapons +10% range) · Rapid Assembly (units build 20% faster) | Linked Fire (Mesh bonus doubled) · Field Command (all units leave production Veteran) · Overclock (all weapons fire 15% faster) |
| Skyward | **Stratos** (unit) · Blind · Hot Pads (rearm a further 25% faster) | Relay Drop · Ace Wings (aircraft leave Veteran) · Long Pods (aircraft weapons +15% range) | Recall · Strafing Runs (aircraft +15% damage) · Air Superiority (Talons and Shrikes +20% health) | **Strike Corridor** · Sky Fortress (aircraft +25% health) · Endless Sorties (aircraft build 40% faster) |
| Hardlight | **Canopy** (unit) · Hardline · Overcharged Pylons (pylon damage +25%) | Recall · Bulwark (defences +20% health) · Wide Mesh | Blind · Hard-light Plating (vehicles +10% health) · Rapid Fortification (defences build a further 30% faster) | **Stand Fast** · Fortress Grid (defences +25% range) · Last Line (defences +30% health) |
| Netrunner | **Rookery** (unit) · Relay Drop · Deep Mesh (Mesh bonus +50%) | Blind · Ghost Signals (Hush, Kite and Cipher build 30% faster) · Drone Plating (drones +25% health) | Recall · Rapid Fabrication (drones replace twice as fast) · Wide Mesh | **Total Network** · Swarm Doctrine (drones +20% damage) · Full Spectrum (Mesh reach +50%) |

Each general's first added unit (Talon, armed Relay Pylons, Forward Relay) is there from the first minute; its new showpiece (Stratos, Canopy, Rookery) is a rank-2 unit card (open question 1).

## 5. Naming the general: lobby, save, replay, harness

- **Slot.** `SkirmishSlotSetup.general?: string` (a `setup.generals` key, or `standard`) and `generalHidden?: true` (an AI slot whose general was drawn at random). `SkirmishSetup.generalUpgrades?: Record<key, upgradeId>` beside `modeUpgrades`; `modeGrant` in `apps/game/src/sim/simHost.ts` grants both. A slot has a general or a mode, never both: a faction with entries in `setup.generals` gets the general picker and no mode; other factions keep the mode picker unchanged.
- **Lobby (G3).** A General column replaces Mode for factions with generals. Human slots pick Standard or a general; AI slots also offer Random. Random is drawn where modes are drawn today (`slotsForGame` in `setupModel.ts`, with the shell's injected random) and written into the slot, so saves replay it. The AI's draw covers the three generals, not Standard (open question 3).
- **Who sees it.** `publicSlots` (`modeView.ts`) keeps every slot's `general` except one with `generalHidden`. The load screen shows each side's general under its faction; a hidden one reads "General unknown". Modes stay hidden as today.
- **Save.** The start descriptor already stores the resolved slots, so `general` and `generalHidden` ride along; `decodeSetup` drops a stored mode on a faction that now has generals (an old Argent "Defensive" setup in local storage becomes Standard). Old saves of 2050 matches are refused by the content hash, as after any rules change.
- **Replay.** There is no replay format yet (D9); a report bundle's `context.json` carries the slots, and `scripts/reportToSave.ts` rebuilds `general` from them alongside `mode`. D9 inherits the start descriptor.
- **Direct starts.** `&general=<key>` on the 2050 direct-start URLs sets slot 1 (QA and test saves).
- **Test saves.** `scripts/testSaves/specs.ts` gains a per-slot `general`; the default stays Standard.
- **Harness.** `npm run balance -- --generals argent:skyward,kiln:standard ...` (one value per faction or `all`), default Standard for factions with generals and the current mode default for the rest; match ids include the general; the report adds median time to each rank per side and, per general, never-built and never-fired lists (the D2 coverage check, run once per general).
- **Computer player (G5).** The build order gains per-general overlays (`tools/content/ai/build-orders/argent.json` `generals.<key>`: teams added and removed, priorities and target priorities for the style, promotion sets drawn from that general's cards), which is the shape the `ai-roster` design already names ("a general is an overlay on this file"). The toolchain resolves each overlay into a full plan in `skirmishAi.json` under the faction's `generals` map, keyed by general upgrade; the controller takes the plan for the general its player owns, else the faction's plan. Skyward plays Raider (air teams at harvesters and power), Hardlight Turtle (defences first, pylon by pylon), Netrunner Economist (nodes wide, then a linked army).

## 6. What moves hashes and saves

| change | 2050 | Zero Hour |
|---|---|---|
| any rules-pack change (new upgrades, objects, sciences, five ranks) | content hash changes: all 11 test saves refuse until regenerated | none: its packs are untouched |
| sim source changes | `simVersion` changes: saves replay from the start instead of loading state | same, but its world hashes do not change, because every new field is absent in its packs |
| five ranks, new thresholds, structure skill rate | every 2050 world hash and 2050 scenario hash | none |
| Argent's default slot becomes Standard (no armed pylons, no Forward Relay) | Argent matches, the gate's Argent results, balance baselines | none |
| airfield rework (Flight Deck and Airstrip data) | every match with an airfield | none, if gated (section 7); the Zero Hour airfield tests and scenario suite are the proof |

Test saves and recorded hashes are regenerated once by the merge owner from the merged tree. Slices re-record only what their own tests need and say so.

## 7. Airfields

solar.io: too large, aircraft sink to the ground, a fifth aircraft is never produced; it should be a creation and refill station, any number owned, four refilled at once. Found in the code (to be reproduced as a failing test first):

- Production queues more aircraft than pads and pays for them, then stalls at 100% when no pad is free (`production.ts`, `parkingPlace.ts` `reserveDoor`). Shrike, Shade, Comet and Flint keep their pad while airborne (`keepsParkingSpaceWhenAirborne` defaults true), so four of them in the air stop the queue.
- A jet that gave up its pad and finds none on return dies or circles (`returnDead`); there is no waiting state.
- Parked height is terrain plus a hangar offset; the deck has no height the sim knows, and grounded objects clamp to terrain (`move/physics.ts`).
- Pads are literal coordinates copied from the Zero Hour fixture; the 2050 footprints are fitted to oversized models (74 x 72 and 68 x 62 against Zero Hour's 40 x 40).

Target, behind new parking config keys that only 2050 data writes (Zero Hour runs the same code): `refillStation: true` (production always exits: a finished aircraft leaves even with every pad taken; pads are refill spots, not homes, so aircraft release them on take-off; an aircraft that needs ammo or repair and finds no pad holds near the deck and takes the next free one, at most four refilling at once), `capacity: 10` (the field holds ten aircraft — parked, airborne, waiting or in production; the queue serves repair and rearm strictly before idle parking, first come first served), and `deckHeight` (a parked or taxiing aircraft rests on the deck, not the terrain). A smaller footprint (about 50 x 50, final size agreed with `art`) needs a cut-down model; until it arrives the current model is drawn scaled to the new footprint. Pad positions come from the new model's pad points.

Aircraft parking ownership: this track owns the airfield (pads, refill queue, deck height); `combat` owns spreading units that do not use pads (solar.io's Mantis case). The merge owner confirms that in one line with `combat`.

## 8. The five Argent items solar.io added

- **Comet**: cannot be targeted or damaged from take-off until its first bomb leaves; vulnerable from then until it lands (open question 4). Comets spawned by Strike Corridor follow the same rule. A new component, data-gated, read by `combat/targeting.ts` and the damage path.
- **Aircraft armour**: a new Argent upgrade (placeholder "Ablative Airframes", at the Flight Deck) giving every Argent combat aircraft, Talon and Stratos included, a better armour set (`upgrade.armorSet`, exists).
- **Kite detects stealth**: a detector component on the Kite (data).
- **Vigil point defence**: the manual already promises it; the existing point-defence component on the Vigil (data, plus a look if the model needs one).
- **Conductor Swarm Expansion**: an upgrade raising the Conductor's drone count, for every Argent player (open question 5); Netrunner's Drone Plating and Rapid Fabrication are its cards above.
- **Mender heals passengers**: the Mender already has `transport.heal 6`; check first whether riders heal in a match. If they do, the slice is a test and the manual line; if not, the fix.

## 9. Build plan

Each slice is about two hours of coder time, lands on `track/generals-argent` on its own, and runs the touched package's tests. Generated files (`content/packs/u2050-rules/*`, `skirmishAi.json`) are rebuilt after each merge into the track branch, never hand-merged. Risk: **R** = risky surface (shared with Zero Hour, legality, saves), **O** = ordinary.

| id | slice | owns | depends on | done when (observable) | risk |
|---|---|---|---|---|---|
| S1 | Sim: generals and ladders | `packages/packs/src/rules.ts`, `validateRules.ts`, `packages/sim/src/contracts.ts` (types), `commands/availability.ts` (prerequisites only), `player/science.ts`, `ui/panel.ts`, `ui/query.ts`, `packages/client/src/ui/promotionModel.ts` | none | hand-built content: a `withoutUpgrade` object is refused for the owner of the upgrade and allowed otherwise; a player owning a general's upgrade sees and may buy only that general's sets, others the faction's; rank 4 sets exist; Zero Hour scenario hashes unchanged | R |
| S2 | Sim: player effects | `contracts.ts` (two fields), `tech/costModifiers.ts`, `player/economy.ts`, the science grant path, new `player/factors.ts`, readers in `ai/jet/control.ts` (reload) and `combat/aura.ts` (Mesh) | S1 (types) | hand-built content: a science with `grantsUpgrades` gives the upgrade; `playerEffects.cost` makes the selected objects cost the percent more while the refinery table still applies; build time likewise; `air.rearm` 1.33 shortens a reload by a quarter; Mesh reach scales; Zero Hour hashes unchanged | R |
| S3 | Toolchain: generals as data | new `tools/content/generals.json` (schema and one test general), new `tools/content/build-generals.ts`, hooks in `build-rules.ts`, `build-strings.ts`, `content/games/2050.json` `setup.generals` | S1, S2 | `npm run content -- build` turns a test general into its upgrade, prerequisites, generated command sets, health components, `playerEffects`, `FactionDef.generals` and strings; an unknown tilt key fails the build; manifest-rules agreement test | O |
| S4 | Argent's three generals | `generals.json` Argent entries, Argent rows of `assignments.json` (mode units retargeted to Hardlight and Netrunner), `tools/content/tests/modes.test.ts` updates | S3; new units exist as hidden objects (U1 to U3) or are left out until they do | a scenario per general: Skyward cannot build Vigil or Longbow, can build Talon, its aircraft have 15% more health and ground vehicles cost 10% more; Hardlight's pylons are armed and Comet and Shade are gone; Netrunner builds the Forward Relay; Standard Argent has neither pylon gun nor Forward Relay; Kiln, Fray and Null Directive modes still work | O |
| L1 | Ladder: five ranks and three cards | `defaults.json` ranks, `lib/abilities.ts` `parsePromotions`, `build-abilities.ts`, `lib/veterancy.ts` structure rate, Kiln/Fray/Null Directive promotion rows (excludes dropped) | S1 | rules have `Science_Rank1..5`; a set of three cards builds with each card excluding the other two; a Kiln player can own all four of its cards by rank 5; a building kill pays about three times today's points | O |
| L2 | Trait cards | trait table in `generals.json`, trait compilation in `build-generals.ts` | S2, S3, L1 | a trait card bought in a scenario changes the stat it names on existing and newly built units | O |
| L3 | Argent card set | Argent `cards` and `traits` in `generals.json`, Standard rows in `argent.json` promotions | L2, S4 | every Argent ladder (Standard and three generals) has three cards at ranks 2 to 5 in the rules; each card's unlock checked by one scenario per general | O |
| L4 | Capstones A: Strike Corridor | power data and, if the line-targeted bomber run needs it, a power module | L3, U1, C1 | three Comets fly the drawn line and bomb along it; untargetable until they drop | O |
| L5 | Capstones B: Stand Fast, Total Network | two timed power effects (walls and domes double health for 30 s; every Argent unit counts as linked for 30 s, via a timed `mesh` factor) | L3, U2 | each power's effect is measured on and off in a scenario | O |
| P1 | Promotion cards on screen (designer) | new `apps/game/src/ui/theme2050/promotionCards.ts`, its HUD hook, the `ui.rankUp` cue | S1, L1; `lobby-manual` UI work merged | in a browser match, a rank-up slides in three cards with a sound, the game keeps running, a click buys the card, a second unspent rank queues | O |
| G1 | Slots name the general (plumbing) | `protocol.ts` slot fields, `simHost.ts` grant, `setupModel.ts` (model, random draw, decode), `modeView.ts` `publicSlots`, `scripts/testSaves` spec field, `scripts/reportToSave.ts`, `ui/theme2050/directStart.ts` `&general=` | S3; `picture`'s shared setup builder merged (`scripts/testSaves/lib.ts`, `app.ts` near 1635) | a direct start with `&general=skyward` grants the upgrade; a save of it reloads; an AI random general is hidden from `publicSlots` and a set one is not; an old Argent mode in a stored setup decodes as Standard | R |
| G2 | Lobby and load screen (designer) | setup screen General column, load-screen general line, HUD label | G1; `lobby-manual` A9 merged | in a browser: pick each Argent general and Random for an AI; the load screen shows a set AI general and hides a random one; Kiln still shows Mode | O |
| H1 | Harness: generals | `packages/mapkit/cli/balance` (`plan.ts`, `match.ts`, `mapAi.ts`), rank-time and per-general coverage report | S3, G1; `ai-roster` D2 merged | `npm run balance -- --generals argent:skyward --seeds 2` plays Skyward and reports rank times and per-general never-built lists | O |
| A1 | The computer plays them | build-order overlays in `tools/content/ai/build-orders/argent.json`, resolve step in `build-ai.ts`, plan selection in the 2050 AI controller | S4, L3, H1; `ai-roster` D2 merged | a 2-seed run per general shows the general's units built, removed units never built, its cards bought, and the style visible (Skyward's first attacks at harvesters or power) | O |
| U1 | Talon and Stratos | faction-document entries, archetypes, weapons, placeholder models, hidden until S4 wires them | none | each unit, made visible in a scenario, flies, fights (Talon hits air and light ground) and Stratos links units under it to the Mesh | O |
| U2 | Canopy | entry, a dome component (damage absorbed by a short-lived shield over nearby friends) plus the existing point defence | none | a scenario: friends under the dome take less damage; missiles at them are shot down | O |
| U3 | Rookery | entry and archetype reusing the Conductor's drone spawn on a vehicle | none | drones launch, attack and are replaced | O |
| F1 | Airfield refill station | `airfield/parkingPlace.ts`, `production/production.ts` aircraft exit, `ai/jet/control.ts` wait-for-pad state, new config keys, Flight Deck and Airstrip data | none; agree parking ownership with `combat` first | a test that fails on today's code: with four pads taken a fifth aircraft is produced; six aircraft out of ammo rearm four at a time and the other two wait and then rearm; Zero Hour airfield tests unchanged | R |
| F2 | Deck height and smaller airfields | `deckHeight` key in the parked and taxi path, Flight Deck and Airstrip footprint and pads, placeholder model scale | F1; final model from `art` | a parked aircraft's z equals the deck height in a test, and in a browser it sits on the deck; the airfield footprint is the new size | R |
| C1 | Comet and aircraft armour | new untargetable-until-drop component, `combat/targeting.ts` and damage path hook, the armour upgrade | none | a scenario: an enemy cannot target or damage a Comet before its drop and can after; the upgrade improves every Argent aircraft's armour | O |
| C2 | Kite, Vigil, Conductor, Mender | Argent rows in `assignments.json` and `argent.json` | none | Kite reveals a stealthed unit; Vigil shoots down a missile; Swarm Expansion raises the drone count; a damaged rider in a Mender heals | O |
| T1 | Tune and gate (merge owner, kamino) | rank thresholds, tilt numbers | everything above | gate set with generals: each Argent general 40 to 60% against Kiln, Fray and Null Directive; ranks at about 3, 7, 12 and 18 minutes | O |

### Order and parallel groups (at most three at once)

1. **Now:** S1, F1, C2
2. S2, C1, U1
3. S3, F2 (when the model question with `art` is settled, else U3), U3
4. S4, L1, U2
5. L2, P1 (if `lobby-manual` has merged), G1 (if `picture` has merged)
6. L3, G2, H1 (if `ai-roster` has merged)
7. L4, L5, A1
8. T1, then `npm run test:full` once on the hand-over commit (on kamino)

S1 and S2 both add types to `contracts.ts` and `validateRules.ts`; they run one after the other for that reason. U1 to U3, C1, C2 and the S4 Argent rows all touch the Argent block of `assignments.json` and `argent.json`: additive hunks, and the merge into the track branch rebuilds the generated pack.

### Where this track meets the others

- `combat` owns `packages/sim` outside AI and vision. S1, S2, F1, F2, C1 and U2 edit sim files it may also touch (`availability.ts`, `economy.ts`, `parkingPlace.ts`, `ai/jet/control.ts`, `targeting.ts`). Our hunks are additive and gated; F1 and F2 need the one-line parking agreement first.
- `lobby-manual` edits `commands/availability.ts`, `core/world.ts` and `contracts.ts` (`noSuperweapons`), owns `apps/game/src/ui` and `content/help/u2050`, and adds `needSpecialPowerScience` to the shortcut power commands. S1 touches only the prerequisite functions of `availability.ts`. P1 and G2 build after its UI work merges. The Field Manual and `content/help/u2050/ranks.md` lines for generals and five ranks go to that track as a request, or follow its merge.
- `ai-roster` owns the build orders, `skirmishAi.json`, the AI code and `packages/mapkit/cli/balance` until D2 merges. H1 and A1 build on its merged tree; its per-build-order promotion sets become per-general sets drawn from section 4's cards.
- `picture` is making the one shared skirmish-setup builder (`scripts/testSaves/lib.ts`, `app.ts` near 1635), exactly where the mode grant is assembled today. G1 adds the general there after it merges.
- `art` gets this list on day one: **Talon** (small drone jet; nose gun and two missile hardpoints; no turret), **Stratos** (hovering node aircraft, medium; Mesh emitter ring; no weapon), **Canopy** (medium-heavy vehicle; dome emitter on top and a point-defence turret), **Rookery** (large carrier vehicle; launch bay for four drones), and cut-down **Flight Deck** and **Airstrip** (about 50 x 50, four pads with marked pad points at deck height). Placeholders until then: existing models of similar size.

## 10. Open questions for solar.io (product only)

1. **Showpiece units as cards.** Is each general's new unit (Stratos, Canopy, Rookery) a rank-2 card, or available from the first minute? Default: a rank-2 card; the general's other added unit is there from the start.
2. **Rank 5.** Is the capstone one of three rank-5 cards, or the only card at rank 5? Default: one of three (every rank-up shows three cards). Picks come at ranks 2 to 5, four in all, not five.
3. **Computer's random general.** Does a random AI general include Standard? Default: no, one of the three generals.
4. **Comet.** After its bombs drop, is it vulnerable until it lands and protected again on its next sortie? Default: yes.
5. **Swarm Expansion.** For every Argent player, with Netrunner also getting Drone Plating and Rapid Fabrication as cards? Default: yes.
6. **Kiln, Fray and Null Directive at ranks 4 and 5** before their generals: they may take the card they passed over. Default: yes.

## solar.io's answers to the open questions (2026-12-12)

All six defaults confirmed:
1. Stratos, Canopy and Rookery are rank-2 cards; each general's other new unit is there from the start.
2. The capstone is one of three rank-5 cards.
3. A random AI general is never Standard.
4. A Comet is vulnerable from its drop until it lands, and protected again on its next sortie.
5. Swarm Expansion is for every Argent player; Drone Plating and Rapid Fabrication are Netrunner cards.
6. Until their generals exist, Kiln, Fray and Null Directive use ranks 4 and 5 to take a card they passed over.

## Review amendments (track session, 2026-12-12 20:00)

Found on a read of this note against the product design and the code at `615946097`. Each names the slice it changes.

1. **A card is a wrapper science, one per ladder position (S2, L1, L3).** The Argent card set puts the same power at different ranks in different ladders (Blind is rank 2 for Standard and Skyward, rank 3 for Netrunner, rank 4 for Hardlight), and a science has one rank prerequisite and one `excludes` list. So the toolchain writes one card science per ladder and rank (`u2050.Science_Card_<Ladder>_R<n>_<Card>`), carrying that rank's prerequisite and that set's two rivals, and the card unlocks its content by a grant: `ScienceDef.grantsSciences?: string[]` (new, S2, beside `grantsUpgrades`) for a power or a unit, `grantsUpgrades` for a trait. The power keeps its single `requiredScience` and the unit its `{ science }` prerequisite, both pointing at the underlying science (cost 0, never bought). S1's ladder check is unchanged. Grants happen where a bought science is added (`player/economy.ts`, next to the rank grant) and run once per science.
2. **Bar swaps cover builder units too (S3).** A general that removes a structure (Ironclad drops the Airstrip, Firestorm the Blockhouse) changes the builder's command set, not a producing structure's. The toolchain generates swapped sets for every object whose set lists a removed or added entry. Argent needs none (the Forward Relay is a Foundry vehicle).
3. **Fewer than three cards (P1, L1).** Fray and the Null Directive have three cards for four points. The slide-in shows the cards the player can buy now (one to three) and does not appear when there is none; an unspendable point is not a pending pick.
4. **Strike Corridor needs no new command (L4).** `specialPower` already carries `pos` and `to`. L4 owns the power and the bombing run; the drag-a-line targeting in the client is a designer piece after `lobby-manual` merges, and the AI picks the line through the enemy's densest structures.
5. **A captured production structure (S3 test).** A Foundry taken from a player with another general must show the captor's bar. S3 adds the scenario; if the swap does not follow the new owner, the fix is in `upgrades/index.ts` on owner change, gated to objects with a general swap.
6. **Aircraft are no longer capped by pads (A1, T1).** With refill stations a side can own any number of aircraft per airfield. The AI's air team sizes and the gate decide whether a per-airfield or per-player cap is needed; none is added now.
7. **Testers.** Risky slices (S1, S2, F1, F2, G1) get their own tester in the coder's worktree. Ordinary slices are tested once per group, after the group is merged into `track/generals-argent`, in the track worktree.
