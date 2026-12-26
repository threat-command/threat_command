// Owner: WP-D (stub from Milestone 6b phase 0). What the importer and client tests need beyond `fixture:m6b` (the purchase-science command sets and the promotion panel's factions), ADDED to it
// (never an edit of `m6b.ts`): spread the ruleset you are given and append. `m6bEngine.ts` applies A, B, C, D in that order.
import type { RulesetInput } from '../../src';

export const extendWithD = (ruleset: RulesetInput): RulesetInput => ({ ...ruleset });
