# Component: `ai.hackInternet` (`docs/components/hack-internet.md`)

**Owner:** WP-C · **Status:** ported · **Phase:** normal (processes `held`)
**Zero Hour module:** `HackInternetAIUpdate` (`HackInternetAIUpdate.cpp:62-605`) · **Plan:** `docs/plans/milestone-6b.md` 5.10

## What it does

The Hacker's money. The `hackInternet` command (or `container.internetHack`, which gives it to every rider) makes the unit unpack, then hack: its player gets cash and the hacker experience on a timer until another order comes.

## Configuration (`AiHackInternetConfig`)

The AI common fields, `unpackTime`, `packTime`, `cashUpdateDelay`, `cashUpdateDelayFast` (inside a building), `regularCashAmount` / `veteranCashAmount` / `eliteCashAmount` / `heroicCashAmount`, `xpPerCashUpdate`, `packUnpackVariationFactor` (0.5 on the Hacker). Live content: `restart`.

## Behaviour

- R1 *States:* UNPACKING (`unpackTime` x random in [1 - f, 1 + f]) -> HACKING -> PACKING (`packTime`, nothing inside a building) -> idle. The AI is parked meanwhile.
- R2 *Cash:* HACKING counts `cashUpdateDelay` (fast delay inside) down one a tick and pays on the next: a period of delay + 1. The amount is the level's; an entry of 0 falls through to the next lower level, and 1 if all are 0. Money reason `hack`; `xpPerCashUpdate` experience. A hacked (`DISABLED_HACKED`) hacker earns nothing.
- R3 *Orders.* A command during HACKING or PACKING waits for the pack-up and is carried out then (HACKING starts the pack); during UNPACKING it replaces the state.
- R4 *Internet Center:* a rider that goes into a `container.internetHack` starts at once (`onContained`); a subdued center's hackers restart when the subdual ends.

## Vectors

`tests/ai/hackInternet.test.ts`; with the variation off the first cash is at order step + 219 + 60 + 1 (+ 1 for the scenario's delay) and every 61 ticks after; scenario `m6b-c-hackers` (5,000 -> 5,005 at tick 290, 5,010 at 351).
