# Component: kill pilot and the infantry re-crew (`docs/components/kill-pilot.md`)

**Code:** `packages/sim/src/pilot/killPilot.ts` (called from `combat/body.ts` and `contain/enter.ts`) · **Zero Hour:** `ActiveBody.cpp:389-443`, `PhysicsUpdate.cpp:1206-1227`, `ActionManager.cpp:577` · **Tests:** `tests/pilot/killPilot.test.ts`, `scenarios/synthetic/gla-b-kell-snipe.json`
**Owner:** WP-B · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.12 · Not a component type

Behind gen.rules/5 content (`pilotRulesOn` = `isV5Content`, cached per compiled content): the stock rules keep a kill-pilot hit a no-op and an unmanned vehicle no target for infantry, so no recorded hash moves before integration (decision G-D4; Neutron-shelled USA and China vehicles become capturable then).

## `killPilot(world, victim, info)` (damage type `killPilot`; no health change)
1. Only on a `vehicle`.
2. A rider-change container (the Combat Bike): **moving** (locomotion moving or waiting for a path) - the sniper scores the kill and the bike is killed; **standing** - the bike is evacuated at once (`evacuateInstantly`, which scuttles it), the sniper scores the rider and the rider is killed.
3. Any other vehicle: `DISABLED_UNMANNED`; the AI goes idle; its passengers are put out at once (`TransportContain::onCapture`: a sniped vehicle ejects everyone); it becomes **neutral** (`changeOwner(…, 0, 'sniped')`); `vehicleSniped {vehicle, by}`. A vehicle that is already unmanned is left alone.

## `recrew` (the `enter` order, `contain/enter.ts`)
- `recrewVerdict(world, actor, target)`: null when `actor` is infantry without `rejectUnmanned`, `target` is unmanned and both are alive; `notUnmanned` for a vehicle that still has its pilot; `invalidTarget` otherwise (and on every world that is not v5). The `enter` handler accepts the order through `canEnterNonContainer`; the AI's `teamCaptureNearestUnownedFactionUnit` issues the same order.
- On contact: the vehicle is no longer unmanned, gets the `captured` status, `changeOwner(vehicle, infantry.owner, 'recrew')`, takes the infantry's script name, `recrewed {vehicle, by, owner}`, and the infantry is destroyed. A vehicle is a moving obstacle the unit pushes against, so contact is judged by distance (the `enter` behaviour's close-enough rule) without waiting for the unit to stop.

## Not ported
The dead-man's car bomb (`Object.cpp:2169`: a car bomb whose driver is sniped detonates) is the infiltrate package's; deselecting the sniped vehicle is the client's.

## Vectors
| Vector | Test |
|---|---|
| sniped: unmanned, idle, neutral, health 400, `vehicleSniped` (mutation 16) | `killPilot.test.ts`; `gla-b-kell-snipe` |
| infantry and structures unaffected; a sniped bus empties | `killPilot.test.ts` |
| standing bike: rider dead, bike scuttled; moving bike dies | `killPilot.test.ts`; `gla-b-kell-snipe` (moving bike) |
| a Rebel enters: owner, `captured`, `recrewed`, Rebel gone (mutation 14) | `killPilot.test.ts`; `gla-b-kell-snipe` |
| a neutron-emptied vehicle (unmanned, old owner) is taken too | `killPilot.test.ts` |
| manned vehicle, structure, `rejectUnmanned` infantry refused; stock content refused | `killPilot.test.ts` |
