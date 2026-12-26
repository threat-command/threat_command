---
title: Kiln
group: factions
order: 2
generated: from docs/skins/2050/kiln.json and the built rules by `npm run content -- build`; edit the design file or the rules, not this page
---

# Kiln

An industrial bloc that wins by mass. Cheap, heavy, mass-produced machines and weapons that run hot, hitting harder the longer they fire until they burn themselves and the Kiln units beside them, and fire and fusion weapons that deny ground. It loses when its crowds are caught spread out.

## Generals

Before a match you pick a general for Kiln, or stay with Standard. The general decides which units you can build, gives your whole army a lean toward one way of fighting, and has its own set of promotion cards (see Promotions below). Your opponents see which general you picked, and it cannot change during the match. A computer player set to Random draws one of the generals when the game starts and keeps it hidden. [Ranks and powers](help:ranks) explains how you earn promotions.

**Standard**

No general. The plain faction and the best choice for a first game.

**Starts with** the whole roster, and none of the units only a general adds · **Gives up** nothing · **Tilt** none

**Ironclad**

Heat becomes armour. A slow column of hot steel and dug-in guns, with no air force.

**Starts with** no new unit · **Promotion cards add** Crucible (rank 2 card) · **Gives up** Flint, Bison and Airstrip

How it leans:

- Thresher: health +25%
- Ground vehicles: speed -10%
- Thresher: price {{rules:upgrades/u2050.Upgrade_GeneralIronclad/playerEffects/cost/0/percent|change}}
- Hot vehicles take up to 20% less damage, the more the hotter they run

**The Host**

The factory marches with the army. Soldiers come off the line hot, close to the fight.

**Starts with** Forge Crawler · **Promotion cards add** Stoker (rank 2 card) · **Gives up** Anvil and Pyre

How it leans:

- Infantry: health +20%
- Infantry: price {{rules:upgrades/u2050.Upgrade_GeneralHost/playerEffects/cost/0/percent|change}}
- Thresher: price {{rules:upgrades/u2050.Upgrade_GeneralHost/playerEffects/cost/1/percent|change}}
- Infantry: build time {{rules:upgrades/u2050.Upgrade_GeneralHost/playerEffects/buildTime/0/percent|change}}
- Soldiers leave production at 50% of their heat cap
- Levy are built 3 at a time

**Firestorm**

Burn the ground, then fight in it. Kiln's own fire stokes its units instead of hurting them.

**Starts with** no new unit · **Promotion cards add** Cinder (rank 2 card) · **Gives up** Hive and Blockhouse

How it leans:

- Ground vehicles: health -10%
- Flint: price {{rules:upgrades/u2050.Upgrade_GeneralFirestorm/playerEffects/cost/0/percent|change}}
- Heat cap {{rules:upgrades/u2050.Upgrade_GeneralFirestorm/playerEffects/factors/heat.cap|factor}}
- Damage bonus of hot units {{rules:upgrades/u2050.Upgrade_GeneralFirestorm/playerEffects/factors/heat.bonus|factor}}
- Kiln units in Kiln fire gain heat instead of taking damage
- Burning ground lasts {{rules:upgrades/u2050.Upgrade_GeneralFirestorm/playerEffects/factors/fire.duration|factor}}

## Promotions

Each rank from the second to the fifth gives you one promotion point, and a card costs it. At every rank you are offered three cards and keep **one**: the other two are gone for the match, so pick for the army you are building. The cards depend on your general. A card is a power, a unit or a lasting bonus for your whole army. [Ranks and powers](help:ranks) has the rank thresholds and how the cards are picked.

**Standard promotions**

**Rank 2: keep one of three**

- **Coolant Burst**: Kiln units within 150 of a point drop to zero heat. Cooldown 2 minutes.
- **Smoke Line**: Draw a line of smoke up to 600 long and 60 wide: for 25 seconds nothing inside it can be seen or targeted from outside. Cooldown 90 seconds.
- **Hot Start**: The Ram and the Brand leave the plant at half heat.

**Rank 3: keep one of three**

- **Stoke**: Kiln units within 150 of a point jump to just below the heat cap. Cooldown 2 minutes.
- **Conscription**: Two Levy batches at once (four Levies) beside one of your Drill Yards or Hives. Cooldown 2 minutes.
- **Deep Sinks**: Every Kiln unit can run 20% hotter before it overheats.

**Rank 4: keep one of three**

- **Forged Plating**: Vehicles grow heat armour: a vehicle at its heat cap takes 20% less damage, 10% at half heat.
- **Long Barrels**: Every weapon reaches 10% further.
- **Line Speed**: Units take 20% less time to build.

**Rank 5: keep one of three**

- **Firewalkers**: Hot Kiln units no longer burn each other.
- **Blooded Crews**: Every unit you build starts Veteran: 15% more health, 10% faster fire.
- **White Heat**: Hot units hit harder: the heat damage bonus is 15% bigger.

**Ironclad promotions**

**Rank 2: keep one of three**

- **Crucible**: Unlocks the Crucible at the Assembly Plant: a siege tank that digs in to become a long-range gun and vents its heat into its armour while dug in ($1,400).
- **Coolant Burst**: Kiln units within 150 of a point drop to zero heat. Cooldown 2 minutes.
- **Banked Fires**: The Ram and the Brand leave the plant at half heat, so their heat armour works from the first shot.

**Rank 3: keep one of three**

- **Smoke Line**: Draw a line of smoke up to 600 long and 60 wide: for 25 seconds nothing inside it can be seen or targeted from outside. Cooldown 90 seconds.
- **Slag Armour**: Heat armour is half again as strong: a vehicle at its heat cap takes up to 30% less damage instead of 20%.
- **Veteran Crews**: Ground vehicles you build start Veteran: 15% more health, 10% faster fire.

**Rank 4: keep one of three**

- **Stoke**: Kiln units within 150 of a point jump to just below the heat cap. Cooldown 2 minutes.
- **Long Barrels**: Ground vehicle weapons reach 15% further.
- **Cool Running**: Defences and the Crucible take 30% less time to build.

**Rank 5: keep one of three**

- **Unbroken**: For 20 seconds none of your vehicles can drop below 1 health. Cooldown 5 minutes.
- **Iron Column**: Heat armour is stronger again: with Slag Armour a vehicle at its heat cap takes up to 48% less damage instead of 30%.
- **Siege Shells**: The Crucible and the Pyre deal 20% more damage.

**The Host promotions**

**Rank 2: keep one of three**

- **Stoker**: Unlocks the Stoker at the Drill Yard: heavy infantry with a flame lance whose back tank pulls heat off nearby Kiln units ($700).
- **Conscription**: Two Levy batches at once (four Levies) beside one of your Drill Yards or Hives. Cooldown 2 minutes.
- **Smoke Line**: Draw a line of smoke up to 600 long and 60 wide: for 25 seconds nothing inside it can be seen or targeted from outside. Cooldown 90 seconds.

**Rank 3: keep one of three**

- **Coolant Burst**: Kiln units within 150 of a point drop to zero heat. Cooldown 2 minutes.
- **Forward Forges**: Forge Crawlers train infantry in 30% less time.
- **Blooded Levies**: Infantry you build start Veteran: 15% more health, 10% faster fire.

**Rank 4: keep one of three**

- **Stoke**: Kiln units within 150 of a point jump to just below the heat cap. Cooldown 2 minutes.
- **Hot Blood**: Kiln units run 15% hotter before they overheat.
- **Infantry Plate**: Infantry have 15% more health.

**Rank 5: keep one of three**

- **Total Mobilisation**: For 45 seconds every Drill Yard, Hive and Forge Crawler makes free Levies. Cooldown 5 minutes.
- **Crawler Convoy**: Forge Crawlers cost 30% less.
- **White Heat**: Hot units hit harder: the heat damage bonus is 15% bigger.

**Firestorm promotions**

**Rank 2: keep one of three**

- **Cinder**: Unlocks the Cinder at the Airstrip: a bomber that lays a strip of burning ground along a drawn line ($1,500).
- **Stoke**: Kiln units within 150 of a point jump to just below the heat cap. Cooldown 2 minutes.
- **Smoke Line**: Draw a line of smoke up to 600 long and 60 wide: for 25 seconds nothing inside it can be seen or targeted from outside. Cooldown 90 seconds.

**Rank 3: keep one of three**

- **Coolant Burst**: Kiln units within 150 of a point drop to zero heat. Cooldown 2 minutes.
- **Afterburners**: Aircraft rearm 30% faster.
- **Napalm Tanks**: The Brand and the Ember deal 15% more damage.

**Rank 4: keep one of three**

- **Wildfire**: Burning ground spreads 25% wider.
- **Hot Wings**: Aircraft you build start Veteran: 15% more health, 10% faster fire.
- **Deep Sinks**: Every Kiln unit can run 20% hotter before it overheats.

**Rank 5: keep one of three**

- **Firebreak**: Draw a line up to 600 long: a wall of fire along it burns every enemy that crosses it for 30 seconds. Cooldown 5 minutes.
- **White Heat**: Hot units hit harder: the heat damage bonus is 15% bigger.
- **Scorched Earth**: Burning ground lasts 50% longer.

## Units

### Levy {{art:u2050.Levy}}

**Cost** {{rules:objects/u2050.Levy/cost/money|money}} · **Kind** Infantry · **Built at** Drill Yard

Cheap conscript trained in pairs and fielded in crowds. Alone a Levy is weak, and its rifle runs hot: a long fight makes it hit harder, and a crowd that overheats burns itself.

- Trained two at a time
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Crowd: hits 10% harder with 3 other Levies within 60 of it and 25% harder with 6
- Garrisons neutral town buildings
- Hold to claim: stands beside a map structure, neutral or held by an enemy; held for 10 seconds on the cannon and the drone tower (30 on the war factory and the solar tower) with no enemy infantry within 120 it becomes Kiln's until someone retakes it. Enemy infantry nearby pauses it; leaving drains it

**Upgraded by:** Claim Crews ({{rules:upgrades/u2050.Upgrade_ClaimCrews/cost/money|money}}), Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Infantry Plate, Long Barrels

**Changed by general:** The Host

**Strong against:** Infantry, especially in numbers · **Weak against:** Area damage, flame, snipers · **Counter:** Flame, artillery, Needle-type snipers

### Stoker {{art:u2050.Stoker}}

**Cost** {{rules:objects/u2050.Stoker/cost/money|money}} · **Kind** Infantry · **Built at** Drill Yard · **Requires** Forge Works and The Host

*The Host only: unlocked by a rank 2 promotion card.*

Heavy infantryman with a flame lance and a back tank that pulls heat off nearby Kiln units, cooling them, and spends it in its own flame. Stand it among hot Levies and Rams and they run cooler while it runs hotter. Only the Host general fields it.

- Flame lance: burns ground targets out to 90, and infantry take extra flame damage
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Heat tank: once a second takes up to 6 heat off each Kiln unit within 120, cooling them, and adds it to its own heat

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Infantry Plate, Long Barrels

**Strong against:** Infantry, garrisons, keeping a Kiln crowd cool · **Weak against:** Anything that outranges 90, snipers, running hot beside its own crowd · **Counter:** Snipers, vehicles at range, artillery

### Breaker {{art:u2050.Breaker}}

**Cost** {{rules:objects/u2050.Breaker/cost/money|money}} · **Kind** Infantry · **Built at** Drill Yard or Forge Crawler

Fires shaped-charge rockets at vehicles and can run up to plant a thermite charge that burns through any armour.

- Shaped-charge rockets against vehicles and aircraft
- Harpoon: tethers a vehicle within 175 for 8 seconds, so a ground vehicle cannot move and a helicopter is dragged down; the tether breaks if the Breaker is pulled more than 250 away
- Thermite Charge: runs up to an enemy vehicle and plants a charge that, 4 seconds later, deals 600 damage that no armour reduces (an Anvil keeps 410 of its 1010); reload 30 s
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Infantry Plate, Long Barrels

**Changed by general:** The Host

**Strong against:** Vehicles · **Weak against:** Infantry, flame · **Counter:** Levies, Thresher

### Splicer {{art:u2050.Splicer}}

**Cost** {{rules:objects/u2050.Splicer/cost/money|money}} · **Kind** Infantry · **Built at** Drill Yard

Kiln hacker. Hacks from inside the Command Bunker.

- Hacks from inside the Command Bunker
- Invisible while standing still: visible when it moves or a detector is near
- Taps an enemy structure: goes inside and stays, siphoning 3 money a second from its owner to Kiln while the Tap lives
- Clears enemy Taps from your buildings it stands beside or inside

**Promotion cards:** Infantry Plate

**Changed by general:** The Host

**Strong against:** Economy, structures · **Weak against:** Everything in combat; no weapon · **Counter:** Any combat unit

### Vesper {{art:u2050.Vesper}}

**Cost** {{rules:objects/u2050.Vesper/cost/money|money}} · **Kind** Infantry · **Built at** Drill Yard · **Requires** Assembly Plant

Elite infiltrator who walks into enemy bases unseen.

- Stealthed unless acting or detected
- Grapple: a zip line to a point within 500, over walls and cliffs, in about 2 seconds; anti-air can hit her in flight; reload 20 s
- Yank: pulls a visible enemy infantry unit (not a hero) within 250 to her, up to 4 seconds; it cannot move meanwhile; reload 20 s
- Flashover: marks a visible enemy within 300 for 10 seconds; Kiln weapons aimed at it build no heat; reload 40 s
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Limit one per player

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Infantry Plate, Long Barrels

**Changed by general:** The Host

**Strong against:** Lone enemy infantry (Yank pulls one in, Flashover marks it) · **Weak against:** Stealth detection, any direct fire · **Counter:** Detectors with anti-infantry fire

### Rigger {{art:u2050.Rigger}}

**Cost** {{rules:objects/u2050.Rigger/cost/money|money}} · **Kind** Vehicle · **Built at** Command Bunker

Heavy tracked construction rig with a dozer blade and twin cranes. Builds and repairs structures.

- Builds and repairs structures

**Promotion cards:** Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** None (unarmed) · **Weak against:** Everything · **Counter:** Any combat unit

### Hauler {{art:u2050.Hauler}}

**Cost** {{rules:objects/u2050.Hauler/cost/money|money}} · **Kind** Vehicle · **Built at** Supply Yard

Driverless armoured truck that runs supplies to the Supply Yard. Cheap and slow.

- Harvests supplies

**Promotion cards:** Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Economy · **Weak against:** Everything; unarmed · **Counter:** Raiders

### Ram {{art:u2050.Ram}}

**Cost** {{rules:objects/u2050.Ram/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant or Forge Crawler

Cheap, tough tank built by the hundred. Weaker than a Sabre one for one, but hits harder the longer it fires, until it overheats.

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Crowd: hits 10% harder with 2 other Rams within 60 of it and 25% harder with 4
- Charge: 3 seconds at twice the speed with crusher level 2, crushing the enemy light vehicles it runs into; reload 30 s

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Long Barrels, Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Vehicles in numbers · **Weak against:** Aircraft, focused anti-tank · **Counter:** Gunships, Lancers

### Anvil {{art:u2050.Anvil}}

**Cost** {{rules:objects/u2050.Anvil/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant · **Requires** Forge Works

*Not fielded by The Host.*

Huge twin-gun tank with a dozer blade that flattens walls, tank traps and wrecks. It holds more heat than any other Kiln machine.

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Twin heavy cannons
- Dozer blade: crushes walls, tank traps and wrecks in front of it

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Long Barrels, Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Vehicles, structures · **Weak against:** Aircraft (it has no anti-air gun), cost · **Counter:** Bombers, gunships

### Hive {{art:u2050.Hive}}

**Cost** {{rules:objects/u2050.Hive/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant

*Not fielded by Firestorm.*

Armoured troop carrier. It is built empty: load it, drive it up to a target, and the squad pours out.

- Carries 8 infantry
- Unpacks into a Drill Yard where it stands in 6 seconds; the Yard packs back into a Hive

**Promotion cards:** Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Delivering infantry · **Weak against:** Anti-vehicle fire; unarmed · **Counter:** Tanks, Lancers

### Hark {{art:u2050.Hark}}

**Cost** {{rules:objects/u2050.Hark/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant

Low listening vehicle that spots stealthed units over a wide area and hides when parked.

- Seismic detector: finds moving units within 500, stealthed ones included; a still unit is not found
- Stealthed while stationary

**Promotion cards:** Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Stealth units, scouting · **Weak against:** Any direct fire; unarmed · **Counter:** Anything that finds it

### Thresher {{art:u2050.Thresher}}

**Cost** {{rules:objects/u2050.Thresher/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant

Rotary railgun turret that throws flak shells: airbursts against aircraft, shrapnel against infantry. Runs hotter, and hits harder, the longer it fires. Shreds infantry and low aircraft, and barely scratches tanks.

- Two flak shells: an airburst against aircraft, and shrapnel against ground that hits infantry hard and vehicles barely
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Rail Rotors upgrade
- Flak Mode: one press swaps wide suppression (the default) for anti-air focus: tight, faster flak against aircraft, a thin single-target shell against the ground; press again to go back

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}}), Rail Rotors ({{rules:upgrades/u2050.Upgrade_RailRotors/cost/money|money}})

**Promotion cards:** Long Barrels, Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Infantry, aircraft · **Weak against:** Tanks · **Counter:** Sabre-class tanks

### Brand {{art:u2050.Brand}}

**Cost** {{rules:objects/u2050.Brand/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant

Its short plasma jet clears infantry and garrisons. The jet spreads around its target, scorching nearby enemies on the ground without leaving lingering fire, unless the Firestorm general fields it.

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Plasma flame against infantry and garrisons
- Thermal Purge: spends all stored heat in one blast against nearby ground enemies. More heat means more damage; the Brand immediately cools to zero. Reload: 12 seconds.
- Burning ground (Firestorm general): its flame leaves a fire on the ground where it lands, one in every ten shots, that burns enemies in it for 8 seconds

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Long Barrels, Napalm Tanks, Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Infantry, garrisons · **Weak against:** Tanks, range · **Counter:** Anything that outranges it

### Ember {{art:u2050.Ember}}

**Cost** {{rules:objects/u2050.Ember/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant · **Requires** Forge Works

Short-range mortar carrier. Its incendiary shells fly, so they can be dodged and shot down; they do flame damage and leave no fire behind, unless the Firestorm general fields it.

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Short-range mortar
- Burning ground (Firestorm general): each shell leaves a fire on the ground where it lands that burns enemies in it for 8 seconds

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Long Barrels, Napalm Tanks, Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Infantry, groups · **Weak against:** Close combat, aircraft · **Counter:** Anything that reaches it: Sabre, Longbow, Hail, Vigil, Magpie, Dart, Rattler, War Rig, Mandate

### Pyre {{art:u2050.Pyre}}

**Cost** {{rules:objects/u2050.Pyre/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant · **Requires** Forge Works

*Not fielded by The Host.*

Huge cannon that must deploy before firing. Each fusion shell flattens an area and leaves Slag, a molten patch that bogs down vehicles and burns structures.

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Deploys to fire
- Plunging shell: flies over walls and buildings in its way
- Slag: each shell leaves a molten patch of radius 40 for 7 seconds; enemy ground vehicles inside it move at half speed and enemy structures inside it take 12 damage a second (less on defensive structures and walls); soldiers, aircraft and your own units are untouched

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Long Barrels, Siege Shells, Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Structures, groups · **Weak against:** Anything that reaches it, set-up time · **Counter:** Aircraft, raiders

### Crucible {{art:u2050.Crucible}}

**Cost** {{rules:objects/u2050.Crucible/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant · **Requires** Forge Works and Ironclad

*Ironclad only: unlocked by a rank 2 promotion card.*

Heavy siege tank that digs in to become a long-range gun and, while dug in, vents its heat into its armour: the hotter it runs, the less damage it takes. It cannot fire or move while digging in or packing up. Only the Ironclad general fields it.

- Deploys to fire: digs in on guard, packs up to move
- Long gun: reaches 420, but only while dug in
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Dug in and hot, it takes up to 30% less damage

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Long Barrels, Siege Shells, Long Barrels

**Changed by general:** Firestorm

**Strong against:** Vehicles, structures, holding a line · **Weak against:** Aircraft, anything that gets inside its minimum range, set-up time · **Counter:** Aircraft, raiders, flanking

### Static {{art:u2050.Static}}

**Cost** {{rules:objects/u2050.Static/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant

Tracked tank with no gun that spots stealthed units.

- Detects stealthed units
- Faraday field: own vehicles within 150 take no new hack, EMP or paralysis; own vehicles and structures within 150 cannot be Overridden or Tapped

**Promotion cards:** Long Barrels, Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Stealth units · **Weak against:** Everything in combat; no weapon · **Counter:** Any combat unit

### Flint {{art:u2050.Flint}}

**Cost** {{rules:objects/u2050.Flint/cost/money|money}} · **Kind** Aircraft · **Built at** Airstrip

*Not fielded by Ironclad.*

Cheap fast jet that fires thermite salvo racks into an area, then returns to rearm.

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Rearms at the Airstrip
- Rough field: out of ammo with no Airstrip within 1500, it lands in the open within 200 toward its HQ and rearms at a quarter of the speed
- Aircraft Plating upgrade

**Upgraded by:** Aircraft Plating ({{rules:upgrades/u2050.Upgrade_AircraftPlating/cost/money|money}}), Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Long Barrels

**Strong against:** Groups, infantry, light vehicles · **Weak against:** Anti-air · **Counter:** Any anti-air

### Cinder {{art:u2050.Cinder}}

**Cost** {{rules:objects/u2050.Cinder/cost/money|money}} · **Kind** Aircraft · **Built at** Airstrip · **Requires** Forge Works and Firestorm

*Firestorm only: unlocked by a rank 2 promotion card.*

A bomber that lays a strip of burning ground. Draw a line and it flies it, dropping fire bombs along it; each leaves a fire that burns the enemies standing in it for 8 seconds. Only the Firestorm general fields it.

- Line run: draw a line up to 600 long and it flies it at attack speed, dropping twenty fire bombs evenly along it, each leaving burning ground that burns enemies in it for 8 seconds; it takes no orders until the end of the line, then goes home to reload
- One fire bomb per sortie
- Rearms at the Airstrip
- Aircraft Plating upgrade

**Upgraded by:** Aircraft Plating ({{rules:upgrades/u2050.Upgrade_AircraftPlating/cost/money|money}})

**Promotion cards:** Long Barrels

**Strong against:** Columns on a road, harvesters, supply routes, infantry in the open · **Weak against:** Anti-air, anything that moves out of the fire · **Counter:** Any anti-air

### Bison {{art:u2050.Bison}}

**Cost** {{rules:objects/u2050.Bison/cost/money|money}} · **Kind** Aircraft · **Built at** Airstrip

*Not fielded by Ironclad.*

Big twin-rotor heavy-lift helicopter that carries one light vehicle.

- Carries one light vehicle (Hark or Static)
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it

**Upgraded by:** Aircraft Plating ({{rules:upgrades/u2050.Upgrade_AircraftPlating/cost/money|money}}), Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Long Barrels

**Strong against:** Mobility, flexible support · **Weak against:** Anti-air · **Counter:** Interceptor, Lumen

### Forge Crawler {{art:u2050.ForgeCrawler}}

**Cost** {{rules:objects/u2050.ForgeCrawler/cost/money|money}} · **Kind** Vehicle · **Built at** Assembly Plant · **Requires** The Host

*The Host only: available from the start.*

Huge tracked forge that follows the army and keeps its machines fighting: welding arms repair every vehicle near it. It is also a factory: it builds Rams and Breakers in the field, moving or standing. Only The Host can build it.

- Only The Host can build it
- Repairs nearby vehicles and infantry
- Builds Rams and Breakers in the field, moving or standing

**Promotion cards:** Long Barrels

**Changed by general:** Firestorm, Ironclad

**Strong against:** Long pushes (keeps tanks alive) · **Weak against:** Aircraft, artillery · **Counter:** Kill it first

## Buildings

### Command Bunker {{art:u2050.CommandBunker}}

**Cost** {{rules:objects/u2050.CommandBunker/cost/money|money}} · **Kind** Building · **Built by** Rigger · **Counts for victory**

Builds Riggers and launches most special powers.

- Builds Rigger
- Provides radar
- Hosts special powers
- Holds up to 15 hackers

**Upgraded by:** Air Gap II ({{rules:upgrades/u2050.Upgrade_AirGapII/cost/money|money}})

**Researches:** Wire Uplink ({{rules:upgrades/u2050.Upgrade_WireUplink/cost/money|money}}), Air Gap I ({{rules:upgrades/u2050.Upgrade_AirGapI/cost/money|money}}), Base Stealth ({{rules:upgrades/u2050.Upgrade_BaseStealth/cost/money|money}})

### Fusion Furnace {{art:u2050.FusionFurnace}}

**Cost** {{rules:objects/u2050.FusionFurnace/cost/money|money}} · **Kind** Building · **Built by** Rigger · **Counts for victory**

Big, cheap power. Can be overcharged for extra power but explodes violently when destroyed.

- Provides power
- Overdrive (toggle, needs the Overdrive upgrade): pays 16 a second and adds 5 heat a second; at the heat cap it burns itself and the Kiln structures next to it; at most 3 on at once
- Explodes when destroyed: 300 damage to every enemy within 60; your own side takes nothing

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}}), Overdrive ({{rules:upgrades/u2050.Upgrade_Overdrive/cost/money|money}})

### Drill Yard {{art:u2050.DrillYard}}

**Cost** {{rules:objects/u2050.DrillYard/cost/money|money}} · **Kind** Building · **Built by** Rigger · **Requires** Fusion Furnace · **Counts for victory**

Trains Kiln infantry.

- Trains infantry
- Packs back into a Hive in 6 seconds (only a Yard made by unpacking a Hive)

**Changed by general:** The Host

**Researches:** Claim Crews ({{rules:upgrades/u2050.Upgrade_ClaimCrews/cost/money|money}})

### Assembly Plant {{art:u2050.AssemblyPlant}}

**Cost** {{rules:objects/u2050.AssemblyPlant/cost/money|money}} · **Kind** Building · **Built by** Rigger · **Requires** Supply Yard · **Counts for victory**

Mass-produces vehicles.

- Builds vehicles
- Rail Rotors upgrade

**Changed by general:** Firestorm, The Host, Ironclad

**Researches:** Rail Rotors ({{rules:upgrades/u2050.Upgrade_RailRotors/cost/money|money}})

### Airstrip {{art:u2050.Airstrip}}

**Cost** {{rules:objects/u2050.Airstrip/cost/money|money}} · **Kind** Building · **Built by** Rigger · **Requires** Supply Yard · **Counts for victory**

*Not fielded by Ironclad.*

Builds aircraft and rearms up to four at a time; holds ten aircraft, the rest wait their turn.

- Builds aircraft
- Rearms Flints
- Aircraft Plating upgrade

**Changed by general:** Firestorm, Ironclad

**Researches:** Aircraft Plating ({{rules:upgrades/u2050.Upgrade_AircraftPlating/cost/money|money}})

### Supply Yard {{art:u2050.SupplyYard}}

**Cost** {{rules:objects/u2050.SupplyYard/cost/money|money}} · **Kind** Building · **Built by** Rigger · **Requires** Fusion Furnace · **Counts for victory**

Receives supplies from Haulers; builds Haulers.

- Builds Hauler
- Supply drop-off

### Forge Works {{art:u2050.ForgeWorks}}

**Cost** {{rules:objects/u2050.ForgeWorks/cost/money|money}} · **Kind** Building · **Built by** Rigger · **Requires** Assembly Plant · **Counts for victory**

Heavy foundry that researches the Kiln's heat upgrades and is the gate to its superweapon.

- Coolant, Heat Sinks and Overdrive upgrades

**Researches:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}}), Overdrive ({{rules:upgrades/u2050.Upgrade_Overdrive/cost/money|money}})

### Blockhouse {{art:u2050.Blockhouse}}

**Cost** {{rules:objects/u2050.Blockhouse/cost/money|money}} · **Kind** Building · **Built by** Rigger

*Not fielded by Firestorm.*

Concrete casemate with an anti-vehicle gun that also holds 5 infantry.

- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Anti-vehicle gun
- Garrison 5 infantry
- Cool defences (Ironclad general): takes no damage from its own heat and burns no unit beside it; scorches every enemy within 60 for 20 damage a second

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}})

**Promotion cards:** Long Barrels

**Changed by general:** Ironclad

### Rotary Turret {{art:u2050.RotaryTurret}}

**Cost** {{rules:objects/u2050.RotaryTurret/cost/money|money}} · **Kind** Building · **Built by** Rigger · **Requires** Drill Yard

Rotary-gun emplacement that hits ground and air, running hotter and hitting harder the longer it fires.

- Hits ground and air
- Uses 1 power; offline in a brown-out
- Heat: every shot adds heat; hotter fire hits up to 30% harder; at the cap it burns itself and the Kiln units near it
- Cool defences (Ironclad general): as the Blockhouse's: no damage from its own heat, and a scorch on every enemy within 60

**Upgraded by:** Coolant ({{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}), Heat Sinks ({{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}}), Rail Rotors ({{rules:upgrades/u2050.Upgrade_RailRotors/cost/money|money}})

**Promotion cards:** Long Barrels

**Changed by general:** Ironclad

### Fusion Silo {{art:u2050.FusionSilo}}

**Cost** {{rules:objects/u2050.FusionSilo/cost/money|money}} · **Kind** Building · **Built by** Rigger · **Requires** Forge Works

Bores a charge along a drawn line under the ground that collapses every enemy structure it passes under (your own and allied structures are spared) and takes a fifth of the health of every unit in its path.

- Deep Bore: a drawn line; a charge bores under the ground along it, collapses the structures it passes under and takes a fifth of the health of every unit in its path

## Upgrades

- **Base Stealth** (Command Bunker, {{rules:upgrades/u2050.Upgrade_BaseStealth/cost/money|money}}): Enemies see the ground round it as a blur and cannot target what is inside until one of their units comes near. Lost with the building
- **Coolant** (Forge Works, {{rules:upgrades/u2050.Upgrade_Coolant/cost/money|money}}): Overheated Kiln units take half the damage from their own heat, and an Overdriven furnace gains half the heat
- **Heat Sinks** (Forge Works, {{rules:upgrades/u2050.Upgrade_HeatSinks/cost/money|money}}): Kiln units can hold 25% more heat before they overheat
- **Overdrive** (Forge Works, {{rules:upgrades/u2050.Upgrade_Overdrive/cost/money|money}}): Unlocks the Overdrive toggle on the Fusion Furnace: while on it pays 16 a second and adds 5 heat a second, up to 3 furnaces at once. Coolant halves the heat it adds
- **Claim Crews** (Drill Yard, {{rules:upgrades/u2050.Upgrade_ClaimCrews/cost/money|money}}): Claims by Levies take half the time
- **Aircraft Plating** (Airstrip, {{rules:upgrades/u2050.Upgrade_AircraftPlating/cost/money|money}}): Flints gain 70 health, Bisons 134 and Cinders 60
- **Rail Rotors** (Assembly Plant, {{rules:upgrades/u2050.Upgrade_RailRotors/cost/money|money}}): Rotary guns and Thresher flak do 25% more damage
- **Wire Uplink** (Command Bunker, {{rules:upgrades/u2050.Upgrade_WireUplink/cost/money|money}}): Unlocks the Wire Hack: hackers inside the headquarters hack one enemy. Bought once; the hack is ready as soon as it completes
- **Air Gap I** (Command Bunker, {{rules:upgrades/u2050.Upgrade_AirGapI/cost/money|money}}): Hacks against you last 25% shorter (firewall)
- **Air Gap II** (Command Bunker, {{rules:upgrades/u2050.Upgrade_AirGapII/cost/money|money}}): Second step of the Air Gap button: hacks against you last another 25% shorter

## Powers

- **Deep Bore** (from Fusion Silo): A line under the ground: the charge drills in, then collapses every enemy structure it passes under (2,500 damage each; your own and allied structures are spared). Every ground unit in its path, yours included, loses a fifth of its maximum health, once. Units inside buildings and aircraft in the air are spared. Its trail is visible. Recharge 5 minutes
- **Wire Hack** (needs Wire Uplink ({{rules:upgrades/u2050.Upgrade_WireUplink/cost/money|money}}); from Command Bunker): Hackers inside the headquarters (1 s each, up to 15 s) hack one enemy: a type of their buildings goes dark, or a share of their cash is taken. Cooldown 3 minutes
- **Coolant Burst** (promotion card: rank 2 for Ironclad and Standard, rank 3 for Firestorm and Host; from Command Bunker): Kiln units within 150 of a point drop to zero heat. Cooldown 2 minutes
- **Stoke** (promotion card: rank 2 for Firestorm, rank 3 for Standard, rank 4 for Host and Ironclad; from Command Bunker): Kiln units within 150 of a point jump to just below the heat cap. Cooldown 2 minutes
- **Conscription** (promotion card: rank 2 for Host, rank 3 for Standard; from Command Bunker): Two Levy batches at once (four Levies) beside one of your Drill Yards or Hives. Cooldown 2 minutes
- **Smoke Line** (promotion card: rank 2 for Firestorm and Host and Standard, rank 3 for Ironclad; from Command Bunker): A line up to 600 long of smoke, 60 wide, for 25 seconds: nothing inside it can be seen or targeted from outside, and units inside still see out. Cooldown 90 seconds
- **Firebreak** (promotion card: rank 5 for Firestorm; from Command Bunker): Firestorm capstone. Draw a line up to 600 long: a wall of fire is laid along it, one segment every 40, and burns every enemy that crosses it for 30 seconds. Cooldown 5 minutes
- **Unbroken** (promotion card: rank 5 for Ironclad; from Command Bunker): Ironclad capstone. For 20 seconds none of your vehicles can drop below 1 health: nothing that hits them kills them, not even their own overheating or damage that armour does not reduce. When it ends the next hit takes them as usual. Cooldown 5 minutes
- **Total Mobilisation** (promotion card: rank 5 for Host; from Command Bunker): Host capstone. For 45 seconds every one of your Drill Yards, Hives and Forge Crawlers makes a free batch of Levies at its exit every Levy build time, outside its queue. Cooldown 5 minutes

## Support

- **Kiln Wall** (Structure, from Rigger): Wall segment
