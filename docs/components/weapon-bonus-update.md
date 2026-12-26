# Weapon bonus marker: `weaponBonus` (Frenzy)

**Owner:** WP-A · **Status:** ported · **Phase:** normal
**Zero Hour source:** `WeaponBonusUpdate.cpp`, `TempWeaponBonusHelper` · **Plan:** `docs/plans/milestone-6b.md` section 12.1
Code: `power/effects/weaponBonus.ts`; additive `weapons.doTempWeaponBonus(name, ticks)` in `combat/weaponSet.ts`.

## Rules
- W1 Every `bonusDelayTicks` the marker gives each object within `bonusRange` the `bonusConditionType` condition for `bonusDurationTicks`, when the object has `requiredAffectKindOf` kinds and none of `forbiddenAffectKindOf`, and is the caster's or an ally's (not an enemy or neutral); objects without a weapon component carry no bonus.
- W2 A temporary bonus of another type held before is cleared first; the same type is extended.

## Vectors
`tests/power/effectTables.test.ts` (6 who-rows), `tests/power/effects.test.ts`.

Live content: every config field is `restart` (the M7 registry whitelists only `body.*` component fields as live); the descriptor is in `packages/packs/src/simComponentsV4.ts`.
