# Components: `pierce` and `chain`, shots that go on to more victims

**Owner:** 2050 faction identity plan task FI-6a-4 · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only)
Code `packages/sim/src/combat/lineHit.ts`, called from `dealWeaponDamage` (`combat/radiusDamage.ts`); config `PierceConfig`, `ChainConfig` (`packages/packs/src/simComponents2050.ts`); data `tools/content/archetypes/components.json` (`pierce`, `chain`), `abilities.json` (`pierce`, `chain`, `garrisonShot`) and `weapons.json` (`railBattery`, `needleGarrison`). Tests `packages/sim/tests/combat/lineHit.test.ts`; scenarios `u2050/abilities/needle-pierce.json`, `needle-garrison.json`, `rail-battery-line.json`, `lumen-chain.json`.

## Why components and not weapon fields

The plan names these weapon fields. A weapon field would have to cross the ruleset format (the weapon entry's field list, its validator and its JSON schemas), which every Zero Hour import also reads. A component on the shooter applies to every health-damage shot the object fires, needs no format change, and is registered only by a ruleset that configures it (`parts/u2050.ts`), as `coverShield` is. Each of the three users has one gun, so nothing is lost.

## What they do

Both run after the weapon's own damage, for a direct shot at an object whose damage hurts health (not subdual, status or kill-garrisoned). A ground shot has no victim and does neither.

- **`pierce`** `{ count, width, length, kinds }`: the line runs from the shooter through the victim and on for `length` past the victim. An enemy of one of `kinds`, not airborne, not the shooter, whose centre is within `width / 2` plus its own radius of the line and between the victim and the end of the line takes the same damage. `count` is the total number of victims, the primary one included; the nearest along the line go first (ties by object id). Friends are never hit.
- **`chain`** `{ count, radius, falloff }`: when the victim is an aircraft, the beam jumps to the nearest enemy aircraft within `radius` of the last one hit (ties by object id), never to one already hit, up to `count` victims in all. The nth hit does `1 - falloff * (n - 1)` of the damage. `falloff` is a fraction: the loader converts a key ending in `Percent`.

## The users

| Object | Component | Numbers (FI-8 tunes) |
|---|---|---|
| Needle | `pierce` | count 3, width 8, length 150, infantry |
| Rail Battery | `pierce` | count 4, width 12, length 300, infantry and vehicles; its weapon is now a railgun that hits at once (80 damage, range 450, minimum 120, every 5 s), not an artillery shell |
| Lumen | `chain` | count 3, radius 120, falloff 0.25 (100, 75 and 50 percent) |

The Needle also carries a second weapon, `needleGarrison` (kill-garrisoned damage 1, range 300, every 4.5 s): each shot kills one occupant of a garrisoned building. Both weapons fire at a building, so the building also takes the rifle round (8 damage on a Compound).

## Rules

- The seam is asked only in a world where some object carries one of the components (`lineHitActive`), so Zero Hour content pays for nothing and its hashes do not move.
- No state, nothing hashed, no random draw. Objects are ordered by distance along the line or from the last hit, then by id; distances are compared squared.
- The AI has nothing to decide: both are `engine` rows in `doctrine/mechanics.ts`.
