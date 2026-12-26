# Component: `heat`, Kiln's signature rule

**Owner:** 2050 faction identity plan task FI-2 (`docs/plans/2050-faction-identity.md` section 4.2) · **Phase:** normal · **Zero Hour module:** none (2050 only)
Code `packages/sim/src/combat/heat.ts`; config `HeatConfig` (`packages/packs/src/simComponents2050.ts`); content numbers in `tools/content/archetypes/components.json` (`heat`, the defaults) and per unit in `tools/content/assignments.json` (Kiln, each unit's "Heat" ability line `with`). Scenarios `packages/sim/scenarios/u2050/abilities/heat-{overheat,coolant,crowd}.json`, tests `packages/sim/tests/combat/heat.test.ts` and `tools/content/tests/heat.scenario.test.ts`.

## The rule

- **Build-up.** Every shot of the object adds `perShot` heat, up to the cap. Heat is in points, 0 to `cap` (100 by default; the Anvil's is 160).
- **Cooling.** After `coolDelaySeconds` (1) without a shot the heat cools `coolPerSecond` (10 by default) a second.
- **Damage.** The heat before a shot sets that shot's damage: from 25 percent of the cap x1.1, from 50 percent x1.2, from 75 percent and while overheated x1.3 (`tiers`). The component sets the weapon bonus conditions `heat1`, `heat2`, `heat3` on the object's weapons; the ruleset's weapon bonus table (`gameData.weaponBonuses`, rows added by the Heat ability) turns them into damage.
- **Overheat.** Reaching the cap overheats the object. Once a second (the first a second after the cap) it takes `burnPerSecond` damage, unresistable and credited to nobody, and every other object of its owner that carries `heat` within `splashRadius` (60) takes a share of the burn: `splashShare` (0.25) plus `crowdStep` (0.15) for each other overheated object of the owner inside the same radius, at most the whole burn. A crowd that overheats together burns itself harder.
- **End of the overheat.** It ends when the heat has cooled to `resumeFraction` (0.5) of the cap, so a unit that reaches the cap stays dangerous to its neighbours for a while after it stops firing.
- **Cool defences** (`coolUpgrade`, Kiln's Defensive mode on the Blockhouse and Rotary Turret): while the owner holds the upgrade the object's overheat burns nothing: no damage to itself, no share to its neighbours. Everything else about the heat is unchanged. Its other half is the scorch field (docs/components/scorch.md).
- **Coolant** (upgrade, doctrine price): the owner's burn and every share are multiplied by `coolantFactor` (0.5). **Heat Sinks** (upgrade, line price): the cap grows by `heatSinkCap` (25 percent). Both are bought at the Data Center and are read from the owner's upgrade set; no object changes.

Which units carry it: every armed Kiln unit except the Static (its weapon is a jammer): Levy, Breaker, Vesper, Ram, Anvil, Thresher, Brand, Ember, Pyre, Flint, Bison, Blockhouse and Rotary Turret. It replaced the Levy, Breaker and Ram horde bonus (the Levy and Ram crowd bonus is back as `crowd`, docs/components/crowd.md) and the Thresher and Rotary Turret gatling spin-up (the rotary gun weapon has no `continuousFire` any more).

## How it is built

- The component wraps the weapons component's `fire` and `forceFire` in `onCreate` (the `lattice` precedent), adds the heat after a shot that went out, and sleeps while cold and not overheated. The shared weapon path is not touched: a ruleset that does not configure the type registers no factory (`parts/u2050.ts`), so no Zero Hour object is wrapped and no Zero Hour hash moves.
- The arithmetic is + - * / and comparisons of squared distances, no transcendental function.
- State, all saved by a checkpoint: `heat`, `overheated`, the last shot tick, the next burn tick and the highest tier reached; the weapons component's bonus flags carry the tier. A save mid-overheat restores them (`--checkpoint-at 250` on `heat-overheat.json`; leaving `heat.heat` or `heat.overheated` out of the save fails the check).
- `feed(amount)` is a heat input that is not a shot (Kiln Overdrive, `supply/exchange/heat.ts`, `docs/components/exchange.md`): it adds `amount` heat, scaled by `coolantFactor` when the owner holds Coolant, and restarts the cool-down delay as a shot does. A Fusion Furnace carries a `heat` component with no tiers and no weapons for it (burn 20, cool 2.5 a second).
- `setHeat(value)` sets the heat directly, for the powers that cool or stoke a crowd (Coolant Burst, Stoke; later tasks). Thermal Purge reads the heat and sets it to zero the same way (`docs/components/thermal-purge.md`). **Flashover** (FI-6b-4, `docs/components/flashover.md`) is read in the same `fire` wrapper: a shot aimed at a marked object adds no heat.

## The snapshot (for the heat bar)

Snapshot version 9 adds `heat u8[n]` (`Snapshot.heat`): 0 for an object with no heat component, else `1 +` the percent of its cap (1 to 101), plus 128 while it is overheated. `heatByte` in `combat/heat.ts` makes it. The client unpacks it onto every pose (`Pose.heat`, `apps/game/src/sim/snapshotStore.ts`; `unpackHeat` in `packages/client/src/ui/heatModel.ts`), so no sim value or hash changes for the bar.

## The heat bar (what the player sees)

- **On the unit.** A second thin bar just under the health bar (`showHeatBar` in `packages/client/src/render/overlayRules.ts`, drawn by `syncHeatBar` in `apps/game/src/render/units.ts`). It shows whenever the health bar does and the unit holds any heat, and on its own for one of your units that is overheated. The fill is the share of the cap in the tier's colour: cool sand under the first tier, then yellow, signal orange and hot orange (`HEAT_TONE_HEX`), and red with a slow pulse while overheated.
- **In the selection panel** (`ControlBar.setHeat`, `apps/game/src/ui/controlBar.ts`; words from `heatReadout`). One unit: "Heat 60%" and the bonus it is firing with ("+20% damage"), a bar with a divider at each tier and a red mark at the cap where it overheats. Overheated: an "OVERHEATED" tag, "Burning until 50%" and a light mark at the cool-down point. The tooltip gives the rule and the burn in numbers ("it takes 12 damage a second"); with Coolant it gives the halved burn and says "Coolant halves the burn". A group shows "2 of 5 overheated" only while one is.
- **Facts.** The tiers, their damage, the burn, the cool-down point and the Coolant factor come once per template in the catalog (`TemplateInfo.heat`, `apps/game/src/sim/heatFacts.ts`). Whether you own Coolant comes with the selection (`UiState.heat`), and only for your own units.
- **Tests.** `packages/client/tests/ui/heatModel.test.ts` (readout), `packages/client/tests/render/overlayRules.test.ts` (`showHeatBar`), `apps/game/tests/heatBarLayer.test.ts` (the bar in the unit layer, its colour and its place at every heading), `apps/game/tests/signature/hostSignature.test.ts` (the real host's catalog, heat byte and Coolant), `apps/game/tests/theme2050/hooks.test.ts` (the panel block).

## Not done here

The AI managing heat (`mechanics.ts` row `heat`, skipped until step 5), Flashover, Coolant Burst and Stoke, and the Forge Works structure (the two upgrades are sold at the Data Center until it exists).
