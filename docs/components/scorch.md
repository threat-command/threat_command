# `scorchField`

Kiln's Ironclad-general field ("Cool defences"; it replaced the Fusion Furnace's Smog). Code: `packages/sim/src/combat/scorchField.ts`. Registered only for 2050 content that configures it (`parts/u2050.ts`); a Zero Hour ruleset registers nothing of it. The other half of the mode is the heat component's `coolUpgrade` (docs/components/heat.md).

A Blockhouse or Rotary Turret of a player holding `u2050.Upgrade_GeneralIronclad` burns every enemy beside it. It is the Zero Hour `fireWeapon.periodic` machinery with no lifetime, wrapped so it only runs while the defence is standing, finished, not disabled or silenced, and while the owner holds the upgrade. The opponent is not told.

## Config

| Field | Meaning |
|---|---|
| `weapon` | the field weapon, `u2050.Weapon_BlockhouseBurn` or `u2050.Weapon_RotaryTurretBurn` (flame, 10 damage a dose, radius 60, every 500 ms, enemies only) |
| `requiresUpgrade` | the player upgrade that switches it on (`u2050.Upgrade_GeneralIronclad`) |

## What it hurts

Every enemy ground object within 60 of the defence's centre, at its armour's flame row: infantry and machine infantry 160 percent (32 a second), vehicles 40 (8), heavy vehicles 25 (5), structures 70 (14). A non-enemy is never hit. Nothing is slowed.

## The no-self-burn half

`heat` has a `coolUpgrade` (the same Ironclad upgrade on these two defences). While the owner holds it, the defence's overheat does nothing: no burn on itself and no share to the Kiln objects beside it. It still overheats (the +30 percent damage tier stays) and cools the same way. Shares that other, normal Kiln units throw at it are unchanged.

## Proof

`packages/sim/scenarios/u2050/generals/ironclad-cool-defences.json`, run with its mutations by `tools/content/tests/kilnGenerals.scenario.test.ts`.
