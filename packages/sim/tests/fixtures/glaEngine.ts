// `fixture:gla` with the real engine parts plus the stand-in test modules (the CLI loads this file for `"pack": "fixture:gla"`, tests import it directly).
// The work packages extend the ruleset with `extendWith<X>` functions in tests/fixtures/gla{A,B,C,D}.ts that only add; they are applied here in order (none exist in phase 0).
import { realParts } from '../../src';
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { glaRuleset as rawGlaRuleset } from './gla';
import { extendWithB } from './glaB';
import { glaTestFactories } from './glaTest';

export const glaParts: EnginePartsProvider = (map, content) => {
  const real = realParts(map, content);
  return { ...real, factories: [...real.factories, ...glaTestFactories] };
};
export const glaRuleset = (): RulesetInput => extendWithB(rawGlaRuleset());
