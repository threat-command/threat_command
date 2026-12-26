# 2050 rules pass (review step 2)

Plan for step 2 of `docs/reviews/2026-11-11/HANDOFF.md`: re-cost everything, break the fixed health and build-time ratios, differentiate the identical units, scale veterancy with cost, defences against vehicles, aircraft value, strip `replaces` and Zero Hour ids, remove the nine sub-factions. One batch, one re-record of the 2050 scenarios and the test saves. Written 2026-11-11 against main `8b305f10`, which includes step 1.

Inputs: the review folder (`threat-command-review.html`, `balance-dynamics.md`, `originality.md`, `completeness-2050.md`), the shipped rules (`content/packs/u2050-rules/rules/*.json`), the toolchain (`tools/content/`, `docs/formats/content-toolchain.md`) and `npm run content -- originality` run on main today (372 findings: component 54, cost 81, replaces 211, name 26).

## 1. Done when

A tester can check each of these.

1. **Originality checker.** `npm run content -- originality` reports cost 0, replaces 0 and name 0. Component falls from 54 to at most 47 (6 hits on sub-faction objects and 1 on the Venom Partisan's trap go with them; the rest wait for step 4's redesigns). The new `token` kind (task K4) reports 0.
2. **No near copies.** No 2050 unit or structure costs within 10% of its Zero Hour counterpart. The checker gets a `near` line (advisory, outside the 372 measure) that lists any.
3. **No twins.** No two buildable units of different factions share the same primary weapon id. Today Sabre, Ram, Magpie and Rattler share one gun; so do Dart, Bandit and Razor; Warden, Levy and Partisan; Lancer, Breaker and Barb; Longbow and Sling; Shrike, Shade and Flint; Vigil and Anvil. A content test enforces this.
4. **No per-archetype ratios.** Every structure's health and build time comes from the per-entry table in section 4, not from one archetype number shared across factions.
5. **Veterancy follows cost.** Every trainable unit's experience thresholds and kill value derive from its cost (section 4.5). Structures pay experience and skill points. A content test pins the formula against three hand-computed units.
6. **Sub-factions gone.** `factions.json` has the four playable factions and no general entries; none of the 17 sub-faction objects (Glare, Lightwall, Pulse Battery, Nova, Kestrel, Warferry, Bastion, Rotor, Bulwark, Lookout, Assault Bison, Citadel Blockhouse, Advanced Fusion Furnace, Venom Partisan, Venom Tick, Venom Warren, Heavy Tripwire) or their helpers remain in the pack.
7. **Balance gate** (section 6, task B). Duels: faction-against-faction win rates between 40% and 60%, and at most half as many units flagged `strong-vs-game` or `weak-vs-game` as the T0 baseline. AI against AI, after the fog decision: no cross pairing flagged and no timeout flagged.
8. **Aircraft.** A scenario shows each jet re-arming and flying again at least three times in 180 s, and the re-costed aircraft do what section 4.4 says per sortie.
9. **Defences** (if solar.io picks option D-A). In a scenario, each faction's anti-vehicle defence destroys one lone main battle tank of every other faction and loses to three.
10. **Fog** (if solar.io picks the spotter rule). A computer Longbow with no vision of its target fires nothing; with a friendly unit seeing the target it fires. A Zero Hour computer unit still acquires through shroud.
11. **Zero Hour unchanged.** All 185 Zero Hour scenarios pass with unchanged hashes on the stock import, and nothing under `packages/importer` changed.
12. **Re-recorded once on main.** The 2050 scenario hashes, the pinned counts and the ten test saves are re-recorded; `npm run test-saves -- --check` passes, and one test save loads and plays in the browser.

## 2. What is true today (and three corrections to the review)

- **Every number but cost comes from the archetype.** A faction entry is its archetype plus the document's name, cost, `at` and abilities (`tools/content/build-rules.ts:215`, `:228`, `:270`). Health, build time, weapon, speed and experience are archetype defaults. That is why Sabre, Ram, Magpie and Rattler are one tank: all four are `vehicle.mbt`. It is also why the review saw fixed ratios: every headquarters is `structure.hq` at 1,500 hp and 60 s. `assignments.json` can override only armour, energy, locomotor, transport and the primary weapon per entry. **There is no per-entry hook for health, build time or experience, so this pass needs one (decision 3.1).**
- **`replaces` is almost inert.** No code reads the `replaces` field of a unit or structure. Only the originality checker reads it, plus the tuple shape of upgrades `[name, replaces, where, description]` and powers `[name, replaces, description]` (`tools/content/lib/factionDocs.ts:60`). Stripping it should leave the rules output byte-identical.
- **Correction 1: defences.** Since step 1, the Fray Flak Nest and the new Null Directive Veto both fire `AaMissile` at ground targets as well: about 19 damage a second against vehicles (2 × 34 per 3.6 s, Vehicle armour 100%). The Sentinel (4.7 a second) and the Kiln Blockhouse's own gun (3.0) are the real gaps. The Blockhouse holds five infantry, so Breakers inside it should give Kiln a strong anti-vehicle bunker. That is inferred from the data, not measured.
- **Correction 2: two-level veterancy is not clearly decided.** The review cites "Promotions: two levels only" (`docs/plans/2050-originality.md` section 16, solar.io 2026-10-26). In that plan "promotions" are the rank-and-path tiers (section 10: "later promotions are four tiers"), not unit veterancy. This plan keeps three unit levels with new numbers and makes the level count a data choice. Question for solar.io in section 9.
- **Correction 3: the rifles.** The Null Directive Stalker is a fourth user of the shared rifle numbers (`stalkerRifle` = `rifle`). It is the Null Directive's own entry and stays as it is.
- **Saves.** Any rules change makes old 2050 saves refuse to load ("diverged by tick T"; the content hash differs). That is already how step 1 behaved. solar.io's own 2050 saves from before the merge will stop loading.

## 3. Key decisions

### 3.1 Per-entry numbers live in a new `tools/content/tuning.json`

`gen.tuning/0`, one map per faction, keyed by entry slug: `hp`, `buildTimeSec`, `experience` (`value`, `required`), `skillPointValue`, and optional `vision`. `build-rules.ts` applies it over the archetype, and the draft report lists each overridden number as `fromTuning`. Cost stays in the faction documents, where the content owner and the checker already read it. An empty `tuning.json` must build byte-identical rules.

Rejected:
- **One archetype per entry** (`vehicle.mbt.argent` and so on). That roughly doubles the archetype files, and the next tuning pass would have to edit a component library to change one number.
- **A `stats` map inside `assignments.json`.** It works, but that file already mixes six concerns in about 650 lines. A balance pass wants every number for one faction in one readable place, and a diff that shows only numbers.
- **Numbers in the faction design documents.** They are the content owner's prose documents. Health and build time are engine tuning, and the docs would gain a second source of truth beside `DRAFT.md`.

### 3.2 Weapons per faction through the existing library and `weapon` map

New entries in `tools/content/archetypes/weapons.json`, assigned through the existing per-slug `weapon` map in `assignments.json`. The map gains a slot form, `{primary, secondary}`, for the Sentinel in option D-A. Each new weapon needs its row in `content/packs/engine-generic/weapon-kinds.json` and a run of `npx tsx tools/world/make-generic-look.ts`; `tests/engine/weaponKinds.test.ts` fails without them. Fire sounds are bound per object (`AnvilWeapon_*.ogg`), so new weapon ids do not silence anything.

**Upgrade selectors must follow.** Upgrades select by weapon id (`AP Rounds` on `{weapon: rifle}`, `Rail Rotors` on `{weapon: rotaryGun}`, `Seeker Missiles` on `jetMissile`) or by slug list (`Hot Shells` on `["ram", "anvil", "bastion"]`). A unit moved to a new weapon silently loses an upgrade it used to get. K2 adds two build errors: an upgrade effect that selects no object, and a `weaponBonus` that lands on no weapon fired by a buildable unit.

### 3.3 Zero Hour tokens: aliases in 2050 data, not an engine rename

Shipped 2050 data carries engine vocabulary that names Zero Hour units, factions and characters. Power enums: `helixNapalmBomb`, `blackLotusCaptureBuilding`, `blackLotusDisableVehicleHack`, `blackLotusStealCashHack`, `paradropAmerica`, `chinaCarpetBomb`, `particleCannon`, `scudStorm`, `daisyCutter`, `anthraxBomb`, `leafletDrop`. Component types: `container.overlord`, `container.helix`, `slowDeath.battleBus`, `ai.chinook`, `spectreGunship`, `spectreGunshipDeployment`, `particleUplinkCannon`, `neutronMissile`, `slowDeath.neutronMissile`. Each gets a neutral alias in the sim's registries, for example `container.roofMount`, `power.thermiteDrop` and `slowDeath.wreckBunker`; the coder picks the names. The 2050 toolchain emits the aliases. Zero Hour's importer and data keep EA's names, so Zero Hour content cannot change.

The rule for what to rename: **a token that contains a Zero Hour proper noun** (a unit, faction, character or product name). Generic mechanic words (`horde`, `tunnel`, `hijacker`, `stickyBomb`, `demoTrap`, `rebuildHole`, `overcharge`, `infiltrate.*`) stay until step 4 replaces the mechanic. Renaming them would hide the measure without moving legal distance.

The checker must not be gamed by this. `ZH_SIGNATURE_COMPONENTS` lists the aliases as the same signatures, and a new `token` kind greps the shipped 2050 rules for a list of Zero Hour proper nouns. That closes the blind spot the reviewer found (`originality.md` section 1).

Rejected: renaming the engine types for both games. It touches Zero Hour's import and save graphs for no gain to Zero Hour.

### 3.4 One integration branch, one re-record on main

Work lands as commits on `feat/2050-rules-pass`, cut from main. Each commit keeps `npm test`, `npm run typecheck` and `npm run content -- check` green. Scenario expectations must pass, and a commit that moves 2050 hashes re-records them in that commit (`--record`), so the branch stays bisectable. The ten test saves are regenerated once, in task R; `apps/game/tests/save/testSaves.test.ts` is the one test allowed red on the branch until then. Main sees one merge, which is one re-record from solar.io's side. Step 1's commit `16bb5d7a` shows the files a re-record touches.

The rules tasks (G, C, W, V, A, U, E, D) all edit the same four files: the faction documents, `assignments.json`, `tuning.json` and `weapons.json`. **Run them sequentially with one coder.** Parallel coders on these files would spend their time merging. The toolchain and sim tasks (K1, K2, K4, F) touch other files and can run in parallel.

### 3.5 How prices are set

- **Value.** The design value of a combat unit is √(dps against its intended target × health) × √(range / 150), per $1,000. Under Lanchester's square law that is the quantity cost must track for equal cost-efficiency. Infantry and short-range units sit above the line because area damage and range punish them; that is intended. Optional task K3 prints this table (`npm run content -- value`).
- **Faction identity sets the slope.** Argent pays more per unit and gets range, alpha damage and health ("few, expensive, precise"). Kiln gets the most health per dollar and lower damage per shot, plus Linked ("wins by mass"). Fray is cheapest and most fragile, with burst damage and speed. The Null Directive keeps its prices: its power upkeep is part of each unit's cost, and step 1 just changed its roster.
- **Build time** = cost ÷ (category rate × faction factor). Rates in $ per second: infantry 40, vehicles 85, aircraft 110. Factors: Argent 0.85, Kiln 1.1, Fray 1.15, Null Directive 2.5. Clamps: infantry 3–14 s, vehicles 5–18 s, aircraft 10–18 s. Heroes 30 s; builders, harvesters, hackers and mode assets are fixed. Structures: cost ÷ (90 × factor), with Argent 0.85, Kiln 0.95, Fray 1.15 and Null Directive 1.2; minimum 8 s. Superweapons and headquarters are fixed.
- **Distance from Zero Hour:** at least 10% from the counterpart's price, both ways.
- **Tuning band.** The tables are the starting point. Task B may move any number by up to 15% without re-planning, provided rules 4 and 5 above still hold.

## 4. The numbers

### 4.1 Units and structures (tasks C and W)

Cost in $, "vs ZH" is the change from the Zero Hour counterpart's price ("–": no counterpart, or the ratio is meaningless). HP and build seconds are per entry (decision 3.1). The weapon column names a new library weapon where the unit leaves the shared one: damage type, damage, delay between shots, range. "(A)" rows are task A; "(D)" rows are task D, whose numbers depend on solar.io's defence decision (section 5.2). The Levy's price is per pair, as now.

Why the tank line looks like this: Sabre trades at range (180, alpha 60, fast, $1,000). Ram is cheap and tough with low damage and Linked ($700, 440 hp). Magpie is the mid scrap tank ($700, 380 hp). Rattler becomes the light tank its text describes: explosive autocannon, 280 hp, $550, strong against light vehicles and infantry. The cars split the same way: Dart is a transport with a gun, Bandit a cheap gun truck, Razor a fast, fragile bike.

**Argent units**

| Unit | Cost | vs ZH | HP | Build s | Weapon change |
|---|---|---|---|---|---|
| Warden | 225 → **250** | +11% | 120 → 130 | 6 → 7 | smartCarbine: small 10 / 500 ms / r115 |
| Lancer | 270 → **350** | +17% | 100 → 110 | 8 → 10 | smartMissile: AP 55 / 2200 ms / r175, air+ground |
| Needle | 600 → **700** | +17% | 80 → 90 | 12 → 14 | needleRifle: sniper 200→150, r330→300 |
| Conductor | 450 | – | 160 | 12 → 13 | – |
| Cipher | 300 | – | 90 | 6 → 8 | – |
| Wraith | 900 → **1250** | -17% | 380 → 400 | 30 | charges: blast 900→600, at most 4 planted |
| Mason | 1000 → **900** | -10% | 220 → 260 | 5 → 8 | – |
| Sabre | 850 → **1000** | +11% | 420 → 400 | 10 → 14 | coilgun: AP 60 / 1600 ms / r180; locomotor treadsFast (58) |
| Vigil | 1500 → **1650** | +50% | 760 → 820 | 15 → 18 | vigilCannon: AP 70 / 1600 ms / r185 |
| Dart | 400 → **450** | -36% | 160 → 180 | 8 → 6 | dartGun: small 7 / 280 ms / r140 |
| Longbow | 1200 → **1350** | +12% | 200 → 220 | 14 → 18 | missileArtillery range 420→400 |
| Lumen | 2000 → **1600** | -20% | 260 → 320 | 10 → 14 | – |
| Hush | 800 → **700** | -12% | 160 → 200 | 8 → 10 | – |
| Kite | 800 → **550** | -31% | 150 | 8 | – |
| Mender | 600 → **525** | -12% | 150 → 170 | 8 → 7 | – |
| ForwardRelay | 1200 | – | 250 | 8 → 10 | – |
| Ferry | 1200 → **1350** | +12% | 300 → 340 | 15 | – |
| Shrike | 1400 → **1500** | – | 160 → 240 | 12 → 16 | jetMissile clip 2→4 (A) |
| Shade | 1600 → **1800** | +12% | 160 → 220 | 12 → 18 | shadeStrike: explosion 110 r15, 2 per sortie (A) |
| Mantis | 1500 → **1300** | -13% | 240 → 300 | 12 → 14 | chinCannon: explosion 10 / 300 ms / r160 (A) |
| Comet | 2500 → **1900** | -24% | 180 → 280 | 15 → 18 | bomb 180→400, radius 60 (A) |

**Argent structures**

| Structure | Cost | vs ZH | HP | Build s |
|---|---|---|---|---|
| CommandHub | 2000 → **2400** | +20% | 1500 → 2200 | 60 → 50 |
| FusionPlant | 800 → **650** | -19% | 700 → 650 | 10 → 8 |
| MusterPoint | 600 → **500** | -17% | 800 → 700 | 12 → 8 |
| Foundry | 2000 → **1800** | -10% | 1100 → 1400 | 20 → 24 |
| FlightDeck | 1000 → **1200** | +20% | 900 → 1000 | 20 → 16 |
| Depot | 2000 → **1700** | -15% | 900 → 1100 | 20 → 22 |
| DropPad | 2500 → **2800** | +12% | 600 → 800 | 25 → 37 |
| OpsCenter | 2500 → **2000** | -20% | 900 → 1200 | 30 → 26 |
| Interceptor | 1000 → **1100** | +10% | 520 → 600 | 15 → 14 |
| RailBattery | 1000 → **1250** | +25% | 600 → 700 | 18 → 16 |
| OrbitalLance | 5000 → **4400** | -12% | 1000 → 1600 | 60 → 75 |
| ArgentWall | 50 | -50% | 400 → 450 | 2 |

**Kiln units**

| Unit | Cost | vs ZH | HP | Build s | Weapon change |
|---|---|---|---|---|---|
| Levy (per pair) | 290 → **260** | +16% | 120 → 110 | 6 | conscriptRifle: small 6 / 400 ms / r100 (keeps Linked) |
| Breaker | 380 → **350** | +17% | 100 → 120 | 8 | shapedCharge: AP 50 / 2400 ms / r140 (keeps Linked) |
| Splicer | 625 → **550** | -12% | 90 | 6 → 8 | – |
| Vesper | 800 → **1100** | -27% | 380 → 360 | 30 | – |
| Rigger | 1000 → **850** | -15% | 220 → 300 | 5 → 8 | – |
| Hauler | 600 → **500** | -17% | 180 → 240 | 10 → 8 | – |
| Ram | 1000 → **700** | -12% | 420 → 440 | 10 → 7 | ramCannon: AP 24 / 1000 ms / r140 (keeps Linked) |
| Anvil | 1600 → **1800** | -10% | 760 → 1000 | 15 → 18 | twinCannon: AP 36 / 900 ms / r150 |
| Thresher | 950 → **900** | +13% | 260 → 320 | 10 | – |
| Brand | 800 → **700** | -12% | 300 → 360 | 10 → 7 | – |
| Ember | 800 → **750** | -17% | 200 → 240 | 14 → 8 | – |
| Pyre | 1000 → **1250** | -23% | 200 → 280 | 14 → 13 | heavyArtillery: 100→160 explosion, radius 18→30 |
| Static | 800 → **650** | -19% | 160 → 180 | 8 → 7 | – |
| Hive | 1400 → **1550** | +11% | 360 → 400 | 12 → 17 | – |
| Hark | 800 → **600** | -25% | 150 | 8 → 6 | – |
| ForgeCrawler | 1800 | – | 500 | 8 → 10 | – |
| Flint | 1200 → **1050** | -12% | 160 → 220 | 12 → 10 | thermitePods: flame 30 r25, 4 per sortie (A) |
| Bison | 1500 → **1350** | -10% | 240 → 420 | 12 → 11 | – |

**Kiln structures**

| Structure | Cost | vs ZH | HP | Build s |
|---|---|---|---|---|
| CommandBunker | 2000 → **2200** | +10% | 1500 → 2600 | 60 |
| FusionFurnace | 1000 → **900** | -10% | 700 → 900 | 10 → 11 |
| DrillYard | 500 → **450** | -10% | 800 → 900 | 12 → 8 |
| AssemblyPlant | 2000 → **1650** | -18% | 1100 → 1500 | 20 → 19 |
| Airstrip | 1000 → **1100** | +10% | 900 → 1100 | 20 → 13 |
| SupplyYard | 1500 → **1300** | -13% | 900 → 1200 | 20 → 15 |
| DataCenter | 2500 → **2100** | -16% | 900 → 1000 | 30 → 25 |
| BroadcastCenter | 2000 → **1750** | -12% | 900 → 1200 | 30 → 20 |
| Blockhouse (D) | 400 → **350** | -12% | 700 → 800 | 10 → 8 |
| BroadcastMast | 500 → **450** | -10% | 500 → 450 | 10 → 8 |
| RotaryTurret | 1200 → **950** | -21% | 500 → 650 | 15 → 11 |
| FusionSilo | 5000 → **5600** | +12% | 1000 → 1800 | 60 → 90 |
| KilnWall | 50 | -50% | 400 → 550 | 2 |

**Fray units**

| Unit | Cost | vs ZH | HP | Build s | Weapon change |
|---|---|---|---|---|---|
| Tinker | 200 → **150** | -25% | 70 → 80 | 5 | – |
| Partisan | 175 → **135** | -10% | 120 → 100 | 6 → 3 | scrapRifle: small 8 / 450 ms / r105 |
| Barb | 250 → **225** | -25% | 100 → 90 | 8 → 5 | printedRocket: AP 42 / 1800 ms / r150, air+ground |
| Jack | 400 → **450** | +12% | 90 | 6 → 8 | – |
| Glitch | 800 → **650** | -19% | 90 | 6 → 8 | – |
| Rabble | 2000 → **1200** | – | 160 | 12 → 14 | – |
| Wire | 300 | – | 90 | 6 → 8 | – |
| Nomad | 1700 | +13% | 380 | 30 | – |
| Rattler | 800 → **550** | -39% | 420 → 280 | 10 → 6 | scrapAutocannon: explosion 14 / 500 ms / r140; treadsFast |
| Magpie | 800 → **700** | -12% | 420 → 380 | 10 → 7 | scrapCannon: AP 34 / 1100 ms / r145 |
| Bandit | 500 → **375** | -25% | 160 → 170 | 8 → 5 | bedGun: small 8 / 300 ms / r130 |
| Razor | 500 → **300** | -40% | 160 → 110 | 8 → 5 | bikeGun: small 6 / 250 ms / r110; wheelsFast (85) |
| Skitter | 550 → **500** | -45% | 160 → 140 | 8 → 5 | – |
| Hail | 1100 → **800** | +14% | 260 | 10 → 8 | – |
| Mire | 600 → **525** | -12% | 300 | 10 → 5 | – |
| Sling | 1100 → **1000** | -16% | 200 → 220 | 14 → 10 | slingMissile: explosion 120 r45 / 6500 ms / r400 |
| Tick | 350 | -61% | 160 | 8 → 5 | – |
| Trojan | 1200 → **950** | -21% | 160 | 8 → 10 | – |
| Snoop | 500 → **400** | -20% | 150 | 8 → 5 | – |
| Ark | 1000 → **850** | -15% | 360 → 400 | 12 → 9 | – |
| WarRig | 1400 | – | 300 | 8 → 10 | – |

**Fray structures**

| Structure | Cost | vs ZH | HP | Build s |
|---|---|---|---|---|
| Hideout | 2000 → **1700** | -15% | 1500 → 1600 | 60 → 45 |
| Cache | 1500 → **1200** | -20% | 900 → 800 | 20 → 12 |
| Camp | 500 → **425** | -15% | 800 → 650 | 12 → 8 |
| ChopShop | 2500 → **1900** | -24% | 1100 | 20 → 18 |
| Compound | 2500 → **2150** | -14% | 900 → 1000 | 30 → 21 |
| Bazaar | 2500 → **2250** | -10% | 600 → 700 | 25 → 22 |
| FlakNest (D) | 900 → **800** | -11% | 400 → 450 | 15 → 8 |
| Tripwire (D) | 400 → **300** | -25% | 120 | 8 |
| Warren | 800 → **650** | -19% | 500 | 10 → 8 |
| Hailstorm | 5000 → **4200** | -16% | 1000 → 1300 | 60 |
| Barricade | 50 | – | 400 → 350 | 2 |
| TankTrap | 50 | – | 400 | 2 |

**Null Directive units**

| Unit | Cost | vs ZH | HP | Build s | Weapon change |
|---|---|---|---|---|---|
| Mite | 150 | – | 60 | 3 | – |
| Ripper | 125 | – | 80 | 2 → 3 | – |
| Stalker | 175 | – | 130 | 3 | – |
| Packet | 175 | – | 70 | 3 | – |
| Audit | 350 | – | 90 | 5 | – |
| Spindle | 300 | – | 80 | 6 → 3 | – |
| Phalanx | 1025 → **950** | – | 300 → 320 | 7 → 10 | – |
| Auger | 800 → **750** | – | 400 | 8 | – |
| Assembler | 700 | – | 220 → 240 | 5 → 6 | – |
| Tote | 500 | – | 180 → 200 | 10 → 8 | – |
| Herald | 600 | – | 150 | 8 → 5 | – |
| Mandate | 1900 | – | 450 → 480 | 10 → 9 | – |

**Null Directive structures**

| Structure | Cost | vs ZH | HP | Build s |
|---|---|---|---|---|
| Core | 1800 | – | 1500 → 1700 | 60 → 50 |
| Reactor | 250 | – | 700 → 450 | 10 → 8 |
| Fabricator | 900 | – | 800 → 900 | 12 → 8 |
| Intake | 1200 → **1100** | – | 900 | 20 → 10 |
| Sentinel (D) | 600 → **500** | – | 500 → 550 | 15 → 8 |
| Veto | 800 | – | 400 | 15 → 8 |
| Blackout | 3500 | – | 1000 → 1200 | 60 |

Argent Wall, Kiln Wall, Barricade and Tank Trap keep their $50 (none is a Zero Hour price), with the health shown. Decoys keep their rule (a quarter of the real building) and follow the new prices automatically.

### 4.2 Superweapons (task U)

All three are $5,000 with a 240 s reload today, which is Zero Hour's price and slot. Each now gets its own price and tempo:

| Superweapon | Cost | Reload | HP | Build s |
|---|---|---|---|---|
| Orbital Lance (Argent) | 4,400 | 240 → 270 s | 1,600 | 75 |
| Sunfall / Fusion Silo (Kiln, the largest blast) | 5,600 | 240 → 300 s | 1,800 | 90 |
| Hailstorm (Fray) | 4,200 | 240 → 210 s | 1,300 | 60 |
| Blackout (Null Directive) | 3,500 (unchanged) | 150 s (unchanged) | 1,200 | 60 |

Damage is unchanged. Other power reloads stay as they are.

### 4.3 Upgrades (task U)

Today 62 of 74 upgrades cost a flat $1,000 and 30 s. They move to three tiers, set per upgrade through the `cost` the `upgrades` mapping already accepts:

| Tier | Price, time | Upgrades |
|---|---|---|
| Unit kit | $400, 20 s | Kite Gun, Spike Missiles, Rocket Pods, Thermite Bomb, Rattler Rocket, Skitter Ammo, Snoop Scan, Runner Boots, Stun Grenades, Breach Kit, Seize, Seizure Teams, Booby Trap (renamed), Camo Netting (renamed), HE Payload, Blight Payload, the three roof add-ons (Bunker, Rotary Gun, Broadcast Mast) |
| Faction line | $850, 35 s | Plasma Injectors, Sealed Suits, Graphene Plating, Drone Hardening, Seeker Missiles, Decoy Swarm, Aircraft Plating, Rail Rotors, White Thermite, Loop Broadcast, Shrapnel Mines, EMP Mines, Orbital Tap I, AP Rounds, AP Rockets, Junk Repair (renamed), Adaptive Tarps, Fortified Structures, Arm the Rabble |
| Doctrine | $1,600, 60 s | Hammerfall, Combat Uplink, Logistics AI, Unity, Hot Shells, Fusion Drives, Purge Shells, Blight Strain B, Orbital Tap II |

Unchanged: the uplinks and Escalation Protocol ($1,500); the escort drones (priced as their objects); Decoy Mode and Make Real (the decoy rule). Firewalls go to $700 (I) and $1,200 (II). Penetrator Warheads and Corrosive Shells stay hidden.

**Renames** (labels identical to Zero Hour's; the names are proposals): Booby Trap → Rigged Doors; Camo Netting → Scrap Shrouds; Junk Repair → Field Welds; Scout Drone → Sensor Drone; powers Ambush → Uprising and Sneak Attack → Breakout. A rename touches the faction document, the `assignments.json` keys, the AI build orders, strings, icon index entries and the tests that name them.

### 4.4 Aircraft (task A, after probe A0)

Today the jets carry two 40-damage missiles per sortie for $1,200 to $1,600 at 160 hp, and Comet costs $2,500 for one 180 bomb. Whether jets re-sortie reliably was not established (`balance-dynamics.md` item 5). **A0 measures that first.** If the re-arm loop is broken, that is a sim fix inside this batch and the numbers below wait for it.

| Aircraft | Cost | HP | Per sortie | Role it should play |
|---|---|---|---|---|
| Shrike | 1,400 → 1,500 | 160 → 240 | 4 × 40 jet missiles (clip 2 → 4) | Air superiority; also hits vehicles |
| Shade | 1,600 → 1,800 | 160 → 220 | 2 × 110 explosion, radius 15 | Stealth strike on defences, artillery and structures |
| Flint | 1,200 → 1,050 | 160 → 220 | 4 × 30 flame, radius 25 | Cheap strike on infantry and groups |
| Comet | 2,500 → 1,900 | 180 → 280 | 1 × 400 explosion, radius 60 | Structure killer: 3 sorties for a 1,100 hp building |
| Mantis | 1,500 → 1,300 | 240 → 300 | continuous: 10 explosion / 300 ms | Gunship against vehicles and infantry |
| Bison | 1,500 → 1,350 | 240 → 420 | unchanged rockets | Heavy transport gunship: survives anti-air |

The AI building aircraft is step 5, not this pass. Duels have no airfield, so aircraft are judged by A's scenario, not by the duel table.

### 4.5 Veterancy and kill value (task V)

- **Kill value** (experience a killer earns): v = cost × 0.05, minimum 5, maximum 150, per victim level × [1, 1.25, 1.5, 2].
- **Thresholds** for a unit's own levels: [0, 2v, 5v, 10v] with its own v. A unit reaches Veteran by killing about twice its own cost.
- **Skill points** (player rank): `skillPointValue` = cost × 0.04 per victim level × [1, 1.25, 1.5, 2]. Task B adjusts the 0.04 so the ranks an AI reaches per game stay within ±20% of the T0 baseline. The rank thresholds are not changed: the rank and path system is solar.io's open question.
- **Structures pay:** experience cost × 0.025 and skill points cost × 0.02. Walls, decoys, traps and helper objects pay nothing, so they cannot be farmed.
- **Bonus table** (2050 `gameData`; Zero Hour's is 120/130/150 health, 110/120/130 damage, 110/120 rate of fire):

| Level | Health | Damage | Rate of fire |
|---|---|---|---|
| Veteran | 115% | 100% | 110% |
| Elite | 135% | 110% | 115% |
| Heroic | 160% | 120% | 125% |

Worked examples for the content test: Ripper ($125) v 6, thresholds 12 / 30 / 60. Sabre ($1,000) v 50, 100 / 250 / 500. Comet ($1,900) v 95, 190 / 475 / 950. Depot ($1,700) pays 43 experience and 34 skill points.

### 4.6 Economy constants (task E, lowest priority, can be cut)

The loop's numbers are Zero Hour's: 75 a box, 4 boxes a trip, 400-box docks, $10,000 to start, 50% back on a sale. The changes below keep income the same:

| Constant | Now | New | Effect |
|---|---|---|---|
| Value per box | 75 | 50 | – |
| Boxes per trip: Hauler, Tote / Ferry / Tinker | 4 / 8 / 1 | 6 / 12 / 2 | Same income per trip, except the Tinker: +33%, on purpose (Fray's harvester is the weakest at $300–500 a minute) |
| Boxes per dock | 400 | 600 | Same $30,000 per dock |
| Starting cash | 10,000 | 9,000 | Openings are cheaper after section 4.1 |
| Sell refund | 50% | 40% | – |
| AI wealthy / poor thresholds | 7,000 / 2,000 | 6,300 / 1,800 | Scaled with the starting cash |

Also correct `docs/decisions.md` "Economy x1.5", which contradicts the shipped numbers. The AI build orders' `creditsAtLeast` and `savesFor` amounts are re-read against the new prices in tasks C and E.

## 5. Parts that wait on solar.io

Each part is a separate task that the rest of the batch does not depend on. Only the balance gate (B) and the re-record (R) wait for all three answers.

### 5.1 F: the 2050 AI needs a spotter (recommended: yes)

- **Rule.** In `canAutoTarget` (`packages/sim/src/combat/targeting.ts:23`), a seeker whose template id starts `u2050.` applies the visibility check whatever its owner's type. Zero Hour keeps EA's `AI::UNFOGGED` exemption. The `u2050.` prefix test is the same one the 11/07 fight-back rule uses.
- **Scope.** Automatic acquisition only: idle, guard, attack-move and fight-back all go through `canAutoTarget`. The skirmish AI's scripted orders (wave paths, power targets) keep EA's map knowledge. Artillery still fires at what its own front line sees; it stops shelling targets nobody on its side sees.
- **Proof.** The blind-Longbow probe as a committed scenario: computer-owned with no vision, 0 shots; with a friendly unit in sight of the target, it fires. The Zero Hour suite is unchanged.
- **Size.** Under a day. It moves every 2050 AI hash, so it belongs in this batch. It can be built before solar.io answers, but stays off the integration branch until he answers.
- **If solar.io says no:** no work. The balance figures then keep the artillery skew the review describes.

### 5.2 D: defences against vehicles

**D-A (recommended): every faction gets one anti-vehicle defence, and no new models are needed.** Target: a defence beats two main battle tanks and loses to three, and artillery out-ranges it.

| Faction | Defence | Change | Cost | HP | Weapon |
|---|---|---|---|---|---|
| Kiln | Blockhouse | Becomes a casemate: an anti-vehicle gun plus the 5-infantry garrison | 400 → 750 | 700 → 850 | casemateGun: AP 55 / 1400 ms / r200 (39 a second against vehicles) |
| Fray | Flak Nest | The three Barbs fire anti-vehicle rockets at air and ground | 900 → 800 | 400 → 450 | nestRockets: AP 38 / 900 ms / r220, air and ground (42 against vehicles, 34 against aircraft) |
| Fray | Tripwire | Stays the burst trap, cheaper | 400 → 300 | 120 | unchanged |
| Null Directive | Sentinel | Keeps its anti-infantry gun and gains a secondary lance | 600 → 850 | 500 → 650 | + sentinelLance: AP 50 / 1300 ms / r210 (38 against vehicles) |
| Argent | Interceptor, Rail Battery | As in section 4.1 (Rail Battery range 450 → 400) | – | – | – |

The check: one Sabre (60 AP every 1.6 s against Defense armour at 50%) does about 19 a second to an 850 hp casemate. One casemate kills a Sabre in about 10 s. Two Sabres lose; three win. The Sentinel's two weapons rely on the sim's choose-best-weapon (`combat/weaponSet.ts:277`), the same path the Mandate's gun and rockets use today.

**D-B: bases are held by armies.** Re-cost only: Blockhouse $350, Flak Nest $800, Tripwire $300, Sentinel $500, with weapons unchanged and the health in section 4.1. Argent's Interceptor stays the one anti-vehicle defence, as its faction trait. `docs/decisions.md` records that defences are pickets against infantry and air.

Either way the Rotary Turret stays anti-infantry and anti-air ($950, 650 hp).

### 5.3 M: a plain move does not fire back (recommended: keep the 11/07 rule, so no task)

If solar.io reverses it: a human unit on a plain move fires at enemies inside its weapon range without stopping or leaving its path. The sim has no fire-while-moving behaviour for a moving unit that I could point to, so this needs its own probe and design. It is a medium-sized sim task that moves hashes. If he wants it, it should be its own plan rather than ride in this batch.

## 6. Tasks

"Hash" means the task moves 2050 scenario hashes. Every task leaves Zero Hour unchanged. Sizes: S is up to a day, M a few days.

### Start now (no decision needed)

| ID | Task | Depends on | Hash | Size |
|---|---|---|---|---|
| T0 | **Baseline.** Cut `feat/2050-rules-pass`. Record the originality checker (372), duels on full rosters (3 seeds, `--jobs 4`) and AI against AI (all pairings, normal, mapseeds 1,2,3 at S, 2 sim seeds, both starts) into `.scratch/balance/t0-*`. Note the counts the gates compare against: flagged units, cross-pairing rates, average rank reached, timeouts. | – | no | S |
| A0 | **Jet re-sortie probe.** A scenario: two Shrikes from a Flight Deck against a target 1,500 away; count sorties in 180 s. If they do not re-arm, find out why before task A. | – | no | S |
| K1 | **Strip `replaces` and Zero Hour names from the 2050 design text.** Remove the `replaces` fields (units, structures, faction), the upgrade and power tuple slot (`factionDocs.ts` shape and its readers), the "Replaces:" lines in `argent.md`, `kiln.md` and `fray.md`, "Replaces USA/China/GLA" and "Costs start at the Zero Hour value" in `README.md`, "GLA" in the faction docs, and "Zero Hour" in `voice/designs.json`. The checker keeps its `replaces` kind, now at 0, so a regression shows. **The rules output must not change** (`content -- check` shows no rules diff). | – | no | S |
| K2 | **Per-entry tuning input.** `tools/content/tuning.json` (decision 3.1), read by `build-rules.ts`, with `fromTuning` in the draft report; the `{primary, secondary}` weapon slot form; the two selector build errors (decision 3.2); the "no cross-faction twin" and "no near-ZH cost" content tests (the second reads the stock cache and skips without it, like the checker). An empty tuning file builds byte-identical rules. | – | no | M |
| K3 | *(Optional)* `npm run content -- value`: the section 3.5 value table per unit, for the tuner. | K2 | no | S |
| K4 | **Neutral tokens.** Sim aliases for the Zero Hour proper-noun component types and power enums (decision 3.3); the toolchain emits them for 2050; the checker counts aliases as signatures and gains the `token` kind. Run the Zero Hour suite. | – | yes (2050 content hash) | M |
| G | **Remove the nine sub-factions.** Drop `generals` from the faction docs and their markdown sections; `build-rules` stops writing general factions and their objects. Update everything that names them: the `Hot Shells` selector (`bastion`), `apps/game/src/ui/theme2050/factions.ts`, `iconIndex.json`, `art.test.ts`, the scenarios and tests that use Assault Bison, Warferry or Bastion (re-point them to a base unit with the same ability, or delete them if the ability belongs only to a sub-faction). The art and audio stay in the release, unused. `docs/decisions.md` notes that they are kept for the path design. | – | yes | S–M |
| C | **Re-cost, health and build time** for every entry in section 4.1, apart from the (D) rows: costs in the faction docs, health and build time in `tuning.json`, and the AI build orders' credit thresholds re-read. Do this before W so W's duels compare against the final prices. | K2, G | yes | M |
| W | **Differentiate the twins:** the new weapons in section 4.1 (library, `weapon` map, weapon-kinds rows and looks), two locomotors (`treadsFast` 58, `wheelsFast` 85), Needle and Wraith burst cuts, and every upgrade selector re-pointed. | C | yes | M |
| V | **Veterancy and kill value** (section 4.5): `experience` and `skillPointValue` from cost (a rule in `build-rules`, overridable per entry in `tuning.json`), structure value, the bonus table in the 2050 defaults. | K2 | yes | S |
| A | **Aircraft** (section 4.4), after A0. | A0, C | yes | S |
| U | **Upgrades and powers:** the tiers, superweapon prices and reloads, the six renames. | C | yes | S |
| E | **Economy constants** (section 4.6). Can be cut without affecting the rest. | C | yes | S |

### Needs solar.io's decision

| ID | Task | Decision | Hash | Size |
|---|---|---|---|---|
| F | The 2050 AI needs a spotter (section 5.1). | Spotter, or EA's rule | yes | S |
| D | Defences, D-A or D-B (section 5.2). | Add anti-vehicle defences, or accept army-held bases | yes | S |
| M | Fire on a plain move (section 5.3). | Recommendation is to keep the rule, so no task | – | – |

### Closing (after the three answers)

| ID | Task | Depends on |
|---|---|---|
| B | **Balance gate.** Duels, then AI against AI with the same options as T0. Tune inside the ±15% band until gate 7 holds. **At most two tuning rounds; after that, report the remaining flags to solar.io rather than starting a third.** Duel tuning can start before F lands; the AI-against-AI half cannot. | all of the above |
| R | **Re-record and document.** Final 2050 scenario hashes and pinned counts; `npm run test-saves`; the Zero Hour suite (185, with `nohup … & disown`, stock packs outside `/private/tmp`); the originality run against gate 1. Docs: a `docs/decisions.md` entry with the before and after checker counts, the balance tables, and the decisions F, D and M; the costs in the faction markdown; `DRAFT.md` regenerated; `docs/qa/test-saves.md`. | B |
| Q | **Tester pass** (`quality-assurance-tester`, `cwd` = the branch's worktree). Gates 1–12 as written. One browser walkthrough in the VM browser (`docs/qa/vm-browser.md`): an Argent game against the Kiln AI, checking the new prices on buttons and tooltips, a veterancy rank-up, an aircraft sortie, and one test save loading. | R |

**Order:** T0, A0, K1, K2 and K4 in parallel. Then G → C → W → V → A → U → E with one coder on the rules files. F and D slot in when solar.io answers. Then B → R → Q, and one merge to main.

## 7. Risks and where testing should concentrate

- **Zero Hour bleed (highest).** K4, F and any A0 fix touch the sim. Proof: the 185 Zero Hour scenarios with unchanged hashes, and no change under `packages/importer`. Run the suite after each sim task, not only at the end.
- **Upgrades that silently stop working** when units move to new weapons (decision 3.2). The K2 build errors are the guard. To check that the guard works, point one selector at a weapon nobody fires and watch the build fail.
- **AI stalls under new prices.** Build-order credit thresholds, `savesFor` (the Null Directive Blackout) and the wealth thresholds all assume today's prices. The harness flags timeouts, and gate 7 needs zero.
- **Rank pacing.** Kill value now scales with cost, and structures pay. T0's average rank per AI game is the reference (section 4.5).
- **Saves and mods.** Every 2050 save made before the merge stops loading; tell solar.io before merging. solar.io's mod state (`GEN_OVERLAY_DIR/mods/2050.json`) may name removed sub-faction templates or changed fields. Check read-only that it still validates (`npm run overlay -- validate`) and report what breaks; do not edit his file.
- **Measure gaming.** Aliases must still count as signatures, and cost moves must clear 10%, not just $25 (gates 1 and 2).
- **Scenario expectations that name weapon ids** (for example `u2050.Weapon_AaMissile` in the ability scenarios). Update them, but never relax an expectation to make it pass.

## 8. Not in this pass

Fight-back that closes distance and attack-move wasting time on walls (`balance-dynamics.md` items 6 and 8); projectiles and ground fire (step 3); the faction signature rules, hacker field role, mode payoffs and hero kits (step 4); the AI using its roster and aircraft (step 5); the rank and path system; two-level unit veterancy (section 9); the tech-chain links; `tools/skin-art/skin2050_zh_sizes.json`, `footprints.json` and `voice/zh-templates.json`. Those last three are part of solar.io's open "EA-derived text in the repo" decision, and the cost checker needs the size table's pairs.

## 9. Questions for solar.io

1. **Fog:** must the 2050 AI have a spotter (recommended), or keep EA's rule? (F)
2. **Defences:** D-A, an anti-vehicle defence for Kiln, Fray and the Null Directive without new models (recommended), or D-B, bases held by armies? (D)
3. **Plain move:** keep the 11/07 rule (recommended)? (M)
4. **Veterancy levels:** did "Promotions: two levels only" (10/26) mean unit veterancy? This plan reads it as the rank tiers and keeps three unit levels with new numbers. If you meant two, it is a data change inside task V.
5. **Names:** are Rigged Doors, Scrap Shrouds, Field Welds, Sensor Drone, Uprising and Breakout acceptable, or do you want to name them?
6. **Economy:** change the Zero Hour economy numbers now (task E, income-neutral apart from the Tinker's +33%), or leave them for later?
7. **Saves:** your own 2050 saves from before the merge will not load afterwards. Is that acceptable, as in step 1?
