# Component: continuous fire (`docs/components/continuous-fire.md`)

**Owner:** WP-B · **Status:** ported (the `FiringTracker` of the weapon set) · **Phase:** normal (inside `weapons`)
**Zero Hour module:** `FiringTracker` (`GameLogic/Object/FiringTracker.cpp`: `shotFired` 84-140, `update` 143-171, `speedUp` 232-284, `coolDown` 287-346); the numbers are the weapon's `ContinuousFireOne`, `ContinuousFireTwo`, `ContinuousFireCoast`; the rate comes from the weapon bonus table (`CONTINUOUS_FIRE_MEAN`, `CONTINUOUS_FIRE_FAST`) · **Plan:** `docs/plans/milestone-6.md` section 7.2

## What it does

A Gattling-type weapon fires faster the longer it keeps shooting at one target: slow (stage 0), mean (stage 1), fast (stage 2). Going quiet for the coast time spins it back down.

## Configuration

Weapon fields: `continuousFire: { oneShots, twoShots, coastMs }` (`coastMs` becomes ticks) and `bonuses` containing the conditions `continuousFireMean` and `continuousFireFast` (a `rateOfFire` percent each, e.g. 150 and 200).

## State (hashed only when the weapon has continuous fire)

`shots` (count at the current target), `victim` (id, 0 = ground), `startCooldown` (tick the cool-down may begin, 0 = none); the stage is the bonus condition flags (`continuousFireFast`, `continuousFireMean`), plus the model condition `continuousFireSlow` while it spins down.

## Behaviour

- **R1 count.** `shotFired(now, shot, victim)`: the same victim adds one; a different victim inside the coast time (`now < startCooldown`) adds one and takes the new victim (switching does not spin down); otherwise the count restarts at 1.
- **R2 coast.** `startCooldown = nextPossibleShot + coastTicks` (0 when the coast is 0).
- **R3 stages.** From slow: count `> oneShots` speeds up to mean. From mean: count `> twoShots` speeds up to fast, count `< oneShots` cools down. From fast: count `< twoShots` cools down (the only way down from fast is all the way). So with `oneShots 2, twoShots 6` mean starts with shot 3 and fast with shot 7.
- **R4 cool-down.** `update(now)`: once `now > startCooldown` it cools down: from any fast or mean stage straight to slow (flags cleared, `continuousFireSlow` on, count 0, victim 0), and runs again every 30 ticks; the next run clears `continuousFireSlow` and stops (`startCooldown` 0). It returns the ticks until it needs to run again, or null.
- **R5 rate.** The delay after a shot is worked out before the tracker moves a stage (`afterShot` first, then `trackShot`), so a stage's rate shows from the next shot on: with a 12-tick delay, 150 % and 200 %, the gaps are 12, 12, 12, 8, 8, 8, 8, 6, 6, 6.

## Interactions

`combat/weaponSet.ts` (`trackShot` after each shot; scheduling in `update`); weapon bonus table; `obj.conditions`.

## Vectors

`packages/sim/tests/vectors/continuous-fire.json` (typed from `FiringTracker.cpp`): 6 steps (10 shots) with stage and count after each, and the coast sequence. Read by `tests/combat/continuousFire.test.ts` (5).

| Vector / test | Pins | Fails when |
|---|---|---|
| steps: shots 1-2 slow, 3 mean, 4-6 mean, 7 fast | R1, R3 | the thresholds are off by one |
| a new target inside the coast keeps count and stage; after the coast it drops to slow | R1, R4 | switching spins down, or never does |
| coast: update 105 drops to slow, 136 clears it, 166 has nothing pending | R4 | the cool-down timing changes |
| gatling tank gaps `[12,12,12,8,8,8,8,6,6,6,6]` | R5 | the rate stages are not applied |
| stage conditions on the object | R3, R4 | |

## Not covered

The `ContinuousFireCoast` of a weapon changing with a weapon-set change mid-burst; the Gattling's spin-up animation (client).
