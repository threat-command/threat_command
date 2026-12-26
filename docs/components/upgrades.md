# Components: the upgrade modules, `onCreate.grantUpgrade` and `death.removeUpgrade` (`docs/components/upgrades.md`)

**Owner:** WP-A · **Status:** ported (the effects of `upgrade.spawn` and `upgrade.passengersFire` run through the OCL and container owners' services) · **Phase:** none (the kernel mux drives them; see `upgrade-mux.md`)
**Zero Hour modules:** `GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Upgrade/*.cpp`, `Create/GrantUpgradeCreate.cpp:79-140`, `Die/UpgradeDie.cpp:47-78`, `Object.cpp:4456-4530` · **Plan:** `docs/plans/milestone-5.md` 3.6, 6.9

## What it does

An upgrade module fires once when the object's upgrade mask (the owner's completed player upgrades united with the object's own) satisfies it (`core/upgradeMux.ts` decides when; `upgrades/mux.ts` turns the config into the `UpgradeModuleHandle`),
and applies its effect. The 13 types here plus `upgrade.radar` and `upgrade.powerPlant` (see `radar.md`, `power.md`) are the 15 of the plan.

## Configuration

Every `upgrade.*` config carries the mux fields `triggeredBy`, `conflictsWith`, `removesUpgrades`, `requiresAllTriggers`. A config without `triggeredBy` is an unconverted v1 `{}`: the module is inert (it would otherwise fire at once, having no triggers).

| Type | Extra fields | Effect when it fires (EA `upgradeImplementation`) |
|---|---|---|
| `upgrade.armorSet` | | body armour-set condition `playerUpgrade` |
| `upgrade.weaponSet` | | weapon-set condition `playerUpgrade` |
| `upgrade.weaponBonus` | | weapon-bonus condition `playerUpgrade` |
| `upgrade.locomotorSet` | | `locomotion.useSet('normalUpgraded')` |
| `upgrade.experienceScalar` | `addXPScalar` | `experience.scalar += addXPScalar` |
| `upgrade.maxHealth` | `addMaxHealth`, `changeType` | `body.setMaxHealth(max + addMaxHealth, changeType)` |
| `upgrade.commandSet` | `commandSet`, `commandSetAlt`, `triggerAlt` | `obj.commandSet` = the alternate set when `triggerAlt` is in the mask, else `commandSet` |
| `upgrade.spawn` | `ocl` | `services.ocl.run(ocl, {source: obj, ...})` |
| `upgrade.modelCondition` | `conditionFlag` | sets that model-condition bit |
| `upgrade.subObjects` | `showSubObjects`, `hideSubObjects` | records visibility per part name (hashed); `subObjectVisibility(obj)` hands it to the client |
| `upgrade.unpausePower` | `specialPower` | remembered (hashed) for Milestone 6 |
| `upgrade.passengersFire` | | `contain.setPassengersAllowedToFire(true)` |
| `upgrade.grantScience` | `grantScience` | `economy.addScience(owner, science)` |
| `onCreate.grantUpgrade` | `upgradeToGrant`, `exemptStatus` | grants a player upgrade (to the player) or an object upgrade (to the object); on create unless `exemptStatus` has `underConstruction` and the object is under construction; always on `onBuildComplete` |
| `death.removeUpgrade` | die filter, `upgradeName` | on death, `removeObjectUpgrade(producer, upgradeName)` if the producer owns it (the module that it triggered can fire again) |

## State

`executed` (bool) for every module, then its own: `subObjects` the sorted (name, shown) pairs; `unpausePower` the power name; `upgrade.powerPlant` and `upgrade.radar` what they added (see their pages).

## Behaviour

The mux rules R1-R5 are in `upgrade-mux.md`. Researching an upgrade (`production.md`, `commands.md`) calls `giveObjectUpgrade` (object) or `addPlayerUpgrade` (player, then `updateUpgradeModules` on every object the player owns).
`affectedByUpgrade` (command availability) asks whether any module of the building would fire once the upgrade is owned.

## Vectors

`tests/upgrades/upgrades.test.ts`: each type against the real component it touches (armour 100 to 50 percent of armour piercing, `fx.TankGun` to `fx.TankGun2`, max health 400/400 to 500/500 with `addCurrent`, scalar 1 to 2, speed, command set and alternate, model condition, parts, science,
the OCL request, the container call), `requiresAllTriggers` with `removesUpgrades`, conflicts (mutation 10 fails them and `m5-a-upgrades`), the USA command center's radar granted at creation and held back while under construction, the rider's death removing its upgrade, and unconverted configs staying inert.

## Not covered

The visual-state renderer reading `subObjectVisibility` (client), `StatusBitsUpgrade`, `StealthUpgrade`, `ActiveShroudUpgrade`, `CostModifierUpgrade`, `ReplaceObjectUpgrade` (not in the USA and China inventory of Milestone 5).
