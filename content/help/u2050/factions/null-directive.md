---
title: Null Directive
group: factions
order: 4
generated: from docs/skins/2050/null-directive.json and the built rules by `npm run content -- build`; edit the design file or the rules, not this page
---

# Null Directive

A machine civilisation that carries out its directive without doubt or rest. No soldiers, no pilots, no aircraft and no hero: only walking and crawling machines, built faster than any other faction can build. Every unit draws power for as long as it exists, so the faster it builds, the harder it is to keep its grid ahead of its army. It wins by numbers and tempo and loses when its power is cut.

## How it plays

- Build speed: the Fabricator builds faster than any other faction's factory.
- Power for every unit: each living unit draws power. Short of power, production slows first, then units fire slower, then defences go offline. Nothing dies of it; everything recovers when power returns.
- Machines: the Fray's Contagion virus hits them; affected by everything that hits machines (the Jack's Override, disables).
- Hacking from the Core, like every 2050 faction: Mites walk into the Core, each adds 1 s to a hack (up to 15 s).

## Generals

Before a match you pick a general for Null Directive, or stay with Standard. The general decides which units you can build, gives your whole army a lean toward one way of fighting, and has its own set of promotion cards (see Promotions below). Your opponents see which general you picked, and it cannot change during the match. A computer player set to Random draws one of the generals when the game starts and keeps it hidden. [Ranks and powers](help:ranks) explains how you earn promotions.

**Standard**

No general. The plain faction and the best choice for a first game.

**Starts with** the whole roster, and none of the units only a general adds · **Gives up** nothing · **Tilt** none

**Swarm**

More than you can count. Small machines printed in pairs and replaced at the front.

**Starts with** no new unit · **Promotion cards add** Batch (rank 2 card) · **Gives up** Mandate and Auger

How it leans:

- Large units: price {{rules:upgrades/u2050.Upgrade_GeneralSwarm/playerEffects/cost/0/percent|change}}
- Small units draw {{rules:upgrades/u2050.Upgrade_GeneralSwarm/playerEffects/factors/upkeep.small|factor}}
- Stalker are built 2 at a time
- Ripper are built 2 at a time

**Colossus**

A few machines the size of buildings. The showpiece for the larger Null Directive models.

**Starts with** no new unit · **Promotion cards add** Decree (rank 2 card) · **Gives up** Ripper and Spindle

How it leans:

- Large units: health +15%
- Infantry: price {{rules:upgrades/u2050.Upgrade_GeneralColossus/playerEffects/cost/0/percent|change}}
- Writ: price {{rules:upgrades/u2050.Upgrade_GeneralColossus/playerEffects/cost/1/percent|change}}
- Large units draw {{rules:upgrades/u2050.Upgrade_GeneralColossus/playerEffects/factors/upkeep.large|factor}}

**Grid**

Your power is my power. It wins by turning your lights off.

**Starts with** Herald · **Promotion cards add** Lien (rank 2 card) · **Gives up** Auger and Phalanx

How it leans:

- Infantry and vehicles: health -10%
- Taps take {{rules:upgrades/u2050.Upgrade_GeneralGrid/playerEffects/factors/tap.take|factor}}
- The Blackout lasts {{rules:upgrades/u2050.Upgrade_GeneralGrid/playerEffects/factors/blackout.duration|factor}}

## Promotions

Each rank from the second to the fifth gives you one promotion point, and a card costs it. At every rank you are offered three cards and keep **one**: the other two are gone for the match, so pick for the army you are building. The cards depend on your general. A card is a power, a unit or a lasting bonus for your whole army. [Ranks and powers](help:ranks) has the rank thresholds and how the cards are picked.

**Standard promotions**

**Rank 2: keep one of three**

- **Stalker Firmware**: Stalkers and Rippers you build start Veteran: 15% more health, 10% faster fire.
- **Lean Draw**: Your units draw half their power for 60 seconds. Cooldown 3 minutes.
- **Efficient Cores**: Every unit draws 15% less power.

**Rank 3: keep one of three**

- **Reactor Overclock**: Power output is doubled for 30 seconds, then the power plants go offline for 15 seconds. Cooldown 4 minutes.
- **Hardened Chassis**: Units have 10% more health.
- **Rapid Print**: Units take 20% less time to build.

**Rank 4: keep one of three**

- **Long Optics**: Every weapon reaches 10% further.
- **Deep Reactors**: Power plants make 20% more power.
- **Tap Mastery**: Taps take a third more power from what they tap.

**Rank 5: keep one of three**

- **Field Command**: Every unit you build starts Veteran: 15% more health, 10% faster fire.
- **Overclocked Weapons**: Every weapon fires 15% faster.
- **Zero Draw**: Every unit draws 25% less power.

**Swarm promotions**

**Rank 2: keep one of three**

- **Batch**: Unlocks the Batch at the Fabricator: a walking fabricator that prints Rippers and Stalkers in the field.
- **Lean Draw**: Your units draw half their power for 60 seconds. Cooldown 3 minutes.
- **Stalker Firmware**: Stalkers and Rippers you build start Veteran: 15% more health, 10% faster fire.

**Rank 3: keep one of three**

- **Reactor Overclock**: Power output is doubled for 30 seconds, then the power plants go offline for 15 seconds. Cooldown 4 minutes.
- **Mass Print**: Small units take 25% less time to build.
- **Hardened Frames**: Small units have 15% more health.

**Rank 4: keep one of three**

- **Batch Lines**: The Batch has 30% more health and prints 25% faster.
- **Long Optics**: Every weapon reaches 10% further.
- **Packet Volley**: Packets reach 20% further.

**Rank 5: keep one of three**

- **Rapid Print Surge**: Swarm capstone. For 20 seconds Fabricators and Batches print the unit at the front of their queue four times as fast. Cooldown 4 minutes.
- **Zero Draw**: Every unit draws 25% less power.
- **Field Command**: Every unit you build starts Veteran: 15% more health, 10% faster fire.

**Colossus promotions**

**Rank 2: keep one of three**

- **Decree**: Unlocks the Decree at the Fabricator: a super-heavy walker, at most two on the field.
- **Lean Draw**: Your units draw half their power for 60 seconds. Cooldown 3 minutes.
- **Reactor Overclock**: Power output is doubled for 30 seconds, then the power plants go offline for 15 seconds. Cooldown 4 minutes.

**Rank 3: keep one of three**

- **Stalker Firmware**: Stalkers and Rippers you build start Veteran: 15% more health, 10% faster fire.
- **Heavy Frames**: The Mandate, Writ and Decree have 15% more health.
- **Siege Optics**: The Writ reaches 20% further.

**Rank 4: keep one of three**

- **Deep Reactors**: Power plants make 20% more power.
- **Long Optics**: Every weapon reaches 10% further.
- **Escort Protocol**: The Phalanx has 20% more health.

**Rank 5: keep one of three**

- **Final Notice**: Colossus capstone. One of your Decrees cannot be targeted or hurt and walks through units for 15 seconds. Cooldown 5 minutes.
- **Titan Cores**: Large units draw half the power.
- **Heavy Rounds**: Large units deal 20% more damage.

**Grid promotions**

**Rank 2: keep one of three**

- **Lien**: Unlocks the Lien at the Fabricator: a walker that drains power from an enemy building at range and feeds it to your grid.
- **Lean Draw**: Your units draw half their power for 60 seconds. Cooldown 3 minutes.
- **Reactor Overclock**: Power output is doubled for 30 seconds, then the power plants go offline for 15 seconds. Cooldown 4 minutes.

**Rank 3: keep one of three**

- **Tap Mastery**: Taps take a third more power from what they tap.
- **Herald Plating**: The Herald has 25% more health.
- **Stalker Firmware**: Stalkers and Rippers you build start Veteran: 15% more health, 10% faster fire.

**Rank 4: keep one of three**

- **Deep Reactors**: Power plants make 20% more power.
- **Long Lien**: The Lien reaches 30% further.
- **Sentinel Reach**: Sentinels reach 20% further.

**Rank 5: keep one of three**

- **Foreclosure**: Grid capstone. For 30 seconds every enemy building with no power loses 1% of its health each second, whatever its armour. Cooldown 5 minutes.
- **Zero Draw**: Every unit draws 25% less power.
- **Field Command**: Every unit you build starts Veteran: 15% more health, 10% faster fire.

## Units

### Mite {{art:u2050.Mite}}

**Cost** {{rules:objects/u2050.Mite/cost/money|money}} · **Kind** Infantry · **Built at** Fabricator

Small spider bot with one red eye. Fast and quiet; walks into the Core to join a hack, or scouts ahead of the army.

- Enters the Core as a hacker: each Mite inside adds 1 s to a hack, up to 15 s
- Fast scout
- Invisible while standing still: visible when it moves or a detector is near
- Taps any enemy building: goes inside and stays. In a power plant it takes half the plant's output for the Null Directive; in any other building it draws 2 power and slows the building by a tenth
- Unarmed
- Draws power
- Clears enemy Taps from your buildings it stands beside or inside

**Promotion cards:** Hardened Chassis, Hardened Frames

**Changed by general:** Grid

**Strong against:** None (unarmed) · **Weak against:** Everything · **Counter:** Any combat unit; kill Mites in the open before they reach the Core

### Assembler {{art:u2050.Assembler}}

**Cost** {{rules:objects/u2050.Assembler/cost/money|money}} · **Kind** Vehicle · **Built at** Core

Tracked work machine that cuts, drills and welds every Null Directive structure into place.

- Builds and repairs structures
- Draws power

**Promotion cards:** Hardened Chassis

**Changed by general:** Grid

**Strong against:** None (unarmed) · **Weak against:** Everything · **Counter:** Any combat unit

### Tote {{art:u2050.Tote}}

**Cost** {{rules:objects/u2050.Tote/cost/money|money}} · **Kind** Vehicle · **Built at** Intake

Six-legged carrier that hauls supplies from the fields to the Intake.

- Harvests supplies
- Draws power

**Promotion cards:** Hardened Chassis

**Changed by general:** Grid

**Strong against:** None (unarmed) · **Weak against:** Everything · **Counter:** Raids on the supply route

### Stalker {{art:u2050.Stalker}}

**Cost** {{rules:objects/u2050.Stalker/cost/money|money}} · **Kind** Infantry · **Built at** Batch or Fabricator

Armoured humanoid machine with a rifle. The bulk of every Null Directive army: cheap, fast to build and built in great numbers.

- Rifle against infantry; weak against vehicles
- Built very fast
- Captures neutral buildings
- Draws power

**Promotion cards:** Hardened Chassis, Hardened Frames, Long Optics, Overclocked Weapons

**Changed by general:** Grid

**Strong against:** Infantry · **Weak against:** Vehicles, area damage · **Counter:** Tanks, area weapons, power hacks

### Ripper {{art:u2050.Ripper}}

**Cost** {{rules:objects/u2050.Ripper/cost/money|money}} · **Kind** Infantry · **Built at** Batch or Fabricator

*Not fielded by Colossus.*

Lean, rusted humanoid machine with saw-blade arms. The cheapest and fastest unit to build in the game.

- Saw blades against infantry at melee range
- Saws cut light vehicles: 3 damage every 0.35 seconds against vehicles (three-quarters against heavy ones), none against buildings
- Pounce: leaps to a point within 120, over walls and cliffs; anti-air can hit it in flight; reload 25 s
- One of the fastest-built units
- Draws power

**Promotion cards:** Hardened Chassis, Hardened Frames, Long Optics, Overclocked Weapons

**Changed by general:** Grid

**Strong against:** Infantry, light vehicles · **Weak against:** Heavy vehicles, buildings, anything with range · **Counter:** Ranged units, vehicles, garrisons

### Packet {{art:u2050.Packet}}

**Cost** {{rules:objects/u2050.Packet/cost/money|money}} · **Kind** Infantry · **Built at** Fabricator

Small humanoid machine the size of a Ripper, with one rocket on its back that reloads after each shot. Weak alone; fielded in numbers.

- One anti-air rocket, reloads after each shot
- Point defence: while no enemy aircraft is within 220 it shoots down shells, rockets and missiles aimed at itself or a friend within 220, which spends its rocket: it reloads for 4 seconds before it fires again; it engages drones either way
- Cheap and weak, fielded in numbers
- Draws power

**Promotion cards:** Hardened Chassis, Hardened Frames, Long Optics, Overclocked Weapons, Packet Volley

**Changed by general:** Grid

**Strong against:** Aircraft · **Weak against:** Infantry, vehicles · **Counter:** Ground units

### Audit {{art:u2050.Audit}}

**Cost** {{rules:objects/u2050.Audit/cost/money|money}} · **Kind** Infantry · **Built at** Fabricator

Slim machine on four long legs with a rotating lens ring where a head would be. It walks with the army and reads every shape the army cannot see: nothing hides from an Audit for long.

- Detects stealthed units in a wide radius
- Mark: a visible enemy object within 300 is marked for 12 seconds; the Null Directive's damage to it rises 25 percent; reload 30 s
- Unarmed
- Draws power

**Promotion cards:** Hardened Chassis, Hardened Frames

**Changed by general:** Grid

**Strong against:** Stealthed units (reveals them) · **Weak against:** Everything · **Counter:** Any combat unit; kill Audits first to blind the army

### Spindle {{art:u2050.Spindle}}

**Cost** {{rules:objects/u2050.Spindle/cost/money|money}} · **Kind** Infantry · **Built at** Fabricator · **Requires** Escalation Protocol

*Not fielded by Colossus.*

Tall, thin skeletal machine with a long rifle, reverse-jointed legs and a narrow head. Picks off infantry from far away and goes down to anything that reaches it. Built once Escalation Protocol is bought.

- Long-range rifle against infantry
- Draws 2 power in standard mode
- High-Draw: costs 2 extra power, extends range from 230 to 322, and deals more damage to light vehicles and structures but less to infantry. Switches off in a brown-out.

**Promotion cards:** Hardened Chassis, Hardened Frames, Long Optics, Overclocked Weapons

**Changed by general:** Grid

**Strong against:** Infantry in standard mode; light vehicles and structures take more damage in High-Draw · **Weak against:** Anything that reaches it · **Counter:** Fast units, vehicles, artillery

### Phalanx {{art:u2050.Phalanx}}

**Cost** {{rules:objects/u2050.Phalanx/cost/money|money}} · **Kind** Infantry · **Built at** Fabricator · **Requires** Escalation Protocol

*Not fielded by Grid.*

Heavy humanoid machine with a riot shield and a hammer. Stands in front of the army and takes the shots meant for the units behind it; the hammer breaks vehicles. Built once Escalation Protocol is bought.

- Shield: takes direct fire aimed at friendly units behind it (not area damage)
- Hammer against vehicles
- Draws power

**Promotion cards:** Escort Protocol, Hardened Chassis, Hardened Frames, Long Optics, Overclocked Weapons

**Changed by general:** Grid

**Strong against:** Rifle fire, vehicles (hammer) · **Weak against:** Area damage, flanking · **Counter:** Artillery, flame, attacks from the side

### Auger {{art:u2050.Auger}}

**Cost** {{rules:objects/u2050.Auger/cost/money|money}} · **Kind** Infantry · **Built at** Fabricator · **Requires** Escalation Protocol

*Not fielded by Swarm or Grid.*

Heavy machine with a drill arm that bores into buildings. Ignores units. Built once Escalation Protocol is bought.

- Drill against structures
- Front shield (the Auger): while it walks at or drills a structure, direct fire from inside its front arc is cut 25 percent
- Drill power (the Auger): each shot at a structure adds 1 power to the owner's supply for 1 second after it
- Draws power

**Promotion cards:** Hardened Chassis, Hardened Frames, Long Optics, Overclocked Weapons

**Changed by general:** Grid

**Strong against:** Structures · **Weak against:** Everything that shoots it · **Counter:** Any combat unit

### Mandate {{art:u2050.Mandate}}

**Cost** {{rules:objects/u2050.Mandate/cost/money|money}} · **Kind** Vehicle · **Built at** Fabricator · **Requires** Escalation Protocol

*Not fielded by Swarm.*

Large walking mech with shoulder salvo racks and a rotary gun. The heavy core of an army: rockets against vehicles and aircraft, the gun against infantry. Built once Escalation Protocol is bought.

- Rotary gun against infantry
- Rockets against vehicles and aircraft
- Draws 6 power in standard mode
- Overdraw: costs 6 extra power and raises the rate of rocket fire by half. Switches off in a brown-out.

**Promotion cards:** Hardened Chassis, Heavy Frames, Heavy Rounds, Long Optics, Overclocked Weapons

**Changed by general:** Colossus, Grid

**Strong against:** Vehicles, aircraft, infantry · **Weak against:** Area damage, power cuts · **Counter:** Tanks in numbers, artillery, hacks

### Writ {{art:u2050.Writ}}

**Cost** {{rules:objects/u2050.Writ/cost/money|money}} · **Kind** Vehicle · **Built at** Fabricator · **Requires** Escalation Protocol

Slow legged machine with a heavy mortar tube on its back. It walks up to a base, stops out of reach of its guns and shells the structures one round at a time. Close enough, its tube cannot depress to hit back. Built once Escalation Protocol is bought.

- Long-range shell against structures: range 460, minimum range 150, one shell every 7 seconds
- Draws power

**Promotion cards:** Hardened Chassis, Heavy Frames, Heavy Rounds, Long Optics, Overclocked Weapons, Siege Optics

**Changed by general:** Colossus, Grid

**Strong against:** Structures and bases, from outside their reach · **Weak against:** Anything inside 150 of it, anything that reaches it · **Counter:** Fast units that close in, Mandates

### Lien {{art:u2050.Lien}}

**Cost** {{rules:objects/u2050.Lien/cost/money|money}} · **Kind** Vehicle · **Built at** Fabricator · **Requires** Escalation Protocol and Grid

*Grid only: unlocked by a rank 2 promotion card.*

A two-legged walker with a drain arm that does no damage. From out of reach of most guns it shoots an enemy structure and takes power from that player's grid for its own. Only the Grid general fields it.

- Power drain: shoots enemy structures from range 250 without damaging them, takes 3 power from the owner's grid and gives it to the Lien's owner
- Draws power

**Promotion cards:** Hardened Chassis, Long Lien, Long Optics, Overclocked Weapons

**Strong against:** Starving an enemy base of power while feeding yours · **Weak against:** Anything that reaches it, a side whose grid makes no power · **Counter:** Raiders, aircraft

### Decree {{art:u2050.Decree}}

**Cost** {{rules:objects/u2050.Decree/cost/money|money}} · **Kind** Vehicle · **Built at** Fabricator · **Requires** Escalation Protocol and Colossus

*Colossus only: unlocked by a rank 2 promotion card.*

A building-sized walker with one heavy gun, far tougher than a Writ. It walks into a fight and holds it. No more than two can stand at once. Only the Colossus general fields it.

- Heavy gun against ground targets: range 300, one round every 3 seconds
- Limit two on the field
- Draws power

**Promotion cards:** Hardened Chassis, Heavy Frames, Heavy Rounds, Long Optics, Overclocked Weapons

**Changed by general:** Grid

**Strong against:** Holding a line, vehicles and structures at close range · **Weak against:** Aircraft, fast units that stay out of its reach · **Counter:** Aircraft, raiders

### Batch {{art:u2050.Batch}}

**Cost** {{rules:objects/u2050.Batch/cost/money|money}} · **Kind** Vehicle · **Built at** Fabricator · **Requires** Escalation Protocol and Swarm

*Swarm only: unlocked by a rank 2 promotion card.*

A walking print bay that makes Stalkers and Rippers in the field, so a wave is replaced at the front instead of walking in from the base. Unarmed and slow. Only the Swarm general fields it.

- Prints Stalkers and Rippers at its rear while it stands or walks
- Draws power

**Promotion cards:** Batch Lines, Hardened Chassis

**Changed by general:** Colossus, Grid

**Strong against:** Keeping a push fed at the front · **Weak against:** Everything: it has no weapon · **Counter:** Raiders, anything that reaches it

## Buildings

### Core {{art:u2050.Core}}

**Cost** {{rules:objects/u2050.Core/cost/money|money}} · **Kind** Building · **Built by** Assembler · **Counts for victory**

The faction's command machine. Builds Assemblers, holds Mites and launches hacks.

- Builds Assembler
- Provides radar
- Holds up to 15 Mites
- Launches hacks: one enemy building type, or cash; bought, then a cooldown
- Firewall I and II upgrades

**Upgraded by:** Firewall II ({{rules:upgrades/u2050.Upgrade_FirewallII/cost/money|money}})

**Researches:** Escalation Protocol ({{rules:upgrades/u2050.Upgrade_EscalationProtocol/cost/money|money}}), Hack Uplink ({{rules:upgrades/u2050.Upgrade_HackUplink/cost/money|money}}), Grid Lease ({{rules:upgrades/u2050.Upgrade_GridLease/cost/money|money}}), Firewall I ({{rules:upgrades/u2050.Upgrade_FirewallI/cost/money|money}}), Base Stealth ({{rules:upgrades/u2050.Upgrade_BaseStealth/cost/money|money}})

### Reactor {{art:u2050.Reactor}}

**Cost** {{rules:objects/u2050.Reactor/cost/money|money}} · **Kind** Building · **Built by** Assembler

Cheap, fragile power plant. Null Directive needs many of them, because every unit draws power.

- Provides power to buildings and units
- Lease Power (toggle): needs Grid Lease; while on, gives the Reactor's 6 power up and pays 40 money every 10 seconds, at most 3 at once

**Upgraded by:** Grid Lease ({{rules:upgrades/u2050.Upgrade_GridLease/cost/money|money}})

### Fabricator {{art:u2050.Fabricator}}

**Cost** {{rules:objects/u2050.Fabricator/cost/money|money}} · **Kind** Building · **Built by** Assembler · **Requires** Reactor · **Counts for victory**

Assembly hall that builds every Null Directive unit, faster than any other faction's factory.

- Builds the Mite and nine combat and support units (the Core builds the Assembler, the Intake the Tote)
- Builds faster than any other faction's factory

**Changed by general:** Colossus, Grid, Swarm

### Intake {{art:u2050.Intake}}

**Cost** {{rules:objects/u2050.Intake/cost/money|money}} · **Kind** Building · **Built by** Assembler · **Requires** Reactor · **Counts for victory**

Receives supplies from Totes.

- Builds Tote
- Supply drop-off

### Sentinel {{art:u2050.Sentinel}}

**Cost** {{rules:objects/u2050.Sentinel/cost/money|money}} · **Kind** Building · **Built by** Assembler · **Requires** Fabricator

Armoured gun turret on a short pylon, with a lance for armour.

- Gun against infantry
- Lance against vehicles
- Goes offline in a deep power shortage
- Lattice Protocol (Grid general): shares damage with nearby Sentinels and Vetoes, more armour
- Draws power

**Promotion cards:** Long Optics, Overclocked Weapons, Sentinel Reach

**Changed by general:** Grid

### Veto {{art:u2050.Veto}}

**Cost** {{rules:objects/u2050.Veto/cost/money|money}} · **Kind** Building · **Built by** Assembler · **Requires** Fabricator

Armoured launcher pylon that answers any aircraft with a salvo of missiles. The Null Directive has no pilots and no aircraft; it refuses the sky to everyone else.

- Missile launcher against aircraft and ground units
- Goes offline in a deep power shortage
- Lattice Protocol (Grid general): shares damage with nearby Sentinels and Vetoes, more armour
- Draws power

**Promotion cards:** Long Optics, Overclocked Weapons

**Changed by general:** Grid

### Blackout {{art:u2050.Blackout}}

**Cost** {{rules:objects/u2050.Blackout/cost/money|money}} · **Kind** Building · **Built by** Assembler · **Requires** Escalation Protocol

A grounded capacitor mast that cuts every enemy's power at once. Cheaper and faster to recharge than the other factions' superweapons; built once Escalation Protocol is bought.

- Limit one per player
- Cuts the enemy's power everywhere on the map for about 10 s

## Upgrades

- **Base Stealth** (Core, {{rules:upgrades/u2050.Upgrade_BaseStealth/cost/money|money}}): Enemies see the ground round it as a blur and cannot target what is inside until one of their units comes near. Lost with the building
- **Escalation Protocol** (Core, {{rules:upgrades/u2050.Upgrade_EscalationProtocol/cost/money|money}}): Unlocks the Spindle, Phalanx, Auger and Mandate at the Fabricator and the Blackout at the Assembler. Bought once
- **Hack Uplink** (Core, {{rules:upgrades/u2050.Upgrade_HackUplink/cost/money|money}}): Unlocks the Hack: Mites inside the Core hack one enemy. Bought once; the hack is ready as soon as it completes
- **Grid Lease** (Core, {{rules:upgrades/u2050.Upgrade_GridLease/cost/money|money}}): Unlocks Lease Power at the Reactors: a leased Reactor gives its 6 power to the grid operator and pays 40 money every 10 seconds, at most 3 at once. Bought once
- **Firewall I** (Core, {{rules:upgrades/u2050.Upgrade_FirewallI/cost/money|money}}): Hacks against you last 25% shorter
- **Firewall II** (Core, {{rules:upgrades/u2050.Upgrade_FirewallII/cost/money|money}}): Second step of the Firewall button: hacks against you last another 25% shorter

## Powers

- **Hack** (needs Hack Uplink ({{rules:upgrades/u2050.Upgrade_HackUplink/cost/money|money}}); from Core): Launched from the Core: one enemy building type (power, supply, production, defences, radar) or cash; 1 s per Mite inside, up to 15 s
- **Blackout** (from Blackout): Launched from the Blackout, no target: every enemy's power is cut everywhere for 10 s, and their defences, production and radar go dark whatever they run on. Your own power is untouched. 150 s recharge
- **Lean Draw** (promotion card: rank 2 for Colossus and Grid and Standard and Swarm; from Core): Units draw half their power for 60 seconds. Cooldown 3 minutes
- **Overclock** (promotion card: rank 2 for Colossus and Grid, rank 3 for Standard and Swarm; from Core): Power output is doubled for 30 seconds, then the power plants go offline for 15 seconds. Cooldown 4 minutes
- **Rapid Print Surge** (promotion card: rank 5 for Swarm; from Core): Swarm capstone. For 20 seconds your Fabricators and Batches print the unit at the front of their queue four times as fast. Cooldown 4 minutes
- **Final Notice** (promotion card: rank 5 for Colossus; from Core): Colossus capstone. Pick one of your Decrees: for 15 seconds nothing can target it or hurt it, and it walks through units. Buildings, walls and cliffs still stop it. Cooldown 5 minutes
- **Foreclosure** (promotion card: rank 5 for Grid; from Core): Grid capstone. For 30 seconds every enemy building that has no power loses 1% of its health each second, whatever its armour. Cooldown 5 minutes

## Support

- **Herald** (Vehicle, from Grid general): Walking reactor: adds power and shelters nearby units from a brown-out
