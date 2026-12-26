# Drone Operator

First unit design card, and the worked example for [TEMPLATE.md](TEMPLATE.md).

- **Id:** `<pack>.DroneOperator` (pack namespace not chosen yet)
- **Faction:** not chosen · **Zero Hour role it fills:** new role; closest are the Angry Mob (one unit that is really a group) and the Ranger with a Battle Drone
- **Built at:** Barracks · **Prerequisites:** to decide
- **Status:** designed

## Concept

An infantryman whose weapon is a cluster of small drones. He carries no real gun; the drones orbit him, swarm whatever he targets, and are rebuilt over time when shot down. Kill the operator and the swarm drops.

## Role and counters

| | |
|---|---|
| Strong against | Infantry and light vehicles. The swarm reaches over walls and into cover. |
| Weak against | Anything that kills infantry fast, since the operator is the weak point. |
| Hard counter | Rapid-fire anti-air if drones count as air units (see open questions); snipers. |

## Mechanics

Everything except the upgrade that adds drones already exists in Zero Hour. Only the combination is new: a *mobile infantry* spawner whose spawn are *armed drones*.

| Mechanic | Zero Hour precedent | Engine component | Cost |
|---|---|---|---|
| Keeps N drones alive and rebuilds one every few seconds when lost | `SpawnBehavior` on the Angry Mob (10 members, 30 s) and the Stinger Site (3 soldiers, 30 s) | spawn | existing |
| Drones follow him, guard him, and fly to his target when he attacks | `SlavedUpdate` on the Battle Drone (guard range 35, attack range 75) and Stinger Site soldiers | slaved | existing |
| Drones attack only when he does, not on their own | `SlavesHaveFreeWill = No` on both precedents | spawn | existing |
| Drones die when he dies | `SpawnedRequireSpawner = Yes` on the Stinger Site | spawn | existing |
| Drones hover | Battle Drone locomotor (`Surfaces = AIR`, speed 40) | locomotor | existing |
| He picks targets without a real weapon | The Angry Mob leader carries a near-zero-damage "harmless weapon" so the AI can set targets for the mob | weapon, or a proper targeting component | combination (or new, see open questions) |
| Mobile infantry spawner with armed flying spawn | ZH has mobile spawners (Angry Mob) and armed spawn (Stinger Site), never both | spawn + slaved + weapon | combination |
| Upgrade raises the drone count | None: `SpawnBehavior` has no upgrade hook | spawn, with an upgrade-driven count | new component capability |

## Weapons

| Slot | Weapon | Damage type | Range | Notes |
|---|---|---|---|---|
| Operator | Designator | none | 150 | Picks targets only. Could be a weak sidearm instead. |
| Each drone | Drone gun | small arms | 110 | Battle Drone machine gun as the starting point: 1 damage every 100 ms. |

## Upgrades

| Upgrade | Researched at | Effect | Cost |
|---|---|---|---|
| Swarm Expansion | Tech building | +2 drones per operator | to tune |
| Drone Plating | Tech building | +50 drone health (as USA Drone Armor) | to tune |
| Rapid Fabrication | Tech building | Lost drones rebuild twice as fast | to tune |

## Starting numbers

| Field | Value | Borrowed from |
|---|---|---|
| Operator cost | $600 | between the Ranger ($225) and the Angry Mob ($800) |
| Operator health | 180 | Ranger |
| Drones maintained | 4 | between the Stinger Site (3) and the Angry Mob (10) |
| Drones at spawn | 4 | Angry Mob builds its first members without the delay (`InitialBurst`) |
| Drone rebuild delay | 10 s | the 30 s precedents are too slow for a unit whose drones are its only weapon |
| Drone health | 100 | Battle Drone |
| Drone speed | 40 | Battle Drone |
| Leash when guarding / attacking | 35 / 75 | Battle Drone |

## Art and audio

- **Models:** operator (infantry), drone (small, readable at RTS zoom, team colour on the hull), drone debris.
- **Animations:** operator idle, walk, a "directing" gesture while the swarm attacks, death. Drone hover idle and a spin-up on launch.
- **States shown on the model:** the operator's control rig glows while drones are active; the drone shows damage. Swarm Expansion and Drone Plating show on the drone.
- **FX:** drone launch, drone muzzle flash and tracers, drone explosion, rebuild shimmer on the operator.
- **Audio:** drone swarm hum, drone gun, drone death, operator voice set (select, move, attack).
- **Cameo:** operator with drones.

## Prototype test

Run with placeholder art (cubes for drones) as soon as the sim can move and fight.

1. 1 operator vs 5 Rangers: should win when micro'd, lose if parked in the open.
2. 1 operator vs 1 Gattling Tank: should lose clearly (fast anti-infantry and anti-air).
3. 3 operators vs a garrisoned building: drones should reach the garrison; decide whether that is fair.
4. Kill the operator mid-attack: every drone drops within one tick.
5. Lose every drone: rebuild timing matches the delay, and the operator is defenceless meanwhile.

## Open questions

1. **Air or ground?** If drones are air units, all anti-air counters them, which is a strong and readable counter. If they are ground (like Battle Drones, which are vehicles that hover), only general fire does.
2. **Targeting.** Copy the Angry Mob's harmless-weapon trick, or give the engine a proper "commands spawn" targeting component? The trick costs nothing now; the component is cleaner and would serve every future swarm or carrier unit.
3. **Can drones be selected or ordered separately?** The precedents say no. Keeping it that way keeps the unit simple to control.
4. **Faction and tech tier.**
