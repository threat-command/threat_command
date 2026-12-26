# Component: `coverShield`, the Phalanx's shield, and kind targets (the hammer and the drill)

**Owner:** Null Directive completion plan WP3 and WP4 (`docs/plans/null-directive-completion.md`) · **Phase:** normal · **Zero Hour module:** none (2050 only)
Code `packages/sim/src/combat/coverShield.ts` (the shield), `packages/sim/src/combat/kindTargets.ts` (kind targets); config `{ radius, arcDegrees }` (`simComponents2050.ts`). Seams: `dealWeaponDamage` (`combat/radiusDamage.ts`), `Weapons.chooseFor` (`combat/weaponSet.ts`) and `targeting.find` (`combat/targeting.ts`).

## The shield

A direct shot aimed at a friendly unit is taken by a Phalanx instead when all of these hold (radius 40, arc 90 degrees, the content's numbers in `tools/content/archetypes/components.json` `coverShield`):

- the friend is within `radius` of the Phalanx (centre to centre, 2D);
- the Phalanx stands nearer the shooter than the friend does;
- the shooter is inside the Phalanx's front arc: the angle between the Phalanx's facing and the line to the shooter is at most half of `arcDegrees` (compared by a dot product against the cosine of the half arc, from `math/dmath`);
- the Phalanx is finished, alive and online (no disabled flag: a tier-3 brown-out, a hack, a Blackout), and an ally of the friend; the shooter is an enemy of the friend.

The Phalanx then takes the hit through its own armour (`Armor_MachineShield`: the infantry row with small arms at 15 and sniper fire at 20, heavy from every side since the armour table has no facing; the arc only decides what it takes for others). Kill credit and experience go to the shooter as for any hit.

Not covered, so artillery and area weapons stay the answer to a shield line: any weapon with a primary or secondary radius, flame, poison and radiation damage, subdual, status and kill-pilot damage and healing; structures and aircraft as the covered friend. With several Phalanxes the one nearest the friend takes it, ties by object id. A Phalanx struck itself takes the shot (it covers itself only through its armour); a Phalanx also covers another Phalanx.

## Kind targets

A weapon's `targets` normally lists anti-masks (`ground`, `airborneVehicle`...). It may also list a victim **kind**, `structure`, `vehicle` or `machine`: the weapon then hits only a ground object of that kind. Weapon choice (`chooseFor`) skips it against anything else, so an order at the wrong target is refused (the unit stays where it is) and auto-acquisition and attack-move never pick one. The Auger's `augerDrill` lists `["structure"]` (a drill that hurts buildings and nothing else, Q3 of the plan); the Phalanx's `phalanxHammer` lists `["vehicle"]` (armour-piercing, so it does not chase infantry it barely hurts). The Fray Mire's second weapon, `corrosiveMachines` (card B4), lists `["structure", "vehicle", "machine"]`: 4.4 unresistable damage every 12 ticks at range 60, so the spray reaches a machine (Null Directive machine infantry, a drone, a machine vehicle), a vehicle or a building through any armour and never an aircraft in the air. Its first weapon, the poison spray, is unchanged and still takes the infantry: weapon choice skips it against a machine, whose armour takes no poison. A kind-target weapon cannot fire at a ground position either.

Acquisition looks from the edge of the victim: `targeting.find` for a unit with a kind-target weapon searches `KIND_ACQUIRE_REACH` (100) farther and keeps a candidate whose bounding circle is within the weapon's range, because a structure's middle is farther than a 20-unit weapon reaches while its wall is not. A unit with no kind-target weapon searches exactly as before.

To change the Auger to hit units too, or the Phalanx's hammer to hit infantry: edit the weapon's `targets` in `tools/content/archetypes/weapons.json` (`["structure"]` to `["structure", "ground"]` hits both) and `npm run content -- build`.

## Gates

The factory is registered by `parts/u2050.ts` only when some template configures `coverShield`; `dealWeaponDamage` asks the shield only in a world where a component has marked itself (`coverShieldActive`, set in `onCreate`, which a checkpoint load runs again on every rebuilt object). The kind-target code is inert for any weapon whose `targets` names no kind: Zero Hour's anti-mask table (`WEAPON_ANTI`) has no such name. The component has no state, so it adds nothing to the state hash; a Phalanx object has one more component in its hash than before.

## Proof

- `packages/sim/tests/combat/coverShield.test.ts`: the shield (front, flank, radius, friend in front of the Phalanx, area and flame, dead and disabled, nearest and tie, neutral shooter), the gates (factory, world flag, a world with no Phalanx), and the kind targets (choice, refusal, an attack order refused, an order at a structure).
- Scenarios `u2050/abilities/phalanx-shield` (10 shots of 7: the covered Stalker loses nothing, the uncovered one 70, the Phalanx 10.5) and `u2050/abilities/auger-drill` (36 a second against a Fabricator, the units beside it untouched, the Auger refusing a unit order, the hammer refusing infantry and killing a Tote), with six mutations of the real rules in `tools/content/tests/phalanxAuger.scenario.test.ts`.
