# Component: `infantryPass` (`docs/components/infantry-pass.md`)

**Owner:** 2050 Fray cuts (cards C3 star and C6) · **Status:** ported · **Phase:** initial · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour and every other world hash and path as before).

## What it does

The Tank Trap stops ground vehicles and lets infantry through (solar.io: "merge Barricade into a Tank Trap that stops vehicles and lets infantry through"). The pathfinder grid already has a cell kind that only some movers may enter: **rubble**, the cells of a destroyed building. A rubble cell is entered by a locomotor that lists the `rubble` surface and by no other ground locomotor (`cellSurfaces`, `path/grid.ts`); the ground zone and the rubble zone merge for a locomotor with both (`path/zones.ts`); and a mover standing on one is not pushed back (`move/locomotion.ts` tests the cell's surfaces against the mover's mask).

`infantryPass` sits on the Tank Trap and asks for its footprint cells to be rubble cells from the moment they are registered (`construction/footprints.ts` calls `rubbleObstacle` right after `addObstacle`, for an object that carries the component and for no other). Nothing else in the pathfinder knows about it.

- **Who walks through:** every 2050 object whose locomotor lists `rubble`. The three infantry locomotors (`legs`, `legsSlow`, `legsFast`, `tools/content/archetypes/locomotors.json`) do, and so does every infantry object: 25 of them in the four factions, of every side (the Tank Trap's owner's, an ally's and an enemy's).
- **Who is stopped:** every other ground mover, the owner's own included: wheels, treads, the Null Directive's Mandate, Herald, Assembler and Tote (machines that walk but are vehicles, on the wheeled and tracked locomotors). The Tinker's Defensive wreck walls are not touched and still block everyone. Vehicles cannot path into the cells, and a line of traps across a pass splits the ground zone for them: an order across it that has no way round is answered "unreachable" and ends where the unit stands; with a gap in the line, they path round its end.
- **Air, hop, blink, jump:** unchanged (they never used the ground cells).
- **Shots:** unchanged. The Tank Trap is still a `defensiveWall` of height 12 (`docs/components/wall-block.md`): an instant-hit shot from another player whose line crosses it ends on it, the owner's own shots pass, a lobbed shell passes over. Infantry standing in the line are not in the way of a shot any more or less than before.
- **Rubble from a destroyed building** is walkable by the same infantry now (as in the original game). No 2050 rule mentions the rubble state and a 2050 structure is removed when its health reaches 0, so nothing else in 2050 makes rubble cells; the Tank Trap is the only one.
- The cells are freed when the trap is destroyed or sold (`removeObject`), as for any structure.

## Data

`components.json` `infantryPass` (no config), the `infantryPass` ability of `abilities.json` (the manual line and the button tip), the archetype `structure.tankTrap` (the Argent and Kiln walls keep `structure.wall` and block everyone), the three infantry locomotors with `surfaces: ["ground", "rubble"]`.

## State

None, no random draw. The grid is derived from the objects (it is not hashed and is rebuilt on a load by the footprint sweep).

## Tests

`packages/sim/tests/u2050/infantryPass.test.ts` (infantry of three sides cross a line and stand in it unmoved; vehicles of three sides never cross, the owner's own included; round the end of a short line; the Null Directive's Mandate and Herald are stopped, its Mite and Stalker cross; a destroyed trap leaves a hole a vehicle uses; only infantry locomotors list rubble). Scenarios `u2050.units.fray.tank-trap-line` and `tank-trap-gap`, with their mutations in `tools/content/tests/frayTankTrap.scenario.test.ts`.
