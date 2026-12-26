# Component: `ai.jet` (`docs/components/jet-ai.md`)

**Owner:** WP-B · **Status:** ported (hunt and guard-area orders are not wrapped: a jet flies them through the ground AI unchanged; `maxShotsToFire` and carrier decks are not ported) · **Phase:** normal
**Zero Hour module:** `JetAIUpdate` (`GameLogic/Object/Update/AIUpdate/JetAIUpdate.cpp`, 2,629 lines: states 1,589-1,708, `update` 1,200-1,500, `aiDoCommand` 2,402), `AIStates.cpp:5534-5648` (`notifyVictimIsDead`) · **Plan:** `docs/plans/milestone-6.md` section 7.2. The helicopter-only mode of M4 is `docs/components/heli.md`; this page replaces it for an aircraft that has a producer.

## What it does

A jet is a ground-AI unit (it flies move, attack and guard orders through the same machine as every other unit) wrapped in a controller that knows about airfields. A parked jet cannot fly an order, so the order waits as the *pending command* while the take-off sequence runs; when a jet has nothing to do, is out of ammo, or has been idle too long, it flies home, lands, taxis to its slot, orients and reloads. A helicopter runs the same controller with EA's `HeliAIStateMachine` transitions: no runway, vertical take-off and landing, a pad.

## Configuration (`gen.rules/3`, units converted by the content compiler)

| Field | Unit | Meaning |
|---|---|---|
| `needsRunway` | bool | only the literal `true` makes a runway jet; a missing key is a helicopter (every `ai.jet` before M6) |
| `keepsParkingSpaceWhenAirborne` | bool | default true: the slot stays reserved in flight |
| `outOfAmmoDamagePerSecondFraction` | fraction | share of max health lost per second by an out-of-ammo jet circling a dead airfield |
| `takeoffPauseTicks` | ticks | pause at the runway start before the roll |
| `minHeight`, `parkingOffset`, `sneakyOffsetWhenAttacking` | units | |
| `attackLocomotorType`, `attackLocomotorPersistTicks`, `attackersMissPersistTicks`, `returnForAmmoLocomotorType` | | locomotor set choices (EA names) |
| `returnToBaseIdleTicks` | ticks | 0 = a jet never goes home just for being idle |

## State (hashed)

The pending command, the most recent command, the flight state and its enter tick, flags (`allowAir`, `takeoffInProgress`, `landingInProgress`, `useSpecialReturnLoco`, `hasPending`), the return-to-base tick, the reload time and done tick, the current goal route index, the landing pad. A world without jets hashes as before.

## Behaviour

Flight states (`FlightState`): `taxiFromHangar`, `takeoffAwait`, `taxiToTakeoff`, `pauseBeforeTakeoff`, `takingOff`, `returning`, `landingAwait`, `landing`, `taxiFromLanding`, `orient`, `reload`, `returnDead`, `circleDead`. The transition tables are `JET_NEXT` / `HELI_NEXT` in `ai/jet/control.ts` (success target, failure target), copied from `JetAIStateMachine` and `HeliAIStateMachine`.

- **R1 pending command.** A move, attack, guard, stop or enter order to a parked jet is kept (`mostRecent`, `hasPending`); `takeoffAwait` starts; when the sequence ends the order runs. A new order during the roll replaces the pending one but does not interrupt the roll.
- **R2 take-off.** Reserve the slot and runway (the runway is held by one aircraft; the next in line waits one deep at its prep point). Taxi to the runway start, pause `takeoffPauseTicks`, roll along `[runwayEnd at approach height, runwayExit]` with `ultraAccurate` and `preciseZ`; lift is capped at `lift x ratio^2` with `ratio = 1 - distanceToRunwayEnd / runwayTakeoffDist`. At the end the runway is released, `tookOff` is emitted and the layer becomes `air`.
- **R3 attack.** The jet flies the attack through `jetAttackStep`: it fires only inside the weapon's aim delta (30 degrees for the Raptor), otherwise it keeps flying past and comes round. A `RETURN_TO_BASE` weapon is never auto-reloaded (`afterShot` returns whether the clip reloaded; only `autoReload: yes` does).
- **R4 return for ammo.** `weapons.outOfReturnToBaseAmmo()` (all return-to-base weapons empty) sends it home (`returning`); a jet whose victim died goes home at once (EA `notifyVictimIsDead`).
- **R5 landing.** Choose the nearest allied airfield that has a free slot for it (or already holds one for it; a pad helicopter needs none); `landingAwait` waits for the runway, `landing` flies `[runwayApproach, runwayEnd, runwayStart]` with speed capped at the minimum, `landed` is emitted, the layer becomes `ground`, `taxiFromLanding` to the slot, `orient`, then `reload`. An ordered landing (`enter`) is taken for an airfield of the aircraft's own side only (its owner's, captured ones included, or an ally's), whichever faction's airfield it is; a right-click on one gives that order. Test: `u2050/airfieldDockOwner.test.ts`.
- **R6 reload.** Time = the longest clip reload among the weapons, scaled by the share empty (`floor(reload x (clip - remaining) / clip)`, at least 1 tick); each tick `setClipPercentFull(slot, elapsed / time)` refills the clips linearly. A jet idle while reloading finishes reloading first.
- **R7 idle return.** With `returnToBaseIdleTicks > 0` an idle airborne jet that has done nothing that long goes home. A jet with 0 circles where it was sent and stays up.
- **R8 dead airfield.** `returning` finds no airfield: `returnDead` flies to the old airfield, `circleDead` circles it and, with an out-of-ammo damage fraction, loses that share of its health a second; every 30 ticks it looks for a new airfield and lands there, which becomes its producer.
- **R9 helicopter.** A pad helicopter (`producedAtHelipad`) appears on the pad, rises to hover height and goes to its rally point; it hovers when idle (only a jet goes home). `enter` on an airfield, or being out of ammo, sends it to land beside the airfield; a damaged helicopter stays and heals (R4 of the parking place) and takes off again once whole.
- **Speed against heading.** A jet's top speed is what the locomotor reads, not what it moves: by physics.md R9 it moves up to sqrt 2 times faster on a diagonal (5 a tick along an axis, 7.07 at 45 degrees). Test: `u2050/jetDiagonalSpeed.test.ts`.
- **R10 compatibility.** A helicopter with no producer behaves exactly as in Milestone 4: layer `air` and a hover goal.
- **R11 field landing (2050, FI-6a-9).** With config `fieldLanding` true, `landAt` brings the aircraft down where it is and any later order lifts it again; see `docs/components/perch.md`. Zero Hour content never sets it.
- **R12 rough field (2050, FI-6b-7).** With config `roughField` true (and `fieldLanding`), a jet that is out of ammo and in the air, and has no airfield slot within 1500 (`findAirfield`, squared distances), lands at the nearest legal open spot within 200 toward its HQ instead of going home; see `docs/components/rough-field.md`. No Zero Hour content writes `roughField`.

## Player factor `air.rearm` (2050 generals)

The reload state's time (and the rough field's) is divided by the owner's `air.rearm` player factor (`playerFactor`, `packages/sim/src/player/factors.ts`), cut to whole ticks and at least 1: 1.33 turns a 240 tick reload into 180. A player whose upgrades name no such factor reloads as before. Test: `packages/sim/tests/jet/rearm.test.ts`.

## Interactions

Wraps the `AiSlot` of `ai/basic.ts` (`wrapSlot`). Uses `slots.locomotion` (caps and goals with z and multi-node routes: `LocomotionGoalEx`), `parkingOf(airfield)`, `weaponsOf`, `countermeasuresOf` (all flares are restocked when the jet taxis to its slot). Events: `tookOff`, `landed`, `parked`. Statuses: `parked`. Conditions: `jetAfterburner`.

## Vectors

`packages/sim/tests/vectors/parking-place.json` (the geometry the flight uses). Tests: `tests/jet/sortie.test.ts` (6), `jetAi.test.ts` (13), `helicopter.test.ts` (5). Scenarios: `m6-b-raptor-sortie`.

| Vector / test | Pins | Fails when |
|---|---|---|
| sortie: attack 1,500 away | R2-R6: one clip (4 shots 5 ticks apart), back, landed, parked, reloaded in 240 ticks | **mutation 15**: a jet never returns for ammo |
| runway queue | R2 | the hand-over is wrong |
| dead airfield | R8 | |
| helicopter flows | R9, R10 | |

## Not covered

`maxShotsToFire`, lock-on drawables, carrier decks, hunt and guard-area orders on a parked jet (they reach the ground AI unwrapped). Real parking geometry waits on WP-C.
