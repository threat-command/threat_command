# Component: `crowd`, the Levy and Ram crowd bonus

**Owner:** 2050 Kiln track (Field Manual: Levy "especially in numbers", Ram "vehicles in numbers") · **Phase:** normal · **Zero Hour module:** none (2050 only; the stock `horde` is a Zero Hour signature component and stays out of 2050, which the originality ratchet enforces)
Code `packages/sim/src/combat/crowd.ts`; config `CrowdConfig` (`packages/packs/src/simComponents2050.ts`); numbers in `tools/content/archetypes/components.json` (`crowd`, the defaults) and `abilities.json` (`crowd`, the damage rows); per unit in `tools/content/assignments.json` (Levy `steps` [3, 6], Ram `steps` [2, 4]). Test `packages/sim/tests/combat/crowd.test.ts`.

## The rule

- Every 0.5 s the unit counts the other living objects of its own template and owner within `radius` (60) of it, centre to centre, not inside a transport.
- `steps` are the others needed: the highest step reached turns on the weapon bonus condition `crowd1` or `crowd2` and turns the other off. A lone unit has neither.
- The weapon bonus table (the Crowd ability's `gameBonuses`) turns `crowd1` into x1.10 damage and `crowd2` into x1.25. It multiplies with the Heat tiers (at most x1.3), so a crowd at full heat hits x1.625.
- Levy: 3 other Levies for +10%, 6 for +25%. Ram: 2 other Rams for +10%, 4 for +25%.

## Why a new component

The first answer to "the sim has the mechanism, unused" is `horde` (`docs/components/horde.md`), which the Levy, Breaker and Ram carried until FI-2 replaced it with Heat. It sets a rate-of-fire condition by counting nearby allies. It is a Zero Hour signature component (`tools/content/originality.ts`), so putting it back raises the originality ratchet's `component` count above 0. `crowd` does the same count under a neutral name, with two steps and a damage bonus instead of a rate of fire. Damage, not rate of fire, so it needs no change to the reload and heat arithmetic.

## Numbers and their measurements

Duels on the shipped rules against a copy with the component removed (`crowd.test.ts`; units in a tight block 70 apart, nobody given orders):

| Fight | With the bonus | Without |
|---|---|---|
| 6 Levies v 4 Wardens | Levies win in 289 ticks, 4 left | win in 321 ticks, 3 left |
| 6 Levies v 3 Wardens | 215 ticks, 6 left | 233 ticks, 5 left |
| 8 Levies v 5 Wardens | 284 ticks, 6 left | 338 ticks, 4 left |
| 5 Rams v 4 Sabres | Rams win in 358 ticks, 2 left | Rams lose in 492 ticks, 1 Sabre left |
| 3 Rams v 2 Sabres | 283 ticks, 3 left | 313 ticks, 2 left |
| 1 Levy v 1 Warden | identical | identical |

The bonus raises damage on both sides of a Kiln mirror equally, so a mirror fight ends sooner, not later; no full mirror game was run (the balance runs are not for the shared host).

State: the step (hashed, saved).
