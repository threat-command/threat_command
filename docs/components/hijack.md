# Component: `hijacker`, `infiltrate.hijack` (`docs/components/hijack.md`)

**Owner:** WP-C · **Status:** ported · **Code:** `infiltrate/hijack.ts`, `infiltrate/crate.ts`
**Zero Hour:** `ConvertToHijackedVehicleCrateCollide` (:68-262), `HijackerUpdate` (:68-160), `CrateCollide::isValidToExecute` · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.7 · **Tests:** `tests/infiltrate/hijack.test.ts`, `synthetic/gla-c-hijack`, `zh/gla-c-hijack`

## Rules (EA order)
1. R1 Validity (after the seam's relation, finished and unmanned checks): the base `CrateCollide` rules (not the neutral player's object; has an AI; kind masks `RequiredKindOf` / `ForbiddenKindOf`; alive; not above the ground; `ForbidOwnerPlayer`; `HumanOnly`; `PickupScience`; not a parachute), then: not `immuneToCapture`, not an aircraft, boat or drone, not already `hijacked`, an enemy, and a transport only when empty.
2. R2 Execution: `changeOwner(vehicle, hijacker.owner, 'hijack')`, status `hijacked`, the vehicle idles and cancels dozer tasks, the Hijacker's name goes to it, both take the higher veterancy, `hijacked {vehicle, by, from, to}`.
3. R3 A vehicle with no `death.ejectPilot` cannot give him back: the Hijacker is destroyed. Otherwise he is hidden (statuses `noCollisions`, `masked`, `unselectable`, out of the partition) and `hijacker.update` moves him with the vehicle each tick, sharing veterancy.
4. R4 When the vehicle is gone (destroyed or removed) he is put back where it was, statuses cleared, partition re-entered, AI idle; if it was airborne he is put in the `ParachuteName` object.

## State (hashed)
`hijacker`: vehicle id, riding flag, eject position, was-airborne.

## Deviations
The vehicle is not lent the Hijacker's vision and shroud range (no per-object range in the sim).
