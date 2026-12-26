# Component: `loiter` (`docs/components/loiter.md`)

**Owner:** 2050 faction identity plan task FI-6a-11 (`docs/plans/2050-faction-identity.md`, Argent "New" items: the Shade) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, `parts/u2050.ts`).

## What it does

The Shade's strike releases four loitering munitions. The Shade's weapon (`u2050.Weapon_ShadeStrike`, a guided missile) names a detonation list (`projectileDetonationOcl`, `u2050.OCL_ShadeLoiter`), which makes four `u2050.ShadeMunition` objects spread over 15 to 40 around the point where the missile detonates and 20 up. A missile that is shot down on the way makes none.

A munition is an object with a body (40 health, drone armour), the `smallMissile` kind (so point defence can fire at it), the Swarm Drone's look, one weapon (`u2050.Weapon_ShadeDive`, a homing missile, 70 damage, radius 15) and this component. It hangs where it was made, and:

- every `scanTicks` it asks the targeting service for the nearest enemy ground unit within `radius` of it. Only a unit counts: not a structure, not an aircraft, and the owner must see it (the 2050 targeting rule). Ties go to the lower id;
- the first it finds it fires `slot` at, and is gone (killed through its body, so the missile it fired keeps flying);
- at `lifetimeSeconds` it is gone with no blast: it is killed through its body and has no death weapon.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `radius` | world units | how far from itself it looks for a victim (150) |
| `lifetimeSeconds` | seconds | how long it hangs at most (20) |
| `scanTicks` | ticks | ticks between looks (6) |
| `slot` | weapon slot | the weapon it dives with (`primary`) |

## State

`until`: the tick it is gone at (its creation plus `lifetimeSeconds`). Saved and hashed for as long as the munition lives. A save that leaves it out is refused at restore (the unit test and `checkpoint-omit loiter.until`).

## Randomness

None. The scan is the ordinary closest-first query; a munition with nothing to decide draws nothing from the logic RNG (`tests/combat/loiter.test.ts`, "the logic RNG stream"). The detonation list's own draws (the pick, the health, the spread) happen once per munition when it is made, as for any creation list.

## The AI

None: `loiter` is an `engine` row in `aiplayer/doctrine/mechanics.ts`. The Shade attacks by the existing aircraft rules; the munitions decide for themselves.

## Proof

`packages/sim/scenarios/u2050/abilities/shade-loiter.json` (the Shade's clip holds two strikes, so eight munitions hang over a structure; a Ram that enters their reach about nine seconds after the strike is dived on by all eight and dies, eight dive missiles are fired; fails when the munition has no `loiter` component) and `shade-loiter-expire.json` (a structure, an aircraft and a friend in reach: nothing fires and all eight are gone at 20 seconds). Both are checkpointed mid-loiter in `tools/content/tests/abilities.scenario.test.ts`.
