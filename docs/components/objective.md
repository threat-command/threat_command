# Component: `objective` (`docs/components/objective.md`)

**Owner:** objectives track (slice O1) · **Status:** ported (factory role: slice O3) · **Phase:** normal
**Zero Hour module:** none. 2050 only; no Zero Hour pack carries it · **Plan:** `docs/plans/2050-objectives-build.md` section 2

## What it does

Marks a structure as a capturable map objective (the cannon, the drone tower, the war factory, the solar tower). While nobody holds it (player 0) it can fire on the units and structures of **every** player,
and once a player holds it, it can fire on everyone **except** the holder's side. It also switches the structure's weapon set when it is captured. Capture itself is not here: it is the capture
commands (slice O2) and `World.changeOwner`; `autoDeposit`, `autoHeal` and `techBuilding` follow the owner by themselves.

## Configuration

| Field | Meaning |
|---|---|
| `role` | `cannon`, `droneTower`, `factory` or `solar`. Names the objective for `objectiveHolders` and picks the role behaviour (only the factory has one). |
| `hostileWhileUnheld` | While player 0 owns it: auto-target every player's objects (not only enemies'). |
| `hostileWhenHeld` | Optional, default `enemies`. While a player holds it: `enemies` fires on the holder's enemies only; `nonAllies` fires on every player that is not the holder or an ally of the holder (a player neutral to the holder is hit). |
| `heldWeaponSetFlag` | A weapon-set condition name that is on exactly while a player holds the structure, or `null`. With a flag the template carries a second weapon set with that condition and it replaces the unheld set on capture; `null` keeps the same weapons. |
| `claimSeconds` | Optional. How long a Levy's hold-to-claim takes on this structure, in seconds (a positive number). Absent: the Levy's own `seconds` (30). The cannon and the drone tower say 10; Claim Crews halves it. Read by `combat/claims.ts` when a claim opens. |
| `periodSeconds`, `spawns` | The factory's. `periodSeconds` is the time between groups (default 60). `spawns` has a row per faction (`faction` is the faction id or its side name) with a `default` group and `byGeneral: [{ general, groups }]`, where `general` is the id of the general's player upgrade. A group is `[{ template, count }]`. |

## State

The component itself holds none. The weapon-set flag lives in the weapons component, which is saved. The factory role keeps `nextTick`, the tick of its next group (-1 while unheld), and `doorClosesTick` while the door is up; both are hashed (the second only when set) and saved.

## Behaviour

1. **Flag.** At its first update and at every owner change, the flag is set to `owner != 0` (if the config names one).
2. **Hostility** (`objectives/hostility.ts`, asked once by `canAutoTarget` when the seeker and the candidate are not enemies). The candidate must belong to a player (`owner > 0`).
   - Seeker owned by player 0, `hostileWhileUnheld`: allowed. Its sight is `neutralMaySee`: range alone, so no shroud test (player 0 has none), but a stealthed, undetected, undisguised candidate (or its carrier) is refused, and so is a candidate standing inside any base shield (`vision.shields()`, distance to the shield's building within its radius).
   - Seeker owned by a player, `hostileWhenHeld: 'nonAllies'`: allowed unless the candidate is the holder's or is allied to the holder. The holder's normal sight rules apply (the shroud test of `canAutoTarget`).
   - Anything else, including every object without the component: unchanged (not an enemy, not a target).
3. **Capture.** `World.changeOwner` idles the structure's AI (EA `onCapture`), so an engagement against a unit now on the holder's side ends; the next mood check picks again. Shots already in the air still land.
4. `objectiveHolders(world)` returns every living objective as `{ id, template, role, owner }` in ascending id (owner 0 = unheld). Derived from the objects; domination and the generals' holding promotion read this and the `ownerChanged` event (reason `capture`).

## `objectiveThreat` (exported from the sim)

`objectiveThreat(world, obj, player): { range, minRange } | null`, beside `objectiveHostility`: whether the structure `obj` will fire on `player`'s objects by itself, and how far it reaches. Data only, for callers that plan around a gun (the computer player's route and capture choices).

- **Null:** `obj` has no `objective` component; `player` is 0; no weapon in the set in use (the factory, the solar tower); or `player` is on the safe side: a held cannon's holder and everyone who is not the holder's enemy, a held drone tower's holder and the holder's allies.
- **Same rule as the targeting:** it asks what `canAutoTarget` asks, the enemies test and then `objectiveHostilityTo(world, obj, owner)`. `objectiveHostility` is now a one-line call to that function, so the two cannot drift apart.
- **Reach:** the largest `range` among the weapons of the set in use now (the cannon's unheld shell until captured, the accurate shell after) and that weapon's `minRange`, as written in the rules (`tools/content/objectives.json`). Measured as the weapon measures, on the gap between bounding circles, so the true reach from a centre is a structure's radius larger and EA's 2.5 undersize applies to both ends.
- **Not answered:** whether a given object of the player is in range, seen, hittable by the weapon (a `ground` weapon cannot hit an aircraft) or hidden (stealth, base shield). That stays with the targeting, object by object.
- Nothing in the sim calls it, so it changes no behaviour and no hash. The computer player does (`aiplayer/doctrine/objectives.ts`): the structures it names count as guns for the capture rule and `pictureOf`, and `capturersNeeded` says how many capturers must take one together (a lone capturer is not sent into a drone tower; the cannon is taken only from inside its minimum range).

## The factory role (`objectives/factory.ts`)

- **Clock.** Starts when a player takes the structure (a capture, a recapture, or a map that places it held, at its first update) and starts over at every change of holder. `onOwnerChanged` sets `nextTick = tick + period`; going to player 0 (a holder that is eliminated, `revert`) sets -1 and the structure sleeps. The component sleeps until `nextTick` (`ObjectiveBody` wakes it on every owner change when its role exists).
- **Group.** `factoryGroupFor(world, holder, spawns)`: the holder's faction row; in it, the first `byGeneral` entry whose upgrade the holder owns (a general is a player upgrade), even an empty one; else `default`. No row: nothing. Templates the ruleset does not have are skipped.
- **Placement.** Each unit is made owned by the holder (`producer` = the factory). With a production exit module (`productionExit.*`) it goes through `exitObject`: it appears at the create point and follows the natural rally point, then the rally point `setRally` set. Then it is set down on plain ground beside that point with `findUnitSpot` (`ocl/runtime.ts`, the search the powers use), so it is never in a building, water or a cliff and apart from the units of the same group. Without an exit module it stands beside the factory.
- **Door.** A release that made at least one unit raises the `door1Opening` condition (as a production building does for a unit leaving) and drops it `FACTORY_DOOR_TICKS` (145, the length of the model's one `warfactory.door` clip) later; the holder's elimination (back to player 0) drops it at once. A visual state bound to `door1Opening` plays the clip. The tick it drops is saved and hashed only while the door is up.
- **Not done here.** No unit cap, cost or upkeep check (free units; a faction's own upkeep applies as for any unit). The rules for the real structure are below (O4).

## The 2050 structures (O4)

`tools/content/objectives.json` (read by `tools/content/lib/objectives.ts`, called once from `build-rules.ts`) defines the four structures as `u2050.obj.*` templates in the neutral faction, with `body.immortal` bodies: they are never destroyed, they change hands. Capture works through the ordinary capture and hold-to-claim abilities.

| Template | Role | Rules |
|---|---|---|
| `MisfireCannon` | `cannon` | Unheld: a shell (120 damage, radius 30, every 8 s, `neutrals` in the blast mask) at everyone's ground objects. The weapon data says scatter 80 and the shot draws the scattered point from the random stream, but a weapon with no projectile object deals its damage at the target, so the unheld shell has never missed: the scatter figure is drawn and unused (whether it should apply is open with solar.io, 2026-12-14). The shell flies at 270 a second (`projectileSpeed`): the damage lands `ceil(distance / 9)` ticks after `weaponFired`, distance being the 3D gap from the cannon's position to the victim's position at the shot (53 ticks at 470; none if under a tick away), on the victim's position when it lands, wherever it has got to and even out of range; a victim destroyed by then takes nothing; a victim carried into a transport leaves the transport to take it. `weaponDetonated` for these two shells carries that point (the victim's position at landing, else the point it stood at the shot), which is why a client can draw the blast from it (`combat/runtime.ts`, tested in `cannonFlight.test.ts`). It is the live point only when no viewer the event reaches (`ui/events.ts`: the firer's owner always, anyone else whose vision is clear on the cell or fogged on an open map) is blind to the victim: the holder must see it (`sightOf` visible, so a victim stealthed or fogged to the holder is reported at the stored point), and any other viewer shown the blast must not have it hidden (stealthed or inside a transport). The damage lands on the victim either way. Held: `heldWeaponSetFlag` `playerUpgrade` swaps in the accurate shell (every 6 s, aimed at the holder's enemies only; its blast lists `allies`, `enemies` and `neutrals` like any 2050 weapon, so a holder's unit beside the target is hurt unless `gameData.friendlyFire` is off, which it is in the shipped rules). |
| `DroneTower` | `droneTower` | Drone swarm (9.25 `explosion` damage at 3 a second, no blast: 130% to infantry armour so 12 a hit, 100% to vehicles so 9.25, 80% to heavy so 7.4; it was 12 `smallArms`, which is 15% to `Armor_Vehicle` and 8% to `Armor_Heavy`: solar.io, 2026-12-14, "barely impacted the health of one unit". A group of four Darts took 157 in 30 s against the cannon's 615 and takes 689 now; six Wardens took 797 and still do, against the cannon's 870 (`packages/sim/tests/objectives/structureDamage.test.ts`). The type moves no look: the tracers follow the weapon, `engine-generic/fx/objects.json` and `weapon-kinds.json`, and the hit effect does not read the damage type) at everyone but the holder and the holder's allies (`hostileWhenHeld: nonAllies`), and an `autoHeal` field (6 a second, radius 200, infantry and vehicles) that heals only the holder's side. |
| `SolarTower` | `solar` | `autoDeposit` pays the holder 40 every 10 s, the first payment a period after the capture. |
| `WarFactory` | `factory` | Every 60 s the holder's faction group (Argent 2 Warden and a Dart, Kiln 4 Levy and a Breaker (the Hark is left out: drawn 34 wide and 43 high, it does not fit the door; nor does the Ram at the painted 4.5, drawn 24.6 wide and 20.3 high against the 18.2 by 14.7 door), Fray 4 Partisan and a Razor, Null Directive 4 Stalker and 2 Ripper). Has a production exit and takes `setRally`. |

A single Warden cannot take an unheld Drone Tower (it deals 36 a second against a Warden's 145 hit points), so it takes a squad. The scenarios in `packages/sim/scenarios/u2050/objectives/` (test: `tools/content/tests/objectives.scenario.test.ts`) start a structure unheld by defeating a placeholder third player, because a scenario cannot place an object for player 0.

## Interactions

- `combat/targeting.ts` `canAutoTarget`: one extra test beside the enemies test, answering `none` for any object without the component (a cached template lookup, no per-object scan).
- Weapon `affects` masks and friendly fire are the weapons' own: an objective's weapons must list `neutrals` in `radiusDamageAffects` for a blast to reach players that are not the holder's enemies. `friendlyFireBlocked` drops a hit only on a victim allied to the shooter, and player 0 is allied to nobody, so an unheld objective's damage always lands.
- `autoHeal` heals only objects allied to its owner, so a tower's heal reaches the holder's side only and nobody while unheld. A drone tower that keeps attacking uses `heldWeaponSetFlag: null` and `hostileWhenHeld: 'nonAllies'` and gets the heal from `autoHeal` (rule data, slice O4).
- Role behaviours register in `ROLE_BEHAVIOURS` (`objectives/index.ts`) with `update`, `onOwnerChanged` and `writeHash`; the factory (`objectives/factory.ts`) is the first.
- The map analyser reads the cannon's reach from the rules through the palette's `objectiveRules` (the largest weapon range of its sets plus its own bounding circle, the measure `objectiveThreat` uses) and reports `objective-cannon-route` when a cannon or pair leaves no vehicle-wide ground route between some pair of neighbouring bases; it is an error on a generated map (the retry acts on it) and a warning on a hand-made one until it is redrawn.

## Tests

`packages/sim/tests/objectives/objective.test.ts`: unheld, held (cannon and tower shapes), stealth, shield, the flag, firing end to end, `objectiveHolders`, the gate and a save in the middle of a fight. `threat.test.ts`: `objectiveThreat` on the real 2050 structures (unheld, held, recaptured, the factory and solar tower, a rules edit changing the reach) and its agreement with `targeting.find`. `factory.test.ts`: the period, each faction's group, a general's group, capture and recapture timing, the rally point, placement beside water, and a save in the middle of a period.
