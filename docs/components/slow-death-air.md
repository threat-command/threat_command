# Component: `slowDeath.jet` and `slowDeath.helicopter` (`docs/components/slow-death-air.md`)

**Owner:** WP-B · **Status:** ported (roll and pitch rates are read and not used: the sim keeps no body roll; fling forces are not ported) · **Phase:** normal (a dying object keeps updating while disabled)
**Zero Hour module:** `JetSlowDeathBehavior` (`JetSlowDeathBehavior.cpp:152-345`), `HelicopterSlowDeathBehavior` (`HelicopterSlowDeathUpdate.cpp:184-500`); they extend the death choice of `SlowDeathBehavior` (`docs/components/death.md`) · **Plan:** `docs/plans/milestone-6.md` section 7.2

## What it does

A jet shot down in the air falls, unable to turn, and blows up where it lands; on the ground it just goes up. A helicopter spirals down while it spins, loses a blade, hits the ground, sits there a moment and leaves a hulk.

## Configuration (units converted by the content compiler)

Common (`slowDeath.basic`): `probabilityModifier`, die-mux filters, `destructionDelay*` (not used by the air deaths), `phases.initial`. Jet: `oclOnGroundDeath`, `oclInitialDeath`, `delaySecondaryFromInitialDeathMs`, `oclSecondary`, `oclHitGround`, `delayFinalBlowUpFromHitGroundMs`, `oclFinalBlowUp`, `fallHowFastPercent`, `rollRate*`, `pitchRate` (unused). Helicopter: `spiralOrbitTurnRateDegPerSec`, `spiralOrbitForwardSpeedPerSec`, `spiralOrbitForwardSpeedDamping`, `minSelfSpinDegPerSec`, `maxSelfSpinDegPerSec`, `selfSpinUpdateDelayMs`, `selfSpinUpdateAmountDeg`, `fallHowFastPercent`, `minBladeFlyOffDelayMs`, `maxBladeFlyOffDelayMs`, `oclBlade`, `oclHitGround`, `oclFinalBlowUp`, `delayFromGroundToFinalDeathMs`, `finalRubbleObject`, `maxBrakingPerSec2`.

## State (hashed only once the death has begun, so a world with no dying air units hashes as before)

Jet: death tick, tick it hit the ground, secondary done. Helicopter: forward angle, forward speed, self spin, spin direction, last spin update, blade countdown, hit-ground tick.

## Behaviour

- **R1 choice.** The death is chosen like `slowDeath.basic` (weighted by `probabilityModifier`, one RNG draw). The air deaths are **not** timed by the destruction delay: they run their own clock (a stale test once expected the base delay to end them; it does not).
- **J1 ground.** A jet that is not significantly airborne (`z - ground <= 9 x |gravity|`) claims the death, runs `oclOnGroundDeath` and is destroyed at once.
- **J2 air.** `oclInitialDeath` at once; the locomotor lift is capped at `-gravity x (1 - fallHowFast)` and the turn rate at 0 (the jet falls on half gravity for `fallHowFast` 50 %: `d = 1/2 x (g/2) x t^2`).
- **J3 secondary.** `delaySecondaryFromInitialDeath` after the death, `oclSecondary` once.
- **J4 ground contact.** When `z <= ground`, `oclHitGround` and the clock starts; `delayFinalBlowUpFromHitGround` later `oclFinalBlowUp` and the object is destroyed.
- **H1 spiral.** Each tick: the yaw advances by the self spin, which ping-pongs between its minimum and maximum by `amount / 30` every `selfSpinUpdateDelay`; a motive force `forwardSpeed` along the heading `forwardAngle` pushes the helicopter, the angle turning and the speed damped every tick; lift is capped like J2 and braking by `maxBraking`.
- **H2 blade.** A real number in `[minBladeFlyOff, maxBladeFlyOff]` is drawn at the start (one RNG draw) and counted down; at zero `oclBlade` runs.
- **H3 ground.** At `z <= ground + 1`: `oclHitGround` and the object is *held* (`disabled held`; the physics still carries its remaining motion). After `delayFromGroundToFinalDeath`: `oclFinalBlowUp`, a `finalRubbleObject` hulk is created where it lies, and the helicopter is destroyed.

## Interactions

`locomotion.locomotor` caps (`wings.md`), `physics`, `services.ocl`, `world.destroy`. Events: `objectCreated` for each OCL object, `objectDestroyed`.

## Vectors

Tests: `tests/combat/slowDeathAir.test.ts` (6), `tests/combat/death.test.ts` ("not ended by the base destruction delay"). Scenario: `m6-b-jet-crash` (a jet shot down by a launcher: initial effect, secondary 21 ticks later, hit-ground, final 30 ticks after that, destroyed).

| Test | Pins | Fails when |
|---|---|---|
| jet falls: height never rises, yaw does not change | J2 | the lift cap or the turn cap is missing |
| effects in order: initial, +21 ticks, hit-ground, +30 ticks, gone | J2-J4 | |
| ground jet dies at once | J1 | |
| fall time `sqrt(4 d / g)` within 30 % | J2 | `fallHowFast` is ignored |
| helicopter spins, blade comes off 30 ticks after the death | H1, H2 | |
| hit-ground, held, final effect after 30 ticks, hulk left, helicopter destroyed | H3 | |

## Not covered

Roll and pitch of the falling body; the fling forces of `slowDeath.basic`; helicopter pilot ejection.
