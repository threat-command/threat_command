# Component: `power.cashBounty` (`docs/components/cash-bounty.md`)

**Owner:** WP-A · **Plan:** `docs/plans/milestone-gla.md` 3.2, 5.13
**Zero Hour module:** CashBountyPower (`src/power/modules/cashBounty.ts`)

A passive power. The module is inert on its own; it keeps the share on the player (`PlayerState.cashBountyPercent`) when its science is granted, and `refreshCashBounty` only ever raises it, so the highest owned level applies (Cash Bounty 1/2/3 = 5/10/20 percent in the stock data).

On a kill, `doBountyForKill` (called from `combat/body.ts` after the skill points) pays the killer's player `ceil(cost * share)`, with the share held as float32 (`bountyFraction`), when the victim belongs to an enemy. Money reason `bounty`; event `cashBounty`.

Tests: `tests/power/cashBounty.test.ts`; scenarios `gla-a-cash-bounty`, `-1`, `-2`, `-3`. Mutations: `scripts/gla-a-mutations.mjs` (named per behaviour).
