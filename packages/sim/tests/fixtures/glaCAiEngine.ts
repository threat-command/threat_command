// `fixture:glaCAi`: the AI-vs-AI ruleset of WP-C. It is `fixture:skirmish` (the economies, the fuller plans `fx.AiUsa` / `fx.AiChina`, the map) with `fixture:gla` and WP-C's templates merged in by id (the
// first definition of an id wins, so the skirmish ids keep their meaning and its recorded worlds are untouched), plus the faction `fxgc.AiGlaWar`: the `fx.AiUsa` plan with the GLA script kinds added.
// It exists so that the new kinds run for thousands of ticks beside the real economy, the waves and the opposing AI.
import { realParts } from '../../src';
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { glaRuleset } from './gla';
import { glaTestFactories } from './glaTest';
import { extendWithC, glaCFactories } from './glaC';
import { skirmishRuleset } from './skirmishEngine';
import { demoControllers } from './skirmishController';

type Plan = NonNullable<RulesetInput['skirmishAi']>[number];
const step = (kind: string, ...args: unknown[]) => ({ kind, args });
const cmp = (c: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne') => ({ cmp: c });

function union<T extends { id: string }>(a: readonly T[] | undefined, b: readonly T[] | undefined): T[] {
  const have = new Set((a ?? []).map((x) => x.id));
  return [...(a ?? []), ...(b ?? []).filter((x) => !have.has(x.id))];
}

/** `fxgc.AiGlaWar`: the `fx.AiUsa` plan renamed, with one script per GLA kind that has something to observe in a long game. */
function glaWarPlan(from: Plan): Plan {
  const renamed = JSON.parse(JSON.stringify(from).split('fx.AiUsa').join('fxgc.AiGlaWar')) as { scripts: unknown[]; teams: { name: string }[] };
  const infantry = { team: { named: 'fxgc.AiGlaWar Wave Infantry' } };
  const script = (name: string, when: unknown[][], then: unknown[], over: Record<string, unknown> = {}) =>
    ({ name, active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 1, when, then, otherwise: [], ...over });
  renamed.scripts.push(
    script('GLA Fired', [[step('playerTriggeredSpecialPower', { player: 'this' }, 'fxgc.PowerHq')]], [step('incrementCounter', '_GLA_FIRED', 1)]),
    script('GLA Completed', [[step('playerCompletedSpecialPower', { player: 'this' }, 'fxgc.PowerHq')]], [step('incrementCounter', '_GLA_COMPLETED', 1)]),
    script('GLA Entered', [[step('teamEnteredAreaEntirely', infantry, { area: 'enemyInner' }, 3)]], [step('incrementCounter', '_GLA_ENTERED', 1)]),
    script('GLA Stealthy', [[step('teamSomeHaveObjectStatus', infantry, 'stealthed')]], [step('incrementCounter', '_GLA_STEALTHY', 1)]),
    script('GLA Random', [[step('timerExpired', '_GLA_T'), step('counter', '_ESCALATION', cmp('ge'), 1)]], [step('incrementCounter', '_GLA_RANDOM', 1), step('setRandomTimer', '_GLA_T', 90, 300)]),
    script('GLA Random start', [[step('always')]], [step('setRandomMsecTimer', '_GLA_T', 90, 300)], { oneShot: true }),
  );
  return renamed as unknown as Plan;
}

export function glaCAiRuleset(): RulesetInput {
  const s = skirmishRuleset();
  const g = glaRuleset();
  const merged: RulesetInput = {
    ...s,
    objects: union(s.objects, g.objects),
    weapons: union(s.weapons, g.weapons),
    armors: union(s.armors, g.armors),
    locomotors: union(s.locomotors, g.locomotors),
    upgrades: union(s.upgrades, g.upgrades),
    sciences: union(s.sciences, g.sciences),
    commandSets: union(s.commandSets, g.commandSets),
    commands: union(s.commands, g.commands),
    factions: union(s.factions, g.factions),
    specialPowers: union(s.specialPowers, g.specialPowers),
    skirmishAi: union(s.skirmishAi, g.skirmishAi),
    gameData: { ...(s.gameData ?? {}), maxTunnelCapacity: 10 } as RulesetInput['gameData'],
  };
  const withC = extendWithC(merged);
  const usa = (withC.skirmishAi ?? []).find((p) => p.id === 'fx.AiUsa') as Plan;
  return {
    ...withC,
    factions: [...(withC.factions ?? []), { id: 'fxgc.AiGlaWar', side: 'fx.gla', playable: true, startMoney: 0, startingBuilding: 'fx.CommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [], purchaseScienceSets: [], powerShortcutSet: null }],
    skirmishAi: [...(withC.skirmishAi ?? []), glaWarPlan(usa)],
  };
}

export const glaCAiParts: EnginePartsProvider = (map, content) => {
  // persist: setup - the engine parts, made once
  const real = realParts(map, content);
  return {
    ...real,
    factories: [...real.factories, ...glaTestFactories, ...glaCFactories],
    controllers: (player, config, world) => real.controllers?.(player, config, world) ?? demoControllers(player, config, world),
  };
};
