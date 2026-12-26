# Component: `overcharge` (`docs/components/overcharge.md`)

**Owner:** WP-A · **Status:** ported · **Phase:** normal (sleeps while off)
**Zero Hour module:** `OverchargeBehavior` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Behavior/OverchargeBehavior.cpp:86-260`) · **Plan:** `docs/plans/milestone-5.md` 6.8

## What it does

A power plant's overcharge: toggled by the player, it adds the template's `energy.bonus` to the owner's production and drains the plant's health every tick; it turns itself off below a health floor.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `healthPercentToDrainPerSecond` | percent | of max health per second (stock 3) |
| `notAllowedWhenHealthBelowFraction` | fraction | (`...Percent` in the ruleset) floor; the module also reads `notAllowedWhenHealthBelowPercent` / 100 when the fraction field is absent |

## State (hashed)

`active` (bool).

## Behaviour

- **R1 (toggle).** `toggleOvercharge` (button `toggleOvercharge`, handler in `commands.md`) calls `toggle()`. Turning on: rods extend (`powerPlant.extendRods(true)`), `addPowerBonus(obj, true)`, `active`, wake next tick. Turning off: rods de-extend instantly, bonus removed, sleep.
- **R2 (drain).** Each update while active: `attemptDamage {source: self, damageType: 'penalty', deathType: 'normal', amount: maxHealth * percent / 100 / 30}`. The armour's coefficient for `penalty` applies (1 when it lists none).
- **R3 (floor).** If `health < maxHealth * floor` after the drain, overcharge turns off (EA also prints a message and a radar event; presentation).
- **R4 (release).** A destroyed building gives the bonus back (`releaseEconomy`).

## Vectors

`tests/power/power.test.ts`: 0.6 HP a tick from the tick after the toggle (a 600 HP plant at 3 percent), the bonus +5 on and off, off by itself around tick 502-503 (the 500 drains reach exactly 300, the 501st goes under; float rounding may bring it to the 500th), both bonuses stacking and leaving
with the plant, overcharge ending a brown-out. Fails when the floor is not applied (mutation E11) or the bonus is not released (E3).

## Not covered

Sabotage, capture.
