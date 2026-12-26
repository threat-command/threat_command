# Heal container (`docs/components/heal-contain.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** final
**Zero Hour module:** `HealContain` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Contain/HealContain.cpp:62-100 on OpenContain.cpp`) · **Plan:** `docs/plans/milestone-6.md` sections 4.1, 7.3

## What it does

A barracks is an OpenContain that heals the infantry inside over a fixed time and lets each out through its exit path at full health.

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

The `ContainCoreConfig` fields (capacity, allowed and forbidden kinds, relations, exit paths, door time) plus

| Field | Unit | Meaning |
|---|---|---|
| `timeForFullHealMs` -> `timeForFullHealTicks` | ticks | a rider regains its whole max health over this long (stock 2000 = 60 ticks) |

## State

The `OpenContain` state plus, in `heal` mode, the tick each rider went in (hashed after the base fields, only in this mode).

## Behaviour

- **HC1 (admission)** Unlike a transport it is not bound to the owner or to transport slots: any rider of an allowed kind and an allowed relation, while the list is below `containMax`.
- **HC2 (heal)** Each tick each rider is healed `maxHealth / frames` (`healing` damage from the container); when `tick - enteredAt >= frames` it is healed to full and leaves through the next exit path (`exitObjectViaDoor`).
- **HC3** A rider already at full health still waits the full time (EA).
- **HC4** Death, sale and evacuation are the OpenContain ones.

## Interactions

The slot is `obj.slots.contain` (`OpenContainSlot`), the same as a transport's; `autoFindHealing` and the `enter` command reach it through `ai.enter`.

## Vectors

Vector `healContain` (GEN-C-V4): rider at 60 of 120 is 80 after 10 ticks, 120 after 30, still inside at 59, out at 60. Tests `tests/contain/healContain.test.ts` HC1-HC5. Scenario `m6-c-barracks-heal`.

## Not covered

Per-rider exit door reservation (EA `reserveDoorForExit` always yields door 1 here).
