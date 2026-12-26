// `fixture:bridge` with the real engine parts (the CLI loads this file for `"pack": "fixture:bridge"`, tests import it directly): `fixture:base` and its construction
// additions (the dozer) plus the bridge templates of tests/fixtures/bridge.ts.
import { realParts } from '../../src';
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { extendWithBridge } from './bridge';
import { baseRuleset } from './baseEngine';

export const bridgeParts: EnginePartsProvider = realParts;
export const bridgeRuleset = (): RulesetInput => extendWithBridge(baseRuleset());
