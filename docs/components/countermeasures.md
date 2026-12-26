# Component: `countermeasures` (`docs/components/countermeasures.md`)

**Owner:** WP-B · **Status:** ported (`ReactionLaunchLatencyMs` is read when the importer supplies it, default 0) · **Phase:** normal
**Zero Hour module:** `CountermeasuresBehavior` (`GameLogic/Object/Behavior/CountermeasuresBehavior.cpp:90-355`); the hooks are `Weapon.cpp:1168` (a small missile reports itself to its victim) and `MissileAIUpdate.cpp:662` (the missile switches to a decoy) · **Plan:** `docs/plans/milestone-6.md` section 7.2

## What it does

Flares draw missiles away from an aircraft (the Comanche, and the Raptor after `Upgrade_AmericaCountermeasures`). The aircraft decides, once per incoming missile, whether the missile will be fooled; fooled missiles switch to the newest flare a moment later and explode harmlessly.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| upgrade mux (`triggeredBy`, ...) | | the module is active once its upgrade has run |
| `flareTemplateName` | id | the flare object |
| `volleySize`, `numberOfVolleys` | count | flares per volley, volleys per stock (stock = both multiplied) |
| `volleyArcAngleDeg` | radians | the flares fan out over plus or minus this angle behind the heading |
| `volleyVelocityFactor` | factor | flare launch speed = aircraft speed x this |
| `delayBetweenVolleysMs` | ticks | between volleys |
| `reloadTimeMs` | ticks | after the stock runs dry; 0 = only an airfield restocks (`ai/jet` does so when taxiing to a slot) |
| `evasionRatePercent` | fraction | probability a missile is fooled |
| `missileDecoyDelayMs` | ticks | from the decision to the switch |
| `reactionLaunchLatencyMs` | ticks | from the first fooled missile to the first volley |

A `{}` config (a `gen.rules/2` pack) makes the module inert.

## State (hashed)

Upgrade executed, flares left in the stock, the ids of flares in the air (alive ones only), reaction tick, next volley tick, reload tick, counts of missiles reported and fooled.

## Behaviour

- **R1 one draw per missile.** `reportMissile(missile)`: if the stock plus the flares in the air is zero, nothing happens and nothing is drawn. Otherwise one logic RNG draw `real(0,1)`; at or above `evasionRate` the missile is not fooled.
- **R2 fooled.** The missile is told `divertToDecoy(world, now + MissileDecoyDelay, owner)`. If no flare is in the air and no reaction is pending, the reaction timer starts (`now + latency`; a timer value of 0 means "not set", as in EA, so a decision at tick 0 is a known quirk).
- **R3 volleys.** While the owner is an airborne target and the stock is positive, at the reaction tick the first volley is launched and the next ones every `delayBetweenVolleys`, until the stock is gone. A volley creates `volleySize` flares at the aircraft, each with the aircraft's velocity plus a motive force `speed x factor` along the heading turned by `ratio x arc` (`ratio` from -1 to +1 across the volley; a lone flare flies straight; at speed under 1 the push is `-10`). One `decoyLaunched` event (missile null) per flare.
- **R4 reload.** When the stock reaches 0 and `reloadTime > 0`, it is restocked at `now + reloadTime`.
- **R5 the missile.** At the switch tick `flareFor(victim)` returns the newest flare still alive (walking back from the last); the missile flies at it, loses its damage (`noDamage`), and explodes when it arrives. One `decoyLaunched` event with the missile's id when it switches. With no flare alive it carries on at the victim, with its damage.
- **R6 supersonic.** A victim whose locomotor set is `supersonic` is never reported to.

## Interactions

Called from `combat/weaponSet.ts` (`fireAt`, a projectile with kind `smallMissile`); `combat/projectiles/missile.ts` (`divertToDecoy`, `switchToDecoy`, `noDamage`); `ai/jet` restocks. Events: `decoyLaunched`.

## Vectors

Tests: `tests/combat/countermeasures.test.ts` (6): the schedule (flares at the reaction tick, +30, +60, two each, then nothing, restocked 120 ticks after the stock ran dry), the fraction (1,000 missiles, 0.30 +/- 0.03), one draw per missile, no help once stock and flares are gone. Scenario `m6-b-countermeasures` (50 launchers x 20 missiles = 1,000 at one jet with 600 flares, `decoyLaunched` 855..945, +/- 3 sigma).

| Test | Pins | Fails when |
|---|---|---|
| "diverts 30 % ... 1,000 missiles" | R1, R2 | **mutation 16**: the evasion test is applied twice (fraction 0.51) or never |
| "each reported missile costs the logic RNG exactly one draw" | R1 | **mutation 16** |
| "launches three volleys of two flares ..." | R3, R4 | the volley or reload timing changes |

## Not covered

The flare's own model conditions and bone positions (flares start at the aircraft centre); `ReactionLaunchLatency` until WP-C maps it.
