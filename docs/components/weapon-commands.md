# Component: weapon commands `fireWeapon` and `switchWeapon` (`docs/components/weapon-commands.md`)

**Owner:** WP-B · **Status:** ported · **Phase:** command handlers (step 0 of the tick)
**Zero Hour module:** `MSG_DO_WEAPON`, `MSG_DO_WEAPON_AT_OBJECT`, `MSG_DO_WEAPON_AT_LOCATION`, `MSG_SWITCH_WEAPONS` (`GameLogicDispatch.cpp:518-660`); button availability `ControlBarCommand.cpp:1290-1345, 1472-1495`; the lock `Object::setWeaponLock` / `releaseWeaponLock` · **Plan:** `docs/plans/milestone-6.md` sections 6.2, 7.2

## What it does

`fireWeapon` fires the weapon in a slot at an object, a point, or (neither) the firer's own spot: Comanche rocket pods, Burton's knife, a bomb truck's detonation. `switchWeapon` locks a slot until it is switched back: the Ranger's grenade against its machine gun.

## Configuration

Commands (`gen.rules` command buttons): `action` `fireWeapon` or `switchWeapon` with `weaponSlot`; options `needUpgrade` + `upgrade`, `needTargetPos`, `checkLike`. A command is accepted exactly when the button of the object's command set that names the slot is `active` (`buttonStatus`).

## State

The weapon lock of the weapons component (`lock = { slot, kind: 'temporary' | 'permanent', goal }`), hashed only when present.

## Behaviour

- **R1 availability.** `slotButton(world, obj, action, slot)` finds the button; no button: `commandRejected notInCommandSet`. A fire button needs an AI and a ready weapon in the slot (or a weapon with no clip reload time, always ready): otherwise `busy`; `needUpgrade` without the upgrade: `prerequisites` (`weaponButtonStatus`).
- **R2 fireWeapon.** Locks the slot (temporary) and starts an attack on the target object, or on the point (`pos`), or on the unit's own spot. A target that no longer exists: `invalidTarget` for the whole command. The temporary lock is tied to the AI order it was taken for: it ends when that order is replaced, or when a clip is spent (`afterShot` reloaded). The unit then goes on attacking with whatever weapon it chooses.
- **R3 switchWeapon.** Locks the slot permanently: while the lock holds `chooseFor` returns that slot whatever else is ready; orders, spent clips and reloads leave it in place. Only another switch (or a permanent release) replaces it. A temporary lock never overrides a permanent one.
- **R4 lock rules.** `lockWeapon(slot, kind)`, `releaseWeaponLock(kind)` (a permanent release clears any lock, a temporary release only a temporary one), `lockState()`.

## Interactions

`commands/availability.ts` (`statusAfter` cases `fireWeapon`, `switchWeapon`; additive edit in a WP-A file), `combat/weaponSet.ts` (locks), `ai` (`attackObject`, `attackPosition`). Rejections use the M5 reasons.

## Vectors

Tests: `tests/commands/weaponCommands.test.ts` (11) with the fixture `fxb.PodTank` (pods: 4 rockets 5 ticks apart, 3 s reload; a big weapon with no reload; an upgrade-gated gun; switch buttons).

| Test | Pins | Fails when |
|---|---|---|
| four rockets 5 ticks apart then the lock is released | R2 | |
| no other weapon chosen while the lock holds | R2, R4 | the lock is ignored |
| a point target | R2 | |
| refused `busy` while reloading, accepted after | R1 | the verdict ignores the weapon status |
| a weapon with no reload time is always available | R1 | |
| needs the upgrade: `prerequisites` | R1 | |
| `notInCommandSet`, `invalidTarget`, `notOwner` | R1, R2 | |
| switch locks permanently, survives orders and a spent clip, replaced by another switch | R3 | |
| a fire does not undo a permanent lock | R3, R4 | |

## Not covered

The special-power-style fire commands of EA (those are `specialPower`); the command-bar "disabled while switching" art (client).
