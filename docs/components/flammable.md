# Flammable (`docs/components/flammable.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `FlammableUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/FlammableUpdate.cpp:44-260`) · **Plan:** `docs/plans/milestone-6.md` sections 4.1, 7.3

## What it does

An object with this module catches fire when it has taken enough `flame` (or `particleBeam`) damage within a time window. While aflame it takes a little flame damage on a timer, becomes "burned" (smouldering, immune to catching fire again) after a delay, and burns out after the aflame duration.

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

| Field | Unit | Meaning |
|---|---|---|
| `aflameDurationMs` -> `aflameDurationTicks` | ticks | how long the fire lasts |
| `aflameDamageAmount` | hit points | flame damage per burn (0 = none) |
| `aflameDamageDelayMs` -> `...Ticks` | ticks | time between burns (0 = no burn damage) |
| `flameDamageLimit` | hit points | dealt flame damage (after armour) that sets it aflame; EA constructor default 20 |
| `flameDamageExpirationDelayMs` -> `...Ticks` | ticks | a limit older than this resets; EA default 60 ticks. The INI key is `FlameDamageExpiration` |
| `burnedDelayMs` -> `...Ticks` | ticks | after this long aflame the object is burned (0 = never) |
| `burningSoundName` | audio event | presentation only |

## State

`state` (normal / aflame / burned), `aflameEnd`, `burnedEnd`, `damageEnd` (ticks, 0 = off), the running `limit`, `lastFlameDamage`. `writeHash` writes all six in this order (`u8, f64 x5`). The object's `aflame` / `burned` status bits and `aflame` / `smoldering` conditions are hashed with the object.

## Behaviour

- **FL1 (limit)** On a `flame` or `particleBeam` hit: if `tick - expiration > lastFlameDamage` the limit resets to the configured value; `lastFlameDamage = tick`; if the object is neither aflame nor burned, the limit drops by the damage dealt (the body's `lastDamage.dealt`, after armour) and at 0 or below the object ignites. (EA 102-125)
- **FL2 (ignite)** Only from the normal state: set the `aflame` status and condition, emit `aflame`, `aflameEnd = tick + duration`, `burnedEnd = tick + burnedDelay` (0 stays 0), `damageEnd = tick + damageDelay` (0 stays 0). (194-222)
- **FL3 (update)** While aflame: at `damageEnd` deal `aflameDamageAmount` flame damage with death type `burned` (source: the object itself) and re-arm; at `burnedEnd` set the `burned` status and `smoldering` condition; at `aflameEnd` the state becomes burned when the burned status is set and normal otherwise, the aflame bits clear and `extinguished` is emitted. The module sleeps until the soonest of the three that is still ahead. (129-190)
- **FL4 (burned)** A burned object never catches fire again; a normal one may.

## Interactions

`onDamage` (every damage hook), `body.lastDamage.dealt`, `World.damage`. Sets `aflame` / `burned` statuses, `aflame` / `smoldering` conditions; the snapshot `aflame` flag follows the status. Events `aflame`, `extinguished`.

## Vectors

Vectors `tests/vectors/m6c.json` (`flammable`, `flameLimit`), read by `tests/vectors/m6c.test.ts` (GEN-C-V1, V2). Tests `tests/fire/fire.test.ts` FL1-FL8. Scenario `m6-c-napalm-burn`.

| Vector | Pins | Fails when |
|---|---|---|
| `flammable` | 380 at +14, 377 at +15, 374 at +30, 362 from +90 | the burn period, the first-burn delay or the burn count changes |
| `flameLimit` | 19 of 20 does not ignite, 20 does, the window is 60 ticks (exactly 60 does not reset) | the comparison or the window changes |

## Not covered

Fire spreading (`FireSpreadUpdate`) and the body's aflame flag (`setAflame`), which only the client reads.
