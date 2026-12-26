# Component: `powerUpkeep`, and the tiers of a brown-out (`docs/components/power-upkeep.md`)

**Owner:** 2050 (Null Directive pilot, P2) · **Status:** new, not a Zero Hour module · **Plan:** `docs/plans/2050-originality.md` section 15 ("Machines need power for every unit")
**Code:** `packages/sim/src/upkeep/index.ts` (the component), `packages/sim/src/player/economy.ts` (`brownOutChanged`, `upkeep`), `packages/packs/src/simComponents2050.ts` (the config type)
**Tests:** `packages/sim/tests/upkeep/upkeep.test.ts`, scenarios `u2050/upkeep/*` with `tools/content/tests/powerUpkeep.scenario.test.ts`

## What it does

A living object with `powerUpkeep { draw }` adds `draw` to its owner's power demand (`PlayerState.energyConsumption`) for as long as it lives. A negative `draw` adds `-draw` to the supply
(`energyProduction`) instead: the Null Directive's Herald, a walking reactor. Nothing about it is Zero Hour's; no Zero Hour or other 2050 object carries it, and a ruleset that never configures
the type registers no factory for it (`parts/u2050.ts`), so every other world hashes as before.

## Lifetime of a draw

- **Starts** when the object is complete: made by a factory, placed, or finished construction (`Economy.objectEnergy(obj, true)` calls the component's `joinEconomy`). An object under construction draws nothing (EA's rule for template power too).
- **Stops** at the kill (`onDie`), not at the later removal, so a corpse that lingers does not draw; also at destruction or sale (`releaseEconomy`).
- **Capture / defection:** the draw leaves the old owner and starts on the new one (`releaseEconomy` then `joinEconomy` / `reacquireEconomy`), once.
- **Contained** (in a transport or garrison): keeps drawing. It is alive; only death, destruction or a change of owner end a draw.
- **Disabled** (EMP, hacked, subdued): keeps drawing. A consumer is not dropped when disabled (`disabled.md` R5).
- Save/load: the component's `counted` / `throttled` flags are in the checkpoint; the player totals are too, and a load does not run `joinEconomy`, so nothing is counted twice (`--checkpoint 4` over the scenarios).

## Who pays (FI-6c-3): upkeep follows the faction

The draw is taken from the object's current owner only while that owner's **faction runs upkeep**: a faction whose data gives `brownoutTiers` (`FactionDef.brownoutTiers`, the Null Directive's; `assignments.json` `brownoutTiers`). The check is `ownerRunsUpkeep` in `upkeep/index.ts`, read when the draw starts. So a Null Directive machine that Fray holds through Override (`docs/components/blink-override.md`) costs Fray no power, and the draw it had on its Null Directive owner stops at the change as before. A Herald held by Fray supplies nothing for the same reason.

Why `brownoutTiers` is the flag: the economy already reads it as the faction's upkeep marker (`player/economy.ts`, `tiersOf`), and no other faction sets it, so the rule needed no new schema field. A faction that gets an upkeep mechanic without brown-out tiers needs its own flag, read at the same place. Turning an object back with Override (or capturing it) re-runs the check for the new owner, so the rule holds for every owner change.

Proof: `packages/sim/scenarios/u2050/units/fray/jack-upkeep.json` (Fray's demand stays 0 while it holds a Stalker; the Null Directive's drops by 2) with its mutation in `tools/content/tests/jackOverride.scenario.test.ts`.

## Tiers of a brown-out

A faction may carry `brownoutTiers { fireDeficit, offlineDeficit }` (`gen.rules/6` `factions`, optional; `assignments.json` `brownoutTiers`). The deficit is demand minus supply. For such a player
`PlayerState.brownoutTier` is:

| Tier | When | What happens |
|---|---|---|
| 0 | supply covers demand | nothing |
| 1 | any deficit | production slows (the low-energy rule of `player-economy.md`: rate `1 - (1 - supply/demand) * penalty`, held between 0.5 and 0.8 while short). The radar stays on (see below) |
| 2 | deficit >= `fireDeficit` | every unit that carries `powerUpkeep` fires slower: the weapon-bonus condition `brownout` is set on it, and the game-data row `brownout` / `rateOfFire` (percent) gives the multiplier (60 percent = 1.67 times the delay) |
| 3 | deficit >= `offlineDeficit` | the `powered` objects (the Sentinel) go offline, `underpowered`, and the radar goes dark |

- For a tiered faction the `powered` objects go offline **only at tier 3**; for every other faction they go offline from the first point of deficit, as before.
- **The radar follows the same rule (Design's decision, 2026-10-27).** For a tiered faction `PlayerState.radarDisabled` is true only at tier 3, together with the defences; at tiers 1 and 2 the radar stays on. For every other faction, Zero Hour included, the radar goes dark at any deficit, as before. The switch is `brownoutTiers` itself (`Economy.brownOutChanged`): no separate field, because a faction that has tiers has said "the radar and the defences wait for the last tier" in one place, and a second knob (`radarOfflineTier`) would only let the two drift apart. If a faction ever needs another radar tier, add the optional field then. `radarChanged` still fires when `hasRadar` flips, so the HUD's radar panel follows.
- A sabotaged player (`powerSabotagedUntil`) has no power at all: tier 3.
- Nothing dies of it. Recovery is the same tick as the change that ends the deficit: the tier is recomputed on every change of supply or demand, the condition is cleared from every unit, the defences come back.
- Units made or captured during tier 2 or 3 start slowed; the condition leaves with a draw (death, capture away).
- The multiplier is the game-data row, not a faction field, because the weapon-bonus table is global; only objects that carry `powerUpkeep` ever get the condition.

## The Herald's field (`heraldField`, Aggressive mode)

**Owner:** Null Directive completion plan WP6 (`docs/plans/null-directive-completion.md`, Q4). Config `{ range, scanTicks }` (`simComponents2050.ts`); code `packages/sim/src/upkeep/heraldField.ts`. The Herald's component list is `powerUpkeep` (draw -8) plus `heraldField` (range 250, scan 15 ticks: placeholders).

Power is map-wide, so "powers the army in the field" has to mean something a unit feels. In a tier-2 brown-out a `powerUpkeep` object of the Herald's owner within `range` of a finished, online Herald is **sheltered**: it does not take the `brownout` weapon-bonus condition and keeps its full fire rate. Tier 3 is unchanged (the defences go offline wherever they are). Nothing else is added to Aggressive; the Herald's +8 supply is unchanged.

- The field is read every `scanTicks` ticks (objects in ascending id), and at once when a Herald dies (`onDie`, the dying Herald excluded) or is disabled or recovers (`onDisabledEdge`). An object that leaves the field is slowed again within one scan interval; one that enters is sheltered within one.
- Several Heralds: an object is sheltered if any one of its owner's Heralds covers it. An enemy's Herald shelters nobody.
- The flag lives on the covered object's `powerUpkeep` (`sheltered`, hashed only while true), so a world with no Herald hashes as before. The component itself has no state of its own; its schedule (`nextCallTick`) is in the hash, so a scenario with a Herald is re-recorded when the component is added.
- **To change it** (Q4 was taken at its recommendation while solar.io was away): the whole feature is the `heraldField` ability line on the Herald (`assignments.json` `abilities.herald`, template `heraldField` in `tools/content/archetypes/components.json`); delete the line to drop it, or edit `range`/`scanTicks` in the template.
- Registered by `parts/u2050.ts` only when some template configures `heraldField`.
- Proof: `packages/sim/tests/upkeep/heraldField.test.ts` (sim), `u2050/upkeep/null-directive-herald-field` with its mutations in `tools/content/tests/powerUpkeep.scenario.test.ts`.

## Powered weapon modes (Spindle High-Draw, Mandate Overdraw)

`poweredWeaponMode { specialPower, extraDraw, weaponSetCondition }` is opt-in. The power toggles a weapon set without resetting its shot timer or ammo. The button lights while on; activation needs enough spare power for the full surcharge, and switching off needs none. Lean Draw halves ordinary unit upkeep, not the mode surcharge.

If the grid falls short or is sabotaged, all active modes on that grid switch off before its final brown-out tier is calculated. If shedding them covers the deficit, the grid stays online. Recovery never turns them back on. Death or a change of owner removes the surcharge and clears the mode; shots already fired still land with their original damage.

Spindle draws 2 normally and 4 in High-Draw. The rifle's listed range goes from 230 to 322; it still fires once every 2 seconds. Against standard light vehicle and structure armor, a regular shot deals 8.64 and 4.32 HP respectively, and a High-Draw shot deals 40 and 24 HP. High-Draw trades away anti-infantry damage. See `u2050/units/null-directive/spindle-high-draw.json` and `tools/content/tests/spindleHighDraw.test.ts`.

Mandate draws 6 normally and 10 in Overdraw (`extraDraw: 4`, condition `overdraw`). The mode swaps only its secondary slot: the rockets keep their 40 damage and range 190 but fire every 0.75 s instead of 1.5 s, and the rotary gun is untouched. The AI (`doctrine/highDraw.ts`) switches it on for a visible vehicle, structure or aircraft within reach of the longest weapon of the mode's set. Proof: `tools/content/tests/nullOverdrawPounce.test.ts`.

## Exposed state

- `PlayerState.brownoutTier` (0..3; absent for a faction without tiers), hashed only while above 0.
- Snapshot: `PlayerBlock.brownoutTier`, in bits 3-4 of the player flags byte (no layout change; 0 for every faction without tiers).
- Events: `powerChanged` carries `brownoutTier` for a tiered player only; `brownoutTierChanged { player, tier, previous }` on every change of tier (for the toast and the announcer).
- Scenario check: `player` field `brownoutTier`.
- UI (`theme2050/hud.ts`): the power plate shows the demand with the units in it ("12 / 10"), and under the meter the tier in words ("Brownout 2: units fire slower"; also the plate's tooltip). The toast names the tier on each change and says "Power restored" at the end.

## The Null Directive's numbers (placeholders for Design: `tools/content/assignments.json`, `null-directive`)

| Entry | `powerUpkeep.draw` |
|---|---|
| Mite | 1 |
| Ripper | 1 |
| Packet | 1 |
| Stalker | 2 |
| Assembler | 2 |
| Tote | 2 |
| Herald | -8 (supplies 8) |
| Core | supplies 4 (template `energy.production`, so the first units and the Assembler are covered before the first Reactor) |
| Reactor | supplies 6 (the structure archetype) |
| Sentinel, Veto | draw 1 and 2 (`assignments.json` `powerUpkeep`: a structure draws the same way; the Veto's Lattice shares damage as the Sentinel's does) |
| Fabricator, Intake | draw 1 each (the structure archetypes) |

| Tier setting | Placeholder |
|---|---|
| `brownoutTiers.fireDeficit` (tier 2 from) | 4 |
| `brownoutTiers.offlineDeficit` (tier 3 from) | 8 |
| `brownout` / `rateOfFire` (`tools/content/archetypes/defaults.json` `weaponBonuses`) | 60 percent |
| `powered` | Sentinel |

## Vectors

`tests/upkeep/upkeep.test.ts` (fixture world, hand-added numbers): complete-not-under-construction, death at the kill with a corpse standing, a negative draw, capture both ways, the tiers and their boundaries (a tier starts AT its deficit), the
condition set and cleared, and the hash only while the tier is above 0.
`u2050/upkeep/null-directive-brownout-tiers`: a Core (4), a Fabricator (1), a Stalker firing at an enemy Core, a Sentinel, Stalkers completed in steps (2 each) and Mites trained: tier 1 at 600 (production of a Mite 270 ticks, not 180; the radar still on), tier 2 at 1200 (radar on) (the Stalker's shots in 300 ticks 13, not 22; the Sentinel still fires),
tier 3 at 1800 (the Sentinel silent, the radar dark; Mites 360), three Reactors at 2600 (tier 0 at once: shots 22 again, the Sentinel back, a Mite 180 ticks again).
`u2050/upkeep/null-directive-herald-and-death`: the Herald's -8 is 8 supply; a dead Stalker leaves the demand at once and ends a shortage.
The mutations of both are listed in `tools/content/tests/powerUpkeep.scenario.test.ts` (data) and in the merge notes (sim).
