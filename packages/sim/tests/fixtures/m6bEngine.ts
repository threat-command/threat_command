// `fixture:m6b` with the real engine parts plus the kernel's test module (the CLI loads this file for `"pack": "fixture:m6b"`, tests import it directly).
// The work packages extend the ruleset with `extendWith<X>` functions in tests/fixtures/m6b{A,B,C,D}.ts that only add; they are applied here in order.
import { realParts } from '../../src';
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { m6bRuleset as rawM6bRuleset } from './m6b';
import { extendWithA } from './m6bA';
import { extendWithB } from './m6bB';
import { extendWithC } from './m6bC';
import { extendWithD } from './m6bD';
import { fxPowerFactory } from './m6bPower';

export const m6bParts: EnginePartsProvider = (map, content) => {
  const real = realParts(map, content);
  return { ...real, factories: [...real.factories, fxPowerFactory] };
};
export const m6bRuleset = (): RulesetInput => extendWithD(extendWithC(extendWithB(extendWithA(rawM6bRuleset()))));
