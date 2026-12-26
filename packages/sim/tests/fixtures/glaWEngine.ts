// `fixture:glaW`: the worker economy under the skirmish AI (GLA integration). It is `fixture:skirmish` (the economy, the supply dock, the AI machinery and map) with `fixture:glaA`'s templates merged
// in by id (the first definition of an id wins), plus:
//   fxgw.Hq        a command centre that trains a worker (fxg.WorkerA) and whose exit is the supply-centre exit, as the GLA Command Center's is: whatever it makes is sent gathering
//   fxgw.AiGla     the faction (start: the Hq and no worker; the Stash is placed by the scenario) and its plan: it has a Supply Stash from the start and builds a Barracks, a Stinger Site, a Demo Trap and a second Barracks; Normal gatherers 2 (so each stash wants 3)
// It exists for `synthetic/gla-ai-worker-split` and `tests/aiplayer`: the AI needs a free dozer while every worker it has is gathering.
import { realParts } from '../../src';
import type { EnginePartsProvider, RulesetInput } from '../../src';
import { glaARuleset } from './glaAEngine';
import { glaTestFactories } from './glaTest';
import { skirmishRuleset } from './skirmishEngine';

type Obj = NonNullable<RulesetInput['objects']>[number];
type Plan = NonNullable<RulesetInput['skirmishAi']>[number];

function union<T extends { id: string }>(a: readonly T[] | undefined, b: readonly T[] | undefined): T[] {
  const have = new Set((a ?? []).map((x) => x.id));
  return [...(a ?? []), ...(b ?? []).filter((x) => !have.has(x.id))];
}
const step = (kind: string, ...args: unknown[]) => ({ kind, args });
const cmp = (c: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne') => ({ cmp: c });
const script = (name: string, when: unknown[][], then: unknown[], over: Record<string, unknown> = {}) =>
  ({ name, active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delaySeconds: 0, when, then, otherwise: [], ...over });

function workerPlan(faction: string): Plan {
  return {
    id: faction,
    sideInfo: { gatherers: { easy: 2, normal: 2, hard: 2 }, baseDefense: null, skillSets: [] },
    buildList: [
      { template: 'fxgw.Hq', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
      { template: 'fxg.StashA', pos: { x: -106, y: -35 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: true, automatic: false },
      { template: 'fxg.BarracksV', pos: { x: 0, y: 120 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false },
      { template: 'fxg.StingerSite', pos: { x: -120, y: -92 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false },
      { template: 'fxg.TrapA', pos: { x: 106, y: -106 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false },
      { template: 'fxg.BarracksV', pos: { x: -99, y: -184 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false },
    ],
    teams: [],
    scripts: [
      script('Build barracks', [[step('hasObjectCount', 'fxg.BarracksV', cmp('lt'), 1)]], [step('buildBuilding', 'fxg.BarracksV')], { delaySeconds: 2 }),
      script('Build stinger site', [[step('builtByPlayer', 'fxg.BarracksV', cmp('ge'), 1), step('hasObjectCount', 'fxg.StingerSite', cmp('lt'), 1)]], [step('buildBuilding', 'fxg.StingerSite')], { delaySeconds: 2 }),
      script('Build trap', [[step('builtByPlayer', 'fxg.StingerSite', cmp('ge'), 1), step('hasObjectCount', 'fxg.TrapA', cmp('lt'), 1)]], [step('buildBuilding', 'fxg.TrapA')], { delaySeconds: 45 }),
      script('Build barracks 2', [[step('builtByPlayer', 'fxg.TrapA', cmp('ge'), 1), step('hasObjectCount', 'fxg.BarracksV', cmp('lt'), 2)]], [step('buildBuilding', 'fxg.BarracksV')], { delaySeconds: 30 }),
    ],
    objectLists: [],
    attackPrioritySets: [],
    unsupported: [],
  } as unknown as Plan;
}

export function glaWRuleset(): RulesetInput {
  const s = skirmishRuleset();
  const g = glaARuleset();
  const hq = JSON.parse(JSON.stringify((s.objects ?? []).find((o) => o.id === 'fx.CommandCenter'))) as Obj;
  const cc: Obj = {
    ...hq,
    id: 'fxgw.Hq',
    commandSet: 'fxgw.HqSet',
    components: [
      ...(hq.components ?? []).filter((c) => c.type === 'production' || c.key === 'body' || c.type === 'body.structure' || c.type === 'death.destroy'),
      { key: 'exit', type: 'productionExit.supplyCenter', config: { unitCreatePoint: { x: 30, y: 0, z: 0 }, naturalRallyPoint: { x: 60, y: 0, z: 0 }, grantTemporaryStealthMs: 0 } },
    ],
  };
  const merged: RulesetInput = {
    ...s,
    ...(g.objectCreationLists !== undefined || s.objectCreationLists !== undefined ? { objectCreationLists: union(s.objectCreationLists, g.objectCreationLists) } : {}),
    ...(g.crates !== undefined || s.crates !== undefined ? { crates: union(s.crates, g.crates) } : {}),
    objects: [...union(s.objects, g.objects), cc],
    weapons: union(s.weapons, g.weapons),
    armors: union(s.armors, g.armors),
    locomotors: union(s.locomotors, g.locomotors),
    upgrades: union(s.upgrades, g.upgrades),
    sciences: union(s.sciences, g.sciences),
    commandSets: [...union(s.commandSets, g.commandSets), { id: 'fxgw.HqSet', slots: [{ slot: 1, command: 'fxgw.CmdBuildWorker' }] }],
    commands: [...union(s.commands, g.commands), { id: 'fxgw.CmdBuildWorker', action: 'unitBuild', object: 'fxg.WorkerA', upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [] } as never],
    factions: [...union(s.factions, g.factions), { id: 'fxgw.AiGla', side: 'fx.gla', playable: true, startMoney: 0, startingBuilding: 'fxgw.Hq', startingUnits: [], intrinsicSciences: [], purchaseScienceSets: [], powerShortcutSet: null } as never],
    specialPowers: union(s.specialPowers, g.specialPowers),
    skirmishAi: [...union(s.skirmishAi, g.skirmishAi), workerPlan('fxgw.AiGla')],
    gameData: { ...(s.gameData ?? {}), maxTunnelCapacity: 10 } as RulesetInput['gameData'],
  };
  return merged;
}

export const glaWParts: EnginePartsProvider = (map, content) => {
  const real = realParts(map, content);
  return { ...real, factories: [...real.factories, ...glaTestFactories] };
};
