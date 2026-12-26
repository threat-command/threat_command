# Component: `domeShield` (`docs/components/dome-shield.md`)

**Owner:** 2050 (Argent, generals build U2, the Canopy) · **Status:** ported (the dome's look is skin) · **Phase:** normal
**Zero Hour module:** none. It borrows the Sabre's Aegis pool arithmetic (`docs/components/brace-aegis.md`, `combat/shield.ts`) and a projectile sweep like the point-defence laser's, and shares neither a class nor a rule with them.

## What it does

A hard-light dome over its carrier and the friends round it. One pool of `capacity` points belongs to the carrier and every friend inside `radius` shares it. While the carrier stands finished and online:

- the pool soaks the weapon damage enemies aim at a friend under the dome, before the victim's own health or Aegis;
- an enemy missile or shell that is inside the dome is stopped at once and costs the pool `interceptCost`, however many arrive in a tick.

An empty pool stops nothing. The pool refills `rechargePerSecond` a second once `delaySeconds` have passed since the last time it was hit (a hit on an empty dome counts, so sustained fire keeps it down). The enemy's answers are to outlast the pool or to kill the carrier.

## Configuration (`DomeShieldConfig`)

| field | meaning |
|---|---|
| `radius` | world units from the carrier's centre; a friend's centre inside it is covered |
| `capacity` | the pool, in damage points after armour |
| `rechargePerSecond`, `delaySeconds` | the refill rate, and the quiet time before it begins |
| `interceptCost` | pool points one stopped projectile costs |
| `interceptKinds` | template kinds of the projectiles it stops (`smallMissile`, `ballisticMissile`, `artilleryShell`) |

Only 2050 content names the type, so no Zero Hour object is touched; a world that has no dome never asks the seams below.

## Behaviour

- R1 *Who is covered.* A unit (not a structure, not a projectile, not a neutral object) whose owner is the carrier's or the carrier's ally, standing within `radius` of the carrier (centre distance, exact `sqrt`). The carrier covers itself.
- R2 *What is soaked.* A hit with a weapon id, a positive amount and a damage type that hurts health (not healing, unresistable, `disarm`, subdual or status damage), whose source player is an enemy of the victim's owner. A friend's shot (friendly fire) and the environment's damage pass. The seam is `World.damage`, the funnel every hit reaches (`combat/dome.ts` `domeSoak`), asked only in a world that has a dome.
- R3 *How much.* The pool is charged the armoured amount (`Body.armorAdjust`), so the victim's resistances count against it. A hit larger than the pool is soaked up to the pool and the rest reaches the body, the raw amount scaled in proportion. A fully soaked hit still wakes the victim's friends (retaliation). Several domes over one victim take the hit in carrier id order, the next one the part the last could not.
- R4 *Missiles.* Each tick the carrier looks inside `radius` for an enemy projectile whose template kinds include one of `interceptKinds`, in object id order; while the pool is above 0 each is destroyed (a `weaponDetonated` event with the projectile's weapon marks the spot) and the pool pays `interceptCost`. A stopped missile never explodes, so it costs `interceptCost`, not its damage. With `interceptKinds` empty the missile lands and the pool pays its damage instead (R2).
- R5 *The pool.* Read lazily, like the Aegis: the value at the last hit and the tick of it; the refill is computed from the clock. Saved with a checkpoint, hashed once it has been dented. A carrier that is dead, unfinished or disabled (EMP, hack) is a dome that is down: it soaks and stops nothing, and its pool keeps what it had.
- R6 *The picture: its own entry kind.* A dome is not a base shield. `VisionService.shields()` lists base shields only, exactly as without a Canopy, and the fog and the obscuring grid are untouched. `VisionService.domes()` lists the standing domes as `DomeView` (`contracts.ts`): `id` (the carrier's object id), `owner`, `x`/`y` (the centre, world units, the carrier's place as it is after the step: exact every tick, not a cell), `radius` (world units) and `charge` (the pool as a share of the capacity, 0..1), in ascending carrier id. It is read from the objects when asked, on any map. A dead, unfinished or offline carrier stands no dome. The sim worker passes it to the page as the `domes` field of the `tick` message (`apps/game/src/sim/shieldFacts.ts` `domeMarksOf`; `SimClient.domes`): the viewer's own domes and the others whose carrier it sees (a dome under an enemy base shield is not named); absent when there is none.
- R7 *Events.* Output only: not hashed, no random number. Each carries `dome`, the carrier's id, and follows the viewer rule for an event about that object (`ui/events.ts`).
  - `domeSoaked { dome, amount, pos? }`: at most one per dome per tick, at the end of the tick (after the movement and the damage of it). `amount` is the sum of the pool points taken that tick (the armoured amounts of every soaked hit; an intercept is a `weaponDetonated`, not a soak). `pos` is where the line from the dome's centre to the first shooter of the tick meets the dome's surface (z the carrier's); absent when no shooter is named.
  - `domeBroken { dome }`: the pool reached 0. Told after the tick's `domeSoaked`, once per break (fire on the empty dome tells nothing; an intercept that takes the last points breaks it too).
  - `domeRestored { dome }`: the first tick the pool has charge again after a break, which is `delaySeconds` (150 ticks) plus one tick after the last hit on the dome, an empty dome's hits included.

- R8 *Stand Fast.* While the Hardlight capstone runs (`docs/components/stand-fast.md`) the carrier's capacity is doubled: the pool is doubled with it at the start and cut by the same ratio at the end, the refill carries on from the same moment, and `DomeView.capacity` names the doubled maximum (absent otherwise). The share `charge` does not change at either edge.

## Drawn

`packages/client/src/render/domeLook.ts` (what is drawn and when, tested) and `apps/game/src/render/domeLayer.ts` (the meshes): a low geodesic shell of flat panels in the owner's colour, clear inside so the units under it read as they would without it, with a ring at its foot. It follows the carrier between ticks. Full charge is a whole, bright shell; low charge drops panels and flickers the seams; `domeSoaked` lights the panels round `pos` and sends a ripple over the shell; `domeBroken` throws the panels out and leaves a dashed ring until `domeRestored` builds the shell back up from the ground. It is a different thing from the base shield on purpose (that one is a wide haze laid on the ground that hides what is under it). All domes on the map are two thin-instanced draws.

## Vectors

Scenarios `u2050.argent.canopy-dome-soaks` (an Anvil under the dome takes 0 of the fire that costs the same Anvil 270 outside it; the pool pays 270), `canopy-dome-runs-out` (four Sabres drain 600 points, the Anvil then loses 120, the pool is empty until 5 s after the last hit and refills 60 a second) and `canopy-stops-missiles` (three Longbow missiles aimed at a covered Anvil are stopped and cost 3 x 60; the same missiles at an uncovered Anvil land). `tools/content/tests/argentU2.scenario.test.ts` runs each again with the dome removed, with `rechargePerSecond` 0 and with `interceptKinds` empty; each must fail on a named check. The scenarios also pin the three events' ticks, and `packages/sim/tests/u2050/domeEvents.test.ts` pins `domes()` (the centre follows a driving Canopy tick by tick), `shields()` unchanged by a Canopy, the aggregation and who is told.
