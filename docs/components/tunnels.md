# Component: player tunnel network (`docs/components/tunnels.md`)

**Code:** `packages/sim/src/player/tunnels.ts` (REAL, phase 0) · **Zero Hour:** `TunnelTracker.cpp`, `TunnelContain` · **Tests:** `tests/player/tunnels.test.ts`

One shared contain list and one capacity per player, for all of the player's tunnels. `container.tunnel` (WP-B, `contain/tunnel.ts`) is a thin contain that delegates here.

- Capacity: `gameData.maxTunnelCapacity` (default 10), read at every enter, so a lowered value refuses new passengers and keeps those inside.
- `isValidContainerFor(obj, checkCapacity)`: aircraft never (EA 158); with capacity checked, `used < capacity`. A refused enter is `tunnelFull`.
- `onCreated` / `onDestroyed`: the last tunnel gone is a cave-in, everyone inside is destroyed with no death sequence and a `caveIn` event; with another tunnel left, passengers whose `containedBy` named the dead one are re-pointed to the first remaining tunnel.
- `heal(framesForFullHeal)`: a passenger gains `maxHealth / frames` per tick, and is set to full once inside for `frames` (EA `TimeForFullHeal`, 150 ticks in the stock data).
- Hash: nothing is written while there is no tunnel and no passenger; otherwise marker `0x7c`, player, tunnel ids, passenger ids with the entry tick.
- Snapshot v5 sends `tunnelMax | tunnelCount | ids`, the ids to the owner and omniscient viewers only.
