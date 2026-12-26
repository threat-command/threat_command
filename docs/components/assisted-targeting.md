# Component: `assistedTargeting` (`docs/components/assisted-targeting.md`)

**Owner:** WP-B · **Status:** ported (the laser beams `LaserFromAssisted` / `LaserToTarget` are read and not drawn) · **Phase:** normal
**Zero Hour module:** `AssistedTargetingUpdate` (`AssistedTargetingUpdate.cpp:85-114`) and `Weapon::processRequestAssistance` (`Weapon.cpp:2501, 2884-2938`) · **Plan:** `docs/plans/milestone-6.md` section 7.2

## What it does

When one Patriot battery fires at a target it asks every other battery of the same kind and owner within the weapon's `RequestAssistRange` to join in. A battery that is free answers with its assist weapon slot for a clip's worth of shots, then goes back to choosing its own weapon.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `assistingClipSize` | shots | how many shots the asked battery fires |
| `assistingWeaponSlot` | slot | the weapon it answers with |
| `laserFromAssisted`, `laserToTarget` | ids | beam objects (presentation, not used) |

The asker's weapon carries `requestAssistRange` (world units). A `{}` config makes the module inert (the Patriot fires alone).

## State

None of its own (`writeHash` writes nothing). The weapon lock is hashed by the weapons component and the attack by the AI.

## Behaviour

- **R1 request.** Before a weapon with `requestAssistRange > 0` fires, `requestAssistance(world, requester, victim, range)` asks every other object with the same template id and owner whose centre is within `range` (2D). Another player's battery or another template is never asked.
- **R2 free to assist.** The asked battery must not be under construction, dying or destroyed, not disabled (unpowered, hacked, EMP), and its assist slot must be `ready` (so a battery that is reloading, or between shots, is not asked).
- **R3 answer.** `assistAttack` takes a temporary lock on the assist slot and runs an `assistAttack` AI behaviour against the victim: shoot until `assistingClipSize` shots have gone out, the victim is gone, or it is out of reach (a battery never moves). A spent clip ends the temporary lock (`afterShot` reloaded), and so does the behaviour ending. A battery asked again while it assists takes a new lock and a new behaviour; the replaced behaviour does not release the new lock.
- **R4 lock.** The temporary lock binds to the AI order the first time a weapon is chosen under it, and ends when that order is replaced (`weapon-commands.md`).

## Interactions

`combat/weaponSet.ts` (`fireAt` calls `requestAssistance`; locks). `ai.run` of the asked battery. Slots: `weapons`, `ai`.

## Vectors

Tests: `tests/combat/assistedTargeting.test.ts` (5). Fixture: `fxb.Battery` (primary 10 damage, range 300, assist range 200; secondary the assist weapon, clip 4; shoots only on order).

| Test | Pins | Fails when |
|---|---|---|
| neighbour within 200 answers, asker fires primary, neighbour secondary, four shots | R1, R3 | the request is not made or the lock is lost on the second request (this caught a real bug: the replaced behaviour released the new lock) |
| a battery 260 from the asker (it is 160 from the one that answered) is not asked: only the asker asks, and only within the range | R1 | the range test is wrong |
| other owner / other template not asked | R1 | |
| spent assist clip: not free | R2 | |
| lock released when the shots are done | R3, R4 | |

## Not covered

The laser beams; the `maxShotsToFire` of the asked weapon.
