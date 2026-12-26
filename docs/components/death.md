# Death: `death.destroy`, `death.instant`, `slowDeath.basic` (+ `.helicopter`, `.jet`)

**Owner:** WP-C · **Status:** destroy/instant ported; slowDeath partial (physics fling, LOD time scale not ported; helicopter/jet use the basic behaviour) · **Phase:** normal
**Zero Hour modules:** DestroyDie, InstantDeathBehavior (`:94`), SlowDeathBehavior (`:182` weights, `:215` begin, `:383` update, `:480` onDie), DieMuxData (`DieModule.cpp:55`) · **Plan:** 5.7, 6.2
Code: `combat/death/{common,destroy,instant,slowDeath}.ts`

## What it does
Reacts to `onDie`. Each module has a die filter; destroy removes the object, instant runs effects then removes it, slow death picks one of the applicable slow-death modules by weight and plays a timed death.

## Configuration
Filter (all): `deathTypes[]`, `veterancyLevels[]`, `exemptStatus[]`, `requiredStatus[]` (absent = all). Instant: `fx[] ocl[] weapon[]`. Slow: `probabilityModifier` (>= 1, 10), `modifierBonusPerOverkillPercent`, `sinkRate` (per second), `sinkDelayMs`, `sinkDelayVarianceMs`, `destructionDelayMs`, `destructionDelayVarianceMs`, `phases {initial, midpoint, final}` each with `fx ocl weapon` lists.

## Behaviour
- D1 Filter: death type, dying object's veterancy, exempt and required status.
- D2 destroy: `world.destroy` (removal at the end of the tick).
- D3 Claim (EA `markAsDead`): the first applicable instant/slow module to run claims the death; later ones stand down.
- D4 instant: run the phase effects, then destroy.
- D5 Slow death choice: weight of each applicable module = `max(probabilityModifier + trunc(overkill / maxHealth * bonusPerOverkillPercent), 1)`, overkill = `lastDamage.dealt - lastDamage.clipped`; `roll = rng.int(1, total)`, subtract weights in module order, the module where it reaches <= 0 starts.
- D6 Begin: `sink = sinkDelay + int(0, sinkVariance)`, `destruction = destructionDelay + int(0, destructionVariance)`, `midpoint = int(trunc(0.35 d), trunc(0.65 d))` (RNG draw order: sink variance, destruction variance, midpoint), then the initial phase. Delays are ticks after death, so the destruction delay lies in [delay, delay + variance].
- D7 Each tick: sink `sinkRate/30` after the sink tick; midpoint phase once; at the destruction tick the final phase, then removal.
- D8 Phase effects: a random pick from each non-empty list (fx draw only keeps the RNG aligned; OCLs emit `oclRequested`; weapons fire once at the object's position).

## Interactions
Emits `oclRequested`. Reads `body.lastDamage`, `experience.level`. Hash: `activated`, tick fields, `midpointDone` (slow); `handled` (instant).

## Vectors
`death.test.ts`: 3000 ms destruction is removal on tick 90; midpoint in [31, 58]; 10,000 deaths with weights 10:30:60 land within 2 points; 400 deaths with 1000 ms + up to 500 ms variance all fall in [30, 45].
| Vector | Pins | Fails when |
|---|---|---|
| weighted choice 10:30:60 | D5 | mutation D1 (always the first module) |
| death-type filter | D1 | mutation D2 (filter ignored) |
| overkill weight 110 vs 10 | D5 | overkill bonus dropped |

## Not covered
Fling force and physics, hulk lifetime override, destruction altitude, helicopter/jet spiral and fall (M6).
