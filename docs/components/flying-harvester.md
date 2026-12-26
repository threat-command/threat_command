# Component: `ai.flyingHarvester` (2050 only)

**Owner:** 2050 faction identity plan task FI-6a-2 · **Status:** ported · **Phase:** normal · **Zero Hour module:** none; it is the supply truck machine (`ai.supplyTruck`) on a hovering aircraft, with the Chinook's boost keys.
Code `packages/sim/src/supply/flyingHarvester.ts` (the factory calls `buildSupplyAi` with `heli: true`, `supply/truck.ts`); config descriptor `packages/packs/src/simComponents2050.ts` (the `ai.chinook` descriptor: supply keys plus `upgradedSupplyBoost` and `upgradedSupplyBoostUpgrade`). Data `aircraft.json` (`aircraft.harvester`, the Argent Ferry), `components.json` (`ai.flyingHarvester`). Scenario `u2050/abilities/ferry-harvest.json`.

## What it does

The Argent Ferry harvests: it docks with a supply dock, takes boxes (8 of them), flies them to a Depot and delivers, again and again. It flies the legs (a direct move, over anything in the way), hovers while it has nothing to do, carries no passengers and has no rope. Logistics AI raises each trip by its boost through the same component.

## Why a new type

`ai.chinook` (a cargo lifter, `ai.cargoLifter`) also carries and drops, and the Ferry no longer does either. `ai.supplyTruck` has no boost keys, and the config writer drops keys a type does not list, so the Logistics AI boost would be lost. The new type takes the supply AI the AI doctrine already runs for harvesters (the Ferry has the `harvester` kind) and the boost.

## Saves and hashes

The component's state is the supply truck machine's own. Only 2050 content configures the type (`parts/u2050.ts`), so a Zero Hour ruleset registers no factory.
