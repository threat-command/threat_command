# Component: `battlePlan` and `spyVision` (`docs/components/battle-plans.md`)

**Owner:** WP-B · **Status:** ported (cannon turret centring not ported) · **Phase:** normal
**Zero Hour modules:** `BattlePlanUpdate` (`:137-857`), `Player::changeBattlePlan` (`Player.cpp:3406-3640`), `SpyVisionUpdate` (`:50-230`) · **Plan:** section 5.6

## What it does

The Strategy Center is a state machine, idle -> unpacking -> active <-> packing, driven by the plan its player chose through the `battlePlan` command (Bombardment, Hold the Line, Search and Destroy). A plan counts for its player only while active. Spy vision lets a player look through the enemy's eyes.

## Configuration

`battlePlan`: `specialPower`, the three `*PlanAnimationTimeMs` (7,000 ms = 210 ticks), `transitionIdleTimeMs`, `validMemberKindOf` / `invalidMemberKindOf`, `battlePlanChangeParalyzeTimeMs` (150 ticks), `holdTheLinePlanArmorDamageScalar` (0.9), `searchAndDestroyPlanSightRangeScalar` (1.2), `strategyCenterSearchAndDestroySightRangeScalar` (2.0), `strategyCenterSearchAndDestroyDetectsStealth`, `strategyCenterHoldTheLineMaxHealthScalar` (2.0), `strategyCenterHoldTheLineMaxHealthChangeType`. `spyVision`: mux upgrade, `needsUpgrade`, `selfPowered`, `spyOnKindOf`, `selfPoweredDurationMs`, `selfPoweredIntervalMs`.

## State (hashed)

Per center: status, plan, the status deadline tick, bonus flags. Per player: count per plan and the accumulated bonus. spyVision: deactivate tick, active, reset flag, disabled-until.

## Behaviour

1. R1 (BP1) the command starts unpacking on the command tick; the plan becomes active 210 ticks later and counts nothing before.
2. R2 (BP2, BP3) members are `INFANTRY CAN_ATTACK VEHICLE` without `DOZER STRUCTURE AIRCRAFT DRONE`; an object made or captured while a plan is active gets the owner's bonus within a tick (the active center scans its owner's objects every tick).
3. R3 (BP4) Hold the Line: damage x0.9 for members; the center's maximum health doubles keeping the ratio, and returns on pack.
4. R4 (BP5) Search and Destroy: members see x1.2, the center x2.0 and its detector is enabled; reverts on pack.
5. R5 (BP6) Bombardment sets the weapon-bonus condition on members; the center's cannon may fire only while bombardment is active (`noAttack` otherwise).
6. R6 (BP7) packing paralyses members for 150 ticks from the start of the pack; the new plan unpacks 210 ticks after the pack, with one idle tick between.
7. R7 (BP8, BP9) the same plan again changes nothing; a command to a non-center is rejected `invalidTarget`; a dead center takes its plan off the army; an object changing owner loses its old owner's bonus.
8. R8 (BP10) spy vision: while active the owner sees the cell around each enemy object of `spyOnKindOf`; the look ends `unlookPersistTicks` after the module's duration.

## Interactions

`power` kernel (`specialPower`), `vision/lookRange` (`scaleSight`, `setVisionSpied`), `stealthDetector.setEnabled`, `body` damage scalar, `weaponBonuses`.

## Vectors

`tests/vectors/battle-plans.json`, `tests/battlePlan/battlePlan.test.ts` (BP1..BP10).

| Vector | Pins | Fails when |
|---|---|---|
| animationTicks 210, paralyzeTicks 150 | R1, R6 | the ms conversion or ordering changes |
| holdTheLine 0.9 / 1,600 | R3 | scalars are ignored |
| searchAndDestroy 1.2 / 2.0 | R4 | scalars are ignored |
| BP2 | a new object has the bonus | new objects are not brought up to date (mutation 15) |

## Not covered

Turret recentre before packing; sound, announcements, radar blip.
