# Component: `infiltrate.carBomb` (`docs/components/car-bomb.md`)

**Owner:** WP-C · **Status:** ported · **Code:** `infiltrate/carBomb.ts`
**Zero Hour:** `ConvertToCarBombCrateCollide` (:58-155) · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.7 · **Tests:** `tests/infiltrate/carBomb.test.ts`, `synthetic/gla-c-car-bomb`

## Rules
1. R1 Validity: the base crate rules, alive, not an aircraft or boat, not `isCarBomb`, the template has a weapon set that needs the flag `carBomb` and the object does not have the flag yet. The relation (neutral or allied) is the button's, checked by the seam.
2. R2 Execution: a booby trap on the vehicle goes off first (the conversion is cancelled if the vehicle or the Terrorist died); then flag `carBomb` on the weapon set, `changeOwner(vehicle, terrorist.owner, 'defect')`, the Terrorist's name goes to the car, status `isCarBomb`, the car takes the Terrorist's veterancy, `carBombMade`, the Terrorist is destroyed.

## Deviations
The car does not take the Terrorist's vision and shroud range.
