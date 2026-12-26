# Horde and the morale bonuses (`docs/components/horde.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `HordeUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/HordeUpdate.cpp:160-395; AIUpdate.cpp:4677-4792 (`evaluateMoraleBonus`)`) · **Plan:** `docs/plans/milestone-6.md` sections 4.1, 7.3

## What it does

A unit with the module counts the horde members around it. With enough of them it is "in a horde" and fires with the `horde` weapon-bonus condition (rate of fire x1.5 in the stock table). The same evaluation sets the `nationalism` and `fanaticism` conditions when the player owns those upgrades.

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

| Field | Unit | Meaning |
|---|---|---|
| `updateRateMs` -> `updateRateTicks` | ticks | scan period (EA default 30 ticks); stock 1000 ms |
| `kindOf` | kinds | members must have all of these |
| `minCount` | count | a unit is in the thick of a horde with at least `minCount - 1` others in range |
| `radius` | world units | bounding-sphere gap |
| `alliesOnly`, `exactMatch` | bool | allies only; same template |
| `rubOffRadius` | world units | centre distance within which a true member pulls a unit in |
| `bonusCondition` | name | `horde` |
| `allowedNationalism` | bool | the module forbids Nationalism / Fanaticism for its member when No |

## State

`inHorde`, `trueMember`, `lastRefresh`, `started` (hashed `bool x2, f64, bool`). The weapons slot holds the bonus conditions.

## Behaviour

- **H0** The first update comes after a random 1..updateRate ticks (the logic RNG); a unit with `infantry` sleeps `updateRate` between updates, others update every tick but rescan only after more than `updateRate` ticks.
- **H1** Members: other objects (not itself, not destroyed) with a horde module, the configured kinds, an ally when `alliesOnly`, the same template when `exactMatch`, within `radius` by bounding sphere. With `count >= minCount - 1` the unit is in a horde and a true member.
- **H2 (rub-off)** Otherwise it is not a true member, but is in the horde when a true member among those in range is within `rubOffRadius` (centre distance).
- **H3 (morale)** After each scan, for objects with AI and a weapons slot: `horde` set / cleared; `nationalism` follows the player upgrade `Upgrade_Nationalism`, `fanaticism` follows `Upgrade_Fanaticism` and is only touched while nationalism is on; a module with `allowedNationalism` No in a horde forces both off.

## Interactions

Reads the partition, `World.relationship`, the player's upgrades (by name, any ruleset prefix), `weapons.setBonusCondition`. The Nationalism and horde multipliers come from the weapon-bonus table of GameData.

## Vectors

Tests `tests/horde/horde.test.ts` HO1-HO7 (HO3 pins "allies only", mutation 22). Scenario `m6-c-horde` (a horde of four out-damages a plain pair 360-420 to 120-140 over 200 ticks).

## Not covered

The terrain decal and flag sub-objects; `DEMORALIZE` (EA compiles it out).
