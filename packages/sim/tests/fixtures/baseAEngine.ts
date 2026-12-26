// `fixture:baseA` with the real engine parts (the CLI loads this file for `"pack": "fixture:baseA"`): `fixture:base` plus WP-A's templates.
import { realParts } from '../../src';
import type { EnginePartsProvider } from '../../src';
import { baseARuleset } from './baseA';

export const baseAParts: EnginePartsProvider = realParts;
export { baseARuleset };
