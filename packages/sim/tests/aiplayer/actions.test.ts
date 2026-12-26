// Action kinds and the team orders (docs/components/skirmish-ai.md "Vocabulary", ai-teams.md; ScriptActions.cpp): what each does to the AI's state or which commands it issues.

import { describe, expect, it } from 'vitest';
import type { AiScriptDef, Command, SkirmishAiDef } from '../../src';
import { act, cond, def, harness, script, teamDef } from './harness';
import type { HarnessOptions } from './harness';

const RANGER = 'fx.Ranger';
const OBJECTS: HarnessOptions['objects'] = [
  ['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], ['fx.ChinaPowerPlant', 2, 1120, 980], ['fx.CommandCenter', 1, 150, 150],
];
const THIS = { team: 'this' } as const;
const named = (n: string) => ({ team: { named: n } });

function squad(opts: { plan?: Partial<SkirmishAiDef>; members?: number; teams?: number } = {}) {
  const plan = def({
    teams: [teamDef('Squad', { maxInstances: 3 }), teamDef('Other', { maxInstances: 3 })],
    attackPrioritySets: [{ name: 'Base', defaultPriority: 1, entries: [] }],
    buildList: [{ template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true }],
    ...opts.plan,
  });
  const h = harness(plan, { objects: OBJECTS });
  h.tick(1);
  const insts = [];
  for (let t = 0; t < (opts.teams ?? 1); t++) {
    const inst = h.ai.teams.createInstance(0, true);
    for (let i = 0; i < (opts.members ?? 2); i++) h.ai.teams.join(inst, h.w.create(RANGER, 2, 1000 + i * 20, 1000 + t * 40).id);
    insts.push(inst);
  }
  h.tick(1);
  return { h, inst: insts[0] ?? h.ai.teams.createInstance(0, true), insts };
}
const run = (h: ReturnType<typeof harness>, inst: ReturnType<typeof squad>['inst'], ...actions: AiScriptDef['then']) => {
  h.ai.rules.runActionsOn(actions, inst);
  h.tick(1);
};
const last = <T extends Command['type']>(h: ReturnType<typeof harness>, type: T) => h.commandsOf(type).at(-1);

describe('team orders', () => {
  it('teamGuardArea turns the area token into the map area of the AI\'s own or the enemy\'s start', () => {
    const { h, inst } = squad();
    run(h, inst, act('teamGuardArea', THIS, { area: 'myInner' }));
    expect(last(h, 'guardArea')).toMatchObject({ area: 'InnerPerimeter2', objects: [...inst.members] });
    run(h, inst, act('teamGuardArea', THIS, { area: 'enemyOuter' }));
    expect(last(h, 'guardArea')?.area).toBe('OuterPerimeter1');
    run(h, inst, act('teamGuardArea', THIS, { area: { map: 'CombatZone' } }));
    expect(last(h, 'guardArea')?.area).toBe('CombatZone');
  });

  it('teamHunt and teamAttackArea', () => {
    const { h, inst } = squad();
    run(h, inst, act('teamHunt', THIS));
    expect(last(h, 'hunt')?.objects).toEqual([...inst.members]);
    run(h, inst, act('teamAttackArea', THIS, { area: 'enemyInner' }));
    expect(last(h, 'attackArea')).toMatchObject({ area: 'InnerPerimeter1' });
  });

  it('the approach path is the label with the enemy\'s start number: follow it from the waypoint nearest the team, or move to that waypoint', () => {
    const { h, inst } = squad();
    run(h, inst, act('teamFollowPath', THIS, 'Center', true));
    expect(last(h, 'followPath')).toMatchObject({ path: 'Center1', asGroup: true });
    run(h, inst, act('teamMoveToApproachPath', THIS, 'Flank'));
    // Flank1 runs (1000,300) (600,250) (250,150); the team stands near (1000,1000): the nearest waypoint is (1000,300)
    expect(last(h, 'move')?.to).toEqual({ x: 1000, y: 300 });
    const before = h.commandsOf('followPath').length;
    run(h, inst, act('teamFollowPath', THIS, 'NoSuchPath'));
    expect(h.commandsOf('followPath').length).toBe(before); // no path of that label: nothing happens
  });

  it('the attack forms (2050 armies) attack-move to the approach path and to its end, so the team fights what shoots it on the way', () => {
    const { h, inst } = squad();
    run(h, inst, act('teamMoveToApproachPath', THIS, 'Flank', true));
    expect(last(h, 'attackMove')?.to).toEqual({ x: 1000, y: 300 });
    expect(last(h, 'attackMove')?.objects).toEqual([...inst.members]);
    const moves = h.commandsOf('move').length;
    const follows = h.commandsOf('followPath').length;
    run(h, inst, act('teamFollowPath', THIS, 'Flank', false, true));
    expect(last(h, 'followPath')).toMatchObject({ path: 'Flank1', asGroup: false, attack: true });
    // not a walk of the path (a follow ignores fire): every member attack-moves to the path's last waypoint, (250,150)
    expect(h.commandsOf('followPath').length).toBe(follows + 1);
    expect(h.commandsOf('move').length).toBe(moves);
    expect(h.world.get([...inst.members][0] as number)?.slots.ai?.goal()).toEqual({ kind: 'attackMove', to: { x: 250, y: 150 } });
  });

  it('teamStop stops; teamStopAndDisband also frees the units into the default team and drops the instance', () => {
    const { h, inst } = squad();
    run(h, inst, act('teamStop', THIS));
    expect(last(h, 'stop')?.objects).toEqual([...inst.members]);
    expect(h.ai.teams.instances).toContain(inst);
    const ids = [...inst.members];
    run(h, inst, act('teamStopAndDisband', THIS));
    expect(h.ai.teams.instances).not.toContain(inst);
    expect(ids.every((id) => h.ai.teams.teamOf(id) === null)).toBe(true);
    expect(h.eventsOf('aiTeamDisbanded')).toHaveLength(1);
  });

  it('teamMergeInto moves the members of one team into another and removes the first', () => {
    const { h, insts } = squad({ teams: 2 });
    const [a, b] = insts;
    const moved = [...(a?.members ?? [])];
    h.ai.rules.runActionsOn([act('teamMergeInto', named('Squad'), named('Squad'))], null); // same prototype: the newest instance into itself is a no-op
    h.ai.rules.runActionsOn([act('teamMergeInto', THIS, { team: 'default' })], a ?? null);
    expect(h.ai.teams.instances).not.toContain(a);
    expect(moved.every((id) => h.ai.teams.teamOf(id) === null)).toBe(true);
    expect(b?.members.length).toBe(2);
  });

  it('teamAvailableForRecruitment sets the instance flag', () => {
    const { h, inst } = squad();
    run(h, inst, act('teamAvailableForRecruitment', THIS, false));
    expect(inst.recruitable).toBe(false);
    run(h, inst, act('teamAvailableForRecruitment', THIS, true));
    expect(inst.recruitable).toBe(true);
  });

  it('teamApplyAttackPrioritySet gives the units the set', () => {
    const { h, inst } = squad();
    run(h, inst, act('teamApplyAttackPrioritySet', THIS, 'Base'));
    expect(last(h, 'setAttackPriority')).toMatchObject({ set: 'Base', objects: [...inst.members] });
  });

  it('team priorities move by the prototype\'s success and failure steps', () => {
    const { h, inst } = squad({ plan: { teams: [teamDef('Squad', { priority: 5, successIncrease: 4, failureDecrease: 3, maxInstances: 2 })] } });
    run(h, inst, act('teamIncreasePriority', THIS), act('teamDecreasePriority', THIS), act('teamDecreasePriority', THIS));
    expect(h.ai.teams.priorityOf(0)).toBe(3);
  });

  it('teamMoveTowardsNearestObjectType moves to the nearest object of the type inside the area', () => {
    const { h, inst } = squad();
    h.w.create('fx.SupplyDock', 0, 600, 600);
    h.w.create('fx.SupplyDock', 0, 900, 900);
    h.tick(1);
    run(h, inst, act('teamMoveTowardsNearestObjectType', THIS, 'fx.SupplyDock', { area: { map: 'CombatZone' } }));
    expect(last(h, 'move')?.to).toEqual({ x: 900, y: 900 }.y === 900 ? { x: 600, y: 600 } : { x: 0, y: 0 }); // (900,900) is outside CombatZone (400..800)
  });

  it('a team order to an empty or unknown team does nothing', () => {
    const { h } = squad();
    const before = h.issued.length;
    h.ai.rules.runActionsOn([act('teamHunt', named('NoSuchTeam'))], null);
    expect(h.issued.length).toBe(before);
  });

  it('the default team is the units that belong to no team', () => {
    const { h } = squad();
    h.w.create(RANGER, 2, 900, 900);
    h.tick(1);
    h.ai.rules.runActionsOn([act('teamHunt', { team: 'default' })], null);
    // the dozer, which no team has, and the stray Ranger
    expect(last(h, 'hunt')?.objects).toHaveLength(2);
  });
});

describe('sequential scripts (ScriptEngine.cpp:7884-8064)', () => {
  const seq = (...then: AiScriptDef['then']) => script('Seq', { subroutine: true, when: [[cond('always')]], then });

  it('actions that give no order run one after the other at once', () => {
    const { h, inst } = squad({ plan: { scripts: [seq(act('incrementCounter', 'a', 1), act('incrementCounter', 'b', 1))] } });
    run(h, inst, act('teamExecuteSequentialScript', THIS, 'Seq'));
    h.tick(2);
    expect([h.ai.rules.getCounter('a'), h.ai.rules.getCounter('b')]).toEqual([1, 1]);
    expect(inst.sequential).toHaveLength(0);
  });

  it('starting one idles the team, and an order makes the sequence wait until the team is idle again', () => {
    const { h, inst } = squad({ plan: { scripts: [seq(act('incrementCounter', 'a', 1), act('teamMoveToApproachPath', THIS, 'Flank'), act('incrementCounter', 'b', 1))] } });
    h.world.enqueue({ type: 'move', player: 2, objects: [...inst.members], to: { x: 900, y: 900 } });
    h.tick(2);
    run(h, inst, act('teamExecuteSequentialScript', THIS, 'Seq'));
    expect(h.commandsOf('stop').length).toBeGreaterThan(0);
    // a member that was shoved by the move order can sit in moveOutOfTheWay for a while: it counts as done after five seconds without moving
    h.tick(320);
    expect(h.ai.rules.getCounter('a')).toBe(1);
    expect(h.ai.rules.getCounter('b')).toBe(0); // the move to (1000,300) is under way
    h.tick(1500);
    expect(h.ai.rules.getCounter('b')).toBe(1);
  });

  it('the looping form runs the script that many times; zero loops for ever', () => {
    const { h, inst } = squad({ plan: { scripts: [seq(act('incrementCounter', 'n', 1))] } });
    run(h, inst, act('teamExecuteSequentialScriptLooping', THIS, 'Seq', 3));
    h.tick(10);
    expect(h.ai.rules.getCounter('n')).toBe(3);
    const forever = squad({ plan: { scripts: [seq(act('incrementCounter', 'n', 1))] } });
    run(forever.h, forever.inst, act('teamExecuteSequentialScriptLooping', THIS, 'Seq', 0));
    forever.h.tick(10);
    expect(forever.h.ai.rules.getCounter('n')).toBeGreaterThan(5);
  });

  it('teamStopSequentialScript removes it, and a team with no members loses it', () => {
    const { h, inst } = squad({ plan: { scripts: [seq(act('teamMoveToApproachPath', THIS, 'Flank'), act('incrementCounter', 'n', 1))] } });
    run(h, inst, act('teamExecuteSequentialScript', THIS, 'Seq'));
    expect(inst.sequential).toHaveLength(1);
    run(h, inst, act('teamStopSequentialScript', THIS));
    expect(inst.sequential).toHaveLength(0);
    h.tick(900);
    expect(h.ai.rules.getCounter('n')).toBe(0);
  });
});

describe('player actions', () => {
  it('buildTeam queues the named team at the front of the queue', () => {
    const { h } = squad({ plan: { teams: [teamDef('Squad', { maxInstances: 3 }), teamDef('Other', { maxInstances: 3 })] }, teams: 0 });
    h.w.create('fx.Barracks', 2, 900, 1100);
    h.w.create('fx.PowerPlant', 2, 900, 1000);
    h.tick(1);
    h.ai.rules.runActions([act('buildTeam', named('Squad')), act('buildTeam', named('Other'))]);
    expect(h.ai.teams.buildQueue.map((q) => h.ai.teams.nameOf(q.team as never))).toEqual(['Other', 'Squad']);
  });

  it('recruitTeam takes the units that stand around and puts the team straight into the ready queue', () => {
    const { h } = squad({ plan: { teams: [teamDef('Squad', { maxInstances: 3 })] }, teams: 0 });
    const stray = h.w.create(RANGER, 2, 1000, 900);
    h.tick(1);
    h.ai.rules.runActions([act('recruitTeam', named('Squad'), 500)]);
    const recruited = h.ai.teams.instances.find((i) => i.members.includes(stray.id));
    expect(recruited).toBeDefined();
    expect(h.ai.teams.readyQueue.some((q) => q.team === recruited)).toBe(true);
    // with nobody to recruit the instance is dropped again
    const n = h.ai.teams.instances.length;
    h.ai.rules.runActions([act('recruitTeam', named('Squad'), 500)]);
    expect(h.ai.teams.instances.length).toBe(n);
  });

  it('enable and disable base and unit construction switch the planner and the team builder off and on', () => {
    const h = harness(def({ buildList: [{ template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true }, { template: 'fx.ChinaPowerPlant', pos: { x: 100, y: 0 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: true }] }), { objects: OBJECTS?.slice(0, 2) });
    h.ai.rules.runActions([act('disableBaseConstruction')]);
    h.tick(300);
    expect(h.eventsOf('aiBuildChosen')).toHaveLength(0);
    h.ai.rules.runActions([act('enableBaseConstruction')]);
    h.tick(130);
    expect(h.eventsOf('aiBuildChosen')).toHaveLength(1);
    expect(h.ai.canBuildUnits).toBe(true);
    h.ai.rules.runActions([act('disableUnitConstruction')]);
    expect(h.ai.canBuildUnits).toBe(false);
  });

  it('sellEverything sells every finished structure', () => {
    const { h } = squad();
    h.world.create('fx.ChinaBarracks', 2, { x: 900, y: 900, z: 0 }, 0, { underConstruction: true });
    h.tick(1);
    h.ai.rules.runActions([act('sellEverything')]);
    const sold = last(h, 'sell');
    expect(sold?.objects.length).toBe(2); // the command centre and the power plant, not the one under construction
  });

  it('objectListAdd and objectListRemove edit the AI\'s list at run time', () => {
    const { h } = squad({ plan: { objectLists: [{ name: 'L', templates: ['fx.Ranger'] }] } });
    h.ai.rules.runActions([act('objectListAdd', 'L', 'fx.HeavyTank'), act('objectListAdd', 'L', 'fx.HeavyTank')]);
    expect(h.ai.lists.get('L')).toEqual(['fx.Ranger', 'fx.HeavyTank']);
    h.ai.rules.runActions([act('objectListRemove', 'L', 'fx.Ranger')]);
    expect(h.ai.lists.get('L')).toEqual(['fx.HeavyTank']);
  });

  it('actions with unknown kinds are inert and reported once each', () => {
    const { h } = squad();
    h.ai.rules.runActions([act('teamTeleportToTheMoon', THIS), act('teamTeleportToTheMoon', THIS), act('playerHatchADragon', { player: 'this' })]);
    expect(h.eventsOf('aiUnsupported').map((e) => e.kind).sort()).toEqual(['playerHatchADragon', 'teamTeleportToTheMoon']);
  });

  it('giveMoney to another player is not something a controller can do', () => {
    const { h } = squad();
    h.ai.rules.runActions([act('giveMoney', { player: 'enemy' }, 500)]);
    expect(h.commandsOf('ai.giveMoney')).toHaveLength(0);
    expect(h.eventsOf('aiUnsupported').map((e) => e.kind)).toContain('giveMoney:otherPlayer');
  });
});
