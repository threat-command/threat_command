# Component: `ai.basic`, `ai.transport` (`docs/components/ai-states.md`)

**Owner:** WP-A · **Status:** partial (the M4 state set; enter, dock, hunt, wander, panic, retaliation later) · **Phase:** normal
**Zero Hour module:** `AIUpdateInterface`, `TransportAIUpdate` (`GameLogic/Object/Update/AIUpdate/`), `AIStates.cpp`, `AIGuard.cpp`, `AIUpdate.cpp:4459-4575` · **Plan:** `docs/plans/milestone-4.md` section 6.3

## What it does

The brain of a unit: it turns commands (move, attack, attack-move, guard, stop) and the idle mood check into calls on the unit's
locomotion (`Locomotion`, WP-B) and weapons/turrets/targeting (`Combat`, WP-C). It fills `obj.slots.ai` (`AiSlot`). `ai.transport` is the
same machine in M4 (container commands come with M5). Auto-acquire and guard treat every player as human (idle units do not chase).

## Configuration (all optional; a v0 placeholder `{}` gives the defaults)

| Field | Unit | Meaning |
|---|---|---|
| `autoAcquire.whenIdle` | bool, default true | idle units look for targets (`AutoAcquireEnemiesWhenIdle`) |
| `moodCheckRateTicks` (from `moodCheckRateMs`) | ticks, default `gameData.moodAttackCheckRateTicks` (60) | `MoodAttackCheckRate` |
| `forceIdleTicks` | ticks, default 30 [unverified vs `ForceIdleMSEC`] | delay after entering idle before the first check |
| `closeEnoughDist` | world units, default 1 | arrival tolerance for plain moves |

Globals from `GameData`: guard inner/outer modifiers (1.8/2.2 human), `guardChaseTicks` (300), `guardEnemyScanTicks` (15), `guardEnemyReturnScanTicks` (30).

## State

Current state name, `nextTick` (state sleep), commanded goal, and per state: idle `nextCheck`, `randomise`; moveTo `to`, `blockedFor`;
engagement target, options (`canPursue`, exit centre/radius/give-up tick), weapon slot, approach goal and tick; attackMove `to`, `fighting`, `nextScan`, `blockedFor`;
guard phase, post, guardee, nemesis, `nextScan`, exit conditions; moveAway `to`, `age`. All are hashed, in state-name order.

## Behaviour

- **R1 idle.** On entry the next check is `forceIdle` ticks away. A check re-arms `moodCheckRate` ticks ahead; the first one is offset by a uniform integer in
  [-rate/2, +rate/2] from the logic RNG (EA `m_randomlyOffsetMoodCheck`). With a weapon and `autoAcquire`, the check asks `combat.targeting.find(self, weapons.maxRange())` (human idle units only
  acquire targets already in attack range, EA `WITHIN_ATTACK_RANGE`) and enters `attackObject` with `canPursue = false`.
- **R2 moveTo.** `Locomotion.setGoal({mode: 'path' (ground) or 'direct' (air), arriveWithin: closeEnough})`. `arrived`/`unreachable` end the move (idle). `blocked` for more than 30 ticks re-issues the goal [unverified N vs `AIInternalMoveToState`]. A unit with no locomotion fails the order and stays idle.
- **R3 attackObject / engagement.** Each tick: give up when the exit radius or give-up tick is passed, the target is dead/gone, or no weapon slot can target it (`weapons.chooseFor`). Out of range (`weapons.inRange`): pursue (`setGoal` with `attackTarget`, `arriveWithin = range - 1 + own and target circle radii`, re-issued at most every 10 ticks when the target moved over 5 units) or, when `canPursue` is false, give up. In range: stop moving, aim (`turrets.aim`, else turn the body with `faceTowards` until within 0.05 rad), and `weapons.fire` when `ready` and aligned.
- **R4 attackPosition.** Same engagement against a ground point (height from the terrain); never ends by itself.
- **R5 attackMove.** Move to the destination; every `guardEnemyScanTicks`, `targeting.find(self, maxRange)`; if found, stop and engage without pursuit, then resume the move; arrival ends the order.
- **R6 guard** (EA `AIGuardMachine`): *idle* scans every `guardEnemyScanTicks` (first scan after a random 0..scan delay) for the closest attackable enemy within the **inner range** `vision x innerModifier` of the post; *inner* engages it and leaves when the target is outside the inner range or gone; *outer* keeps engaging while the target is within the **outer range** `vision x outerModifier`, and gives up `guardChaseTicks` after the target was last inside the inner range; *return* walks to the post, rescanning every `guardEnemyReturnScanTicks` (a found target restarts *inner*); arrival goes back to *idle*. `guardObject` uses the guardee's position as the post and returns to it when it moved more than 20 units.
- **R7 stop.** Clears every goal and returns to idle.
- **R8 moveOutOfTheWay.** An idle unit walks 20 units straight away from the blocker; ignored otherwise.
- **R9 dead.** `onDie` enters `dead`: the goal is cleared and the unit ignores orders.

## Interactions

Reads `slots.locomotion`, `slots.weapons`, `slots.turrets`, `world.services.combat.targeting`, `world.services.partition`, `world.services.terrain`, `world.relationship`, the template's `visionRange`. Fills `slots.ai`. Emits nothing itself. Group orders (`move`, `attackMove`, `guardPosition`) are dispatched nearest-to-goal first, ties by id (`ai/group.ts`).

## Vectors

Behavioural, in `tests/ai/states.test.ts` and the scenarios `synthetic/attack-move.json`, `guard.json`, `guard-engage.json`, `crusaders-vs-overlords.json`.

| Vector | Pins | Fails when |
|---|---|---|
| idle acquires at tick 30, not 29 | R1 force-idle delay | the first check happens early |
| acquired target walking away is not chased | R1 no pursuit | `canPursue` is true for acquired targets |
| cadence in [60,120] (rate 60) and [120,240] (rate 180) | R1 rate and RNG offset | the rate is ignored |
| blocked 30 ticks re-issues the goal | R2 | the re-path is removed |
| first shot at tick 29..34 for a half turn | R3 aim | the aim gate is removed |
| attack-move kills the dummy (9 shots) and arrives | R5 | the scan or the resume is removed |
| guard never beyond 330 of the post and back within 20 | R6 outer range and return | the chase is not bounded (mutation 15) |

## Not covered

Retaliation, hunt, wander, panic, enter/dock, container commands, formations, waypoints, AI-player (computer) modifiers, stealth and shroud filters.

## Behaviours, command source and `followPath` (Milestone 5)

The machine hosts named top-level behaviours owned by other packages (the dozer's tasks, docking, entering a container) in one extra resident state, `behaviour`. `AiSlot.run(behaviour, source)` enters it;
the behaviour's `onEnter`, `update` and `onExit` return the machine's result codes (`CONTINUE` -1, `SUCCESS` -2, `FAILURE` -3 or a positive sleep), and SUCCESS or FAILURE returns to `idle` through `onExit`.
`stateName()` is `behaviour.<name>`. `World.registerAiBehaviour(kind, factory)` registers what `AiSlot.dock(target, source)` (`dock`) and `AiSlot.enter(target, source)` (`enter`) run; with nothing registered they do nothing.
`AiSlot.lastCommandSource()` is `'player'` for the slot's order methods and `run(..., 'player')`, `'ai'` for a fresh object, `moveOutOfTheWay` and `run(..., 'ai')`; it is part of the hash.
`AiSlot.followPath(points, source)` (EA `aiFollowExitProductionPath`) moves through the points in order with the move-to rules and then idles (`src/ai/followPath.ts`).
`ai.basic`, `ai.transport` and `ai.jet` process the `held` disabled type (`docs/components/disabled.md`). Tests: `tests/ai/behaviour.test.ts`.
