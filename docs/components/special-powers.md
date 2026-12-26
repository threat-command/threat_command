# Special powers: `power.spawn`, `power.ability`, `power.cashHack`, `power.spyVision`, `power.cleanupArea`, `onCreate.specialPower`, `death.powerCompletion`

**Owner:** WP-A · **Status:** ported · **Phase:** normal
**Zero Hour source:** `OCLSpecialPower.cpp`, `SpecialAbility.cpp`, `CashHackSpecialPower.cpp`, `SpyVisionSpecialPower.cpp`, `CleanupAreaPower.cpp`, `SpecialPowerCreate.cpp`, `SpecialPowerCompletionDie.cpp` · **Plan:** `docs/plans/milestone-6b.md` section 12.1
Code: `power/modules/index.ts`, `power/creator.ts`, `power/viewObject.ts`, `power/edge.ts`. Timers, readiness and refusals are the kernel's (`power-kernel.md`); these modules only implement `initiate`.

## What it does
Each module registers one slot with the kernel and produces the effect when the kernel initiates it. `power.spawn` runs the power's creation list (the first held `UpgradeOCL` in config order replaces the default), `power.ability` offers the target to the object's `specialPowerUpdate` slot (WP-C's `specialAbility`, plus WP-A's `particleUplinkCannon` and `spectreGunship`), `power.cashHack` steals money, `power.spyVision` calls WP-B's `activateSpyVision`, `power.cleanupArea` calls WP-C's `cleanupOf(obj).cleanupArea(pos, range)`.

## Rules
- S1 `power.spawn` starts an attack (`startsAttack`), picks the creation location (near the source, at the target, the closest or the farthest map edge relative to the target) and runs the OCL with the target as `ctx.secondary` and `createOwner` true.
- S2 Objects the list creates carry a creator tag (`power/creator.ts`); `death.powerCompletion` emits `specialPowerCompleted` when the last tagged object dies (its die filter is normalised: an empty list means "none").
- S2b `death.powerCompletion` with `completeWhenLast` (an addition for the 2050 rules; Zero Hour's data never carries it, so its behaviour and checkpoints are as EA's): whatever the power makes by other means than `DeliverPayload` is tagged with the structure that fired it (the objects of a `power.spawn` creation list, the projectile a launcher fires (`WeaponSet.fire`, the `FireWeapon` nugget), the gunship `spectreGunshipDeployment` makes), and `specialPowerCompleted` is emitted once per firing, by the last tagged object to run its die. `done` (in the module's state, hashed) is set when the die has run; `finishTrackedByPower` ends the part of an object that leaves without dying (the gunship flying off the map). Two firings of one power are told apart by their creator.
- S3 `power.cashHack` takes `moneyAmount` (a larger amount for each held upgrade science), never more than the victim holds (`findAmountToSteal`), and credits the caster's player.
- S4 `power.spyVision` lasts `baseDurationTicks` plus the bonus for each captured unit inside, capped at `maxDurationTicks`.
- S5 `onCreate.specialPower` activates every power of the object at build completion (a shared one is ready at once).
- S6 A view object (template id suffix `.SpecialPowerViewObject`) is created at the target when the power asks for one; its lifetime is the template's range (`deletion.setLifetimeRange`).
- S7 A disabled source refuses; `power.cleanupArea` needs a position.
- S8 Registration is gated: a factory exists only for content whose component carries a v4 config (`parts/m6bA.ts`, `v4Configured`), so gen.rules/3 packs keep their hashes.

## Vectors
`tests/power/modules.test.ts`, `tests/power/edge.test.ts` (23 rows: ties go first to top, right, bottom, left), scenarios `m6b-a-shared-timer`, `m6b-a-a10`, `m6b-a-paradrop`, `m6b-a-carpet-bomb`, `m6b-a-cash-hack`.

| Vector | Pins | Fails when |
|---|---|---|
| `UpgradeOCL` modules test, `m6b-a-a10` | S1 the held upgrade list wins | the upgrade list is ignored (mutation 6) |
| edge rows | closest and farthest edge | tie order changed |

## Deviations
The creation list id arrives through the config after `convertUnits`. The zh scenario for each power waits on WP-D's v4 pack and `m6bOracle`.

Live content: every config field is `restart` (the M7 registry whitelists only `body.*` component fields as live); the descriptor is in `packages/packs/src/simComponentsV4.ts`.

## Own-object target (FI-7 K2)
A power button with the option `needTargetOwnObject:<id>,<id>` (`ownTargetsOf`, `packages/packs/src/simComponents2050.ts`) takes one object, no position: it must be the caster's own, finished and not sold, and its template one of the listed ids (`buttonTargetVerdict`, `commands/availability.ts`). Any other target is refused `invalidTarget`. The client shows the cursor as an ally target. Zero Hour buttons never carry the option, so its verdicts and hashes are unchanged. Conscription (`power.spawn` at the target's position, `adjustPositionToPassable`) uses it with `u2050.DrillYard,u2050.Hive`; its creation list reads the Levy's batch size through the placeholder `$batch:<slug>` (`tools/content/lib/abilities.ts`).
