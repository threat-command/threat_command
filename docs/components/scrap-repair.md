# Component: `power.scrapRepair` (`docs/components/scrap-repair.md`)

**Owner:** 2050 faction identity plan task FI-7 slice R1 (`docs/plans/2050-fi7-powers.md`) · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factory is registered only for content that configures the type, so Zero Hour hashes are unchanged).
Code `packages/sim/src/combat/scrapRepair.ts`; config `ScrapRepairConfig` (`packages/packs/src/simComponents2050.ts`); content `tools/content/archetypes/abilities.json` (`boltOn`) and `components.json` (`power.scrapRepair`). Scenario `packages/sim/scenarios/u2050/powers/fray/bolt-on.json`.

## What it does

Bolt-on, the Fray's level 2 power: a point-target special power that repairs the owner's vehicles near the point and is paid for in scrap. It is its own kind (`scrapRepair`), not `repairVehicles`: paying per health point makes it a different choice from Emergency Repair, a free field.

- **The press** is at a point. It is refused `cannotAfford` while the owner holds less than `minScrap` (50), and `invalidTarget` for an object or line target, a point that is not a finite pair, or a caster that is dead, unfinished, disabled or inside a container. A refused press starts nothing and spends nothing. The verdict is asked by the control bar, the sim and the AI alike (`powerTargetVerdict`).
- **The run** lasts `durationSeconds` (5). Every 6 ticks (`SCRAP_REPAIR_STEP_TICKS`) each finished object of the owner's with the kind `kind` (`vehicle`), whose centre is within `radius` (150) of the point and that is hurt, is healed by `healFractionPerSecond` (0.2) of its maximum health a second, capped at what it lacks, in ascending object id. A Rattler (240 health) gains 48 a second and is full from empty in five seconds.
- **The price** is 1 scrap for every `healthPerScrap` (10) health restored. Scrap is bought a whole unit at a time, ahead of the healing it pays for (`credit` is health paid for and not yet given). When a step needs more than the credit and the owner has no scrap to buy it, the credit is used up and the run ends: it stops when scrap runs out. Credit left when the run ends by time is given back as whole scrap, so 120 health restored costs exactly 12 scrap. A float remainder under one millionth of a health point is nothing (`EPSILON`).
- **The caster's death** ends the run and gives the credit back. Several runs may be under way at once.

## Configuration

| Field | Unit | Meaning |
|---|---|---|
| `specialPower` | power id | the power it serves (null: none) |
| `startsPaused`, `scriptedSpecialPowerOnly` | bool | the kernel's registration flags |
| `radius` | world units | how far from the point a vehicle is healed |
| `durationSeconds` | seconds | the length of a run |
| `healFractionPerSecond` | fraction of maximum health | the rate each vehicle is healed at |
| `healthPerScrap` | health | health restored for 1 scrap |
| `minScrap` | scrap | the press is refused below this |
| `kind` | object kind | what is healed (`vehicle`) |

The numbers are placeholders (plan section 3): only slice G retunes them.

## State

Per run under way: the point, the end tick, the tick of the next step and the credit. Saved with the class; hashed only while a run is under way (`u32` count, then `f64` x, y, end, next, credit per run). No random draw; the arithmetic is + - * / with `floor` and `ceil`.

## Scrap Rain's piles (`wreck.startScrap`)

Scrap Rain, the level 1 power, is an ordinary `power.spawn`: it makes five `u2050.ScrapRainPile` objects (`helper.pile`: kinds `unattackable`, `inert`, `noCollide`, `immobile`, `wreck`, so nothing is blocked and the client draws the heap of scrap it draws for a wreck) in a formation 40 to 90 from the point, each at least a pile's width from the others and on ground a Tinker can reach (`runCreateObject`, `ocl/runtime.ts`). A pile carries the `wreck` component with `startScrap` 60, so it is an FI-4 wreck in every way that matters: it rots after 90 to 120 seconds, a Tinker or a War Rig takes its scrap (`docs/components/scrap.md`), a computer player's idle Tinker takes it by itself. The optional `startScrap` field of `wreck` is new; a wreck left by a death is filled by `wreckOnDeath` and has none.

## AI

- Bolt-on: the `scrapRepair` row of `POWER_USE` (`doctrine/powers.ts`), mode `own`, `damaged`, kind `vehicle`, with `verdict: true`: the order is made only when the sim's verdict accepts the spot, so a short purse gives no refused press.
- Scrap Rain: its own doctrine pass, `doctrine/scrapRain.ts` (`ScrapRainPass`). While the side holds under 300 scrap, owns a Tinker or War Rig and the power is ready, it drops the rain at the nearest free spot within 300 of its Chop Shop (rings at 120, 180, 240, 290, eight directions each; free: no structure within 40 of its edge; accepted by the sim's verdict).
- Science worth: `POWER_WORTH.scrapRain` 1500 (Bolt-on is `own`, 2000), so the AI takes Scrap Rain over Ghost Army and takes Bolt-on as its level 2 card (Pack Up went 2026-11-25).

## Tests

`packages/sim/tests/combat/scrapRepair.test.ts` (the repair and its price, the refusal, the dry run, enemy and far vehicles left alone, a checkpoint mid-run and a save without the run state refused, the pile's scrap, the five piles landing apart), `tools/content/tests/fi7-r1.scenario.test.ts` (the two scenarios on the committed rules, replayed, and failing with the piles empty, the price loosened, the refusal removed and the repair stopped, plus checkpoints mid-repair and while the piles stand), `packages/sim/tests/aiplayer/scrapPowersAbilities.test.ts` (one positive layout and control layouts for each rule).
