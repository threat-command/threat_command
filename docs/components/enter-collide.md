# Component: `enterAndCollide` (`docs/components/enter-collide.md`)

**Code:** `packages/sim/src/contain/enterCollide.ts`, `infiltrate/slot.ts` (REAL, phase 0) · **Zero Hour:** `CrateCollide::isValidToExecute`, `executeCrateBehavior`, `ActionManager::canEnterObject` · **Tests:** `tests/commands/enterCollide.test.ts`

The command (`enterAndCollide {objects, target, kind}`) and its button (`enterCollideButton`) for hijack, car bomb and sabotage, and for the 2050 kinds `tap` (`tap.md`) and `latch` (`latch.md`), both appended to `ENTER_COLLIDE_KINDS`.

- Verdict (`enterCollideVerdict`): the actor has an infiltrate slot supporting `kind`; the relation and the target kind are the slot's `validate(kind, target)` (null accepts, otherwise the module's refusal); a friendly vehicle, a neutral vehicle for hijack and a structure for hijack are `invalidTarget`.
- The unit walks to the target; contact is proximity within `CONTACT_SLACK` (20) of the footprint (a unit pressed against the footprint never satisfies "stopped", so the stop test is not used).
- On contact `slot.execute(kind, target)` runs. `attachInfiltrate` merges several modules into one slot (the Saboteur carries one per building type): `supports` is any module serving the kind, `validate` is null when some module accepts else the first refusal, `execute` runs the first accepting module.
- Modules are WP-C's (`infiltrate/*.ts`). Reject reasons added: `tunnelFull`, `notUnmanned`.

## Modules (WP-C)

`infiltrate/hijack.ts`, `carBomb.ts`, `sabotage.ts` fill `slots.infiltrate`; see `hijack.md`, `car-bomb.md`, `sabotage.md`. `infiltrate/crate.ts` is `CrateCollide::isValidToExecute`. `commandButtonHunt` finds targets for the three buttons.
