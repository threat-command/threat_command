# 2050 generals: Kiln, Fray and Null Directive

Status: **approved 2026-12-17.** solar.io picked "build as designed" for all nine generals (Ironclad, The Host, Firestorm, Wreckers, Ghost Cell, Sky Rats, Swarm, Colossus, Grid) and for the three Standard ladders, with no comments (review answer on track channel 9b79b017, event 931ef2c0). Nothing here is built yet. Product rules G1 to G5 and P1 to P4 are in `docs/plans/2050-generals.md` (decided 2026-12-12), and solar.io's later answers are in `docs/plans/2050-go-forward.md` §9. The build machinery is `docs/plans/2050-generals-build.md`, as Argent shipped it in `tools/content/generals.json`. Names and numbers are first values for the balance harness.

This page turns the nine one-paragraph sketches of 2026-12-12 into entries the toolchain can take: key, label, tagline, adds, removes, grants, tilt, a ladder of three cards at ranks 2 to 5, the AI style and the art each general needs. Each faction also gets its **Standard** ladder, which replaces the "take the card you passed over" stopgap.

## What changed from the 12-12 sketches, and why

The originality audit (`docs/reviews/2026-11-11/ORIGINALITY_AUDIT_2026-11-11.md`) flags rosters that copy Zero Hour slot for slot. Zero Hour's nine generals are each a **unit class**: tanks, infantry, nukes, toxins, demolition, stealth, air, lasers and superweapons. Three of the sketches copied one of them:

| sketch | Zero Hour general it copies | why it matched | fix |
|---|---|---|---|
| Ironclad | Tank General | tougher, cheaper heavy tanks | The tilt now runs on **Heat**: hot vehicles harden instead of burning. The cheaper Anvil is gone. |
| The Host | Infantry General | cheaper infantry, faster in a crowd (the horde bonus) | Now a **front-line forge**: production moves to the front, and soldiers come off the line already hot. No price cut and no crowd bonus. |
| Ghost Cell | Stealth General | infantry hidden while standing still, an Uprising capstone | Now about **deception and theft**: decoys, stolen vehicles, and units disguised as wrecks. Nothing goes invisible. The capstone becomes Turncoat. |

Firestorm got one rule: **Kiln units heat up in their own fire instead of burning**. Without it, lasting burning ground reads like the Toxin General's contaminated ground. Wreckers, Sky Rats and all three Null Directive generals match no Zero Hour general and stay as sketched.

Every unit solar.io approved on 12-12 is kept: Crucible, Stoker, Cinder, Heap, Mirage, Gnat, Buzzard, Batch, Decree and Lien. The rule for the twelve generals: **each one bends its faction's own rule (Mesh, Heat, Scrap, Power), not a unit class.**

## Shared conventions

- **Start unit and card unit.** As with Argent, each general's lesser addition is there from the first minute, and its new showpiece unit is a rank 2 card (solar.io, §9).
- **Capstone** is one of the three rank 5 cards (solar.io, §9).
- **Mode units move in.** Each faction's Defensive and Aggressive mode units go to a general, so nothing built is lost. Kiln: the Forge Crawler goes to The Host and the cooled defences to Ironclad. Fray: the War Rig goes to Wreckers and the wreck walls to Ghost Cell. Null Directive: the Herald and linked Sentinels go to Grid.
- **AI styles** across all twelve generals: Turtle ×4 (Hardlight, Ironclad, Ghost Cell, Colossus), Raider ×3 (Skyward, Firestorm, Sky Rats), Economist ×3 (Netrunner, Wreckers, Grid) and Swarm ×2 (The Host, Swarm).
- **Card name clash.** The Null Directive power *Overclock* has the same name as Argent's trait card *Overclock*, and `cards` is one table keyed by name. The Null Directive card is listed as **Reactor Overclock** and still grants the existing Overclock power.

## Kiln: rule is Heat

Kiln units hit harder as they heat up, and burn themselves and their neighbours if they stay hot.

### KI1 · Ironclad: `ironclad`

**Tagline:** Heat becomes armour. A slow column of hot steel and dug-in guns, with no air force.

| field | value |
|---|---|
| adds | **Crucible** (new, `card`): a siege tank that digs in to become a long-range gun and vents its heat into its armour while dug in. **Cooled defences** (`start`, grant): Kiln's Defensive-mode bonus from B5 |
| removes | `flint`, `bison`, `airstrip` |
| grants | `Mode Defensive` effects on `fusion-furnace` and the defences, moved to `Upgrade_GeneralIronclad` |
| tilt | `health` vehicles (not aircraft) +10% · `speed` vehicles −10% · `factors` `heat.armour` 1.0, meaning a vehicle takes up to 20% less damage at the heat cap, scaling with heat (new reader) |
| AI | **Turtle**: dig Crucibles in at a choke, then walk one armoured column across the map |

| rank | cards |
|---|---|
| 2 | **Crucible** (unit) · Coolant Burst (power) · Banked Fires (card Thick Hulls: Ram and Brand leave the plant at half heat) |
| 3 | Smoke Line (power) · Slag Armour (`heat.armour` ×1.5) · Veteran Crews (vehicles start Veteran) |
| 4 | Stoke (power) · Long Barrels (vehicle weapons +15% range) · Cool Running (defences and Crucible build 30% faster) |
| 5 | **Unbroken** (capstone: vehicles cannot drop below 1 health for 20 s; cooldown 5 min) · Iron Column (heat armour x1.6: 48% less damage at the cap with Slag Armour) · Siege Shells (Crucible and Pyre +20% damage) |

### KI2 · The Host: `host`

**Tagline:** The factory marches with the army. Soldiers come off the line hot, close to the fight.

| field | value |
|---|---|
| adds | **Forge Crawler** (`start`): today's Aggressive mode, a mobile forge that trains infantry in the field. **Stoker** (new, `card`): heavy infantry with a flame lance whose back tank pulls heat off nearby Kiln units, cooling them, and spends it in its flame |
| removes | `anvil`, `pyre` |
| grants | Forge Crawler production moves from `Mode Aggressive` to `Upgrade_GeneralHost` |
| tilt | `quantity` Levy 3 per order · `buildTime` infantry −25% · `factors` `heat.start` 0.5, meaning infantry leave production at half heat (new reader) |
| AI | **Swarm**: Forge Crawlers forward by minute 3, then a steady stream of waves from the front |

| rank | cards |
|---|---|
| 2 | **Stoker** (unit) · Conscription (power) · Smoke Line (power) |
| 3 | Coolant Burst (power) · Forward Forges (Forge Crawler trains in 30% less time) · Blooded Levies (infantry start Veteran) |
| 4 | Stoke (power) · Hot Blood (card Flame Reach: Kiln units run 15% hotter before they overheat) · Infantry Plate (infantry +15% health) |
| 5 | **Total Mobilisation** (capstone: every Drill Yard, Hive and Forge Crawler trains free Levies for 45 s; cooldown 5 min) · Crawler Convoy (Forge Crawlers cost 30% less) · White Heat (`heat.bonus` 1.15: hot units +15% damage) |

### KI3 · Firestorm: `firestorm`

**Tagline:** Burn the ground, then fight in it. Kiln's own fire stokes its units instead of hurting them.

| field | value |
|---|---|
| adds | **Cinder** (new, `card`): a bomber that lays a strip of burning ground. **Lasting fire** (`start`, grant): burning ground from the Brand and Ember lasts twice as long |
| removes | `hive`, `blockhouse` |
| grants | `fire.duration` 2 on the Brand and Ember fire fields |
| tilt | `factors` `heat.cap` 1.25 · `heat.bonus` 1.10 · `fire.friendlyHeat` 1, meaning Kiln units in Kiln fire gain heat instead of damage (new reader) · `cost` Flint −20% · `health` vehicles −10% |
| AI | **Raider**: burns harvesters and supply routes with Flints and Cinders before it attacks the base |

| rank | cards |
|---|---|
| 2 | **Cinder** (unit) · Stoke (power) · Smoke Line (power) |
| 3 | Coolant Burst (power) · Afterburners (`air.rearm` 1.3) · Napalm Tanks (Brand and Ember +15% damage) |
| 4 | Wildfire (`fire.radius` 1.25) · Hot Wings (aircraft start Veteran) · Deep Sinks (`heat.cap` ×1.2) |
| 5 | **Firebreak** (capstone: a wall of fire along a drawn line, 600 long, for 30 s; cooldown 5 min) · White Heat (`heat.bonus` 1.15) · Scorched Earth (`fire.duration` ×1.5) |

### Kiln Standard ladder

| rank | cards |
|---|---|
| 2 | Coolant Burst · Smoke Line · Hot Start (Ram and Brand leave the plant at half heat) |
| 3 | Stoke · Conscription · Deep Sinks (`heat.cap` ×1.2) |
| 4 | Forged Plating (vehicles get heat armour x1.0: 20% less damage at the cap) · Long Barrels (weapons +10% range) · Line Speed (units build 20% faster) |
| 5 | Firewalkers (`heat.splash` 0: hot Kiln units no longer burn each other) · Blooded Crews (all units start Veteran) · White Heat |

## Fray: rule is Scrap

Wrecks are money. Tinkers strip them, and the scrap buys kits that refit a unit where it stands.

### FR1 · Wreckers: `wreckers` (as sketched)

**Tagline:** Every wreck is a factory. Trade units freely and weld the scrap into Fray's first heavy tank.

| field | value |
|---|---|
| adds | **War Rig** (`start`): today's Aggressive mode, a rolling scrapyard. **Heap** (new, `card`): Fray's first heavy tank, bought with scrap and repaired by driving over wrecks |
| removes | `ark`, `mire` |
| grants | War Rig production moves from `Mode Aggressive` to `Upgrade_GeneralWreckers` |
| tilt | `factors` `scrap.yield` 1.5 · `kit.cost` 0.67 (new readers) · `cost` infantry +10% |
| AI | **Economist**: trades units freely early, then spends the scrap on Heaps and kits |

| rank | cards |
|---|---|
| 2 | **Heap** (unit) · Scrap Rain (power) · Bolt-on (power) |
| 3 | Strip Crews (`scrap.strip` 1.5: Tinkers strip 50% faster) · Heap Armour (Heap and Magpie +20% health) · Ghost Army (power) |
| 4 | Rolling Yard (War Rig +25% health, kits fitted at it 30% faster) · Salvage Rights (`scrap.yield` ×1.25) · Welded Plating (vehicles +10% health) |
| 5 | **Scrap Detonation** (capstone: every wreck within 250 of a point explodes; cooldown 4 min) · Junk King (Heap +20% damage) · Everything Bolts On (`kit.cost` ×0.7) |

### FR2 · Ghost Cell: `ghost-cell`

**Tagline:** The army you see is not the army. Decoys, stolen vehicles and units hiding as wrecks.

| field | value |
|---|---|
| adds | **Wreck walls** (`start`): today's Defensive mode. **Mirage** (new, `card`): a truck that projects a decoy column and makes real units within 150 look like burnt-out wrecks to the enemy until they fire or move fast |
| removes | `sling`, `magpie` |
| grants | wreck walls move from `Mode Defensive` (on `tinker`) to `Upgrade_GeneralGhostCell` · Snare Post free with each Camp (one per Camp) |
| tilt | `cost` Jack −33% · `buildTime` Jack −30% · `factors` `decoy.duration` 2 (Ghost Army decoys last twice as long) · `cost` vehicles +10% |
| AI | **Turtle (ambush)**: waits disguised on the routes to your base, steals what you send, then counter-attacks with your own vehicles |

| rank | cards |
|---|---|
| 2 | **Mirage** (unit) · Ghost Army (power) · Scrap Rain (power) |
| 3 | Bolt-on (power) · Quick Hands (`hijack.speed` 1.5, Jack +25% health) · Snare Web (Snare Posts build 50% faster, +30% health) |
| 4 | Wide Mirage (`mirage.radius` 1.3) · Seasoned Crews (vehicles start Veteran) · Hot-wired (stolen vehicles start Veteran, new hook) |
| 5 | **Turncoat** (capstone: up to six enemy vehicles below a third of their health within 200 of a point switch to you; cooldown 5 min) · Field Command (all units start Veteran) · Hair Trigger (weapons fire 15% faster) |

### FR3 · Sky Rats: `sky-rats` (as sketched)

**Tagline:** Fray takes to the air: scrap gyrocopters off the Chop Shop roof, no runway.

| field | value |
|---|---|
| adds | **Gnat** (new, `start`): a cheap gyrocopter gunship with no ammo to rearm. **Buzzard** (new, `card`): a slow gyro bomber carrying three Tick drones, which it reloads in the air at one every 20 s |
| removes | `rattler`, `trojan` |
| grants | the Chop Shop gains a rotor pad (exit point only, no rearm) |
| tilt | `factors` `scrap.yield.air` 2 (aircraft wrecks return all their scrap) · `cost` ground vehicles +10% |
| AI | **Raider**: small flights at many targets at once, harvesters and Caches first |

| rank | cards |
|---|---|
| 2 | **Buzzard** (unit) · Scrap Rain (power) · Ghost Army (power) |
| 3 | Bolt-on (power; also repairs aircraft in its area) · Rotor Plating (aircraft +20% health) · Tick Racks (Buzzard reloads Ticks twice as fast) |
| 4 | Hot Rotors (aircraft +15% damage) · Rat Lines (aircraft build 30% faster) · Spotter Gnats (Gnats +25% range) |
| 5 | **Locust Run** (capstone: ten Gnats fly one pass along a drawn line and leave; cooldown 5 min) · Armoured Gnats (Gnats +25% health) · Cheap Rotors (aircraft cost 20% less) |

### Fray Standard ladder

Fray has three powers today; each rank still shows three cards.

| rank | cards |
|---|---|
| 2 | Scrap Rain · Ghost Army · Salvage Crews (`scrap.yield` 1.25) |
| 3 | Bolt-on · Cheap Kits (`kit.cost` 0.8) · Seasoned Crews (vehicles start Veteran) |
| 4 | Welded Plating (vehicles +10% health) · Long Barrels (weapons +10% range) · Quick Builds (units build 20% faster) |
| 5 | Field Command (all units start Veteran) · Hair Trigger (weapons fire 15% faster) · Scrap Kings (`scrap.yield` ×1.25, `kit.cost` ×0.85) |

## Null Directive: rule is Power

Every unit draws power from the grid for as long as it lives. These three generals sit on top of the larger models and the Writ siege walker (C5, `track/null-siege`).

### ND1 · Swarm: `swarm` (as sketched)

**Tagline:** More than you can count. Small machines printed in pairs and replaced at the front.

| field | value |
|---|---|
| adds | **Paired printing** (`start`): Stalkers and Rippers come two per order. **Batch** (new, `card`): a walking fabricator that prints Rippers and Stalkers in the field |
| removes | `mandate`, `auger` |
| tilt | `quantity` Stalker 2, Ripper 2 · `factors` `upkeep.small` 0.5 (new reader) · `cost` large units +15% |
| AI | **Swarm** |

| rank | cards |
|---|---|
| 2 | **Batch** (unit) · Lean Draw (power) · Stalker Firmware |
| 3 | Reactor Overclock (power) · Mass Print (small units build 25% faster) · Hardened Frames (small units +15% health) |
| 4 | Batch Lines (Batch +30% health, prints 25% faster) · Long Optics (weapons +10% range) · Packet Volley (Packets +20% range) |
| 5 | **Rapid Print Surge** (capstone: Fabricators and Batches print four times as fast for 20 s; cooldown 4 min) · Zero Draw (`upkeep` ×0.75) · Field Command (all units start Veteran) |

### ND2 · Colossus: `colossus` (as sketched)

**Tagline:** A few machines the size of buildings. The showpiece for the larger Null Directive models.

| field | value |
|---|---|
| adds | **Cheaper Writ** (`start`): the siege walker costs 15% less. **Decree** (new, `card`): a super-heavy walker, at most two on the field |
| removes | `ripper`, `spindle` |
| tilt | `factors` `upkeep.large` 0.67 · `health` large units +15% · `cost` small units +20% · `cost` Writ −15% |
| AI | **Turtle**: sits on its Reactors until two giants are ready, then walks them in together |

| rank | cards |
|---|---|
| 2 | **Decree** (unit) · Lean Draw (power) · Reactor Overclock (power) |
| 3 | Stalker Firmware · Heavy Frames (Mandate, Writ and Decree +15% health) · Siege Optics (Writ +20% range) |
| 4 | Deep Reactors (`power.output` 1.2) · Long Optics · Escort Protocol (Phalanx +20% health) |
| 5 | **Final Notice** (capstone: one Decree is untargetable and walks through anything for 15 s; cooldown 5 min) · Titan Cores (`upkeep.large` ×0.5) · Heavy Rounds (large units +20% damage) |

### ND3 · Grid: `grid` (as sketched)

**Tagline:** Your power is my power. It wins by turning your lights off.

| field | value |
|---|---|
| adds | **Herald** (`start`): today's Aggressive mode, a walking reactor. **Linked Sentinels** (`start`, grant): today's Defensive mode. **Lien** (new, `card`): drains power from an enemy building at range and feeds it into your grid |
| removes | `auger`, `phalanx` |
| grants | Herald production and the Sentinel `armorLattice` move from the modes to `Upgrade_GeneralGrid` |
| tilt | `factors` `tap.take` 1.5 · `blackout.duration` +5 s (new readers) · `health` all units −10% |
| AI | **Economist**: out-builds you on power, then switches yours off |

| rank | cards |
|---|---|
| 2 | **Lien** (unit) · Lean Draw (power) · Reactor Overclock (power) |
| 3 | Tap Mastery (`tap.take` ×1.33) · Herald Plating (Herald +25% health) · Stalker Firmware |
| 4 | Deep Reactors (`power.output` 1.2) · Long Lien (Lien +30% range) · Sentinel Reach (Sentinels +20% range) |
| 5 | **Foreclosure** (capstone: for 30 s every unpowered enemy building takes damage; cooldown 5 min) · Zero Draw (`upkeep` ×0.75) · Field Command |

### Null Directive Standard ladder

| rank | cards |
|---|---|
| 2 | Stalker Firmware · Lean Draw · Efficient Cores (`upkeep` 0.85) |
| 3 | Reactor Overclock · Hardened Chassis (units +10% health) · Rapid Print (units build 20% faster) |
| 4 | Long Optics (weapons +10% range) · Deep Reactors (`power.output` 1.2) · Tap Mastery (`tap.take` 1.33) |
| 5 | Field Command (all units start Veteran) · Overclocked Weapons (weapons fire 15% faster) · Zero Draw (`upkeep` ×0.75) |

## What the build needs beyond Argent's machinery

Most cards use the closed vocabulary Argent shipped: `health`, `cost`, `buildTime`, `quantity`, `weaponBonus`, `startVeterancy` and power cards. What is new:

| need | for | kind |
|---|---|---|
| `speed` tilt | Ironclad | vocabulary entry the build note already reserves |
| factors `heat.armour`, `heat.start`, `heat.cap`, `heat.bonus`, `heat.splash`, `fire.friendlyHeat`, `fire.duration`, `fire.radius` | Kiln | readers in the heat and fire-field code |
| factors `scrap.yield`, `scrap.yield.air`, `scrap.strip`, `kit.cost`, `decoy.duration`, `mirage.radius`, `hijack.speed` | Fray | readers in the scrap, kit, Ghost Army and hijack code |
| factors `upkeep`, `upkeep.small`, `upkeep.large`, `power.output`, `tap.take`, `blackout.duration` | Null Directive | readers in the power draw, Reactor, Tap and Blackout code |
| Hot-wired (a hijacked vehicle starts Veteran) | Ghost Cell | small hook on the hijack path |
| a free Snare Post with each Camp | Ghost Cell | grant on Camp completion |
| nine capstone powers | all | Unbroken, Total Mobilisation, Firebreak, Scrap Detonation, Turncoat, Locust Run, Rapid Print Surge, Final Notice, Foreclosure; Firebreak and Locust Run reuse the line targeting Strike Corridor adds |

Each faction's generals are one track (`generals-kiln`, `generals-fray`, `generals-null`), each shaped like the Argent plan minus the shared sim work S1 to S3 and L1, which are already on main.

## Art the art track needs now

| faction | new models | notes |
|---|---|---|
| Kiln | **Crucible**: siege tank with spade legs and a long barrel that raises when dug in, plus heat vents. **Stoker**: heavy infantry with a flame lance and a back-mounted heat tank. **Cinder**: bomber jet with a belly sprayer | FX: Unbroken glow, Firebreak fire wall, Stoker heat-draw beam |
| Fray | **Heap**: welded heavy tank, mismatched plates and a front scoop. **Mirage**: truck with a projector mast and dish. **Gnat**: one-seat scrap gyrocopter with a gun pod. **Buzzard**: two-rotor gyro bomber with a rack for three Ticks | Chop Shop rotor-pad point; "disguised as wreck" look (reuse wreck meshes); FX: Scrap Detonation, Turncoat flip |
| Null Directive | **Batch**: walking fabricator with a print bay. **Decree**: super-heavy walker, visibly larger than the Writ, building-scale. **Lien**: walker with a drain arm and a cable to its target | FX: Rapid Print Surge, Final Notice phasing, Foreclosure sparks on enemy buildings |
| all | about 60 trait-card icons (`tools/skin-art/card-icons.json`) | Argent's icons set the style |

Ten new models in all. The Forge Crawler, War Rig, Herald, cooled defences, wreck walls and linked Sentinels already exist.
