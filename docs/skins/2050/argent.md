# Argent — draft roster

Draft of the Argent faction for [Skin 2050](README.md): one entry per buildable unit and structure; weapons, abilities and looks are new. Costs are tuned (see the note below). Concept renders and turnaround sheets (front, side, back and top views for modelling) are made with Nano Banana 2.1 Advanced and set direction only. Small images are the SVG silhouette sketches. A painterly set closer to the Zero Hour look is kept in `argent/art-painterly/` as reference for a Zero Hour remaster.

> **Historical.** The costs in this page are the draft's starting point. Where [docs/plans/2050-originality.md](../../plans/2050-originality.md) redesigned an entry, or the balance passes changed a number, the shipped game follows `content/packs/u2050-rules/rules/*.json`, which is authoritative.

**Identity.** A wealthy high-tech coalition that fights with few, expensive, precise units. Drones go everywhere with it, its air power is the best in the game, and its defences are missile and rail batteries. Its units fight in the Mesh: around the Command Hub, Relay Pylons, Kites and the Forward Relay (wherever it stands) they shoot 25% farther, and the Conductor's drones only attack inside it. A Relay Pylon joins within 400 of the Hub; a Kite joins within 400 of the Hub or of a joined pylon, so it carries the Mesh one hop past the last pylon (and no further: not through another Kite). It wins by trading well and loses badly when it trades evenly.

## Units

| | Unit | Role | Cost |
|---|---|---|---|
| <img src="argent/icon/warden.webp" width="64"> | [Warden](#warden) | Line infantry | $250 |
| <img src="argent/icon/lancer.webp" width="64"> | [Lancer](#lancer) | Anti-vehicle and anti-air infantry | $385 |
| <img src="argent/icon/wraith.webp" width="64"> | [Wraith](#wraith) | Hero commando (one at a time) | [Wraith](#wraith) | Hero commando (one at a time) | ,065 |
| <img src="argent/icon/needle.webp" width="64"> | [Needle](#needle) | Long-range sniper | $670 |
| <img src="argent/icon/sweeper.webp" width="64"> | [Sweeper](#sweeper) | Decontamination support | $250 |
| <img src="argent/icon/conductor.webp" width="64"> | [Conductor](#conductor) | Drone-swarm infantry | $405 |
| <img src="argent/icon/mason.webp" width="64"> | [Mason](#mason) | Builder | $900 |
| <img src="argent/icon/sabre.webp" width="64"> | [Sabre](#sabre) | Main battle tank | [Sabre](#sabre) | Main battle tank | ,050 |
| <img src="argent/icon/longbow.webp" width="64"> | [Longbow](#longbow) | Long-range missile artillery | $1,350 |
| <img src="argent/icon/dart.webp" width="64"> | [Dart](#dart) | Fast scout and light transport | $385 |
| <img src="argent/icon/mender.webp" width="64"> | [Mender](#mender) | Field medic and decontamination | $525 |
| <img src="argent/icon/vigil.webp" width="64"> | [Vigil](#vigil) | Heavy tank with point-defence | [Vigil](#vigil) | Heavy tank with point-defence | ,535 |
| <img src="argent/icon/kite.webp" width="64"> | [Kite](#kite) | Sensor drone | $550 |
| <img src="argent/icon/lumen.webp" width="64"> | [Lumen](#lumen) | Anti-air laser tank | [Lumen](#lumen) | Anti-air laser tank | ,360 |
| <img src="argent/icon/hush.webp" width="64"> | [Hush](#hush) | Signal jammer with a silence pulse | $700 |
| <img src="argent/icon/ferry.webp" width="64"> | [Ferry](#ferry) | Supply harvester and transport | $1,350 |
| <img src="argent/icon/shrike.webp" width="64"> | [Shrike](#shrike) | Air superiority and strike drone | [Shrike](#shrike) | Air superiority and strike drone | ,275 |
| <img src="argent/icon/mantis.webp" width="64"> | [Mantis](#mantis) | Attack gunship | [Mantis](#mantis) | Attack gunship | ,105 |
| <img src="argent/icon/comet.webp" width="64"> | [Comet](#comet) | Hypersonic bomber | [Comet](#comet) | Hypersonic bomber | ,710 |
| <img src="argent/icon/shade.webp" width="64"> | [Shade](#shade) | Stealth strike drone | $1,800 |

## Infantry

### Warden

<img src="argent/art/warden.webp" width="320" alt="Warden concept render"> <img src="argent/turnaround/warden.webp" width="320" alt="Warden turnaround sheet"> <img src="argent/img/warden.svg" width="120" alt="Warden sketch">

**Built at:** Muster Point · **Cost:** $250

**Line infantry.** Soldier in a light powered exoframe with a smart carbine. Cheap, fast to train, and the backbone of every Argent push and garrison.

**Abilities**

- Garrisons buildings and rides in transports
- Stun Grenades (upgrade): clears garrisoned buildings without destroying them
- Breach Kit (upgrade): captures enemy and neutral buildings

**Strong against:** Infantry · **Weak against:** Vehicles, area damage, flame · **Countered by:** Any anti-infantry vehicle

**Look:** Lean exoframe struts along legs and spine, rounded helmet with a single cyan visor slit, compact bullpup carbine, team-colour shoulder plates.

### Lancer

<img src="argent/art/lancer.webp" width="320" alt="Lancer concept render"> <img src="argent/turnaround/lancer.webp" width="320" alt="Lancer turnaround sheet"> <img src="argent/img/lancer.svg" width="120" alt="Lancer sketch">

**Built at:** Muster Point · **Cost:** $385

**Anti-vehicle and anti-air infantry.** Carries a shoulder launcher of fire-and-forget smart missiles. Overwatch turns it into a sentry against aircraft and an ambusher of vehicles: left standing, its first missile at the first vehicle into range does double damage.

**Abilities**

- Smart missiles hit ground vehicles and aircraft
- Overwatch: fires only at aircraft and vehicles while on, its first shot after 3 seconds without firing does double damage, and any order turns it off
- Paint Target: locks one vehicle and fires at double rate until it dies or breaks line of sight

**Strong against:** Vehicles, helicopters · **Weak against:** Infantry, snipers · **Countered by:** Wardens, Needle

**Look:** Oversized boxy launcher on the right shoulder, targeting monocle glowing red, heavier back plate with missile magazine.

### Wraith

<img src="argent/art/wraith.webp" width="320" alt="Wraith concept render"> <img src="argent/turnaround/wraith.webp" width="320" alt="Wraith turnaround sheet"> <img src="argent/img/wraith.svg" width="120" alt="Wraith sketch">

**Built at:** Muster Point · **Cost:** $1,065

**Hero commando (one at a time).** Elite operative in an adaptive-camouflage suit. Slips into bases unseen, kills infantry silently and levels buildings with breaching charges.

**Abilities**

- Adaptive camo: invisible unless attacking or detected
- Silent Blade: instant kill on infantry at melee range
- Breach Charges: timed and remote demolition charges
- Limit one per player

**Strong against:** Infantry · **Weak against:** Stealth detection, vehicles, Kite drones · **Countered by:** Detectors plus any anti-infantry fire

**Look:** Slim form-fitting suit with a shimmering hex-camo pattern half faded out, hooded faceless helmet, short blade, demolition charges on the belt.

### Needle

<img src="argent/art/needle.webp" width="320" alt="Needle concept render"> <img src="argent/turnaround/needle.webp" width="320" alt="Needle turnaround sheet"> <img src="argent/img/needle.svg" width="120" alt="Needle sketch">

**Built at:** Muster Point · **Cost:** $670 · **Needs promotion:** Rank 3

**Long-range sniper.** Rail-rifle marksman who kills infantry in one shot from beyond their sight range. Becomes invisible when standing still.

**Abilities**

- One-shot kill on infantry at very long range
- Camouflaged while stationary
- Reveals a wide area while not moving

**Strong against:** Infantry at range · **Weak against:** Vehicles, aircraft, stealth detection · **Countered by:** Fast vehicles, Kite drones

**Look:** Kneeling marksman with a very long, slender rail rifle trailing heat-sink fins, cape of cooling fins doubling as camouflage.

### Sweeper

<img src="argent/art/sweeper.webp" width="320" alt="Sweeper concept render"> <img src="argent/turnaround/sweeper.webp" width="320" alt="Sweeper turnaround sheet"> <img src="argent/img/sweeper.svg" width="120" alt="Sweeper sketch">

**Built at:** Muster Point · **Cost:** $250

**Decontamination support.** Engineer in a sealed suit whose nanite sprayer scrubs toxins and radiation from the ground, opening paths through contaminated areas.

**Abilities**

- Decontaminate: clears toxin and radiation fields in an area
- Immune to toxins and radiation
- Unarmed

**Strong against:** Area denial weapons · **Weak against:** Everything; no weapon · **Countered by:** Any combat unit

**Look:** Bulky sealed suit with a domed faceplate, twin backpack canisters, long spray wand, team-colour hazard stripes.

### Conductor

<img src="argent/art/conductor.webp" width="320" alt="Conductor concept render"> <img src="argent/turnaround/conductor.webp" width="320" alt="Conductor turnaround sheet"> <img src="argent/img/conductor.svg" width="120" alt="Conductor sketch">

**Built at:** Muster Point · **Cost:** $405

**Drone-swarm infantry.** Operator whose weapon is a cluster of small attack drones. He picks targets; the drones swarm them and are rebuilt over time when shot down. Kill him and the swarm falls.

**Abilities**

- Keeps 4 attack drones alive, rebuilding one every 10 seconds
- Drones follow him, guard him and attack his target
- Drones drop when he dies
- Swarm Expansion upgrade

**Strong against:** Infantry · **Weak against:** Fast anti-infantry fire, snipers · **Countered by:** Gattling-style vehicles, Needle

**Look:** Operator in a light suit with a glowing control rig on the forearms and a backpack drone cradle, four small quad-rotor drones orbiting at head height.

Full design card: [Conductor](../../units/drone-operator.md).

## Vehicles

### Mason

<img src="argent/art/mason.webp" width="320" alt="Mason concept render"> <img src="argent/turnaround/mason.webp" width="320" alt="Mason turnaround sheet"> <img src="argent/img/mason.svg" width="120" alt="Mason sketch">

**Built at:** Command Hub · **Cost:** $900

**Builder.** Tracked fabricator that prints structures on site with a folding gantry arm. Also repairs buildings.

**Abilities**

- Builds and repairs structures

**Strong against:** None (unarmed) · **Weak against:** Everything · **Countered by:** Any combat unit

**Look:** Low tracked chassis, folding gantry arm ending in a glowing print nozzle, small cab with a sensor bar, team-colour chevrons.

### Sabre

<img src="argent/art/sabre.webp" width="320" alt="Sabre concept render"> <img src="argent/turnaround/sabre.webp" width="320" alt="Sabre turnaround sheet"> <img src="argent/img/sabre.svg" width="120" alt="Sabre sketch">

**Built at:** Foundry · **Cost:** $1,050

**Main battle tank.** Fast, well-armoured tank with a coilgun. The default answer to enemy armour.

**Abilities**

- Escort drone upgrades: Repair Drone, Sensor Drone or Strike Drone (one per tank)

**Strong against:** Vehicles · **Weak against:** Massed anti-vehicle infantry, aircraft · **Countered by:** Lancer-type infantry, gunships

**Look:** Low wedge-shaped hull, flat turret, long slim coilgun barrel with ring coils, small sensor mast, team-colour side skirts.

### Longbow

<img src="argent/art/longbow.webp" width="320" alt="Longbow concept render"> <img src="argent/turnaround/longbow.webp" width="320" alt="Longbow turnaround sheet"> <img src="argent/img/longbow.svg" width="120" alt="Longbow sketch">

**Built at:** Foundry · **Cost:** $1,350

**Long-range missile artillery.** Eight-wheel launcher that lobs loitering munitions far behind enemy lines. Devastating against bases, helpless up close.

**Abilities**

- Very long range attack on ground targets
- Munitions can be shot down by point-defence

**Strong against:** Structures, static defences, slow groups · **Weak against:** Anything that closes the distance, point-defence lasers · **Countered by:** Fast raiders, aircraft

**Look:** Long eight-wheel truck, raised box launcher with a grid of hatches, one hatch open with a winged munition, small armoured cab.

### Dart

<img src="argent/art/dart.webp" width="320" alt="Dart concept render"> <img src="argent/turnaround/dart.webp" width="320" alt="Dart turnaround sheet"> <img src="argent/img/dart.svg" width="120" alt="Dart sketch">

**Built at:** Foundry · **Cost:** $385

**Fast scout and light transport.** Autonomous six-wheeler that carries five infantry who can fire out of it. Light gun, high speed.

**Abilities**

- Carries 5 infantry; passengers fire from inside
- Tungsten Rounds (upgrade): a heavier gun, much harder on infantry and some use against tanks
- Escort drone upgrades

**Strong against:** Infantry, scouting · **Weak against:** Tanks · **Countered by:** Sabre-class tanks

**Look:** Angular six-wheel buggy, open troop bay with firing ports, small remote gun turret, no driver cab (autonomous sensor nose).

### Mender

<img src="argent/art/mender.webp" width="320" alt="Mender concept render"> <img src="argent/turnaround/mender.webp" width="320" alt="Mender turnaround sheet"> <img src="argent/img/mender.svg" width="120" alt="Mender sketch">

**Built at:** Foundry · **Cost:** $525

**Field medic and decontamination.** Medical carrier that heals infantry inside and around it and scrubs contaminated ground.

**Abilities**

- Heals nearby friendly units and the infantry carried inside (carries 3)
- Decontaminate area
- Escort drone upgrades

**Strong against:** Support · **Weak against:** Everything; unarmed · **Countered by:** Any combat unit

**Look:** Rounded white wheeled carrier, rear hatch, medical drone docked on the roof, soft cyan light bar, team-colour cross panel.

### Vigil

<img src="argent/art/vigil.webp" width="320" alt="Vigil concept render"> <img src="argent/turnaround/vigil.webp" width="320" alt="Vigil turnaround sheet"> <img src="argent/img/vigil.svg" width="120" alt="Vigil sketch">

**Built at:** Foundry · **Cost:** $1,535 · **Needs promotion:** Rank 1

**Heavy tank with point-defence.** Heavier tank whose roof laser shoots down missiles and shells aimed at friendly units within 200 of it. It guards its neighbours, not itself.

**Abilities**

- Point-defence laser destroys incoming missiles and artillery shells
- Escort drone upgrades

**Strong against:** Vehicles, missile-heavy armies · **Weak against:** Aircraft, cost · **Countered by:** Gunships, massed cheap units

**Look:** Boxy heavy hull, thick turret with a short heavy coilgun, small domed laser emitter on the turret roof, extra armour blocks.

### Kite

<img src="argent/art/kite.webp" width="320" alt="Kite concept render"> <img src="argent/turnaround/kite.webp" width="320" alt="Kite turnaround sheet"> <img src="argent/img/kite.svg" width="120" alt="Kite sketch">

**Built at:** Foundry · **Cost:** $550

**Sensor drone.** Hovering sensor platform that spots stealthed units and extends vision. Stealthed while not moving.

**Abilities**

- Detects stealthed units
- Stealthed while stationary
- Mesh node: +25% weapon range for its side's units within 250, while it stands within 400 of the Command Hub or of a Relay Pylon that is itself joined to the Mesh (one hop past the last pylon, never through another Kite)
- Kite Gun (upgrade): light machine gun

**Strong against:** Stealth units, scouting · **Weak against:** Anti-air fire (it flies) · **Countered by:** Anything that can see it

**Look:** Quad-rotor hover drone with ducted fans, central sensor ball with a cyan lens, thin antenna mast, landing struts folded.

### Lumen

<img src="argent/art/lumen.webp" width="320" alt="Lumen concept render"> <img src="argent/turnaround/lumen.webp" width="320" alt="Lumen turnaround sheet"> <img src="argent/img/lumen.svg" width="120" alt="Lumen sketch">

**Built at:** Foundry · **Cost:** $1,360

**Anti-air laser tank.** Shreds aircraft with twin lasers. With no aircraft near, the same lasers shoot down shells and rockets aimed at it or a friend, so it is never idle against an army without wings.

**Abilities**

- Twin anti-air lasers
- Designator: painted ground targets take extra damage from all allies
- Point defence: while no enemy aircraft is within 230 it shoots down shells, rockets and missiles aimed at itself or a friend within 230; it engages drones either way

**Strong against:** Aircraft · **Weak against:** Ground vehicles in direct combat · **Countered by:** Sabre-class tanks

**Look:** Tracked chassis with a turret carrying two long transparent crystal prism emitters (faceted glass-like rods glowing cyan from inside, clearly not gun barrels) in an open armoured cradle, a small radar panel at the rear.

### Hush

<img src="argent/art/hush.webp" width="320" alt="Hush concept render"> <img src="argent/turnaround/hush.webp" width="320" alt="Hush turnaround sheet"> <img src="argent/img/hush.svg" width="120" alt="Hush sketch">

**Built at:** Foundry · **Cost:** $700

**Signal jammer.** Directed-energy emitter on a compact tracked hull. It carries no gun: it jams enemy defences near it, and they shoot 30% shorter.

**Abilities**

- Jams enemy defences: structures that shoot within 200 lose 30% of their range
- Pulse: silences every enemy object within 200 for 5 seconds; a silenced one starts no unit ability, and an aura or field it is the source of (a Herald's, a Kiln defence's scorch, a heal field) gives nothing; reload 60 s
- Unarmed

**Strong against:** Garrisons, structures · **Weak against:** Any vehicle or infantry in the open · **Countered by:** Anything that shoots it

**Look:** Compact tracked hull, turret carrying a large dish emitter with a horn feed, heat-shimmer lines, cooling vents.

## Aircraft

### Ferry

<img src="argent/art/ferry.webp" width="320" alt="Ferry concept render"> <img src="argent/turnaround/ferry.webp" width="320" alt="Ferry turnaround sheet"> <img src="argent/img/ferry.svg" width="120" alt="Ferry sketch">

**Built at:** Depot · **Cost:** $1,350

**Supply harvester and transport.** Tiltrotor that hauls supplies to the Depot and carries troops and light vehicles anywhere on the map.

**Abilities**

- Harvests supplies
- Carries 8 infantry or 2 light vehicles
- Can be upgraded to drop troops by rope

**Strong against:** None (unarmed), mobility · **Weak against:** Anti-air · **Countered by:** Any anti-air

**Look:** Wide cargo fuselage, two tiltrotor nacelles on stub wings, rear ramp, supply crates slung underneath.

### Shrike

<img src="argent/art/shrike.webp" width="320" alt="Shrike concept render"> <img src="argent/turnaround/shrike.webp" width="320" alt="Shrike turnaround sheet"> <img src="argent/img/shrike.svg" width="120" alt="Shrike sketch">

**Built at:** Flight Deck · **Cost:** $1,275

**Air superiority and strike drone.** Unmanned jet that fires a missile salvo at air or ground targets, then returns to the Flight Deck to rearm.

**Abilities**

- Missile salvo against air and ground targets
- Rearms at the Flight Deck
- Seeker Missiles upgrade

**Strong against:** Aircraft, vehicles · **Weak against:** Anti-air while rearming · **Countered by:** Anti-air defences

**Look:** Tailless swept-wing jet with no cockpit, sensor strip along the nose, two missiles under each wing, team-colour wingtips.

### Mantis

<img src="argent/art/mantis.webp" width="320" alt="Mantis concept render"> <img src="argent/turnaround/mantis.webp" width="320" alt="Mantis turnaround sheet"> <img src="argent/img/mantis.svg" width="120" alt="Mantis sketch">

**Built at:** Flight Deck · **Cost:** $1,105

**Attack gunship.** Hovering gunship with a chin cannon that hunts vehicles and infantry.

**Abilities**

- Chin cannon
- Salvo Racks (upgrade): rocket barrage ability
- Can hover and hold position

**Strong against:** Vehicles, infantry · **Weak against:** Anti-air · **Countered by:** Lumen-type anti-air

**Look:** Slim insect-like body, two ducted fans on short wings, chin cannon on a turret, salvo racks under the wings.

### Comet

<img src="argent/art/comet.webp" width="320" alt="Comet concept render"> <img src="argent/turnaround/comet.webp" width="320" alt="Comet turnaround sheet"> <img src="argent/img/comet.svg" width="120" alt="Comet sketch">

**Built at:** Flight Deck · **Cost:** $1,710

**Hypersonic bomber.** On a bombing order it cannot be targeted or damaged from take-off until its first bomb leaves (never longer than 33 seconds), drops one heavy bomb, and is an ordinary target on the way home. Protected again on its next bombing sortie.

**Abilities**

- Cannot be targeted or damaged while it is on a bombing order (an attack, a hunt or a line run), from take-off until its first bomb leaves, and for no more than 33 seconds of a sortie; a move, guard or stop order gives no cover, and it is an ordinary target from the first bomb until it lands
- One heavy bomb per sortie

**Strong against:** Structures, defences · **Weak against:** Anti-air on the return flight · **Countered by:** Anti-air near its target

**Look:** Flat arrowhead body, glowing scramjet intake underneath, heat-tinted leading edges, single bomb bay.

### Shade

<img src="argent/art/shade.webp" width="320" alt="Shade concept render"> <img src="argent/turnaround/shade.webp" width="320" alt="Shade turnaround sheet"> <img src="argent/img/shade.svg" width="120" alt="Shade sketch">

**Built at:** Flight Deck · **Cost:** $1,800 · **Needs promotion:** Rank 1

**Stealth strike drone.** Faceted flying wing that is invisible until it fires. Strikes deep targets other aircraft cannot reach.

**Abilities**

- Stealthed unless firing
- Bunker-penetrating missiles with the Penetrator upgrade

**Strong against:** Structures, defences, artillery · **Weak against:** Stealth detection · **Countered by:** Detectors with anti-air

**Look:** Dark faceted flying wing with sharp angles, matte graphite surface, faint cyan seams, no visible engines.

## Structures

### Command Hub

<img src="argent/art/command-hub.webp" width="320" alt="Command Hub concept render"> <img src="argent/turnaround/command-hub.webp" width="320" alt="Command Hub turnaround sheet"> <img src="argent/img/command-hub.svg" width="120" alt="Command Hub sketch">


**Headquarters.** Builds Masons and launches most special powers. Losing it hurts.

- Builds Mason
- Provides radar
- Hosts special powers

**Look:** Tall stepped tower of white panels with a ring of antennas and a landing pad, cyan light strips, team-colour banner panels.

### Fusion Plant

<img src="argent/art/fusion-plant.webp" width="320" alt="Fusion Plant concept render"> <img src="argent/turnaround/fusion-plant.webp" width="320" alt="Fusion Plant turnaround sheet"> <img src="argent/img/fusion-plant.svg" width="120" alt="Fusion Plant sketch">


**Power.** Compact fusion reactor. Plasma Injectors upgrade adds output.

- Provides power
- Plasma Injectors (upgrade): more power

**Look:** Squat cylinder with a glowing cyan torus ring, heat radiator fins around it.

### Muster Point

<img src="argent/art/muster-point.webp" width="320" alt="Muster Point concept render"> <img src="argent/turnaround/muster-point.webp" width="320" alt="Muster Point turnaround sheet"> <img src="argent/img/muster-point.svg" width="120" alt="Muster Point sketch">


**Infantry production.** Trains all Argent infantry.

- Trains infantry
- Stun Grenades and Breach Kit upgrades

**Look:** Low hangar with a wide door, rooftop drone mast, team-colour stripes.

### Foundry

<img src="argent/art/foundry.webp" width="320" alt="Foundry concept render"> <img src="argent/turnaround/foundry.webp" width="320" alt="Foundry turnaround sheet"> <img src="argent/img/foundry.svg" width="120" alt="Foundry sketch">


**Vehicle production.** Prints and assembles vehicles.

- Builds vehicles
- Spike Missiles and Kite Gun upgrades

**Look:** Large factory with an assembly gantry visible through an open bay, exhaust stacks.

### Flight Deck

<img src="argent/art/flight-deck.webp" width="320" alt="Flight Deck concept render"> <img src="argent/turnaround/flight-deck.webp" width="320" alt="Flight Deck turnaround sheet"> <img src="argent/img/flight-deck.svg" width="120" alt="Flight Deck sketch">


**Aircraft production and rearming.** Builds aircraft and rearms up to four at a time; holds ten aircraft, the rest wait their turn. Mantis do not count toward the ten and are never refused.

- Builds aircraft
- Rearms Shades and Comets
- Seeker Missiles upgrade

**Look:** Raised platform with four marked pads, a small control tower and a launch rail.

### Depot

<img src="argent/art/depot.webp" width="320" alt="Depot concept render"> <img src="argent/turnaround/depot.webp" width="320" alt="Depot turnaround sheet"> <img src="argent/img/depot.svg" width="120" alt="Depot sketch">


**Economy.** Receives supplies from Ferries; builds Ferries.

- Builds Ferry
- Supply drop-off

**Look:** Warehouse with a landing pad on the roof and stacked crates.

### Drop Pad

<img src="argent/art/drop-pad.webp" width="320" alt="Drop Pad concept render"> <img src="argent/turnaround/drop-pad.webp" width="320" alt="Drop Pad turnaround sheet"> <img src="argent/img/drop-pad.svg" width="120" alt="Drop Pad sketch">


**Passive income.** Cargo drones deliver money here on a timer.

- Periodic cash delivery

**Look:** Open pad with a beacon pylon and a cargo drone descending with a crate.

### Ops Center

<img src="argent/art/ops-center.webp" width="320" alt="Ops Center concept render"> <img src="argent/turnaround/ops-center.webp" width="320" alt="Ops Center turnaround sheet"> <img src="argent/img/ops-center.svg" width="120" alt="Ops Center sketch">


**Research.** Researches top-tier upgrades.

- Doctrines: Siege, Fortify, Hunt
- Signals Intercept power
- Most global upgrades

**Look:** Dome with a large holographic table glow through a slot, satellite dishes on the roof.

### Interceptor

<img src="argent/art/interceptor.webp" width="320" alt="Interceptor concept render"> <img src="argent/turnaround/interceptor.webp" width="320" alt="Interceptor turnaround sheet"> <img src="argent/img/interceptor.svg" width="120" alt="Interceptor sketch">


**Base defence (air and ground).** Capacitor battery: a missile box that fires a clip of four at air and ground targets, then recharges slowly. It also spends missiles from the clip on enemy shells and missiles aimed at itself or a friend nearby: one missile each, so a full clip stops four and an empty one stops nothing until the clip recharges (5 seconds).

- Missiles against air and ground
- Point defence: spends one missile of its clip to shoot down a shell or missile aimed at it or at a friend within 240; a partly spent clip does not refill until it is emptied, and no missile is held back for ground targets
- Linked fire with nearby Interceptors

**Look:** Turret with a four-cell missile box and a small radar plate, on an armoured base.

### Rail Battery

<img src="argent/art/rail-battery.webp" width="320" alt="Rail Battery concept render"> <img src="argent/turnaround/rail-battery.webp" width="320" alt="Rail Battery turnaround sheet"> <img src="argent/img/rail-battery.svg" width="120" alt="Rail Battery sketch">


**Artillery bunker.** Garrisonable bunker with a long-range railgun.

- Long-range artillery
- Garrison 4 infantry

**Look:** Low armoured bunker with firing slits and a long rail barrel on top.

### Orbital Lance

<img src="argent/art/orbital-lance.webp" width="320" alt="Orbital Lance concept render"> <img src="argent/turnaround/orbital-lance.webp" width="320" alt="Orbital Lance turnaround sheet"> <img src="argent/img/orbital-lance.svg" width="120" alt="Orbital Lance sketch">


**Superweapon.** Uplink that launches a nanite cloud, steered across the battlefield like a unit.

- Nanite cloud, steered like a unit, eats the enemy soldiers, machines and buildings within 225 of it: 75 damage a second for 20 seconds

**Look:** Tall uplink spire with an open ring at the top and a vertical cyan beam to the sky.

## Supporting objects

Spawned by upgrades, powers or other units rather than built from a button. They still need models.

| | Object | From | Role |
|---|---|---|---|
| <img src="argent/art/repair-drone.webp" width="96"> | **Repair Drone** | Escort drone upgrade | Hovers by its vehicle, shoots infantry and repairs it |
| <img src="argent/art/scout-drone.webp" width="96"> | **Sensor Drone** | Escort drone upgrade | Extends vision and detects stealth |
| <img src="argent/art/strike-drone.webp" width="96"> | **Strike Drone** | Escort drone upgrade; Swarm Strike power | Fires an anti-vehicle missile |
| <img src="argent/art/swarm-drone.webp" width="96"> | **Swarm Drone** | Conductor | The Conductor's attack drone |
| <img src="argent/art/recon-drone.webp" width="96"> | **Recon Drone** | Recon Drone power | Reveals an area and detects stealth |
| <img src="argent/art/cargo-drone.webp" width="96"> | **Cargo Drone** | Drop Pad | Delivers money crates |
| <img src="argent/art/overwatch-gunship.webp" width="96"> | **Overwatch Gunship** | Overwatch Gunship power | Circles and fires on an area |
| <img src="argent/art/argent-wall.webp" width="96"> | **Argent Wall** | Mason | Wall segment |

## Upgrades

| Upgrade | Researched at | Effect |
|---|---|---|
| **Base Stealth** | Command Hub | Enemies see the ground round it as a blur and cannot target what is inside until one of their units comes near. Lost with the building |
| **Plasma Injectors** | Fusion Plant | More power from each plant |
| **Hammerfall** | Ops Center | Replaces Thermobaric Strike with a much larger bomb |
| **Logistics AI** | Ops Center | More money per supply trip |
| **Stun Grenades** | Muster Point | Wardens clear garrisons |
| **Breach Kit** | Muster Point | Wardens capture buildings |
| **Kite Gun** | Foundry | Kite gets a machine gun |
| **Tungsten Rounds** | Foundry | The Dart's gun fires heavier slugs: far harder on infantry, and enough against armour that several together can bring a tank down |
| **Salvo Racks** | Flight Deck | Mantis rocket barrage |
| **Seeker Missiles** | Flight Deck | More damage from aircraft missiles |
| **Ablative Airframes** | Flight Deck | Every combat aircraft carries an ablative layer worth a fifth of its health that soaks the first damage that gets past the armour, then is gone; rearming at an airfield renews it |
| **Penetrator Warheads** | Flight Deck | Aircraft missiles kill garrisons and tunnels |
| **Repair Drone** | per vehicle | Escort drone that repairs and shoots |
| **Sensor Drone** | per vehicle | Escort drone that extends vision and detects stealth |
| **Strike Drone** | per vehicle | Escort drone with an anti-vehicle missile |

## Special powers

| Power | Effect |
|---|---|
| **Recon Drone** | Drops a drone that reveals an area and detects stealth |
| **Drop Pods** | Orbital pods land Wardens anywhere (levels 1–3) |
| **Swarm Strike** | Strike drones hit an area with missiles (levels 1–3) |
| **Nanite Repair** | Repairs vehicles in an area (levels 1–3) |
| **Thermobaric Strike** | Huge area bomb |
| **Orbital Lance** | Steerable orbital laser |
| **Satellite Scan** | Reveals an area for a short time |
| **Signals Intercept** | Reveals what the enemy is building |
| **Overwatch Gunship** | Circling gunship fires on a chosen area |
| **Feed Hijack** | Enemy units in an area freeze for a few seconds |
| **Doctrines** | Siege (+range), Fortify (+armour), Hunt (+vision, stealth detection) |

## General promotions

Argent promotes in five ranks. Rank 1 is where you start; at each of ranks 2 to 5 you earn one purchase point and pick **one of three cards**. The other two are gone for the game. Which three depends on your general: Standard (none chosen), Skyward, Hardlight or Netrunner. Rank 5 holds the general's own capstone. A power card gives you that power's button; a unit card unlocks a unit at its building; a trait card changes a number for the rest of the game and never a price. Percentages are on top of what you already have.

### Standard

| Rank | Cards |
|---|---|
| 2 | **Relay Drop**: call down a Relay Pylon and two Kites; the pylon is a Mesh node for 90 seconds (cooldown 2 minutes). **Blind**: enemies within 200 of the point see a quarter as far and shoot half as far for 10 seconds (cooldown 1 minute). **Wide Mesh**: the Mesh reaches 25% further than before |
| 3 | **Hardline**: draw a hard-light wall up to 400 long that blocks enemy units and shells for 20 seconds (cooldown 90 seconds). **Recall**: send up to 6 selected units back to the Command Hub at once (cooldown 90 seconds). **Veteran Crews**: ground vehicles you build start Veteran, 15% more health and 10% faster fire |
| 4 | **Hardened Plating**: ground vehicles and infantry have 10% more health. **Long Optics**: every weapon reaches 10% further. **Rapid Assembly**: units take 20% less time to build |
| 5 | **Linked Fire**: the Mesh's range bonus is twice as big (50% instead of 25%). **Field Command**: every unit you build starts Veteran. **Overclock**: every weapon fires 15% faster |

### Skyward (air)

| Rank | Cards |
|---|---|
| 2 | **Stratos**: unlocks the Stratos at the Flight Deck, a flying Mesh node that links the units under it ($1,100). **Blind**. **Hot Pads**: aircraft rearm a further 25% faster |
| 3 | **Relay Drop**. **Ace Wings**: aircraft you build start Veteran. **Long Pods**: aircraft weapons reach 15% further |
| 4 | **Recall**. **Strafing Runs**: aircraft deal 15% more damage. **Air Superiority**: Talons and Shrikes have 20% more health |
| 5 | **Strike Corridor** (capstone): draw a line of 120 to 600 and three Comets bomb along it, untouchable until their first bomb drops (cooldown 5 minutes). **Sky Fortress**: aircraft have 25% more health. **Endless Sorties**: aircraft take 40% less time to build |

### Hardlight (defence)

| Rank | Cards |
|---|---|
| 2 | **Canopy**: unlocks the Canopy at the Foundry, a carrier that raises a hard-light dome (600 shield) over its friends ($1,100). **Hardline**. **Overcharged Pylons**: Relay Pylon arc guns deal 25% more damage |
| 3 | **Recall**. **Bulwark**: defences have 20% more health. **Wide Mesh** |
| 4 | **Blind**. **Hard-light Plating**: ground vehicles have 10% more health. **Rapid Fortification**: defences take a further 30% less time to build |
| 5 | **Stand Fast** (capstone): for 30 seconds every wall and dome you own has double health (cooldown 5 minutes). **Fortress Grid**: defences reach 25% further. **Last Line**: defences have 30% more health |

### Netrunner (the Mesh and drones)

| Rank | Cards |
|---|---|
| 2 | **Rookery**: unlocks the Rookery at the Foundry, a carrier with four attack drones that replace themselves ($1,450). **Relay Drop**. **Deep Mesh**: the Mesh's range bonus is 50% bigger than it was |
| 3 | **Blind**. **Ghost Signals**: the Hush, the Kite and the Cipher take 30% less time to build. **Drone Plating**: drones have 25% more health |
| 4 | **Recall**. **Rapid Fabrication**: drones are replaced twice as fast. **Wide Mesh** |
| 5 | **Total Network** (capstone): for 30 seconds every unit you own counts as linked to the Mesh, wherever it stands (cooldown 4 minutes). **Swarm Doctrine**: drones deal 20% more damage. **Full Spectrum**: the Mesh reaches 50% further than before |

The same power sits at different ranks for different generals (Blind is rank 2 for Standard and Skyward, rank 4 for Hardlight and rank 3 for Netrunner). The cards, their words and the ladders are `tools/content/generals.json`; `docs/formats/content-toolchain.md` says how the build makes them.

## Not yet designed

Wrecks and damaged states, and the unit asset contract for real models. (Voice and sound direction is done: see [audio.md](audio.md).)

## Cipher concepts (graphics lane, 2026-10-27)

**solar.io picked option B (2026-10-27).** It is promoted to `art/cipher.webp` for the model build, which waits for the infantry recipe pilot.

*Options for solar.io's pick; nothing is modelled yet.* The Cipher (hacker, Muster Point, $300, `argent.json`) has no art. Look direction from the Design session: a non-combat tech specialist who walks into the Command Hub to add time to a hack, so it reads as a hacker, never a soldier (no rifle), in Argent's white and cyan clean tech.

| Options | Recommended, and why |
|---|---|
| <img src="argent/art/cipher-a.webp" width="200"> <img src="argent/art/cipher-b.webp" width="200"> | **B.** The folding uplink mast with its square panel stands above the head, a shape no other Argent infantry has, so from the game camera it reads as the signals operator at once; the tablet held up in both hands shows the job. A follows the Look line closely (wrist console, tablet under the arm), but at game size it is a slim white figure that differs from the Warden and the Sweeper only by its missing gun. The mast is thin: the 3D step should thicken it so it survives the far LOD. Departure from the Look line in B: the mast, and the tablet held up instead of under the arm. |

Made as every Argent render (README, "How the realistic renders are made"): Nano Banana 2.1 Advanced on Wiro at 2K, the Argent system instructions, the Conductor render as reference, stored at 1024 px in `argent/art/cipher-<option>.webp`. The exact prompts are in `argent/concept-prompts.json`, the hosted URLs in `argent/concept-urls.txt`. Once solar.io picks, copy the option to `art/cipher.webp` and append `cipher <url>` to `concept-urls.txt` (`build_units.py` takes the last line for a slug).


## Modes

Argent has no mode of its own: its Defensive and Aggressive units now belong to the Hardlight and Netrunner generals (`tools/content/generals.json`).

- **Hardlight:** the Relay Pylons carry the light arc gun.
- **Netrunner:** the Forward Relay can be built.

### Forward Relay

**Built at:** Foundry · **Cost:** $1,200 · **Needs:** the Netrunner general

**Netrunner general: field relay.** Armoured relay truck that carries the drone network to the front: a tall sensor mast that sees far and finds stealthed units, a repair arm for the vehicles around it, a point-defence laser for missiles and shells and a light arc gun. It is a Mesh anchor of its own. Only an Aggressive commander can build it.

**Abilities**

- Only Netrunner commanders can build it
- Detects stealthed units in a wide radius
- Repairs nearby vehicles and infantry
- Mesh anchor: always projects the Mesh around itself, wherever it stands
- Point defence: shoots down incoming missiles and shells
- Arc gun against infantry and drones

**Strong against:** Stealthed units (finds them) · **Weak against:** Anything armed · **Countered by:** Kill it before the army it supports

**Look:** Six-wheel armoured truck in white ceramic panels, a tall telescoping sensor mast with a cyan dish at the top, a folded repair arm with a welding head, cyan light strips, team-colour panels.

## Forward Relay concepts (graphics lane, 2026-10-27)

*Options for solar.io's pick; nothing is modelled yet.* The Forward Relay (Netrunner general, Foundry, $1,200, `argent.json`) has no art. Look line from the Design session: a six-wheel armoured truck in white ceramic with a tall telescoping sensor mast, a cyan dish on top and a folded repair arm. As the one vehicle only an Aggressive commander can build, it should stand out from the Foundry's regular vehicles at game size.

| Options | Recommended, and why |
|---|---|
| <img src="argent/art/forward-relay-a.webp" width="200"> <img src="argent/art/forward-relay-b.webp" width="200"> | **B.** Its mast is about twice as thick as A's and the dish faces up with a lit cyan rim, so from the game camera it reads as a cyan ring on a pole above everything else in the army, and the thick mast has a better chance of surviving the far LOD. The cab-less wedge body is new to the Foundry, while A's cab-forward truck sits close to the Mender (also a white six-wheel support truck), so A stands out by its mast alone. Cut out and scaled beside the Sabre and the Mender at the default camera and the proposed size (below), B is a little larger than the Sabre and the only one with anything tall on it. Departures from the Look line in B: no driver cab (the Dart has none either), and the repair arm stands on its own swivel base instead of lying folded. The orange collar at the mast foot is team colour. A follows the Look line closely and is the fallback. |

Made as every Argent render (README, "How the realistic renders are made"): Nano Banana 2.1 Advanced on Wiro at 2K, the Argent system instructions, the Conductor render as reference, stored at 1024 px in `argent/art/forward-relay-<option>.webp`. The exact prompts are in `argent/concept-prompts.json`, the hosted URLs in `argent/concept-urls.txt`. It replaces no Zero Hour unit, so the 3D step needs a size: about 48 x 20 world units is proposed (between the Sabre, 44 x 17, and the Anvil, 56 x 24). Once solar.io picks, copy the option to `art/forward-relay.webp` and append `forward-relay <url>` to `concept-urls.txt` (`build_units.py` takes the last line for a slug).

### Forward Relay: 3D model (2026-10-27)

Built from concept B (`art/forward-relay.webp`, `forward-relay` in `concept-urls.txt`) through the standard recipe: Tripo multiview and model (80 credits with the segmentation, 120 in all), parts approved by eye (six `TIRE_*` wheels, hull as one piece), turned 60 degrees to face +X, LOD0 and LOD1 baked, team mask on the orange mast collar and side panels. Hull and wheels 150k / 80k triangles (LOD0 / LOD1). The model is 10.7 m long, 5.75 m wide and 10.8 m tall to the dish: about 48 x 26 world units on the ground and 49 high. The mast and the repair arm are part of the hull (static). In the ruleset the archetype footprint that fits it is about 32 x 18 (the model's length over 1.54, the vehicle ratio).

## Relay Pylon concept (2026-12-21)

*It has its own model: see [below](#relay-pylon-3d-model-2026-12-21).*

| Unit | Picture | What it shows | What the model needs |
|---|---|---|---|
| **Relay Pylon** | <img src="argent/art/relay-pylon.webp" width="150"> | A slim square white column on a footing with four buttress feet, a cyan strip up each face, an orange band, and a large cyan lens held by four prongs. The same pylon as in the Relay Drop power's picture. | A structure (10 x 10, 30 high) with no moving part. One muzzle at the lens, for the arc gun the Hardlight general adds. The lens and strips are the glow. |

Made as every Argent render (README, "How the realistic renders are made"): Nano Banana 2.1 Advanced on Wiro at 2K, the Argent system instructions, a finished Argent render as reference, stored at 1024 px in `argent/art/<slug>.webp` with icons in `argent/icon512` and `argent/icon`. Prompts are in `argent/concept-prompts.json`, URLs in `argent/concept-urls.txt`; a letter after the slug is a candidate, and the picture that was edited into the picked one is listed with it.

### Relay Pylon: 3D model (2026-12-21)

Generated from the concept picture with Tripo H3.5 (85 credits: views and model; it has no parts), then built by `build_units.py`. Pack `u2050-argent-ext`. 4.0 m square on the ground and 8.2 m tall, drawn 18 world units wide and 37 tall.

- **Muzzle.** One point at the lens, 7.5 m up. The arc gun the Hardlight general adds fires from there.
- **Size.** Structures take no `grow`. An `overrides` scale of 4.5 in `art-scale.json` keeps the 10 x 10 box the rules already had; anything over 4.54 would round the box up to 12.
- **Team colour.** The orange band below the lens.
