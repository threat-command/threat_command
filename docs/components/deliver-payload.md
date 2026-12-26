# Airborne delivery: `ai.deliverPayload`, `container.parachute`, `smartBombTargetHoming`, `bunkerBuster`

**Owner:** WP-A · **Status:** ported · **Phase:** normal
**Zero Hour source:** `ObjectCreationList.cpp:249-519` (`DeliverPayloadNugget`), `DeliverPayloadAIUpdate.cpp`, `ParachuteContain.cpp`, `SmartBombTargetHomingUpdate.cpp`, `BunkerBusterBehavior.cpp` · **Plan:** `docs/plans/milestone-6b.md` section 12.1
Code: `ocl/deliverPayload.ts` (the OCL step), `payload/{deliverPayload,parachute,smartBomb}.ts`.

## What it does
A `DeliverPayload` creation-list step makes a formation of transports (or reuses the source when `createOwner` is false), loads them, and sends each to the target. The AI flies the approach, opens the doors, drops one payload item per period, may re-approach, and leaves the map. A target on the map edge is its own entry point (the edge point nearest it), so the formation direction is a zero vector; EA's `Coord3D::normalize` leaves it alone and the whole formation starts on one spot, and so does the port (it divided by the zero length before, which made every transport's position NaN and threw in `world.create`). Scenario: `scenarios/u2050/sim/payload-edge-target.json`.

## Rules
- D1 Formation: the unit vector from the target to the lead point, rotated 90 degrees and added to itself, gives the CCW offset (odd i) and the CW offset (even i); the multiplier of aircraft i is the integer `trunc((i + 1) / 2)` times the spacing. Each aircraft starts at edge plus offset, pulled back 1.5 times the delivery distance along its heading, at the locomotor's preferred height, and is sent to target plus offset.
- D2 `weaponConvergenceFactor`: the aim point is `target + offset * (1 - factor)`; `weaponErrorRadius` scatters it.
- D3 State machine: approach (until within `deliveryDistance` of the target), delivering (the doors take `doorDelayTicks`, then a drop on the first update with the delay run down and every `dropDelay + 1` ticks), consider-new-approach (up to `maxAttempts`), recover-from-off-map, head-off-map, clean-up. The delivery ends one interval after the last drop (`payloadDelivered`).
- D4 `startAtMaxSpeed` applies the motive force at creation; a dropped item has its physics scrubbed and gets zero or the inherited force.
- D5 Parachute: wraps the transport container; opens 25 below the start height, steers to its override destination, lands, handles water and off-map; `onDie` damages the rider by `freeFallDamagePercent` (0.5).
- D6 `smartBombTargetHoming` steers by `courseCorrectionScalar`; `bunkerBuster` fires its `shockwaveWeapon`.

## Vectors
`tests/payload/formation.test.ts` (five formation sizes, convergence, USE_OWNER_OBJECT, a seven-row delivery matrix: first drop at 123 / 116 / 111 / 108 ticks for distances 450 / 300 / 200 / 150, interval dropDelay ticks + 1), `tests/payload/deliverPayload.test.ts`, `tests/payload/bombs.test.ts`.

| Vector | Pins | Fails when |
|---|---|---|
| delivery matrix | D3 approach end and period | drop delay off by one; a drop at the edge (mutation 7) |
| formation rows | D1 integer multiplier | the multiplier is not integer-divided |

## Deviations
Dive and strafe use the heli and jet flags of `buildAi`; EA's second OCL coordinate is `ctx.secondary`.

Live content: every config field is `restart` (the M7 registry whitelists only `body.*` component fields as live); the descriptor is in `packages/packs/src/simComponentsV4.ts`.
