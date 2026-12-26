# Component: `ai.jet` in helicopter mode (`docs/components/heli.md`)

**Owner:** WP-A · **Status:** superseded for an aircraft that has a producer by `jet-ai.md` (runway jets, parking, return to base, pad flows are M6 WP-B); this page still describes a helicopter with no airfield, whose behaviour is unchanged · **Phase:** normal
**Zero Hour module:** `JetAIUpdate` (`GameLogic/Object/Update/AIUpdate/JetAIUpdate.cpp:1708`, `NeedsRunway No` builds `HeliAIStateMachine`) · **Plan:** `docs/plans/milestone-4.md` sections 3.6, 6.2 "Helicopter"

## What it does

The Comanche's brain. It is the ground AI (`docs/components/ai-states.md`) with three differences: moves are direct straight-line air
moves, the unit keeps a hover goal at its own position whenever it is not travelling, and it attacks while hovering. Altitude is not the AI's:
the locomotor's `zAxis` (`surfaceRelativeHeight` for the Comanche, preferred height 100) holds it.

## Configuration

Same as `ai.basic`. `needsRunway` is not read (every `ai.jet` is built in helicopter mode in M4).

## State

Same as `ai.basic`; hovering has no extra state (it is a locomotion goal).

## Behaviour

- **R1 Take-off.** On creation the object is placed on the `air` layer and the hover goal (`mode: 'direct'`, `arriveWithin: 1`, at its own x, y) is issued, which is what lifts it to preferred height.
- **R2 Moves.** `move` and `attackMove` use `mode: 'direct'`; no path request.
- **R3 Hover.** Whenever movement ends (arrival, `stop`, entering idle, an engagement reaching range) the goal is cleared and re-issued as a hover goal at the current position (`holdPosition`).
- **R4 Attack.** Same engagement as a ground unit: in range it stops moving and fires while hovering.
- **R5 Landing** only when ordered (M6 helipads): not implemented.

## Interactions

As `ai.basic`; the locomotor (WP-B) owns altitude, lift, banking and speed. `physics.isAirborne()` and `obj.layer = 'air'` mark it for targeting (a ground-only weapon cannot hit it).

## Vectors

`tests/ai/states.test.ts` (helicopter mode) uses a recording locomotion stand-in to assert the goal modes; `tests/ai/heliRidge.test.ts` runs a Comanche across a 120-high ridge and asserts altitude 100 +- 15 above the terrain throughout (the stand-in locomotor implements the two `zAxis` behaviours; WP-B's `heli-ridge.json` repeats it on the real locomotor at integration).

| Vector | Pins | Fails when |
|---|---|---|
| goals recorded for a move order are all `direct` | R2 | helicopters request ground paths |
| hover goal at own position after creation and while attacking | R1, R3, R4 | the AI forgets to hold altitude |
| altitude 100 over the ridge | locomotor Z behaviour end to end | the Z behaviour is absolute instead of surface-relative (mutation 14) |

## Not covered

Runway jets, parking places, return to base, rocket-pod/missile loadouts, countermeasures, slow death spiral (M6).
