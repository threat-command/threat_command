# Component: `body.hive` (`docs/components/hive-body.md`)

**Owner:** WP-B · **Status:** partial (spawn-slave source arrives with WP-C's spawn modes) · **Phase:** normal
**Zero Hour module:** `HiveStructureBody` (`HiveStructureBody.cpp:69-137`) · **Plan:** section 5.8

## What it does

A structure body whose slaves take shots meant for the building. The Fire Base lists `SNIPER`: a sniper cannot kill the building, it has to kill the garrison first.

## Configuration

`propagateDamageTypesToSlavesWhenExisting` and `swallowDamageTypesIfSlavesNotExisting` (damage type lists), plus every `body.structure` field.

## State

None of its own: it is the `body.structure` body with `attemptDamage` replaced, so health, armour, damage states and the hash are unchanged.

## Behaviour

1. R1: damage whose type is propagated goes to the slave nearest the shooter instead of the building.
2. R2: with no slave left, the building takes it, unless the type is also swallowed (the damage is eaten).
3. R3: every other type, and a shot whose shooter is unknown, hits the building as for any structure body.
4. R4: slaves are the contained units (a garrison), or the units a component offering `closestSlave(pos)` keeps.

## Vectors

`tests/combat/hiveBody.test.ts`.

| Vector | Pins | Fails when |
|---|---|---|
| sniper vs Fire Base with a ranger inside | the ranger takes it, the building does not | propagation is removed |
| sniper vs empty Fire Base | the building takes it, or the swallow list eats it | the swallow rule is removed |

## Not covered

Spawned slaves (WP-C).
