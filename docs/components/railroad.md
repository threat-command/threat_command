# Component: `ai.railroad` (`docs/components/railroad.md`)

**Owner:** Milestone 3b · **Status:** partial (no velocity impulse on a victim, no sounds or crash object, no pathfinding wall for a stopped train; see "Deviations") · **Phase:** normal
**Zero Hour module:** `RailroadBehavior` (`GameLogic/Object/Update/AIUpdate/RailroadGuideAIUpdate.cpp`: `loadTrackData` 504, `update` 676, `onCollide` 217, `createCarriages` 945, `hitchNewCarriagebyTemplate` 1037, `getPulled` 1172, `updatePositionTrackDistance` 1257, `FindPosByPathDistance` 1379) · **Plan:** the Milestone 3b brief

## What it does

A train runs on a track made of the map's waypoints. The locomotive follows a moving point (the *conductor*) one car length behind it, each carriage follows the one in front, and anything in the way is shoved, crushed or killed. The five stock train objects use it: Alpine Assault's `TrainEngineAlpine` is a real locomotive with 12 carriages; the cars placed on Winding River have no locomotive and stay where they are.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `isLocomotive` | bool | the object finds the track and creates the carriages |
| `carriages` | template ids | the cars the locomotive creates, in order (`CarriageTemplateName`) |
| `speedMax`, `acceleration`, `braking`, `friction` | units per tick, factors | conductor speed limit and the factors applied per tick |
| `waitAtStationMs` | ticks in the sim | the stop at a station |
| `killSpeedMin`, `runningGarrisonSpeedMax` | units per tick | at or above the first the locomotive kills what it hits; below the second a stopped or coasting train lets boarders pass |
| `pathPrefixName`, `crashObject` | | read by the importer, not used by the sim |

## Behaviour

- **R1 Track** (`loadTrack`): the anchor is the waypoint nearest to the locomotive; the track is the anchor and then the first link of each waypoint, until a waypoint has none (a line) or the chain returns to the anchor (a loop). A waypoint name ending `Tunnel` keeps the train at its own height, `Station` stops it, `Disembark` stops it and empties it, `PingPong` stops it and reverses it. EA reads `PingPong` and `Disembark` from the waypoint a segment starts at and `Tunnel` and `Station` from the one it ends at, and so does the port.
- **R2 Conductor:** `accelerate` (`s = (s + 0.02 direction) * acceleration`, limited to `speedMax`), `coast` (`s *= friction`), `applyBrakes` (`s *= braking`, stop below 0.1 and wait `waitAtStation`, then start again at `0.05 direction`), `waitAtStation`. The conductor's track distance grows by `s` each tick and wraps on a loop.
- **R3 Cars:** a car's track distance is its puller's minus twice its own radius. It sits at its track position plus its radius along the line to the puller's hitch point and faces that point; its height is the ground's unless the track point is a tunnel. Until the conductor has run far enough a car has a negative distance and waits in the wings at the map origin (EA hides it; the client does not yet).
- **R4 Carriages:** the locomotive makes the first car (an unhitched allied railroad object within twice its radius behind it, else a new object of the first listed template) and each car makes the next, one template per car down the list.
- **R5 Lead:** a car that is not pulled for more than 2 ticks becomes the lead of the cars behind it and coasts to a stop on friction.
- **R6 Collisions** (`onCollide`, only a train that is on the track): a locomotive that meets the end car of another train kills it; a lead carriage that does so dies with it. A faction structure (`fsPower`, `fsFactory`, `fsBaseDefense`, `fsTechnology`, `rebuildHole`) is destroyed; other structures are left alone. Any other object with a body is shoved a quarter of the overlap away (not infantry); a locomotive at or above `killSpeedMin` kills it, below that it takes `speed * 10` crush damage; debris is run over; passengers and boarders pass while the train is stopped at a station or coasting slowly.
- **R7 End of a line:** a car that runs off the end of a line is destroyed.

## State and hash

`conductor`, `waitingInWings`, `endOfLine`, `isLeadCarriage`, trailer id, unpulled counter, wait timer, the car's and the conductor's track distance, speed and direction, position and yaw: written in that order by `writeHash`.

## Deviations (reasoned)

1. A train never collides with its own cars: EA's geometry lets a car overlap the locomotive (twice a car's radius is less than the two half lengths) and the locomotive's rule would kill its own first car.
2. The velocity impulse, yaw rate and bounce a hit gives a victim, the sounds, the crash object and the FX are not ported. The shove, the kill and the crush damage are.
3. A stopped train is not a pathfinding wall (`makeAWallOutOfThisTrain`).
4. Passengers leave at a `Disembark` waypoint through the container's `evacuate`.

Tests: `packages/sim/tests/train/railroad.test.ts` (arithmetic on a fixture track), the zh scenario `m3b-alpine-train` (the real locomotive, its 12 cars and a victim on the rails).
