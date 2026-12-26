# `ai.missile`

**Owner:** WP-C · **Status:** partial (flown through the thrust locomotor when its template has one, kinematic otherwise; jamming and bridge layers are not ported) · **Phase:** normal
**Zero Hour module:** MissileAIUpdate (`MissileAIUpdate.cpp:652` update, `:501` doAttackState, `:581` doKillState, `:388` detonate) · **Plan:** 6.2
Code: `combat/projectiles/missile.ts`

## What it does
A powered projectile: coasts during an ignition delay, accelerates, homes on its target, locks on close in, flies straight at it and explodes; runs out of fuel and falls if it never arrives.

## Configuration
`tryToFollowTarget`, `fuelLifetimeMs`, `ignitionDelayMs`, `initialVelocity`, `maxSpeed` (per second), `acceleration` (per second^2, default instant), `turnRateDegPerSec` (180), `distanceToTravelBeforeTurning`, `distanceToTargetForLock` (75), `detonateOnNoFuel`, `useWeaponSpeed`, `killSelfDelayMs` (100).

## Behaviour
- **Top speed (integration).** The ini has no `MaxSpeed` for a missile: EA flies it with its locomotor and `MissileAIUpdate` only sets the acceleration (`m_maxAccel`, unlimited unless `UseWeaponSpeed`). The factory takes `maxSpeedPerTick` from the template's `normal` locomotor set when the config has none (an explicit `maxSpeed` and `useWeaponSpeed` win). Before this a real missile kept its launch velocity (the Tomahawk 1.7 per tick against its locomotor's 6.7), ran out of fuel short of the target and did no damage; `tests/combat/missile.test.ts` "the top speed of a missile is its locomotor speed" fails without it.
- M1 States: launch (coast at the initial speed for the ignition delay), attackNoTurn (accelerate, straight until `noTurnLeft` is spent), attack (steer toward the target at the turn rate), kill, killSelf, dead.
- M2 Lock: 2D distance to the target < lock distance (halved for ground aim points) switches to kill.
- M3 Kill: fly straight at max speed; when the distance <= one step snap to the target and detonate.
- M4 Fuel out: with `detonateOnNoFuel` explode in place; otherwise coast with gravity and, on reaching the ground, explode only within 30 of the target, else die silently.
- M5 Target destroyed while tracked: run out of gas and die without exploding.
- M6 After detonation the missile lingers `killSelfDelay` ticks, then is destroyed; the blast happens once.

## Vectors
`missile.test.ts` (hand computed): initial 5/tick, ignition 18 ticks gives x = 190 after 18 updates; lock at x = 330 on update 32; detonation on update 39 after launch.
| Vector | Pins | Fails when |
|---|---|---|
| detonation 39 ticks after launch | M1-M3 | ignition, lock distance or kill-run changes |
| steering maths | `steer` rotates at most the limit | limit ignored |

## Thrust flight (Milestone 6b phase 0, decision M6b-D6)
A missile whose template has a `physics` component and a `thrust` locomotor (every one of the 44 in the stock pack) is flown THROUGH that locomotor, as EA does. One without them (the synthetic fixtures that predate the port) keeps the kinematic flight above and hashes its `speed` and heading rather than the locomotor's.
- T1 Launch: a motive force of `mass x initialVelocity` along the launch direction: the bearing from the launcher to the target, `Z += 2 * zFactor` where `zFactor = max(0, rise) / run` (centre to centre), normalised (EA `projectileLaunchAtObjectOrPosition`). The locomotor's `pitch` is set to that direction's elevation so `forwardDir` agrees.
- T2 Before ignition the locomotor is not driven (EA caps its acceleration and turn rate at 0, which comes to the same): the missile coasts under gravity for `ignitionDelay`.
- T3 After ignition each tick calls `moveTowardsPosition` (the thrust branch: `thrustDirection` solved for the target's current position, within `maxThrustAngle` of the heading, the heading following the velocity at the turn rate) at the locomotor's top speed. `UseWeaponSpeed` caps the locomotor at the weapon's speed. ATTACK_NOTURN holds the turn rate at 0 until `distanceToTravelBeforeTurning` has been flown (measured as the distance moved since the last tick).
- T4 Cruise and dive: a locomotor with a `preferredHeight` (the Tomahawk's 120, damping 0.7) cruises there; within `distanceToTargetBeforeDiving` (2D) of the target `preciseZ` is set (EA `setUsePreciseZPos`) and the goal is the target's own height. KILL always sets it.
- T5 Lock and KILL as before (lock inside `distanceToTargetForLock`, halved for a ground aim point), but KILL keeps steering with the locomotor. It detonates when within one tick's travel (the larger of the velocity and the locomotor's minimum speed) of the target, snapped onto it, or just past its closest approach when that was within three steps.
- T6 Out of fuel: `detonateOnNoFuel` explodes in place. Otherwise the locomotor is no longer driven, physics (gravity, air friction) takes the missile down, and on the ground it explodes within 30 of the target and dies silently otherwise.
- T7 Countermeasures: the decoy switch re-aims `victim` at the flare; the locomotor chases whatever `targetPoint()` says, so it needs no change.

Deviations from EA, both knowingly kept: the launcher's barrel pitch is not modelled (the launch direction is the bearing, raised by the `zFactor` term), and KILL does not set the `braking` status (physics keeps integrating the missile, which snaps onto the target instead).

Effect on the stock scenarios (the one planned hash re-record, M6b-D6). A Tomahawk now climbs to its 120 cruising height and dives, so a shot arrives 11 to 15 ticks later than the straight kinematic one and does the same damage (a static target 440 away: damage at tick 137 before, 151 now). Across a battery of every template that fires a missile (165, each against a stationary victim for 500 ticks) the victim's final health is the same as with the kinematic flight in every trial; 9 of them launch one to three more missiles before it dies. Eight real scenarios changed their hashes; the only outcome that changed is `m6-ai-hard-vs-easy-swapped`, whose seed moved from 7 to 5 (see its description and the commit).

Vectors: `tests/combat/missileThrust.test.ts` (launch 3 per tick at once; no push before ignition; ramp to 6; aiming up at a target above; a 300-away hit in 50 to 66 ticks; follows a walker; the straight run of `distanceToTravelBeforeTurning`; the cruise and the dive; out of fuel). Mutations shown to fail it: no launch push, never steering, never diving, turning during ATTACK_NOTURN, ignoring the `zFactor` term, no lock-on.

## Collision (after Milestone 6b)
- C1 `onCollide` (EA `MissileAIUpdate::projectileHandleCollision` 303): a missile that is not yet armed (armed when the ignition delay ends) is inert, and one that already detonated or is dying ignores everything. An armed one asks the shell's rules (`projectile-dumb.md` P7; `combat/projectileCollide.ts`) about every object the collide pass says it touches, kills garrisoned occupants first if its `garrisonHitKill` says so (the Dragon's flame kills two infantry), else detonates where it is and takes no part in the pass. The victim it knows is the tracked one: a `TryToFollowTarget = No` missile (the Dragon's flame) has none, so only the mask lets it hit anything (`ENEMIES STRUCTURES WALLS SHRUBBERY`).
- C2 Ground contact stays the flight's own business (T6 and the kill-run), not a collision; EA's "hit the ground somewhere unexpected" test for a physics missile is not ported.
Vectors: `tests/combat/projectileCollide.test.ts` ("a missile on the way": an armed missile explodes on an enemy in its path and never reaches the victim; one inside its ignition delay flies through; the default mask lets it through). Mutation shown to fail it: no armed check.

## Not covered
Jamming, bridge layers, ballistic missiles, the launcher's barrel pitch, ground-contact collision of a physics missile.
