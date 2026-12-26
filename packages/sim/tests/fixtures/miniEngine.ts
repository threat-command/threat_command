// Engine parts for `fixture:mini` scenarios: the real engine (combat, physics, locomotion, pathfinder) over the small
// synthetic ruleset in mini.ts. The AI-level unit tests keep the contract stand-ins in aiFakes.ts instead.

import { realParts } from '../../src';
import type { EnginePartsProvider } from '../../src';
import { miniRuleset } from './mini';

export const miniParts: EnginePartsProvider = realParts;

export { miniRuleset };
