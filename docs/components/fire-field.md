# Fire fields and periodic fire weapons (`docs/components/fire-field.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `FireWeaponUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/FireWeaponUpdate.cpp:62-110`) · **Plan:** `docs/plans/milestone-6.md` sections 4.1, 7.3

## What it does

The module of a fire, poison or radiation field object (napalm, hazard fields): after an initial delay it force-fires its weapon at its own position whenever the weapon is ready, for as long as the object lives (its `lifetime` component ends it).

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

| Field | Unit | Meaning |
|---|---|---|
| `weapon` | weapon id | the field weapon |
| `initialDelayMs` -> `initialDelayTicks` | ticks | no shot before `created + initialDelay` |
| `exclusiveWeaponDelayMs` -> `...Ticks` | ticks | the shot also waits this long after any other weapon of the object fired (microwave and ECM tanks) |

The `UpgradeMuxConfig` fields on the config are not used: EA's `FireWeaponUpdate` is not an upgrade module.

## State

A `Weapon` (ammo, `whenCanFireAgain`), the initial-delay tick, the last seen shot count of the object's own weapons and the tick it grew, a shot counter. All hashed (`u32, f64, i32 x2, f64`).

## Behaviour

- **FF1** Every tick: before `created + initialDelay` nothing.
- **FF2 (okay to fire)** The weapon is ready, the object is not under construction, and (when `exclusiveWeaponDelay` > 0) the object's own weapons have not fired within that delay. (EA `isOkayToFire`)
- **FF3 (fire)** Damage of the weapon is dealt at the object's position (`dealWeaponDamage`, no victim, the object itself excluded unless the weapon affects `self`), with the weapon bonus of the object's own conditions; then the weapon waits its delay between shots.
- **FF4** Projectile weapons are fired as instant damage in this milestone (no field weapon of the core roster launches one).

## Interactions

Reads `World.services.combat` (`CombatService.runtime.data.weapon`) and the object's `weapons` slot (`bonusConditions`, `shotsFired`).

## Vectors

Vector `fireField` (GEN-C-V3): victim 400 at +8, 396 at +9, 392 at +24, 388 at +39, 384 at +54 (4 damage every 15 ticks after 9). Tests `tests/fire/fire.test.ts` FF1-FF2. Scenario `m6-c-napalm-burn`.

## Not covered

Projectile launches. Weapon creation lists (`fireOcl` at the firer, `projectileDetonationOcl` at the projectile; `combat/detonation.ts`) run for every pack's weapons since 2026-11-12, so the stock field objects (fire, poison, radiation, the historic-bonus firestorm) are created; `zh.m6b-c-inferno-firestorm` shows three Inferno Cannons making a firestorm that burns a tank beside the target. Whether the MiG napalm does is unverified.
