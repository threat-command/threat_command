# Component: `demoTrap` (`docs/components/demo-trap.md`)

**Owner:** WP-A · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.14
**Zero Hour module:** DemoTrapUpdate (`src/demoTrap/index.ts`)

Mode is the locked weapon slot: `slots.weapons.lockState()` is `proximityModeWeaponSlot` (secondary) or `manualModeWeaponSlot` (tertiary); with no lock, `defaultProximityMode` decides. The client toggles modes through the two commands that lock a slot.

In proximity mode the trap scans every `ScanRate` ticks for objects within `TriggerDetonationRange` (strict `<`, so 39 detonates and 40 does not at range 40), skipping `ignoreTargetTypes` and, per EA, itself. With `autoDetonationWithFriendsInvolved` false, a friend in range vetoes the detonation. Detonation fires `detonationWeapon` (primary slot) and kills the trap. `detonateWhenKilled` makes a killed trap detonate. In manual mode it only detonates on command. `demoTrapOf(obj)` is the test view.

Tests: `tests/demoTrap/trap.test.ts`; scenario `gla-a-demo-trap`. Mutations: `scripts/gla-a-mutations.mjs` (named per behaviour).
