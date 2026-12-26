# Component: `container.riderChange` (`docs/components/rider-change.md`)

**Code:** `packages/sim/src/contain/riderChange.ts` (extends `OpenContain`) · **Zero Hour:** `RiderChangeContain.cpp` (495 LOC) · **Tests:** `tests/contain/riderChange.test.ts`, `scenarios/synthetic/gla-b-combat-bike.json`
**Owner:** WP-B · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.10

The Combat Bike: a transport with one slot (`Slots 1`) whose rider decides what the bike is.

## Config (`ContainRiderChangeConfig`)
The transport keys, `riders` (up to eight `RiderRow`: `template`, `modelCondition` `RIDERn`, `weaponSetFlag` `WEAPON_RIDERn`, `status` `STATUS_RIDERn`, `commandSet`, `locomotorSet` normal or sluggish), `scuttleDelayMs` (1,500 ms = 45 ticks), `scuttleStatus` (the model condition the scuttle sets, stock `toppled`), `initialPayload`.

## Rules (EA order)
1. **Valid rider** (`isValidContainerFor`, :161): the base transport verdict WITHOUT the capacity check ("our rider will kick the other rider out"), the template equivalent (`isEquivalentTo`, so build variations count) to a row, and the bike not scuttled.
2. **New rider** (`onContaining`, :190): the old rider is evacuated at once (it stands beside the bike, alive, and the bike does NOT scuttle: `m_containing`); the row is applied: model condition, weapon-set flag, status, command set (a null command set restores the template's), locomotor set; the rider's veterancy moves to the bike and the rider starts again at regular. `riderChanged {rider}`.
3. **Rider leaves with no replacement** (`onRemoving`, :269): the row is cleared, the veterancy moves back, and the bike is scuttled: `unselectable`, the scuttle model condition, `immobile` if it is standing. `riderChanged {rider: null}`. A bike that is dying destroys the rider instead (no death sequence).
4. **Scuttle** (`update`, :362): `ScuttleDelay` after it began, the bike is killed `unresistable` / `toppled` (it sinks, nothing explodes). The scuttle tick is kept as -1 for "not scuttled" (EA's 0 cannot tell a scuttle at frame 0).
5. `isExitBusy` is false; `InitialPayload` makes the first rider at build complete (the base container).
6. `KILL_PILOT` on a bike: `docs/components/kill-pilot.md`.

## Not ported
`StealthUpdate::markAsDetected` on a rider change; the selection hand-over (client).

## Vectors
| Vector | Test |
|---|---|
| starts with a Rebel: `rider2`, `weaponRider2`, `STATUS_RIDER2`, its command set | `riderChange.test.ts`; `gla-b-combat-bike` |
| Kell replaces the Rebel: `weaponRider3` on, `weaponRider2` off (mutation 12), the Rebel alive, the bike not scuttled | `riderChange.test.ts`; `gla-b-combat-bike` |
| the Terrorist selects `sluggish`, a Rebel `normal`; sluggish covers 0.5 a tick | `riderChange.test.ts`; `gla-b-combat-bike` |
| unlisted, enemy and scuttled riders refused | `riderChange.test.ts` |
| an emptied bike is dead 45 ticks after its rider left | `riderChange.test.ts`; `gla-b-combat-bike` |
| a dying bike destroys its rider | `riderChange.test.ts` |
