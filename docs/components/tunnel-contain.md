# Component: `container.tunnel` (`docs/components/tunnel-contain.md`)

**Code:** `packages/sim/src/contain/tunnel.ts` · **Zero Hour:** `TunnelContain.cpp` (552 LOC), `TunnelTracker.cpp` (412) · **Tests:** `tests/contain/tunnel.test.ts`, `scenarios/synthetic/gla-b-tunnel*.json`
**Owner:** WP-B · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.4 · **Network:** `docs/components/tunnels.md` (`player/tunnels.ts`, phase 0)

A contain that holds nothing itself: its list, capacity and cave-in are the owner's `PlayerTunnels`. Registered for gen.rules/5 content only (`isV5Content`).

## Config (`ContainTunnelConfig`)
The `ContainCoreConfig` keys (exit delay, exit paths, door time, exit bone) and `timeForFullHealMs` (EA `TimeForFullHeal`, stock 5,000 ms = 150 ticks). `containMax` is not read: the capacity is `gameData.maxTunnelCapacity` (a live field, read at the next enter).

## Rules (EA order)
1. **Valid rider** (`TunnelContain::isValidContainerFor` -> `TunnelTracker::isValidContainerFor`, TunnelTracker.cpp:158): not an aircraft; with the capacity checked, room in the SHARED list. No kind or slot test ("Dustin wants ALL units to be able to use tunnels"). The sim also refuses an enemy of the owner and an object already contained.
2. **Enter** at any tunnel: the rider leaves the partition, is held, and `containedBy` is the tunnel it went into; the arrival wakes every tunnel of the network. An enter order at a full network is rejected `tunnelFull` (`commands/handlers.ts`).
3. **Exit** at the tunnel ordered: `exit {objects:[tunnel], passenger}` and `evacuate` (the whole network, one exit delay apart) put riders out at THAT tunnel's exit path (`OpenContain::exitObjectViaDoor`). `OpenContainSlot.holds` is "in the network's list"; the `exit` behaviour and the `exit` command ask it instead of `containedBy`.
4. **Heal**: every tunnel's update calls `healObjects(TimeForFullHeal)` (TunnelContain.cpp:482). A rider gains `maxHealth / frames` a tick, and is set to full once it has been inside `frames` ticks. With N tunnels standing the sliver is applied N times a tick (EA does the same; the phase 0 text said "once per update of the network").
5. **Register** when the building completes (EA `onObjectCreated`, so the Sneak Attack's tunnel, which skips construction, joins too); **unregister** on death, on sale and on capture (`onOwnerChanged`: old network `onDestroyed`, new network `onCreated`).
6. **Sale** (`onSelling`): the LAST tunnel puts everyone out at once first, so the unregistering is no cave-in; one of several moves nobody.
7. **Death**: the last tunnel is the tracker's cave-in; another tunnel left re-points the riders that entered the dead one.

## Not ported
Stealth riders are not exposed on exit (`exposeStealthUnits`); the tracker's nemesis (a tunnel defender's target memory, 4 s); a tunnel removed by `World.destroy` with neither death nor sale is not noticed (no stock path does that).

## Vectors (read by tests)
| Vector | Test |
|---|---|
| 10 units fill two tunnels, the 11th refused at either; `used`/`capacity` are the network's | `tunnel.test.ts` "the shared list"; scenario `gla-b-tunnel` |
| an enter order at a full network: one `commandRejected tunnelFull` | `tunnel.test.ts`; `gla-b-tunnel` |
| `exit` at the other tunnel: out within 25 of (460,100) | `tunnel.test.ts`; `gla-b-tunnel` |
| 1 HP of 100: 67.67 after 100 ticks inside, full by 150 | `tunnel.test.ts` "healing"; `gla-b-tunnel-heal` |
| two tunnels heal at twice the rate: full at 75 | `tunnel.test.ts` |
| inside 150 ticks or more: set to full whatever it lost | `tunnel.test.ts` |
| kill one of two: riders stay; kill the last: one `caveIn` | `tunnel.test.ts`; `gla-b-tunnel` |
| sell the last tunnel: nobody dies; a captured tunnel changes network | `tunnel.test.ts` |
