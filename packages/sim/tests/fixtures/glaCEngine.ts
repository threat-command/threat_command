// `fixture:glaC`: `fixture:gla` plus WP-C's templates (tests/fixtures/glaC.ts) with the real engine parts and the phase 0 stand-in modules (the AI plan is `glaCPlan.ts`).
import { realParts } from '../../src';
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { glaRuleset as phase0Ruleset } from './gla';
import { glaTestFactories } from './glaTest';
import { extendWithC, glaCFactories } from './glaC';

export const glaCParts: EnginePartsProvider = (map, content) => {
  const real = realParts(map, content);
  return { ...real, factories: [...real.factories, ...glaTestFactories, ...glaCFactories] };
};
export const glaCRuleset = (): RulesetInput => extendWithC(phase0Ruleset());
