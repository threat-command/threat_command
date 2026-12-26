# Kernel: the upgrade mux (`docs/components/upgrade-mux.md`)

**Owner:** orchestrator (phase 0 of Milestone 5); the 15 module types are WP-A's (`docs/components/upgrades.md`) · **Status:** ported · **Phase:** kernel (`core/upgradeMux.ts`)
**Zero Hour source:** `UpgradeModule.cpp` (`UpgradeMux::wouldUpgrade`, `attemptUpgrade`, `resetUpgrade`, `processUpgradeRemoval`), `Object.cpp:2434-2462` (`updateUpgradeModules`) · **Plan:** `docs/plans/milestone-5.md` 3.6, 5.1, 6.9

## What it does

Decides **when** an upgrade module fires. A module (`Component.upgrade`, an `UpgradeModuleHandle`) lists the upgrades that trigger it, the ones it conflicts with, whether every
trigger is needed, and the upgrades it removes. `World.updateUpgradeModules(obj)` runs the modules the object's current upgrade mask satisfies.

## Rules

- **R1 (mask).** The object's mask is its owner's completed player upgrades united with the object's own upgrades (`SimObject.upgrades`).
- **R2 (fires).** A module fires when it has not executed, none of its `conflictsWith` is in the mask, and its `triggeredBy` is satisfied: `requiresAll` needs every trigger in the mask, otherwise one;
  a module with no triggers is satisfied. Modules are visited in module order and the mask is re-read before each, because a removal changes it.
- **R3 (effect).** First every upgrade in `removes` is removed from the object (R5), then `apply(ctx)` runs, then `executed` is set. `executed` is part of the module's own hash.
- **R4 (when it runs).** On creation of a finished object, on construction completion, on `giveObjectUpgrade`, and for every owned object when `Economy.addPlayerUpgrade` adds a player upgrade.
  Never while the object is under construction.
- **R5 (removal).** `removeObjectUpgrade(obj, u)` deletes `u` (a no-op if not owned) and, for each executed module whose `triggeredBy` contains `u`, calls `reset(ctx)` and clears `executed`
  (it may fire again when its triggers are met).

## Interactions

`World.giveObjectUpgrade`, `removeObjectUpgrade`, `updateUpgradeModules`; `Economy.addPlayerUpgrade`; `debug.setUpgrade` (an upgrade the ruleset declares `player` is a player upgrade, anything else an object upgrade).

## Vectors

`tests/core/upgradeMux.test.ts`: any / all / conflict / removal / reset, a module with no triggers, player upgrades reaching only the owner's objects, nothing while under construction, `executed` hashed.
Mutation 10 of the plan (the mux ignores `conflictsWith`): fails the conflict case (the second rider would be applied).
