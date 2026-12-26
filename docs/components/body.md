# Component: `body.active`, `body.structure`, `body.inactive`, `body.immortal`, `body.highlander`

**Owner:** WP-C · **Status:** ported (subdual and kill-pilot/garrison/status damage change no health) · **Phase:** normal
**Zero Hour module:** ActiveBody (`ActiveBody.cpp:345` attemptDamage, `:105` calcDamageState, `:1412` veterancy), InactiveBody, ImmortalBody, HighlanderBody, StructureBody · **Plan:** 6.2 Body
Code: `packages/sim/src/combat/body.ts`

## What it does
Holds health, picks the armour set, turns damage into health loss, tracks the damage state (pristine, damaged, reallyDamaged, rubble) and starts death at 0 health. Fills `obj.slots.body`.

## Configuration
| Field | Unit | Meaning |
|---|---|---|
| `maxHealth`, `initialHealth` | hit points | start values (native in gen.rules/0) |
| `armorSets[]` | `{conditions[], armor id or null}` | object-level armour sets; the first with no conditions is the default |
| `subdualDamageCap` | points | > 0 lets subdual damage accumulate (no disable effect in M4) |

Component configs are read in ruleset units (the content compiler passes them through); thresholds come from `GameData`.

## State (hashed, in order)
`health f64`, `maxHealth f64`, damage state `u8`, veterancy level `u8`, sorted armour flags (`u32` count + `str`s), subdual `f64`, dieCalled `bool`.

## Behaviour
- R1 Damage already-dead objects (health <= 0) is ignored.
- R2 Healing type: amount * armour coefficient is added, capped at max; dead objects are not healed.
- R3 Damage state: ratio = health / max; `> damagedThreshold (0.7)` pristine, `> reallyDamagedThreshold (0.35)` damaged, `> 0` reallyDamaged, else rubble (strict comparisons). The `damaged`, `reallyDamaged`, `rubble` model conditions follow it exclusively.
- R4 Damage: highlander caps non-unresistable damage at `health - 1`; amount = armour-adjusted; zero or negative does nothing; kill-pilot, kill-garrisoned, status and subdual types return without a health change.
- R5 Health falls; `lastDamage = {dealt: armour-adjusted amount, clipped: health actually lost}` (overkill = dealt - clipped); `damaged` event carries the clipped amount; `onDamage` runs when health fell; `onDamageState` on a state change.
- R6 At 0 health: the killer is scored (R7), then `world.kill` (die modules, `objectDied`).
- R7 Score the kill: killer owned by an enemy player, trainable, victim not under construction: `killer.experience.addScaled(victim.experienceValue())`.
- R8 Immortal: health never below 1, never dies. Inactive: health 0, ignores all but unresistable damage, which kills it once.
- R9 Veterancy: max *= bonus[new] / bonus[old]; health keeps its ratio; veteran/elite/hero armour flags replace each other and the armour set is re-picked (best match).

## Interactions
Slots: fills `body`; reads `experience`. Hooks: `onVeterancy`. Emits `damaged`, `objectDied` (via the world). Model conditions: `damaged`, `reallyDamaged`, `rubble`.

## Vectors
`tests/vectors/armor.json` (`damageStates`): health 100/71/70/35.5/35/1/0 of 100 gives pristine/pristine/damaged/damaged/reallyDamaged/reallyDamaged/rubble.
| Vector | Pins | Fails when |
|---|---|---|
| damageStates cases | R3 thresholds, strict comparison | `>` becomes `>=` or a threshold moves |
| body.test "armour scales damage" | R4 | armour not applied; mutation 10 applies it to unresistable |
| body.test veterancy | R9 | mutation E3 (health bonus dropped) |

## Not covered
Subdual disable effects, kill-pilot capture, kill-garrisoned, status damage, damage scalar (battle plans), damage FX, retaliation, particle systems.

## Milestone 5 additions

`BodySlot.setArmorSetCondition(name, on)` (the `playerUpgrade` armour set), `setMaxHealth(max, mode)` (`sameCurrent`, `preserveRatio`, `addCurrent`; EA `ActiveBody::setMaxHealth`) and `changeHealth(delta)` (EA `internalChangeHealth`:
clamped, damage state updated, no armour, no events, no death) are on the contract; `WeaponsSlot.setWeaponSetCondition` / `setBonusCondition` and `ExperienceSlot.scalar` likewise. `tests/combat/slotsM5.test.ts`.
