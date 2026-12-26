# Component: `power.totalNetwork` (`docs/components/total-network.md`)

**Owner:** 2050 generals track, slice L5 · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, and the player field is hashed only while it is set, so Zero Hour hashes are unchanged).

## What it does

The Netrunner capstone (rank 5, solar.io 2026-12-12: "for 30 seconds every Argent unit on the map counts as linked"). It is a special power that exists in the rules; no card grants it yet.

- **The press** needs no target. It sets `PlayerState.totalNetworkUntil` of the caster to `seconds` (30) from now; a press while it runs keeps the later end (it cannot stack, and the 240 s recharge refuses a second press anyway).
- **While it runs** every weapon object of the caster carries the Mesh bonus condition `mesh` (+25 percent range) wherever it stands, whether or not a joined node reaches it, and the caster's drones fire as if a joined node reached them (`auraCovers`, the Conductor's `attackWithinAura` gate). Both go through `networkLinked` (`player/factors.ts`) in `combat/aura.ts`: the sweep sets the flag on every weapon object, and `auraCovers` answers yes. Units made during the power are linked too, at the next sweep of a Mesh node of the caster (every 5 ticks while one stands).
- **It ends** on the tick `world.tick` reaches `totalNetworkUntil`: the economy step clears the field and runs the sweep again, so the bonus and the drones' permission end on that tick, not at the next 5-tick sweep.
- **Gating.** `requiredScience` `u2050.Science_TotalNetwork` (a press without it is refused `noScience`); recharge 240 s (`notReady`), the timer shows publicly (`publicTimer`). A disabled host refuses and spends nothing.

## Configuration

| Component | Field | Unit | Meaning |
|---|---|---|---|
| `power.totalNetwork` | `specialPower` | power id | `u2050.Power_TotalNetwork` |
| `power.totalNetwork` | `seconds` | s | how long the link lasts, 30 |

Hosted on the Command Hub. Content: `tools/content/archetypes/abilities.json` (`totalNetwork`) and `components.json`; the faction line in `docs/skins/2050/argent.json`.

## State

One number on the player, `totalNetworkUntil`, saved with the players and hashed (tag 0x63) only while present, the same kind of timer as the Null Directive cards' `powerCards`. No random draw.

## Tests

- `packages/sim/tests/combat/totalNetwork.test.ts`: the caster is linked for exactly 900 ticks and the enemy never, `auraCovers` answers for a point far from every node, the field is gone at the end, and a second press is refused.
- `packages/sim/scenarios/u2050/generals/total-network.json`, run by `tools/content/tests/capstonePowers.scenario.test.ts`: a Longbow far from any node and 461 from a target fires from where it stands during the power and drives in to its 400 range before and after it; the Conductor's four drones fire only inside the 30 seconds. Fails without the power, with a timer that never ends (each named), and with the `networkLinked` seam stubbed out; a checkpoint before, during, one tick before the end and after restores to the same hashes.
