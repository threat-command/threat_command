# Component: `ghost` (`docs/components/ghost.md`)

**Owner:** 2050 FI-7 plan, slice R2 (`docs/plans/2050-fi7-powers.md` section 4, Fray level 1: Ghost Army) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures `ghost`, `parts/u2050.ts`)

## What it does

The Ghost Army power (`u2050.Power_GhostArmy`, host: the Hideout) makes ten `u2050.Ghost` vehicles at the target point, spread the way a Hailstorm's missiles are. A ghost:

- is a Fray vehicle to every viewer: its template is `vehicle.ghost` (wheels, the vehicle body, `ai.basic`), with no weapon and no collision (the `noCollisions` status is set at creation);
- is targeted like any vehicle: its template has no `unattackable` kind (solar.io: enemies must not be able to tell a ghost from a real unit), so defences and units fire at it. It has 150 hit points, but any hit at all, however small, makes it vanish (the next update after the damage kills it through the body, no blast, no wreck). The plan said ghosts cannot be targeted; that was dropped because an enemy that cannot shoot it can tell it is fake. A ghost still has no weapon;
- drives toward the nearest enemy structure (the search is the partition's, ascending id on ties) and re-checks that target every `scanTicks`;
- vanishes when an enemy object that is not a ghost comes within `scoutRadius` (centre to centre, 150), or when `lifetimeSeconds` (45) is up. Vanishing is a kill through the body (`killObject`), and the ghost has no death components, so it leaves no wreck.

## Config

`GhostConfig` (`packages/packs/src/simComponents2050.ts`): `lifetimeSeconds` 45, `scoutRadius` 150, `scanTicks` 6 (the values in `tools/content/archetypes/components.json`, key `ghost`). Every number is a placeholder until G retunes it.

## State and hashing

Saved and hashed: the tick the ghost is gone at, and the id of the structure it was last sent to (0 for none). Nothing draws from the logic RNG.

## Seen by the enemy

- **Enemy AI, threat picture** (`aiplayer/doctrine/threat.ts`): a ghost is unarmed, so the armed-units test would skip it. It is counted as a vehicle at `GHOST_VALUE` (400, a placeholder) instead, so the enemy answers ten ghosts as it would ten vehicles.
- **Client, 3D** (`apps/game/src/render/hologram.ts`, FI-7 slice E): the client finds a ghost by its template kind `ghost` (`GHOST_ARMY_KIND`), and the decoy rule applies. The owner and allies see the Fray hologram material. Everyone else sees the template's real unit art, so an enemy cannot tell a ghost from a real vehicle. This is a deviation from R2's first client cut, which hid an enemy's ghost (and so told the enemy which units were fake by leaving them out) and drew the owner's at 45% alpha. The minimap draws every visible ghost as a vehicle of its owner.
- **No wreck:** the ghost template gets no `wreckOnDeath` (`tools/content/build-rules.ts` skips the `ghost` kind), so a ghost that vanishes, however it goes, leaves no wreck and no scrap.
- **Snapshot:** no new bit. The object flags byte is full (bits 0 to 7 are all used), so the client reads the template kind instead. That is a deviation from the plan, which asked for a `ghost` bit.

## AI

`powers.ts` `decoyPoint`: while the AI has at least `MIN_ENGAGED` units out attacking (an attack-move, an attack on an object or on a position), it fires the Ghost Army at the point `DECOY_OFFSET` (600) beyond the middle of the enemy's structures, on the side away from the wave. Worth in the card choice: `POWER_WORTH.decoy` (600, a placeholder).

## Proof

- `packages/sim/scenarios/u2050/powers/fray/ghost-army.json`: ten ghosts at tick 50, seven at tick 60 (the three nearest the Sabre have gone by the scout rule; the ghosts stand on separate spots); none at tick 500; no weapon fires.
- `tools/content/tests/fi7-r2.scenario.test.ts`: the committed rules pass with `--replay`; the scout distance at 0 fails `ghosts removed`; the ghost made targetable fails `no shots` (the Sabre fires).
- `packages/sim/tests/aiplayer/ghostArmyAbilities.test.ts`: the AI fires on the far side of the base from its wave, and stays quiet with two units; ten ghosts add `10 x GHOST_VALUE` to the enemy's picture.
