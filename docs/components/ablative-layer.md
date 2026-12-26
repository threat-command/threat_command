# Component: `upgrade.ablativeLayer` (`docs/components/ablative-layer.md`)

**Owner:** 2050 generals track, slice C1 · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour hashes are unchanged).

## What it does

Ablative Airframes (an Argent player upgrade bought at the Flight Deck). Each combat aircraft that holds the upgrade carries a layer worth `layerPercent` percent of its maximum health (20: 60 points on a Comet of 300). The layer soaks that many points of damage, then is gone. It is renewed each time the aircraft rearms at its airfield, so it rewards cycling aircraft through the Flight Deck and does nothing for one that stays out.

- **Soaked:** health damage that has been through the aircraft's armour (the amount that would have come off its health). `Body.attemptDamage` (`combat/body.ts`) hands that amount to `ablativeSoak` after the armour, the damage scalar and the game-setup handicap, and applies the rest. Healing and unresistable damage never reach it (a script's kill, a sale, the death sequence, a debug hit with no type). Subdual, status and kill-pilot damage leave the function before that line.
- **Renewed:** `ai/jet/control.ts` `reloadEnter` calls `ablativeRenew`, the same moment the aircraft starts rearming at its airfield (a jet parked on its slot, a helicopter on its pad). Flares reload on landing in a similar way. A rough-field landing (the Flint) rearms by its own clock and does not renew the layer.
- **Start:** the layer is filled the first time it is needed, so an aircraft built after the upgrade, or an upgrade bought while it flies, starts with a whole layer.
- **Stacks with:** the Comet's `dropCover` (nothing reaches the layer while the Comet is covered) and its armour.

## Configuration

`upgrade.ablativeLayer` takes the usual upgrade fields (`triggeredBy`, `conflictsWith`, `removesUpgrades`, `requiresAllTriggers`) and `layerPercent` (a positive number; a key ending in `Percent` reaches the sim as `layerFraction`). Hosted by every Argent aircraft that is not a harvester (`tools/content/assignments.json`: selector `aircraft`, not `harvester`; template `ablativeLayer` in `tools/content/archetypes/abilities.json`), so a later Talon or Stratos has it too.

## State

`layer` (points left, -1 before it is first filled) and the mux's `executed` flag; both are hashed and saved. No random draw. The component has no update: it acts only when damage arrives and when the controller renews it.

## Tests

`packages/sim/scenarios/u2050/air/ablative-airframes.json`, replayed by `tools/content/tests/cometCover.scenario.test.ts`: a parked Comet with the upgrade takes hits of 40 and loses none, then 20, then 40 (300, 280, 240); an unresistable 10 goes straight through; after a sortie and landing the layer is whole again (a hit of 40 costs nothing, the next 20). The same run with the component removed fails on the first hit.
