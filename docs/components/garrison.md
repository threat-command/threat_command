# Component: `container.garrison` (`docs/components/garrison.md`)

**Owner:** WP-B · **Status:** ported (station bones, muzzle-flash objects and `MobileGarrison` movement not ported) · **Phase:** normal
**Zero Hour module:** `GarrisonContain` (`GarrisonContain.cpp`) on `OpenContain` · **Plan:** section 5.3

## What it does

A building that infantry walk into and fire out of: the Fire Base, the civilian buildings of the stock maps (1,777 placements on 61 of 64 maps), the Oil Refinery. Works for human commands now; the AI's use of it is wired by WP-D.

## Configuration

The contain core fields (`containMax`, `allowInsideKindOf`, `forbidInsideKindOf`, `allowAlliesInside/EnemiesInside/NeutralInside`, `damagePercentToUnits`, `burnedDeathToUnits`, `exitDelayMs`, `passengersAllowedToFire`, ...) plus `immuneToClearBuildingAttacks`, `isEnclosingContainer`, `mobileGarrison`, `initialRoster`, `healObjects`, `timeForFullHealMs`, and `firePoints {pristine, damaged, reallyDamaged}` (the FIREPOINT bones, from the model in a real import).

## State (hashed)

Occupant list in order, entry ticks, occupant per fire point, wanted-point map, original owner, the hide-from-non-allies flag, exit-not-busy tick, occupant positions.

## Behaviour

1. R1 admission: the rider's kind is allowed and not forbidden; its relationship to the building is allowed; the building has health and is not really damaged (unless `garrisonableUntilDestroyed`); the rider is not `noGarrison`; there is room (G1, G2, G3).
2. R2 ownership: while anyone is inside the building belongs to the first occupant's player (`World.changeOwner`); the original owner returns when the last leaves (G4). A building holding only undetected `stealthGarrison` units shows its original owner to non-allies (`apparentOwnerFor`).
3. R3 fire points: an enclosing garrison puts each occupant with a target on the free fire point nearest the target, back to the centre when it stops or the target is out of range from the point, and shuffles it to a nearer free point as the target moves (G6). A non-enclosing garrison keeps the n-th occupant on the n-th pristine point (G6b).
4. R4 occupants are held, may fire unless the building is subdued, get the `garrisoned` weapon bonus (G7) and heal `maxHealth / timeForFullHeal` a tick when `healObjects` (G11).
5. R5 leaving: evacuate and `exit` one by one; a sold building empties at once (G9); a dead one applies `damagePercentToUnits` and empties (G8); falling to really damaged empties it unless `garrisonableUntilDestroyed` (G10). An evacuee stands between the bounding circle and 1.8 times it (G5).
6. R6 `DAMAGE_KILL_GARRISONED` kills `floor(amount)` occupants unless `immuneToClearBuildingAttacks` (G12); weapons do not pick an empty building as a Microwave target (G13).

## Interactions

Slot `obj.slots.garrison`; `changeOwner`; `body.hive` slaves; `stealthDetector` (stealth riders); statuses and the `garrisoned` bonus.

## Vectors

`tests/vectors/garrison.json`, `tests/contain/garrison.test.ts` (G1..G13).

| Vector | Pins | Fails when |
|---|---|---|
| bunker | stations, ContainMax 3 | admission over `containMax` (mutation 13, G1) |
| hut | 150-tick heal, evacuation ring 35.36..63.64 | the ring or heal time changes |
| microwave | 150 ticks clears a hut; the Fire Base keeps its occupants | `immuneToClearBuildingAttacks` is ignored (mutation 14, G12) |

## Not covered

STATION bones (the n-th occupant stands on the n-th pristine point); `MobileGarrison`; turret recentring; the plan text "a garrisoned collapsing building kills its occupants" conflicts with EA's default `DamagePercentToUnits` 0, and EA is followed (civilian CV2).

**2050 Fray (FI-6c-2):** an occupant with `garrisonSurvive` (docs/components/garrison-survive.md) is skipped by the `onDie` damage and, with its owner's Hard Cover upgrade, by `killOccupants` and the projectile hit-kill.
