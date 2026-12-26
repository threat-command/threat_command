// `fixture:base` with the real engine parts (the CLI loads this file for `"pack": "fixture:base"`, tests import it directly).
// Each work package adds its templates with an `extendWith<X>` function (tests/fixtures/base<X>.ts) that only adds; they are applied here in order.
import { realParts } from '../../src';
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { baseRuleset as rawBaseRuleset } from './base';
import { extendWithB } from './baseB';

export const baseParts: EnginePartsProvider = realParts;
export const baseRuleset = (): RulesetInput => extendWithB(rawBaseRuleset());
