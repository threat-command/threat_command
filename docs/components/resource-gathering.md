# Component: Resource gathering (`services.resources`) (`docs/components/resource-gathering.md`)

**Owner:** WP-B · **Status:** ported · **Phase:** not a component (a world service: `supply/resources.ts`)
**Zero Hour module:** `ResourceGatheringManager` (`GeneralsMD/Code/GameEngine/Source/Common/RTS/ResourceGatheringManager.cpp:44-253`), `ActionManager::canTransferSuppliesAt` (`ActionManager.cpp:211-300`) · **Plan:** `docs/plans/milestone-5.md` sections 3.5, 6.7

## What it does

Knows the map's supply warehouses and each player's supply centers and tells a truck which one to use.

## Configuration

None of its own; the truck's `supplyWarehouseScanDistance`.

## State (hashed; nothing is written when it is empty, so worlds without supply hash as before)

The registered warehouse ids (global, one list: EA registers each with every player's manager) and each player's center ids, in registration order.

## Behaviour

- **R1** `addWarehouse` on creation (`onCreate.supplyWarehouse`), `addCenter(owner)` on build complete (`onCreate.supplyCenter`); removed on death; destroyed objects also drop out lazily when a search meets them.
- **R2** Usable (`canTransferSuppliesAt`): the destination is not dead, not sold, neither side under construction, the truck has a supply AI and is available; a warehouse must hold boxes and not be an enemy's; a center must belong to the truck's own player (not an ally) and the truck must carry boxes. Plus the dock's queue must have room (`isClearToApproach`).
- **R3** Cost = squared 3D distance between centers; an unusable dock is infinite.
- **R4** `bestWarehouse`: the truck's preferred dock if it is a usable warehouse; else the lowest cost among warehouses closer than the scan distance (squared; twice the distance for a computer player). `bestCenter`: the preferred dock if it is a usable center, else the lowest cost among the owner's centers (no distance limit).
- A non-truck asks and gets null.

## Interactions

Slots: `supplyTruck` (preferred dock, scan distance), `dock` (kind, boxes, queue). Used by the truck machine's wanting state.

## Vectors

`tests/supply/supply.test.ts` ("the resource manager"): nearest by squared 3D distance, skip empty / enemy / unfinished, preferred dock wins while usable, own centers only, dead centers drop out, non-trucks get null, the hash covers the lists.

| Test | Pins | Fails when |
|---|---|---|
| nearest | R3, R4 | the metric changes |
| skips | R2 | a clause is dropped |
| preferred dock | R4 | the override is lost |

## Not covered

Remaining-stock and threat weighting (EA's own TODO in `computeRelativeCost`), pathing cost, shroud.
