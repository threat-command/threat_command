# Component: `stealthDetector` (`docs/components/stealth-detector.md`)

**Owner:** WP-B · **Status:** ported · **Phase:** normal
**Zero Hour module:** `StealthDetectorUpdate` (`StealthDetectorUpdate.cpp:88-426`) · **Plan:** `docs/plans/milestone-6b.md` section 5.2

## What it does

Scans every `DetectionRate` for stealthed objects of its enemies and neutrals within `DetectionRange` (the object's vision range when 0) and marks each detected for one scan period plus one tick. The dozer's detector requires kind `mine`, which is how it finds mines.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `detectionRateMs` | ticks | scan period |
| `detectionRange` | distance | 0 = the object's vision range |
| `canDetectWhileGarrisoned`, `canDetectWhileContained` | bool | scanning from inside a building / another container |
| `extraRequiredKindOf`, `extraForbiddenKindOf` | kinds | narrow what it can find |
| `initiallyDisabled` | bool | off until `setEnabled(true)` (the Strategy Center's, enabled by Search and Destroy) |
| `triggeredBy` | string[] | 2050 (Seer Lenses): object upgrades that call `setEnabled(true)`; the detector then carries an upgrade module (`DetectorUpgrade`, saved). Empty for every Zero Hour detector, which then has none |
| `movingOnly` | bool | 2050 (FI-6b-7, the Hark's seismic detector): only objects that are moving can be found (the locomotion's `moving` condition, or a velocity above 3 per second); a still stealthed unit is not. Optional; absent for every Zero Hour detector, which then scans as before |

## State (hashed)

`enabled`, `started`, the scan phase.

## Behaviour

1. R1: the first update only picks the phase of the period (object id modulo the period; EA draws a random phase, which this port does not, so no logic-random draw moves).
2. R2: each scan marks stealthed objects of non-allies in range, honouring the kind filters (`extraRequiredKindOf` must all match one kind; `extraForbiddenKindOf` excludes).
3. R3: a building garrisoned by `stealthGarrison` riders is searched: its stealth occupants are marked (period + 2) unless they belong to the detector's ally.
4. R4: sleeps while under construction (wakes at completion), forever when sold or dead; skips while disabled.
5. R5: emits a `detected` event on the first mark.

## Interactions

`stealth` (marks via `markAsDetected`), `contain.garrison` (stealth riders), `battlePlan` (`setEnabled`).

## Vectors

`tests/vectors/stealth.json`, `tests/vision/stealthM6b.test.ts`, and the mines test MN9.

| Vector / test | Pins | Fails when |
|---|---|---|
| DT1 | a mark lasts the period plus one tick | the mark length changes |
| DT2 | not allies, not out of range | the relationship or range test is dropped |
| DT3 | the mine dozer finds a mine, not infantry | `extraRequiredKindOf` is broken (mutation 11) |
| DT4 | a disabled detector scans only after `setEnabled`; range 0 = vision range | the gate is removed |
| DT5 | a stealthed object is not a valid target until detected | the `chooseFor` rule is removed |

- **Seismic (2050).** With `movingOnly` the candidate filter is "stealthed and moving" in place of "stealthed or a garrison that holds stealth riders": a still unit and a garrisoned building are not found. Vector `u2050.units.kiln.hark-seismic` (`packages/sim/scenarios/u2050/units/kiln-6b7/`): a flying Shade within 500 is detected, a hovering Kite 250 away and a far Shade are not; dropping `movingOnly` fails the Kite's "stealthed" check. A Zero Hour detector with `movingOnly` written changes the Zero Hour results (mutation in `tools/content/tests/roughField.scenario.test.ts`).

## Not covered

Random start phase (deviation R1); the EVA lines.
