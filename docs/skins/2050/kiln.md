# Kiln — draft roster

Draft of the Kiln faction for [Skin 2050](README.md): one entry per buildable unit and structure; weapons, abilities and looks are new. Costs are tuned (see the note below). Concept renders and turnaround sheets (front, side, back and top views for modelling) are made with Nano Banana 2.1 Advanced and set direction only.

> **Historical.** The costs in this page are the draft's starting point. Where [docs/plans/2050-originality.md](../../plans/2050-originality.md) redesigned an entry, or the balance passes changed a number, the shipped game follows `content/packs/u2050-rules/rules/*.json`, which is authoritative.

**Identity.** An industrial bloc that wins by mass. Cheap, heavy, mass-produced machines whose weapons run hot (the longer they fire the harder they hit, until they burn themselves and the Kiln units beside them), and fire and fusion weapons that deny ground. It loses when its crowds are caught spread out.

## Units

| | Unit | Role | Cost |
|---|---|---|---|
| <img src="kiln/icon/levy.webp" width="64"> | [Levy](#levy) | Conscript line infantry | $200 |
| <img src="kiln/icon/breaker.webp" width="64"> | [Breaker](#breaker) | Anti-vehicle infantry | $400 |
| <img src="kiln/icon/splicer.webp" width="64"> | [Splicer](#splicer) | Cyber-warfare operator | $325 |
| <img src="kiln/icon/vesper.webp" width="64"> | [Vesper](#vesper) | Hero infiltrator (one at a time) | $935 |
| <img src="kiln/icon/rigger.webp" width="64"> | [Rigger](#rigger) | Builder | $850 |
| <img src="kiln/icon/hauler.webp" width="64"> | [Hauler](#hauler) | Supply harvester | $500 |
| <img src="kiln/icon/ram.webp" width="64"> | [Ram](#ram) | Mass-produced battle tank | $700 |
| <img src="kiln/icon/anvil.webp" width="64"> | [Anvil](#anvil) | Super-heavy tank | [Anvil](#anvil) | Super-heavy tank | ,765 |
| <img src="kiln/icon/hive.webp" width="64"> | [Hive](#hive) | Armoured troop carrier | $1,550 |
| <img src="kiln/icon/hark.webp" width="64"> | [Hark](#hark) | Stealth detector and scout | $600 |
| <img src="kiln/icon/thresher.webp" width="64"> | [Thresher](#thresher) | Anti-infantry and anti-air tank | $900 |
| <img src="kiln/icon/brand.webp" width="64"> | [Brand](#brand) | Flame tank | $700 |
| <img src="kiln/icon/ember.webp" width="64"> | [Ember](#ember) | Incendiary artillery | $750 |
| <img src="kiln/icon/pyre.webp" width="64"> | [Pyre](#pyre) | Fusion artillery | $1,250 |
| <img src="kiln/icon/static.webp" width="64"> | [Static](#static) | Electronic warfare tank | $650 |
| <img src="kiln/icon/flint.webp" width="64"> | [Flint](#flint) | Strike jet | $895 |
| <img src="kiln/icon/bison.webp" width="64"> | [Bison](#bison) | Heavy transport gunship | [Bison](#bison) | Heavy transport gunship | ,150 |

## Infantry

### Levy

<img src="kiln/art/levy.webp" width="320" alt="Levy concept render"> <img src="kiln/turnaround/levy.webp" width="320" alt="Levy turnaround sheet">

**Built at:** Drill Yard · **Cost:** $200

**Conscript line infantry.** Cheap conscript trained in pairs and fielded in crowds. Alone a Levy is weak, and its rifle runs hot: a long fight makes it hit harder, and a crowd that overheats burns itself.

**Abilities**

- Trained two at a time
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Seizure Teams (upgrade): captures buildings

**Strong against:** Infantry, especially in numbers · **Weak against:** Area damage, flame, snipers · **Countered by:** Flame, artillery, Needle-type snipers

**Look:** Infantryman in heavy padded olive-drab armour over a quilted suit, full rebreather mask with round glass lenses glowing yellow, modern rounded ballistic helmet with a stencilled number (not a WWII-style helmet), simple long rifle with a bayonet, ammunition drums on the chest rig, orange team-colour armband.

### Breaker

<img src="kiln/art/breaker.webp" width="320" alt="Breaker concept render"> <img src="kiln/turnaround/breaker.webp" width="320" alt="Breaker turnaround sheet">

**Built at:** Drill Yard · **Cost:** $400

**Anti-vehicle infantry.** Fires shaped-charge rockets at vehicles and can run up to plant a thermite charge that burns through any armour.

**Abilities**

- Shaped-charge rockets against vehicles and aircraft
- Thermite Charge: runs up to an enemy vehicle and plants a charge that, 4 seconds later, deals 600 damage that no armour reduces (an Anvil keeps 410 of its 1010); reload 30 s
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it

**Strong against:** Vehicles · **Weak against:** Infantry, flame · **Countered by:** Levies, Thresher

**Look:** Infantryman in olive-drab armour with a heavy riveted shoulder rocket launcher, open breech glowing hot, a backpack rack of spare rockets, thermite charges strapped to the belt, rebreather mask, orange team-colour shoulder plate.

### Splicer

<img src="kiln/art/splicer.webp" width="320" alt="Splicer concept render"> <img src="kiln/turnaround/splicer.webp" width="320" alt="Splicer turnaround sheet">

**Built at:** Drill Yard · **Cost:** $325

**Cyber-warfare operator.** Deploys a field rig that taps enemy networks for money and can shut down an enemy building from range. Defenceless while working.

**Abilities**

- Cash Tap: earns money while deployed
- Disable Building: shuts down one structure for a time
- Can work from inside a Data Center

**Strong against:** Economy, structures · **Weak against:** Everything in combat; no weapon · **Countered by:** Any combat unit

**Look:** Lightly armoured operator kneeling at a deployed tripod antenna rig with a ruggedised folding terminal, data cables running to a backpack server, visor with scrolling yellow light, olive and grey fatigues, orange team-colour patch.

### Vesper

<img src="kiln/art/vesper.webp" width="320" alt="Vesper concept render"> <img src="kiln/turnaround/vesper.webp" width="320" alt="Vesper turnaround sheet">

**Built at:** Drill Yard · **Cost:** $935

**Hero infiltrator (one at a time).** Elite infiltrator who walks into enemy bases unseen, captures buildings instantly, steals money and switches off enemy vehicles from a distance.

**Abilities**

- Stealthed unless acting or detected
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Instant capture of any building
- Steal Cash from enemy supply buildings
- Disable Vehicle: shuts down a vehicle from range
- Limit one per player

**Strong against:** Lone enemy infantry (Yank pulls one in, Flashover marks it) · **Weak against:** Stealth detection, any direct fire · **Countered by:** Detectors with anti-infantry fire

**Look:** Slim operative in a dark charcoal stealth bodysuit with segmented armour, long hooded coat with a high collar, mirrored faceplate with a thin yellow light line, compact wrist emitter, utility harness, small orange team-colour mark on the shoulder.

## Vehicles

### Rigger

<img src="kiln/art/rigger.webp" width="320" alt="Rigger concept render"> <img src="kiln/turnaround/rigger.webp" width="320" alt="Rigger turnaround sheet">

**Built at:** Command Bunker · **Cost:** $850

**Builder.** Heavy tracked construction rig with a dozer blade and twin cranes. Builds and repairs structures.

**Abilities**

- Builds and repairs structures

**Strong against:** None (unarmed) · **Weak against:** Everything · **Countered by:** Any combat unit

**Look:** Heavy tracked construction vehicle in dark olive and gunmetal, big front dozer blade, two folding crane arms with welding heads, yellow-black hazard stripes, armoured cab with small square windows, orange team-colour panels.

### Hauler

<img src="kiln/art/hauler.webp" width="320" alt="Hauler concept render"> <img src="kiln/turnaround/hauler.webp" width="320" alt="Hauler turnaround sheet">

**Built at:** Supply Yard · **Cost:** $500

**Supply harvester.** Driverless armoured truck that runs supplies to the Supply Yard. Cheap and slow.

**Abilities**

- Harvests supplies

**Strong against:** Economy · **Weak against:** Everything; unarmed · **Countered by:** Raiders

**Look:** Boxy six-wheel armoured cargo truck with no cab windows, sensor block on the nose, open cargo bed with supply crates, olive and gunmetal plating, hazard stripes, orange team-colour door panel.

### Ram

<img src="kiln/art/ram.webp" width="320" alt="Ram concept render"> <img src="kiln/turnaround/ram.webp" width="320" alt="Ram turnaround sheet">

**Built at:** Assembly Plant · **Cost:** $700

**Mass-produced battle tank.** Cheap, tough tank built by the hundred. Weaker than a Sabre one for one, but hits harder the longer it fires, until it overheats.

**Abilities**

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Hot Shells and Fusion Drives upgrades

**Strong against:** Vehicles in numbers · **Weak against:** Aircraft, focused anti-tank · **Countered by:** Gunships, Lancers

**Look:** Chunky medium tank with slab-sided cast steel turret, thick short cannon with a muzzle brake, riveted side skirts, spare track links on the hull, olive-drab and gunmetal, orange team-colour band on the turret.

### Anvil

<img src="kiln/art/anvil.webp" width="320" alt="Anvil concept render"> <img src="kiln/turnaround/anvil.webp" width="320" alt="Anvil turnaround sheet">

**Built at:** Assembly Plant · **Cost:** $1,765

**Super-heavy tank.** Huge twin-gun tank that crushes smaller vehicles. Its roof takes one add-on: a bunker for infantry, a rotary gun against infantry and air, or a broadcast mast that heals and buffs nearby units.

**Abilities**

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Twin heavy cannons
- Crushes smaller vehicles
- Roof add-on: Bunker, Rotary Gun or Broadcast Mast

**Strong against:** Vehicles, structures · **Weak against:** Aircraft (it has no anti-air gun), cost · **Countered by:** Bombers, gunships

**Look:** Massive super-heavy tank twice the size of a normal tank, two long cannons side by side in a huge cast turret, four separate track units, thick slab armour with rivets, a mounting ring on the turret roof, olive-drab and gunmetal, orange team-colour stripes.

### Hive

<img src="kiln/art/hive.webp" width="320" alt="Hive concept render"> <img src="kiln/turnaround/hive.webp" width="320" alt="Hive turnaround sheet">

**Built at:** Assembly Plant · **Cost:** $1,550

**Armoured troop carrier.** Arrives with eight Levies inside and detects stealthed units. Unload it next to a target and the squad pours out.

**Abilities**

- Built with 8 Levies inside
- Detects stealthed units
- Carries 8 infantry

**Strong against:** Delivering infantry, stealth detection · **Weak against:** Anti-vehicle fire; unarmed · **Countered by:** Tanks, Lancers

**Look:** Long eight-wheel armoured personnel carrier, sloped olive armour, a row of side hatches, rear ramp, small sensor dome on the roof, hazard stripes, orange team-colour chevrons.

### Hark

<img src="kiln/art/hark.webp" width="320" alt="Hark concept render"> <img src="kiln/turnaround/hark.webp" width="320" alt="Hark turnaround sheet">

**Built at:** Assembly Plant · **Cost:** $600

**Stealth detector and scout.** Low listening vehicle that spots stealthed units over a wide area and hides when parked.

**Abilities**

- Detects stealthed units in a wide radius
- Stealthed while stationary
- Carries 2 infantry

**Strong against:** Stealth units, scouting · **Weak against:** Any direct fire; unarmed · **Countered by:** Anything that finds it

**Look:** Low six-wheel scout vehicle with a large folding acoustic and radar array on a mast, camouflage netting draped over the rear, olive-drab panels, orange team-colour stripe.

### Thresher

<img src="kiln/art/thresher.webp" width="320" alt="Thresher concept render"> <img src="kiln/turnaround/thresher.webp" width="320" alt="Thresher turnaround sheet">

**Built at:** Assembly Plant · **Cost:** $900

**Anti-infantry and anti-air tank.** Rotary railgun turret that runs hotter, and hits harder, the longer it fires. Shreds infantry and low aircraft.

**Abilities**

- Rotary gun hits ground and air
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Rail Rotors upgrade

**Strong against:** Infantry, aircraft · **Weak against:** Tanks · **Countered by:** Sabre-class tanks

**Look:** Medium tracked chassis with a turret carrying a large six-barrel rotary gun with glowing yellow coil rings, ammunition feed belt into the turret, olive and gunmetal, orange team-colour turret band.

### Brand

<img src="kiln/art/brand.webp" width="320" alt="Brand concept render"> <img src="kiln/turnaround/brand.webp" width="320" alt="Brand turnaround sheet">

**Built at:** Assembly Plant · **Cost:** $700

**Flame tank.** Its short plasma jet clears infantry and garrisons and scorches nearby ground enemies around the impact, without leaving lingering fire.

**Abilities**

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Plasma flame against infantry and garrisons
- Thermal Purge: spends all stored heat in one blast against nearby ground enemies and cools the Brand to zero. Reload: 12 seconds.
- White Thermite upgrade

**Strong against:** Infantry, garrisons · **Weak against:** Tanks, range · **Countered by:** Anything that outranges it

**Look:** Squat tracked tank with a short thick projector nozzle on the turret, white-hot yellow glow in the nozzle, two big fuel tanks on the rear deck with hazard markings, scorched heat-stained armour, olive-drab, orange team-colour stripe.

### Ember

<img src="kiln/art/ember.webp" width="320" alt="Ember concept render"> <img src="kiln/turnaround/ember.webp" width="320" alt="Ember turnaround sheet">

**Built at:** Assembly Plant · **Cost:** $750

**Incendiary artillery.** Short-range mortar carrier. Its incendiary shells fly, so they can be dodged and shot down; they do flame damage and leave no fire behind.

**Abilities**

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Short-range mortar

**Strong against:** Infantry, groups · **Weak against:** Close combat, aircraft · **Countered by:** Anything that reaches it: Sabre, Longbow, Hail, Vigil, Magpie, Dart, Rattler, War Rig, Mandate

**Look:** Tracked self-propelled howitzer with a long barrel raised high, open rear loading platform with stacked shells glowing faintly orange-yellow, recoil spades folded at the rear, olive and gunmetal, orange team-colour marking.

### Pyre

<img src="kiln/art/pyre.webp" width="320" alt="Pyre concept render"> <img src="kiln/turnaround/pyre.webp" width="320" alt="Pyre turnaround sheet">

**Built at:** Assembly Plant · **Cost:** $1,250 · **Needs promotion:** Rank 1

**Fusion artillery.** Huge cannon that must deploy before firing. Each fusion shell flattens an area and leaves Slag, a molten patch that bogs down vehicles and burns structures.

**Abilities**

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Deploys to fire
- Slag: each shell leaves a molten patch of radius 40 for 7 seconds; enemy ground vehicles inside it move at half speed and enemy structures inside it take 12 damage a second (less on defensive structures and walls); soldiers, aircraft and your own units are untouched
- Purge Shells (upgrade): kills crews and leaves empty vehicles

**Strong against:** Structures, groups · **Weak against:** Anything that reaches it, set-up time · **Countered by:** Aircraft, raiders

**Look:** Very long eight-wheel launcher vehicle carrying one enormous cannon with a thick cooling jacket and glowing white-yellow vents, hydraulic outriggers extended, radiation warning markings without words, olive-drab and gunmetal, orange team-colour band.

### Static

<img src="kiln/art/static.webp" width="320" alt="Static concept render"> <img src="kiln/turnaround/static.webp" width="320" alt="Static turnaround sheet">

**Built at:** Assembly Plant · **Cost:** $650

**Electronic warfare tank.** Jams incoming missiles and can lock down an enemy vehicle with a jamming beam.

**Abilities**

- Missile jamming field protects nearby units
- Jam Vehicle: disables one vehicle while focused
- Detects stealthed units

**Strong against:** Missile units, single vehicles · **Weak against:** Infantry, cannons · **Countered by:** Levies, Ram tanks

**Look:** Tracked tank with no gun, a turret carrying a cluster of jamming antennas and two flat emitter panels, visible electrical arcing between prongs, olive and gunmetal, orange team-colour stripe.

## Aircraft

### Flint

<img src="kiln/art/flint.webp" width="320" alt="Flint concept render"> <img src="kiln/turnaround/flint.webp" width="320" alt="Flint turnaround sheet">

**Built at:** Airstrip · **Cost:** $895

**Strike jet.** Cheap fast jet that fires thermite salvo racks into an area, then returns to rearm.

**Abilities**

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Thermite rockets set the target area on fire
- Rearms at the Airstrip
- Aircraft Plating upgrade

**Strong against:** Groups, infantry, light vehicles · **Weak against:** Anti-air · **Countered by:** Any anti-air

**Look:** Rugged twin-engine strike jet with high wings, bubble canopy, salvo racks under each wing glowing hot at the tubes, twin tail fins, olive-grey camouflage with hazard markings, orange team-colour fin tips.

### Bison

<img src="kiln/art/bison.webp" width="320" alt="Bison concept render"> <img src="kiln/turnaround/bison.webp" width="320" alt="Bison turnaround sheet">

**Built at:** Airstrip · **Cost:** $1,150

**Heavy transport gunship.** Big twin-rotor helicopter that carries troops and a tank. Takes one roof add-on and can drop a thermite bomb.

**Abilities**

- Carries 5 infantry or 1 vehicle
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Roof add-on: Bunker, Rotary Gun or Broadcast Mast
- Thermite Bomb (upgrade)

**Strong against:** Mobility, flexible support · **Weak against:** Anti-air · **Countered by:** Interceptor, Lumen

**Look:** Large heavy-lift helicopter with two coaxial rotors on top, bulky armoured fuselage, open side door, a mounting ring on the roof, landing skids, olive-drab and gunmetal, orange team-colour stripe on the tail.

## Structures

### Command Bunker

<img src="kiln/art/command-bunker.webp" width="320" alt="Command Bunker concept render"> <img src="kiln/turnaround/command-bunker.webp" width="320" alt="Command Bunker turnaround sheet">


**Headquarters.** Builds Riggers and launches most special powers.

- Builds Rigger
- Provides radar
- Hosts special powers

**Look:** Massive low reinforced-concrete command bunker with sloped walls, a tall radio and radar mast, armoured doors, sandbag walls, yellow floodlights, orange team-colour banners.

### Fusion Furnace

<img src="kiln/art/fusion-furnace.webp" width="320" alt="Fusion Furnace concept render"> <img src="kiln/turnaround/fusion-furnace.webp" width="320" alt="Fusion Furnace turnaround sheet">


**Power.** Big, cheap power. Can be overcharged for extra power but explodes violently when destroyed.

- Provides power
- Overcharge: extra power, damages the furnace

**Look:** Industrial fusion plant with two squat cooling towers venting steam, a central reactor block glowing white-yellow through grilles, pipes and gantries, concrete and olive steel, hazard stripes.

### Drill Yard

<img src="kiln/art/drill-yard.webp" width="320" alt="Drill Yard concept render"> <img src="kiln/turnaround/drill-yard.webp" width="320" alt="Drill Yard turnaround sheet">


**Infantry production.** Trains Kiln infantry; can be mined.

- Trains infantry
- Shrapnel Mines and EMP Mines upgrades
- Seizure Teams upgrade

**Look:** Fortified barracks block with a parade yard fenced by concrete barriers, watchtower with a searchlight, olive steel roof, orange team-colour banners.

### Assembly Plant

<img src="kiln/art/assembly-plant.webp" width="320" alt="Assembly Plant concept render"> <img src="kiln/turnaround/assembly-plant.webp" width="320" alt="Assembly Plant turnaround sheet">


**Vehicle production.** Mass-produces vehicles.

- Builds vehicles
- Rail Rotors and White Thermite upgrades

**Look:** Huge industrial factory hall with a sawtooth roof, tall smokestacks, an open bay with a tank on an assembly line, overhead cranes, hazard stripes, orange team-colour signage panels without words.

### Airstrip

<img src="kiln/art/airstrip.webp" width="320" alt="Airstrip concept render"> <img src="kiln/turnaround/airstrip.webp" width="320" alt="Airstrip turnaround sheet">


**Aircraft production and rearming.** Builds aircraft and rearms up to four at a time; holds ten aircraft, the rest wait their turn.

- Builds aircraft
- Rearms Flints
- Aircraft Plating upgrade

**Look:** Short concrete runway with blast walls, a hangar with a curved roof, a parked jet, a small control tower, fuel tanks, olive and concrete.

### Supply Yard

<img src="kiln/art/supply-yard.webp" width="320" alt="Supply Yard concept render"> <img src="kiln/turnaround/supply-yard.webp" width="320" alt="Supply Yard turnaround sheet">


**Economy.** Receives supplies from Haulers; builds Haulers.

- Builds Hauler
- Supply drop-off

**Look:** Fenced depot with loading docks, a gantry crane over stacked containers, a Hauler truck backing in, olive steel sheds, hazard stripes.

### Data Center

<img src="kiln/art/data-center.webp" width="320" alt="Data Center concept render"> <img src="kiln/turnaround/data-center.webp" width="320" alt="Data Center turnaround sheet">


**Cyber warfare.** Houses up to 8 Splicers to tap money safely and runs orbital taps that reveal the enemy.

- Holds 8 Splicers
- Orbital Tap I and II upgrades

**Look:** Windowless concrete server building with banks of cooling fans on the roof, a cluster of satellite dishes and antennas, cable trunks, yellow status lights.

### Broadcast Center

<img src="kiln/art/broadcast-center.webp" width="320" alt="Broadcast Center concept render"> <img src="kiln/turnaround/broadcast-center.webp" width="320" alt="Broadcast Center turnaround sheet">


**Morale and doctrine.** Researches the upgrades that make linked Kiln groups stronger.

- Unity and Loop Broadcast upgrades

**Look:** Tall broadcasting building with a huge loudspeaker array and a giant blank screen on the facade, antenna spire, olive concrete, orange team-colour banners.

### Blockhouse

<img src="kiln/art/blockhouse.webp" width="320" alt="Blockhouse concept render"> <img src="kiln/turnaround/blockhouse.webp" width="320" alt="Blockhouse turnaround sheet">


**Garrison defence.** Concrete blockhouse that holds 5 infantry.

- Garrison 5 infantry
- Cool defences (Ironclad general): takes no damage from its own heat and burns no unit beside it; scorches every enemy within 60 for 20 damage a second
- Mine upgrades

**Look:** Low square reinforced-concrete blockhouse with firing slits on every side, sandbags, a small steel hatch, hazard stripes.

### Broadcast Mast

<img src="kiln/art/broadcast-mast.webp" width="320" alt="Broadcast Mast concept render"> <img src="kiln/turnaround/broadcast-mast.webp" width="320" alt="Broadcast Mast turnaround sheet">


**Support tower.** Heals nearby units slowly and makes them fight harder.

- Heals nearby units
- Buffs nearby units

**Look:** Tall lattice mast with a ring of loudspeakers and yellow beacon lights on a concrete base.

### Rotary Turret

<img src="kiln/art/rotary-turret.webp" width="320" alt="Rotary Turret concept render"> <img src="kiln/turnaround/rotary-turret.webp" width="320" alt="Rotary Turret turnaround sheet">


**Base defence (infantry and air).** Rotary-gun emplacement that hits ground and air, running hotter and hitting harder the longer it fires.

- Hits ground and air
- Uses 1 power; offline in a brown-out
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Cool defences (Ironclad general): as the Blockhouse's: no damage from its own heat, and a scorch on every enemy within 60

**Look:** Armoured turret on a concrete emplacement with a six-barrel rotary railgun with yellow coil rings, ammunition boxes, olive steel.

### Fusion Silo

<img src="kiln/art/fusion-silo.webp" width="320" alt="Fusion Silo concept render"> <img src="kiln/turnaround/fusion-silo.webp" width="320" alt="Fusion Silo turnaround sheet">


**Superweapon.** Bores a charge along a drawn line under the ground, collapsing every structure it passes under. Also researches Hot Shells, Fusion Drives and Purge Shells.

- Deep Bore: a line under the ground; the charge collapses the structures it passes under and takes a fifth of the health of every unit in its path
- Hot Shells, Fusion Drives and Purge Shells upgrades

**Look:** Huge armoured missile silo with massive split blast doors partly open, the white-hot glowing nose of a missile visible inside, gantry and steam vents, radiation markings without words.

## Supporting objects

Spawned by upgrades, powers or other units rather than built from a button. They still need models.

| | Object | From | Role |
|---|---|---|---|
| <img src="kiln/art/anvil-bunker.webp" width="96"> | **Anvil Bunker** | Anvil/Bison add-on | Roof bunker for 5 infantry |
| <img src="kiln/art/anvil-rotary.webp" width="96"> | **Anvil Rotary Gun** | Anvil/Bison add-on | Roof rotary gun |
| <img src="kiln/art/anvil-mast.webp" width="96"> | **Anvil Broadcast Mast** | Anvil/Bison add-on | Roof broadcast mast |
| <img src="kiln/art/carpet-bomber.webp" width="96"> | **Carpet Bomber** | Carpet Strike power | Bomber for Carpet Strike |
| <img src="kiln/art/kiln-wall.webp" width="96"> | **Kiln Wall** | Rigger | Wall segment |

## Upgrades

| Upgrade | Researched at | Effect |
|---|---|---|
| **Base Stealth** | Command Bunker | Enemies see the ground round it as a blur and cannot target what is inside until one of their units comes near. Lost with the building |
| **Shrapnel Mines** | Drill Yard, Airstrip, Blockhouse | Mines around the building |
| **EMP Mines** | Drill Yard, Airstrip, Blockhouse | Mines that disable vehicles |
| **Orbital Tap I** | Data Center | Reveals the enemy's base briefly |
| **Orbital Tap II** | Data Center | Reveals the enemy's base permanently |
| **Coolant** | Data Center | Overheated Kiln units take half the damage from their own heat |
| **Heat Sinks** | Data Center | Kiln units can hold 25% more heat before they overheat |
| **Seizure Teams** | Drill Yard | Levies capture buildings |
| **Aircraft Plating** | Airstrip | More aircraft armour |
| **Unity** | Broadcast Center | Stronger Linked bonus |
| **Loop Broadcast** | Broadcast Center | Broadcast effects work faster |
| **Hot Shells** | Fusion Silo | More tank damage |
| **Fusion Drives** | Fusion Silo | Faster tanks that explode when destroyed |
| **Purge Shells** | Fusion Silo | Pyre shells kill crews, leaving empty vehicles |
| **Rail Rotors** | Assembly Plant | More rotary gun damage |
| **White Thermite** | Assembly Plant | More fire damage |
| **Bunker** | Anvil, Bison | Roof bunker for 5 infantry |
| **Rotary Gun** | Anvil, Bison | Roof rotary gun against infantry and air |
| **Broadcast Mast** | Anvil, Bison | Roof mast that heals and buffs |
| **Thermite Bomb** | Bison | Bison can drop a thermite bomb |

## Special powers

| Power | Effect |
|---|---|
| **Mine Scatter** | Scatters mines over an area |
| **Barrage** | Artillery bombardment of an area (levels 1–3) |
| **Cash Tap** | Steals money from the enemy (levels 1–3) |
| **Field Repair** | Repairs vehicles in an area (levels 1–3) |
| **EMP Strike** | Disables vehicles and structures in an area |
| **Deep Bore** | A charge bores along a drawn line under the ground, collapses the structures it passes under and takes a fifth of the health of every ground unit in its path (Fusion Silo) |
| **Carpet Strike** | Bombers saturate a line |
| **Overdrive** | Units in an area attack faster (levels 1–3) |
| **Thermite Strike** | Jets set an area on fire |

## General promotions

- **Rank 1:** Levy Training, Artillery Training, Pyre
- **Rank 3:** Mine Scatter, Carpet Strike, Barrage 1–3, Cash Tap 1–3, Field Repair 1–3, Overdrive 1–3
- **Rank 8:** EMP Strike

## Not yet designed

Wrecks and damaged states, and the unit asset contract for real models. (Voice and sound direction is done: see [audio.md](audio.md).)


## Modes

Kiln has no mode of its own: its Defensive and Aggressive units now belong to the Ironclad and Host generals (`tools/content/generals.json`).

- **Ironclad:** Cool defences: the Blockhouse and Rotary Turret take no damage from their own heat, burn no unit beside them, and scorch every enemy next to them (infantry, machines and vehicles alike).
- **The Host:** the Forge Crawler can be built.

### Forge Crawler

**Built at:** Assembly Plant · **Cost:** $1,800 · **Needs:** The Host general

**The Host: mobile forge.** Huge tracked forge that follows the army and keeps its machines fighting: welding arms repair every vehicle near it. It is also a factory: it builds Rams and Breakers in the field, moving or standing. Only The Host can build it.

**Abilities**

- Only The Host can build it
- Repairs nearby vehicles and infantry

**Strong against:** Long pushes (keeps tanks alive) · **Weak against:** Aircraft, artillery · **Countered by:** Kill it first

**Look:** Wide, low tracked chassis carrying a boxy forge hall with two smokestacks, glowing orange furnace doors, crane and welding arms folded on top, riveted dark steel, team-colour banners.

## Forge Crawler concepts (graphics lane, 2026-10-27)

*Options for solar.io's pick; nothing is modelled yet.* The Forge Crawler (The Host, Assembly Plant, $1,800, `kiln.json`) has no art. Look line from the Design session: a wide, low tracked chassis carrying a boxy forge hall with two smokestacks, glowing furnace doors, a crane and welding arms. As the one vehicle only an Aggressive commander can build, it should stand out from the Assembly Plant's regular vehicles at game size.

| Options | Recommended, and why |
|---|---|
| <img src="kiln/art/forge-crawler-a.webp" width="200"> <img src="kiln/art/forge-crawler-b.webp" width="200"> | **B.** The furnace tower with its glowing arched mouth and the two stacks stand at the front, with a long, low workshop behind, so the outline has a tall end and reads as a machine on the move. A is a pitched-roof hall with stacks at the back: the Assembly Plant's own shape on tracks, which suits the idea but from above can pass for a building at a glance. At the proposed size (below) both dwarf the Ram, and both stay clear of the Rigger (the other Kiln vehicle with a crane and welding arms) because the stacks and the furnace glow lead. Departures from the Look line in B: the stacks rise from the furnace tower instead of the hall, and the banners hang from bars on the tower. A is the fallback if the tower proves awkward to model. |

Made as the other Kiln renders (README, "How the realistic renders are made"): Nano Banana 2.1 Advanced on Wiro at 2K, the Kiln system instructions, the Anvil render as reference, stored at 1024 px in `kiln/art/forge-crawler-<option>.webp`. The exact prompts are in `kiln/concept-prompts.json` (new: it holds the Kiln system instructions in full), the hosted URLs in `kiln/concept-urls.txt`. It replaces no Zero Hour unit, so the 3D step needs a size: about 64 x 34 world units is proposed (larger than the Anvil, 56 x 24). Once solar.io picks, copy the option to `art/forge-crawler.webp` and append `forge-crawler <url>` to `concept-urls.txt` (`build_units.py` takes the last line for a slug).

### Forge Crawler: 3D model (2026-10-27)

Built from concept B (`art/forge-crawler.webp`) through the standard recipe: Tripo multiview and model, parts approved by eye (track belts `TREADSL` and `TREADSR`, everything else one hull; the crane and welding arms are static), front already on +X, LOD0 and LOD1 baked, belts replace Tripo's painted tracks, team mask on the orange banners and hazard bands. Hull and belts 150k / 80k triangles. The model is 14.2 m long, 8.55 m wide and 9.3 m tall: about 64 x 38 world units and 42 high. The archetype footprint that fits it is about 42 x 24.

## Stoker, Crucible and Cinder concepts (2026-12-21)

*All three have their own models: see [Crucible](#crucible-3d-model-2026-12-21), [Cinder](#cinder-3d-model-2026-12-21) and [Stoker](#stoker-3d-model-2026-12-22).* Their Look lines say the heat glows orange; it is drawn white-hot yellow, as on every Kiln render, because orange is masked as team colour.

| Unit | Picture | What it shows | What the model needs |
|---|---|---|---|
| **Stoker** | <img src="kiln/art/stoker.webp" width="150"> | Heavy infantryman with a finned heat tank taller than his shoulders, a long lance with a white-hot nozzle, and an angular foundry mask of flat plates with one glowing horizontal slit (in place of the Look line's rebreather mask). Keep the mask flat-sided in the model, with nothing round about the head. | Infantry in A-pose. The lance is its own part with the muzzle at its tip; the tank stays on the back. The two hoses between them will not follow the arms: fix them to the tank and stop them short, or leave them out. |
| **Crucible** | <img src="kiln/art/crucible.webp" width="150"> | Long siege tank with one big finned barrel in a cast mantlet, four hydraulic spade legs at the corners, and glowing vents along the hull. The barrel and spades tell it from the twin-barrelled Anvil. | `TURRET` (turns 120 degrees a second), `BARREL` (pitches 60 degrees a second) with `MUZZLE01`, `TREADSL` and `TREADSR`. One pose, decided 2026-12-21: the four spades are part of the hull, raised clear of the ground (the picture has them lower), and stay raised when it digs in to fire, so the engine and the asset contract do not change. Build the barrel longer than drawn; the Look line wants it very long. |
| **Cinder** | <img src="kiln/art/cinder.webp" width="150"> | Broad dark delta bomber with a sprayer rail of glowing nozzles under each wing, two fuel tanks, twin fins and scorched exhausts. | Aircraft with no turret and no gun. The fire line's drop point goes at the belly between the rails; two exhaust points at the tail. The rails and nozzles are part of the hull. |

Made as every Kiln render (README, "How the realistic renders are made"): Nano Banana 2.1 Advanced on Wiro at 2K, the Kiln system instructions, a finished Kiln render as reference, stored at 1024 px in `kiln/art/<slug>.webp` with icons in `kiln/icon512` and `kiln/icon`. Prompts are in `kiln/concept-prompts.json`, URLs in `kiln/concept-urls.txt`; a letter after the slug is a candidate, and the picture that was edited into the picked one is listed with it.

### Crucible: 3D model (2026-12-21)

Generated from the concept picture with Tripo H3.5 (`"tripo_model": "v3.5-20261108"`, 125 credits: views, model, parts), then built by `build_units.py` like the other tanks. 150,000 triangles in the close-up and 80,000 at game zoom, the Anvil's budget and download size. 14.6 m long with the barrel, 5.4 m wide, 4.3 m tall. Pack `u2050-kiln-ext`, beside the Cinder (`pack_with` in the batch).

- **Parts.** `TURRET`, `BARREL` with one `MUZZLE01`, `TREADSL`, `TREADSR`; two exhausts at the tail. The barrel slides back 0.6 m at each shot (`recoil`).
- **Shape.** `shape-fixes.json` makes the barrel 2.2 m longer than the generator's and folds the front spades up, clear of the ground. One pose: the spades stay up when it digs in.
- **Paint.** The generator's greys are neutral, and the game's blue sky light turned them violet beside the Anvil. `surface.paint` tints and darkens the plain paint only (`tint` 0.84, 0.828, 0.715, fading out between saturation 0.18 and 0.32), which puts it in the Anvil's olive.
- **Team colour.** The generator paints light into its colours, so the turret's orange came out salmon and stayed orange beside a blue stripe, while the amber between the vent slats and the hazard stripes turned blue. `team_remask` (`glb_teammask.py`) takes the salmon in, and leaves out the stripes and anything next to a glow.
- **Vents.** `emissive_pale` with a `core`: each slat is white-hot yellow in the middle and amber at the rim, at strength 1.5, over the whole slat and not just its highlights.
- **Size.** `grow` 1.35: the hull and spades about as long as the Anvil on screen, narrower, with the barrel well ahead of it.

The settings, for the next Kiln unit:

```json
"emissive": 1.5, "emissive_hue": 57, "emissive_neg": 8, "emissive_reach": 12,
"emissive_pale": {"sat": [0.14, 0.72], "value": 0.58, "tint": [1, 0.8, 0.34], "core": [1, 0.96, 0.76]},
"team_remask": {"hue_hi": [30, 36], "hue_lo": [4, 10], "pale": {"sat": [0.17, 0.25], "value": [0.68, 0.78], "hue_hi": [26, 32]}, "glow_gap": 28},
"surface": {"rough": [1, 0], "metal": 1, "paint": {"tint": [0.84, 0.828, 0.715], "sat": [0.18, 0.32]}}
```

### Cinder: 3D model (2026-12-21)

Hand-built in Blender from the concept picture, not generated (solar.io picked it from two hand-built candidates). 36,759 triangles, 13.9 m long, 16.3 m across, 3.9 m tall, one hull; the same mesh serves the close-up (4096 maps) and the game zoom (2048), because it was already lighter than a generated model is after its cut. `tools/skin-art/glb_handbuilt.py` with `tools/skin-art/handbuilt/cinder.json` makes the game files from it: the team mask (the orange bands and fin tips; the hazard stripes and the rust stay as painted), the burnt damaged state, and the wreck through `bl_wreck.py`. Pack `u2050-kiln-ext`.

- **Points.** `DROP01` and `MUZZLE01` at the belly between the rails, where the fire line falls from; `EXHAUST01` and `EXHAUST02` at the nozzles. `FIRE01` and `SMOKE01` on the burnt left engine, so a damaged Cinder smokes from its burn.
- **Nozzles.** The source's flat glowing disc round a black plug read as an eye from the game's camera. The build repaints it as a hot ring dying to dark red, cut by the flame holder's spokes. The glow strength (2.5, `KHR_materials_emissive_strength`) goes through to the engine.
- **Finish.** The source's flat wing plates (half metal, roughness 0.47) turned nearly white at several headings: the game's sun is a strong single light straight off a big level plate. The build's `finish` makes them duller (roughness x 1.6, metal x 0.35) and darker (x 0.45), and keeps more of the team paint (x 0.7), so the wings stay dark olive at all eight headings, level, banked and parked. The wreck is charred from the source's own paint, or it would come out black.
- **Size.** Drawn at `grow` 1.15: about 51 long and 59 across against the Flint's 40 by 39. The stand-in had 1.3; at that size four of them overlap badly on the Airstrip's pads, which are 38 by 40 apart. At 1.15 wing tips still cross on a full strip.

### Stoker: 3D model (2026-12-22)

Generated from the concept picture with Tripo H3.5 and rigged there (210 credits: views, model, rig, five clips, and the lance as a model of its own), then built by `build_units.py` like the other Kiln infantry. 40,000 triangles in the close-up and 12,000 at game zoom. 3.3 m tall with the tank. Pack `u2050-kiln-ext`.

- **Size.** Drawn 14.9 tall, the Breaker's height (scale 4.51 against 4.515).
- **Clips.** `idle`, `walk`, `run`, `shoot` and `fall`.
- **Lance.** Held in the right hand. The muzzle is at the nozzle and is read during the `shoot` clip, so the flame leaves the nozzle and stays on it for the whole burst (`tools/content/muzzles.json`).
- **Team colour.** The shoulder plates. The tank's fins and the nozzle glow yellow in every team.
