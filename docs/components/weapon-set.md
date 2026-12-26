# Weapon set, slot choice and the attack step (`weapons` component)

**Owner:** WP-C · **Status:** partial (preferred-against kinds, weapon locks not ported) · **Phase:** normal
**Zero Hour source:** `WeaponSet.cpp` updateWeaponSet 299, chooseBestWeaponForTarget 788, getVictimAntiMask 371; SparseMatchFinder.h:123 · **Plan:** 6.2
Code: `combat/weaponSet.ts`, `combat/match.ts`, `combat/attack.ts`, `combat/templates.ts`

## What it does
Owns an object's weapons for its current weapon set, chooses which slot can hit a target, and exposes the fire/range/ready calls the AI needs. The component type `weapons` is synthesised by `withCombatComponents` from the object's `weaponSets[]`.

## Configuration
`sets[] {conditions[], weapons[{slot, ref}], shareReloadTime}`, `barrels {slot: n}` (barrels per slot, default 1).

## Behaviour
- S1 Set choice (best match): most conditions in common wins, ties to the set missing the fewest conditions, then the earlier set; the empty set is the default. Conditions come from `setWeaponSetCondition` and from veterancy (`veteran`, `elite`, `hero`).
- S2 A changed choice rebuilds the weapons with full clips; an unchanged choice leaves them (a fired weapon keeps reloading).
- S3 Anti-mask of a victim: smallMissile, ballisticMissile, projectile, mine (+ground), airborne vehicle/infantry/parachute, else ground. A weapon must list one of them in `targets`.
- S4 `chooseFor(object)`: slots tertiary to primary; skip empty (no auto-reload), wrong anti-mask, and zero damage after the victim's armour (unless unresistable); among READY weapons the most damage wins, primary on ties; if none is ready, the strongest unready one. `chooseFor(position)`: primary when it can hit the ground.
- S5 `shareReloadTime`: firing a slot copies its fire gate to the others.
- S6 `attackStep(obj, target, targetPos)`: choose, aim (turret that controls the slot, else `locomotion.faceTowards`; a body without locomotion counts as aligned), `outOfRange`, `notAligned`, wait for ready, pre-attack, fire. Result: `fired | noWeapon | outOfRange | notAligned | preAttack | notReady`.

## Interactions
Slots read: `body` (armour estimate), `turrets`, `locomotion`, `experience`. Hooks: `onVeterancy` (sets `veteran/elite/hero` set and bonus flags).

## Vectors
`weaponSet.test.ts` cases (hand-typed set/slot expectations); `match` cases: `[[], [veteran], [veteran, playerUpgrade]]` with `{veteran, playerUpgrade}` picks index 2, with `{veteran}` picks 1.
| Vector | Pins | Fails when |
|---|---|---|
| bestMatch tie | S1 | extraneous-bit tie-break removed |
| "ready beats stronger reloading" | S4 | readiness ignored |
| anti-air masks | S3 | mask check removed |

## Not covered
`PreferredAgainst`, weapon locks, command-source masks, `AutoChoose`, passengers firing, spawned slaves.
