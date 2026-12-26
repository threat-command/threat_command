# Component: `ai.deployStyle` (`docs/components/deploy-style.md`)

**Owner:** WP-C · **Status:** ported · **Phase:** normal (processes `held`)
**Zero Hour module:** `DeployStyleAIUpdate` (`DeployStyleAIUpdate.cpp:60-420`) · **Plan:** `docs/plans/milestone-6b.md` 5.10

## What it does

The ordinary AI plus a deploy state machine for units that cannot move and fire at once (the Nuke Cannon, the Sentry Drone's family). READY_TO_MOVE -> DEPLOY (unpack) -> READY_TO_ATTACK -> UNDEPLOY (pack) -> READY_TO_MOVE; with `turretsMustCenterBeforePacking` an ALIGNING_TURRETS step comes before the pack.

## Configuration (`AiDeployStyleConfig`)

The AI common fields, `packTime`, `unpackTime` (ticks), `turretsFunctionOnlyWhenDeployed` (presentation: a held AI cannot fire anyway), `turretsMustCenterBeforePacking`, `manualDeployAnimations` (skin). Live content: `restart`.

## State (hashed)

`state`, `frameToWait`, `parked`, the held goal.

## Behaviour

- R1 *Deploy* when the unit is attacking and its weapon reaches the target (`chooseFor` is non-null), or it guards and is idle (no movement, not attacking). *Pack* when it is trying to move (loco waiting / moving, or a move goal) and is not in range.
- R2 *Crossing orders.* A pack ordered during a deploy (or the reverse) turns the half-done state back: the new end is `now + unpackTime - (frameToWait - now)` (EA uses the unpack time for both).
- R3 *Held AI.* During DEPLOY, UNDEPLOY and ALIGNING the AI is parked (`BUSY`, source `ai`) so it neither moves nor fires; the order that was pending is remembered and given again when the state ends. A new order arriving during a deploy is remembered the same way.
- R4 *Status.* `deployed` is set at READY_TO_ATTACK and cleared at UNDEPLOY; the `packing` / `unpacking` / `deployed` model conditions follow.
- R5 The module never sleeps (new commands must be caught).

## Vectors

`tests/ai/deployStyle.test.ts` (no shot for 60 ticks, then the gun fires; a move packs for 30 ticks first; crossing orders; an attack order given while packing is kept), scenario `m6b-c-deploy`.

## Not covered

Enabling / disabling the turret slot; the pack animation frames.
