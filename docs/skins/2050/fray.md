# Fray — draft roster

Draft of the Fray faction for [Skin 2050](README.md): one entry per buildable unit and structure; weapons, abilities and looks are new. Costs are tuned (see the note below). Concept renders and turnaround sheets (front, side, back and top views for modelling) are made with Nano Banana 2.1 Advanced and set direction only.

> **Historical.** The costs in this page are the draft's starting point. Where [docs/plans/2050-originality.md](../../plans/2050-originality.md) redesigned an entry, or the balance passes changed a number, the shipped game follows `content/packs/u2050-rules/rules/*.json`, which is authoritative.

**Identity.** A decentralised insurgency that fights with whatever it can scavenge, print or steal. Cheap fast units, hacked enemy machines, decoys, tunnels and stealth. It has no aircraft and no power grid, and it rebuilds from wreckage: its buildings leave holes that grow back, and every wreck on the field is Scrap: Tinkers strip it and the scrap buys kits that refit a unit where it stands.

## Units

| | Unit | Role | Cost |
|---|---|---|---|
| <img src="fray/icon/tinker.webp" width="64"> | [Tinker](#tinker) | Builder and supply gatherer | $150 |
| <img src="fray/icon/partisan.webp" width="64"> | [Partisan](#partisan) | Cheap rifle infantry | [Partisan](#partisan) | Cheap rifle infantry | 30 |
| <img src="fray/icon/barb.webp" width="64"> | [Barb](#barb) | Anti-vehicle rocket infantry |  |60 |
| <img src="fray/icon/tick.webp" width="64"> | [Tick](#tick) | Latch-on bomb drone | $400 |
| <img src="fray/icon/rabble.webp" width="64"> | [Rabble](#rabble) | Mob of armed civilians | [Rabble](#rabble) | Mob of armed civilians | ,380 |
| <img src="fray/icon/jack.webp" width="64"> | [Jack](#jack) | Vehicle thief | $450 |
| <img src="fray/icon/nomad.webp" width="64"> | [Nomad](#nomad) | Hero raider (one at a time) | [Nomad](#nomad) | Hero raider (one at a time) | ,955 |
| <img src="fray/icon/glitch.webp" width="64"> | [Glitch](#glitch) | Saboteur | $650 |
| <img src="fray/icon/rattler.webp" width="64"> | [Rattler](#rattler) | Fast raider | $475 |
| <img src="fray/icon/bandit.webp" width="64"> | [Bandit](#bandit) | Armed pickup | $405 |
| <img src="fray/icon/snoop.webp" width="64"> | [Snoop](#snoop) | Scout and detector | $400 |
| <img src="fray/icon/hail.webp" width="64"> | [Hail](#hail) | Anti-air and anti-infantry gun truck | $920 |
| <img src="fray/icon/mire.webp" width="64"> | [Mire](#mire) | Corrosive sprayer | $525 |
| <img src="fray/icon/skitter.webp" width="64"> | [Skitter](#skitter) | Fast rocket raider | $575 |
| <img src="fray/icon/magpie.webp" width="64"> | [Magpie](#magpie) | Scrap battle tank | $880 |
| <img src="fray/icon/trojan.webp" width="64"> | [Trojan](#trojan) | Driverless truck bomb | $855 |
| <img src="fray/icon/sling.webp" width="64"> | [Sling](#sling) | Missile artillery | $1,050 |
| <img src="fray/icon/razor.webp" width="64"> | [Razor](#razor) | Fast assault bike | $325 |
| <img src="fray/icon/ark.webp" width="64"> | [Ark](#ark) | Armoured troop bus | $850 |

## Infantry

### Tinker

<img src="fray/art/tinker.webp" width="320" alt="Tinker concept render"> <img src="fray/turnaround/tinker.webp" width="320" alt="Tinker turnaround sheet">

**Built at:** Hideout, Cache · **Cost:** $150

**Builder and supply gatherer.** Scavenger who builds every Fray structure by hand and carries supplies back to the Cache. Can switch to building holographic decoys.

**Abilities**

- Builds and repairs structures
- Gathers supplies on foot
- Scrap: takes scrap from the wrecks of destroyed vehicles and structures, 20 a second
- Wreck walls (Defensive mode): drags a wreck behind it at 70% speed and sets it down as a wall
- Decoy mode: builds cheap holographic decoy buildings

**Strong against:** None (unarmed) · **Weak against:** Everything · **Countered by:** Any combat unit

**Look:** Wiry scavenger in layered desert work clothes and a scarf mask, goggles with a green lens, a big backpack frame loaded with scrap and a cutting torch, tool belt, orange team-colour cloth wrapped on the arm.

### Partisan

<img src="fray/art/partisan.webp" width="320" alt="Partisan concept render"> <img src="fray/turnaround/partisan.webp" width="320" alt="Partisan turnaround sheet">

**Built at:** Camp · **Cost:** $130

**Cheap rifle infantry.** The cheapest soldier in the game. Fast to train, good in buildings, and with upgrades can lay booby traps and seize buildings.

**Abilities**

- Garrisons buildings
- In a building: survives its fall and is put out at its edge
- Rigged Doors (upgrade): rigs a building to explode
- Seize (upgrade): captures buildings
- Adaptive Tarps (upgrade): stealthed while still

**Strong against:** Infantry · **Weak against:** Vehicles, flame, area damage · **Countered by:** Brand, Thresher, Conductor

**Look:** Fighter in mismatched scavenged gear: a printed polymer chest plate over a hooded jacket, scarf mask, cheap optic on a battered rifle with a taped grip, salvaged ceramic knee pads, orange team-colour headband.

### Barb

<img src="fray/art/barb.webp" width="320" alt="Barb concept render"> <img src="fray/turnaround/barb.webp" width="320" alt="Barb turnaround sheet">

**Built at:** Camp · **Cost:** $260

**Anti-vehicle rocket infantry.** Carries a printed rocket launcher that hits vehicles and aircraft. Cheap, fragile and dangerous in a group.

**Abilities**

- Rockets against vehicles and aircraft

**Strong against:** Vehicles, helicopters · **Weak against:** Infantry · **Countered by:** Wardens, Levies

**Look:** Fighter in a hooded jacket and scarf mask with a bulky grey 3D-printed rocket launcher on the shoulder, spare rockets in a cloth sling, salvaged armour plates strapped on, orange team-colour sash.

### Rabble

<img src="fray/art/rabble.webp" width="320" alt="Rabble concept render"> <img src="fray/turnaround/rabble.webp" width="320" alt="Rabble turnaround sheet">

**Built at:** Camp · **Cost:** $1,380

**Mob of armed civilians.** A crowd of ten that moves as one unit, throwing rocks and firebombs. Lost members are replaced over time; Arm the Rabble gives them guns.

**Abilities**

- Ten members, replaced over time
- Firebombs and thrown debris
- Arm the Rabble (upgrade): members carry rifles

**Strong against:** Infantry, structures up close · **Weak against:** Flame, area damage · **Countered by:** Brand, Ember, Hush

**Look:** A tight crowd of six to ten angry civilians in scarves, hoodies and mismatched clothes, some holding improvised firebombs with lit wicks, some with pipes and placards without words, one with an old rifle, dust kicked up around them.

### Jack

<img src="fray/art/jack.webp" width="320" alt="Jack concept render"> <img src="fray/turnaround/jack.webp" width="320" alt="Jack turnaround sheet">

**Built at:** Camp · **Cost:** $450

**Vehicle thief.** Hacker who sneaks up to an enemy machine, jacks into its control port and drives it away. Stealthed while not moving.

**Abilities**

- Override: takes an enemy machine within 200 for 30 seconds and fires on its owner; reload 45 s (machines: Null Directive units, Argent's Kite and Shrike, Fray's Tick and Trojan)
- Stealthed while still

**Strong against:** Unmanned vehicles · **Weak against:** Infantry, detection · **Countered by:** Escort infantry, detectors

**Look:** Lean figure in a dark hooded jacket and a respirator with green-lit goggles, a wrist-mounted hacking rig trailing a cable with a plug-in spike, crouched ready to sprint, orange team-colour patch.

### Nomad

<img src="fray/art/nomad.webp" width="320" alt="Nomad concept render"> <img src="fray/turnaround/nomad.webp" width="320" alt="Nomad turnaround sheet">

**Built at:** Camp · **Cost:** $1,300

**Hero raider (one at a time).** Legendary raider with a rickety rocket pack bolted to his back. He launches to any point on the map and drops in, then fights on the ground with a carbine that hits ground and air. Stealthed while still.

**Abilities**

- Jet Pack: launches to any point on the map and drops in; anti-air can hit him in flight
- Resurrect: a ground-vehicle wreck within 100 is rebuilt as a Fray vehicle at half health after a 5 second channel; junk (80% weapon damage); reload 60 s
- Fires at ground and air
- Stealthed while still
- Limit one per player

**Strong against:** Infantry, vehicles, aircraft, deep raids · **Weak against:** Detection, area damage · **Countered by:** Detectors with fast units

**Look:** Tall raider in a long sand-coloured ghillie cloak of fabric strips, wrapped face and dark goggles, a scavenged carbine with a mismatched barrel shroud, and a rickety rocket pack of scrap tanks and taped nozzles on his back, bandolier, orange team-colour strip on the cloak.

### Glitch

<img src="fray/art/glitch.webp" width="320" alt="Glitch concept render"> <img src="fray/turnaround/glitch.webp" width="320" alt="Glitch turnaround sheet">

**Built at:** Camp · **Cost:** $650

**Saboteur.** Infiltrator who slips into enemy buildings to cut their power for a time or drain money from their supply buildings.

**Abilities**

- Stealthed
- Sabotage: shuts down a building for a time
- Drains money from supply buildings

**Strong against:** Structures, economy · **Weak against:** Detection, any fire · **Countered by:** Detectors

**Look:** Slim infiltrator in a close-fitting dark suit with patchwork armour, a hood and a mask with a flickering green visor, a satchel of wires and a handheld cutter, crouched sneaking pose.

## Vehicles

### Tick

<img src="fray/art/tick.webp" width="320" alt="Tick concept render"> <img src="fray/turnaround/tick.webp" width="320" alt="Tick turnaround sheet">

**Built at:** Camp · **Cost:** $400

**Latch-on bomb drone.** A cheap four-legged bomb robot that scuttles onto an enemy vehicle and clamps on. Fray's answer to tanks it cannot otherwise crack.

**Abilities**

- Latch: clamps onto an enemy ground vehicle, which is disabled while the Tick holds; Detonate blows it, or it blows by itself after 15 seconds or when the vehicle dies
- Can climb into transports
- Very fast, very fragile

**Strong against:** Vehicles · **Weak against:** Any fire before it arrives · **Countered by:** Point-defence, rotary guns

**Look:** Small four-legged crawler robot the size of a dog, scuttling pose, a bundle of explosive canisters bolted on its back with exposed wiring, a single red sensor eye, scavenged parts and a printed grey chassis, orange team-colour tape.

### Rattler

<img src="fray/art/rattler.webp" width="320" alt="Rattler concept render"> <img src="fray/turnaround/rattler.webp" width="320" alt="Rattler turnaround sheet">

**Built at:** Chop Shop · **Cost:** $475

**Fast raider.** Cheap light tank built from scrap, as fast as a Bandit, with a quick-firing gun and thin armour. Best against workers and light vehicles; a main battle tank outlasts it. A scrap kit refits it in the field.

**Abilities**

- Scrap refits: flak pod and weld rig, fitted where it stands beside a Chop Shop, War Rig or Tinker, bought with scrap

**Strong against:** Light vehicles, infantry · **Weak against:** Main battle tanks · **Countered by:** Sabre, Ram

**Look:** Small, light, low two-crew tank about half the size of a main battle tank, fast tracked chassis welded from mismatched scrap plates, a small turret with one short thin cannon, sandbags and a spare wheel strapped on, a rolled tarp on the back, sun-bleached sand and rust paint, orange team-colour spray paint.

### Bandit

<img src="fray/art/bandit.webp" width="320" alt="Bandit concept render"> <img src="fray/turnaround/bandit.webp" width="320" alt="Bandit turnaround sheet">

**Built at:** Chop Shop · **Cost:** $405

**Unarmed pickup.** Fast pickup truck with no gun. It carries two infantry and gets better as it gains experience.

**Abilities**

- No weapon
- Carries 2 infantry
- Bandit Training promotion: starts veteran
- Tow: drags any wreck behind it at 70% speed (90% with Tow Winch); set down within 80 of the Chop Shop, the wreck is broken up for 1.5 times its scrap, plus money. It also tows an own vehicle that is disabled and sets it down anywhere (the disable runs on, nothing is repaired)

**Strong against:** Nothing (it ferries infantry) · **Weak against:** Any fire · **Countered by:** Anything armed

**Look:** Battered pickup truck with welded armour plates over the windows, an empty bed with a pintle mount where a gun used to be, roll cage, spare fuel cans, sand and rust paint, orange team-colour stripe sprayed on the door.

### Snoop

<img src="fray/art/snoop.webp" width="320" alt="Snoop concept render"> <img src="fray/turnaround/snoop.webp" width="320" alt="Snoop turnaround sheet">

**Built at:** Chop Shop · **Cost:** $400

**Scout and detector.** Van full of stolen sensors. Can scan an area for stealthed units.

**Abilities**

- Scan: reveals an area and stealthed units

**Strong against:** Stealth units, scouting · **Weak against:** Everything; unarmed · **Countered by:** Any combat unit

**Look:** Boxy delivery van with a jury-rigged rotating radar dish and a cluster of mismatched antennas on the roof, cables taped along the side, sand and rust paint, orange team-colour door panel.

### Hail

<img src="fray/art/hail.webp" width="320" alt="Hail concept render"> <img src="fray/turnaround/hail.webp" width="320" alt="Hail turnaround sheet">

**Built at:** Chop Shop · **Cost:** $920

**Anti-air and anti-infantry gun truck.** Four autocannons on a flatbed. Shreds aircraft and infantry; scrap kits refit it in the field.

**Abilities**

- Hits ground and air
- Scrap refits: flak pod and weld rig, fitted where it stands beside a Chop Shop, War Rig or Tinker, bought with scrap

**Strong against:** Aircraft, infantry · **Weak against:** Tanks · **Countered by:** Tanks

**Look:** Flatbed truck carrying a turret with four long autocannon barrels in a square, ammunition boxes, armour plates on the cab, sand and rust paint, orange team-colour mark.

### Mire

<img src="fray/art/mire.webp" width="320" alt="Mire concept render"> <img src="fray/turnaround/mire.webp" width="320" alt="Mire turnaround sheet">

**Built at:** Chop Shop · **Cost:** $525

**Corrosive sprayer.** Sprays a corrosive nanite fog that poisons infantry and slowly eats vehicles, machines and buildings.

**Abilities**

- Corrosive spray poisons infantry and slowly corrodes vehicles, machines and buildings through their armour (it cannot hit aircraft in the air)
- Blight Strain B upgrade

**Strong against:** Infantry, machine infantry · **Weak against:** Tanks, aircraft · **Countered by:** Tanks

**Look:** Farm tractor converted into a sprayer, with a large green-glowing chemical tank on the back, spray booms with nozzles on both sides, hoses, hazard drums, rust and sand paint, orange team-colour cloth on the cab.

### Skitter

<img src="fray/art/skitter.webp" width="320" alt="Skitter concept render"> <img src="fray/turnaround/skitter.webp" width="320" alt="Skitter turnaround sheet">

**Built at:** Chop Shop · **Cost:** $575

**Fast rocket raider.** Very fast buggy that fires a long rocket salvo, then runs. Deadly against slow targets that cannot catch it.

**Abilities**

- Long-range rocket salvo
- Very fast

**Strong against:** Vehicles, structures · **Weak against:** Anything that catches it · **Countered by:** Fast units, aircraft

**Look:** Light dune buggy with a big rear rack of rocket tubes angled up, roll cage, large off-road tyres, exposed engine, sand and rust paint, orange team-colour stripe.

### Magpie

<img src="fray/art/magpie.webp" width="320" alt="Magpie concept render"> <img src="fray/turnaround/magpie.webp" width="320" alt="Magpie turnaround sheet">

**Built at:** Chop Shop · **Cost:** $880 · **Needs promotion:** Rank 1

**Scrap battle tank.** Fray's brawler: dearer and tougher than the Rattler, no faster than it was. It can eat a wreck to mend itself, and is refitted in the field with scrap kits.

**Abilities**

- Eat Wreck: ordered onto a wreck, drives up, works for 3 seconds, and the wreck is gone and it regains half of its full health; the wreck's scrap is lost; another order cancels it; not at full health; reload 5 s
- Scrap refits: plow and weld rig, fitted where it stands beside a Chop Shop, War Rig or Tinker, bought with scrap

**Strong against:** Vehicles · **Weak against:** Aircraft, focused anti-tank · **Countered by:** Gunships, Lancers

**Look:** Medium tank built from mismatched armour plates in different colours, a turret with a main gun and a welded-on secondary barrel, chains and salvage hanging off, sand and rust paint, orange team-colour spray marks.

### Trojan

<img src="fray/art/trojan.webp" width="320" alt="Trojan concept render"> <img src="fray/turnaround/trojan.webp" width="320" alt="Trojan turnaround sheet">

**Built at:** Chop Shop · **Cost:** $855

**Driverless truck bomb.** Cargo truck packed with explosives that drives straight into a base. When it goes off, on command or when destroyed, every object within 120 is disabled for 8 seconds, its own side included.

**Abilities**

- Detonates on command or when destroyed
- Pulse: disables everything within 120 for 8 seconds, friend and foe

**Strong against:** Groups, defences · **Weak against:** Any fire · **Countered by:** Perimeter defence

**Look:** Box cargo truck with a canvas-covered load bulging with explosive drums and visible wiring under the tarp, an empty cab with the wheel lashed in place, sand and rust paint, orange team-colour cloth.

### Sling

<img src="fray/art/sling.webp" width="320" alt="Sling concept render"> <img src="fray/turnaround/sling.webp" width="320" alt="Sling turnaround sheet">

**Built at:** Chop Shop · **Cost:** $1,050 · **Needs promotion:** Rank 1

**Missile artillery.** Truck that lofts a big high-explosive missile across the map.

**Abilities**

- Long-range missile: free against anything. At a structure, with 40 scrap in hand, it fires a bunker-buster instead that takes the 40 and does 2.5 times the damage in a smaller blast; with less it fires the free shell

**Strong against:** Structures, groups · **Weak against:** Close combat, interceptors · **Countered by:** Raiders, aircraft

**Look:** Long truck with a single large missile raised on an erector arm, stabiliser legs down, makeshift armour on the cab, sand and rust paint, orange team-colour band on the missile.

### Razor

<img src="fray/art/razor.webp" width="320" alt="Razor concept render"> <img src="fray/turnaround/razor.webp" width="320" alt="Razor turnaround sheet">

**Built at:** Chop Shop · **Cost:** $325

**Fast assault bike.** Fast electric dirt bike. It carries a Tick and throws it at an enemy vehicle.

**Abilities**

- Very fast
- Rider swap: takes the weapon of whichever infantry rides it
- Launch: the Razor throws the Tick it carries up to 250 away; the Tick clamps onto an enemy ground vehicle within 25 of where it lands, or lands free

**Strong against:** Raiding, scouting · **Weak against:** Everything in a straight fight · **Countered by:** Any defence

**Look:** Rugged electric dirt bike with knobbly tyres and armour plates, a rider in a scarf mask and goggles leaning forward with a rifle slung, battery pack glowing green, sand and rust paint, orange team-colour stripe.

### Ark

<img src="fray/art/ark.webp" width="320" alt="Ark concept render"> <img src="fray/turnaround/ark.webp" width="320" alt="Ark turnaround sheet">

**Built at:** Chop Shop · **Cost:** $850

**Armoured troop bus.** Armoured bus that carries eight infantry who fire out of it.

**Abilities**

- Carries 8 infantry who fire from inside
- Riders are thrown clear when it is destroyed
- Unpacks into a Camp at the place it stands (6 seconds; Quick Hitch halves it); the Camp packs back into an Ark

**Strong against:** Delivering infantry · **Weak against:** Tanks · **Countered by:** Tanks, artillery

**Look:** Old city bus covered in welded armour plates and cage armour, slit windows, gun ports along the sides, a roof rack with sandbags, sand and rust paint, orange team-colour sprayed stripe.

## Aircraft

## Structures

### Hideout

<img src="fray/art/hideout.webp" width="320" alt="Hideout concept render"> <img src="fray/turnaround/hideout.webp" width="320" alt="Hideout turnaround sheet">


**Headquarters.** Builds Tinkers and launches most special powers. Packs into a Caravan to move house.

- Builds Tinker
- Provides radar
- Hosts special powers
- Regrows from its hole
- Packs into a Caravan (6 seconds; Quick Hitch halves it) and the Caravan unpacks back into a Hideout at the place it stops. While packed there is no radar and no power can be launched, the hackers are put out, a Tap inside is let out alive, production is refunded and every power keeps the time it had left. Base Stealth comes back on unpack

**Look:** Fortified compound built into a ruined concrete building, sandbagged walls, tarps and camouflage netting, a scavenged satellite dish and radio antennas, orange team-colour banners.

### Cache

<img src="fray/art/cache.webp" width="320" alt="Cache concept render"> <img src="fray/turnaround/cache.webp" width="320" alt="Cache turnaround sheet">


**Economy.** Supply drop-off and Tinker production.

- Builds Tinker
- Supply drop-off
- Packs into a Caravan (6 seconds; Quick Hitch halves it) and the Caravan unpacks back into a Cache at the place it stops

**Look:** Sandbagged supply dump under a tarp canopy, stacks of crates and fuel drums, a small crane, camouflage netting.

### Snare Post

<img src="fray/art/tripwire.webp" width="320" alt="Snare Post concept render"> <img src="fray/turnaround/tripwire.webp" width="320" alt="Snare Post turnaround sheet">


**Hidden snare.** Half-buried post that catches passing vehicles in a tether. It has no explosive: it pins the nearest enemy ground vehicle for a few seconds and does no damage.

- Stealthed
- Snare: every half second it pins the nearest enemy ground vehicle within 120 for 5 seconds, no damage; reload 15 seconds after a pin

**Look:** Half-buried explosive charge on a small foundation pad, wires running to a sensor stake, partly covered by sand and a scrap of tarp, a faint red light.

### Camp

<img src="fray/art/camp.webp" width="320" alt="Camp concept render"> <img src="fray/turnaround/camp.webp" width="320" alt="Camp turnaround sheet">


**Infantry production.** Trains Fray infantry and Ticks.

- Trains infantry and Ticks
- Rigged Doors and Seize upgrades
- Packs into an Ark (6 seconds; Quick Hitch halves it) when it was made by an Ark's unpack; a Camp built in the base does not pack

**Look:** Ruined two-storey concrete building patched with scrap metal, a tarp awning over a training yard, sandbags, a painted target, orange team-colour flag.

### Workshop

<img src="fray/art/compound.webp" width="320" alt="Workshop concept render"> <img src="fray/turnaround/compound.webp" width="320" alt="Workshop turnaround sheet">


**Research.** Fortified workshop that researches Fray's best upgrades. It holds no garrison.

- Fortified Structures, Hard Cover, Arm the Rabble, Adaptive Tarps, Corrosive Shells, Blight Strain B, Quick Hitch upgrades (Quick Hitch: packing and unpacking take half the time for a Cache, a Hideout, a Caravan, an Ark and a Camp)

**Look:** Walled compound with a domed central building in faded ornate stone, scrap-metal reinforcements, firing slits, banners, sandbags and cables.

### Flak Nest

<img src="fray/art/flak-nest.webp" width="320" alt="Flak Nest concept render"> <img src="fray/turnaround/flak-nest.webp" width="320" alt="Flak Nest turnaround sheet">


**Anti-air defence.** Automated rocket turret in a sandbagged nest; no soldiers inside.

- Automated turret firing rockets at air and ground

**Look:** Circular sandbagged nest with three rocket soldiers aiming launchers at the sky, camouflage netting on poles, ammunition crates.

### Warren

<img src="fray/art/warren.webp" width="320" alt="Warren concept render"> <img src="fray/turnaround/warren.webp" width="320" alt="Warren turnaround sheet">


**Tunnel network.** Tunnel entrance linked to every other Warren; units inside are safe and can pop out at any entrance.

- Linked tunnels hold 10 units
- Defensive gun
- Heals units inside

**Look:** Reinforced tunnel entrance dug into a mound of earth and rubble, a steel hatch frame, a small machine gun on top, sandbags and camouflage netting.

### Hailstorm

<img src="fray/art/hailstorm.webp" width="320" alt="Hailstorm concept render"> <img src="fray/turnaround/hailstorm.webp" width="320" alt="Hailstorm turnaround sheet">


**Superweapon.** Launches a virus canister that crashes enemy machines in an area.

- Contagion: a computer virus that crashes enemy machines in an area and jumps between them

**Look:** Open launch pit with a rack of nine missiles raised on rails, green-glowing warheads, rusty gantries, camouflage netting pulled back, sandbags.

### Chop Shop

<img src="fray/art/chop-shop.webp" width="320" alt="Chop Shop concept render"> <img src="fray/turnaround/chop-shop.webp" width="320" alt="Chop Shop turnaround sheet">


**Vehicle production.** Workshop that welds Fray vehicles together from scrap, and sells the side's spare scrap for money.

- Builds vehicles
- Sell Scrap (toggle, off at the start): sells 10 scrap a second above a reserve of 300 for 0.3 money each

**Look:** Open-sided scrapyard workshop under a corrugated roof, a half-built vehicle on blocks, welding sparks, piles of scrap and tyres, a crane hook.

## Supporting objects

Spawned by upgrades, powers or other units rather than built from a button. They still need models.

| | Object | From | Role |
|---|---|---|---|
| <img src="fray/art/fray-hole.webp" width="96"> | **Rebuild Hole** | Any destroyed Fray building | Regrows the building unless destroyed |
| <img src="fray/art/tank-trap.webp" width="96"> | **Tank Trap** | Tinker | Stops vehicles; infantry walk through |

## Decoys

Tinkers in decoy mode build holographic decoys of the Hideout, Camp, Cache and Chop Shop for a quarter of the price. Each decoy uses its real building's art with a holographic shimmer, and can be upgraded into the real building.

## Upgrades

| Upgrade | Researched at | Effect |
|---|---|---|
| **Base Stealth** | Hideout | Enemies see the ground round it as a blur and cannot target what is inside until one of their units comes near. Lost with the building |
| **Decoy Mode** | Tinker | Toggles between real and decoy buildings |
| **Make Real** | Each decoy | Turns a decoy into the real building |
| **Rigged Doors** | Camp | Partisans rig buildings to explode |
| **Seize** | Camp | Partisans capture buildings |
| **Fortified Structures** | Workshop | More structure armour |
| **Hard Cover** | Workshop | Fray soldiers inside a building are not killed by garrison-clearing attacks (a rail shot, flame) |
| **Tow Winch** | Workshop | The Bandit tows at 90% speed instead of 70% |
| **Arm the Rabble** | Workshop | Rabble members carry rifles |
| **Adaptive Tarps** | Workshop | Partisans stealthed while still |
| **Corrosive Shells** | Workshop | Vehicle shells leave corrosive ground |
| **Blight Strain B** | Workshop | Stronger corrosive weapons |
| **Scrap Shrouds** | Flak Nest, Warren | Stealthed defences |
| **AP Rounds** | Retired (scrap kits replace it) | More bullet damage |
| **AP Rockets** | Retired (scrap kits replace it) | More rocket damage |
| **Field Welds** | Retired (scrap kits replace it) | Vehicles slowly repair themselves |
| **Skitter Ammo** | Retired (scrap kits replace it) | More rockets per Skitter salvo |
| **Snoop Scan** | Retired (scrap kits replace it) | Snoop can scan |
| **Runner Boots** | Retired (scrap kits replace it) | Faster Tinkers |
| **Flak Pod** | Scrap | Refit beside a Chop Shop, War Rig or Tinker: a Rattler or a War Rig gets an anti-air gun beside its cannon; a Hail keeps its flak gun |
| **Plow** | Scrap | Refit beside a Chop Shop, War Rig or Tinker: a Magpie or a War Rig takes 40 percent less damage from shooters in its front arc |
| **Weld Rig** | Scrap | Refit beside a Chop Shop, War Rig or Tinker: the unit repairs itself, and the vehicles within 90 of it, 5 health a second |

## Special powers

| Power | Effect |
|---|---|
| **Uprising** | Partisans spring out of the ground at a chosen spot (levels 1–3) |
| **Patch Job** | Repairs vehicles in an area (levels 1–3) |
| **Blight Bomb** | Drops a corrosive bomb on an area |
| **Contagion** | A computer virus that crashes enemy machines in an area and jumps between them: an infected vehicle, drone or robot shuts down for 3 seconds and takes 20 damage a second for 12 seconds, and passes it to up to 2 more machines within 80 each second, 4 jumps at most. Soldiers, structures and your own machines are untouched; a Faraday field stops the shutdown but not the damage. Fired from the Hailstorm |
| **Scan** | Snoop reveals an area |
| **Breakout** | Opens a Warren exit anywhere on the map |
| **Signal Scramble** | Makes everything in an area stealthed |
| **Bounty** | Earn money for every enemy unit killed (levels 1–3) |

## General promotions

- **Rank 1:** Sling, Magpie, Bandit Training
- **Rank 3:** Uprising 1–3, Bounty 1–3, Patch Job 1–3
- **Rank 8:** Blight Bomb, Breakout, Signal Scramble

## Not yet designed

Wrecks and damaged states, and the unit asset contract for real models. (Voice and sound direction is done: see [audio.md](audio.md).)

## Wire concepts (graphics lane, 2026-10-27)

**solar.io picked option B (2026-10-27).** It is promoted to `art/wire.webp` for the model build, which waits for the infantry recipe pilot.

*Options for solar.io's pick; nothing is modelled yet.* The Wire (hacker, Camp, $300, `fray.json`) has no art. Look direction from the Design session: a non-combat tech specialist who walks into the Hideout to add time to a hack, so it reads as a hacker, never a soldier (no rifle), in Fray's scavenged gear.

| Options | Recommended, and why |
|---|---|
| <img src="fray/art/wire-a.webp" width="200"> <img src="fray/art/wire-b.webp" width="200"> | **B.** The dented dish and the car battery on the pack frame give a silhouette no other Fray infantry has, readable from above, and B keeps clear of the Jack (Fray's vehicle thief: hooded, hunched, glowing green eye-pieces), which A comes close to with its hunch and green goggles. The crouch is only the concept's pose: the 3D step works from an A-pose render made from the chosen concept (`unit-pilots.md`). A is the fallback if the dish proves too fiddly to model. |

Made as every Fray render (README, "How the realistic renders are made"): Nano Banana 2.1 Advanced on Wiro at 2K, the Fray system instructions, the Magpie render as reference, stored at 1024 px in `fray/art/wire-<option>.webp`. The exact prompts are in `fray/concept-prompts.json`, the hosted URLs in `fray/concept-urls.txt`. Once solar.io picks, copy the option to `art/wire.webp` and append `wire <url>` to `concept-urls.txt` (`build_units.py` takes the last line for a slug).


## Modes

Chosen in the lobby and hidden from opponents (docs/plans/2050-originality.md §15).

- **Defensive:** Wreck walls: Tinkers drag wrecks into lines that block vehicles and give infantry cover.
- **Aggressive:** the War Rig can be built; it carries a scrap cannon, collects scrap from the wrecks it drives past and fits kits in the field.

### War Rig

**Built at:** Chop Shop · **Cost:** $1,400 · **Needs:** Aggressive mode

**Aggressive mode: rolling scrapyard.** Scavenged heavy truck with a crane and a scrap bed: it carries a squad, patches up the vehicles around it with whatever it has on board, and carries a scrap cannon. It collects scrap from every wreck it drives past, and kits can be fitted beside it in the field. Only an Aggressive commander can build it.

**Abilities**

- Only Aggressive commanders can build it
- Carries 5 infantry
- Repairs nearby vehicles and infantry
- Scrap sweep (Aggressive mode): takes scrap from every wreck it drives past, moving or still
- Scrap cannon: a heavy gun that kills as it drives
- Scrap refits: plow and flak pod, fitted where it stands beside a Chop Shop, another War Rig or a Tinker, bought with scrap

**Strong against:** Long raids (keeps vehicles alive) · **Weak against:** Tanks, anti-vehicle infantry · **Countered by:** Anti-vehicle fire

**Look:** Big rusted flatbed truck with welded armour plates, a small crane over a bed of scrap and spare parts, bolted-on cab cage, orange team-colour cloth and paint.

## War Rig concepts (graphics lane, 2026-10-27)

*Options for solar.io's pick; nothing is modelled yet.* The War Rig (Aggressive mode, Chop Shop, $1,400, `fray.json`) has no art. Look line from the Design session: a big rusted flatbed truck with welded armour plates, a small crane over a bed of scrap and spare parts, and a bolted-on cab cage. As the one vehicle only an Aggressive commander can build, it should stand out from the Chop Shop's regular vehicles at game size.

| Options | Recommended, and why |
|---|---|
| <img src="fray/art/war-rig-a.webp" width="200"> <img src="fray/art/war-rig-b.webp" width="200"> | **A.** The long engine bonnet and the welded ram plough give it a nose no other Fray vehicle has, and the crane's jib and hook rise clear over the scrap heap. The Hail, the Sling and the Trojan share one cab-over truck, so B (also cab-over, though taller and on eight wheels) reads as a bigger one of those rather than something new. Cut out and scaled beside the Magpie and the Hail at the default camera and the proposed size (below), A is the longest of the three and the only one with a crane. B's crew box (gun slits, side hatches) and scrap electromagnet are good details the 3D step could borrow if the squad it carries should show; A shows no seats, like the Bandit, which also carries five. A follows the Look line; B is the fallback. |

Made as every Fray render (README, "How the realistic renders are made"): Nano Banana 2.1 Advanced on Wiro at 2K, the Fray system instructions, the Magpie render as reference, stored at 1024 px in `fray/art/war-rig-<option>.webp`. The exact prompts are in `fray/concept-prompts.json`, the hosted URLs in `fray/concept-urls.txt`. It replaces no Zero Hour unit, so the 3D step needs a size: about 60 x 20 world units is proposed (longer than the Sling, 55 x 16). Once solar.io picks, copy the option to `art/war-rig.webp` and append `war-rig <url>` to `concept-urls.txt` (`build_units.py` takes the last line for a slug).

### War Rig: 3D model (2026-10-27)

Built from concept A (`art/war-rig.webp`) through the standard recipe: Tripo multiview and model, parts approved by eye (six `TIRE_*` wheels, hull as one piece; the crane jib is static), front already on +X, LOD0 and LOD1 baked, team mask on the orange paint strips on the bonnet and cage. Hull and wheels 150k / 80k triangles. The model is 13.3 m long, 5.4 m wide and 7.2 m tall: about 60 x 25 world units and 32 high. The archetype footprint that fits it is about 40 x 16.

## Caravan, Ghost, Heap, Mirage, Gnat and Buzzard concepts (2026-12-21)

*All six have their own models: see [Caravan, Ghost, Heap and Mirage](#caravan-ghost-heap-and-mirage-3d-models-2026-12-21) and [Gnat and Buzzard](#gnat-and-buzzard-3d-models-2026-12-22).*

| Unit | Picture | What it shows | What the model needs |
|---|---|---|---|
| **Caravan** | <img src="fray/art/caravan.webp" width="150"> | The Ark's armoured bus with a tarp roof, crates, fuel drums and a small mast lashed on: a Hideout or Cache on the move. The high load tells it from the Ark. | Six `TIRE_*` wheels, everything else one hull. Unarmed. Unpacking swaps it for the building, so it needs no unpacked state. |
| **Ghost** | <img src="fray/art/ghost.webp" width="150"> | Small scrap buggy, an open tube frame under a tarp, with a dummy gun made of a pipe and an oil drum. | Four `TIRE_*` wheels. No muzzle: the gun never fires. Its owner sees it as a hologram and the enemy sees it solid, so it needs a full texture; the renderer makes the hologram. |
| **Heap** | <img src="fray/art/heap.webp" width="150"> | Heavy tank welded from odd plates, with car doors for skirts, a squat turret with a very fat short cannon, and a bulldozer scoop. | `TURRET`, `BARREL` with `MUZZLE01`, `TREADSL` and `TREADSR`. The scoop is static. Bake the chains into the hull. |
| **Mirage** | <img src="fray/art/mirage.webp" width="150"> | Flatbed truck with a tall mast, a drum of green projector lenses and a dish on top, cables running to the cab and a stack of screens on the bed. | Six `TIRE_*` wheels. Unarmed, no turret. The mast and drum can stay static, or the drum can be a part that turns slowly. Make the mesh dish solid; the wire will not survive the mesh step. |
| **Gnat** | <img src="fray/art/gnat.webp" width="150"> | One-seat gyrocopter: a riveted tub with a pilot in goggles, one two-blade rotor, a drum of fuel, a nose gun and orange streamers. | `ROTOR01` overhead, the small pusher propeller as a second spinning part, `MUZZLE01` on the nose gun. Add blades and thin struts as our own geometry if Tripo loses them. The ten Gnats of the Locust Run power (`u2050.LocustGnat`) use the same model. |
| **Buzzard** | <img src="fray/art/buzzard.webp" width="150"> | Fat two-rotor bomber with a van's square nose, twin tail fins, and three folded Ticks on a rack under the belly. | `ROTOR01` and `ROTOR02`, four blades each. The three Ticks as separate nodes, so that each can be hidden when it is dropped and shown again when the rack restocks. Unarmed. Close the truss under the wings if it does not mesh cleanly. |

Made as every Fray render (README, "How the realistic renders are made"): Nano Banana 2.1 Advanced on Wiro at 2K, the Fray system instructions, a finished Fray render as reference (the Buzzard has two, the Magpie and the Tick), stored at 1024 px in `fray/art/<slug>.webp` with icons in `fray/icon512` and `fray/icon`. Prompts are in `fray/concept-prompts.json`, URLs in `fray/concept-urls.txt`; a letter after the slug is a candidate, and the picture that was edited into the picked one is listed with it.

The Snare Post Free is the Snare Post itself: `art/snare-post-free.webp` is a copy of `art/tripwire.webp` under the free post's slug, and the free post already uses the Snare Post's model.

### Caravan, Ghost, Heap and Mirage: 3D models (2026-12-21)

Generated from the concept pictures with Tripo H3.5 (125 credits each: views, model, parts), then built by `build_units.py` like the other Fray vehicles. 150,000 triangles in the close-up and 80,000 at game zoom. Pack `u2050-fray-ext`. Each has a burnt damaged state and a wreck.

| Unit | Model (m) | Drawn length (world units) | `grow` | Moving parts |
|---|---|---|---|---|
| **Caravan** | 8.9 long, 4.1 wide, 5.6 tall | 44, about the Ark's length, and 28 tall with its load | 1.15 | Six `TIRE_*` wheels |
| **Ghost** | 4.6 long, 2.5 wide, 3.3 tall | 32, about the Bandit's length and narrower | 1.4 | Four `TIRE_*` wheels |
| **Heap** | 11.0 long, 7.1 wide, 5.4 tall | 62, against the Magpie's 37 | 1.25 | `TURRET`, `BARREL` with `MUZZLE01`, `TREADSL`, `TREADSR`, two exhausts; the barrel slides back 0.7 m at each shot |
| **Mirage** | 8.0 long, 3.3 wide, 7.2 tall | 39, and 36 tall | 2.2 | Six `TIRE_*` wheels; `DRUM` turns once in 12 s (idle clip) |

- **Mirage size.** The mast makes it tall for its length, and a vehicle is fitted to its box by whichever is tighter. At `grow` 1 the height limit drew the truck half the length of the Bandit.
- **Heap paint.** The generator put navy blue patches on the turret, which read as the wrong team colour on a red tank. `surface.paint.patches` paints that band a warm grey. The rust-red tint the stand-in wore is gone.
- **Heap damaged.** The burnt model has no green glow on its optics.
- **Ghost team colour.** One thin stripe a side. It shows close up and not at game zoom. Its owner sees the green hologram, so only the enemy sees the paint, and to him it should pass for any scrap buggy. A hit makes a Ghost vanish, so its damaged and wreck models are not seen in play.

### Gnat and Buzzard: 3D models (2026-12-22)

Generated from the concept pictures with Tripo H3.5 (125 credits each: views, model, parts), then built by `build_units.py`. Pack `u2050-fray-ext`. Each has a burnt damaged state and a wreck with the rotors and tail pieces lying beside it.

| Unit | Model (m) | Drawn (world units) | `grow` | Moving parts |
|---|---|---|---|---|
| **Gnat** | 5.0 long, 1.6 wide, 2.8 tall | 37 long, 21 tall | none | `ROTOR01` overhead (about 2 turns a second) and `ROTOR02`, the pusher (about 4), both in the idle clip; `BARREL` with `MUZZLE01` on the nose gun |
| **Buzzard** | 12.3 long, 14.0 across the rotors, 6.9 tall | 60 long, 68 across, 33 tall | 1.7 | `ROTOR01` and `ROTOR02` in the idle clip; `TICK1` to `TICK3` on the belly rack |

- **Gnat weight.** 82,000 triangles in the close-up and 33,000 at game zoom, well under the other vehicles, because the Locust Run puts ten in the air at once.
- **Locust Run.** The ten `u2050.LocustGnat` wear the Gnat's model (`art` of the `locustRun` helper in `tools/content/archetypes/abilities.json`). Their collision box is smaller than the Gnat's, so `grow` 1.4 brings them back to the Gnat's size on screen.
- **Buzzard rack.** The three Ticks on the rack show together while the craft carries any (`partsWhen`, the `loaded` condition) and go when the last one has dropped, so the rack does not count down. The real Ticks inside a flying Buzzard are not drawn (`apps/game/src/render/units.ts`); before that they stood inside the hull with a leg through its side.
- **Team colour.** Orange rotor tips, wing bands and fins on the Buzzard; rotor tips, fuel drum band, tail fin and streamers on the Gnat.
