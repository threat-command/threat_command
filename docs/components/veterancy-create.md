# Create-time veterancy and weapon lock (`docs/components/veterancy-create.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `VeterancyGainCreate, LockWeaponCreate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Create/VeterancyGainCreate.cpp:60-90, LockWeaponCreate.cpp:60-90`) · **Plan:** `docs/plans/milestone-6.md` sections 4.1, 7.3

## What it does

`onCreate.veterancy` starts an object at a veteran level when its owner has a science; `onCreate.lockWeapon` locks the weapon choice to one slot once the object is complete.

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

| Module | Field | Meaning |
|---|---|---|
| `onCreate.veterancy` | `startingLevel`, `scienceRequired` | level (`regular` .. `heroic`), science id or null |
| `onCreate.lockWeapon` | `slotToLock` | `primary`, `secondary`, `tertiary` |

## State

None (the lock lives in the weapons slot; hashed only while set: the slot name string).

## Behaviour

- **V1** `onCreate`: if the owner has the science (or none is required), the object is trainable, and the level is above its current one, `experience.setLevel`. With no sciences in the ruleset the module is inert.
- **L1** `onBuildComplete`: `weapons.lockSlot(slot)`. `chooseFor` then only considers that slot (also for position targets).

## Interactions

Adds `lockSlot(slot | null)` to `CombatWeaponsSlot` (`combat/slots.ts`, `combat/weaponSet.ts`).

## Vectors

Tests `tests/onCreate/onCreate.test.ts` VC1-VC3, LW1-LW3.

## Not covered

EA's lock modes other than permanent.
