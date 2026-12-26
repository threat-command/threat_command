# Components: `powerPlant` and `upgrade.powerPlant` (`docs/components/power.md`)

**Owner:** WP-A · **Status:** ported · **Phase:** normal (sleeps until the rods extend)
**Zero Hour modules:** `PowerPlantUpdate.cpp:60-130`, `PowerPlantUpgrade.cpp:60-140`, `Energy.cpp:100-290`, `Player.cpp:3250-3272` · **Plan:** `docs/plans/milestone-5.md` 3.1, 6.8

## What it does

Power itself belongs to the economy: a completed object adds its template `energy.production` (negative = consumption) to its owner, a brown-out (production below consumption) disables the radar and every `powered` object of the player, and slows production
(`player-economy.md`). These two modules add the control rods: `upgrade.powerPlant` adds the template's `energy.bonus` to the owner when it fires, and `powerPlant` animates the rods.

## Configuration

`powerPlant`: `rodsExtendTimeTicks` (`RodsExtendTime`, ms in the ruleset). `upgrade.powerPlant`: the mux fields. Unconverted configs are inert.

## State (hashed)

`powerPlant`: `extended` (bool), `doneAt` (tick of the end of the extension, 0 = none). `upgrade.powerPlant`: `executed`, then the number of bonuses added.

## Behaviour

- **R1 (bonus).** When the control-rods upgrade fires: `economy.addPowerBonus(obj, true)` (production += `energy.bonus`) and `powerPlant.extendRods(true)`. Power is re-evaluated, so a brown-out can end.
- **R2 (rods).** `extendRods(true)`: set `powerPlantUpgrading`, `extended = true`, wake `rodsExtendTimeTicks` later (EA `UPDATE_SLEEP(time)`); at that tick `powerPlantUpgrading` clears and `powerPlantUpgraded` sets. `extendRods(false)` clears both at once.
- **R3 (release).** An object that goes (killed, destroyed, sold) gives back every bonus it added: `Economy.objectEnergy(obj, false)` calls `releaseEconomy()` on its components (EA's module `onDelete`). Capture is Milestone 6.
- **R4.** A disabled object keeps its bonus (EA's `onDisabledEdge` does not touch it); only the template power of a disabled producer is dropped (`disabled.md` R5).

## Vectors

`tests/power/power.test.ts`: rods extending for 60 ticks (2000 ms) then extended; the bonus +5 on the owner (10 to 15); researched at the plant: 500 money, 300 ticks; the bonus leaves with a destroyed or killed plant (mutation E3: no leaked power).
Scenario `m5-a-low-power-build`: 5 against 7 is a brown-out that disables the Patriot and stretches a 5 s unit to 210; a second plant ends both.

## 2050

The 2050 factions use the same rules and the same game data (`MinLowEnergyProductionSpeed` 0.5, `MaxLowEnergyProductionSpeed` 0.8, `LowEnergyPenaltyModifier` 1), so a base drawing 9 against 6 builds at a rate of 0.667 (1.5 times as long), with the radar dark. What was missing was the third thing a brown-out does in Zero Hour:
no 2050 object carried the kind `powered`, so nothing went offline. `assignments.json` `powered` (per faction, by entry slug) now gives it: Argent's Interceptor, Rail Battery, Pulse Battery, Lightwall, Orbital Lance and Glare and Kiln's Fusion Silo
(a faction with no power grid, the Fray, carries none). The four Argent defences also draw power (`energy`: 1, 1, 1, 2). Scenarios `u2050/power/low-power-production`, `-defence` and `-superweapon`; test `tools/content/tests/lowPower.scenario.test.ts`.

The Null Directive adds two things on top (originality P2, `docs/components/power-upkeep.md`): every unit draws power (`powerUpkeep`), and its brown-out has tiers by deficit (production slows, units fire slower, `powered` objects go offline) instead of the single brown-out above.

## Not covered

Sabotage (`powerSabotagedTillFrame`), capture, sale-time power removal (the build assistant's, WP-B).
