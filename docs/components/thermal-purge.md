# Component: `power.thermalPurge` (`docs/components/thermal-purge.md`)

**Owner:** 2050 go-forward plan, track `kiln`, item 1 (`docs/plans/2050-go-forward.md` section 5) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour hashes are unchanged).

## What it does

A no-target special power on a unit that carries a `heat` component (`docs/components/heat.md`). The press spends all of the unit's heat as one blast centred on it and sets its heat to zero, which also ends an overheat. The blast is the configured weapon with its damage multiplied by the heat spent, so a hotter unit hits harder. It is not a shot: it adds no heat and does not fire the unit's own weapon.

The Brand uses it (Thermal Purge, reload 12 seconds, command slot 1). Its blast weapon `u2050.Weapon_BrandThermalPurgeBlast` deals 0.4 flame per point of heat inside radius 50, to enemies on the ground only; the Brand itself and its allies take nothing.

| heat spent | flame damage | infantry (160%) | a Static (40%) |
|---|---|---|---|
| 25 | 10 | 16 | 4 |
| 100 | 40 | 64 | 16 |
| 125 (Heat Sinks) | 50 | 80 | 20 |

A press with no heat, from inside a transport, or on a unit under construction or dying is refused (`invalidTarget`) and does not start the reload.

The component holds no state. The `heat` component holds the heat, and the power kernel holds the reload.

## Configuration

| key | meaning |
|---|---|
| `specialPower` | the power that fires it |
| `weapon` | the blast weapon; its `primary` damage is per point of heat |

## The computer

`doctrine/abilities.ts`, rule `thermalPurge`: pressed when the unit holds at least 25% of its heat cap and a visible enemy ground unit or structure stands inside the blast radius. The unit keeps its orders after the press.

## Tests

- `packages/sim/tests/u2050/brand.test.ts`: the three rows above, the reload, a cold press refused, allies and units outside the radius untouched.
- Scenarios `u2050/kiln/brand-flame-purge.json` (the jet's splash, then a purge) and `u2050/kiln/brand-ai-purge.json` (the computer presses it with no scripted command).
