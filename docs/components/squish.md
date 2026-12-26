# Squish and crushing (`docs/components/squish.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `SquishCollide` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Collide/SquishCollide.cpp:67-135; Object.cpp:1100-1177 (`canCrushOrSquish`)`) · **Plan:** `docs/plans/milestone-6.md` sections 4.1, 7.3

## What it does

An infantry object with `squish` is run over by an enemy crusher. A crusher is any object whose template has a crusher level above 0. The same rule lets the pathfinder and the locomotion drive a crusher through an enemy it can crush or squish instead of waiting for it.

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

No config. The levels are on the template (`crush.crusherLevel`, `crush.crushableLevel`).

## State

None (`writeHash` writes nothing).

## Behaviour

- **S1** On the collide pass (the victim's `onCollide` with the overlapping object as `other`): the crusher's level must be above 0 and the crusher must not consider the victim an ally (the crusher's view counts); an unmanned crusher never squishes. (EA 97)
- **S2** The bodies touch: the victim counts as a circle of radius 1.0; a box crusher is its oriented rectangle, a round one a circle (`bodyTouches`). (104-110)
- **S3** The crusher moves toward the victim: `(victim - crusher) . velocity > 0`. A crusher without a physics slot does nothing. (112-122)
- **S4** Deal `crush` damage of 999999 with death type `crushed`, attributed to the crusher. (124-129)
- **S5 (crushable test)** `canCrushOrSquish(crusher, victim)` = crusher level > 0, not an ally, not unmanned, and (the victim has a `squish` module or crusher level > victim crushable level). The locomotion (`move/locomotion.ts`) does not hold a crusher back for such a victim and does not keep apart from it; the pathfinder's unit checks (`path/astar.ts`) treat it as passable.

## Interactions

Reads `template.crush`, the other object's `physics` slot; `World.relationship`, `World.damage`. The collide pass is `Partition.step` with the world's collide hook.

## Vectors

Tests `tests/crush/squish.test.ts` SQ1-SQ7, forced-contact SQ7 pins the level rule (mutation 23). Scenario `m6-c-crush`.

## Not covered

EA's hijacker / TNT-hunter exemption (the victim's goal object), the vehicle-on-vehicle crush (`PhysicsBehavior::checkForOverlapCollision`: front and back crush, half-damage), `AICrushesInfantry` (read by the AI player).
