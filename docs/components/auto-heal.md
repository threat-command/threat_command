# Component: `autoHeal` (`docs/components/auto-heal.md`)

**Owner:** WP-C · **Status:** ported · **Phase:** normal · processes `held`
**Zero Hour module:** `AutoHealBehavior` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Behavior/AutoHealBehavior.cpp`: constructor 100, `onDamage` 152, `update` 175, `pulseHealObject` 297) · **Plan:** `docs/plans/milestone-5.md` sections 3.8, 6.11

## What it does

An upgrade-triggered module that heals an amount every so often: itself (after a quiet period since the last damage), the friendly objects around it, or every object its player owns. Stock use: every unit has one, switched on by `Upgrade_Veterancy_ELITE` and `_HEROIC` (+10 HP per second, starting 5 seconds after the last damage).

## Configuration (`AutoHealConfig`)

`triggeredBy`, `conflictsWith`, `removesUpgrades`, `requiresAllTriggers` (the upgrade mux, `docs/components/upgrade-mux.md`), `initiallyActive`, `healingAmount` (HP), `healingDelayMs` (ticks), `startHealingDelayMs` (ticks), `radius`, `affectsWholePlayer`, `skipSelfForHealing`, `singleBurst`, `requiredKindOf` / `forbiddenKindOf` (an empty required list means every kind).

## State

Hashed: the mux's `executed` (bool), `started` (bool), `soonestHeal` (f64, the tick before which a hit does not wake the module).

## Behaviour

- R1 *Switch on.* The mux applies it when its upgrades are owned: the module wakes for the next tick. `initiallyActive` modules are executed from the start. Removing the trigger upgrade resets `soonestHeal` and the module sleeps at its next update (EA `undoUpgrade`).
- R2 *First update.* Draws `rng.int(1, healingDelay)` as a random phase for an active module, so modules do not all pulse on one tick (constructor 118); an inactive one sleeps.
- R3 *onDamage* (self-heal only, `radius == 0`): with `startHealingDelay > 0` the next update is SET to `now + startHealingDelay` (later or earlier than before: EA `setWakeFrame`, not a minimum); with none, a hit wakes the module for the next tick only when `now > soonestHeal` (a pulse pending is not moved up).
- R4 *Self.* A hurt object heals `healingAmount` through the body (`attemptHealing`, the armour's `healing` coefficient applies) and sleeps `healingDelay`; at full health it sleeps until damaged.
- R5 *Whole player.* Every live object of the owner, in id order, that matches the kind lists, is not the module's own object when `skipSelfForHealing`, and is hurt, is healed; the module sleeps `healingDelay`.
- R6 *Radius.* Every live ally within `radius` (2D centre distance, the object itself included) that matches the kind lists and is hurt is healed with `attemptHealingFromSoleBenefactor`: an object accepts healing from one benefactor at a time (the one that healed it last, until `healingDelay` ticks pass) so two aura units do not stack (Object.cpp:1907). The module sleeps `healingDelay`, or for good with `singleBurst`.
- R7 *Dead.* A dying, destroyed or empty object never heals.

## Interactions

Slots: `body` (`attemptDamage` of type `healing`, `healFromSoleBenefactor`), `partition` (radius scan). Hooks: `onDamage`, the `upgrade` handle. Object upgrade `Upgrade_Veterancy_ELITE` / `_HEROIC` / `_VETERAN` is given by `experience` on a level change (EA `Object::onVeterancyLevelChanged`, Object.cpp:3092; found by name, a pack prefix allowed).

## Vectors

`tests/vectors/heal.json` (`selfHealTimeline`), `tests/heal/heal.test.ts` (GEN-C-H7 to H14) and the scenarios `m5-c-heal` (synthetic and zh).

| Vector | Pins | Fails when |
|---|---|---|
| GEN-C-H7 | R3, R4: 400 until +149, 410 at +150, 420 at +180, full at +420 | the start delay or the period changes |
| GEN-C-H8 | R3 re-arm | a hit does not restart the delay |
| GEN-C-H9 | R1 | the upgrade handle is not wired |
| GEN-C-H12 | R6 non-stacking | two auras both heal |

## Not covered

Particle systems of the radius and the pulse; the `stopHealing` call another module can make (nothing calls it in stock data).
