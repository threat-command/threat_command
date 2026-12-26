# Component: `overwatch`, the Lancer's stance

**Owner:** 2050 faction identity plan task FI-6a-6 · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)
Code `packages/sim/src/combat/overwatch.ts`; config `OverwatchConfig` (`packages/packs/src/simComponents2050.ts`); data `tools/content/archetypes/components.json` and `abilities.json` (`overwatch`, with the game bonus row `primed` +100 percent damage). Tests `packages/sim/tests/combat/overwatch.test.ts`; scenario `lancer-overwatch` in `packages/sim/scenarios/u2050/abilities/`.

## What it does

A no-target special power (`Ability_LancerOverwatch`, reload 1 s). One press turns it on (and stops what the unit is doing), the next turns it off.

- **Aircraft and vehicles only**: while on, the weapons component's `chooseFor` answers null for a ground target that is not of a `groundKinds` kind (`vehicle`) and for a position, so neither auto-acquisition nor an attack order brings the Lancer to fire at infantry, a building or the ground. It still fires at aircraft as before, and since card B2 at ground vehicles too: a Lancer left standing on Overwatch ambushes the first vehicle into range with the doubled shot. A drone is not on the ground, so it is a target as before; a mine or a trap is not a vehicle.
- **Primed**: after `primeSeconds` (3) without a shot the weapon bonus condition `primed` is on, and the game data's weapon bonus row doubles damage for the next shot. The bonus is read when the missile is fired, so the projectile carries it. A shot ends the prime; the wait starts again from that shot.
- **Any order turns it off**: the AI slot reporting a goal other than idle (move, attack, guard) ends the stance and the prime. Auto-acquisition gives no goal and does not.
- State is saved and hashed only while on: the tick the wait began and the primed flag.

## AI

`doctrine/abilities.ts`, rule `overwatch` (a toggle): a Lancer with no order turns it on when an enemy aircraft is perceived within twice its range, or an enemy ground vehicle within one and a quarter times its range (about to come into reach), and no other enemy ground unit (infantry, which the stance would not fire at) is within its range; it turns it off again when no aircraft is within four times its range and no vehicle within twice, or such a ground foe is in range. The vehicle distances are short on purpose: with the aircraft distances (twice and four times) the stance came on for every vehicle within 350 and stayed on to 700, and in the three-player check match (`u2050/ai-abilities.json`, seeds 80 to 87) the Argent computer then researched the Logistics AI in 0 of 8 seeds against 3 of 8 without the rule; at one and a quarter and twice it is 3 of 8 again. A vehicle in range does not turn it off: it is what the stance fires at. The plan's separate "aircraft seen in the last 60 s" memory for home-guard Lancers is not built: the rule reads only what is perceived now, so the AI carries no new state.

## Rules

- The wrapper is installed only on an object that carries the component, and the type is registered only by a ruleset that configures it (`parts/u2050.ts`), so Zero Hour does not change.
- No random draw; integer ticks and comparisons only.
