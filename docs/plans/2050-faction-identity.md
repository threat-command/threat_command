# 2050 faction identity: Argent, Kiln and Fray off the Zero Hour slots (review step 4)

Plan for step 4 of `docs/reviews/2026-11-11/HANDOFF.md` and solar.io's addition of 2026-11-11 ("add this to the list of things that need to be fixed": `ORIGINALITY_AUDIT_2026-11-11.md`). Written 2026-11-11 against main `b426a96e`. Zero Hour does not change.

Inputs: the audit and the review (`docs/reviews/2026-11-11/`: `threat-command-review.html` "Making 2050 more interesting", `originality.md`), `docs/plans/2050-originality.md` (§3 and §4 are the first redesign; §15 to §17 are solar.io's later decisions, which win where they differ), `docs/plans/2050-projectiles.md`, the faction design files (`docs/skins/2050/{argent,kiln,fray}.{json,md}`), `tools/content/assignments.json`, `tools/content/archetypes/` and `tools/content/originality.ts`. Today's checker run: 47 findings, all `component`, in 35 objects; cost, replaces, name and token are 0.

## 1. Step-3 verdict: tasks G, F, P and W (core is waiting on this)

The machinery in step 3 is generic and stays: flying munitions (S), the creation-list hook (K), the helper archetypes (H), timed fields that fire a weapon at themselves, point defence and the bunker buster module in the engine. What mirrors Zero Hour is the content these four tasks hang on it. Each one ports a Zero Hour unit's or upgrade's own effect to the 2050 entry that took that unit's slot. Every alternative below runs on the same machinery, so none of core's work is thrown away.

| Task | Zero Hour twin | Verdict | Build instead |
|---|---|---|---|
| **G** Corrosive Shells | GLA Toxin Shells: a Palace upgrade whose tank shells leave toxic ground. The Compound is the Palace slot and the text matches | **Drop** | Nothing. Delete the upgrade and its `hidden` row. The Magpie keeps its instant shot, and the corrosive Magpie shell row leaves the section 4.1 list |
| **G** Mire Contaminate | The Toxin Tractor's Contaminate | **Change** | **Spike** (solar.io, 2026-11-12, replaces the Foam proposal). The Mire's button fires a spike that short-circuits power to one unit or building for a short time. Fray gets a cheap, short disable, which ties to "Fray takes over machines" (2050-originality §3, §4.3). Drop Blight Strain B. Core builds it in step 3 G |
| **G** Ember ground fire | Inferno Cannon | **Drop** | Ember shells still fly (S), so they can be dodged and shot down, but they leave no field. Ember is Kiln's short-range mortar, and Kiln's Heat rule (§4) shapes it |
| **G** Flint ground fire | MiG napalm missiles, plus White Thermite = Black Napalm | **Drop** | The rockets still fly (S) and leave no field. Delete White Thermite |
| **G** Pyre heat zone | The Nuke Cannon's radiation field. Purge Shells are its neutron shells | **Change** | **Slag.** The impact leaves a molten crater that **slows vehicles and sets buildings on fire** (solar.io, 2026-11-12). Infantry are not hurt. It is siege denial against armour lines and bases, the opposite target set from Zero Hour's anti-infantry radiation. Core builds it in step 3 G. Purge Shells go too, in this task or in FI-1 below |
| **F** Fire Wall | The Dragon Tank's Fire Wall, one for one | **Drop** | Nothing. The Brand keeps its flame stream, a generic flame tank. 2050 never uses the `firestorm` geometry |
| **P** Penetrator Warheads | Bunker Buster ("aircraft missiles kill garrisons and tunnels", word for word) | **Drop** | Nothing. Delete the upgrade and its `hidden` row. The Warren (the tunnel half) is removed in FI-1. Shrike and Shade missiles still fly and can still be shot down. Each faction's garrison answer comes from §7 |
| **W** Sweeper / Decontaminate | The decontamination tech, and the Ambulance's clean-up (the Mender) | **Change** | **Field engineer.** The Sweeper clears any hostile field (Kiln slag) through `cleanupHazard`, pointed at a neutral `hazardField` kind that the slag helper carries. It is immune to slag, clears mines (the Mason's existing sweep) and repairs vehicles nearby. Unhide it when this works. The Mender loses Decontaminate |

What this changes in `2050-projectiles.md`:
- **Gate 5:** Pyre slag slows a Sabre driving through it and sets a structure inside it on fire, and a Warden standing in it takes no field damage.
- **Gate 6:** gone.
- **Gate 7:** a Sabre hit by the Mire's Spike loses power, then recovers when the effect ends.
- **Gate 8:** the Sweeper clears a slag field before its lifetime ends and takes no damage. Penetrator and Corrosive Shells are deleted, not unhidden.
- **Gate 9:** the G1/G2/G13 lines for the dropped items are removed from `draft-report.json`, not encoded.
- **Field budget (3.5) and FF-A:** unchanged.

solar.io can overrule any line (decision 1). Nothing here needs a component that step 3 lacks.

**Also affected, though not asked: task D.** Point defence on the Vigil and the Lumen is the Paladin's and the Avenger's laser. The Static's missile jamming is the ECM Tank's. The machinery is fine; the homes are not. Recommended: put point defence on the **Interceptor** (a charge spent on a missile or shell) and on the **Forward Relay**, and missile jamming on the **Snoop** (Fray: jamming as its area tool). All three entries exist today, so D can be retargeted without waiting for this plan.

## 2. Done when

A tester can check each of these.

1. **Originality.** `npm run content -- originality` reports 0 findings of every kind (component 47 to 0).
2. **Roster mapping** (the new check, §10).
   - Argent, Kiln and Fray have 0 mechanic twins.
   - No unit or structure requires a rank science.
   - Each faction has at least one prerequisite edge that differs from its counterpart's.
   - 0 special powers on the signature-power list.
   - At most 3 upgrades per faction match a Zero Hour upgrade's effect.
   - On main at T0 the same command fails and names at least 25 of the 35 objects the originality check flags today.
3. **Signature rules.**
   - Mesh: a Longbow inside the Mesh hits a target at its Mesh range, and moved outside it cannot reach that target.
   - Heat: a Ram firing without pause reaches the cap and takes self-damage, a Ram beside it takes less, and with Coolant both take half.
   - Scrap: a destroyed vehicle leaves a wreck for 3 to 4 minutes that blocks movement, a Tinker collects scrap from it, and the scrap buys a kit fitted where the unit stands.
4. **Hacker field role.** A still hacker is unseen by a non-detector; it enters an enemy structure and stays until a flush-upgraded enemy hacker removes it or the building dies. Each faction's effect (§5) works in a scenario: Argent shells land within the radius, Kiln's credits move, Fray's building is disabled for 60 s, Null Directive's power moves.
5. **Modes.** In each faction's scenario, the Defensive payoff and the Aggressive asset each do something measurable: kill a unit, damage infantry, block a path. In a 5-minute test game, a screenshot of the base shows which mode was picked.
6. **Promotions.** Two promotion levels, each offering two cards. Picking one locks the other for the match.
7. **Superweapons.** Drone Cloud, Deep Bore and Contagion each have a scenario that shows their effect.
8. **Zero Hour unchanged.** All 185 Zero Hour scenarios pass with unchanged hashes on the stock import, and nothing under `packages/importer` changed.
9. **Balance.** Duel win rate per faction stays between 40% and 60%. Flagged units are listed with a reason, and the AI-against-AI table is reported but not gated (step 5 owns it).
10. **Re-recorded.** 2050 scenario hashes and the test saves are regenerated, `npm run test-saves -- --check` passes, and one test save per faction loads and plays in the VM browser.
11. **Docs.** The faction `.json`/`.md` files describe what ships, the README's faction table names each signature rule, and `docs/decisions.md` has an entry per merge.

## 3. What is true today

- **Roster.** 91 of the 99 buildable entries in Argent, Kiln and Fray stand in for one Zero Hour entry (the audit). Costs, names and tokens are already clean (rules pass, 2026-11-11).
- **The 47 component findings** sort into three groups:
  - 43 are Zero Hour kit pieces that can be removed with no new component (FI-1).
  - Ferry's `ai.cargoLifter` needs a harvester AI that flies.
  - The two superweapons' components (`orbitalBeam` and the two `blastMissile` ones) go when the new superweapons land.
- **Upgrades and powers** are Zero Hour's lists renamed. Seven units sit behind rank sciences, the same seven Zero Hour gates that way: Needle, Vigil, Shade, Pyre, Magpie, Sling, Jack.
- **Already original:**
  - the Null Directive;
  - power upkeep with brown-out tiers;
  - hacking from the headquarters for every faction, with uplinks and firewalls;
  - the hidden Defensive and Aggressive pick (its payoffs are placeholders);
  - the Nomad's jet pack;
  - the Conductor;
  - the armour model.
- **solar.io's standing decisions this plan builds on** (2050-originality §15 to §17):
  - Argent = Mesh, Kiln = Heat, Fray = Scrap.
  - Heat damages Kiln's own troops past the cap, compounding in a crowd. Coolant halves it. There are no Coolant Masts.
  - Wrecks stay 3 to 4 minutes as cover for everyone. Fray gets a bonus inside buildings.
  - Kiln captures by hold-to-claim.
  - Superweapons: the drone cloud (Argent), Deep Bore (Kiln), Contagion (Fray).
  - Heroes: Wraith Blink and Vesper Grapple accepted. The Nomad has the jet pack.
  - Promotions have two levels only. Modes replace generals.
- **Wrecks are client-side today.** The sim removes the object on death, so cover, scrap and Resurrect all need wrecks as sim objects.

## 4. One signature rule per faction

The review proposes mesh, heat and scrap. **Checked:** they are solar.io's own picks of 2026-10-26 (§15). None is a Zero Hour system: Zero Hour has no network-range rule, no weapon heat and no second resource. Each replaces a borrowed Zero Hour kit. One rule each; the other candidate systems in 2050-originality §3 are dropped (Capacitors and Rodfall for Argent; Lots, Prefab and Coolant Masts for Kiln; Hacked machines survives only as the Jack's ability).

**The bar is the Null Directive's power upkeep.** It touches every unit, changes a decision the player makes every minute, and gives the enemy a target (cut the power).

### 4.1 Argent: Mesh
- **Nodes:** the Command Hub, a new **Relay Pylon** (cheap, built by the Mason, on the unused Lightwall model), the Kite, the Dart's sensor stake and the Forward Relay. Each node projects a radius.
- **Effect:** inside it, Argent units get +25% weapon range, and the Conductor's drones attack. Outside it, units fight at base range and drones return to their master.
- **Reach is limited** (solar.io, 2026-11-12): the Mesh extends only a limited distance from the base. A node far from the base does not join it, so a drone sent across the map adds no range to units at home.
- **Counterplay:** kill the pylons and Kites. The Hush and Blind are Argent's own tools against an enemy Mesh, not needed by others.
- **Rejected: "shared sight for targeting".** In this engine every unit already fires at anything its player sees within range, so it would change nothing (decision 2).
- **Engine:** an `aura` component that sets a condition on own units in a radius, plus weapon-bonus `range` rows under that condition. The bonus table already has a `range` field (`combat/bonuses.ts`).

### 4.2 Kiln: Heat (as solar.io revised it)
- **Heat build-up:** every Kiln weapon adds heat per shot, and heat decays when the unit is not firing.
- **Effect:** damage rises with heat, up to +30% just below the cap.
- **Past the cap:** the unit takes damage each second, and its own units within a short radius take part of it. That part grows with the number of overheated Kiln units nearby, so a crowd that overheats hurts itself.
- **Coolant** (upgrade, expensive) halves all of it.
- **Replaces:** the horde bonus (Levy, Breaker, Ram) and gatling spin-up (Thresher, Rotary Turret).
- **UI:** a heat bar on the selected unit (designer).
- **Engine:** a `heat` component, per object state, saved.

### 4.3 Fray: Scrap
- **Wrecks:** every destroyed vehicle and structure of any faction leaves a wreck for 3 to 4 minutes. It blocks movement and gives cover, and has health: below a threshold it breaks and is removed.
- **Collection:** Tinkers collect scrap from wrecks on foot. Bandits tow a whole wreck to the Chop Shop for a larger yield.
- **Salvage for money** (solar.io, 2026-11-12): Fray can salvage **any** faction's wrecks for money as well as scrap.
- **Spending:** scrap is a second Fray resource, spent on **kits** that refit a unit where it stands (flak, anti-tank, HE, plating, patch). It replaces the salvage crates and the Bazaar's upgrade list.
- **In buildings:** Fray infantry inside a building take less damage (solar.io).
- **Engine:** wrecks as 2050 sim objects, a second player resource (snapshot, save, HUD counter), a gather order for wrecks, and kits as upgrades priced in scrap.
- **Risky surface:** economy state and the save format.

## 5. Hacker field role: the Tap (solar.io's design, 2026-11-11)

Hacking is the one system all four factions share. Today the hackers only sit in the headquarters and shave seconds off a timer. solar.io's design replaces the earlier "plant a bug from outside" draft.

**Shared rule.**
- **Stealth:** a hacker is invisible while standing still and visible while moving. Detectors reveal it even when still.
- **Infiltrate:** a hacker ordered into an enemy structure enters it and **lives inside**. That is the Tap. It stays until it is flushed out or the building is destroyed; when the building dies, the hacker dies with it.
- **Flush (solar.io):** flushing is an **upgrade for infiltration units**: the defender's own hackers can buy it. An upgraded hacker that enters or stands beside its own tapped building finds and kills the enemy hacker inside. Nothing else removes a Tap, apart from destroying the building. Recommended: a cheap tier-1 upgrade, because it is the only counter.
- **Detection (solar.io, yes):** a detector near a tapped building marks it as tapped for its owner, so the defender knows where to send the flush hacker.
- **Limit:** up to 3 Taps per player. Hackers at home keep their headquarters role.

**One effect per faction (solar.io):**

| Faction | Hacker | While the Tap lives |
|---|---|---|
| Argent | Cipher | A **cannon on the Argent headquarters** shells the tapped building. It is inaccurate: each shell lands at a random point within a radius of the building, from the seeded sim RNG, at about one shell every 10 s. No existing unit gains range. |
| Kiln | Splicer | **Siphons money slowly** from the owner to Kiln for as long as it goes unfound. It is a steady drip, unlike Zero Hour's one-time Cash Hack. |
| Fray | Wire | **Disables the building for 60 s**, then a 90 s cooldown, repeating while the Wire stays inside (solar.io, yes). The Glitch's design moves here and the Glitch is removed. |
| Null Directive | Mite | **Steals power**: part of the building's power output goes from the owner to Null Directive. |

**Neutral buildings (solar.io):** Taps do not capture. Neutral buildings are captured by ordinary infantry, for every faction, so Argent's Cipher capture and the barracks capture upgrade are both gone.

## 6. Mode payoffs

solar.io's rule: Defensive gets better base defences, Aggressive gets an asset it takes into battle, and opponents are not told. The test: a scout should be able to tell by minute five.

| Faction | Defensive | Aggressive |
|---|---|---|
| Argent | **Live Mesh:** Relay Pylons carry a light arc gun against infantry and drones | **Forward Relay**, armed: a large mobile Mesh node with point defence (task D) and an arc gun |
| Kiln | **Smog** (solar.io): Fusion Furnaces give off a slow field that damages enemy human infantry. Machines are immune. It runs on the same field machinery with no lifetime | **Forge Crawler**, a real mobile factory (solar.io): builds Rams and Breakers in the field and repairs |
| Fray | **Wreck walls:** Tinkers drag wrecks into lines that block vehicles and give infantry cover | **War Rig**, armed with a scrap cannon: collects scrap from wrecks it drives past and fits kits in the field |
| Null Directive | Lattice Protocol (unchanged) | Herald (unchanged) |

The +25% defence health placeholder goes.

## 7. Rosters

"Kit off" means the Zero Hour kit is removed in FI-1 with no replacement needed for the unit to work. "New" names the ability that lands in FI-6. Costs come from the value formula and the balance harness (`tools/content/value.ts`); the rules-pass gates (no Zero Hour cost, none within 10%) stay. Art is cleared, so every kept entry keeps its model. Removed entries' art stays in the release unused.

### 7.1 Argent

| Entry (was like) | Verdict | Design |
|---|---|---|
| Warden (Ranger) | Redesign | Line infantry. Kit off: Stun Grenades, Breach Kit. New: **Brace**, kneels behind a hard-light shield that stops frontal fire |
| Lancer (Missile Defender) | Redesign | Kit off: Paint Target. New: **Overwatch**, holds fire and gets a first-shot bonus on aircraft entering range |
| Wraith (Burton) | Redesign | Hero. Kit off: charges, blade. New: **Blink** (solar.io) and **Override** (an enemy defence fires on its owner for 20 s). Stealthed only while still |
| Needle (Pathfinder) | Redesign | No rank gate. Invisible while standing still (solar.io, 2026-11-16, reversing the "no self-stealth" of FI-6a-1). Rail round pierces up to 3 infantry in a line and hits infantry inside a garrison: Argent's garrison answer |
| Sweeper | Redesign | Field engineer (§1 W) |
| Conductor, Cipher | Keep | Drones need the Mesh. Cipher: Tap (§5) |
| Mason | Keep | Also builds the Relay Pylon |
| Sabre (Crusader) | Redesign | Kit off: escort drones. New: **Aegis**, a shield that absorbs one hit's worth and recharges out of combat |
| Longbow (Tomahawk) | Retune | The Mesh range bonus is its whole point |
| Dart (Humvee) | Redesign | Carries 3. Kit off: drones, Spike Missiles. New: **Sensor stake**, a temporary Mesh node |
| Mender (Ambulance) | Redesign | Heal aura. Kit off: Decontaminate. New: **Recall**, sends carried infantry to the Muster Point |
| Vigil (Paladin) | Redesign | No rank gate, no point defence. New: **Projector**, a hard-light wall object in front of it (OCL plus lifetime) |
| Kite (Sentry Drone) | Redesign | Low-flying Mesh node. No gun, no detector |
| Lumen (Avenger) | Redesign | Anti-air arc beam that chains across up to 3 aircraft. No designator, no point defence |
| Hush (Microwave Tank) | Redesign | Signal jammer: enemy defences in its radius lose 30% range. No garrison clearing |
| Ferry (Chinook) | Redesign | Harvester only. No transport, no rope drop. Needs a harvester AI that flies (finding `ai.cargoLifter`) |
| Shrike (Raptor) | Redesign | Unmanned. Reloads slowly in flight inside the Mesh and never returns to rearm |
| Mantis (Comanche) | Redesign | Kit off: Rocket Pods. New: **Perch**, lands and becomes a turret with more range |
| Comet (Aurora) | Redesign | Skip-glider launched along a drawn line, dropping submunitions along it. Cannot turn |
| Shade (Stealth Fighter) | Redesign | No rank gate. Stealthed carrier that drops 4 loitering munitions which dive on enemies nearby |
| Forward Relay | Redesign | §6 |
| Command Hub | Retune | Mesh node. Kit off: the gunship deployment |
| Fusion Plant, Muster Point, Foundry, Flight Deck, Depot, Argent Wall | Keep | Generic. Foundry no longer requires the Depot (tech edge broken) |
| Relay Pylon | New | Mesh node and the Seer Lenses detector. Lightwall model |
| Drop Pad (Supply Drop Zone) | Redesign | **Exchange**: turns surplus power into money. The Cargo Drone goes |
| Ops Center (Strategy Center) | Redesign | Research only. Kit off: doctrines |
| Interceptor (Patriot) | Redesign | Capacitor battery: clip of 4, slow refill, no linked fire. Point defence (task D) |
| Rail Battery (Fire Base) | Redesign | No garrison. The rail round pierces a line |
| Orbital Lance (Particle Cannon) | Replace | **Drone Cloud** (solar.io): a slow, steerable cloud that strips armour while it lasts. Same model as the launcher |
| Repair, Sensor and Strike Drone; Overwatch Gunship; Recon Drone; Cargo Drone | Remove | |

### 7.2 Kiln

| Entry (was like) | Verdict | Design |
|---|---|---|
| Levy (Red Guard) | Redesign | Kit off: Linked, Seizure Teams. New: **hold-to-claim** (solar.io): inside a neutral building it converts the building in about 30 s unless enemy infantry contest it |
| Breaker (Tank Hunter) | Redesign | Kit off: Linked, Thermite Charge. New: **Tether harpoon**, pins a vehicle or drags a helicopter down |
| Splicer (Hacker) | Redesign | Kiln's hacker. Kit off: Cash Tap, Disable Building, the Data Center seat. Tap flavour §5 |
| Vesper (Black Lotus) | Redesign | Hero. Kit off: capture, cash steal, vehicle disable. New: **Grapple line** (solar.io) and **Flashover**: for 10 s, Kiln weapons hitting the marked target build no heat (decision 6; replaces Meltdown, which assumed enemies carry heat) |
| Rigger, Hauler | Keep | Generic |
| Ram (Battlemaster) | Redesign | Kit off: Linked, Hot Shells, Fusion Drives. New: **Ram charge**, a speed burst that crushes lighter vehicles |
| Anvil (Overlord) | Redesign | Kit off: roof add-ons. Highest heat cap in the game. Dozer blade: crushes walls, traps and wrecks (existing crush levels) |
| Hive (Troop Crawler) | Redesign | Not built full, not a detector. New: **deploys** into a forward Drill Yard (shares pack/unpack with Fray) |
| Hark (Listening Outpost) | Redesign | Seismic detector: detects *moving* units in a wide radius, stealthed included. No transport |
| Thresher (Gattling Tank) | Redesign | Heat instead of spin-up. Flak airburst against air and infantry |
| Brand (Dragon Tank) | Redesign | Flame stream only (§1 F) |
| Ember (Inferno Cannon) | Redesign | Short-range mortar carrier. No ground fire. No promotion upgrade |
| Pyre (Nuke Cannon) | Redesign | No rank gate, no Purge Shells. Deploys. Plunging shell ignores walls and leaves **Slag** (§1) |
| Static (ECM Tank) | Redesign | No missile jamming, no Jam Vehicle. New: **Faraday field**, allied vehicles inside are immune to disable, Spike, Taps and machine override |
| Flint (MiG) | Redesign | No fire. Rearms slowly on any open ground and fast at the Airstrip |
| Bison (Helix) | Redesign | Kit off: add-ons, Thermite Bomb. Heavy-lift: carries one vehicle |
| Forge Crawler | Redesign | §6 |
| Command Bunker | Retune | Kit off: Cash Tap |
| Fusion Furnace (Reactor) | Redesign | Kit off: Overcharge. Hosts the Defensive smog |
| Drill Yard, Assembly Plant, Airstrip, Supply Yard, Blockhouse, Kiln Wall | Keep | Mine upgrades go. The Blockhouse stays the anti-vehicle defence (D-A) |
| Data Center (Internet Center) | Replace | **Forge Works**: heat research (Coolant, Heat Sinks) and the gate to Deep Bore. Same model |
| Broadcast Center, Broadcast Mast; Anvil Bunker, Rotary Gun and Broadcast Mast add-ons; Carpet Bomber | Remove | The Vesper gate moves to the Assembly Plant, so the hero no longer shares a gate with the superweapon |
| Rotary Turret (Gattling Cannon) | Redesign | Heat flak cannon |
| Fusion Silo (Nuclear Missile) | Replace | **Deep Bore** (solar.io): a charge bores along a drawn path underground and collapses structures along it. Same model |

### 7.3 Fray

| Entry (was like) | Verdict | Design |
|---|---|---|
| Tinker (Worker) | Redesign | Builds, gathers supplies and scrap, drags wrecks (Defensive). No decoys, no Runner Boots |
| Partisan (Rebel) | Redesign | Cheap rifle, with the in-building bonus. Kit off: Rigged Doors, Seize, Adaptive Tarps |
| Barb (RPG Trooper) | Retune | Junk rockets. AP Rockets go |
| Tick (Terrorist) | Redesign | New: **Latch**, clamps to a vehicle, shorts it (disabled) and detonates on command |
| Jack (Hijacker) | Redesign | No rank gate. Kit off: hijack, so it stays hidden until FI-6. New: **Override** on a machine (drone, robot, unmanned vehicle) for 30 s from range. Crewed vehicles are immune |
| Nomad | Keep and add | Jet pack (solar.io). New: **Resurrect**, rebuilds a wreck into a Fray-owned junk copy |
| Wire | Keep | Hacker with the Worm Tap (§5) |
| Rattler (Scorpion) | Redesign | Kit off: salvage, Rattler Rocket. Takes scrap kits |
| Bandit (Technical) | Redesign | Tow truck: tows wrecks to the Chop Shop and disabled friendlies home. Carries 2. No random gun |
| Snoop (Radar Van) | Redesign | Kit off: Scan. Short-range detector, and the missile-jamming field (task D). Fray gets the detector the review asked for |
| Hail (Quad Cannon) | Retune | Scrap kits instead of salvage |
| Mire (Toxin Tractor) | Redesign | Spike (§1 G) |
| Skitter (Rocket Buggy) | Redesign | Kit off: Skitter Ammo. New: **Hop**, a short rocket-assisted jump over walls and cliffs (reuses the jet pack component) |
| Magpie (Marauder) | Redesign | No rank gate. Kit off: salvage, Field Welds. Scrap kits |
| Trojan (Bomb Truck) | Redesign | No disguise. Driverless truck whose pulse disables everything nearby, its own side included |
| Sling (SCUD Launcher) | Redesign | No rank gate. Very long-range scrap slug; each shot costs scrap |
| Razor (Combat Cycle) | Redesign | No rider swap. Carries one Tick and launches it at a target |
| Ark (Battle Bus) | Redesign | No bunker on death. **Caravan core**: unpacks into a forward Camp |
| War Rig | Redesign | §6 |
| Hideout, Cache | Redesign | No hole, no Bounty. **Pack and unpack** (Caravans) |
| Camp, Chop Shop | Retune | No hole. The Chop Shop fits kits |
| Compound (Palace) | Replace | **Workshop**: research, no garrison. Same model |
| Flak Nest (Stinger Site) | Redesign | Automated turret. No hole, no soldiers that regrow |
| Bazaar (Black Market) | Redesign | **Scrapyard**: trades scrap for cash at a poor rate. No passive income |
| Tripwire (Demo Trap) | Replace | **Snare Post**: a hidden post that tethers passing vehicles, with no explosion. Hidden until FI-6 |
| Hailstorm (SCUD Storm) | Replace | **Contagion** (solar.io): a virus that kills human infantry in an area and jumps between soldiers. Machines and vehicles are untouched. Same model |
| Rabble, Glitch, Warren, Rebuild Hole, every decoy | Remove | The Glitch's worm moves to the Wire |
| Barricade, Tank Trap | Keep | Generic |

### 7.4 Null Directive

Unchanged, except its three rank powers. They were cloned from Kiln's Overdrive, Field Repair and EMP Strike templates, which are Zero Hour powers. They move to upkeep-themed cards in FI-7.

## 8. Upgrades

The rule in 2050-originality §2.3 stands: a few generic overlaps by effect, never the set. About eight per faction, each tied to the faction's rule or the hack system. The rest of today's lists go, including every escort drone, mine, capture, camouflage, ammunition, armour and roof add-on upgrade.

| Faction | Upgrades |
|---|---|
| Argent | Mesh Uplink, Mesh Firewall I and II (keep) · Relay Reach (+node radius) · Seer Lenses (Relay Pylons detect stealth) · Swarm Expansion and Drone Plating (Conductor, keep) · Capacitor Banks (Interceptor clip 6) |
| Kiln | Wire Uplink, Air Gap I and II (keep) · **Coolant** (solar.io: halves overheat damage) · Heat Sinks (+cap) · Claim Crews (claims take half the time) · Smog Stacks (larger smog, Defensive only) |
| Fray | Street Uplink, Scrambler I and II (keep) · Salvage Rigs (+scrap per wreck) · Tow Winch (Bandit tows faster) · Kit Racks (two kits per unit) · Hard Cover (stronger in-building bonus) · Quick Hitch (faster pack and unpack). Kits are bought with scrap per unit and are not upgrades |

Done in FI-6 (Argent): Sealed Suits, Graphene Plating, Drone Hardening, Combat Uplink and Decoy Swarm are gone (they matched a Zero Hour upgrade by effect, and §8 drops armour, drone and veterancy add-ons). Argent's matches fall from 8 to 3 (Command Radar, Plasma Injectors, Hammerfall); Hammerfall leaves with Thermobaric Strike in FI-7. The two mechanic twins left (Orbital Lance, Fusion Silo) are replaced by their FI-7 superweapons.

## 9. Powers, promotions and superweapons

**Powers.** Each faction keeps its hack and its superweapon, and has four other powers, all original:

| Faction | Powers |
|---|---|
| Argent | **Relay Drop** (a Relay Pylon and two Kites land anywhere) · **Blind** (enemy vision and weapon range cut in an area, 10 s) · **Hardline** (a temporary hard-light wall along a drawn line) · **Recall** (up to 6 selected units return to the Hub) |
| Kiln | **Coolant Burst** (Kiln units in an area drop to zero heat) · **Stoke** (Kiln units in an area jump to just below the cap) · **Conscription** (two Levy squads at once at a Drill Yard or Hive) · **Smoke Line** (a vision-blocking line) |
| Fray | **Scrap Rain** (scrap piles land at a point) · **Ghost Army** (a fake army on the enemy radar and minimap) · **Bolt-on** (spends scrap to repair vehicles in an area) · **Pack Up** (every Fray structure in an area packs into a caravan at once) |

All of today's other powers go:
- Argent: Recon Drone, Drop Pods, Swarm Strike, Nanite Repair, Thermobaric Strike and Hammerfall, Satellite Scan, Signals Intercept, Overwatch Gunship, Feed Hijack, Doctrines.
- Kiln: Mine Scatter, Barrage, Cash Tap, Field Repair, EMP Strike, Carpet Strike, Overdrive, Thermite Strike.
- Fray: Uprising, Patch Job, Blight Bomb, Scan, Breakout, Signal Scramble, Bounty.

**Promotions** (decision 5). Two levels, as solar.io decided. Each level offers two power cards and the player takes one, so a match uses two of the four powers. No unit, upgrade or superweapon sits behind a rank. The hack and the superweapon come from buildings. Unit veterancy drops from three levels to **two** (solar.io, 2026-11-12), still cost-scaled. Rank thresholds are retuned by the harness's mean-rank figure.

| Faction | Level 1 | Level 2 |
|---|---|---|
| Argent | Relay Drop or Blind | Hardline or Recall |
| Kiln | Coolant Burst or Smoke Line | Stoke or Conscription |
| Fray | Scrap Rain or Ghost Army | Bolt-on or Pack Up |
| Null Directive | Stalker Firmware or **Lean Draw** (units draw half power for 60 s) | **Reroute** (no brown-out penalties for 20 s) or Overclock |

The card is a science with a choose-one rule, and the panel is the existing rank panel with two cards per level (designer).

**Superweapons** (solar.io): Drone Cloud, Deep Bore and Contagion replace the beam, the missile and the missile storm. Price and reload come from the harness. They are no longer all $5,000 and 240 s.

## 10. The checks

**`npm run content -- originality`** (exists). Target: 0. The `ZH_SIGNATURE_COMPONENTS` list is not shortened to pass.

**`npm run content -- roster-map`** (new, FI-0). It reads the 2050 rules, a frozen baseline of today's 2050-to-Zero Hour pairs, and the local Zero Hour import read-only. It prints ids and counts only, writes nothing, and exits non-zero above its targets.

- **Frozen baseline.** Today's `counterparts()` pairs are snapshotted into a test fixture at T0. Deleting or editing a pair in `skin2050_zh_sizes.json`, which goes when art sizing moves to a 2050 size class, cannot lower the count. Only changing the entry does.
- **Mechanic twin.**
  - What it is: a 2050 entry whose non-generic component types cover its counterpart's non-generic types, where the counterpart has at least one. A rifleman, tank or harvester whose counterpart has only generic types is a *role match*: listed, allowed (solar.io: shared roles are fine).
  - The generic allowlist is committed, and a test fails if any signature type is on it.
  - Target: 0 for Argent, Kiln and Fray.
- **Tech edges.**
  - What is reported: preserved prerequisite edges (A requires B, where A's counterpart requires B's counterpart).
  - Targets: no entry requires a rank science, and each faction has at least one edge its counterpart lacks.
- **Powers.**
  - What is flagged: a special power whose canonical kind is on a committed list of Zero Hour general-power kinds (cash hack, cash bounty, frenzy, emergency repair, artillery barrage, cluster mines, leaflet, battle plan, particle cannon, neutron missile, missile storm, GPS scrambler, ambush, sneak attack, spy drone, paradrop, carpet bomb, napalm strike, EMP pulse and the like).
  - Target: 0 for Argent, Kiln and Fray. The Null Directive is reported, and reaches 0 in FI-7.
- **Upgrades.**
  - What is flagged: a faction upgrade whose effect (module type and target kinds) equals the effect of an upgrade in the import's matching Zero Hour faction.
  - Target: at most 3 per faction.
- **Proof it can fail.**
  - On main at T0 it exits non-zero and names at least 25 of the 35 objects the originality check flags today, and most of today's powers.
  - Synthetic unit tests: a copied component set is a twin and a different one is not; a rank-gated unit fails; a listed power kind fails.
  - One live break: give the Levy `horde` back, watch the check name it, then restore.
- **Ratchet.** `tools/content/tests/originality-ratchet.json` holds the current count per finding kind, and a test fails if any count rises. Each task lowers it.

## 11. Engine components

All are new and generic. Only `u2050.` content uses them, and they are registered through `parts/u2050.ts`, so a Zero Hour ruleset registers none. New sim code uses the deterministic-math module.

| Component | Used by | Task |
|---|---|---|
| `aura` (condition on own or enemy units in a radius) | Mesh, Hush, Faraday field, Live Mesh | FI-3 |
| `heat` | Kiln, Flashover, Coolant Burst, Stoke | FI-2 |
| Sim wrecks (2050 only), second resource, wreck gather and tow, scrap-priced kits | Scrap, War Rig, wreck walls, Resurrect, Sling, Scrap Rain, Bolt-on | FI-4 |
| `tap` (timed plant, hack bonus, flavours), spreading disable | §5 | FI-5 |
| `pack` / `unpack` (structure to vehicle and back) | Hideout, Cache, Ark, Hive, Pack Up | FI-6 |
| `tether` | Breaker, Snare Post, Vesper Grapple | FI-6 |
| `blink`, `override` (temporary control) | Wraith, Jack | FI-6 |
| Line-target order and delayed impacts | Comet, Hardline, Smoke Line, Deep Bore | FI-6, FI-7 |
| Small ones: shield (Aegis), chain beam (Lumen), piercing line (Needle, Rail Battery), in-flight reload (Shrike), perch, loitering munition, Exchange, rough-field rearm, mobile production, moving-only detector, latch, hold-to-claim, choose-one science | §7, §9 | FI-6, FI-7 |
| Cloud, bore and contagion spread | Superweapons | FI-7 |

## 12. Tasks

"Hash" means the task moves 2050 scenario hashes. No task moves a Zero Hour hash. Sizes: S is up to a day, M two to three days, L four to six days. Every task:
- keeps `npm test`, `npm run typecheck` and `npm run content -- check` green;
- lowers the ratchet;
- edits only the design files and `tools/content` for rules (never the rules JSON);
- adds one scenario per new mechanic, which fails when that mechanic is broken;
- runs the 185 Zero Hour scenarios with unchanged hashes if `packages/sim` changed, on the stock import with `nohup … & disown`.

| ID | Task | Depends on | Hash | Size | Gate |
|---|---|---|---|---|---|
| FI-0 | **Checks.** `roster-map`, the frozen baseline, the power and upgrade kinds, the ratchet, synthetic tests. T0 runs of duels and AI-against-AI into `.scratch/balance/fi0-*` | – | no | S | Fails on main as §10 says. The ratchet records T0 |
| FI-1 | **Strip.** Remove the 43 kit pieces in §3 and the entries marked Remove. Hide the Jack and the Snare Post until FI-6. Rank gates off the seven units. Build orders lose removed slugs. Docs follow | FI-0 | yes | M | Component findings 47 to 4. 0 rank-gated units. AI tests green. Duels reported |
| FI-2 | **Heat** (§4.2): component, Kiln data, Coolant and Heat Sinks, Thresher and Rotary Turret off spin-up, the heat bar (designer) | FI-1 | yes | L | Done-when 3 (Heat). A checkpoint mid-overheat restores |
| FI-3 | **Mesh** (§4.1): aura, range rows, Relay Pylon, Kite and Hub as nodes, Conductor drones gated. Two pylons in the Argent build order | FI-1 | yes | M | Done-when 3 (Mesh) |
| FI-4 | **Scrap** (§4.3): sim wrecks for 2050, scrap resource and HUD counter (designer), Tinker gather, Bandit tow, kits at the Chop Shop, in-building bonus. Idle AI Tinkers gather. **Risky** | FI-1 | yes | L | Done-when 3 (Scrap). Save and load with wrecks alive. Per-tick time within 10% of T0 at 3 minutes of wrecks. Break the wreck lifetime and watch the named scenario fail |
| FI-5 | **Taps and modes** (§5, §6) | FI-2, FI-3, FI-4 | yes | M | Done-when 4 and 5 |
| M2 | **Merge** FI-2 to FI-5: re-record, test saves, Zero Hour suite | FI-5 | yes | S | Duels 40 to 60% |
| FI-6 | **Units** (§7 "New"), split per faction (6a Argent, 6b Kiln, 6c Fray, one coder each in turn because they share the faction files). Unhide Jack and Snare Post. Ferry harvester AI | M2 | yes | L ×3 | Mechanic twins 0. Component findings 4 to 3 |
| FI-7 | **Powers, promotions, superweapons, tech edges** (§9). Removes the old powers and sciences | FI-6 | yes | L | Powers 0 (Null Directive included). Component findings 0. Done-when 6 and 7 |
| FI-8 | **Done 2026-11-20** (`docs/plans/2050-fi8-balance.md` §9). **Balance, re-record, docs.** At most two tuning rounds inside the rules-pass band, then report remaining flags to solar.io. `docs/decisions.md`, README faction table, `DRAFT.md`, test saves | FI-7 | yes | M | Done-when 9 to 11 |
| FI-9 | **Tester** (`quality-assurance-tester`, `cwd` = the branch worktree): done-when 1 to 11. One VM-browser game per faction, watching its rule, a Tap and its mode payoff | FI-8 | – | S | Report |

**Merges.** FI-0 alone, FI-1 alone, then M2, then FI-6 to FI-8 as one. Each merge rebases on main and re-records once. Core's step 3 and the AI economy plan also move 2050 hashes: whoever merges second re-records.

**Elapsed time.** About six weeks with two coders: engine work for FI-2, FI-3 and FI-4 runs in parallel, while edits to the faction files and `assignments.json` go through one coder at a time.

**Hand-offs.**
- **AI (#Threat_Command_AI):** the roster delta after each merge. Using Taps, Coolant Burst and Stoke, kits, caravans and the new powers is step 5. This plan keeps the AI building legal orders only.
- **Audio:** lines for the new abilities, removal of lines for removed units, and the slag, spike, cloud, bore and contagion sounds.
- **Designer:**
  - the heat bar, the Mesh coverage overlay, the scrap counter and wreck persistence;
  - slag ground look and the Spike effect (core's task V can take these);
  - the card panel;
  - cloud, bore and contagion effects.
  No new models are needed.
- **Core:** ships and deploys.

## 13. Risks and where testing should concentrate

- **Zero Hour bleed (highest).** Sim wrecks touch the shared death path, and auras and heat touch the shared weapon path. Each must key on `u2050.` content. Proof: the 185 scenarios with unchanged hashes after FI-1, M2 and the last merge, plus one test showing a Zero Hour object leaves no sim wreck.
- **Saves and economy (risky).** Scrap, wrecks, heat and Taps are new saved state. Every 2050 save made before M2 stops loading, as in earlier steps. FI-4 breaks the protection once and watches a named test fail.
- **Scope.** About 30 new components. If FI-6 runs long, the 6a/6b/6c split lets each faction merge on its own.
- **The AI.** New rules the AI does not manage (heat, pylons, scrap) will move AI-against-AI results before step 5 catches up. Duels are the gate. AI games are reported only.
- **Fray thins out after FI-1**: no tunnels, holes, decoys, mob or hijack until FI-4 and FI-6. Its AI win rate is 92% today, so the thinner Fray is acceptable for the interval.
- **Performance.** Persistent wrecks, fields and clouds. Per-tick time is gated in FI-4 and measured again in FI-8.

## 14. Decisions for solar.io

**Answered 2026-11-12** (card 912c8a73): 1 yes with Spike for Foam and Slag as slow-and-burn; 2 yes, with the Mesh limited to a distance from the base; 3 as recommended; 4 yes; 5 see below; 6 yes. FI-4 merged with its speed cost accepted (53aef49d); Fray also salvages any faction's wrecks for money.

1. **Step-3 content (§1).** Drop Corrosive Shells, Fire Wall, Penetrator, Ember and Flint fire. Pyre leaves Slag and the Mire fires a Spike (solar.io replaced Foam, 2026-11-12). The Sweeper becomes the field engineer. Kiln stops being the flame faction, which Heat replaces. *Recommended.* If not, tell core before it starts G.
2. **The Mesh's effect.** +25% range and drones work only inside (*recommended*). "Shared sight" alone would do nothing in this engine.
3. **Fray's scope.** Scrap, Caravans and the in-building bonus now; Squat, Cells, Dead drops and Scatter after the first playtest (*recommended*: one rule per faction first). You accepted all of them on 10/26, so this deferral is yours to approve.
4. **Removals.** Rabble, Glitch (its worm moves to the Wire), Warren, rebuild holes, decoys, Broadcast Center and Mast, roof add-ons, escort drones, Overwatch Gunship. *Recommended.* Their art stays in the release.
5. **Promotions.** Two levels of one-of-two power cards, no units behind ranks. **Answered 2026-11-12:** both. Unit veterancy drops to two levels, and player promotions go ahead as two levels of one-of-two cards.
6. **Hero second abilities.** Wraith Override, Vesper Flashover (Meltdown assumed enemies carry heat), Nomad Resurrect. *Recommended.*
7. **The Tap (§5).** Decided by solar.io on 2026-11-11: infiltrate and stay, invisible while still, flush by upgrade, and the four faction effects in §5. Also decided: Fray's disable repeats; a detector marks tapped buildings; neutral buildings are captured by ordinary infantry, not by Taps.
