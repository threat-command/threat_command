# 2050 generals: building Kiln (Ironclad, The Host, Firestorm, Kiln Standard)

Status: build plan for track `generals-kiln` (base `main` 4f937d94d). The product design is approved and does not change: `docs/plans/2050-generals-kiln-fray-null.md` (Kiln section, shared conventions, "What the build needs", art row). The machinery is Argent's, as `docs/plans/2050-generals-build.md` describes and main ships it. This page says what Kiln adds to it, where each new number is read, and how the work splits.

**Recommendation:** ready to implement. Groups 1 to 3 can start now. Two slices (K7, K10) carry a default for an open question (end of page); they can be built on the default and changed by data if solar.io answers otherwise.

## 1. Findings

### 1.1 What already exists

- **All four Kiln powers on the cards exist.** Coolant Burst, Smoke Line, Stoke and Conscription are power rows hosted on the Command Bunker (`tools/content/assignments.json:373-376`). Coolant Burst and Stoke are `power.heatSet` (`packages/sim/src/combat/heatSet.ts:63`, modes `zero` and `nearCap`). Smoke Line is `power.lineSpawn.smoke`. Conscription is a `power.spawn` of `$batch:levy` twice, targeted at a Drill Yard or Hive.
- **Dig-in exists.** The Pyre's "Deploys to fire" is `ai.deployStyle` (`packages/sim/src/ai/deployStyle.ts`, Zero Hour's DeployStyleAIUpdate). It sets status and condition `deployed` (`deployStyle.ts:160-163`), and the unit can only fire while deployed. The Crucible is a deploy-style tank whose gun is long-ranged; "vents heat into armour" is the only new part (K5).
- **A bomber that lays a strip exists.** The Comet's `lineRun` (`packages/sim/src/combat/lineRun.ts`) flies a drawn line and drops a weapon's rounds evenly along it, and its AI rule already exists (`doctrine/mechanics.ts:104,252`). The Cinder is a Kiln `aircraft.bomber` with `lineRun` and a bomb whose detonation leaves a Kiln fire field (K10).
- **Line targeting exists, and Firebreak does not need Strike Corridor's sim.** The drag-a-line button (`needTargetLine:<max>`, `packages/client/src/ui/powerModel.ts:11-21`, `lineTarget.ts`) is shared by Smoke Line, Deep Bore, Hardline and Strike Corridor. Strike Corridor's sim power spawns aircraft; Firebreak is a `power.lineSpawn` (`combat/lineSpawn.ts`, the Hardline and Smoke Line precedent) laying fire-wall segments. The munition `fireWallSegment` already exists (`tools/content/archetypes/munitions.json:17`) and has a field look (`tools/world/make-generic-look.ts:647`).
- **Heat draw does not exist.** The heat component offers `setHeat` and `feed` (`combat/heat.ts:86-105`); nothing takes heat out of a neighbour. The Stoker needs a small component (K5).
- **No-death clamp exists for one body kind only.** `body.highlander` clamps damage at health − 1 except unresistable (`combat/body.ts:257`). Unbroken needs a timed, per-player version (K6).
- **Brand and Ember leave no burning ground today.** Their weapons `flamer` and `artillery` (`archetypes/weapons.json:17,24`) carry no detonation OCL, and the fire-field munitions (`munitions.json:12-22`) are used by no 2050 weapon. The design's "burning ground from the Brand and Ember lasts twice as long" has nothing to lengthen (open question 1).
- **Kiln fire never hurts Kiln today.** Every field weapon hits enemies only (`radiusDamageAffects: ["enemies"]`, `weapons.json:136-140`). So `fire.friendlyHeat` adds heat to Kiln units standing in Kiln fire; there is no damage to take away.

### 1.2 Conflicts with Argent's machinery (each has a decided fix)

| conflict | where | fix (slice) |
|---|---|---|
| `playerFactor` multiplies, defaulting to 1, and ignores 0 (`player/factors.ts:24-31`). `fire.friendlyHeat 1` then reads the same as absent, `heat.splash 0` is dropped, and `heat.start 0.5` cannot mean "start at half" against a default of 1 | factors.ts, validator `lib/generals.ts:191,274` | K0 adds `playerFactorNamed(world, player, name): number \| undefined`: the product over owned upgrades that **name** the factor (0 allowed), `undefined` when none does. The validator accepts 0 only for factors listed as presence factors (`heat.splash`) |
| The Host's `quantity` Levy 3: Levy is not an entry the Host adds, and the toolchain refuses quantity on anything else, because the batch size lives on the factory (`build-generals.ts:81`, production reads it at `production/production.ts:95`) | toolchain, production | K4 adds `playerEffects.quantity: { object, quantity }[]`, read at `production.ts:95` before the factory's own modifier. K1 compiles `tilt.quantity` on an entry the general does not add into it. The Null Directive's Swarm (Stalker 2, Ripper 2) needs the same thing later |
| Crawler Convoy (Forge Crawlers cost 30% less) is a trait card with a price change. Traits may not change prices (`lib/generals.ts:79` `TRAIT_KEYS`), because a refund uses the price at cancel time (`production.ts:139`) | toolchain, production | K7 records the price paid on each queue entry (written to the save and the hash only when it differs from the list price) and refunds that. K1 then lets a trait carry `cost` (open question 2) |
| Forward Forges "trains 25% faster" is a rate on one **producer**; `buildTime` changes the time of a **template** wherever it is built | production | K4: the Forge Crawler's production config names a factor (`trainFactor: "crawler.train"`, the `mesh.reach.stratos` naming precedent) that scales its queue's progress per tick |
| Card keys clash. Ironclad's *Long Barrels* (vehicle weapons +15%) and Standard's *Long Barrels* (weapons +10%) differ; *Veteran Crews* is already Argent's, and a `startVeterancy` trait may sit on one ladder only (`build-cards.ts:152`) | `cards` table | K1 adds an optional card `label` (the printed name). Keys stay unique (`Ironclad Long Barrels`, `Kiln Veteran Crews`); the player sees the design's names |
| `speed` is reserved but not built. The Ram's Charge owns `Locomotor.speedFactor` and resets it to 1 (`move/locomotor.ts:465,506`; `combat/ramCharge.ts:65`) | locomotor | K4 adds an `upgrade.speed` component (an object upgrade, triggered by the general's upgrade, like `upgrade.maxHealth`) that sets a separate `upgradeSpeedFactor`, multiplied in `maxSpeed` (`locomotor.ts:462-467`) next to the charge factor. It is written to the hash only when it is not 1. Rejected: reading `playerEffects` live in `maxSpeed`, because the locomotor has no owner or world handle and it is a hot path |

### 1.3 The eight Kiln factors: where each is read, and what its number means

"Named" means `playerFactorNamed`: `undefined` when no owned upgrade names the factor. In that case nothing changes and no float operation runs, so Standard Kiln and every other world hash as before.

| factor | used by | reader site | meaning in code |
|---|---|---|---|
| `heat.cap` | Firestorm 1.25, Deep Sinks ×1.2, Hot Blood (Flame Reach) ×1.15 | `HeatBody.cap()`, `combat/heat.ts:76-78` | cap = `cfg.cap` × (1 + `heatSinkCap` with Heat Sinks) × `playerFactor('heat.cap')`. Every `cap()` caller follows: tiers, overheat, Stoke's `nearCap`, the snapshot byte |
| `heat.bonus` | Firestorm 1.10, White Heat 1.15 | `WeaponSet.bonusOf`, `combat/weaponSet.ts:199-202`, as `heatBonusBoost` beside `meshBonusBoost` (`combat/aura.ts:66-74`) | while any `heat1..N` condition is on (the unit is hot, tier ≥ 1), the damage field gains `factor − 1`: 1.15 means +15% damage on top of the tier bonus. Both together: 1.10 × 1.15 gives +26.5% |
| `heat.splash` | Firewalkers 0 | `HeatBody.burn()`, share at `heat.ts:165` | share × named value (0: no splash). The object's own burn is unchanged. Absent: unchanged |
| `heat.start` | The Host 0.5 (infantry) | `HeatBody` construction of a **new** object (not a checkpoint rebuild: the restore overwrites `heat`) | starting heat = named value × cap. The object reads the factor its heat config names in a new optional `startFactor`; the Levy (and the Stoker) name `heat.start` |
| `heat.start.plant` | Hot Start 0.5, Banked Fires (Thick Hulls) 0.5 (Ram and Brand) | same | the Ram's and Brand's heat config name `heat.start.plant`. A separate name, because one per-player factor cannot select objects |
| `heat.armour` | Ironclad 1.0, Forged Plating 1.0 (Standard), Slag Armour ×1.5, Iron Column ×1.6 | a body wrapper installed in `HeatBody.onCreate` (`heat.ts:52-67`; the `latticeBody.ts:33` / `shield.ts:42` precedent), on heat objects with kind `VEHICLE` and not `AIRCRAFT` | health damage × (1 − 0.20 × named value × heat/cap). 1.0 is 20% less at the cap, 10% at half heat; ×1.5 is 30% at the cap. 0.20 is `HeatConfig.armourAtCap` (default 0.2). It covers every health damage except healing, so it includes the vehicle's own overheat burn (assumption A2) |
| `fire.duration` | Lasting fire 2, Scorched Earth ×1.5 | new `kilnFire` component (K3) on Kiln fire-field objects, at creation, through `setLifetimeRange` (`combat/lifetime.ts:35-42`) | lifetime × factor (Firestorm: 4 s becomes 8 s; with Scorched Earth 12 s) |
| `fire.radius` | Wildfire 1.25 | `kilnFire`, through an optional bonus hook on `FireWeaponPeriodic.fire` (`fire/periodic.ts:62-72`; the class stays Zero Hour's, the scorchField wrapper precedent at `scorchField.ts:28`) | the field weapon's `radius` bonus × factor, and the friendly-heat radius with it |
| `fire.friendlyHeat` | Firestorm 1 | `kilnFire`, on each field pulse | named: every heat object of the field's owner inside the field's radius is `feed`-ed (`heat.ts:98`) the pulse's damage × the value. Kiln units in their own fire heat up and take no damage (they never took any). Absent: nothing |
| `crawler.train` | Forward Forges 0.7 | `production.ts` queue progress, for a producer whose config names it | the time of each entry the Forge Crawler trains × factor |

Dug-in Crucible: `HeatConfig.deployedArmourAtCap` (first value 0.3) adds a reduction of `deployedArmourAtCap × heat/cap` while the object has status `deployed`. It runs in the same wrapper and adds to `heat.armour`, and is read for any player. The combined reduction is capped at 0.6.

`KNOWN_FACTORS` (`lib/generals.ts:23`) gains a factor in the slice that adds its reader, never earlier. The build refuses a factor that nothing reads.

### 1.4 Mode units move in, and the mode picker goes

- **Cooled defences to Ironclad.** Today they are Mode Defensive on `blockhouse` and `rotary-turret`: the heat `coolUpgrade` (`assignments.json:245,336`), the scorch lines (`:246,337`, `scorchField` default `requiresUpgrade` at `archetypes/components.json:301`), and the `modeLook` row (`:358`). They move to Ironclad's `grants` in `generals.json` (the Hardlight `arcGunByUpgrade` precedent, commit fce4437c8), with `coolUpgrade` and the scorch `requiresUpgrade` set to `u2050.Upgrade_GeneralIronclad` in the Kiln rows. The Fusion Furnace has no mode effect left (Smog went in B5), so the design's "fusion-furnace" in the grant row covers nothing.
- **Forge Crawler to The Host.** `production.forge-crawler.requiresUpgrade: Mode Aggressive` (`assignments.json:378`) goes; the Host's `adds: [{ slug: forge-crawler, from: start }]` replaces it. The ability line "Only Aggressive commanders can build it" (`assignments.json:235`, and `docs/skins/2050/kiln.json`) becomes "Only Host commanders can build it". The AI team `Forge Crawler` (`ai/build-orders/kiln.json:63`, `requiresUpgrade: Mode Aggressive`) moves into the Host overlay.
- **Mode picker.** No code. When `content/games/2050.json` `setup.generals` holds Kiln entries (written by the toolchain from `generals.json`), a Kiln slot takes a General (Standard, Ironclad, The Host, Firestorm; AI slots also Random, never Standard) and no mode (`apps/game/src/ui/theme2050/setupModel.ts:154-166`). A stored Kiln mode decodes as Standard. Fray and the Null Directive keep their modes.
- **Five ranks.** Kiln states its own rank table in `assignments.json` (Argent's `ranks`, `:15`, commit 9551263cc: 0 / 120 / 350 / 700 / 1200, one point at each of ranks 2 to 5). The faction document's `promotions` go to `{}`. Kiln's ladders come from `generals.json`, Standard included.

### 1.5 Capstones

| capstone | build | state |
|---|---|---|
| **Unbroken** (vehicles cannot drop below 1 health for 20 s; cooldown 5 min) | `power.unbroken`, with no target, on the Command Bunker (`byCard`). A timer on the player like Total Network's. The floor is a body hook at `body.ts:257` (the highlander clamp, extended to "this object's owner's Unbroken runs"), reached through an optional per-object flag that only an `unbroken` marker sets. The toolchain puts the marker on Kiln vehicles that are not aircraft | `PlayerState.unbrokenUntil`, written to the hash only while present (reserve tag `0x65` in `core/world.ts:430`), cleared in the economy step beside `standFastUntil` (`player/economy.ts:251`). It covers all damage, unresistable included, so heat burn and the Thermite Charge do not kill (assumption A2) |
| **Total Mobilisation** (every Drill Yard, Hive and Forge Crawler trains free Levies for 45 s; cooldown 5 min) | `power.totalMobilisation` on the Bunker; a `mobilise` marker on those three producers. While the owner's timer runs, each finished, online marker makes one Levy batch at its exit every Levy build time (the player's build-time and quantity effects applied), free and outside its queue (assumption A1) | `PlayerState.mobiliseUntil` (tag `0x66`), plus each marker's next-batch tick, saved and written to the hash only while running |
| **Firebreak** (a wall of fire along a drawn line, 600 long, for 30 s; cooldown 5 min) | Data only: `power.lineSpawn` with `needTargetLine:600`, one segment every 40 from A, each a Kiln fire field (`fireWallSegment` with a 30 s lifetime and `kilnFire`). Under Firestorm its segments heat Kiln units inside them and follow `fire.duration` and `fire.radius` | none beyond lineSpawn's |

### 1.6 Computer player

- **How a general's plan is chosen.** `aiplayer/index.ts:22-23`: the controller takes `skirmishAi[aiPlanKey(faction, generalUpgrade)]` for the general its player owns, else the faction's plan. `build-ai.ts` `resolveGeneral` (`:240`) applies the overlay `ai/build-orders/kiln.json` `generals.<key>` to the Standard order. The coverage check requires every general an overlay (even an empty one) that names its added units and buys its ladder or says why not.
- **Doctrine.** Kiln's plan already runs the doctrine passes `abilities`, `powers` and `support` (`kiln.json` `doctrine`). A general inherits them. Coolant Burst and Stoke are `doctrine/heatPowers.ts`; Smoke Line is `visionPowers.ts`. Each new capstone needs a pass (the `standFast.ts` and `strikeCorridor.ts` precedent) and a row in `doctrine/mechanics.ts` (the check refuses a power kind without one). The new components need rows too: `heatDraw` and `kilnFire` are engine rows, and `unbroken` and `mobilise` are markers.
- **Styles as overlays.** Ironclad Turtle: no Airstrip step and no air teams, Crucible teams `stayHome` at the front-defence circle, where deployStyle digs them in when they are idle on guard. Then one armoured `mass` push. Host Swarm: the Forge Crawler team at priority from minute 3 with `moveFirstBuildAfter`, and a short mass value and fallback so waves leave often. Firestorm Raider: Flint and Cinder teams whose targets are harvesters and supply first. The Cinder's line rule (`abilities.ts` `lineRun`) is the Comet's richest-cluster rule; a harvester bias, if needed, is a parameter on that rule (a shared file; see section 4).
- **Standard's sciences.** `kiln.json` `sciences` still lists the old two-rank cards (`CoolantBurst`, `Stoke` ...). They become sets of `Card_Kiln_R<n>_<Card>` wrapper sciences, four per set.

### 1.7 New units and stand-in art

| unit | build | stand-in (`tools/content/art-scale.json`) |
|---|---|---|
| Crucible | Kiln vehicle; `ai.deployStyle` (the Pyre's `deploy` ability); one long gun (first value: range 420, AP); heat with `deployedArmourAtCap`; hidden until Ironclad's card | `artOf` the Anvil, `grow` about 1.15, `tint` |
| Stoker | Kiln heavy infantry; flame lance (a `flamer` variant, range 90); heat; `heatDraw` (each second, up to 6 heat from every own heat object within 120, into its own heat through `feed`, never past its cap) | `artOf` the Breaker, `grow` about 1.2 |
| Cinder | Kiln `aircraft.bomber`; `lineRun`; a bomb whose detonation OCL makes a Kiln fire field (`kilnFire`, 4 s base); rearms at the Airstrip | `artOf` the Flint, `grow` about 1.3 |

**Muzzle rule:** every armed 2050 model needs a muzzle point, and a test fails without one (`AGENTS.md`, `npm run content -- muzzles`). A unit wearing another's art takes its points through `tools/content/muzzle-overrides.json` (a `derive` or hand-placed entry for the new id). K8 to K10 each add theirs and run `content -- muzzle-report`.

## 2. Slices

Each slice is about two hours of coder time, lands on `track/generals-kiln` on its own, and runs its package's tests. Generated files (`content/packs/u2050-rules/*`, `skirmishAi.json`, `content/games/2050.json` `setup.generals`) are rebuilt after each merge into the track, never hand-merged. Risk: **R** = shared with Zero Hour, saves or legality; **O** = ordinary. Each R slice gets its own tester in the coder's worktree. O slices are tested once per group, after the group merges.

| id | slice | owns | depends on | done when (observable) | risk |
|---|---|---|---|---|---|
| K0 | Contracts and accessors | `packages/sim/src/contracts.ts` (`PlayerEffectsDef.quantity`, `PlayerState.unbrokenUntil`/`mobiliseUntil`), `packages/packs/src/simComponents2050.ts` (HeatConfig `startFactor`, `armourAtCap`, `deployedArmourAtCap`; configs for `heatDraw`, `kilnFire`, `upgrade.speed`, `unbroken`, `mobilise`, the two powers), `validateRules.ts`, `player/factors.ts` (`playerFactorNamed`), `core/world.ts` (tags 0x65/0x66) | none | unit tests: `playerFactorNamed` is `undefined` with no namer, 0 with a 0 factor, a product otherwise; a pack with each new field validates and one with a bad value is refused; Zero Hour scenario hashes unchanged | R |
| K1 | Toolchain vocabulary | `tools/content/lib/generals.ts` (`KNOWN_FACTORS` split one faction per line, `TILT_KEYS` + `speed`, card `label`, presence-factor 0, trait `cost` behind K7), `build-generals.ts` (`speed` to `upgrade.speed`; `quantity` on an entry not added to `playerEffects.quantity`), `build-cards.ts` (label to strings) | K0 | `npm run content -- build` on a test general turns `speed` and a Levy `quantity` into those modules and effects; two cards with different keys and one label build, and the panel string shows the label; an unknown tilt key still fails | O |
| K2 | Heat factors | `combat/heat.ts` (`cap`, `burn` share, start heat), `combat/weaponSet.ts` `bonusOf` (one call), `heatBonusBoost` in `heat.ts` | K0 | scenarios: `heat.cap` 1.25 overheats after 25% more shots; `heat.splash` 0 burns the hot unit and none beside it; a new Levy with `heat.start` 0.5 is born at half heat and a loaded save keeps its saved heat; `heat.bonus` 1.15 adds 15% to a hot shot; Kiln heat scenarios with no factor keep their hashes | R |
| K3 | Kiln fire fields | new `combat/kilnFire.ts`, optional bonus hook in `fire/periodic.ts`, `parts/u2050.ts` registration, one Kiln fire-field munition in `archetypes/munitions.json` | K0 | scenario: a Kiln field under `fire.duration` 2 lives twice as long; under `fire.radius` 1.25 an enemy just outside the base radius is hit; under `fire.friendlyHeat` 1 an own Ram inside gains heat and loses no health; without factors the field matches today's; Zero Hour fire-field scenarios unchanged | R |
| K4 | Speed, batch size, crawler training | new `upgrades/speed.ts`, `move/locomotor.ts` (`upgradeSpeedFactor`), `production/production.ts` (`:95` quantity, `crawler.train` progress), `content/economy.ts` if the quantity lookup sits there | K0 | scenario: a vehicle under `upgrade.speed` −10% covers 10% less ground, and its Ram Charge still doubles that and returns to it; a Levy order under `quantity` 3 yields three; a crawler under `crawler.train` 0.75 finishes in three quarters of the time; Zero Hour locomotor and production scenarios unchanged | R |
| K5 | Heat armour, dug-in armour, heat draw | `combat/heat.ts` (body wrapper, `drain()`), new `combat/heatDraw.ts`, registration | K2 (same file) | scenario: an Ironclad vehicle at the cap takes 20% less from one shot and 10% at half heat, 30% with Slag Armour; a deployed heat object with `deployedArmourAtCap` 0.3 at the cap takes 30% less, undeployed none; a heat-draw object beside two hot Rams cools them and heats itself; Standard Ram takes full damage | R |
| K6 | Unbroken and Total Mobilisation (sim) | new `combat/unbroken.ts`, new `production/mobilise.ts` (or `combat/`), the `body.ts:257` hook, `player/economy.ts` timer ends, registration | K0, K4 (quantity) | scenario: during Unbroken a vehicle hit for 10× its health stays at 1 and dies after it ends; a non-vehicle dies; during Total Mobilisation a Drill Yard makes Levy batches at its build time at no cost and stops at 45 s; save mid-power and reload gives the same hash | R |
| K7 | Paid-price refunds | `production/production.ts` (entry `paid`, refund at `:139`), the trait-`cost` gate in `lib/generals.ts` | K4 (same file), K1 | test that fails on today's code: queue a Forge Crawler, buy Crawler Convoy, cancel, and the refund equals the price paid; Zero Hour production hashes unchanged (field absent when equal) | R |
| K8 | Crucible | `docs/skins/2050/kiln.json` entry, Kiln rows in `assignments.json`, `archetypes/vehicles.json`/`weapons.json`, `art-scale.json`, `muzzle-overrides.json` | K5 | made visible in a scenario: it drives, digs in on guard, fires its long gun only when deployed, and takes less damage hot and dug in; muzzle report lists it | O |
| K9 | Stoker | as K8 for infantry (`archetypes/infantry.json`) | K5, K8 (same files, serial) | scenario: it flames infantry at 90, and standing beside hot Levies and Rams it cools them and its own heat rises; muzzle report lists it | O |
| K10 | Cinder and Firestorm's burning ground | as K8 for aircraft (`archetypes/aircraft.json`); Brand and Ember fire-field weapon sets triggered by `General Firestorm` (open question 1) | K3, K9 (same files) | scenario: a Cinder line run leaves fire fields along its line that hurt enemies; under Firestorm a Brand's and an Ember's shots leave burning ground and a Standard Kiln's do not | O |
| K11 | Firebreak power | Kiln power row in `assignments.json`, `archetypes/abilities.json` `firebreak`, segment template | K3 | scenario: a 600 line makes a wall of fire segments that burn enemies crossing it for 30 s and refuses a 700 line; under Firestorm a Kiln unit inside heats up | O |
| K12 | Kiln's three generals | `generals.json` Kiln `generals` entries (adds, removes, grants, tilt, `waitsFor` until K8 to K10), Kiln mode rows and `ranks` in `assignments.json`, `kiln.json` doc lines, mode tests moved to Fray/Null (`tools/content/tests/modes*.test.ts`, `packages/mapkit/tests/aiModes.test.ts`, `apps/game/tests/modes/*`, `theme2050/setupModeScreen.test.ts`, `generalView.test.ts`), `content/help/u2050/ranks.md`, `modes.md` | K1, K2, K4, K5 (+K3 for Firestorm's factors) | a scenario per general: Ironclad cannot build the Flint, Bison or Airstrip, its defences run cool and scorch, and its vehicles are 10% tougher and 10% slower; Host builds the Forge Crawler and gets Levies three to an order, half hot, 25% faster; Firestorm cannot build the Hive or Blockhouse, its Flint costs 20% less, and own fire heats Kiln units. Standard Kiln has no Crawler and no cool defences; in the lobby a Kiln slot shows General, not Mode; Kiln has five ranks | O |
| K13 | Kiln cards and ladders | `generals.json` Kiln `cards` and four `ladders`, capstone power rows (`byCard`) for Unbroken and Total Mobilisation, `kiln.json` `promotions` to `{}`, `helpGenerals.test.ts` | K12, K6, K7, K11, K8 to K10 | every Kiln ladder has three cards at ranks 2 to 5 in the rules; one scenario per ladder buys each card kind (power, unit, trait) and sees it work; the Field Manual's Kiln page lists the generals and ladders | O |
| K14 | Capstone AI passes | new `aiplayer/doctrine/unbroken.ts`, `totalMobilisation.ts`, `firebreak.ts`; rows in `doctrine/mechanics.ts` and `doctrine/passes.ts` | K6, K11 | unit tests on a doctrine world: Unbroken pressed when own vehicles worth 3000 or more are under half health in a fight; Mobilisation when a wave is gathering or the base is attacked; Firebreak across an enemy wave's path to the base; none on cooldown alone | O |
| K15 | The computer plays them | `tools/content/ai/build-orders/kiln.json` (`generals` overlays, Standard `sciences`), `notBuilt`/`notBought` reasons | K13, K14 | `npm run content -- check` passes coverage; `npm run balance -- --generals kiln:ironclad --seeds 2` (and host, firestorm, standard) shows the added units built, removed units never built, cards bought, and the style visible (Ironclad's Crucibles deployed near base before its first push; Host's Crawler out by 3:00; Firestorm's first attacks hit harvesters) | O |
| K16 | Tune and gate (merge owner, kamino) | tilt and card numbers, Kiln rank thresholds | all | each Kiln general 40 to 60% against Argent, Fray and the Null Directive in the gate set; Kiln ranks at about 3, 7, 12 and 18 minutes; test saves regenerated; `npm run test:full` green on the hand-over commit | O |

### Parallel groups (at most three at once)

| group | slices | why these together |
|---|---|---|
| 1 | K0, K1 | contracts and vocabulary; K1 starts from K0's types and needs only its JSON shapes to test |
| 2 | K2, K3, K4 | disjoint: heat, fire fields, locomotor and production |
| 3 | K5, K6, K11 | heat.ts (after K2), body and economy, data-only power. K11 touches the Kiln power rows only |
| 4 | K7, K8, K14 | production.ts (after K4), the Crucible's data, new doctrine files |
| 5 | K9, K12 | K9 and K12 both edit the Kiln block of `assignments.json` and `kiln.json`, but in different hunks: K9 the Stoker entry, K12 the mode rows and `ranks` |
| 6 | K10, K13 | K13 can draft cards while the Cinder lands; it merges after K10 |
| 7 | K15, then K16 | |

Unit slices K8 to K10 share the faction document, archetypes, `art-scale.json` and `muzzle-overrides.json`, so they run one at a time.

## 3. What moves hashes and saves

| change | 2050 | Zero Hour |
|---|---|---|
| any rules change (new upgrades, units, cards, Kiln five ranks) | content hash: **all 13 test saves** in `content/test-saves` refuse until regenerated | none: its packs are untouched |
| sim source changes (K0 to K7) | `simVersion`: saves replay from the start | same; world hashes do not move, because every new field and hook is absent or `undefined` in its packs. Proof: the Zero Hour scenario suite plus each R slice's own check |
| Kiln Standard loses the mode units and gains five ranks; Kiln AI slots draw a random general | every 2050 world and scenario hash with a Kiln player in a match that reaches a rank or a mode effect: `generals/sim-other-factions-untouched` (Kiln is no longer "other"), the Kiln rows of `modes.scenario.test.ts`, `aiKiln`/`aiModes` matches, Kiln balance baselines | none |
| heat config gains optional fields | Kiln heat scenarios with no factor **should keep** their hashes (`heat.scenario`, `kiln6b1`, `fi7-k1`, `fi7-k2`, `kilnOverdrive`); a moved one is a bug unless ranks explain it | none |

The test saves (`argent-*` ×5, `domination-2v2-mid`, `fray-*` ×3, `kiln-*` ×3, `nulldirective-1v1-normal-mid`) are regenerated once by the merge owner from the merged tree (`npm run test-saves`, then `-- --check`). Their Kiln slots name no general, so they play Standard (`scripts/testSaves/specs.ts:12`). Slices re-record only what their own tests need and say so in the commit.

## 4. Shared files (other live tracks)

The Fray and Null Directive files (their faction documents, build orders, AI and doctrine passes) are untouched. These shared seams are touched; each hunk is additive and data-gated:

- `tools/content/generals.json`: all three tracks append generals, cards and ladders. Keep Kiln's entries in one block per array.
- `tools/content/lib/generals.ts` `KNOWN_FACTORS`: today one line. K1 splits it into one line per faction first. Tell the Fray and Null tracks so their factor lines do not collide.
- `packages/sim/src/contracts.ts`, `packages/packs/src/simComponents2050.ts`, `core/world.ts` player hash tags (Kiln takes 0x65 and 0x66; tell the Null track, whose timed capstones will want tags too), `player/economy.ts` timer ends, `parts/u2050.ts` registration.
- `aiplayer/doctrine/mechanics.ts` and `passes.ts` (registries), and `doctrine/abilities.ts` if the Cinder needs a harvester bias on the line-run rule (Comet's rule; optional).
- Mode tests: K12 moves the Kiln cases to Fray or the Null Directive. Whichever generals track merges last owns the final form of these tests. `tools/content/tests/helpGenerals.test.ts` asserts Argent's three keys as a whole list; make it per faction.
- `tools/content/art-scale.json` (`artOf`, `grow` and `tint` are one-line objects), `muzzle-overrides.json`, and `archetypes/*.json`.
- Sim files the `combat` track owns and Zero Hour shares: `combat/body.ts`, `combat/weaponSet.ts`, `fire/periodic.ts`, `move/locomotor.ts`, `production/production.ts`. Each edit is a hook that does nothing unless 2050 data turns it on.
- `content/help/u2050/ranks.md` and `modes.md` (the Field Manual lines on Kiln's ranks and modes).

## 5. Risks

- **Hot path cost.** `playerFactor` builds and sorts a list on every call (`factors.ts:13-21`). K2 and K5 put it on every heat tick, shot and hit. Read each factor once per update or hit, never per neighbour. If the balance harness's run time rises by more than 5% on a Kiln-heavy pairing, add a per-player cache in K0's accessor.
- **Wrapper order.** The heat body wrapper (K5) and any other `attemptDamage` wrapper must compose. Unbroken's floor is in `body.ts` after armour, so it sees the final amount; the heat armour scales `info.amount` before armour, which is the same as multiplying the result.
- **Fire-field count.** If every Brand flame shot (one every 120 ms) left a field, the object count would explode. K10 must make a Brand leave at most one field per second per unit (a field weapon on a timer, or every Nth shot), and the Ember one per shell.
- **Negative health tilts.** Firestorm's vehicles −10% is the first negative `upgrade.maxHealth` in 2050 data. K12 checks that current health scales down and never reaches 0.

## 6. Open questions for solar.io (product)

1. **Burning ground.** Brand and Ember leave no burning ground today, so "lasts twice as long" has nothing to double. **Default:** only Firestorm's Brand and Ember leave burning ground (its Lasting fire grant), 8 s, twice the existing 4 s small field. Standard Kiln stays as it is. The alternative, burning ground for every Kiln player, changes Kiln's balance for everyone.
2. **Crawler Convoy is a mid-match price cut.** The card rules forbid those because refunds use the current price. **Default:** keep the card and build K7 (refunds use the price paid). The alternative, a different card, changes the approved design.

Assumptions (built as stated unless solar.io says otherwise):

- **A1.** Total Mobilisation makes Levy batches by itself at each producer for 45 s, free and outside the queue. The player does not click for them.
- **A2.** Unbroken and Ironclad's heat armour cover the unit's own overheat burn and unresistable hits.

## 7. Art still needed (for the art track; stand-ins ship until it lands)

| item | notes |
|---|---|
| **Crucible** model | siege tank, spade legs, long barrel that raises when dug in, heat vents; needs a `deployed` pose or animation and muzzle points for both barrel positions |
| **Stoker** model | heavy infantry, flame lance, back-mounted heat tank; muzzle at the lance tip |
| **Cinder** model | bomber jet with a belly sprayer; bomb release point |
| FX | Unbroken glow on vehicles, Firebreak fire wall (the generic `fireWallSegment` look stands in), Stoker heat-draw beam, Cinder burning strip, Kiln burning ground |
| Card icons | 25 Kiln trait cards (`tools/skin-art/card-icons.json`): Ironclad 7, Host 6, Firestorm 6, Standard 6 (White Heat and Deep Sinks counted once); 3 capstone power icons (Unbroken, Total Mobilisation, Firebreak) |
