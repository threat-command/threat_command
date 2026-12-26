# 2050 originality: assessment and redesign plan

Status: **proposed** (2026-10-26). solar.io answered the first questions on 2026-10-26 (§8); §9–§13 are the proposals those answers asked for. No data changes until solar.io picks from them.

Scope: the 2050 game only (`?game=2050`, `content/packs/u2050-*`, `docs/skins/2050/`, `tools/content/` data). **The Zero Hour game is not touched**: no change to `packages/importer`, the ZH rules it produces, ZH scenarios or ZH behaviour. Engine additions this plan needs are new components that ZH content never uses; each one lands only after the ZH scenario hashes are shown unchanged.

Input: the similarity report (`.claude/worktrees/cnc-project-handoff-7562fa/zh-similarity.md`, kept out of git because it quotes ZH INI data). It found 110 very close entries, 20 recognisably ZH, 18 generic.

## 1. Assessment: why 2050 is a copy

The report lists 110 symptoms. They come from one cause: **the 2050 design was written as a slot-for-slot replacement of Zero Hour.** The faction docs say so: "Each entry keeps the role of the Zero Hour unit it replaces, so the AI and build tree carry over; … Costs start at the Zero Hour value" (`argent.md` intro). Every entry has a `replaces` field. With that contract the rest follows: same slot, same cost, same module, same upgrade, same rank.

Five layers carry the copy. A fix has to reach all five, or the next tuning pass copies it back.

| Layer | Where | What is ZH-shaped |
|---|---|---|
| 1. Design contract | `docs/skins/2050/{argent,kiln,fray}.{md,json}` | `replaces` on every unit, structure, upgrade, power and general; "Costs start at the Zero Hour value"; sub-generals "mirroring Zero Hour's three generals" (`argent.md:541`, `kiln.md:501`, `fray.md:509`) and named for them |
| 2. Mechanics | `tools/content/assignments.json`, `archetypes/abilities.json` → `content/packs/u2050-rules` | 2050 objects use ZH-signature components: `container.overlord`, `container.helix`, `slowDeath.battleBus`, `demoTrap`, `container.riderChange`, `horde`, `mobMemberSlaved`, `ai.hackInternet`, `container.internetHack`, `infiltrate.*` (the Saboteur list), `stickyBomb`, `hijacker`, `particleUplinkCannon`, `spectreGunship`, `neutronMissile`, `slowDeath.neutronMissile`, `battlePlan`, `leafletDrop`, `rebuildHole`, `death.rebuildHole`, `power.cashBounty`, `power.cashHack`, `propagandaTower`, `overcharge`, `ai.chinook` |
| 3. Numbers | faction json `cost`; `upgrades`, `powers`, `promotions` arrays | Costs equal the ZH counterpart for most entries; the upgrade list is ZH's upgrade list renamed (~50); the rank ladder is ZH's `Rank1/3/5` with Rank 5 moved to 8 |
| 4. Structure | `generals` in the faction json; `sciences.json` | Three sub-generals per faction, each a ZH general (superweapon, laser, air; tank, infantry, nuke; toxin, demolition, stealth) |
| 5. Look | concept renders, models, icons | Vehicle silhouettes follow the ZH proportions for ~20 pairs (report §6); a look change follows a mechanic change, not the other way round |

Two smaller ZH dependencies in the 2050 toolchain (not the ZH game):
- `tools/content/bind-units.ts:77` sizes 2050 models against "the Zero Hour model the object replaces" (`tools/skin-art/skin2050_zh_sizes.json`). Once `replaces` goes, sizing needs a 2050 size class instead.
- `docs/skins/2050/voice/zh-templates.json` maps 2050 voices onto ZH objects. Its job ended when `?skin=2050` was removed (2026-10-22). It is still read by `tools/audio/pack.py`, `sfx.json`, `synth.json` and `realCatalog.test.ts`. The audio session should retire it.

What is **not** a problem: the 2050 names (Wraith, Anvil …) are original, the art is original, and generic RTS roles (builder, rifleman, MBT, AA, artillery, barracks, factory, power) are fine. Mechanics and costs are not protected as such; this plan is about making 2050 its own game, which solar.io asked for, and about removing the EA names (Burton, Black Lotus, Jarmen Kell, the nine generals) from files that will be open-sourced.

## 2. Rules for an original entry

A 2050 entry passes when all four hold:

1. **No ZH-signature mechanic.** None of the layer-2 components above, in any 2050 object. Generic primitives (stealth, transport, garrison, detector, deploy, aura, mines, auto-heal) are allowed. What fails is a primitive combination that *is* a ZH unit (stealth + remote/timed charges + knife; roof add-ons; bunker on death).
2. **No ZH cost.** No entry costs what its old counterpart costs. Costs come from a value formula (§6, step 5), rounded to $25.
3. **No mirrored upgrade or power list.** A faction may share at most a few generic upgrades with ZH by effect (more armour, more power), never the set.
4. **The design text never names ZH.** No `replaces`, no "Zero Hour", no ZH character or general names in 2050 docs, data, strings or voice scripts.

These are checked by a tool (§6, step 1), not by memory.

## 3. New faction systems

Each faction gets two or three systems of its own. They replace the ZH faction kits (battle drones, battle plans and paradrops for Argent; horde, propaganda, hackers and nukes for Kiln; salvage, tunnels, holes, fakes and toxins for Fray). Every unit redesign in §4 hangs off these.

### Argent: Mesh, Capacitors, Rodfall
- **Mesh.** Argent units fight best inside coverage from relay nodes: the Command Hub, a new **Relay Pylon** (Mason, cheap), the Kite and the Conductor. Inside the Mesh, units share vision for targeting (fire to full range at what any node sees) and drones work. Outside it, drones return to their master and long-range fire needs the unit's own sight. Cutting the Mesh is how you beat Argent; that fits "wins by trading well, loses when it trades evenly".
- **Capacitors.** Argent defences hold charges (for example 4 shots), refill from power and fire in bursts. Low power slows the refill rather than switching the defence off.
- **Rodfall** (superweapon): a volley of kinetic rods dropped along a line the player draws, impacts staggered by flight time. Replaces the steerable orbital beam.

### Kiln: Heat, Lots, Prefab, Deep Bore
- **Heat.** Kiln weapons build heat as they fire. Hot units hit harder; at the cap they **vent**: stop firing for a few seconds and scorch what is next to them. **Coolant Masts** (replacing the Broadcast Mast) cool units nearby, so a Kiln push holds together around its masts. Replaces horde, spin-up and the propaganda heal and buff.
- **Lots.** Kiln factories build in lots of three, cheaper per unit, delivered together. Mass comes from production, not a proximity bonus.
- **Prefab.** Riggers drop prefab structures that go up fast but need a settle time before they work. A Bison can carry one to the front.
- **Deep Bore** (superweapon): a boring charge that travels underground along a path and collapses structures along it. Replaces the nuclear silo.

### Fray: Scrap, Caravans, Hacked machines, Locust
- **Scrap.** Wrecks of any side leave scrap. Tinkers collect it as Fray's second resource. Scrap buys field kits: a unit is refitted where it stands (new gun, armour, repair). Replaces the ZH salvage crates that upgrade a unit when it drives over a wreck.
- **Caravans.** Fray structures pack into trucks and unpack elsewhere. That is Fray's resilience. Replaces rebuild holes, fake buildings and the tunnel network.
- **Hacked machines.** Fray takes over *machines*: drones, robots, unmanned vehicles (much of Argent's army, and its own Ticks). Crewed vehicles are immune. Replaces vehicle theft.
- **Jamming** replaces toxins as Fray's area weapon: it blinds, slows and cuts control rather than poisoning.
- **Locust Cloud** (superweapon): a slow, steerable cloud of micro-drones that strips armour while it lasts. Replaces the missile storm.

## 4. Entry by entry

Verdicts: **Redesign** (new mechanic, same slug, art usually reusable), **Replace** (new concept, new slug, new art), **Retune** (generic role, change cost and numbers, drop ZH upgrade names), **Remove**. Art impact: `—` none, `mod` existing model edited, `new` new model. Costs are starting values for the balance harness.

### 4.1 Argent

| Entry (was like) | Verdict | New design | Cost | Art |
|---|---|---|---|---|
| Warden (Ranger) | Redesign | Line infantry. Drops flash-bang and capture. **Brace**: kneels behind a short hard-light shield that stops frontal fire | $250 | — |
| Lancer (Missile Defender) | Redesign | No paint. **Overwatch stance**: holds fire, then gets a first-shot bonus on aircraft entering range; full range inside the Mesh | $325 | — |
| Wraith (Burton) | Redesign | Hero. No charges, no knife. **Blink** (short teleport, cooldown); **Override**: spikes an enemy defence so it fires on its owner for 30 s; suppressed sidearm. Camouflaged only while still | $1,350 | — |
| Needle (Pathfinder) | Redesign | Invisible while standing still (solar.io, 2026-11-16: the Needle hides again, as the Wraith does; FI-6a-1 had taken it away). Rail round over-penetrates up to three infantry in a line; spotted targets (Mesh) at full range | $550 | — |
| Sweeper (Bio-Hazard Tech) | Redesign | Field engineer: repairs vehicles, clears mines, clears contamination fields | $250 | — |
| Conductor | Keep | Already original. Its drones need the Mesh | $600 | — |
| Mason | Retune | Builds Relay Pylon and Seer | $850 | — |
| Sabre (Crusader + drone trio) | Redesign | No escort drones (drones belong to the Conductor). **Aegis**: a shield that absorbs a hit's worth of damage and recharges out of combat | $950 | mod (drone mounts off) |
| Longbow (Tomahawk) | Retune | Indirect fire only at what the Mesh sees | $1,100 | — |
| Dart (Humvee) | Redesign | Fast scout, carries 3. **Sensor stake**: drops a temporary Mesh node. No missile upgrade | $600 | — |
| Mender (Ambulance) | Redesign | Heal aura. **Recall**: sends carried infantry back to the Muster Point. No decontamination | $550 | — |
| Vigil (Paladin) | Redesign | **Projector**: deploys a hard-light wall in front of itself. No point-defence | $1,250 | mod |
| Kite (Sentry Drone) | Redesign | Low-flying Mesh relay. No detector, no gun | $500 | — |
| Lumen (Avenger) | Redesign | Anti-air arc beam that chains across up to three aircraft. No designator, no point-defence, no ground gun (tooltip says air only). Closes the open Lumen question | $1,600 | — |
| Hush (Microwave Tank) | Redesign | Signal jammer: in its radius enemy structures lose radar and vision and defences lose range. No garrison clearing | $750 | — |
| Ferry (Chinook) | Redesign | Tilt-rotor transport only (6 infantry or 1 vehicle). Does not harvest | $1,000 | — |
| Courier (new) | Replace | Hover cargo drone that harvests supplies; built at the Depot | $500 | new |
| Shrike (Raptor) | Redesign | Unmanned; never returns to rearm: reloads slowly in flight inside the Mesh | $1,300 | — |
| Mantis (Comanche) | Redesign | **Perch**: lands and becomes a turret with more range. No rocket pods | $1,400 | — |
| Comet (Aurora) | Redesign | Skip-glider: launched along a straight line across the map, drops submunitions along its whole path, cannot turn | $2,200 | — |
| Shade (Stealth Fighter) | Redesign | Stealthed carrier that drops four loitering munitions; they hover and dive on enemies that come near | $1,500 | — |
| Command Hub, Fusion Plant, Muster Point, Foundry, Flight Deck, Depot | Retune | Generic. Hub is a Mesh node. Re-cost | formula | — |
| Relay Pylon (new) | Replace | Cheap Mesh node | $150 | new |
| Seer (new) | Replace | Detector pylon; Argent's stealth detection | $400 | new |
| Drop Pad (Supply Drop Zone) | Redesign | **Exchange**: turns surplus power into money | $2,000 | — |
| Ops Center (Strategy Center) | Redesign | No doctrines. Research, plus a Mesh pulse that reveals Mesh coverage map-wide for a moment | $2,200 | — |
| Interceptor (Patriot) | Redesign | Capacitor battery, 4 charges, no linked fire | $900 | — |
| Rail Battery (Fire Base) | Redesign | No garrison. Rail gun that pierces in a line, fed by power | $1,150 | — |
| Orbital Lance (Particle Cannon) | Replace | **Rodfall** | $4,500 | new (uplink) |
| Repair, Scout, Strike Drone | Remove | Escort trio gone (Strike Drone survives as a Conductor upgrade) | — | — |
| Overwatch Gunship (Spectre) | Remove | Power removed | — | — |

Argent powers (replace the whole ZH set): **Mesh Surge** (units in the Mesh fire faster for 20 s), **Relay Drop** (lands a Relay Pylon and two Kites anywhere), **Blind** (enemy vision and target range cut in an area), **Nanite Cloud** (lingering field: repairs allies, eats enemy drones), **Hardline** (temporary wall along a drawn line), **Recall** (up to 6 units back to the Hub), **Rodfall**.

### 4.2 Kiln

| Entry (was like) | Verdict | New design | Cost | Art |
|---|---|---|---|---|
| Levy (Red Guard) | Redesign | Trained as a squad of three. **Dig in**: personal foxhole. No horde bonus, no capture | $360 / squad | — |
| Breaker (Tank Hunter) | Redesign | **Tether harpoon**: pins a vehicle or drags a helicopter down; rocket secondary. No thermite charge | $325 | — |
| Splicer (Hacker) | Redesign | Power thief: taps an enemy power structure from short range and diverts its power to Kiln. No cash, no Data Center | $500 | — |
| Vesper (Black Lotus) | Redesign | Hero, current art. **Grapple line** (zips to a point over walls and cliffs, or yanks one infantry to her); **Meltdown**: heats an enemy group past cap so it vents. No capture, no cash theft, no vehicle disable (more options in §12) | $1,400 | — |
| Rigger | Redesign | Kiln capture is **Annex** (§13): the Rigger builds a claim frame round a building | — | small new prop |
| Rigger, Hauler | Retune | Rigger lays prefabs | formula | — |
| Ram (Battlemaster) | Redesign | Built in lots of three. **Ram charge**: speed burst, crushes lighter vehicles | $700 | — |
| Anvil (Overlord) | Redesign | Super-heavy mobile Coolant node with a dozer blade (clears walls, traps, wrecks); **Slab**: drops prefab cover. No roof add-ons | $1,800 | mod (blade on, roof mounts off) |
| Hive (Troop Crawler) | Redesign | Deploys into a forward Drill Yard where Levies train. No detector, not built full | $1,200 | mod (deploy state) |
| Hark (Listening Outpost) | Redesign | Seismic stakes: detects *moving* units, stealthed included, in a wide radius. No transport | $600 | — |
| Thresher (Gattling Tank) | Redesign | Flak airburst against air and infantry; uses Heat | $750 | — |
| Brand (Dragon Tank) | Redesign | Slag thrower: molten pools block infantry and slow vehicles. No fire wall | $850 | — |
| Ember (Inferno Cannon) | Redesign | Short-range mortar carrier; heat shells push enemy units toward venting | $800 | — |
| Pyre (Nuke Cannon) | Redesign | Deployed siege gun; plunging shell ignores walls, heavy against structures; needs a spotter. No crew-killing shells | $1,500 | — |
| Static (ECM Tank) | Redesign | **Faraday field**: allied vehicles inside are immune to disable, hacking and drone control | $900 | — |
| Flint (MiG) | Redesign | Rough-field jet: rearms slowly on cleared ground, fast at the Airstrip; heat payload | $1,100 | — |
| Bison (Helix) | Redesign | Heavy-lift crane: airlifts a vehicle or a prefab. No add-ons, no bomb (removes today's Fit/Drop Thermite Bomb buttons) | $1,300 | mod (sling hook) |
| Anvil Bunker, Rotary Gun, Broadcast Mast add-ons | Remove | | — | — |
| Command Bunker, Drill Yard, Assembly Plant, Airstrip, Supply Yard, Blockhouse | Retune | Assembly Plant and Drill Yard build in lots; mine upgrades go | formula | — |
| Fusion Furnace (Reactor) | Redesign | **Vent**: heat pulse around it. No overcharge | $900 | — |
| Data Center (Internet Center) | Replace | **Forge Works**: Heat research | $2,000 | new |
| Broadcast Center (Propaganda Center) | Replace | **Labour Bureau**: cheaper lots, faster squads | $1,800 | new |
| Broadcast Mast (Speaker Tower) | Redesign | **Coolant Mast** | $450 | mod |
| Rotary Turret (Gattling Cannon) | Redesign | Heat flak cannon | $1,000 | — |
| Fusion Silo (Nuclear Missile) | Replace | **Deep Bore** | $4,500 | new |

Kiln powers: **Prefab Drop** (a Bison drops a bunker anywhere), **Coolant Burst** (cool and speed up units in an area), **Heat Wave** (enemy units in an area forced to vent), **Conscription** (two Levy squads at once from any Drill Yard or Hive), **Smoke Line** (vision wall), **Deep Bore**.

### 4.3 Fray

| Entry (was like) | Verdict | New design | Cost | Art |
|---|---|---|---|---|
| Tinker (Worker) | Redesign | Builds, gathers supplies and scrap, captures buildings. No decoy mode | $175 | — |
| Partisan (Rebel) | Redesign | **Scavenge**: picks up a wreck's weapon for a while. No booby trap, no capture, no camouflage | $125 | — |
| Barb (Tunnel Defender) | Retune | Junk rockets: cheap, inaccurate; **Volley** fires all, long reload | $250 | — |
| Tick (Terrorist) | Redesign | **Latch**: clamps onto a vehicle and shorts it (disabled), detonates on command. No car-bomb conversion | $150 | — |
| Rabble (Angry Mob) | Replace | **Print Crew**: two infantry with a field printer that prints Ticks | $700 | new |
| Jack (Hijacker) | Redesign | Remote hack of a machine (drone, robot, unmanned vehicle) for 30 s from range. Crewed vehicles immune | $450 | — |
| Nomad (Jarmen Kell) | Redesign | Hero, current art. **Jump pack** (runs, lifts off over walls and cliffs, lands and runs on); **Resurrect**: rebuilds a wreck into a Fray-owned junk copy. No sniping, no crew kill (more options in §12) | $1,400 | — |
| Glitch (Saboteur) | Redesign | **Worm**: disables a structure, then spreads to the next one nearby every 20 s until a builder purges the first. No cash drain | $700 | — |
| Rattler (Scorpion) | Redesign | Light tank refitted with scrap: flak, anti-tank or HE kit. No salvage crates, no rocket upgrade | $550 | — |
| Bandit (Technical) | Redesign | Tow truck: tows wrecks to a Chop Shop for scrap, tows disabled friendlies home. Carries 2. No random gun | $400 | mod (hook) |
| Snoop (Radar Van) | Redesign | **Ghost contacts**: fake blips on the enemy radar; short-range detector. No scan | $450 | — |
| Hail (Quad Cannon) | Retune | Scrap kit instead of salvage | $650 | — |
| Mire (Toxin Tractor) | Redesign | Foam sprayer: glues infantry, slows vehicles; foam hardens into a short-lived barrier. No toxin | $550 | — |
| Skitter (Rocket Buggy) | Redesign | **Hop**: rocket-assisted jump over walls and cliffs | $800 | — |
| Magpie (Marauder) | Redesign | Scrap catapult tank: throws wrecks; more scrap, more ammo | $850 | mod |
| Trojan (Bomb Truck) | Redesign | Driverless truck with a pulse charge that disables everything nearby, its own side included. No disguise | $1,000 | — |
| Sling (SCUD Launcher) | Replace | Scrap rail catapult truck, very long range, scrap for ammo | $1,100 | new |
| Razor (Combat Cycle) | Redesign | Tows a trailer of two Ticks and releases them. No rider swap | $450 | mod (trailer) |
| Ark (Battle Bus) | Redesign | Caravan core: unpacks into a forward Camp. No bunker on death | $900 | mod (deploy) |
| Hideout, Cache | Redesign | Pack and unpack (Caravans). No regrowth | formula | mod (packed state) |
| Camp, Chop Shop | Retune | Chop Shop fits scrap kits | formula | — |
| Tripwire, Heavy Tripwire (Demo Trap) | Replace | **Snare Post**: hidden post that tethers vehicles passing by; no explosion | $350 | new |
| Compound (Palace) | Replace | **Workshop**: research, no garrison | $2,000 | new |
| Flak Nest (Stinger Site) | Redesign | Automated scrap-flak turret, stronger when fed scrap. No respawning soldiers | $800 | new |
| Bazaar (Black Market) | Redesign | **Scrapyard**: converts scrap to cash, sells kits | $2,000 | — |
| Warren (Tunnel Network) | Remove | Caravans replace it | — | — |
| Hailstorm (SCUD Storm) | Replace | **Locust Cloud** | $4,500 | new |
| Rebuild Hole, Decoys | Remove | | — | — |

Fray powers: **Scrap Rain** (drops scrap at a point), **Ghost Army** (a fake army on the enemy radar and minimap), **Blackout** (enemy power cut in an area; Fray has none to lose), **Print Surge** (six free Ticks at a Camp), **Bolt-on** (spends scrap to repair vehicles in an area), **Locust Cloud**.

### 4.4 Generals and promotions

- **No pre-game general.** At the first promotion the player picks one of **two specialisations** for the rest of the match. That answers the open Phase H question ("how a general is picked") with something ZH does not do. Proposed pairs, reusing the existing art where it fits:
  - Argent: **Lightline** (beam weapons: Glare, Lightwall) or **Skyward** (air: Kestrel, Warferry renamed).
  - Kiln: **Hammer** (armour: Bastion without the broadcast tower) or **Crucible** (Heat: hotter caps, cheaper Coolant Masts).
  - Fray: **Signal** (jamming and hacks; replaces Venom) or **Rubble** (scrap and demolition; Heavy Tripwire becomes Heavy Snare).
  - Removed: Overwatch (Pulse Battery and Nova fold into Lightline and Skyward or go), Legion (Rotor, Bulwark, Lookout, Assault Bison, Citadel Blockhouse), Veil. Their art is not lost; units worth keeping move into the base rosters after a design pass.
- **Promotions.** Replace the Rank 1/3/8 ladder with four tiers. Each tier offers two picks and the player gets **one**, so a match's tree is a path, not the full ZH unlock list. Tier contents come from the new powers above.

## 5. Mechanics the engine does not have yet

All are new, generic components. ZH content never references them, so the ZH game cannot change. Owner: the core session (`packages/sim`, `tools/content/*.ts`); this lane writes the data.

| Component | Used by |
|---|---|
| `aura` with conditions (in-range bonus, source kinds) | Mesh, Coolant Mast, Faraday field |
| `meshNode` / mesh-gated targeting and drone control | Argent |
| `heat` (build per shot, damage scale, cap, vent) | Kiln |
| production lots (one queue item, n units out) | Kiln, Levy squads |
| `pack` / `unpack` (structure ⇄ vehicle) | Fray Caravans, Hive, Ark |
| second resource (scrap) with pickup from wrecks and costs in scrap | Fray |
| `tether` (immobilise or pull) | Breaker, Snare Post |
| `blink` (short teleport) | Wraith |
| `override` (temporary ownership of a structure or a machine) | Wraith, Jack |
| `spreadingDisable` | Glitch |
| `wreckRevive` | Nomad |
| line-drawn powers and delayed impacts | Rodfall, Hardline, Comet, Deep Bore |
| steerable cloud | Locust Cloud |

New sim components use core's deterministic-math module, never `Math.sin`, `cos`, `atan2`, `exp`, `log` and the like (a guard test in `packages/sim` rejects them).

Many smaller redesigns (Brace, Perch, Volley, Hop, foam, slag pools) are stealth, deploy, weapon-set swap, lifetime and spawn components the engine has.

## 6. Order of work

1. **Originality check** (data lane, a few hours). `npm run content -- originality`, run locally like `tools/audio/lines.py`: reads the install read-only (never into the repo) and fails on (a) any layer-2 component in a 2050 object, (b) a 2050 cost equal to the ZH object its entry used to name, (c) ZH names in 2050 docs, data, strings or voice scripts. Baseline today should report about 110 failures; it is the progress bar for the rest.
2. **Contract change** (needs the core session; it touches `tools/content/lib/factionDocs.ts` and `bind-units.ts`). Drop `replaces` from the faction json and docs. Engine roles (hq, power …) already live in `assignments.json`. Give `bind-units.ts` a 2050 size class per entry instead of the ZH counterpart's box. Delete "Costs start at the Zero Hour value" and the "mirroring" lines.
3. **Pilot: the new faction, Choir (§9.4), solar.io signs off** (standing rule: test before bulk). It has no Zero Hour past, so it tests the design method clean, and it proves the hardest new pieces (merge and split, extractors, a fourth faction slot, the path pick). The redesigns of the three old factions start after sign-off.
4. **Bulk by faction**: Kiln (most copied: Anvil, Bison, Hive, Data Center, Broadcast), then Fray, then Argent. Per faction: docs → assignments and archetypes → build → scenarios re-recorded only where a bound holds → `npm run balance`.
5. **Costs**: a value formula (health, damage per second, range, speed, abilities) over the drafts, rounded to $25, then the balance harness. The originality check guards the ZH-cost rule.
6. **AI**: `tools/content/ai/build-orders/*.json` and the skirmish AI follow the new rosters (removed slugs, lots, caravans, scrap).
7. **Generals and promotions** (§4.4) last, after the base rosters are stable.

Each step ends with the ZH scenario suite unchanged (same hashes) as proof the ZH game is untouched: `npm run scenario` with `--packs ~/Library/Caches/generals-engine/zh-packs-stock` (185 scenarios). A run that skips scenarios ("pack not found") is a failure, not a pass. After 2050 rule changes, `npm run test-saves` rebuilds the test saves. One authorised exception: the deterministic-math change (core, approved by solar.io) moves every recorded hash once, Zero Hour's included, with no gameplay change. Merge main after core announces it, then compare against the new hashes and re-record only this plan's changes on top.

## 7. Hand-offs to the other lanes

- **Core:** the §5 components; the `factionDocs.ts` and `bind-units.ts` change in step 2; Bison's Fit/Drop Thermite Bomb buttons (added today) go in the Kiln bulk step; re-recording the 2050 scenarios touched by each step.
- **Graphics:** new models for Courier, Relay Pylon, Seer, Rodfall uplink, Forge Works, Labour Bureau, Deep Bore, Print Crew, Sling (catapult), Snare Post, Workshop, Flak Nest turret, Locust Cloud hive; edits to Sabre, Vigil, Anvil, Hive, Bison, Bandit, Magpie, Razor, Ark, Hideout, Cache, Broadcast Mast; a silhouette pass on the ~20 vehicle pairs in report §6 where the mechanic change alone does not move the look. Nothing starts before the pilot sign-off.
- **Locomotor mismatches (graphics, 2026-10-26):** Bulwark has a tracked model on `Loco_WheelsSlow`; it is a Legion unit, which this plan removes or folds into a base roster, so it gets a treads locomotor when it is redesigned, not before (no balance run or re-record twice). Tick stays on `Loco_Wheels` with the graphics walk cycle; the redesign needs no legged movement rules.
- **Audio:** new lines for every redesigned ability (no C4, no hijack, no hack-the-internet lines); remove lines of removed units; retire `voice/zh-templates.json`. `tools/audio/lines.py` stays the check against ZH dialogue.


## 8. solar.io's answers (2026-10-26)

| Q | Answer | Where it goes |
|---|---|---|
| 1. Faction systems | Yes, and add a fourth faction with a different look | §9 |
| 2. Path picked at first promotion | Yes; show how it looks and behaves | §10 |
| 3. Drop tunnels, rebuild holes, decoys | Yes; propose other ideas that make Fray its own | §11 |
| 4. Nomad and Vesper art | Keep the art, change the abilities (teleport, jump pack …); give ideas | §12 |
| 5. Kiln capture | Propose something | §13 |
| 6. Pilot | Pilot with the new faction | §6 step 3, §9.4 |

## 9. A fourth faction

The three factions all build human armies with wheels, tracks and rotors, in white, rust and scrap. The fourth should look and move unlike any of them. Three candidates; **Choir is recommended**.

| Candidate | Pitch | Look | Risk |
|---|---|---|---|
| **Choir** (recommended) | A machine collective with no soldiers. Every unit is a set of modules that join into bigger forms and come apart again | Black glass and brushed gold, faceted shapes that hover or walk, light seams that pulse with sound. No wheels, tracks, faces or flags | Merging has one well-known precedent in another RTS (two units fusing into one); Choir's version is general (any form, splits back), so it reads as its own |
| Verdance | A bio-engineering combine: grown buildings and living units that heal and spread root networks | Green and amber chitin, seed pods | Reads as another famous RTS's swarm race |
| Drift | Climate exiles in a fleet of airships; the whole base floats and moves | Canvas, brass, kites | Overlaps Fray's moving base and Argent's air |

### 9.1 Choir identity
A machine intelligence that woke in the orbital foundries and came down to take the ground. It grows slowly, it is very hard to kill outright, and it loses to anything that kills it faster than it can split. Its units speak in tones and chords, not words (cheaper for audio, and nothing to compare with Zero Hour dialogue).

### 9.2 Choir systems
- **Merge and split.** The Loom makes only **Motes**, small cheap modules. Three Motes touching merge (4 s, vulnerable) into a **Facet** whose form the player picks. Two Facets merge into a **Chord**; the pair decides the form. Any merged unit splits back on command, its health shared among the parts. Army composition is changed in the field, not at the factory.
- **Shed.** A Facet or Chord that would die splits instead into its parts at a quarter health. Once per merge: parts that re-merge earn it again. Killing Choir means killing it twice.
- **Spires.** No harvesters. Spires stand on supply fields and draw from them. Nothing to raid on the road; the raid target is the Spire.
- **No power grid** and one production building. Tech comes from **Resonators**, each unlocking more forms.

### 9.3 Choir roster (draft)

| Entry | Kind | Role and design | Cost |
|---|---|---|---|
| Weaver | Builder | Hovering builder; repairs by re-weaving | $800 |
| Mote | Module | Weak beam; the parts of everything else | $100 |
| Glint | Scout | Fast; leaves a stationary **echo** sensor where it stood | $250 |
| Lance | Facet (3 Motes) | Anti-armour beam | merge |
| Prism | Facet | Anti-air: splits one beam across several aircraft | merge |
| Ward | Facet | Shield projector over nearby units; no gun | merge |
| Cantor | Chord (Lance + Lance) | Long-range siege beam that charges before firing | merge |
| Monolith | Chord (Ward + Ward) | Walking shield fortress; blocks shots in an arc | merge |
| Vane | Chord (Prism + Prism) | Choir's only flyer: fast air hunter | merge |
| Tessera | Chord (Lance + Ward) | Front-line brawler | merge |
| Seraph | Hero (one) | **Rewind**: allies in an area go back 5 s, health and position | $1,500 |
| Core | HQ | Builds Weavers, hosts powers | formula |
| Spire | Economy | Extractor on a supply field | $600 |
| Loom | Production | Makes Motes and Glints | $700 |
| Resonator | Tech | Unlocks Facet then Chord forms (two levels) | $1,200 |
| Bell | Defence | Ground pulse that hits everything in a ring | $800 |
| Lens | Defence | Anti-air beam | $900 |
| Null Hymn | Superweapon | For 30 s nothing of the enemy's fires, uses powers or builds inside a wide area | $4,500 |

Powers: **Recompose** (merge or split every selected unit at once, wherever they are), **Chorus Shield** (shield dome over an area), **Dissonance** (enemy units in an area pick random targets, friends included, for 8 s), **Null Hymn**.

### 9.4 The pilot slice
Core, Spire, Loom, Mote, Lance, Ward, Bell, Recompose, and the path pick with Choir's two paths (§10) stubbed to one unit each. Playable in `?game=2050` skirmish against any of the three factions. Done when:
- merge, split and shed work in a scenario file with a pinned hash, and in the browser;
- a Choir AI builds Spires, makes Motes and merges them;
- the graphics session has a concept and one model in the Choir look (Mote and Lance), the audio session a tone set;
- a balance run against all three factions, and solar.io has played it.

Engine and app work the fourth faction needs (core lane): a fourth faction slot in the setup screen, the faction list, the AI and the theme; the merge, split and shed components; an extractor that works with no harvester.

## 10. Paths (replacing the generals)

**How it plays.**
1. Every faction starts the match the same. No general is picked in the lobby.
2. The first promotion (from experience, as now) opens a **Path** panel over the command bar: two cards, each with its art, two new units, one power and a one-line passive. The player can wait; the panel stays until a pick is made. Picking is permanent for the match.
3. The pick at once: unlocks its units and power, changes one base unit's behaviour, gives its passive, and locks the other path.
4. Everyone hears it. The announcer tells all players "Enemy has taken the Skyward path", so scouting and counter-building matter from that moment.
5. The look changes. The headquarters grows a path attachment (a mast, a hangar arm, a vent stack), and new units carry the path's trim and emblem.
6. Later promotions are four tiers, each a choice of two. A match's tree is a route, not the whole list.
7. The AI picks by what it sees: Skyward against weak anti-air, Hammer against infantry-heavy enemies, and so on.

**The paths.**

| Faction | Path | Adds | Changes | Passive |
|---|---|---|---|---|
| Argent | Lightline | Glare, Lightwall; power **Prism Relay** (beams bounce once) | Interceptors fire beams (no charges, more power drain) | Beams +range in the Mesh |
| Argent | Skyward | Kestrel, Warferry; power **Air Lane** (aircraft fly faster along a drawn line) | Shrikes carry two more missiles | Aircraft build faster |
| Kiln | Hammer | Bastion (no broadcast tower: a front-line Coolant node); power **Lot Drop** (a lot of three Rams airdropped) | Ram charge also stuns | Tanks +armour |
| Kiln | Crucible | Furnace Walker, Advanced Fusion Furnace; power **Overheat** (all Kiln units at cap for 10 s, no vent) | Vent damage doubles | Heat cap +25 % |
| Fray | Signal | Jammer Mast, Ghost Truck; power **Blackout** made wider | Jack's hack lasts twice as long | Snoops cost half |
| Fray | Rubble | Heavy Snare, Wrecker; power **Scrap Rain** made larger | Every wreck gives more scrap | Field kits cost less |
| Choir | Unison | **Choir Apex** (three Facets in one); power **Crescendo** | Merges take 2 s | Chords +health |
| Choir | Scatter | Swarm Loom; power **Burst** (every selected unit splits and scatters) | Shed happens twice | Motes cost $75 |

Engine: path is a science pick with a choose-one rule and an announcer event; the HQ attachment is a model state. Removes nine faction entries from `factions.json` (Crucible, Hammer, Legion, Lightline, Overwatch, Rubble, Skyward, Veil, Venom).

## 11. Fray without tunnels, holes or decoys

Fray stays the faction that is everywhere and never quite dead. Ideas, best first; Caravans (§3) stays.

1. **Squat.** A Tinker moves into a neutral or empty civilian building and turns it into a Fray structure (any of Camp, Cache, Chop Shop). The base grows inside the town; there is no Fray base to find, just a city that has turned. Uses the 2050 map props already being built.
2. **Cells.** No build tree radius: any structure goes anywhere a Tinker stands, but each costs more the nearer it is to another Fray structure. Fray spreads by design.
3. **Dead drops.** A Tinker buries a drop anywhere: money, or a unit already paid for. It cannot be seen until an enemy detector walks over it. Dug up later, it gives back what went in. Fray banks its army in the field.
4. **Scatter.** A Fray building that is destroyed throws out its production queue as finished units and half its cost as scrap piles. Losing a building feeds the counter-attack.
5. **Wreck walls.** Tinkers drag wrecks into lines that block vehicles and give infantry cover. Every battle builds Fray's defences.
6. **Crowd.** Fray units inside a town (near civilian props) are hard to target from range; the town is their camouflage. Replaces the camouflage upgrades.

Recommended set: Caravans, Squat, Cells and Scatter as faction rules; Dead drops as the Tinker's ability; Wreck walls in the Rubble path.

## 12. Hero and special-unit abilities (existing art)

Movement ideas that keep the current models:

| Idea | What it does | Engine |
|---|---|---|
| Blink | Short teleport to a point in sight, cooldown | teleport |
| Jump pack | Runs, lifts off, flies a short way over walls and cliffs, lands and runs on. Can be shot by anti-air while up | locomotor switch ground ⇄ air |
| Grapple line | Zips to a point (walls, cliffs, rooftops), or yanks one infantry to the user | tether + move |
| Phase walk | 4 s walking through units and walls, untouchable, cannot act | status + no-collide |
| Wall climb | Climbs a building and sits on the roof: long sight, cover | garrison-on-roof |
| Swap | Trades places with any friendly unit in sight | teleport pair |
| Rewind | Back to where it was 5 s ago, with that health | position and health history |
| Decoy double | A hologram copy that draws fire and fades | spawn + lifetime |
| Glide | From high ground, glides a long way | locomotor |
| Dash | Sprint that knocks infantry down | speed burst + push |
| Burrow | Travels underground, unseen, cannot fire | stealth + no-collide |

Proposed picks (one movement, one combat ability each; two heroes per slot so solar.io can choose):
- **Wraith** (Argent): Blink + Override. Alternative: Phase walk + Override.
- **Vesper** (Kiln): Grapple line + Meltdown. Alternative: Burrow + Meltdown.
- **Nomad** (Fray): Jump pack + Resurrect. Alternative: Wall climb + Resurrect.
- **Seraph** (Choir): Rewind for allies (above); for itself, Glide.
- Non-heroes: **Warden** Dash (with Brace), **Needle** Wall climb, **Skitter** Hop (already in §4.3), **Glitch** Swap with a Fray unit.

## 13. Kiln capture: Annex

Kiln does not walk infantry into a building. A **Rigger builds a claim frame** of prefab girders round an enemy or neutral building (10 s). While the frame stands (20 s more) the building keeps working for its owner, and anyone can shoot the frame down. When it completes, the building is Kiln's. It is slow, visible and can be stopped, which suits a faction that wins by mass and planning. Levy squads can still garrison buildings as any infantry can. Art: one small girder-frame prop, scaled to the building.

## 14. Questions for solar.io

1. Choir as the fourth faction (§9), or Verdance or Drift?
2. The paths table (§10): any pair to change?
3. Fray: the recommended set in §11?
4. Heroes (§12): main picks or the alternatives?
5. Annex (§13) for Kiln capture?

## 15. Decisions from the design talk (solar.io, 2026-10-26)

These supersede §9–§14 where they differ.

- **Faction systems:** Argent = drone network (Mesh); Kiln = Heat; Fray = scrap; Machines = build speed. The fourth faction is an AI and machine civilisation (working name Choir).
- **Machines need power for every unit, not just buildings.** Production is fast; every living unit draws power, so the faster they build, the harder power is to keep up.
- **Modes replace generals:** each player picks Defensive or Aggressive. Defensive gets better base defences; Aggressive gets a unit or asset it takes into battle. **Opponents are not told the mode.**
- **Kiln Defensive: smog.** Pollution from Kiln furnaces slowly hurts enemy human infantry; machines are immune.
- **Hacking, every faction.** Bought, and on a cooldown like a superweapon, launched from the faction's **main building**, which holds the hackers. Each hacker inside adds 1 s, up to 15 s; the length sets how much money a cash hack takes, or how long a building type (power, supply, …) is down. Factions buy **firewall** upgrades for protection.
- **Wrecks stay 3–4 minutes.** Every faction can use them as cover or blockers; Fray harvests them for scrap. A wreck has health: below a threshold it is broken (no longer cover, no threat), and it is only removed early if players keep firing at it. (solar.io is fine with the Nomad model change for the jet pack.)
- **Fray gets a bonus inside buildings.**
- **Kiln capture by claim frame: rejected** (§13).
- **Jet-pack hero:** Fray's Nomad. A rickety rocket pack (visible on the model), fires at ground and air, and can launch to anywhere on the map and drop in.

## 16. Decisions, round 3 (solar.io, 2026-10-26)

These supersede earlier sections where they differ.

- **Hackers:** a hack in progress cannot be stopped by killing hackers inside the main building. Hackers walking in the open can be killed.
- **Heat, revised:** no Coolant Masts. Hot units hit harder; past the cap the heat damages Kiln's own troops (not the enemy). An expensive **Coolant** upgrade for Kiln weapons halves that self-damage; it does not cool them fully. Kiln's Aggressive asset becomes the Forge Crawler (mobile factory), since the coolant Anvil is gone.
- **Kiln capture: hold to claim.** A Levy squad inside a neutral building converts it after about 30 s, unless enemy infantry contest it.
- **Fray:** Squat, Scatter, Cells, Dead drops and Caravans all accepted, plus the bonus inside buildings.
- **Heroes:** Wraith Blink, Vesper Grapple line accepted; Nomad jet pack (§15).
- **Superweapons:**
  - Argent: the drone cloud (formerly Fray's Locust Cloud).
  - Null Directive: a **map-wide blackout**.
  - Kiln: **Deep Bore**.
  - Fray: **Contagion**, an engineered virus that kills human infantry in an area and jumps from soldier to soldier nearby; machines and vehicles are untouched. It spreads from person to person rather than hanging as a cloud.
- **Promotions:** two levels only.
- **Fourth faction: Null Directive.** Terminator-style machines: chrome and gunmetal endoskeletons, red optics, exposed pistons, plus dog-sized and other animal-form robots. This replaces the Choir look (black glass, gold, floating shapes) and the name.
- **Unit list:** prove the approach on the pilot first. **Pilot contents** (base, power for every unit, fast building, one hack, mode pick): accepted.

### 16.1 Null Directive draft roster (pilot first)

| Entry | Form | Role | Pilot |
|---|---|---|---|
| Assembler | Six-legged crab fabricator | Builder | yes |
| Stalker | Humanoid endoskeleton with a rifle | Line infantry | yes |
| Hound | Dog-sized hunter, very fast | Anti-infantry raider | yes |
| Daemon | Small spider-like processor | Hacker: walks into the Core | yes |
| Corvid | Bird-sized flying drone | Scout | later |
| Widow | Spider tank | Anti-vehicle | later |
| Behemoth | Large quadruped | Siege | later |
| Core | HQ | Builds Assemblers, holds Daemons, launches hacks | yes |
| Reactor | Cheap, fragile power | Power for buildings and every unit | yes |
| Fabricator | Production | Builds very fast | yes |
| Sentinel | Turret | Base defence | yes |
| Blackout | Superweapon | Map-wide blackout | later |

Every unit draws power while it lives. Short of power, the penalties come in steps: production slows, then units fire slower, then defences go offline. Nothing dies of it.

## 17. Decisions, round 4 (solar.io, 2026-10-26)

- **No merge and split** for Null Directive (removes §9.2 merge, split and shed). Its identity is build speed plus power for every unit.
- **No robot dog** (Hound removed) and **no sword robot**.
- **Blackout:** cuts the enemy's power everywhere on the map for about 5 s (defences, production, radar). Null Directive's own power is not affected. Because it is short, it should cost less and recharge faster than the other superweapons; the balance harness sets the numbers.
- **Overheat damage:** an overheated Kiln unit damages itself most, and its own troops nearby partly. The damage compounds: the more overheated units in one place, the more each nearby unit takes. Kiln still wins by mass, but a crowd that overheats together hurts itself. The Coolant upgrade halves all of it.

### 17.1 Null Directive look and roster (replaces §16.1)

Look, from solar.io's reference images (inspiration only: they are not ours, so they are never committed or traced; the graphics session makes original renders): dark gunmetal armour plate over endoskeletons, exposed pistons and cables, antennas, **red optics across the whole faction**, and team colour on a chest or shoulder panel. Built in industrial halls: cranes, chains, sparks. Mostly walkers and crawlers; few wheels.

Names are protocol words.

| Entry | Form (reference) | Role | Pilot |
|---|---|---|---|
| Mite | Small spider bot, one red eye | Hacker: walks into the Core to add 1 s to a hack; also a scout | yes |
| Assembler | Tracked bot with saw blades and a drill arm | Builder and repairer | yes |
| Stalker | Armoured humanoid with a rifle | Line infantry, the mass of the army | yes |
| Ripper | Lean humanoid with saw-blade arms | Cheap, very fast to build, melee against infantry | yes |
| Packet | Small humanoid (the size of the Ripper) with one rocket on its back that reloads | Anti-air: cheap and weak, fielded in numbers | yes |
| Spindle | Thin skeletal frame with a long rifle | Sniper | later |
| Phalanx | Heavy humanoid with a riot shield and a hammer | Blocks fire for units behind it; hammer against vehicles | later |
| Auger | Heavy with a drill arm, black-and-red striping | Drills into structures | later |
| Mandate | Large mech, shoulder rocket pods and a rotary gun | Heavy: rockets against air and ground, gun against infantry | later |
| Core | HQ | Builds Assemblers, holds Mites, launches hacks | yes |
| Reactor | Cheap, fragile power | Power for buildings and every unit | yes |
| Fabricator | Production | Builds very fast | yes |
| Sentinel | Turret | Base defence | yes |
| Blackout | Superweapon | §17 | later |

**No aircraft and no hero** for Null Directive (solar.io, 2026-10-26): it is the only faction without either, which sets it apart. Mites do its scouting; Packets and the Mandate are its anti-air.
