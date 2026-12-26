# Component: `crushBlade` (`docs/components/crush-blade.md`)

**Owner:** 2050 faction identity plan task FI-6b-1 (`docs/plans/2050-faction-identity.md`, Kiln "Changed" items: the Anvil) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (the engine's crush is the infantry `squish` component; vehicles crushing structures is not ported). Only 2050 content configures it (`parts/u2050.ts`, behind `has('crushBlade')`), so a Zero Hour world registers no blade and keeps its hashes.

## What it does

Every `scanTicks` the object looks for structures of the listed `kinds` (the Anvil's: `defensiveWall`, which covers walls and tank traps, and `wreck`) that

- are not an ally's (`world.relationship` is not `allies`),
- have a crushable level (`crush.crushableLevel`) below the object's crusher level (`crush.crusherLevel`, 3 for the Anvil; walls and wrecks are 2), and
- lie ahead: the victim's centre is in front of the hull's centre, no more than `reach` (10) beyond the nose, and no farther across the hull than the hull's half-width plus the victim's bounding radius.

A wall dies of `crush` damage. A wreck is removed at once (`world.destroy`), so the scrap in it is never gathered. Candidates are taken in ascending id; a disabled object, one under construction and one with crusher level 0 crush nothing.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `reach` | world units | how far past the nose the blade reaches (10) |
| `scanTicks` | ticks | the time between scans (5) |
| `kinds` | kind names | the structure kinds it crushes (`defensiveWall`, `wreck`) |

## State

None: the scan is a stateless poll, like the wreck cover's. A checkpoint holds nothing for it (`--checkpoint-at` on `anvil-crush-wall.json` restores to the same hashes).

## Randomness

None. A blade with nothing in front changes nothing, so the logic RNG stream stays where it was (`tests/combat/crushBlade.test.ts`, "the logic RNG stream").

## What it does not do

The pathfinder is not changed: structures stay obstacles that a unit plans round, and an order across a wall still goes round it. The blade flattens what the Anvil drives up to, and what lies at the end of its path (a move order onto a wall, tank trap or wreck, which is where such a thing is met in play). Vehicle-on-vehicle crushing is not ported either.

## The AI

`crushBlade` is an `engine` row in `aiplayer/doctrine/mechanics.ts`: the sim crushes by itself and the AI decides nothing.

## Proof

`packages/sim/scenarios/u2050/kiln/anvil-crush-wall.json`, `anvil-crush-tank-trap.json` and `anvil-crush-wreck.json`; each fails when the Anvil has no blade, and the wall one also when the Anvil's crusher level is 2 (`tools/content/tests/kiln6b1.scenario.test.ts`). `packages/sim/tests/combat/crushBlade.test.ts` pins the gate, the RNG stream and what the blade leaves alone (a wall behind, to the side, out of reach, an ally's).

The scan is `crushAhead` (`crush/blade.ts`); the Ram's charge (`docs/components/ram-charge.md`) runs it over enemy ground vehicles.
