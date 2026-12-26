# Component: `parkingPlace` (`docs/components/parking-place.md`)

**Owner:** WP-B · **Status:** ported (geometry from `TemplateDef.parking`; slot orientation is the bearing hangar to parking because `ParkingDef` carries no bone orientation) · **Phase:** normal
**Zero Hour module:** `ParkingPlaceBehavior` (`GameLogic/Object/Behavior/ParkingPlaceBehavior.cpp`: `calcPPInfo` 381-423, `reserveRunway` 477-526, `update` 673-716, `reserveDoorForExit` / `exitObjectViaDoor`) · **Plan:** `docs/plans/milestone-6.md` sections 3.6, 7.2

## What it does

An airfield is also the exit module of its own production: a new jet appears at the hangar end of a free slot and taxis to its parking spot, a helicopter built for the pad appears on the pad. The place keeps who holds which slot, who holds which runway (one holder, a one-deep queue for take-off), and heals the aircraft parked on it.

## Configuration

`TemplateDef.parking` (`ParkingDef`, from the model's bones, plan 3.6): `numRows`, `numCols`, `hasRunways`, `approachHeight`, `landingDeckHeightOffset`, `healAmountPerSec`, `heliPad`, `runways[{start, end}]`, `slots[{hangar, parking, prep, runway}]`, and (2050 only) `refillStation`, `capacity`, `deckHeight`, `approachDist`. A `{}` config (a `gen.rules/2` pack) makes the module inert: no slots, no factory registered (so recorded hashes of those packs do not change).

## State (hashed)

Per slot: holder id, `reservedForExit`. Per runway: holder id, id queued for take-off. The heal list and the next heal tick, the rally point. In this order, after the module key.

## Behaviour

- **R1 capacity.** `hasAvailableSpaceFor(template)` is true for a pad aircraft; otherwise only when some slot is free and not reserved for an exit. `train` is refused `noParking` (nothing queued, nothing paid) when it is false. 2050 content may set `capacity`: then the field takes an aircraft while fewer than that many are assigned to it (live aircraft whose `producer` is the field — parked, airborne or waiting for a pad — plus the aircraft still in its production queue), whether or not a pad is free. An aircraft of the 2050 kind `uncappedAtAirfield` (the Mantis, via the `aircraft.heli.gunship` archetype) is never refused by a full field and never counted, queued or built; it still takes a pad or launch space like any aircraft. A jet that is airborne keeps its slot while `keepsParkingSpaceWhenAirborne`; otherwise take-off releases it (`parked` is emitted when a jet reaches its spot).
- **R2 slot data (`calcPPInfo`).** For slot i: hangar start, parking spot (pushed `parkingOffset` along the slot's orientation), runway prep point, runway start and end, approach point `end + approachDist x (end - start)` (`approachDist` default 0.75) at `end.z + approachHeight`, take-off distance (runway length), orientation. World space = local rotated by the airfield's yaw plus its position.
- **R3 runway.** `reserveRunway(id, forLanding)`: granted when free or already held by `id`. A take-off that finds it held is queued (one deep) and refused; a second take-off and any landing are refused and never queued. The holder hands the runway to the queued aircraft with `transferRunwayReservationToNextInLineForTakeoff`.
- **R4 healing.** Every `HEAL_RATE_TICKS` (6) ticks each parked healee gains `healAmountPerSec / 5` (2 hp for 10 hp/s). The heal clock restarts when the list changes.
- **R5 production exit.** `reserveDoor(template)` picks the first free slot (or "none needed" for a pad aircraft) and holds it; `exitObject` places the unit at the hangar start (pad: the pad), then calls the jet controller's `exitedProduction`.
- **R6 death.** When the airfield dies every parked aircraft dies with it (a flying one keeps flying; one rolling for take-off or landing dies).

## Refill station (2050 only, config `refillStation: true`)

Written by the 2050 airfield data (Flight Deck, Airstrip); no Zero Hour content has the key, and every branch below is behind it (a Zero Hour airfield runs R1 to R6 as above).

- **Up to `capacity` aircraft, `slots.length` pads.** 2050 content sets `capacity` (10 on the Flight Deck and the Airstrip); a refill station without the key holds as many aircraft as it has pads, and Zero Hour airfields have no key. `hasAvailableSpaceFor` is true while fewer aircraft are assigned than the capacity and false (`noParking`) at it. `reserveDoor` gives a free pad when more are free than aircraft are in line; otherwise a launch space (an extra space past the pads, laid over the geometry of pad `i % pads`), so a finished aircraft always leaves. A launch aircraft taxis from its hangar start and takes off; with a rally point it flies there, and with none it joins the park queue and holds over the airfield until a pad frees.
- **A pad is not a home.** An aircraft gives up its pad or launch space when it takes off, whatever `keepsParkingSpaceWhenAirborne` says. Only an aircraft on a pad is healed, so at most `slots.length` are served at once.
- **The line.** `reserveSpace` for an aircraft with no pad joins the line and answers null unless enough pads are free for everyone ahead of it and itself. The line is ordered service first (repair or rearm: damage, or a weapon that reloads only at a base), then idle parking; each class is first asked first, ties by object id, so every machine serves the same order. A returning aircraft (`ai/jet` `returning`, `padWait`) flies to the deck, circles or hovers over it and asks again every tick; one that stops asking for 4 ticks leaves the line. An order takes an aircraft out of the line at once (`dropWaiter`); when it comes home it joins again at the back.
- **Making way.** When more aircraft need service than pads are free or being freed, the first parked aircraft with full ammo, full health and no order (`JetHook.canVacate`) takes off (`vacate`) and holds over the airfield. Idle parkers never make a fully served aircraft give up its pad: a serviced aircraft leaves only for a service waiter, so the pads do not churn.
- **Telemetry.** `parkingReport()` gives the info panel the assigned count, the capacity, pads in use and the waiting counts by class; null at a Zero Hour airfield (its panel is unchanged). A selected waiting aircraft gets `waitingStatus(id)`: service or park, its 1-based place in the line and the line's length, read from the saved line's own order (service first, then first-asked, then id). This is derived on each query, not saved a second time.
- **State (hashed, refill only, after the rally point).** The line (id, tick it first asked, tick it last asked, service or park) and the aircraft told to make way. The launch spaces are extra entries of the slot list. When the line is empty the hash is the old one, so only recordings in which an airfield holds a queue can move.

Tests: `packages/sim/tests/u2050/airfieldRefill.test.ts` (on the committed 2050 rules; fails on the code before the key) and `packages/sim/tests/u2050/airfieldTen.test.ts` (the 10-aircraft capacity, a capacity-less refill field defaulting to a non-four pad count, service before parking, the selected waiter's place in the line, making way, orders out of the line, rehoming with room, the mixed-queue checkpoint and the zero out-of-ammo damage of every 2050 jet).

## Deck (2050 only, config `deckHeight`, optional `approachDist`)

Written by the 2050 airfield data (Flight Deck, Airstrip) from `tools/content/airfield-decks.json` (the points are in the model's own units; the build multiplies them by the object's bound scale, so they sit on the drawn model; `art-scale.json` sets the scale). No Zero Hour content has either key: with no `deckHeight` nothing below changes.

- **Frame.** A model point (x, z) in the glTF frame (z toward the viewer, south on the map) is written into the config as the sim point (x, -z): the client draws a model at three.z = -sim.y, so without the sign every pad was drawn mirrored across the deck's length (2026-12-13: parked aircraft hung away from the Flight Deck). `tools/content/tests/airfieldDeckFrame.test.ts` pins the sign and that every pad holds a whole aircraft inside the model outline. A prep point must not lie just ahead of its pad along the pad's heading (an aircraft that comes in from the runway cannot turn back within a few units and stops short): the Airstrip's lie 4.5 model units ahead.
- **Deck plane.** `deckHeight` is the height of the deck above the airfield's own height. Every point of the geometry (pads, runways, helipad) is laid on that plane (`toWorld` adds it), so take-off nodes start on it and the landing approach, end and start lie above and on it.
- **Rest height.** An aircraft over the airfield's footprint (its box, turned by the yaw) and at or above the plane (less `DECK_CATCH`) rests on the plane instead of the terrain: `airfield/deck.ts` `restHeight`, called by the physics ground clamp (`move/physics.ts` `surfaceHeight`), the locomotor's final slide and the OCL "significantly above terrain" test. The airfield is the aircraft's `producer`. A destroyed or dying airfield has no deck, and aircraft parked on it are killed with it (R6, `deckUnder`). The client draws `pose.z`, so the picture follows.
- **When the deck goes.** An airfield removed from the world (a sale completing, a script: `onDestroy`) takes its deck with it: every aircraft of it that stands or rolls on the deck (at the plane or up to 0.5 above it) is put on the ground under it at once with its vertical speed cleared, and its physics is woken (`dropDeck`). From then on it is an ordinary grounded aircraft: it takes off from the ground and goes to another airfield as any aircraft whose airfield is lost does. An aircraft higher than that, climbing out, coming in to land or hovering, is flying and is left to the flight logic (a landing is aborted and flown again at another airfield). A destroyed airfield kills what stands or rolls on it (R6) and leaves the flying ones. A captured, unpowered or disabled airfield keeps its deck. A hovering Mantis or Bison is 100 above the ground, about 75 above the deck: it is not on the deck and keeps hovering when the deck goes.
- **Approach.** `approachDist` is how many runway lengths past the runway end the approach point lies: a short deck needs a long glide so the jet reaches the plane at the end of the runway, not above it.

Tests: `packages/sim/tests/u2050/airfieldDeckLoss.test.ts` (the deck removed, captured, destroyed or unpowered under an aircraft in every state, a line of waiting aircraft, a hovering Mantis and Bison) and `packages/sim/tests/u2050/airfieldDeck.test.ts` (a whole sortie of a Shade and a Flint, sampled every tick, on the committed 2050 rules and on the same airfields with the keys taken out).

## Interactions

Slots `parking` and `exit` of the airfield. `JetHook` (registry keyed by object) is the jet controller's side: `exitedProduction`, `takeoffOrLandingInProgress`, `parkingOffset`. Events: `parked`, `tookOff`, `landed` (emitted by `ai/jet`). Command availability reads `slots.parking.hasAvailableSpaceFor`.

## Vectors

`packages/sim/tests/vectors/parking-place.json` (typed from `ParkingPlaceBehavior.cpp`), read by `tests/airfield/parkingPlace.test.ts` (26 tests).

| Vector | Pins | Fails when |
|---|---|---|
| `info` (4) | R2 for slots 0 and 3, the parking offset, a quarter-turned airfield | the geometry or the rotation is wrong |
| `runwayQueue` (6 lines) | R3 | the queue depth or the hand-over is wrong |
| `heal` | R4 (+2 per 6 ticks: 0, 2, 8, 10, 20, 30 hp after 5, 6, 29, 30, 60, 90 ticks) | **mutation 17**: the heal amount is wrong |
| train refused `noParking` | R1 | **mutation 14**: capacity unchecked |
| `m6-b-raptor-sortie` (fifth `train`) | R1 end to end | **mutation 14** |

## Not covered

Real parking geometry from the models (WP-C importer): until then the fixture's literal geometry is used. Bone orientations. `parkInHangars`. Carrier decks.
