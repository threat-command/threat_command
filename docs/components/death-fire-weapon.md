# Death fire weapon (`docs/components/death-fire-weapon.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `FireWeaponWhenDeadBehavior` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Behavior/FireWeaponWhenDeadBehavior.cpp:60-105`) · **Plan:** `docs/plans/milestone-6.md` sections 4.1, 7.3

## What it does

When the object dies and the module is active, a temporary weapon is fired once at the object's position (the China power plant's fire, the Battlemaster with nuclear tanks). The module is an upgrade mux: active from the start (`startsActive`) or once a trigger upgrade is owned.

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

| Field | Meaning |
|---|---|
| `deathWeapon` | weapon id |
| `startsActive` | active from creation (EA `InitiallyActive`) |
| `triggeredBy`, `conflictsWith`, `removesUpgrades`, `requiresAllTriggers` | the upgrade mux fields |
| `deathTypes`, `veterancyLevels`, `exemptStatus`, `requiredStatus` | the die filter (`isDieApplicable`) |

## State

`active` and the handle's `executed` (hashed `bool x2`).

## Behaviour

- **DF1** On `onDie`: nothing unless active, the die filter applies, the object is not under construction, and no conflicting upgrade is in the object's or its player's upgrades.
- **DF2** The weapon's damage is dealt once at the object's position with neutral bonuses, attributed to the dying object; allies nearby are hurt too if the weapon says so.
- **DF3** A module with no triggers is active exactly when `startsActive`; one with triggers is driven by the kernel mux (`apply` activates, `reset` deactivates) and starts executed when `startsActive`.

## Interactions

Reads the die filter of `combat/death/common.ts`, `upgradeMask`, `CombatService.runtime`.

## Vectors

Tests `tests/fire/fire.test.ts` DF1-DF3.

## Not covered

Projectile weapons (damage is instant), the fire FX of the weapon.
