# Component: `death.ejectPilot`, `pilotFindVehicle` (`docs/components/pilots.md`)

**Owner:** WP-C · **Status:** partial (the AI-base walk is not ported) · **Phase:** normal
**Zero Hour modules:** `EjectPilotDie` (`EjectPilotDie.cpp:84-112`), `PilotFindVehicleUpdate` (`PilotFindVehicleUpdate.cpp:101-182`), `VeterancyCrateCollide` with `IsPilot` (already `crate.veterancy`) · **Plan:** `docs/plans/milestone-6b.md` 5.10

## What it does

A destroyed ground vehicle runs a creation list that makes its (usually veteran) pilot. The computer player's pilot looks for a friendly ground vehicle that would gain a level and walks into it; the pilot's `crate.veterancy` promotes it on the collision.

## Configuration

`DeathEjectPilotConfig` (die filter, `groundOcl`, `airOcl`), `PilotFindVehicleConfig` (`scanRate` ticks, `scanRange`, `minHealth` fraction). Live content: `restart`.

## Behaviour

- R1 *Eject.* On a die that passes the filter, the air list runs if the object is significantly above the ground (more than 9 x gravity), else the ground list, at the object's position with the killer as the target.
- R2 *Find* (computer players only; a human's pilot waits for orders): every `scanRate` ticks, if the AI is idle, the nearest live friendly `vehicle` within `scanRange` whose health is at least `minHealth` x max (EA's comparison as written), that the pilot's crate would raise (not at the top level, not airborne), is entered (`ai.enter`, source `ai`).

## Vectors

`tests/pilot/pilot.test.ts` (a pilot of the owner, inherited veterancy, the air case, the promotion, the skipped vehicles, the human pilot), scenario `m6b-c-pilot-eject`.

## Not covered

EA's "move to the AI base once" when nothing is found (needs the skirmish AI's base centre, WP-D).
