// `fixture:skirmish` with the real engine parts (the CLI loads this file for `"pack": "fixture:skirmish"`, tests import it directly).
// Each work package adds its templates with an `extendWith<X>` function (tests/fixtures/skirmish<X>.ts) that only adds; they are applied here in order.
// The demo controller answers the players the real controller factory leaves without one (see skirmishController.ts).
import { realParts } from '../../src';
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { skirmishRuleset as rawSkirmishRuleset } from './skirmish';
import { extendWithA } from './skirmishA';
import { extendWithB } from './skirmishB';
import { extendWithC } from './skirmishC';
import { extendWithD } from './skirmishD';
import { demoControllers } from './skirmishController';

export const skirmishParts: EnginePartsProvider = (map, content) => {
  // persist: setup - the engine parts, made once
  const real = realParts(map, content);
  return {
    ...real,
    controllers: (player, config, world) => real.controllers?.(player, config, world) ?? demoControllers(player, config, world),
  };
};
export const skirmishRuleset = (): RulesetInput => extendWithD(extendWithC(extendWithB(extendWithA(rawSkirmishRuleset()))));
