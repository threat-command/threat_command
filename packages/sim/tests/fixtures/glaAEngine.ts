// `fixture:glaA`: `fixture:gla` plus work package A's templates (tests/fixtures/glaA.ts), with the real engine parts and the stand-in test modules. The CLI loads this file for `"pack": "fixture:glaA"`.
// A separate pack, not an edit of `fixture:gla`: the state hash covers the content, so adding templates to `fixture:gla` would move every recorded hash of the phase 0 scenarios.
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { glaParts } from './glaEngine';
import { glaRuleset as rawGlaRuleset } from './gla';
import { extendWithA } from './glaA';

export const glaAParts: EnginePartsProvider = glaParts;
export const glaARuleset = (): RulesetInput => extendWithA(rawGlaRuleset());
