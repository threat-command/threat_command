# Component: `power.standFast` and `standFast` (`docs/components/stand-fast.md`)

**Owner:** 2050 generals track, slice L5 · **Status:** ported · **Phase:** normal · **Zero Hour module:** none (2050 only; the factories are registered only for content that configures the types, and the player field and the marker's state are hashed only while they are set, so Zero Hour hashes are unchanged).

## What it does

The Hardlight capstone (rank 5, solar.io 2026-12-12: "every hard-light wall and dome on the map doubles its health for 30 seconds"). It is a special power that exists in the rules; no card grants it yet.

- **The press** needs no target. It sets `PlayerState.standFastUntil` of the caster to `seconds` (30) from now and brings every marked object up to date. A press while it runs is refused by the recharge (300 s, shared by every Command Hub of the player); a disabled host refuses and spends nothing.
- **What doubles** is every object that carries the `standFast` marker and belongs to the caster (not an enemy's, not an ally's):
  - `target: health`: the hard-light walls, `u2050.HardlineWall` (Hardline) and `u2050.VigilWall` (the Vigil's Projector). Their own maximum and current health. The Argent Wall a player builds (`u2050.ArgentWall`, ceramic composite) is not hard light and does not carry it.
  - `target: dome`: the Canopy's `domeShield` (`docs/components/dome-shield.md`). The capacity and the charge; the Canopy's own health is untouched. The refill rate, the delay and the intercept cost stay as they are.
- **The start (edge rule).** The maximum and the current value both double, so the share of the maximum an object holds does not change: a wall at 400 of 600 is at 800 of 1200; a dome at 60 of 600 is at 120 of 1200 and keeps waiting out the rest of its delay.
- **The end (edge rule).** The maximum returns and the current value is cut by the same ratio: a wall at half of its doubled health ends at half of its normal health, one at full ends at full. Nothing can be gained by timing the end: health above the old maximum is not kept, and none is lost beyond the ratio.
- **Made meanwhile.** An object made during the 30 seconds doubles when it is made and returns with the rest on the tick the effect ends. An object that changes owner (`onOwnerChanged`) takes its new owner's state at once: doubled when it joins the caster, normal when it leaves.
- **It ends** on the tick `world.tick` reaches `standFastUntil`: the economy step clears the field and runs `syncStandFast` (`combat/standFast.ts`), the same place Total Network ends.
- **The client's picture.** `VisionService.domes()` reads the charge as a share of the capacity (unchanged by the edges) and, only while the effect raises the capacity, carries `capacity` (1200 instead of 600). `domeSoaked`, `domeBroken` and `domeRestored` are told as for any dome: the soaked amount is the pool points taken (the whole doubled pool at most), and a doubled dome breaks only when its doubled pool is gone.

## Configuration

| Component | Field | Unit | Meaning |
|---|---|---|---|
| `power.standFast` | `specialPower` | power id | `u2050.Power_StandFast` |
| `power.standFast` | `seconds` | s | how long the doubling lasts, 30 |
| `standFast` | `target` | `health` or `dome` | what the marker doubles |

The factor is 2 (`STAND_FAST_FACTOR`). Hosted on the Command Hub; the markers sit on the walls and the Canopy. Content: `tools/content/archetypes/abilities.json` (`standFast`, and the marker on `hardline`, `projector`, `projectorPointDefense` and `domeShield`), `components.json`, `assignments.json` (capstone, `sharedTimer`), and the faction line in `docs/skins/2050/argent.json`. The science is `u2050.Science_StandFast`, made by the toolchain for a capstone no card names yet (`PowerMapEntry.capstone`).

## State

- `PlayerState.standFastUntil`: the first tick the power is over; saved with the players, hashed (tag 0x64) only while present.
- `StandFastMark.on`: whether the object is doubled now; saved, hashed (one byte) only while it is.
- `DomeShield.scale`: 2 while the dome is doubled; saved, hashed only while it is not 1. The dome's pool value and hit tick are rewritten at each edge so the refill carries on from the same moment.

No random draw; a doubling and a halving are exact in floating point.

## Tests

- `packages/sim/tests/combat/standFast.test.ts`: the edges one tick at a time (a wall made mid-effect, a wall at full and at half, a dome full and dented), enemy and ally untouched, a change of owner, a real Hardline made during the effect, the dome's events and view, the press refused without the science (`noScience`) and while recharging (`notReady`).
- `packages/sim/scenarios/u2050/generals/stand-fast.json`, run by `tools/content/tests/standFast.scenario.test.ts`: a Hardline wall, a Projector wall and a Canopy dome each survive fire that destroys or breaks the enemy's and the ally's (the same fire, 600 and 600), the numbers at the start (tick 3), during (150, 190) and at the end (901 and 902) are asserted, and a second volley leaves the dome dented at the end so the ratio is shown (1065 of 1200 becomes 532.5 of 600). Fails without the power, without the markers and with a timer that never ends (each named); a checkpoint before, during, one tick before the end and after restores to the same hashes.
- Not in the scenario: a wall made by a power has no name a scenario can read, so the wall made mid-effect and the end edge of a wall (a Hardline wall stands 20 s, the effect 30) are pinned in the unit test.
