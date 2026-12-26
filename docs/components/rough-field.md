# Component: rough field (`ai.jet` config `roughField`) (`docs/components/rough-field.md`)

**Owner:** 2050 faction identity plan task FI-6b-7 (`docs/plans/2050-faction-identity.md`, Kiln "Flint") · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the jet controller change is behind config `roughField`, which no Zero Hour content writes)

## What it does

A Flint (fixed-wing jet) that is out of ammo and has no Airstrip slot within 1500 lands vertically at the nearest legal open spot within 200, toward its HQ, and reloads there at a quarter of the Airstrip's speed (4 times the time). It then rises and carries on. With an Airstrip slot within 1500 it goes home as before; with `roughField` absent (every other jet) it behaves as before, circling a dead airfield. It reuses `JetControl.landAt` (docs/components/perch.md).

## Configuration

| Component | Field | Unit | Meaning |
|---|---|---|---|
| `ai.jet` | `roughField` | bool | optional; only the literal `true` turns the rule on. Needs `fieldLanding` true as well (the Flint's ability `roughField` writes both). The distances (1500, 200) and the 4 times slowdown are module constants in `ai/jet/control.ts` |

## State

Jet controller, saved with the `ai.jet` component: `roughActive` and `roughBegun` (hashed only while a field landing is in progress or the aircraft stands on one, in the field-landing block, so every other aircraft hashes as before). The reload clock reuses `reloadTime` / `reloadDone`. While the Flint stands, the status `noAttack` is set (it neither fires its first rounds back nor drives off after a target) and cleared when it rises.

## Behaviour

1. **Trigger.** In the controller's update, an idle jet in the air (or one interrupted mid-guard) with `outOfReturnToBaseAmmo` asks `tryRoughField` before it goes home. Refused (it goes home) when `roughField` is off, when `canFieldLand` is false, when the nearest allied airfield that has room (`findAirfield`) is within 1500 (squared distance), or when no legal spot exists.
2. **Spot.** The search centre is the jet's position moved 100 toward its lowest-id own command centre (or its own position with none), radius 100, by `legalLandingSpot` (the ring search of the jet pack and Blink: a fixed start angle, no random draw). The spot is therefore within 200 of the jet and nearest to the HQ side.
3. **Landing.** `landAt` runs the vertical legs. A fixed-wing jet cannot hover, so the descent leg counts only its height, and on touchdown it is placed on the spot and stopped (the same magic placement as `orientUpdate`). It stands on layer `ground`.
4. **Reload.** Once down, the controller sets a clock of 4 times the Airstrip reload of the clip's empty share (`clipReloadTicks`, as `reloadEnter`) and fills the clip in proportion (`setClipPercentFull`). An order that comes in meanwhile is held (`hasPending`) and runs when the Flint is up.
5. **Take-off.** When every clip is full the controller starts the rise (vertical, judged on height only for a jet). `roughActive` and the fire hold end as the rise starts.
6. No random draw anywhere. Scans run in ascending id order; distances are compared squared; the only square root is the unit step toward the HQ (IEEE exact).

## Vectors and proofs

- `u2050.units.kiln.flint-rough-field`: no Airstrip. The Flint fires its four rockets, lands within 200 of where it ran dry on the HQ side, stands (altitude 0) while reloading, fires nothing in that time, rises and fires four more; the second order given mid-reload waits. Fails when the Flint's `ai.jet` loses `roughField` ("second sortie by tick 760": no shots in ticks 641 to 760).
- `u2050.units.kiln.flint-rough-field-airstrip`: the same sortie with an Airstrip 450 away: it lands there (a `landed` event, within 150 of the Airstrip) and takes the Airstrip's normal time, not the rough field.
- `packages/sim/tests/combat/roughField.test.ts`: the rule's edges, the reload time read off the controller (4 times `clipReloadTicks`), the held order, a checkpoint mid-landing and mid-reload, a save that drops `roughActive` refused at restore, the RNG stream.
- Zero Hour safety: `tools/content/tests/roughField.scenario.test.ts` writes `roughField` / `movingOnly` onto Zero Hour objects and requires a Zero Hour result to change.
