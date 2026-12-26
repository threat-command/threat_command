// WP-A's additions to `fixture:skirmish` (milestone 6, the skirmish AI): what the AI scenarios and tests need beyond the phase 0 plan, only added, never edited.
//   - dozer buttons for every structure the AI builds (the base dozer set only knows the USA ones): `fx.DozerSet` gets the China structures, the Patriot and the AI supply centres
//     (a command set is not part of any state hash, so no existing scenario changes);
//   - `fx.zAiSupplyCenter` / `fx.zAiChinaSupplyCenter` (the `z` sorts them after every phase 0 template: the compiler orders templates by id and an object's state hash holds its
//     template index, so a name that sorted earlier would shift every recorded hash): supply centres that can train their side's harvester (production, exit and a command set), spawning the free one as the base ones do;
//   - two more factions, `fx.AiUsa` and `fx.AiChina`, with a fuller skirmish plan in the engine vocabulary of docs/components/skirmish-ai.md: money gift, escalation per difficulty,
//     a build order (power, supply centre by the warehouse, barracks, war factory, a second power plant, a front defence, an upgrade), waves with a launch flag, two teams per side,
//     and the attack sequence (move to the approach path, follow it, hunt). The numbers are literal and small, so a scenario runs in a few thousand ticks; each scenario states the
//     arithmetic of its expectations in its description.

import type { RulesetInput } from '../../src';

type Obj = NonNullable<RulesetInput['objects']>[number];

const ARMOR = 'fx.BaseArmor';
const p3 = (x: number, y: number, z = 0) => ({ x, y, z });
const body = (hp: number) => ({ key: 'body', type: 'body.structure', config: { maxHealth: hp, initialHealth: hp, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } });
const die = { key: 'die', type: 'death.destroy', config: {} };
const exitDefault = { key: 'exit', type: 'productionExit.default', config: { unitCreatePoint: p3(30, 0), naturalRallyPoint: p3(60, 0), useSpawnRallyPoint: false } };
/** EA `SupplyCenterProductionExitUpdate`: what leaves a supply centre (its free harvester included) is forced into the wanting state and starts gathering. */
const exitSupplyCenter = { key: 'exit', type: 'productionExit.supplyCenter', config: { unitCreatePoint: p3(30, 0), naturalRallyPoint: p3(60, 0), useSpawnRallyPoint: false } };
const production = { key: 'production', type: 'production', config: { maxQueueEntries: 9, numDoorAnimations: 0, doorOpeningTimeMs: 0, doorWaitOpenTimeMs: 0, doorCloseTimeMs: 0, constructionCompleteDurationMs: 0, quantityModifiers: [], disabledTypesToProcess: ['held'] } };
const dockGeometry = { start: p3(-40, 0), action: p3(0, 0), end: p3(40, 0), waiting: [p3(-60, 20), p3(-60, -20)] };
const cmd = (id: string, action: string, extra: Record<string, unknown> = {}) => ({ id, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options: [], ...extra });

const OUR_CENTERS = ['fx.zAiSupplyCenter', 'fx.zAiChinaSupplyCenter'];
function withSupplyPrerequisite(o: Obj): Obj {
  return { ...o, prerequisites: (o.prerequisites ?? []).map((p) => ('anyOfObjects' in p && p.anyOfObjects.some((x) => x.endsWith('SupplyCenter')) ? { ...p, anyOfObjects: [...p.anyOfObjects, ...OUR_CENTERS] } : p)) };
}

function supplyCenter(id: string, harvester: string, set: string): Obj {
  return {
    id,
    geometry: { shape: 'box', majorRadius: 25, minorRadius: 25, height: 30 },
    vision: { range: 200 },
    armorSets: [{ key: '', conditions: [], armor: ARMOR }],
    buildCompletion: 'placedByPlayer',
    cost: { money: 1500, buildTimeSec: 20, refund: 400 },
    buildable: 'yes',
    energy: { production: -1, bonus: 0 },
    factoryExitWidth: 30,
    commandSet: set,
    kinds: ['selectable', 'structure'],
    components: [
      body(800),
      production,
      exitSupplyCenter,
      { key: 'dock', type: 'dock.supplyCenter', config: { numberApproachPositions: 2, allowsPassthrough: false, geometry: dockGeometry, grantTemporaryStealthMs: 0 } },
      { key: 'create', type: 'onCreate.supplyCenter', config: {} },
      { key: 'free', type: 'spawn', config: { slavesHaveFreeWill: true, spawnedRequireSpawner: false, spawnNumber: 1, spawnReplaceDelayMs: 0, spawnTemplates: [harvester], oneShot: true, canReclaimOrphans: false, aggregateHealth: false, exitByBudding: false, initialBurst: 1 } },
      die,
    ],
  };
}

// ── the AI plan ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const step = (kind: string, ...args: unknown[]) => ({ kind, args });
const cmp = (c: 'lt' | 'le' | 'eq' | 'ge' | 'gt' | 'ne') => ({ cmp: c });
const ALL = ['easy', 'normal', 'hard'];

interface Names { commandCenter: string; power: string; supply: string; barracks: string; warFactory: string; infantry: string; heavy: string }

type ScriptInput = {
  name: string; active: boolean; oneShot: boolean; difficulties: string[]; subroutine: boolean; delaySeconds: number;
  when: ReturnType<typeof step>[][]; then: ReturnType<typeof step>[]; otherwise: ReturnType<typeof step>[];
};

const script = (name: string, over: Partial<ScriptInput> & Pick<ScriptInput, 'when' | 'then'>): ScriptInput => ({
  name, active: true, oneShot: false, difficulties: ALL, subroutine: false, delaySeconds: 0, otherwise: [], ...over,
});

/** The team's own wave script of each difficulty: set the wave flag at an escalation level, launch it every period, clear the launch flag a second later. */
export const AI_PLAN = {
  /** Escalation: +1 every `periodSeconds`. */
  escalationSeconds: { easy: 20, normal: 10, hard: 10 },
  /** The wave flag rises when the escalation counter reaches this. */
  waveAt: { easy: 5, normal: 3, hard: 1 },
  /** The launch flag is raised this often once the wave flag is up. */
  launchSeconds: { easy: 21, normal: 9, hard: 3 },
  gift: 2200,
} as const;

function aiPlan(faction: string, n: Names): NonNullable<RulesetInput['skirmishAi']>[number] {
  const scripts: ScriptInput[] = [
    script('Give AI Money', { oneShot: true, when: [[step('always')]], then: [step('giveMoney', AI_PLAN.gift)] }),
    script('Escalation Easy', { difficulties: ['easy'], delaySeconds: AI_PLAN.escalationSeconds.easy, when: [[step('always')]], then: [step('incrementCounter', '_ESCALATION', 1)] }),
    script('Escalation Normal', { difficulties: ['normal'], delaySeconds: AI_PLAN.escalationSeconds.normal, when: [[step('always')]], then: [step('incrementCounter', '_ESCALATION', 1)] }),
    script('Escalation Hard', { difficulties: ['hard'], delaySeconds: AI_PLAN.escalationSeconds.hard, when: [[step('always')]], then: [step('incrementCounter', '_ESCALATION', 1)] }),
    // base: power first, then the supply centre (by the warehouse) and barracks once a power plant stands, the war factory once there is a supply centre
    script('Build Power', { delaySeconds: 2, when: [[step('hasObjectCount', n.power, cmp('lt'), 1)]], then: [step('buildBuilding', n.power)] }),
    script('Build Supply Center', { oneShot: true, delaySeconds: 2, when: [[step('builtByPlayer', n.power), step('hasObjectCount', n.supply, cmp('lt'), 1)]], then: [step('buildSupplyCenter', n.supply, 10000)] }),
    script('Build Barracks', { delaySeconds: 2, when: [[step('builtByPlayer', n.power), step('hasObjectCount', n.barracks, cmp('lt'), 1)]], then: [step('buildBuilding', n.barracks)] }),
    script('Build War Factory', { delaySeconds: 2, when: [[step('builtByPlayer', n.supply), step('hasObjectCount', n.warFactory, cmp('lt'), 1)]], then: [step('buildBuilding', n.warFactory)] }),
    script('Build More Power', { delaySeconds: 2, when: [[step('builtByPlayer', n.warFactory), step('powerPercent', cmp('lt'), 100), step('hasObjectCount', n.power, cmp('lt'), 2)]], then: [step('buildBuilding', n.power)] }),
    script('Build Defense', { oneShot: true, delaySeconds: 2, when: [[step('counter', '_ESCALATION', cmp('ge'), 4), step('credits', 1200, cmp('le'))]], then: [step('buildDefenseFront')] }),
    script('Upgrade Supply Lines', { oneShot: true, delaySeconds: 5, when: [[step('credits', 3000, cmp('le'))]], then: [step('buildUpgrade', 'fx.UpgradeSupplyLines')] }),
    // waves
    script('Wave Set Easy', { difficulties: ['easy'], oneShot: true, delaySeconds: 5, when: [[step('counter', '_ESCALATION', cmp('ge'), AI_PLAN.waveAt.easy)]], then: [step('setFlag', '_ATTACK_WAVE', true)] }),
    script('Wave Set Normal', { difficulties: ['normal'], oneShot: true, delaySeconds: 5, when: [[step('counter', '_ESCALATION', cmp('ge'), AI_PLAN.waveAt.normal)]], then: [step('setFlag', '_ATTACK_WAVE', true)] }),
    script('Wave Set Hard', { difficulties: ['hard'], oneShot: true, delaySeconds: 5, when: [[step('counter', '_ESCALATION', cmp('ge'), AI_PLAN.waveAt.hard)]], then: [step('setFlag', '_ATTACK_WAVE', true)] }),
    script('Wave Execute Easy', { difficulties: ['easy'], delaySeconds: AI_PLAN.launchSeconds.easy, when: [[step('flag', '_ATTACK_WAVE', true)]], then: [step('setFlag', '_LAUNCH_ATTACK', true)] }),
    script('Wave Execute Normal', { difficulties: ['normal'], delaySeconds: AI_PLAN.launchSeconds.normal, when: [[step('flag', '_ATTACK_WAVE', true)]], then: [step('setFlag', '_LAUNCH_ATTACK', true)] }),
    script('Wave Execute Hard', { difficulties: ['hard'], delaySeconds: AI_PLAN.launchSeconds.hard, when: [[step('flag', '_ATTACK_WAVE', true)]], then: [step('setFlag', '_LAUNCH_ATTACK', true)] }),
    script('Launch Clear', { delaySeconds: 1, when: [[step('flag', '_LAUNCH_ATTACK', true)]], then: [step('setFlag', '_LAUNCH_ATTACK', false)] }),
    // team production conditions (conditions only), on-create and hook scripts
    script('Infantry Wave Condition', { subroutine: true, when: [[step('flag', '_ATTACK_WAVE', true)]], then: [] }),
    script('Tank Wave Condition', { subroutine: true, when: [[step('flag', '_ATTACK_WAVE', true), step('hasObjectCount', n.warFactory, cmp('ge'), 1)]], then: [] }),
    script('Guard Inner', { subroutine: true, when: [[step('always')]], then: [step('teamGuardArea', { team: 'this' }, { area: 'myInner' })] }),
    script('Attack Hook', { subroutine: true, oneShot: true, when: [[step('flag', '_LAUNCH_ATTACK', true), step('teamHasUnits', { team: 'this' })]], then: [step('teamExecuteSequentialScript', { team: 'this' }, 'Attack Sequence')] }),
    script('Attack Sequence', {
      subroutine: true,
      when: [[step('always')]],
      then: [step('teamMoveToApproachPath', { team: 'this' }, 'Center'), step('teamFollowPath', { team: 'this' }, 'Center', false), step('teamHunt', { team: 'this' })],
    }),
  ];
  const team = (name: string, unit: string, min: number, max: number, extra: Record<string, unknown>) => ({
    name, units: [{ template: unit, min, max }], priority: 5, successIncrease: 1, failureDecrease: 1, maxInstances: 1, productionCondition: 'Infantry Wave Condition',
    onCreate: 'Guard Inner', genericHooks: ['Attack Hook'], initialIdleFrames: 0, autoReinforce: false, recruitable: true, executeActionsOnCreate: false, aggressiveness: 0, ...extra,
  });
  return {
    id: faction,
    sideInfo: { gatherers: { easy: 1, normal: 2, hard: 2 }, baseDefense: 'fx.Patriot', skillSets: [] },
    buildList: [
      { template: n.commandCenter, pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
      { template: n.power, pos: { x: 100, y: 0 }, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: false },
      { template: n.barracks, pos: { x: -100, y: 0 }, angleDeg: 180, rebuilds: 0, initiallyBuilt: false, automatic: false },
      { template: n.warFactory, pos: { x: 0, y: 110 }, angleDeg: 270, rebuilds: 0, initiallyBuilt: false, automatic: false },
      { template: n.power, pos: { x: 100, y: 60 }, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: false },
    ],
    teams: [
      team(`${faction} Wave Infantry`, n.infantry, 2, 3, { priority: 5, maxInstances: 2 }),
      team(`${faction} Wave Tanks`, n.heavy, 1, 1, { priority: 8, productionCondition: 'Tank Wave Condition', autoReinforce: true, recruitable: false }),
    ],
    scripts,
    objectLists: [{ name: 'Defenders', templates: [n.infantry, n.heavy] }],
    attackPrioritySets: [{ name: 'Base', defaultPriority: 1, entries: [{ template: n.power, priority: 3 }, { template: n.barracks, priority: 2 }] }],
    unsupported: [],
  } as unknown as NonNullable<RulesetInput['skirmishAi']>[number];
}

/** Adds the templates this work package's tests need. Applied by skirmishEngine.ts after `fixture:skirmish`; it only adds. */
export function extendWithA(ruleset: RulesetInput): RulesetInput {
  const dozerButtons = [
    cmd('fx.CmdBuildPatriot', 'dozerConstruct', { object: 'fx.Patriot' }),
    cmd('fx.CmdBuildChinaPlant', 'dozerConstruct', { object: 'fx.ChinaPowerPlant' }),
    cmd('fx.CmdBuildChinaBarracks', 'dozerConstruct', { object: 'fx.ChinaBarracks' }),
    cmd('fx.CmdBuildAiSupplyCenter', 'dozerConstruct', { object: 'fx.zAiSupplyCenter' }),
    cmd('fx.CmdBuildAiChinaSupplyCenter', 'dozerConstruct', { object: 'fx.zAiChinaSupplyCenter' }),
  ];
  const commandSets = (ruleset.commandSets ?? []).map((s) =>
    s.id === 'fx.DozerSet' ? { ...s, slots: [...s.slots, ...dozerButtons.map((b, i) => ({ slot: 7 + i, command: b.id }))] } : s,
  );
  return {
    ...ruleset,
    // the war factory and the airfield want a supply centre; ours count as one (a prerequisite is content, not state, so no recorded hash moves)
    objects: [...(ruleset.objects ?? []).map((o) => (o.id === 'fx.WarFactory' || o.id === 'fx.Airfield' || o.id === 'fx.ChinaAirfield' ? withSupplyPrerequisite(o) : o)), supplyCenter('fx.zAiSupplyCenter', 'fx.Chinook', 'fx.zAiSupplyCenterSet'), supplyCenter('fx.zAiChinaSupplyCenter', 'fx.Truck', 'fx.zAiChinaSupplyCenterSet')],
    commandSets: [
      ...commandSets,
      { id: 'fx.zAiSupplyCenterSet', slots: [{ slot: 1, command: 'fx.CmdTrainChinook' }, { slot: 13, command: 'fx.CmdRally' }, { slot: 14, command: 'fx.CmdSell' }] },
      { id: 'fx.zAiChinaSupplyCenterSet', slots: [{ slot: 1, command: 'fx.CmdTrainTruck' }, { slot: 13, command: 'fx.CmdRally' }, { slot: 14, command: 'fx.CmdSell' }] },
    ],
    commands: [
      ...(ruleset.commands ?? []),
      ...dozerButtons,
      cmd('fx.CmdTrainChinook', 'unitBuild', { object: 'fx.Chinook' }),
      cmd('fx.CmdTrainTruck', 'unitBuild', { object: 'fx.Truck' }),
    ],
    factions: [
      ...(ruleset.factions ?? []),
      { id: 'fx.AiUsa', side: 'fx.usa', playable: true, startMoney: 0, startingBuilding: 'fx.CommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [] },
      { id: 'fx.AiChina', side: 'fx.china', playable: true, startMoney: 0, startingBuilding: 'fx.ChinaCommandCenter', startingUnits: ['fx.Dozer'], intrinsicSciences: [] },
    ],
    skirmishAi: [
      ...(ruleset.skirmishAi ?? []),
      aiPlan('fx.AiUsa', { commandCenter: 'fx.CommandCenter', power: 'fx.PowerPlant', supply: 'fx.zAiSupplyCenter', barracks: 'fx.Barracks', warFactory: 'fx.WarFactory', infantry: 'fx.Ranger', heavy: 'fx.HeavyTank' }),
      aiPlan('fx.AiChina', { commandCenter: 'fx.ChinaCommandCenter', power: 'fx.ChinaPowerPlant', supply: 'fx.zAiChinaSupplyCenter', barracks: 'fx.ChinaBarracks', warFactory: 'fx.WarFactory', infantry: 'fx.RedGuard', heavy: 'fx.HeavyTank' }),
    ],
  };
}
