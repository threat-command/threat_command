# The Nanite Cloud (`docs/components/drone-cloud.md`)

Players read "Nanite Cloud" (solar.io, 2026-11-25). The ids stay `u2050.Power_DroneCloud`, `u2050.DroneCloudSwarm` and `u2050.OCL_DroneCloud`: the power row keeps its name in the design file and `assignments.json` gives it `"label": "Nanite Cloud"`, which the strings and the help page read (`powerLabelOf`).

**Owner:** 2050 faction identity plan task FI-7 slice S1 (`docs/plans/2050-fi7-powers.md`, "S1. Drone Cloud") · **Status:** ported · **Zero Hour module:** none (2050 only). It replaces the Orbital Lance beam: the structure keeps its id (`u2050.OrbitalLance`), model and Ops Center gate, and its power is now `u2050.Power_DroneCloud`.

## What it does

Argent's superweapon makes a slow cloud of nanites at the spot the player picks. The cloud is an object the player owns, selects and drives with ordinary move orders. For its 20 seconds it does 75 damage a second, whatever the armour, to every enemy object on the ground within 225 of it: soldiers, machines and buildings. (solar.io, 2026-12-14: "make the cloud wider and increase the damage so it is meaningful". Was 15 a second within 150.) Its own side, allies and neutrals are not hurt; nor is an enemy aircraft in the air. When the cloud is gone the damage stops.

- **The power** (`tools/content/archetypes/abilities.json`, `droneCloud`): a `power.spawn` on the structure with a creation list that makes one `u2050.DroneCloudSwarm` at the target. Reload 270 s, public timer, radius 225 (the cursor).
- **The object** (`helper.cloud` in `archetypes/support.json`): kinds `unattackable`, `aircraft`, `selectable` (so no weapon can pick it and the player can), the `cloud` locomotor (speed 30 a second, hovering 60 up; `archetypes/locomotors.json`), `ai.heli` (the move order), `lifetime` (20 s = 600 ticks, then it is gone), `death.powerCompletion` (the sim announces `specialPowerCompleted` when it is gone) and `fireWeapon.periodic` with the nanite weapon.
- **The nanites** (`naniteSwarm` in `archetypes/weapons.json`, id `u2050.Weapon_DroneCloudNanites`): `unresistable` damage 37.5 every 500 ms (75 a second, the first hit on the cloud's first tick, so 40 hits in its life: 1,500), `radiusDamageAffects` `enemies` and `notAirborne`, primary radius 225. The `strikeSight` circle that opens the base shield where it lands is the same 225 (`archetypes/abilities.json`). `fireWeapon.periodic` (`fire/periodic.ts`) fires it at the cloud's own position.
- **How the ring is measured.** Radius damage reaches an object when the distance from the cloud's centre to the object's *bounding sphere* is within the radius, in 3D (`combat/radiusDamage.ts`, `pointToSphere3d`). The cloud hovers 60 up and a soldier's sphere is 10 across, so for soldiers the 225 ring is the drawn ring (one 215 away is hit, one 240 away is not). A big object is hit from further, by its own size: an Assembly Plant (sphere 79) is hit with its centre 200 away. That is the footprint touching the ring, and it is intended.

The Zero Hour damage path is untouched. The old armour strip is gone from the rules: the `stripped` status (`packages/packs/src/simConditions.ts`, bit 50) and its read in `combat/body.ts` remain in the engine, set by nothing.

## Steering

There is no component for it: the cloud is a unit-like object with a locomotor and a move order. Select it and move it. The AI does the same (below). The 2050 snapshot marks the cloud selectable like any object without the `unselectable` status. Its picture is a swarm of nanites that trails behind the cloud as it flies ("Client" below).

## Tests

- `packages/sim/tests/combat/naniteCloud.test.ts` (the real rules): an Assembly Plant under the cloud is at exactly 1,500 - 750 after 10 s; a Sabre (240) dies by tick 90 and a Jack (90) by tick 30; a Command Bunker under it ends at exactly 2,600 - 1,500 once the cloud is gone (and no lower later); a Jack 215 away is hurt and one 240 away is not; the cloud's own Sabre and Assembly Plant, an allied Jack and an enemy aircraft in the air are not hurt; the cloud is gone at tick 601.
- `tools/content/tests/fi7-s1.scenario.test.ts` with `packages/sim/scenarios/u2050/powers/argent/drone-cloud.json`: a Command Bunker, a Snoop and a Jack under the cloud and a Jack 215 away, a Jack 240 away, the cloud's own Jack and Assembly Plant; the bunker ends at 1,100, the machine and the two near soldiers are dead, the rest keep full health (check `health`, `alive`); the cloud moves 200 (check `position`) and its 20 s life ends it. The scenario is run again on copies of the rules without the nanite damage, with a 40 s life, hitting allies, with a radius of 150 (main's) and of 300, and without the locomotor, and each fails on its named check. A checkpoint during the flight, after it and near its end restores to the same hashes.
- `tools/content/tests/argentNanite.scenario.test.ts` with `packages/sim/scenarios/u2050/argent/nanite-cloud-fusion-plant.json`: a cloud held over a Fusion Plant (650) and a Command Bunker (2,600) kills the plant (by tick 255) and leaves the bunker at 1,100; on main's numbers (7.5, radius 150) the plant is alive, on the named check.
- `packages/sim/scenarios/u2050/abilities/power-drone-cloud.json` (listed in `tools/content/tests/abilities.scenario.test.ts`): the structure's power is ready 270 s after it stands and, pressed, makes the cloud; with the power modules removed no cloud is made.
- `tools/content/tests/abilitiesFG.test.ts`: the power, the creation list, the object's rows (20 s, no aura, the periodic weapon) and the weapon's row. `strings.bind.test.ts`: the name "Nanite Cloud" on the power, its buttons and its tooltip.

## The AI

`packages/sim/src/aiplayer/doctrine/droneCloud.ts`, a doctrine pass (`PASS_CLASSES`), no state.

- **Fire:** the best spot is the position of an enemy object with the most enemy value within 225 of it, at least 1,500. An object is worth its build cost times min(1, 1,500 / maximum health) (1,500 is what the cloud does in its life), a unit at half because it walks out. The cloud does its own damage, so none of the AI's units has to be near. The press is one the sim accepts (the module is ready, finished, powered and enabled). The rule is `droneCloud` in the AI events.
- **Steer:** every 30 ticks each own cloud is sent to the spot of greatest enemy value within 300 of it (it flies 600 in its life), with a plain `move`, unless it is already going to within 60 of that spot. A cloud is recognised as an aircraft object with a `fireWeapon.periodic` component. The rule is `cloudSteer`.
- Test `packages/sim/tests/aiplayer/droneCloudAbilities.test.ts`: it fires on enemy buildings or units with none of its own near; it stays quiet below the value floor (two Fusion Plants, 1,300), for a lone Command Bunker (price 2,200, worth 1,269), and while the power charges; it moves the cloud after a cluster that moves 250 away, ignores one 400 away, and gives no second order for one that stays.
- The `aiPowers` gate (`packages/mapkit/tests/aiPowers.test.ts`) holds the items `droneCloud` (the power is fired) and `cloudSteer` (the rule).

## Client

The `cloud` look (`docs/client/fx.md` "The Nanite Cloud") draws the area as a swarm of up to 20,000 motes that moves as one flock inside a line in the owner's colour at the true damage radius. It comes down out of the sky as a twisting rope, opens out over its first second, sends a stream of motes onto every thing the sim says it is hurting (they climb away glowing), and goes out mote by mote over its last 1.7 seconds. The picture only reads the sim: the object's pose, its age and the `damaged` events whose source is the cloud. Its radius (225) and life (600 ticks) come from the rules (`tools/world/make-generic-look.ts` reads the nanite weapon's radius and the lifetime).

The strike marker (`docs/client/superweapon-tells.md`) only announces the cloud: it fades after half a second, as the swarm comes down, because the player flies the cloud away from the fired point and the cloud draws its own edge.

## Notes

- Numbers (speed 30, 20 s, 75 a second, radius 225, reload 270 s) are the B6 rebalance of the Argent unit pass (solar.io's request, 2026-12-14; before it 15 a second, radius 150). The balance gate retunes them (`naniteSwarm` damage, `MIN_VALUE`).
- Ranking the cloud among a faction's units for victory or the idle-unit button is not done: it is an object without the `score` and `vehicle` kinds.
