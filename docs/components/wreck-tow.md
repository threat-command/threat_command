# Component: `wreckTow`: Fray's wreck walls (Defensive mode)

**Owner:** 2050 faction identity plan task FI-5f (`docs/plans/2050-faction-identity.md` section 6) · **Status:** ported (2050 only) · **Phase:** normal · **Zero Hour module:** none
Code: `packages/sim/src/scrap/tow.ts`. Commands `towWreck {objects, target}` and `releaseWreck {objects}`. Proof: `packages/sim/scenarios/u2050/modes/fray-wreck-wall.json` and its control `fray-wreck-wall-control.json`.

## What it does

A Fray Tinker under the Defensive mode drags a wreck behind it and sets it down: a wreck is an obstacle, so a line of towed wrecks blocks vehicles and covers infantry (`wreckCover`, `docs/components/scrap.md`).

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `requiresUpgrade` | upgrade id, optional | the grant the owner must hold (the Tinker's: the Defensive mode, `u2050.Upgrade_ModeDefensive`). Absent: no gate (the Bandit's) |
| `reach` | world units | how close to the wreck's edge the tower must be to hitch it |
| `speedPercent` | percent | the tower's speed cap while a wreck is hitched (Tinker 70, Bandit 70) |
| `gap` | world units | how far behind the tower's edge the wreck hangs (6) |
| `winchUpgrade`, `winchSpeedPercent` | upgrade id, percent | optional, together: while the owner holds the upgrade (Tow Winch, `u2050.Upgrade_TowWinch`) the cap is `winchSpeedPercent` (90) instead |
| `deliverAt`, `deliverRange`, `yieldFactor`, `moneyPerScrap` | template ids, world units, factor, money | optional, together: a wreck set down within `deliverRange` (80, from the structure's edge) of a finished object of the owner's whose template is in `deliverAt` (`u2050.ChopShop`) is broken up for `yieldFactor` (1.5) times its remaining scrap, plus `moneyPerScrap` (0.5) money on that amount |
| `ownDisabled` | bool, optional | FI-6c-5: the tow also takes an own ground vehicle that is disabled (see R9). Absent: wrecks only (the Tinker's) |

The pack holds the `*Percent` keys; `convertUnits` turns each into a `*Fraction` before the component is built, so the component reads `speedFraction` and `winchSpeedFraction`. Until FI-6c-4 it read `speedPercent`, which is undefined there: the cap was NaN and slowed nothing (docs/plans/fi-6c-fray.md section 3).

## State

`hitched` (the wreck's id, or 0) and `target` (the wreck being walked to) on the Tinker; `towedBy` on the wreck's body (the Tinker's id, or 0). Both are saved (the component is in the persist registry; the locomotor's speed cap is saved with the `Locomotor`). The hash takes the Tinker's fields only while a tow is active and the wreck's `towedBy` only while it is non-zero, so a world that never tows hashes as before.

## Behaviour

1. R1: `towWreck` is refused `prerequisites` without the grant (a tow with no `requiresUpgrade` has none to miss), `invalidTarget` when the target is not a free wreck, `busy` when the Tinker already tows one.
2. R2: the Tinker walks to the wreck and, within `reach` of its edge, hitches it: the wreck's footprint leaves the pathfinder, the wreck takes the status `noCollisions`, `towedBy` is set, the tower's locomotors are capped to `speedPercent` (`winchSpeedPercent` with Tow Winch).
3. R3: every tick the wreck is placed `gap` behind the Tinker along its heading; the cap is put back every tick.
4. R4: the wreck keeps its own rot timer (`expireTick`). Hitching and setting down restart nothing (solar.io, 2026-11-12). A towed wreck that rots, breaks or is emptied is gone and the Tinker comes free.
5. R5: `releaseWreck` sets the wreck down where it hangs: `noCollisions` is cleared and the footprint is added back, but only over ground that is clear (terrain legal and no other object but the Tinker in it); otherwise the command is refused `illegalLocation` and the wreck stays hitched.
6. R6: a tower that dies or boards a transport sets the wreck down where it hangs, clear or not (a forced release).
7. R7 (yield, FI-6c-4): a release within `deliverRange` of the owner's finished `deliverAt` structure breaks the wreck up instead of setting it down: `floor(scrap x yieldFactor)` goes to the owner's scrap, `floor(that x moneyPerScrap)` is paid as salvage money, and the wreck is destroyed. No ground test applies (nothing is put back). A forced release (R6) never yields. Only the Bandit carries the yield fields.
8. R8: a computer player's idle Tinker (`scrapGather`) drops a wreck it had picked once the wreck is hitched, and one that its owner's Tinkers set down as a wall (until the wall's last 30 seconds): the pick used to stand, and the gatherer ate wall wrecks that were set down while it walked to them.
9. R9 (own disabled vehicles, FI-6c-5): with `ownDisabled`, `towWreck` also takes an own ground vehicle (kind `vehicle`, not airborne, not inside anything, not the tower) that is disabled by any type but `held`, and that no other tower has hitched; anything else (a healthy own vehicle, an enemy's, a structure) is refused `invalidTarget`. The hitch rules are the wreck's (R2, R3): the vehicle takes `noCollisions` and hangs `gap` behind the tower, the cap applies. Nothing is added to the vehicle: its disable runs on and it is not repaired. `releaseWreck` sets it down anywhere (no ground test, no yield: nothing is put back or broken up). The hitch is let go on its own when the vehicle's disable ends, when it changes owner, when it is taken inside something, or when the tower dies or boards something; a vehicle that dies is gone and the tower comes free. The vehicle's side of the hitch is only `noCollisions`; the tower's `hitched` is the whole record, so a second tower scans the others' `hitched` to refuse it. Proof: `bandit-tow-friendly`, `bandit-tow-friendly-ends` and `bandit-tow-friendly-refused` (`tools/content/tests/banditTowFriendly.scenario.test.ts`). The scenarios subdue the Rattler with the scenario command `debug.damage` (`damageType` `subdualUnresistable`), topped up every 20 ticks: a subdual lasts about a second after the last hit, so the topping up stands in for a long disable.

## Interactions

Pathfinder `addObstacle` / `removeObstacle`; `isLegalToBuild(..., ['terrain'])` and `potentialCollisions` for R5; `Locomotor.capSpeedPercent`; the wreck component (`docs/components/scrap.md`). The Tinker's wreck wall is built by the AI (`aiplayer/doctrine/tow.ts`, FI-5g; see below). The Bandit's tow is run by the AI's salvage pass (`aiplayer/doctrine/salvage.ts`, FI-6c-AI R5; see below).

## The Bandit's tow in the AI (FI-6c-AI R5)

`aiplayer/doctrine/salvage.ts` is a doctrine pass (`docs/components/ai-doctrine-passes.md`). An idle Bandit (a `wreckTow` with no grant) takes, in this order:

1. **Rescue:** the nearest own ground vehicle disabled by any type but `held`, within 600 of it, with an armed enemy within 300 of the vehicle and no own tower on its hitch. It is dragged to the drop point beside the nearest `deliverAt` structure and let go there (`aiRule` `banditRescue`).
2. **Salvage:** the vehicle wreck (a wreck whose `deadTemplate` is a vehicle) with the most scrap, within 900 of the Chop Shop, with life left for the drag at the capped speed, no armed enemy within 300, not claimed by the wall (`Abilities.wallClaims`: the wreck on the wall's open tow, and each wreck with `setDownBy` this player's). The drop point is 20 beyond the Chop Shop's edge, inside `deliverRange`, so the engine breaks the wreck up for the yield (`aiRule` `banditSalvage` once it is gone).

One mission per Bandit. A refused release steps the Bandit `TOW_STEP` further out, `TOW_TRIES` times, then the thing is let go where it hangs; a mission that has run `TOW_MAX_TICKS` is let go the same way. Assumptions: rescue is preferred to salvage; a wall piece is recognised by `setDownBy`, the engine's own mark for it. Proof: `packages/sim/tests/aiplayer/banditTowAbilities.test.ts` (salvage, wall claim, gun cover, rescue, the quiet case, and a checkpoint while hitched). Tow Winch is bought by the build order (FI-6c-AI B), not by this pass.

## Player controls (FI-5f UI)

No command set holds these buttons (the Tinker's set is its build list; the Rattler shares the armed vehicles' set), so the bar makes them from the selection: the sim worker reads the facts (`apps/game/src/sim/fieldFacts.ts`, using this component's own clear-ground test and `scrapKits.fitsHere`) and `packages/client/src/ui/fieldOrders.ts` words them into free slots.

- **Tow wreck** (slot 13, only under the grant): aims like a power; the cursor badge says the worker's verdict over a wreck, a click sends `towWreck`. Busy while every selected Tinker tows.
- **Set down** (slot 14, while a wreck hangs): lit over clear ground; where the ground is not clear it stays clickable but wears the error edge and a NO ROOM stamp, the wreck's tag turns from "In tow" to "No room", and the sim's `illegalLocation` comes back as a notice in words.
- **Kits** (first free slots, priced in scrap): TOO FAR with the fitting places named when no selected unit is within `fitRange` of one; the sim's `invalidTarget` comes back as a notice.

Art: renders of the Bandit and the kitted units doing it, `tools/skin-art/ability-renders.json` (`fray/ability-tow-wreck`, `fray/ability-set-down-wreck`, `fray/upgrade-*-kit`). Tests: `packages/client/tests/ui/fieldOrders.test.ts`, `apps/game/tests/field/fieldFacts.test.ts` (each verdict checked against the sim's answer to the command). Shots: `docs/qa/fi5f-ui/`.

## The wall AI at the real cap (FI-6c-4)

The Tinker's cap was inert until FI-6c-4, so the FI-5g wall AI was tuned on a Tinker that towed at full speed. With the cap read correctly at the decided half speed, a sequential wall of three needs about 2000 ticks, the first wreck set down leaves the wall at its expiry minus 30 s (1800 to 2700 ticks), and the wall of three stood for about 250 ticks. Retuning the timing constants (`TOW_BACK` 60 to 25, `TOW_MIN_LIFE_TICKS` 60 s to 40 s) brought the third wreck only from tick 2190 to 1990. Per the plan's Q1 the Tinker's tow speed is therefore 70% (the Bandit's figure), and the timing constants stay as they were. Wreck life does not restart on set-down (solar.io, 2026-11-12). At 70% the wall of three forms by tick 1700 and stands to about 2300, and `towWall.test.ts` holds its bound of three wall wrecks at tick 1800. R8 was needed for that: without it the first wreck set down was eaten by the other Tinker and only two stood at tick 1800.

## Tests

`packages/sim/tests/scrap/scrap.test.ts` (grant, hang, rot timer), `packages/sim/tests/scrap/towCap.test.ts` (the cap value, Tow Winch, the yield, R8), `tools/content/tests/banditTow.scenario.test.ts` (`bandit-tow-yield`, `tinker-tow-speed`, `bandit-tow-winch`, each with named rule mutations and checkpoints), the scenarios above, and `tools/content/tests/modes.scenario.test.ts` (rule mutations, and checkpoints at ticks 150, 300 and 450 while the wreck is hitched). Removing the `addObstacle` call on release makes fray-wreck-wall fail on `position: ram ends 605 from (700, 505)`.
