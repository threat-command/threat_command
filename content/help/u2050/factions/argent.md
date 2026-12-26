---
title: Argent
group: factions
order: 1
generated: from docs/skins/2050/argent.json and the built rules by `npm run content -- build`; edit the design file or the rules, not this page
---

# Argent

A wealthy high-tech coalition that fights with few, expensive, precise units. Drones go everywhere with it, its air power is the best in the game, and its defences are missile and rail batteries. Its units fight in the Mesh: around the Command Hub, Relay Pylons, Kites and the Forward Relay (wherever it stands) they shoot 25% farther, and the Conductor's drones only attack inside it. A Relay Pylon joins within 400 of the Hub; a Kite joins within 400 of the Hub or of a joined pylon, so it carries the Mesh one hop past the last pylon (and no further: not through another Kite). It wins by trading well and loses badly when it trades evenly.

## Generals

Before a match you pick a general for Argent, or stay with Standard. The general decides which units you can build, gives your whole army a lean toward one way of fighting, and has its own set of promotion cards (see Promotions below). Your opponents see which general you picked, and it cannot change during the match. A computer player set to Random draws one of the generals when the game starts and keeps it hidden. [Ranks and powers](help:ranks) explains how you earn promotions.

**Standard**

No general. The plain faction and the best choice for a first game.

**Starts with** the whole roster, and none of the units only a general adds · **Gives up** nothing · **Tilt** none

**Skyward**

Air first: cheap interceptors and an armed flying Mesh node, tougher aircraft that rearm faster, dearer ground vehicles.

**Starts with** Talon and Stratos · **Gives up** Vigil, Longbow and Kite

How it leans:

- Aircraft: health +15%
- Ground vehicles: price {{rules:upgrades/u2050.Upgrade_GeneralSkyward/playerEffects/cost/0/percent|change}}
- Aircraft rearm speed {{rules:upgrades/u2050.Upgrade_GeneralSkyward/playerEffects/factors/air.rearm|factor}}

**Hardlight**

Fortress: armed Relay Pylons and a Canopy over the base, cheaper and faster defences, dearer aircraft.

**Starts with** no new unit · **Promotion cards add** Canopy (rank 2 card) · **Gives up** Comet and Shade

How it leans:

- Base defences, walls and Relay Pylons: price {{rules:upgrades/u2050.Upgrade_GeneralHardlight/playerEffects/cost/0/percent|change}}
- Aircraft: price {{rules:upgrades/u2050.Upgrade_GeneralHardlight/playerEffects/cost/1/percent|change}}
- Base defences, walls and Relay Pylons: build time {{rules:upgrades/u2050.Upgrade_GeneralHardlight/playerEffects/buildTime/0/percent|change}}
- Relay Pylon gets Live Mesh: carries a light arc gun against infantry and drones

**Netrunner**

The Mesh at the front: a Forward Relay truck and the Rookery, a wider and stronger Mesh, cheaper hackers and scouts.

**Starts with** Forward Relay · **Promotion cards add** Rookery (rank 2 card) · **Gives up** Vigil and Needle

How it leans:

- Hush, Kite and Cipher: price {{rules:upgrades/u2050.Upgrade_GeneralNetrunner/playerEffects/cost/0/percent|change}}
- Mesh reach {{rules:upgrades/u2050.Upgrade_GeneralNetrunner/playerEffects/factors/mesh.reach|factor}}
- Mesh range bonus {{rules:upgrades/u2050.Upgrade_GeneralNetrunner/playerEffects/factors/mesh.bonus|factor}}

## Promotions

Each rank from the second to the fifth gives you one promotion point, and a card costs it. At every rank you are offered three cards and keep **one**: the other two are gone for the match, so pick for the army you are building. The cards depend on your general. A card is a power, a unit or a lasting bonus for your whole army. [Ranks and powers](help:ranks) has the rank thresholds and how the cards are picked.

**Standard promotions**

**Rank 2: keep one of three**

- **Relay Drop**: Call down a Relay Pylon and two Kites; the pylon is a Mesh node for 90 seconds. Cooldown 2 minutes.
- **Blind**: Enemies within 200 of the point see a quarter as far and shoot half as far for 10 seconds. Cooldown 1 minute.
- **Wide Mesh**: The Mesh reaches 25% further than before.

**Rank 3: keep one of three**

- **Hardline**: Draw a hard-light wall up to 400 long: it blocks enemy units and shells for 20 seconds. Cooldown 90 seconds.
- **Recall**: Send up to 6 selected units back to the Command Hub at once. Cooldown 90 seconds.
- **Veteran Crews**: Ground vehicles you build start Veteran: 15% more health, 10% faster fire.

**Rank 4: keep one of three**

- **Hardened Plating**: Ground vehicles and infantry have 10% more health.
- **Long Optics**: Every weapon reaches 10% further.
- **Rapid Assembly**: Units take 20% less time to build.

**Rank 5: keep one of three**

- **Linked Fire**: The Mesh's range bonus is twice as big: units in the Mesh shoot 50% farther instead of 25%.
- **Field Command**: Every unit you build starts Veteran: 15% more health, 10% faster fire.
- **Overclock**: Every weapon fires 15% faster.

**Skyward promotions**

**Rank 2: keep one of three**

- **Overwatch**: The Stratos's Mesh reaches 25% further and its guns with it.
- **Blind**: Enemies within 200 of the point see a quarter as far and shoot half as far for 10 seconds. Cooldown 1 minute.
- **Hot Pads**: Aircraft rearm a further 25% faster.

**Rank 3: keep one of three**

- **Relay Drop**: Call down a Relay Pylon and two Talons; the pylon is a Mesh node for 90 seconds. Cooldown 2 minutes.
- **Ace Wings**: Aircraft you build start Veteran: 15% more health, 10% faster fire.
- **Long Pods**: Aircraft weapons reach 15% further.

**Rank 4: keep one of three**

- **Recall**: Send up to 6 selected units back to the Command Hub at once. Cooldown 90 seconds.
- **Strafing Runs**: Aircraft deal 15% more damage.
- **Air Superiority**: Talons and Shrikes have 20% more health.

**Rank 5: keep one of three**

- **Strike Corridor**: Draw a line of 120 to 600: three Comets bomb along it, untouchable until their first bomb drops, then leave. Cooldown 5 minutes.
- **Sky Fortress**: Aircraft have 25% more health.
- **Endless Sorties**: Aircraft take 40% less time to build.

**Hardlight promotions**

**Rank 2: keep one of three**

- **Canopy**: Unlocks the Canopy at the Foundry: a carrier that raises a hard-light dome (600 shield) over its friends ($1,100).
- **Hardline**: Draw a hard-light wall up to 400 long: it blocks enemy units and shells for 20 seconds. Cooldown 90 seconds.
- **Overcharged Pylons**: Relay Pylon arc guns deal 25% more damage.

**Rank 3: keep one of three**

- **Recall**: Send up to 6 selected units back to the Command Hub at once. Cooldown 90 seconds.
- **Bulwark**: Defences have 20% more health.
- **Wide Mesh**: The Mesh reaches 25% further than before.

**Rank 4: keep one of three**

- **Blind**: Enemies within 200 of the point see a quarter as far and shoot half as far for 10 seconds. Cooldown 1 minute.
- **Hard-light Plating**: Ground vehicles and structures have 10% more health.
- **Rapid Fortification**: Defences take a further 30% less time to build.

**Rank 5: keep one of three**

- **Stand Fast**: For 30 seconds every wall and dome you own has double health. Cooldown 5 minutes.
- **Fortress Grid**: Defences reach 25% further.
- **Last Line**: Defences have 30% more health.

**Netrunner promotions**

**Rank 2: keep one of three**

- **Rookery**: Unlocks the Rookery at the Foundry: a carrier with four attack drones that replace themselves ($1,450).
- **Relay Drop**: Call down a Relay Pylon and two Kites; the pylon is a Mesh node for 90 seconds. Cooldown 2 minutes.
- **Deep Mesh**: The Mesh's range bonus is 50% bigger than it was.

**Rank 3: keep one of three**

- **Blind**: Enemies within 200 of the point see a quarter as far and shoot half as far for 10 seconds. Cooldown 1 minute.
- **Ghost Signals**: The Hush, the Kite and the Cipher take 30% less time to build.
- **Drone Plating**: Drones and Conductors have 25% more health.

**Rank 4: keep one of three**

- **Recall**: Send up to 6 selected units back to the Command Hub at once. Cooldown 90 seconds.
- **Rapid Fabrication**: Drones are replaced twice as fast.
- **Wide Mesh**: The Mesh reaches 25% further than before.

**Rank 5: keep one of three**

- **Total Network**: For 30 seconds every unit you own counts as linked to the Mesh, wherever it stands. Cooldown 4 minutes.
- **Swarm Doctrine**: Drones deal 20% more damage.
- **Full Spectrum**: The Mesh reaches 50% further than before.

## Units

### Warden {{art:u2050.Warden}}

**Cost** {{rules:objects/u2050.Warden/cost/money|money}} · **Kind** Infantry · **Built at** Muster Point

Soldier in a light powered exoframe with a smart carbine. Cheap, fast to train, and the backbone of every Argent push and garrison.

- Garrisons buildings and rides in transports
- Captures neutral buildings
- Brace: kneels behind a hard-light shield that stops direct fire from the front, and cannot move while braced

**Promotion cards:** Hardened Plating, Long Optics, Overclock

**Strong against:** Infantry · **Weak against:** Vehicles, area damage, flame · **Counter:** Any anti-infantry vehicle

### Lancer {{art:u2050.Lancer}}

**Cost** {{rules:objects/u2050.Lancer/cost/money|money}} · **Kind** Infantry · **Built at** Muster Point

Carries a shoulder launcher of fire-and-forget smart missiles. Overwatch turns it into a sentry against aircraft and an ambusher of vehicles: left standing, its first missile at the first vehicle into range does double damage.

- Smart missiles hit ground vehicles and aircraft
- Overwatch: fires only at aircraft and vehicles while on, its first shot after 3 seconds without firing does double damage, and any order turns it off

**Promotion cards:** Hardened Plating, Long Optics, Overclock

**Strong against:** Vehicles, helicopters · **Weak against:** Infantry, snipers · **Counter:** Wardens, Needle

### Wraith {{art:u2050.Wraith}}

**Cost** {{rules:objects/u2050.Wraith/cost/money|money}} · **Kind** Infantry · **Built at** Muster Point · **Requires** Ops Center

Elite operative in an adaptive-camouflage suit. Slips into bases unseen, as long as it stands still.

- Invisible while standing still: visible when it moves or a detector is near
- Blink: teleports to a visible, standable point within 200, over walls and cliffs
- Override: an enemy defence within 180 is the Wraith's for 20 seconds and fires on its owner
- Limit one per player

**Promotion cards:** Hardened Plating, Long Optics, Overclock

**Strong against:** Infantry · **Weak against:** Stealth detection, vehicles, Kite drones · **Counter:** Detectors plus any anti-infantry fire

### Needle {{art:u2050.Needle}}

**Cost** {{rules:objects/u2050.Needle/cost/money|money}} · **Kind** Infantry · **Built at** Muster Point · **Requires** Ops Center

*Not fielded by Netrunner.*

Rail-rifle marksman who kills infantry in one shot from beyond their sight range.

- One-shot kill on infantry at very long range
- Invisible while standing still: visible when it moves or a detector is near
- Rail round pierces up to 3 infantry in a line
- Each shot also kills one occupant of an enemy garrisoned building, leaving the building unharmed

**Promotion cards:** Hardened Plating, Long Optics, Overclock

**Strong against:** Infantry at range · **Weak against:** Vehicles, aircraft · **Counter:** Fast vehicles, Kite drones

### Conductor {{art:u2050.Conductor}}

**Cost** {{rules:objects/u2050.Conductor/cost/money|money}} · **Kind** Infantry · **Built at** Muster Point · **Requires** Ops Center

Operator whose weapon is a cluster of small attack drones. He picks targets; the drones swarm them and are rebuilt over time when shot down. Kill him and the swarm falls.

- Keeps 4 attack drones alive, rebuilding one every 10 seconds
- Drones follow him, guard him and attack his target
- Drones attack only inside the Mesh and fly back to him outside it
- Drones drop when he dies
- Swarm Expansion upgrade

**Upgraded by:** Swarm Expansion ({{rules:upgrades/u2050.Upgrade_SwarmExpansion/cost/money|money}})

**Promotion cards:** Drone Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Infantry · **Weak against:** Fast anti-infantry fire, snipers · **Counter:** Gattling-style vehicles, Needle

### Mason {{art:u2050.Mason}}

**Cost** {{rules:objects/u2050.Mason/cost/money|money}} · **Kind** Vehicle · **Built at** Command Hub

Tracked fabricator that prints structures on site with a folding gantry arm. Also repairs buildings.

- Builds and repairs structures

**Promotion cards:** Hard-light Plating, Hardened Plating

**Strong against:** None (unarmed) · **Weak against:** Everything · **Counter:** Any combat unit

### Sabre {{art:u2050.Sabre}}

**Cost** {{rules:objects/u2050.Sabre/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry

Fast, well-armoured tank with a coilgun. The default answer to enemy armour.

- Aegis: a shield of 150 absorbs weapon damage before health and recharges 50 a second after 6 seconds out of fire

**Promotion cards:** Hard-light Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Vehicles · **Weak against:** Massed anti-vehicle infantry, aircraft · **Counter:** Lancer-type infantry, gunships

### Longbow {{art:u2050.Longbow}}

**Cost** {{rules:objects/u2050.Longbow/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry · **Requires** Ops Center

*Not fielded by Skyward.*

Eight-wheel launcher that lobs loitering munitions far behind enemy lines. Devastating against bases, helpless up close.

- Very long range attack on ground targets
- Munitions can be shot down by point-defence

**Promotion cards:** Hard-light Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Structures, static defences, slow groups · **Weak against:** Anything that closes the distance, point-defence lasers · **Counter:** Fast raiders, aircraft

### Dart {{art:u2050.Dart}}

**Cost** {{rules:objects/u2050.Dart/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry

Autonomous six-wheeler that carries three infantry who can fire out of it. Light gun, high speed.

- Carries 3 infantry; passengers fire from inside
- Sensor Stake: drops a Mesh node for 20 seconds where it stands
- Tungsten Rounds (upgrade): a heavier gun, much harder on infantry and some use against tanks

**Upgraded by:** Tungsten Rounds ({{rules:upgrades/u2050.Upgrade_TungstenRounds/cost/money|money}})

**Promotion cards:** Hard-light Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Infantry, scouting · **Weak against:** Tanks · **Counter:** Sabre-class tanks

### Mender {{art:u2050.Mender}}

**Cost** {{rules:objects/u2050.Mender/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry

Medical carrier that heals infantry inside and around it.

- Heals nearby friendly units and the infantry carried inside (carries 3)
- Recall: puts the carried infantry out at the exit of the nearest own Muster Point

**Promotion cards:** Hard-light Plating, Hardened Plating

**Strong against:** Support · **Weak against:** Everything; unarmed · **Counter:** Any combat unit

### Vigil {{art:u2050.Vigil}}

**Cost** {{rules:objects/u2050.Vigil/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry · **Requires** Ops Center

*Not fielded by Skyward or Netrunner.*

Heavier tank whose roof laser shoots down missiles and shells aimed at friendly units within 200 of it. It guards its neighbours, not itself.

- Projector: a hard-light wall 30 ahead for 15 seconds that blocks movement and shells

**Promotion cards:** Hard-light Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Vehicles, missile-heavy armies · **Weak against:** Aircraft, cost · **Counter:** Gunships, massed cheap units

### Canopy {{art:u2050.Canopy}}

**Cost** {{rules:objects/u2050.Canopy/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry · **Requires** Hardlight

*Hardlight only: unlocked by a rank 2 promotion card.*

Armoured emitter carrier that raises a hard-light dome over itself and the friends round it. The dome takes the fire aimed at them out of one shared charge, stops missiles and shells at its surface, and recharges once the shooting stops.

- Dome: a hard-light dome over the unit and the friends within 110 soaks the weapon damage enemies aim at them out of a shared pool of 600 (recharging 60 a second after 5 seconds out of fire) and stops every missile and shell that enters it, each costing the pool 60

**Promotion cards:** Hard-light Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Armies under missile and artillery fire · **Weak against:** Sustained fire, flamers and other area damage that outlast the charge, aircraft · **Counter:** Mass fire on one spot; kill the Canopy

### Kite {{art:u2050.Kite}}

**Cost** {{rules:objects/u2050.Kite/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry

*Not fielded by Skyward.*

Hovering sensor platform that spots stealthed units and extends vision. Stealthed while not moving.

- Stealthed while stationary
- Mesh node: +25% weapon range for its side's units within 250, while it stands within 400 of the Command Hub or of a Relay Pylon that is itself joined to the Mesh (one hop past the last pylon, never through another Kite)

**Promotion cards:** Hard-light Plating, Hardened Plating

**Strong against:** Stealth units, scouting · **Weak against:** Anti-air fire (it flies) · **Counter:** Anything that can see it

### Lumen {{art:u2050.Lumen}}

**Cost** {{rules:objects/u2050.Lumen/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry

Shreds aircraft with twin lasers. With no aircraft near, the same lasers shoot down shells and rockets aimed at it or a friend, so it is never idle against an army without wings.

- Twin anti-air lasers
- Beam chains to up to 3 aircraft within 120 of the last one hit, at 100, 75 and 50% damage
- Point defence: while no enemy aircraft is within 230 it shoots down shells, rockets and missiles aimed at itself or a friend within 230; it engages drones either way

**Promotion cards:** Hard-light Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Aircraft · **Weak against:** Ground vehicles in direct combat · **Counter:** Sabre-class tanks

### Hush {{art:u2050.Hush}}

**Cost** {{rules:objects/u2050.Hush/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry

Directed-energy emitter on a compact tracked hull. It carries no gun: it jams enemy defences near it, and they shoot 30% shorter.

- Jams enemy defences: structures that shoot within 200 lose 30% of their range
- Pulse: silences every enemy object within 200 for 5 seconds; a silenced one starts no unit ability, and an aura or field it is the source of (a Herald's, a Kiln defence's scorch, a heal field) gives nothing; reload 60 s
- Unarmed

**Promotion cards:** Hard-light Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Defences (shortens their range) · **Weak against:** Everything; no weapon · **Counter:** Anything that shoots it

### Ferry {{art:u2050.Ferry}}

**Cost** {{rules:objects/u2050.Ferry/cost/money|money}} · **Kind** Aircraft · **Built at** Depot

Tiltrotor that hauls supplies to the Depot, flying over anything in its way. It carries nothing else.

- Harvests supplies and flies them to the Depot

**Upgraded by:** Logistics AI ({{rules:upgrades/u2050.Upgrade_LogisticsAI/cost/money|money}})

**Strong against:** None (unarmed) · **Weak against:** Anti-air · **Counter:** Any anti-air

### Shrike {{art:u2050.Shrike}}

**Cost** {{rules:objects/u2050.Shrike/cost/money|money}} · **Kind** Aircraft · **Built at** Flight Deck

Unmanned jet that fires a missile salvo at air or ground targets. It never flies home for ammo: inside the Mesh it reloads in flight.

- Missile salvo against air and ground targets
- Never flies home for ammo: inside the Mesh and in the air it regains one round every 5 seconds
- Seeker Missiles upgrade

**Upgraded by:** Ablative Airframes ({{rules:upgrades/u2050.Upgrade_AblativeAirframes/cost/money|money}}), Seeker Missiles ({{rules:upgrades/u2050.Upgrade_SeekerMissiles/cost/money|money}})

**Promotion cards:** Air Superiority, Long Optics, Long Pods, Overclock, Sky Fortress, Strafing Runs

**Changed by general:** Skyward

**Strong against:** Aircraft, vehicles · **Weak against:** Anti-air while rearming · **Counter:** Anti-air defences

### Mantis {{art:u2050.Mantis}}

**Cost** {{rules:objects/u2050.Mantis/cost/money|money}} · **Kind** Aircraft · **Built at** Flight Deck

Hovering gunship with a chin cannon that hunts vehicles and infantry.

- Chin cannon
- Can hover and hold position
- Perch: lands where it is and stands as a ground target with 40 percent more weapon range, and any order that moves it lifts it again

**Upgraded by:** Ablative Airframes ({{rules:upgrades/u2050.Upgrade_AblativeAirframes/cost/money|money}})

**Promotion cards:** Long Optics, Long Pods, Overclock, Sky Fortress, Strafing Runs

**Changed by general:** Skyward

**Strong against:** Vehicles, infantry · **Weak against:** Anti-air · **Counter:** Lumen-type anti-air

### Comet {{art:u2050.Comet}}

**Cost** {{rules:objects/u2050.Comet/cost/money|money}} · **Kind** Aircraft · **Built at** Flight Deck · **Requires** Ops Center

*Not fielded by Hardlight.*

On a bombing order it cannot be targeted or damaged from take-off until its first bomb leaves (never longer than 33 seconds), drops one heavy bomb, and is an ordinary target on the way home. Protected again on its next bombing sortie.

- Cannot be targeted or damaged while it is on a bombing order (an attack, a hunt or a line run), from take-off until its first bomb leaves, and for no more than 33 seconds of a sortie; a move, guard or stop order gives no cover, and it is an ordinary target from the first bomb until it lands
- One heavy bomb per sortie
- Line run: draw a line up to 1600 long and it flies it at attack speed, dropping six bombs evenly along it; it takes no orders until the end of the line, then goes home to reload

**Upgraded by:** Ablative Airframes ({{rules:upgrades/u2050.Upgrade_AblativeAirframes/cost/money|money}})

**Promotion cards:** Long Optics, Long Pods, Overclock, Sky Fortress, Strafing Runs

**Changed by general:** Skyward

**Strong against:** Structures, defences · **Weak against:** Anti-air on the return flight · **Counter:** Anti-air near its target

### Shade {{art:u2050.Shade}}

**Cost** {{rules:objects/u2050.Shade/cost/money|money}} · **Kind** Aircraft · **Built at** Flight Deck

*Not fielded by Hardlight.*

Faceted flying wing that is invisible until it fires. Its strike releases four loitering munitions that hang over the target and dive on whatever moves under them.

- Stealthed unless firing
- Its strike releases 4 loitering munitions. Each hovers up to 20 s, then dives on the nearest visible enemy ground unit within 150, or vanishes with no blast

**Upgraded by:** Ablative Airframes ({{rules:upgrades/u2050.Upgrade_AblativeAirframes/cost/money|money}}), Seeker Missiles ({{rules:upgrades/u2050.Upgrade_SeekerMissiles/cost/money|money}})

**Promotion cards:** Long Optics, Long Pods, Overclock, Sky Fortress, Strafing Runs

**Changed by general:** Skyward

**Strong against:** Ground units that gather or arrive near a struck spot · **Weak against:** Stealth detection, point defence · **Counter:** Detectors with anti-air

### Cipher {{art:u2050.Cipher}}

**Cost** {{rules:objects/u2050.Cipher/cost/money|money}} · **Kind** Infantry · **Built at** Muster Point

Network operator who rides inside the Command Hub and lends it a second of hacking for each head. Unarmed.

- Hacks from inside the Command Hub
- Unarmed
- Invisible while standing still: visible when it moves or a detector is near
- Taps an enemy structure: goes inside and stays; the Command Hub shells that structure about every 10 s while the Tap lives
- Clears enemy Taps from your buildings it stands beside or inside

**Promotion cards:** Hardened Plating

**Strong against:** Enemy structures (shelled from inside) · **Weak against:** Everything in the open; no weapon · **Counter:** Any combat unit

### Forward Relay {{art:u2050.ForwardRelay}}

**Cost** {{rules:objects/u2050.ForwardRelay/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry · **Requires** Netrunner

*Netrunner only: available from the start.*

Armoured relay truck that carries the drone network to the front: a tall sensor mast that sees far and finds stealthed units, a repair arm for the vehicles around it, a point-defence laser for missiles and shells and a light arc gun. It is a Mesh anchor of its own.

- Only Netrunner commanders can build it
- Detects stealthed units in a wide radius
- Repairs nearby vehicles and infantry
- Mesh anchor: always projects the Mesh around itself, wherever it stands
- Point defence: shoots down incoming missiles and shells
- Arc gun against infantry and drones

**Promotion cards:** Hard-light Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Stealthed units (finds them) · **Weak against:** Anything armed · **Counter:** Kill it before the army it supports

### Talon {{art:u2050.Talon}}

**Cost** {{rules:objects/u2050.Talon/cost/money|money}} · **Kind** Aircraft · **Built at** Flight Deck · **Requires** Skyward

*Skyward only: available from the start.*

Small, fast, cheap jet drone that hunts aircraft with a pair of missiles and strafes infantry and light vehicles with its nose gun. Frail, and it must fly home to reload. Only the Skyward general fields it.

- Two air-to-air missiles that hit aircraft only
- Nose gun against ground targets, best against infantry and light units
- Flies home to reload

**Upgraded by:** Ablative Airframes ({{rules:upgrades/u2050.Upgrade_AblativeAirframes/cost/money|money}})

**Promotion cards:** Air Superiority, Long Optics, Long Pods, Overclock, Sky Fortress, Strafing Runs

**Strong against:** Aircraft, infantry · **Weak against:** Anti-air, armoured vehicles · **Counter:** Lumen-type anti-air

### Stratos {{art:u2050.Stratos}}

**Cost** {{rules:objects/u2050.Stratos/cost/money|money}} · **Kind** Aircraft · **Built at** Flight Deck · **Requires** Skyward

*Skyward only: available from the start.*

Hovering aircraft that carries the Mesh with it and sees hidden units. Aircraft and troops under it are linked to the Mesh wherever it flies, with or without a ground node, and lose the link when it leaves or dies; its two light guns defend it and the units under it against infantry and drones, never aircraft. Only the Skyward general fields it, from the start, and Skyward gives up the Kite.

- Mesh anchor: always projects the Mesh around itself, wherever it flies
- Sees hidden units
- Two light guns on a turret, against ground targets and drones

**Upgraded by:** Ablative Airframes ({{rules:upgrades/u2050.Upgrade_AblativeAirframes/cost/money|money}})

**Promotion cards:** Long Optics, Long Pods, Overclock, Overwatch, Sky Fortress, Strafing Runs

**Strong against:** Infantry and drones; linking units far from any ground node · **Weak against:** Anti-air fire: its guns cannot answer aircraft · **Counter:** Kill it, and the units it links lose the Mesh

### Rookery {{art:u2050.Rookery}}

**Cost** {{rules:objects/u2050.Rookery/cost/money|money}} · **Kind** Vehicle · **Built at** Foundry · **Requires** Ops Center and Netrunner

*Netrunner only: unlocked by a rank 2 promotion card.*

Large carrier truck with a launch bay for four attack drones. The drones launch at once, swarm whatever the Rookery is shooting at and are rebuilt in the bay after a short delay. Kill the carrier and the swarm falls. Only the Netrunner general fields it.

- Launches 4 attack drones from its bay, rebuilding one every 8 seconds
- Drones follow it, guard it and attack its target
- Drones attack only inside the Mesh and fly back to it outside it
- Drones drop when it is destroyed

**Promotion cards:** Hard-light Plating, Hardened Plating, Long Optics, Overclock

**Strong against:** Infantry, light vehicles, units in cover · **Weak against:** Fast anti-infantry fire, anything that reaches the carrier · **Counter:** Kill the carrier, then the swarm falls

## Buildings

### Command Hub {{art:u2050.CommandHub}}

**Cost** {{rules:objects/u2050.CommandHub/cost/money|money}} · **Kind** Building · **Built by** Mason · **Counts for victory**

Builds Masons and launches most special powers. Losing it hurts.

- Builds Mason
- Provides radar
- Hosts special powers
- Holds up to 15 hackers
- Mesh node: +25% weapon range for its side's units within 250, while it stands within 400 of the Command Hub

**Upgraded by:** Mesh Firewall II ({{rules:upgrades/u2050.Upgrade_MeshFirewallII/cost/money|money}})

**Promotion cards:** Hard-light Plating, Long Optics, Overclock

**Researches:** Mesh Uplink ({{rules:upgrades/u2050.Upgrade_MeshUplink/cost/money|money}}), Mesh Firewall I ({{rules:upgrades/u2050.Upgrade_MeshFirewallI/cost/money|money}}), Base Stealth ({{rules:upgrades/u2050.Upgrade_BaseStealth/cost/money|money}})

### Fusion Plant {{art:u2050.FusionPlant}}

**Cost** {{rules:objects/u2050.FusionPlant/cost/money|money}} · **Kind** Building · **Built by** Mason · **Counts for victory**

Compact fusion reactor. Plasma Injectors upgrade adds output.

- Provides power
- Plasma Injectors (upgrade): more power

**Promotion cards:** Hard-light Plating

**Researches:** Plasma Injectors ({{rules:upgrades/u2050.Upgrade_PlasmaInjectors/cost/money|money}})

### Muster Point {{art:u2050.MusterPoint}}

**Cost** {{rules:objects/u2050.MusterPoint/cost/money|money}} · **Kind** Building · **Built by** Mason · **Requires** Fusion Plant · **Counts for victory**

Trains all Argent infantry.

- Trains infantry

**Promotion cards:** Hard-light Plating

**Changed by general:** Netrunner

**Researches:** Swarm Expansion ({{rules:upgrades/u2050.Upgrade_SwarmExpansion/cost/money|money}})

### Foundry {{art:u2050.Foundry}}

**Cost** {{rules:objects/u2050.Foundry/cost/money|money}} · **Kind** Building · **Built by** Mason · **Requires** Muster Point · **Counts for victory**

Prints and assembles vehicles.

- Builds vehicles

**Promotion cards:** Hard-light Plating

**Changed by general:** Hardlight, Netrunner, Skyward

**Researches:** Tungsten Rounds ({{rules:upgrades/u2050.Upgrade_TungstenRounds/cost/money|money}})

### Flight Deck {{art:u2050.FlightDeck}}

**Cost** {{rules:objects/u2050.FlightDeck/cost/money|money}} · **Kind** Building · **Built by** Mason · **Requires** Depot · **Counts for victory**

Builds aircraft and rearms up to four at a time; holds ten aircraft, the rest wait their turn. Mantis do not count toward the ten and are never refused.

- Builds aircraft
- Rearms Shades and Comets
- Seeker Missiles upgrade

**Promotion cards:** Hard-light Plating

**Changed by general:** Hardlight, Skyward

**Researches:** Seeker Missiles ({{rules:upgrades/u2050.Upgrade_SeekerMissiles/cost/money|money}}), Ablative Airframes ({{rules:upgrades/u2050.Upgrade_AblativeAirframes/cost/money|money}})

### Depot {{art:u2050.Depot}}

**Cost** {{rules:objects/u2050.Depot/cost/money|money}} · **Kind** Building · **Built by** Mason · **Requires** Fusion Plant · **Counts for victory**

Receives supplies from Ferries; builds Ferries.

- Builds Ferry
- Supply drop-off

**Promotion cards:** Hard-light Plating

### Drop Pad {{art:u2050.DropPad}}

**Cost** {{rules:objects/u2050.DropPad/cost/money|money}} · **Kind** Building · **Built by** Mason · **Requires** Depot · **Counts for victory**

Sells the power you do not use: every ten seconds it pays money for each point of spare power.

- Exchange: every 10 seconds pays 10 money for each point of the owner's spare power, counting at most 13 points, once for all of the owner's Drop Pads, and nothing while it is disabled

**Promotion cards:** Hard-light Plating

### Ops Center {{art:u2050.OpsCenter}}

**Cost** {{rules:objects/u2050.OpsCenter/cost/money|money}} · **Kind** Building · **Built by** Mason · **Requires** Foundry · **Counts for victory**

Researches top-tier upgrades.

- Most global upgrades

**Promotion cards:** Hard-light Plating

**Researches:** Seer Lenses ({{rules:upgrades/u2050.Upgrade_SeerLenses/cost/money|money}}), Capacitor Banks ({{rules:upgrades/u2050.Upgrade_CapacitorBanks/cost/money|money}}), Logistics AI ({{rules:upgrades/u2050.Upgrade_LogisticsAI/cost/money|money}})

### Interceptor {{art:u2050.Interceptor}}

**Cost** {{rules:objects/u2050.Interceptor/cost/money|money}} · **Kind** Building · **Built by** Mason · **Requires** Muster Point

Capacitor battery: a missile box that fires a clip of four at air and ground targets, then recharges slowly. It also spends missiles from the clip on enemy shells and missiles aimed at itself or a friend nearby: one missile each, so a full clip stops four and an empty one stops nothing until the clip recharges (5 seconds).

- Missiles against air and ground
- Point defence: spends one missile of its clip to shoot down a shell or missile aimed at it or at a friend within 240; a partly spent clip does not refill until it is emptied, and no missile is held back for ground targets
- Capacitor Banks (upgrade): a clip of six

**Upgraded by:** Capacitor Banks ({{rules:upgrades/u2050.Upgrade_CapacitorBanks/cost/money|money}})

**Promotion cards:** Bulwark, Fortress Grid, Hard-light Plating, Last Line, Long Optics, Overclock

### Rail Battery {{art:u2050.RailBattery}}

**Cost** {{rules:objects/u2050.RailBattery/cost/money|money}} · **Kind** Building · **Built by** Mason · **Requires** Ops Center

Armoured bunker with a long-range railgun.

- Long-range artillery
- Its round pierces up to 4 ground units in a line

**Promotion cards:** Bulwark, Fortress Grid, Hard-light Plating, Last Line, Long Optics, Overclock

### Orbital Lance {{art:u2050.OrbitalLance}}

**Cost** {{rules:objects/u2050.OrbitalLance/cost/money|money}} · **Kind** Building · **Built by** Mason · **Requires** Ops Center

Uplink that launches a nanite cloud, steered across the battlefield like a unit.

- Nanite cloud, steered like a unit, eats the enemy soldiers, machines and buildings within 225 of it: 75 damage a second for 20 seconds

**Promotion cards:** Hard-light Plating

## Upgrades

- **Base Stealth** (Command Hub, {{rules:upgrades/u2050.Upgrade_BaseStealth/cost/money|money}}): Enemies see the ground round it as a blur and cannot target what is inside until one of their units comes near. Lost with the building
- **Plasma Injectors** (Fusion Plant, {{rules:upgrades/u2050.Upgrade_PlasmaInjectors/cost/money|money}}): Each Fusion Plant gives 4 more power
- **Seer Lenses** (Ops Center, {{rules:upgrades/u2050.Upgrade_SeerLenses/cost/money|money}}): Relay Pylons detect stealthed units, hackers standing still included
- **Capacitor Banks** (Ops Center, {{rules:upgrades/u2050.Upgrade_CapacitorBanks/cost/money|money}}): Interceptors fire a clip of six, and can stop six shells or missiles before it is empty
- **Logistics AI** (Ops Center, {{rules:upgrades/u2050.Upgrade_LogisticsAI/cost/money|money}}): Each Ferry delivery pays 150 more
- **Tungsten Rounds** (Foundry, {{rules:upgrades/u2050.Upgrade_TungstenRounds/cost/money|money}}): The Dart's gun fires heavier slugs: far harder on infantry, and enough against armour that several together can bring a tank down
- **Seeker Missiles** (Flight Deck, {{rules:upgrades/u2050.Upgrade_SeekerMissiles/cost/money|money}}): Aircraft missiles do 25% more damage
- **Ablative Airframes** (Flight Deck, {{rules:upgrades/u2050.Upgrade_AblativeAirframes/cost/money|money}}): Every combat aircraft carries an ablative layer worth a fifth of its health that soaks the first damage that gets past the armour, then is gone; rearming at an airfield renews it
- **Mesh Uplink** (Command Hub, {{rules:upgrades/u2050.Upgrade_MeshUplink/cost/money|money}}): Unlocks the Mesh Hack: hackers inside the headquarters hack one enemy. Bought once; the hack is ready as soon as it completes
- **Mesh Firewall I** (Command Hub, {{rules:upgrades/u2050.Upgrade_MeshFirewallI/cost/money|money}}): Hacks against you last 25% shorter
- **Mesh Firewall II** (Command Hub, {{rules:upgrades/u2050.Upgrade_MeshFirewallII/cost/money|money}}): Second step of the Mesh Firewall button: hacks against you last another 25% shorter
- **Swarm Expansion** (Muster Point, {{rules:upgrades/u2050.Upgrade_SwarmExpansion/cost/money|money}}): Each Conductor keeps 2 more attack drones alive (6 instead of 4)

## Powers

- **Nanite Cloud** (from Orbital Lance): A slow nanite cloud you steer like a unit. For 20 seconds it eats every enemy soldier, machine and building on the ground under it within 225 of its middle: 75 damage a second, whatever the armour. Recharge 4.5 minutes
- **Mesh Hack** (needs Mesh Uplink ({{rules:upgrades/u2050.Upgrade_MeshUplink/cost/money|money}}); from Command Hub): Hackers inside the headquarters (1 s each, up to 15 s) hack one enemy: a type of their buildings goes dark, or a share of their cash is taken. Cooldown 3 minutes
- **Sensor Stake** (from Dart): A Dart drops a temporary Mesh node (20 seconds, radius 150) where it stands: own units near it get the Mesh range bonus. Cooldown 1 minute
- **Relay Drop** (promotion card: rank 2 for Netrunner and Standard, rank 3 for Skyward; from Command Hub): A Relay Pylon and two Kites land at a legal spot for the pylon. The pylon is a Mesh node by itself for 90 seconds, wherever it lands, then stays as an ordinary pylon. Cooldown 2 minutes
- **Blind** (promotion card: rank 2 for Skyward and Standard, rank 3 for Netrunner, rank 4 for Hardlight; from Command Hub): Enemies in an area of radius 200 see a quarter as far and shoot half as far for 10 seconds. Cooldown 1 minute
- **Hardline** (promotion card: rank 2 for Hardlight, rank 3 for Standard; from Command Hub): A hard-light wall along a drawn line of up to 400: segments of 600 health every 60, which block enemy units and shells and fade after 20 seconds. Cooldown 90 seconds
- **Recall** (promotion card: rank 3 for Hardlight and Standard, rank 4 for Netrunner and Skyward): Up to 6 selected units return to the Command Hub: select them and press the button (no cursor). Cooldown 90 seconds
- **Strike Corridor** (promotion card: rank 5 for Skyward; from Command Hub): Skyward capstone. Draw a line from 120 to 600 long: three Comets come in from the map edge behind the line's start and bomb along it, one bomb every 40 (a strip 90 wide), then leave. Nothing can hit them until their first bomb leaves; after that they can be shot down. Cooldown 5 minutes
- **Total Network** (promotion card: rank 5 for Netrunner; from Command Hub): Netrunner capstone. For 30 seconds every one of your units counts as linked to the Mesh, wherever it stands: it gets the Mesh range bonus, and drones that fire only inside the Mesh fire anywhere. Cooldown 4 minutes
- **Stand Fast** (promotion card: rank 5 for Hardlight; from Command Hub): Hardlight capstone. For 30 seconds every one of your hard-light walls and domes has twice its health: the walls of Hardline and Projector, and the charge of the Canopy's dome. A wall made meanwhile has it for the rest of the time; when it ends, a wall or dome at half of its doubled health is at half of its normal health. Cooldown 5 minutes

## Support

- **Swarm Drone** (Vehicle, from Conductor): The Conductor's attack drone
- **Relay Pylon** (Structure, from Mason): Mesh node
- **Argent Wall** (Structure, from Mason): Wall segment
