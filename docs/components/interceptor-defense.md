# Component: `interceptorDefense` (`docs/components/interceptor-defense.md`)

**Owner:** 2050 (Argent pass) · **Status:** ported (the shot is skin) · **Phase:** normal
**Zero Hour module:** none. The class is the `pointDefenseLaser` class (`docs/components/point-defense.md`, `combat/pointDefense.ts`) with a narrower beat and a price.

## What it does

The Argent Interceptor's point defence. It shoots down an enemy projectile of a listed kind (artillery shell, ballistic missile, guided or unguided missile) that is aimed at the Interceptor, or at a friendly unit or building that stands within `scanRange` of it. Every shot spends ONE ROUND of the clip of the weapon in `slot` (the primary: the capacitor missile, a clip of four, six with Capacitor Banks), the round its missiles would fire. A round spent on a shell is not there for the next tank. This is not the Paladin's free laser: with no round to spend it takes no shot.

## Configuration (`InterceptorDefenseConfig`)

The fields of `PointDefenseLaserConfig` (`weapon`, `primaryTargetTypes`, `secondaryTargetTypes`, `scanRateMs`, `scanRange`, `predictTargetVelocityFactor`) plus `slot`, the weapon slot whose clip pays. 2050 values (`tools/content/archetypes/components.json`, `weapons.json` `interceptorShot`): kinds `smallMissile`, `ballisticMissile`, `artilleryShell`; `scanRange` 240 (how far a friend may stand, and how far out a projectile is looked for); the shot's `range` 240 and `delayMs` 150; `slot` `primary`.

## Behaviour

- R1 *Which shots.* The point-defence scan's own tests first (an enemy projectile of a listed kind in `scanRange`, seen, in line for the weapon's `targets`), then the guard rule: the projectile's `intendedVictim` (`ProjectileLaunch.aimedAt`) is the carrier, or a live friendly object (own or allied, unit or building) within `scanRange` of the carrier. A shot aimed at the ground (no victim), at an enemy's own object, or at a friend farther away is left alone and costs nothing. The rule keys on the projectile's kind, never on the unit that fired it.
- R2 *The price.* A shot needs a round: the clip has rounds left and is not being reloaded (`Weapons.roundsReady(slot) > 0`). The shot spends one (`Weapons.spendRound(slot)`): the clip counts down exactly as a fired missile counts it, and the round that empties it starts the normal clip reload (5 s, `clipReloadMs`), during which the Interceptor intercepts nothing and fires no missile. A clip that still holds rounds keeps its fire gate: the next missile is not delayed. No round is spent on a shot that does not happen (no tracked target, a target already dead).
- R3 *No reserve, no priority.* Rounds are not held back for ground targets and a shell is not weighed against a unit: whichever call comes first spends the round. Interceptions are instant; the shot's delay (150 ms) is the time between two interceptions.
- R4 *Off.* The module does not run while the carrier is disabled (EMP, Blackout, Contagion, Trojan), underpowered (the kind `powered`) or under construction (`tests/combat/pointDefenseDisabled.test.ts` for the same rule on the Forward Relay).
- R5 *Everything else* (scan cadence, range, reload, the shot and its `weaponFired` event with slot `tertiary`) is the point-defence laser's, and the hash state is the same four fields. A weapon with no clip (`clipSize` 0) has no rounds to spend, so the Interceptor would intercept nothing: the 2050 Interceptor always has one.

## Measurement (one Interceptor, a Fusion Plant, a Depot 100 east of it, a battery shooting it from the south; the real units and rules)

One clip is the budget: four interceptions (six with Capacitor Banks), then 150 ticks (5 s) until it can again. How many of a battery of four that fire at the same instant are stopped (the rest land), by the unit's projectile kind:

| battery of 4 | kind | stopped |
|---|---|---|
| Ember (Kiln) | artillery shell | 4 |
| Pyre (Kiln) | artillery shell | 4 |
| Longbow (Argent) | ballistic missile | 3 |
| Lancer (Argent) | guided missile | 3 |
| Mandate (Null Directive) | guided missile | 3 |
| Breaker (Kiln) | guided missile | 2 |

Six at the same instant against Capacitor Banks: Ember and Pyre 4, Longbow, Lancer and Mandate 3, Breaker 2. A volley is limited by the few ticks a shell spends inside the reach, not by the clip; the clip is what runs out when the volleys keep coming: a battery that fires every few seconds empties four rounds in two volleys and the Interceptor is then blind for 5 s. Not measured: the Sling (Fray), which did not fire in the test layout; it shoots the same ballistic missile as the Longbow.

## Vectors

`tests/combat/interceptorDefense.test.ts` (a full clip stops four shells at a neighbour and the fifth lands; the clip comes back after a reload of 5 s; a raider is not shot while the clip reloads; a shell at the Interceptor itself; six charges with Capacitor Banks; a shot beyond reach or at an enemy is left alone; shell, ballistic and guided missile alike; the kinds come from the rules; disabled and browned out), scenario `argent/interceptor-spends-clip` with `tools/content/tests/argentInterceptor.scenario.test.ts` (two mutations: no point defence; the free laser), and the computer's own Interceptors in `packages/mapkit/tests/aiInterceptor.test.ts`.

## Not covered

The look and sound of the interception (it reuses the laser kind's fire and impact effects).
