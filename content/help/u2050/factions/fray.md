---
title: Fray
group: factions
order: 3
generated: from docs/skins/2050/fray.json and the built rules by `npm run content -- build`; edit the design file or the rules, not this page
---

# Fray

A decentralised insurgency that fights with whatever it can scavenge, print or steal. Cheap fast units, hacked enemy machines and stealth. It has no aircraft and no power grid, and it rebuilds from wreckage: every wreck on the field is Scrap: Tinkers strip it and the scrap buys kits that refit a unit where it stands.

## Generals

Before a match you pick a general for Fray, or stay with Standard. The general decides which units you can build, gives your whole army a lean toward one way of fighting, and has its own set of promotion cards (see Promotions below). Your opponents see which general you picked, and it cannot change during the match. A computer player set to Random draws one of the generals when the game starts and keeps it hidden. [Ranks and powers](help:ranks) explains how you earn promotions.

**Standard**

No general. The plain faction and the best choice for a first game.

**Starts with** the whole roster, and none of the units only a general adds · **Gives up** nothing · **Tilt** none

**Wreckers**

Every wreck is a factory: trade units freely and weld the scrap into Fray's first heavy tank.

**Starts with** War Rig · **Promotion cards add** Heap (rank 2 card) · **Gives up** Ark and Mire

How it leans:

- Infantry: price {{rules:upgrades/u2050.Upgrade_GeneralWreckers/playerEffects/cost/0/percent|change}}
- scrap.yield {{rules:upgrades/u2050.Upgrade_GeneralWreckers/playerEffects/factors/scrap.yield|factor}}
- kit.cost {{rules:upgrades/u2050.Upgrade_GeneralWreckers/playerEffects/factors/kit.cost|factor}}

**Ghost Cell**

The army you see is not the army: decoys, stolen vehicles and units hiding as wrecks.

**Starts with** no new unit · **Promotion cards add** Mirage (rank 2 card) · **Gives up** Sling and Magpie

How it leans:

- Jack: price {{rules:upgrades/u2050.Upgrade_GeneralGhostCell/playerEffects/cost/0/percent|change}}
- Ground vehicles: price {{rules:upgrades/u2050.Upgrade_GeneralGhostCell/playerEffects/cost/1/percent|change}}
- Jack: build time {{rules:upgrades/u2050.Upgrade_GeneralGhostCell/playerEffects/buildTime/0/percent|change}}
- decoy.duration {{rules:upgrades/u2050.Upgrade_GeneralGhostCell/playerEffects/factors/decoy.duration|factor}}

**Sky Rats**

Fray takes to the air: scrap gyrocopters off the Chop Shop roof, no runway.

**Starts with** Gnat · **Promotion cards add** Buzzard (rank 2 card) · **Gives up** Rattler and Trojan

How it leans:

- Aircraft: price {{rules:upgrades/u2050.Upgrade_GeneralSkyRats/playerEffects/cost/0/percent|change}}
- scrap.yield.air {{rules:upgrades/u2050.Upgrade_GeneralSkyRats/playerEffects/factors/scrap.yield.air|factor}}

## Promotions

Each rank from the second to the fifth gives you one promotion point, and a card costs it. At every rank you are offered three cards and keep **one**: the other two are gone for the match, so pick for the army you are building. The cards depend on your general. A card is a power, a unit or a lasting bonus for your whole army. [Ranks and powers](help:ranks) has the rank thresholds and how the cards are picked.

**Standard promotions**

**Rank 2: keep one of three**

- **Scrap Rain**: Five scrap piles (60 scrap each) land at a point for Tinkers to take. Cooldown 90 seconds.
- **Ghost Army**: Ten decoy vehicles drive at the nearest enemy structure for 45 seconds and vanish when an enemy comes within 150. Cooldown 3 minutes.
- **Salvage Crews**: Wrecks you strip give 25% more scrap.

**Rank 3: keep one of three**

- **Bolt-on**: Repairs your vehicles within 150 of a point over 5 seconds, 1 scrap for every 10 health. Refused below 50 scrap. Cooldown 60 seconds.
- **Cheap Kits**: Kits cost 20% less scrap.
- **Seasoned Crews**: Ground vehicles you build start Veteran: 15% more health, 10% faster fire.

**Rank 4: keep one of three**

- **Welded Plating**: Ground vehicles have 10% more health.
- **Long Barrels**: Every weapon reaches 10% further.
- **Quick Builds**: Units take 20% less time to build.

**Rank 5: keep one of three**

- **Field Command**: Every unit you build starts Veteran: 15% more health, 10% faster fire.
- **Hair Trigger**: Every weapon fires 15% faster.
- **Scrap Kings**: Wrecks you strip give 25% more scrap, and kits cost 15% less.

**Wreckers promotions**

**Rank 2: keep one of three**

- **Heap**: Unlocks the Heap at the Chop Shop: a heavy scrap tank that costs 500 scrap and no money, and repairs itself on wrecks.
- **Scrap Rain**: Five scrap piles (60 scrap each) land at a point for Tinkers to take. Cooldown 90 seconds.
- **Bolt-on**: Repairs your vehicles within 150 of a point over 5 seconds, 1 scrap for every 10 health. Refused below 50 scrap. Cooldown 60 seconds.

**Rank 3: keep one of three**

- **Strip Crews**: Tinkers strip wrecks 50% faster.
- **Heap Armour**: Heaps and Magpies have 20% more health.
- **Ghost Army**: Ten decoy vehicles drive at the nearest enemy structure for 45 seconds and vanish when an enemy comes within 150. Cooldown 3 minutes.

**Rank 4: keep one of three**

- **Rolling Yard**: War Rigs have 25% more health and sweep wrecks 30% faster.
- **Salvage Rights**: Wrecks you strip give 25% more scrap.
- **Welded Plating**: Ground vehicles have 10% more health.

**Rank 5: keep one of three**

- **Scrap Detonation**: Every wreck within 250 of the point blows up: 150 damage in 50 to enemies, then it is gone. Cooldown 4 minutes.
- **Junk King**: Heaps do 20% more damage.
- **Everything Bolts On**: Kits cost 30% less scrap.

**Ghost Cell promotions**

**Rank 2: keep one of three**

- **Mirage**: Unlocks the Mirage at the Chop Shop: a truck that makes your units within 150 look like wrecks to the enemy and projects four decoys ($650).
- **Ghost Army**: Ten decoy vehicles drive at the nearest enemy structure for 90 seconds and vanish when an enemy comes within 150. Cooldown 3 minutes.
- **Scrap Rain**: Five scrap piles (60 scrap each) land at a point for Tinkers to take. Cooldown 90 seconds.

**Rank 3: keep one of three**

- **Bolt-on**: Repairs your vehicles within 150 of a point over 5 seconds, 1 scrap for every 10 health. Refused below 50 scrap. Cooldown 60 seconds.
- **Quick Hands**: Override reloads 50% faster and Jacks have 25% more health.
- **Snare Web**: Snare Posts build 50% faster and have 30% more health.

**Rank 4: keep one of three**

- **Wide Mirage**: The Mirage covers units 30% further out.
- **Seasoned Crews**: Ground vehicles you build start Veteran: 15% more health, 10% faster fire.
- **Hot-wired**: Vehicles you take with Override or Turncoat become Veteran.

**Rank 5: keep one of three**

- **Turncoat**: Up to six enemy ground vehicles below a third of their health within 200 of the point switch to you for good. Cooldown 5 minutes.
- **Field Command**: Every unit you build starts Veteran: 15% more health, 10% faster fire.
- **Hair Trigger**: Every weapon fires 15% faster.

**Sky Rats promotions**

**Rank 2: keep one of three**

- **Buzzard**: Unlocks the Buzzard at the Chop Shop: a slow gyro bomber that carries three Ticks and restocks one every 20 seconds.
- **Scrap Rain**: Five scrap piles (60 scrap each) land at a point for Tinkers to take. Cooldown 90 seconds.
- **Ghost Army**: Ten decoy vehicles drive at the nearest enemy structure for 45 seconds and vanish when an enemy comes within 150. Cooldown 3 minutes.

**Rank 3: keep one of three**

- **Bolt-on**: Repairs your vehicles within 150 of a point over 5 seconds, 1 scrap for every 10 health. Refused below 50 scrap. Cooldown 60 seconds.
- **Rotor Plating**: Aircraft have 20% more health.
- **Tick Racks**: The Buzzard restocks a Tick twice as fast.

**Rank 4: keep one of three**

- **Hot Rotors**: Aircraft do 15% more damage.
- **Rat Lines**: Aircraft take 30% less time to build.
- **Spotter Gnats**: Gnats shoot 25% further.

**Rank 5: keep one of three**

- **Locust Run**: Draw a line up to 600: ten Gnats fly one pass along it, strafing, and leave. Cooldown 5 minutes.
- **Armoured Gnats**: Gnats have 25% more health.
- **Cheap Rotors**: Aircraft cost 20% less.

## Units

### Tinker {{art:u2050.Tinker}}

**Cost** {{rules:objects/u2050.Tinker/cost/money|money}} · **Kind** Infantry · **Built at** Cache or Hideout

Scavenger who builds every Fray structure by hand and carries supplies back to the Cache.

- Builds and repairs structures
- Gathers supplies on foot
- Scrap: takes scrap from the wrecks of destroyed vehicles and structures, 20 a second
- Wreck walls (Ghost Cell general): drags a wreck behind it at 70% speed and sets it down as a wall
- In a building: survives its fall and is put out at its edge

**Upgraded by:** Hard Cover ({{rules:upgrades/u2050.Upgrade_HardCover/cost/money|money}})

**Changed by general:** Ghost Cell

**Strong against:** None (unarmed) · **Weak against:** Everything · **Counter:** Any combat unit

### Partisan {{art:u2050.Partisan}}

**Cost** {{rules:objects/u2050.Partisan/cost/money|money}} · **Kind** Infantry · **Built at** Camp

The cheapest soldier in the game. Fast to train, good in buildings.

- Garrisons buildings
- Captures neutral buildings
- In a building: survives its fall and is put out at its edge

**Upgraded by:** Hard Cover ({{rules:upgrades/u2050.Upgrade_HardCover/cost/money|money}})

**Promotion cards:** Long Barrels, Hair Trigger

**Strong against:** Infantry · **Weak against:** Vehicles, flame, area damage · **Counter:** Brand, Thresher, Conductor

### Barb {{art:u2050.Barb}}

**Cost** {{rules:objects/u2050.Barb/cost/money|money}} · **Kind** Infantry · **Built at** Camp

Carries a printed rocket launcher that hits vehicles and aircraft. Cheap, fragile and dangerous in a group.

- Rockets against vehicles and aircraft
- In a building: survives its fall and is put out at its edge

**Upgraded by:** Hard Cover ({{rules:upgrades/u2050.Upgrade_HardCover/cost/money|money}})

**Promotion cards:** Long Barrels, Hair Trigger

**Strong against:** Vehicles, helicopters · **Weak against:** Infantry · **Counter:** Wardens, Levies

### Tick {{art:u2050.Tick}}

**Cost** {{rules:objects/u2050.Tick/cost/money|money}} · **Kind** Vehicle · **Built at** Camp

A cheap four-legged bomb robot that scuttles onto an enemy vehicle and clamps on. Fray's answer to tanks it cannot otherwise crack.

- Latch: clamps onto an enemy ground vehicle, which is disabled while the Tick holds; Detonate blows it, or it blows by itself after 15 seconds or when the vehicle dies
- Can ride in a Razor
- Very fast, very fragile

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Vehicles · **Weak against:** Any fire before it arrives · **Counter:** Point-defence, rotary guns

### Jack {{art:u2050.Jack}}

**Cost** {{rules:objects/u2050.Jack/cost/money|money}} · **Kind** Infantry · **Built at** Camp

Hacker who sneaks up to an enemy vehicle, jacks into its control port and drives it away. Stealthed while not moving.

- Stealthed while still
- In a building: survives its fall and is put out at its edge
- Override: an enemy machine within 200 is the Jack's for 30 seconds and fires on its owner; reload 45 s

**Upgraded by:** Hard Cover ({{rules:upgrades/u2050.Upgrade_HardCover/cost/money|money}})

**Promotion cards:** Quick Hands

**Strong against:** Unmanned vehicles · **Weak against:** Infantry, detection · **Counter:** Escort infantry, detectors

### Nomad {{art:u2050.Nomad}}

**Cost** {{rules:objects/u2050.Nomad/cost/money|money}} · **Kind** Infantry · **Built at** Camp · **Requires** Workshop

Legendary raider with a rickety rocket pack bolted to his back. He launches to any point on the map and drops in, then fights on the ground with a carbine that hits ground and air. Stealthed while still.

- Jet Pack: launches to any point on the map and drops in; anti-air can hit him in flight
- Resurrect: a ground-vehicle wreck within 100 is rebuilt as a Fray vehicle at half health after a 5 second channel; junk (80% weapon damage); reload 60 s
- Fires at ground and air
- Stealthed while still
- Limit one per player
- In a building: survives its fall and is put out at its edge

**Upgraded by:** Hard Cover ({{rules:upgrades/u2050.Upgrade_HardCover/cost/money|money}})

**Promotion cards:** Long Barrels, Hair Trigger

**Strong against:** Infantry, vehicles, aircraft, deep raids · **Weak against:** Detection, area damage · **Counter:** Detectors with fast units

### Rattler {{art:u2050.Rattler}}

**Cost** {{rules:objects/u2050.Rattler/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

*Not fielded by Sky Rats.*

Cheap light tank built from scrap, as fast as a Bandit, with a quick-firing gun and thin armour. Best against workers and light vehicles; a main battle tank outlasts it. A scrap kit refits it in the field.

- Scrap refits: flak pod and weld rig, fitted where it stands beside a Chop Shop, War Rig or Tinker, bought with scrap

**Scrap kits:** Flak Pod ({{rules:objects/u2050.Rattler/components/scrapKits/config/kits/0/scrap}} scrap), Weld Rig ({{rules:objects/u2050.Rattler/components/scrapKits/config/kits/1/scrap}} scrap), fitted at Chop Shop, War Rig or Tinker

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Light vehicles, infantry · **Weak against:** Main battle tanks · **Counter:** Sabre, Ram

### Bandit {{art:u2050.Bandit}}

**Cost** {{rules:objects/u2050.Bandit/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

Fast unarmed pickup truck that carries two soldiers. It has no gun, and it gets better as it gains experience.

- Carries 2 infantry
- Tow: drags any wreck behind it at 70% speed (90% with Tow Winch); set down within 80 of the Chop Shop, the wreck is broken up for 1.5 times its scrap, plus money. It also tows an own vehicle that is disabled and sets it down anywhere (the disable runs on, nothing is repaired)

**Upgraded by:** Tow Winch ({{rules:upgrades/u2050.Upgrade_TowWinch/cost/money|money}})

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Speed · **Weak against:** Everything (unarmed) · **Counter:** Any combat unit

### Snoop {{art:u2050.Snoop}}

**Cost** {{rules:objects/u2050.Snoop/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

Van full of stolen sensors. Can scan an area for stealthed units.

- Detects stealthed units within 200

**Promotion cards:** Welded Plating

**Strong against:** Stealth units, scouting · **Weak against:** Everything; unarmed · **Counter:** Any combat unit

### Hail {{art:u2050.Hail}}

**Cost** {{rules:objects/u2050.Hail/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

Four autocannons on a flatbed. Shreds aircraft and infantry; scrap kits refit it in the field.

- Hits ground and air
- Scrap refits: flak pod and weld rig, fitted where it stands beside a Chop Shop, War Rig or Tinker, bought with scrap

**Scrap kits:** Flak Pod ({{rules:objects/u2050.Hail/components/scrapKits/config/kits/0/scrap}} scrap), Weld Rig ({{rules:objects/u2050.Hail/components/scrapKits/config/kits/1/scrap}} scrap), fitted at Chop Shop, War Rig or Tinker

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Aircraft, infantry · **Weak against:** Tanks · **Counter:** Tanks

### Mire {{art:u2050.Mire}}

**Cost** {{rules:objects/u2050.Mire/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

*Not fielded by Wreckers.*

Sprays a corrosive nanite fog that poisons infantry and slowly eats vehicles, machines and buildings.

- Corrosive spray poisons infantry and slowly corrodes vehicles, machines and buildings through their armour (it cannot hit aircraft in the air)

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Infantry, machine infantry · **Weak against:** Tanks, aircraft · **Counter:** Tanks

### Skitter {{art:u2050.Skitter}}

**Cost** {{rules:objects/u2050.Skitter/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

Very fast buggy that fires a long rocket salvo, then runs. Deadly against slow targets that cannot catch it.

- Long-range rocket salvo
- Very fast
- Hop: leaps to a point within 250, over walls and cliffs; anti-air can hit it in flight; reload 20 s

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Vehicles, structures · **Weak against:** Anything that catches it · **Counter:** Fast units, aircraft

### Magpie {{art:u2050.Magpie}}

**Cost** {{rules:objects/u2050.Magpie/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

*Not fielded by Ghost Cell.*

Fray's brawler: dearer and tougher than the Rattler, no faster than it was. It can eat a wreck to mend itself, and is refitted in the field with scrap kits.

- Eat Wreck: ordered onto a wreck, drives up, works for 3 seconds, and the wreck is gone and it regains half of its full health; the wreck's scrap is lost; another order cancels it; not at full health; reload 5 s
- Scrap refits: plow and weld rig, fitted where it stands beside a Chop Shop, War Rig or Tinker, bought with scrap

**Scrap kits:** Plow ({{rules:objects/u2050.Magpie/components/scrapKits/config/kits/0/scrap}} scrap), Weld Rig ({{rules:objects/u2050.Magpie/components/scrapKits/config/kits/1/scrap}} scrap), fitted at Chop Shop, War Rig or Tinker

**Promotion cards:** Long Barrels, Hair Trigger, Heap Armour, Welded Plating

**Strong against:** Vehicles · **Weak against:** Aircraft, focused anti-tank · **Counter:** Gunships, Lancers

### Trojan {{art:u2050.Trojan}}

**Cost** {{rules:objects/u2050.Trojan/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

*Not fielded by Sky Rats.*

Driverless cargo truck that drives into a base and sets off a pulse. The pulse shuts down every machine and structure near it for 8 seconds, the Fray's own included.

- Pulse: on command or when destroyed, disables every object within 120 for 8 seconds, its own side included

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Structures, groups · **Weak against:** Any fire · **Counter:** Long-range fire, perimeter defence

### Sling {{art:u2050.Sling}}

**Cost** {{rules:objects/u2050.Sling/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop · **Requires** Workshop

*Not fielded by Ghost Cell.*

Truck that lofts a big high-explosive missile across the map.

- Long-range missile: free against anything. At a structure, with 40 scrap in hand, it fires a bunker-buster instead that takes the 40 and does 2.5 times the damage in a smaller blast; with less it fires the free shell

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Structures, groups · **Weak against:** Close combat, interceptors · **Counter:** Raiders, aircraft

### Razor {{art:u2050.Razor}}

**Cost** {{rules:objects/u2050.Razor/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

Fast electric dirt bike. It carries a Tick and throws it at an enemy vehicle.

- Very fast
- Launch: the Razor throws the Tick it carries up to 250 away; the Tick clamps onto an enemy ground vehicle within 25 of where it lands, or lands free

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Raiding, scouting · **Weak against:** Everything in a straight fight · **Counter:** Any defence

### Ark {{art:u2050.Ark}}

**Cost** {{rules:objects/u2050.Ark/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop

*Not fielded by Wreckers.*

Armoured bus that carries eight infantry who fire out of it.

- Carries 8 infantry who fire from inside
- Riders are thrown clear when it is destroyed
- Unpacks into a Camp where it stands in 6 seconds (half with Quick Hitch); the Camp packs back into an Ark

**Upgraded by:** Quick Hitch ({{rules:upgrades/u2050.Upgrade_QuickHitch/cost/money|money}})

**Promotion cards:** Welded Plating

**Strong against:** Delivering infantry · **Weak against:** Tanks · **Counter:** Tanks, artillery

### Caravan {{art:u2050.Caravan}}

**Cost** {{rules:objects/u2050.Caravan/cost/money|money}} · **Kind** Vehicle

A Cache or a Hideout packed up for the road: slow and unarmed, it counts for victory like a structure while packed, and unpacks into what it was packed from wherever it stops. Built only by packing a Cache or a Hideout, never bought. A packed Hideout has no radar and launches no powers, and each power keeps the time it had left.

- Packed Cache or Hideout: unpacks into what it was packed from where it stands in 6 seconds (half with Quick Hitch)
- Counts for victory while packed, like a structure

**Upgraded by:** Quick Hitch ({{rules:upgrades/u2050.Upgrade_QuickHitch/cost/money|money}})

### Ghost {{art:u2050.Ghost}}

**Cost** {{rules:objects/u2050.Ghost/cost/money|money}} · **Kind** Vehicle

One of ten decoy vehicles the Ghost Army power makes. It has no weapon and no collision, can be targeted like any vehicle (any hit makes it vanish), and drives toward the nearest enemy structure for 45 seconds. It vanishes early when an enemy comes within 150. Never bought.

- Drives toward the nearest enemy structure for 45 seconds, then vanishes
- Vanishes when an enemy unit or structure comes within 150
- Can be targeted like a vehicle (any hit makes it vanish) and cannot shoot

### Wire {{art:u2050.Wire}}

**Cost** {{rules:objects/u2050.Wire/cost/money|money}} · **Kind** Infantry · **Built at** Camp

Street hacker who crouches in the Hideout with a stolen laptop and adds a second to every hack launched from it. Unarmed.

- Hacks from inside the Hideout
- Unarmed
- Invisible while standing still: visible when it moves or a detector is near
- Taps an enemy structure: goes inside and stays, disabling it for 60 s, then letting it work for 90 s, over and over
- Clears enemy Taps from your buildings it stands beside or inside
- In a building: survives its fall and is put out at its edge

**Upgraded by:** Hard Cover ({{rules:upgrades/u2050.Upgrade_HardCover/cost/money|money}})

**Strong against:** Enemy power, supply and cash · **Weak against:** Everything in the open; no weapon · **Counter:** Any combat unit

### War Rig {{art:u2050.WarRig}}

**Cost** {{rules:objects/u2050.WarRig/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop · **Requires** Wreckers

*Wreckers only: available from the start.*

Scavenged heavy truck with a crane and a scrap bed: it carries a squad, patches up the vehicles around it with whatever it has on board, and carries a scrap cannon. It collects scrap from every wreck it drives past, and kits can be fitted beside it in the field. Only the Wreckers general fields it.

- Only Wreckers commanders can build it
- Carries 5 infantry
- Repairs nearby vehicles and infantry
- Scrap sweep: takes scrap from every wreck it drives past, moving or still
- Scrap cannon: a heavy gun that kills as it drives
- Scrap refits: plow and flak pod, fitted where it stands beside a Chop Shop, another War Rig or a Tinker, bought with scrap

**Scrap kits:** Flak Pod ({{rules:objects/u2050.WarRig/components/scrapKits/config/kits/0/scrap}} scrap), Plow ({{rules:objects/u2050.WarRig/components/scrapKits/config/kits/1/scrap}} scrap), fitted at Chop Shop, War Rig or Tinker

**Promotion cards:** Long Barrels, Hair Trigger, Rolling Yard, Welded Plating

**Strong against:** Long raids (keeps vehicles alive) · **Weak against:** Tanks, anti-vehicle infantry · **Counter:** Anti-vehicle fire

### Heap {{art:u2050.Heap}}

**Cost** {{rules:objects/u2050.Heap/components/ab.HeapScrapPrice.0/config/scrap}} scrap · **Kind** Vehicle · **Built at** Chop Shop · **Requires** Workshop and Wreckers

*Wreckers only: unlocked by a rank 2 promotion card.*

Fray's first heavy tank, welded from what the field left behind and bought with scrap alone. A heavy scrap cannon, and it mends itself by sitting on wrecks. A general's card unlocks it.

- Bought with 500 scrap and no money
- Heavy scrap cannon: a slow, hard-hitting gun against ground targets
- Wreck repair: within 30 of a wreck it heals 2 percent of its health a second and drains 10 scrap a second from that wreck; the scrap is lost

**Promotion cards:** Long Barrels, Hair Trigger, Heap Armour, Junk King, Welded Plating

**Strong against:** Vehicles, structures · **Weak against:** Aircraft, being outrun · **Counter:** Gunships, Lancers

### Mirage {{art:u2050.Mirage}}

**Cost** {{rules:objects/u2050.Mirage/cost/money|money}} · **Kind** Vehicle · **Built at** Chop Shop · **Requires** Ghost Cell

*Ghost Cell only: unlocked by a rank 2 promotion card.*

Unarmed truck with a projector mast. Fray units beside it look like burnt-out wrecks to the enemy while they stand still or creep, and it can project a column of decoy vehicles. A general's card unlocks it.

- Mirage: own units within 150 look like wrecks to the enemy until they fire or move fast; they stay as they were to you and your allies
- Wreck guise (every Fray ground unit): while a Mirage covers it, the enemy sees a scrap heap in its place and its units do not pick it as a target by themselves; an explicit order to attack it still lands
- Project: four decoy vehicles appear where it stands and drive toward the nearest enemy structure for 45 seconds, each vanishing when an enemy comes within 150; reload 60 s

**Promotion cards:** Long Barrels, Hair Trigger, Welded Plating

**Strong against:** Ambushes · **Weak against:** Everything (unarmed) · **Counter:** Any combat unit

### Gnat {{art:u2050.Gnat}}

**Cost** {{rules:objects/u2050.Gnat/cost/money|money}} · **Kind** Aircraft · **Built at** Chop Shop · **Requires** Sky Rats

*Sky Rats only: available from the start.*

A one-seat scrap gyrocopter with a gun pod. It lifts straight off a Chop Shop pad, shoots ground and air, and has no ammo to rearm, so it never flies home. Shot down, it leaves a small wreck. The Sky Rats start with it.

- Light gun: hits ground targets and aircraft
- Rises from the Chop Shop and hovers; it has no ammo (a clip of 0 never empties), so it never flies off to rearm
- Leaves a wreck worth one eighth of its cost in scrap

**Promotion cards:** Armoured Gnats, Long Barrels, Hair Trigger, Hot Rotors, Rotor Plating, Spotter Gnats

**Strong against:** Harvesters, infantry, light vehicles · **Weak against:** Anti-air, any flak · **Counter:** Flak, Lumen-type anti-air

### Buzzard {{art:u2050.Buzzard}}

**Cost** {{rules:objects/u2050.Buzzard/cost/money|money}} · **Kind** Aircraft · **Built at** Chop Shop · **Requires** Sky Rats

*Sky Rats only: unlocked by a rank 2 promotion card.*

A slow two-rotor gyro bomber with a rack of three Ticks. It throws them at enemy vehicles and, in the air, builds a new Tick every 20 seconds. A general's card unlocks it.

- Carries three Ticks
- Launch: the Buzzard throws one of the Ticks it carries up to 250 away; the Tick clamps onto an enemy ground vehicle within 25 of where it lands, or lands free
- Restock: a new Tick comes aboard every 20 seconds while it carries fewer than three, free (10 seconds with Tick Racks)
- Slow and unarmed
- Leaves a wreck worth one eighth of its cost in scrap

**Promotion cards:** Long Barrels, Hair Trigger, Hot Rotors, Rotor Plating

**Strong against:** Vehicles · **Weak against:** Anti-air, any fighter · **Counter:** Flak, Lumen-type anti-air

## Buildings

### Hideout {{art:u2050.Hideout}}

**Cost** {{rules:objects/u2050.Hideout/cost/money|money}} · **Kind** Building · **Built by** Tinker · **Counts for victory**

Builds Tinkers and launches most special powers. Packs into a Caravan to move house.

- Builds Tinker
- Provides radar
- Hosts special powers
- Holds up to 15 hackers
- Packs into a Caravan in 6 seconds (half with Quick Hitch); its powers keep their remaining time and the Caravan unpacks back into a Hideout

**Upgraded by:** Fortified Structures ({{rules:upgrades/u2050.Upgrade_FortifiedStructures/cost/money|money}}), Quick Hitch ({{rules:upgrades/u2050.Upgrade_QuickHitch/cost/money|money}}), Scrambler II ({{rules:upgrades/u2050.Upgrade_ScramblerII/cost/money|money}})

**Researches:** Street Uplink ({{rules:upgrades/u2050.Upgrade_StreetUplink/cost/money|money}}), Scrambler I ({{rules:upgrades/u2050.Upgrade_ScramblerI/cost/money|money}}), Base Stealth ({{rules:upgrades/u2050.Upgrade_BaseStealth/cost/money|money}})

### Cache {{art:u2050.Cache}}

**Cost** {{rules:objects/u2050.Cache/cost/money|money}} · **Kind** Building · **Built by** Tinker · **Counts for victory**

Supply drop-off and Tinker production.

- Builds Tinker
- Supply drop-off
- Packs into a Caravan in 6 seconds (half with Quick Hitch); the Caravan unpacks back into a Cache

**Upgraded by:** Fortified Structures ({{rules:upgrades/u2050.Upgrade_FortifiedStructures/cost/money|money}}), Quick Hitch ({{rules:upgrades/u2050.Upgrade_QuickHitch/cost/money|money}})

### Snare Post {{art:u2050.SnarePost}}

**Cost** {{rules:objects/u2050.SnarePost/cost/money|money}} · **Kind** Building · **Built by** Tinker

Half-buried post that catches passing vehicles in a tether. It has no explosive: it pins the nearest enemy ground vehicle for a few seconds and does no damage.

- Stealthed
- Snare: every half second it pins the nearest enemy ground vehicle within 120 for 5 seconds, no damage; reload 15 seconds after a pin

**Upgraded by:** Fortified Structures ({{rules:upgrades/u2050.Upgrade_FortifiedStructures/cost/money|money}})

**Promotion cards:** Snare Web

### Camp {{art:u2050.Camp}}

**Cost** {{rules:objects/u2050.Camp/cost/money|money}} · **Kind** Building · **Built by** Tinker · **Counts for victory**

Trains Fray infantry and Ticks.

- Trains infantry and Ticks
- Packs back into an Ark in 6 seconds (half with Quick Hitch; only a Camp made by unpacking an Ark)
- Free Snare Post (Ghost Cell general): each Camp brings one Snare Post beside it while the owner has fewer free Posts than Camps

**Upgraded by:** Fortified Structures ({{rules:upgrades/u2050.Upgrade_FortifiedStructures/cost/money|money}}), Quick Hitch ({{rules:upgrades/u2050.Upgrade_QuickHitch/cost/money|money}})

**Changed by general:** Ghost Cell

### Workshop {{art:u2050.Workshop}}

**Cost** {{rules:objects/u2050.Workshop/cost/money|money}} · **Kind** Building · **Built by** Tinker · **Requires** Chop Shop · **Counts for victory**

Walled workshop where the Fray researches its best upgrades. It holds no soldiers.

- Fortified Structures upgrade
- Hard Cover upgrade
- Quick Hitch upgrade
- Tow Winch upgrade

**Researches:** Fortified Structures ({{rules:upgrades/u2050.Upgrade_FortifiedStructures/cost/money|money}}), Hard Cover ({{rules:upgrades/u2050.Upgrade_HardCover/cost/money|money}}), Tow Winch ({{rules:upgrades/u2050.Upgrade_TowWinch/cost/money|money}}), Quick Hitch ({{rules:upgrades/u2050.Upgrade_QuickHitch/cost/money|money}})

### Flak Nest {{art:u2050.FlakNest}}

**Cost** {{rules:objects/u2050.FlakNest/cost/money|money}} · **Kind** Building · **Built by** Tinker · **Requires** Cache

Sandbagged automated rocket turret that fires at aircraft and vehicles. It needs no soldiers.

- Automated turret firing rockets at air and ground

**Upgraded by:** Fortified Structures ({{rules:upgrades/u2050.Upgrade_FortifiedStructures/cost/money|money}})

**Promotion cards:** Long Barrels, Hair Trigger

**Researches:** Scrap Shrouds ({{rules:upgrades/u2050.Upgrade_ScrapShrouds/cost/money|money}})

### Hailstorm {{art:u2050.Hailstorm}}

**Cost** {{rules:objects/u2050.Hailstorm/cost/money|money}} · **Kind** Building · **Built by** Tinker · **Requires** Workshop

Launches a virus canister that crashes enemy machines in an area.

- Contagion: a computer virus that crashes enemy machines in an area and jumps between them

**Upgraded by:** Fortified Structures ({{rules:upgrades/u2050.Upgrade_FortifiedStructures/cost/money|money}})

### Chop Shop {{art:u2050.ChopShop}}

**Cost** {{rules:objects/u2050.ChopShop/cost/money|money}} · **Kind** Building · **Built by** Tinker · **Requires** Cache · **Counts for victory**

Workshop that welds Fray vehicles together from scrap, and sells the side's spare scrap for money.

- Builds vehicles
- Sell Scrap (toggle, off at the start): sells 10 scrap a second above a reserve of 300 for 0.3 money each

**Upgraded by:** Fortified Structures ({{rules:upgrades/u2050.Upgrade_FortifiedStructures/cost/money|money}})

**Changed by general:** Ghost Cell, Sky Rats, Wreckers

## Upgrades

- **Base Stealth** (Hideout, {{rules:upgrades/u2050.Upgrade_BaseStealth/cost/money|money}}): Enemies see the ground round it as a blur and cannot target what is inside until one of their units comes near. Lost with the building
- **Fortified Structures** (Workshop, {{rules:upgrades/u2050.Upgrade_FortifiedStructures/cost/money|money}}): Fray structures take about 25% less damage
- **Hard Cover** (Workshop, {{rules:upgrades/u2050.Upgrade_HardCover/cost/money|money}}): Fray soldiers inside a building are not killed by garrison-clearing attacks (a rail shot, flame). Without it they still survive the building's fall
- **Tow Winch** (Workshop, {{rules:upgrades/u2050.Upgrade_TowWinch/cost/money|money}}): The Bandit tows at 90% speed instead of 70%
- **Quick Hitch** (Workshop, {{rules:upgrades/u2050.Upgrade_QuickHitch/cost/money|money}}): Packing and unpacking take half the time: a Cache, a Caravan, an Ark and a Camp
- **Scrap Shrouds** (Flak Nest, {{rules:upgrades/u2050.Upgrade_ScrapShrouds/cost/money|money}}): Stealthed defences
- **Flak Pod** (a scrap kit, fitted for scrap): Refit beside a Chop Shop, War Rig or Tinker: a Rattler or a War Rig gets an anti-air gun beside its cannon; a Hail keeps its flak gun
- **Plow** (a scrap kit, fitted for scrap): Refit beside a Chop Shop, War Rig or Tinker: a Magpie or a War Rig takes 40 percent less damage from shooters in its front arc
- **Weld Rig** (a scrap kit, fitted for scrap): Refit beside a Chop Shop, War Rig or Tinker: the unit repairs itself, and the vehicles within 90 of it, 5 health a second
- **Street Uplink** (Hideout, {{rules:upgrades/u2050.Upgrade_StreetUplink/cost/money|money}}): Unlocks the Street Hack: hackers inside the headquarters hack one enemy. Bought once; the hack is ready as soon as it completes
- **Scrambler I** (Hideout, {{rules:upgrades/u2050.Upgrade_ScramblerI/cost/money|money}}): Hacks against you last 25% shorter (firewall)
- **Scrambler II** (Hideout, {{rules:upgrades/u2050.Upgrade_ScramblerII/cost/money|money}}): Second step of the Scrambler button: hacks against you last another 25% shorter

## Powers

- **Contagion** (from Hailstorm): A computer virus that crashes enemy machines in an area and jumps between them: an infected vehicle, drone or robot shuts down for 3 seconds and takes 20 damage a second for 12 seconds, and passes it to up to 2 more machines within 80 each second, 4 jumps at most. Soldiers, structures and your own machines are untouched; a Faraday field stops the shutdown but not the damage. Fired from the Hailstorm. Recharge 3.5 minutes
- **Street Hack** (needs Street Uplink ({{rules:upgrades/u2050.Upgrade_StreetUplink/cost/money|money}}); from Hideout): Hackers inside the headquarters (1 s each, up to 15 s) hack one enemy: a type of their buildings goes dark, or a share of their cash is taken. Cooldown 3 minutes
- **Scrap Rain** (promotion card: rank 2 for GhostCell and SkyRats and Standard and Wreckers; from Hideout): Five scrap piles (60 scrap each) land at a point and lie there like wrecks for Tinkers to take. Cooldown 90 seconds
- **Ghost Army** (promotion card: rank 2 for GhostCell and SkyRats and Standard, rank 3 for Wreckers; from Hideout): Ten decoy vehicles appear at a point and drive toward the nearest enemy structure for 45 seconds. They can be targeted like vehicles (any hit makes one vanish) and cannot shoot, and each one vanishes when an enemy comes within 150. Cooldown 3 minutes
- **Bolt-on** (promotion card: rank 2 for Wreckers, rank 3 for GhostCell and SkyRats and Standard; from Hideout): Repairs your vehicles within 150 of a point over 5 seconds, paid from scrap: 1 scrap for every 10 health restored. Refused below 50 scrap; it stops when scrap runs out. Cooldown 60 seconds
- **Scrap Detonation** (promotion card: rank 5 for Wreckers; from Hideout): Wreckers capstone. Every wreck within 250 of a point blows up: each makes a blast of 150 damage in a radius of 50 that hurts enemies only, then is gone. Scrap Rain piles count as wrecks. Cooldown 4 minutes
- **Turncoat** (promotion card: rank 5 for GhostCell; from Hideout): Ghost Cell capstone. Up to six enemy ground vehicles within 200 of a point and below a third of their health switch to you for good, the weakest first. Aircraft and soldiers are untouched. Cooldown 5 minutes
- **Project** (from Mirage): A Mirage makes four decoy vehicles where it stands. They drive toward the nearest enemy structure for 45 seconds, can be targeted like vehicles (any hit makes one vanish), cannot shoot, and each vanishes when an enemy comes within 150. Cooldown 1 minute
- **Locust Run** (promotion card: rank 5 for SkyRats; from Hideout): Draw a line of 120 to 600: ten Gnats arrive from the map edge, fly it in trail, fire their guns along it and leave. They can be shot down on the way. Sky Rats capstone card. Cooldown 5 minutes

## Support

- **Tank Trap** (Structure, from Tinker): Stops vehicles; infantry walk through
