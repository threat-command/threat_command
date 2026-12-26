// `fixture:m6bC`: the phase 0 `fixture:m6b` plus WP-C's templates (tests/fixtures/m6bC.ts) with the real engine parts, the kernel's test module and `fxc.ability`.
import { realParts } from '../../src';
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { extendWithCUnits, fxcFactories } from './m6bC';
// the raw phase 0 ruleset: the other packages' fixtures (m6bEngine applies A, B, C, D) are not part of WP-C's recorded worlds
import { m6bRuleset as phase0Ruleset } from './m6b';
import { fxPowerFactory } from './m6bPower';

export const m6bCParts: EnginePartsProvider = (map, content) => {
  const real = realParts(map, content);
  return { ...real, factories: [...real.factories, fxPowerFactory, ...fxcFactories] };
};
export const m6bCRuleset = (): RulesetInput => extendWithCUnits(phase0Ruleset());
