# Auto find healing (`docs/components/auto-find-healing.md`)

**Owner:** WP-C (Milestone 6) · **Status:** ported · **Phase:** normal
**Zero Hour module:** `AutoFindHealingUpdate` (`GeneralsMD/Code/GameEngine/Source/GameLogic/Object/Update/AutoFindHealingUpdate.cpp:80-150; Common/RTS/ActionManager.cpp:331-379 (`canGetHealedAt`)`) · **Plan:** `docs/plans/milestone-6.md` sections 4.1, 7.3

## What it does

An idle, damaged infantry unit of a computer player walks into the nearest heal pad (a barracks) within a scan range.

## Configuration (`gen.rules/3` component config, converted by `convertUnits`)

| Field | Unit | Meaning |
|---|---|---|
| `scanRateMs` -> `scanRateTicks` | ticks | scan period (stock 300 ms = 9 ticks) |
| `scanRange` | world units | centre distance |
| `neverHeal` | fraction | health strictly above this share of max: stay |
| `alwaysHeal` | fraction | read by EA only in dead code after a return: no effect |

## State

`nextScan` (hashed `i32`).

## Behaviour

- **F1** A human player's units are left alone.
- **F2** One scan per scan rate: a counter counts down each tick and is reloaded with the rate at a scan.
- **F3** Stay when `health > maxHealth * neverHeal` or the AI is not idle.
- **F4** Target: the closest object of kind `healPad` within range (any owner); it must pass `canGetHealedAt`: an ally, alive, neither side under construction, not sold, the unit is infantry, not at full health. Then `ai.enter(pad, 'ai')`.

## Interactions

Reads `World.players[owner].type`, `AiSlot.isIdle` / `enter`, the partition.

## Vectors

Tests `tests/contain/healContain.test.ts` AF1-AF5 (95 percent edge: 114 of 120 goes, 115 stays).

## Not covered

The shroud test of `canGetHealedAt`.
