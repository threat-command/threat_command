// `fixture:basec` (fixture:base plus WP-C's additions) with the real engine parts: the CLI loads this file for `"pack": "fixture:basec"`.
import { realParts } from '../../src';
import type { EnginePartsProvider } from '../../src';
import { baseCRuleset } from './baseC';

export const baseCParts: EnginePartsProvider = realParts;
export { baseCRuleset };
