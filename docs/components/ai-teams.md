# AI teams (`docs/components/ai-teams.md`)

**Owner:** WP-A · **Status:** implemented · **Code:** `aiplayer/teams/index.ts`, `aiplayer/behaviours/index.ts`, `aiplayer/enemy.ts`, `aiplayer/priority.ts`
**Zero Hour modules:** `AIPlayer.cpp` (1384-1845), `Team.cpp`, `AISkirmishPlayer.cpp` (485-561) · **Plan:** `docs/plans/milestone-6.md` section 7.1; mutations 10, 11

## Behaviour

- **Selection** (`selectTeamToBuild`). A prototype is a candidate when its production condition holds, it is under `MaxInstances` (mutation 11), none of it is already queued, and it can be built now (roster, prerequisites, a factory). The highest priority wins; among equals one is drawn with `ctx.rng.int(0, n - 1)` in prototype order (mutation 10). An auto-reinforced team of higher priority that lost a unit is served first (`selectTeamToReinforce`).
- **Money.** A team starts only when `money >= trunc(TeamResourcesToStart x sum(cost) x (min + max) / 2)` (stock 0.1).
- **Work orders.** Required units first, then optional up to the maximum; each order trains at a factory (`findFactory`, one train per factory per tick) or is satisfied by `tryToRecruit` (the nearest unit from the default team or an active recruitable team of lower priority, within `maxRecruitRadius`).
- **Ready queue.** A team whose required orders are done is activated after all required members are present, or after the 60 s (1800-tick) ready timeout with what it has; a team that cannot fill within its queue time-out is disbanded.
- **Priority.** A success raises the prototype priority by `successIncrease`, a failure lowers it by `failureDecrease`.
- **Instances** are kept newest first. Members are claimed when they appear (`onNewObject`); a unit belongs to one team.
- **Idle** is the unit AI's idle state only (a guarding unit is not idle); a unit that has not moved for 150 ticks counts as idle (watchdog). 2050 factions: a loaded carrier that unpacks (Kiln's Wave Hive) and is waiting for its path does not run that clock, so a launch sequence no longer steps past its move while the Hive has not started (`awaitingCarrierPath`; the wait is bounded by the pathfinder). Test: `packages/sim/tests/aiplayer/hiveLaunch.test.ts`.
- **Orders.** `behaviours/index.ts` turns team actions into commands: `guardArea`, `hunt`, `attackArea`, `followPath` along `<label><enemyStart + 1>` (enemy start = the start waypoint nearest the enemy's command centre), `move`, `stop`, merging, `setAttackPriority`.
- **Enemy.** Re-acquired every 150 ticks: the enemy whose structures lie closest to our base centre; a crippled one (no units or no producer) counts as very far.
- **Attack priority** (`priority.ts`). `chooseVictim`: nearest first, skip priority 0, discount `trunc(distance / 100)`, keep the best discounted priority, ties to the higher raw priority. `chooseSquadVictim`: easy random, normal closest, hard first (hard for human orders); vector-tested, not wired.

## Vectors

`tests/aiplayer/teams.test.ts`, `tests/aiplayer/integration.test.ts` (launch cadence 270 / 90 / 630 ticks, first team composition, enemy choice), `tests/ai/hunt.test.ts` (priority and squad victim).
