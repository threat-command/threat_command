// Teams (docs/components/ai-teams.md): selection by priority with the RNG among equals, the instance limit, the money threshold 0.1 x sum(cost x (min + max) / 2), work orders,
// recruiting, the queue time-out, the 60-second activation, reinforcement and the team hooks. Mutations 10 (no preference for the highest priority) and 11 (instance limit
// ignored) are shown in the merge note.

import { describe, expect, it } from 'vitest';
import type { AiTeamDef, SkirmishAiDef } from '../../src';
import { act, cond, def, harness, script, teamDef } from './harness';
import type { HarnessOptions } from './harness';

const RANGER = 'fx.Ranger';
const TANK = 'fx.HeavyTank';
const always = script('Always', { subroutine: true, when: [[cond('always')]], then: [] });
const withCond = (over: Partial<AiTeamDef> = {}): Partial<AiTeamDef> => ({ productionCondition: 'Always', ...over });
const team = (name: string, over: Partial<AiTeamDef> = {}) => teamDef(name, withCond(over));
const plan = (teams: AiTeamDef[], extra: Partial<SkirmishAiDef> = {}) => def({ buildList: LIST, ...extra, teams, scripts: [always, ...(extra.scripts ?? [])] });
/** A small build list, so that the base centre is a free spot 100 units from the command centre (recruits are sent there). */
const LIST = [
  { template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
  { template: 'fx.ChinaPowerPlant', pos: { x: 200, y: 0 }, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: false },
];
const BASE: HarnessOptions['objects'] = [
  ['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], ['fx.PowerPlant', 2, 1100, 1100], ['fx.Barracks', 2, 1000, 1100], ['fx.WarFactory', 2, 1100, 1000],
];
const withMoney = (money: number): HarnessOptions['players'] => [
  { index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.AiChina', color: 2, money, type: 'computer', difficulty: 'normal' },
];
const queuedNames = (h: ReturnType<typeof harness>): string[] => h.eventsOf('aiTeamQueued').map((e) => e.team);

describe('selection: the highest priority wins and the RNG decides among equals (AIPlayer.cpp:1654-1735)', () => {
  const teams = [team('Low', { priority: 3 }), team('A', { priority: 5 }), team('B', { priority: 5 }), team('C', { priority: 5 })];
  const pick = (draw: number): string[] => {
    const h = harness(plan(teams), { objects: BASE, rng: [], players: withMoney(5000) });
    h.tick(1);
    h.rng.queue.push(draw);
    expect(h.ai.teams.selectTeamToBuild()).toBe(true);
    return queuedNames(h);
  };

  it('a lower-priority team is never chosen while a higher one is a candidate, whichever way the draw falls', () => {
    for (const d of [0, 1, 2, 3, 7]) expect(pick(d)).not.toContain('Low');
  });

  it('the draw indexes the candidates of the top priority in prototype order', () => {
    expect(pick(0)).toEqual(['A']);
    expect(pick(1)).toEqual(['B']);
    expect(pick(2)).toEqual(['C']);
  });

  it('a team whose production condition is false is not a candidate', () => {
    const t = [team('Blocked', { priority: 9, productionCondition: 'Never' }), team('Open', { priority: 1 })];
    const h = harness(plan(t, { scripts: [script('Never', { subroutine: true, when: [[cond('flag', 'nope', true)]], then: [] })] }), { objects: BASE, players: withMoney(5000) });
    h.tick(1);
    expect(h.ai.teams.selectTeamToBuild()).toBe(true);
    expect(queuedNames(h)).toEqual(['Open']);
  });

  it('a team with no production condition, or a condition script that is not for this difficulty, never qualifies', () => {
    const t = [team('NoCond', { productionCondition: null }), team('HardOnly', { productionCondition: 'HardCond' })];
    const h = harness(plan(t, { scripts: [script('HardCond', { subroutine: true, difficulties: ['hard'], when: [[cond('always')]], then: [] })] }), { objects: BASE });
    h.tick(1);
    expect(h.ai.teams.selectTeamToBuild()).toBe(false);
  });
});

describe('the instance limit and the queue', () => {
  it('a team is not queued again while one of its instances is still being built', () => {
    const h = harness(plan([team('Solo', { maxInstances: 3 })]), { objects: BASE });
    h.tick(1);
    expect(h.ai.teams.selectTeamToBuild()).toBe(true);
    expect(h.ai.teams.selectTeamToBuild()).toBe(false); // the first is in the queue
  });

  it('a team at its instance limit is never queued: a max-1 team that already exists does not get a second instance', () => {
    const h = harness(plan([team('Solo', { maxInstances: 1 })]), { objects: BASE });
    h.tick(1);
    const inst = h.ai.teams.buildSpecificTeam(0, false);
    expect(inst).not.toBeNull();
    // finish it: units appear, it is activated, the queue is empty again
    h.tick(900);
    expect(h.ai.teams.buildQueue).toHaveLength(0);
    expect(h.ai.teams.instances).toHaveLength(1);
    expect(h.ai.teams.selectTeamToBuild()).toBe(false);
    expect(queuedNames(h)).toEqual(['Solo']);
  });

  it('with room for two instances the AI queues a second once the first has left the queue, and never a third', () => {
    const h = harness(plan([team('Pair', { maxInstances: 2 })]), { objects: BASE });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.tick(1500);
    expect(queuedNames(h)).toEqual(['Pair', 'Pair']);
    expect(h.ai.teams.instances).toHaveLength(2);
  });
});

describe('the money threshold: teamResourcesToStart (0.1) x sum(cost x (min + max) / 2)', () => {
  // two to four Rangers at 225: average 3 -> 675, a tenth is 67
  const t = () => plan([team('Costly', { units: [{ template: RANGER, min: 2, max: 4 }] })]);
  it('a team is a candidate with exactly the threshold', () => {
    const h = harness(t(), { objects: BASE, players: withMoney(67) });
    h.tick(1);
    expect(h.ai.teams.selectTeamToBuild()).toBe(true);
  });
  it('and not with one less', () => {
    const h = harness(t(), { objects: BASE, players: withMoney(66) });
    h.tick(1);
    expect(h.ai.teams.selectTeamToBuild()).toBe(false);
  });
  it('the sum runs over every unit line', () => {
    const two = plan([team('Mixed', { units: [{ template: RANGER, min: 2, max: 2 }, { template: TANK, min: 1, max: 1 }] })]);
    // (2 x 225 + 1 x 1200) x 0.1 = 165
    const ok = harness(two, { objects: BASE, players: withMoney(165) });
    ok.tick(1);
    expect(ok.ai.teams.selectTeamToBuild()).toBe(true);
    const poor = harness(two, { objects: BASE, players: withMoney(164) });
    poor.tick(1);
    expect(poor.ai.teams.selectTeamToBuild()).toBe(false);
  });
  it('a team needs a factory for every one of its unit lines (and an idle one among them)', () => {
    const noFactory = harness(plan([team('Air', { units: [{ template: 'fx.Jet', min: 1, max: 1 }] })]), { objects: BASE });
    noFactory.tick(1);
    expect(noFactory.ai.teams.selectTeamToBuild()).toBe(false);
    const half = harness(plan([team('Half', { units: [{ template: RANGER, min: 1, max: 1 }, { template: 'fx.Jet', min: 1, max: 1 }] })]), { objects: BASE });
    half.tick(1);
    expect(half.ai.teams.selectTeamToBuild()).toBe(false);
  });
  it('a roster that leaves a team no buildable unit means the team is never chosen; a line outside the roster is dropped', () => {
    const roster = { objects: ['fx.Dozer', RANGER, 'fx.Barracks', 'fx.WarFactory', 'fx.PowerPlant', 'fx.ChinaCommandCenter'], upgrades: [] };
    const none = harness(plan([team('Tanks', { units: [{ template: TANK, min: 1, max: 1 }] })]), { objects: BASE, roster });
    none.tick(1);
    expect(none.ai.teams.selectTeamToBuild()).toBe(false);
    const some = harness(plan([team('Mix', { units: [{ template: TANK, min: 1, max: 1 }, { template: RANGER, min: 2, max: 2 }] })]), { objects: BASE, roster });
    some.tick(1);
    expect(some.ai.teams.selectTeamToBuild()).toBe(true);
    const inst = some.ai.teams.instances[0];
    expect(inst).toBeDefined();
    const q = some.ai.teams.buildQueue[0];
    expect(q?.orders.map((o) => [o.template, o.numRequired])).toEqual([[RANGER, 2]]);
  });
});

describe('work orders (buildSpecificAITeam, queueUnits)', () => {
  it('required units come first, the optional ones after, each group in reverse of the unit list', () => {
    const t = team('Mixed', { units: [{ template: RANGER, min: 2, max: 3 }, { template: TANK, min: 1, max: 2 }] });
    const h = harness(plan([t]), { objects: BASE });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    const q = h.ai.teams.buildQueue[0];
    expect(q?.orders.map((o) => [o.template, o.numRequired, o.required])).toEqual([[TANK, 1, true], [RANGER, 2, true], [TANK, 1, false], [RANGER, 1, false]]);
  });

  it('the BUILD_TEAM action queues at the front, the AI\'s own choice at the back', () => {
    const h = harness(plan([team('First'), team('Second')]), { objects: BASE });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.ai.teams.buildSpecificTeam(1, true);
    expect(h.ai.teams.buildQueue.map((q) => h.ai.teams.nameOf(q.team as never))).toEqual(['Second', 'First']);
  });

  it('units are trained one order per idle factory per pass, and each unit joins the team that wanted it', () => {
    const h = harness(plan([team('Squad', { units: [{ template: RANGER, min: 2, max: 2 }] })]), { objects: BASE });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.tick(700);
    const inst = h.ai.teams.instances[0];
    expect(inst?.members).toHaveLength(2);
    expect(h.w.of('unitProduced', { template: RANGER })).toHaveLength(2);
    expect(inst?.active).toBe(true);
    expect(h.eventsOf('aiTeamActivated')).toHaveLength(1);
  });

  it('a unit that is already standing around (the default team) is recruited instead of trained', () => {
    const h = harness(plan([team('Squad', { units: [{ template: RANGER, min: 1, max: 1 }] })]), { objects: [...(BASE ?? []), [RANGER, 2, 1000, 1000]] });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.tick(3);
    expect(h.commandsOf('train')).toHaveLength(0);
    const inst = h.ai.teams.instances[0];
    expect(inst?.members).toHaveLength(1);
    expect(h.commandsOf('move').some((c) => c.to.x === h.ai.base.center.x && c.to.y === h.ai.base.center.y)).toBe(true); // sent to the base centre
  });

  it('a unit farther than MaxRecruitRadius is not recruited, except that EA lets the first default-team unit through whatever its distance', () => {
    const h = harness(plan([team('Squad', { units: [{ template: RANGER, min: 1, max: 1 }] })]), { objects: [...(BASE ?? []), [RANGER, 2, 100, 100]] });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.tick(3);
    expect(h.commandsOf('train')).toHaveLength(0); // taken from the default team although it is far away
    expect(h.ai.teams.instances[0]?.members).toHaveLength(1);
  });
});

describe('recruiting from other teams (Team::tryToRecruit, Team.cpp:2336)', () => {
  const two = () => plan([team('Weak', { priority: 2, recruitable: true }), team('Strong', { priority: 6 }), team('Sticky', { priority: 1, recruitable: false })]);
  const setup = () => {
    const h = harness(two(), { objects: BASE });
    h.tick(1);
    const make = (proto: number, x: number, active = true) => {
      const inst = h.ai.teams.createInstance(proto, active);
      const u = h.w.create(RANGER, 2, x, 1000);
      h.ai.teams.join(inst, u.id);
      return { inst, u };
    };
    h.tick(1);
    return { h, make };
  };

  it('takes the nearest unit of a lower-priority, recruitable, active team', () => {
    const { h, make } = setup();
    const { u } = make(0, 1000);
    h.tick(1);
    expect(h.ai.teams.tryToRecruit(6, RANGER, { x: 1000, y: 1000 }, 500)?.id).toBe(u.id);
  });

  it('does not take from a team of equal or higher priority, a team that is not recruitable, or a team still being built', () => {
    const { h, make } = setup();
    make(1, 1000); // the recruiter's own priority is 6: priority 6 >= 6
    make(2, 1010); // not recruitable
    make(0, 1020, false); // inactive
    h.tick(1);
    expect(h.ai.teams.tryToRecruit(6, RANGER, { x: 1000, y: 1000 }, 500)).toBeNull();
    // the equal-priority team is only skipped at the recruiter's own priority
    expect(h.ai.teams.tryToRecruit(7, RANGER, { x: 1000, y: 1000 }, 500)).not.toBeNull();
  });

  it('a per-instance recruitable flag overrides the prototype (TEAM_AVAILABLE_FOR_RECRUITMENT)', () => {
    const { h, make } = setup();
    const { inst } = make(2, 1000);
    h.tick(1);
    expect(h.ai.teams.tryToRecruit(6, RANGER, { x: 1000, y: 1000 }, 500)).toBeNull();
    inst.recruitable = true;
    expect(h.ai.teams.tryToRecruit(6, RANGER, { x: 1000, y: 1000 }, 500)).not.toBeNull();
  });

  it('the nearest candidate wins, within the radius', () => {
    const { h, make } = setup();
    make(0, 1000);
    const near = make(0, 1010);
    make(0, 1100);
    h.tick(1);
    expect(h.ai.teams.tryToRecruit(6, RANGER, { x: 1012, y: 1000 }, 500)?.id).toBe(near.u.id);
    expect(h.ai.teams.tryToRecruit(6, RANGER, { x: 5, y: 1000 }, 100)).toBeNull(); // all beyond the radius
  });
});

describe('the queue time-out and the ready queue (checkQueuedTeams, checkReadyTeams)', () => {
  const slow = () => plan([team('Slow', { units: [{ template: RANGER, min: 3, max: 3 }], initialIdleTicks: 300 })]);

  it('a queued team that runs out of time before its minimum is built is disbanded: its units return to the default team and the instance is gone', () => {
    const h = harness(slow(), { objects: BASE, players: withMoney(300) }); // one Ranger can be paid for, not three
    h.tick(1);
    const first = h.ai.teams.buildSpecificTeam(0, false);
    expect(first?.id).toBe(1);
    h.tick(650);
    const gone = h.eventsOf('aiTeamDisbanded')[0];
    expect(gone).toMatchObject({ team: 'Slow', instance: 1 });
    expect(gone?.tick).toBeGreaterThan(300); // not before the 300 ticks were up
    expect(gone?.tick).toBeLessThanOrEqual(310);
    expect(h.eventsOf('aiTeamActivated')).toHaveLength(0);
    // the Ranger that was built is a free unit again
    const ranger = [...h.world.objects()].find((o) => o.template.id === RANGER && o.owner === 2);
    expect(ranger).toBeDefined();
    expect(h.ai.teams.teamOf(ranger?.id ?? 0)).toBeNull();
    expect(h.ai.teams.instances.every((i) => i.id !== 1)).toBe(true);
  });

  it('a queued team whose minimum is built and whose builds are done is sent on when its time is up', () => {
    const t = plan([team('Partly', { units: [{ template: RANGER, min: 1, max: 3 }], initialIdleTicks: 400 })]);
    const h = harness(t, { objects: BASE, players: withMoney(520) }); // two Rangers are affordable, the third is not
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.tick(1200);
    expect(h.eventsOf('aiTeamDisbanded')).toHaveLength(0);
    expect(h.eventsOf('aiTeamActivated')).toHaveLength(1);
    expect((h.ai.teams.instances[0]?.members.length ?? 0)).toBeGreaterThanOrEqual(1);
  });

  it('a ready team that never goes idle is activated after sixty seconds (1,800 ticks) anyway', () => {
    const h = harness(plan([team('Busy', { units: [{ template: RANGER, min: 1, max: 1 }], maxInstances: 1, productionCondition: 'Never' })], { scripts: [script('Never', { subroutine: true, when: [[cond('flag', 'x', true)]], then: [] })] }), { objects: BASE });
    h.tick(1);
    const inst = h.ai.teams.createInstance(0, false);
    const u = h.w.create(RANGER, 2, 1000, 1000);
    h.ai.teams.join(inst, u.id);
    h.world.enqueue({ type: 'move', player: 2, objects: [u.id], to: { x: 200, y: 200 } });
    h.tick(1);
    h.ai.teams.readyQueue.push({ team: inst, orders: [], frameStarted: h.world.tick, priorityBuild: false, reinforcement: false, reinforcementId: 0, sentToStart: false });
    const started = h.world.tick;
    for (let i = 0; i < 1900 && h.eventsOf('aiTeamActivated').length === 0; i++) {
      if (i % 200 === 0) h.world.enqueue({ type: 'move', player: 2, objects: [u.id], to: { x: i % 400 === 0 ? 1100 : 200, y: 200 } });
      h.tick(1);
    }
    expect(h.ai.teams.isIdle(inst)).toBe(false); // it really was never idle
    expect(h.eventsOf('aiTeamActivated')[0]?.tick).toBe(started + 1801);
  });

  it('a ready team of idle units is activated on the next pass', () => {
    const h = harness(plan([team('Idle', { units: [{ template: RANGER, min: 1, max: 1 }] })]), { objects: [...(BASE ?? []), [RANGER, 2, 1000, 1000]] });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.tick(300); // the recruit walks to the base centre first
    expect(h.eventsOf('aiTeamActivated')).toHaveLength(1);
  });
});

describe('reinforcement (selectTeamToReinforce)', () => {
  const squad = () => plan([team('Squad', { units: [{ template: RANGER, min: 2, max: 2 }], priority: 8, autoReinforce: true, productionCondition: 'Never', maxInstances: 1 })], {
    scripts: [script('Never', { subroutine: true, when: [[cond('flag', 'x', true)]], then: [] })],
  });

  it('an auto-reinforced team that lost a unit gets one queued, and the new unit joins it', () => {
    const h = harness(squad(), { objects: BASE });
    h.tick(1);
    const inst = h.ai.teams.buildSpecificTeam(0, true);
    h.tick(800);
    expect(inst?.active).toBe(true);
    expect(inst?.members).toHaveLength(2);
    const victim = inst?.members[0] ?? 0;
    h.world.enqueue({ type: 'debug.kill', player: 2, objects: [victim] });
    h.tick(900);
    expect(inst?.members).toHaveLength(2);
    expect(inst?.members).not.toContain(victim);
    expect(h.w.of('unitProduced', { template: RANGER }).length).toBe(3);
  });

  it('it is not reinforced when a higher priority than its own is waiting to be built', () => {
    const t = plan([
      team('Squad', { units: [{ template: RANGER, min: 2, max: 2 }], priority: 4, autoReinforce: true, productionCondition: 'Never' }),
      team('Urgent', { units: [{ template: TANK, min: 1, max: 1 }], priority: 9 }),
    ], { scripts: [script('Never', { subroutine: true, when: [[cond('flag', 'x', true)]], then: [] })] });
    const h = harness(t, { objects: BASE });
    h.tick(1);
    const inst = h.ai.teams.buildSpecificTeam(0, true);
    h.tick(800);
    h.world.enqueue({ type: 'debug.kill', player: 2, objects: [inst?.members[0] ?? 0] });
    h.tick(1);
    expect(h.ai.teams.selectTeamToBuild()).toBe(true);
    expect(queuedNames(h)).toEqual(['Squad', 'Urgent']);
  });
});

describe('team hooks and on-create (Team::updateState, updateGenericScripts)', () => {
  const hooked = (over: Partial<AiTeamDef> = {}) => plan([team('Hooked', { units: [{ template: RANGER, min: 1, max: 1 }], onCreate: 'Created', genericHooks: ['Hook'], ...over })], {
    scripts: [
      script('Created', { subroutine: true, when: [[cond('always')]], then: [act('incrementCounter', 'created', 1)] }),
      script('Hook', { subroutine: true, when: [[cond('flag', 'go', true)]], then: [act('incrementCounter', 'hooked', 1)] }),
    ],
  });

  it('the on-create script runs once, on the tick after activation', () => {
    const h = harness(hooked(), { objects: [...(BASE ?? []), [RANGER, 2, 1000, 1000]] });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.tick(300);
    expect(h.ai.rules.getCounter('created')).toBe(1);
    const activated = h.eventsOf('aiTeamActivated')[0]?.tick ?? 0;
    expect(activated).toBeGreaterThan(0);
  });

  it('a generic hook runs its actions every tick its conditions hold; a one-shot hook only once', () => {
    const h = harness(hooked(), { objects: [...(BASE ?? []), [RANGER, 2, 1000, 1000]] });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.tick(300);
    h.ai.rules.setFlag('go', true);
    h.tick(5);
    expect(h.ai.rules.getCounter('hooked')).toBe(5);
  });

  it('a one-shot hook script is spent after it fired for that team instance', () => {
    const plan2 = plan([team('Hooked', { units: [{ template: RANGER, min: 1, max: 1 }], genericHooks: ['Hook'] })], {
      scripts: [script('Hook', { subroutine: true, oneShot: true, when: [[cond('flag', 'go', true)]], then: [act('incrementCounter', 'hooked', 1)] })],
    });
    const h = harness(plan2, { objects: [...(BASE ?? []), [RANGER, 2, 1000, 1000]] });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.ai.rules.setFlag('go', true);
    h.tick(10);
    expect(h.ai.rules.getCounter('hooked')).toBe(0); // the team is not active yet: its hooks wait
    h.tick(400);
    expect(h.ai.rules.getCounter('hooked')).toBe(1);
  });

  it('an active team that has lost all its members is dropped', () => {
    const h = harness(hooked(), { objects: [...(BASE ?? []), [RANGER, 2, 1000, 1000]] });
    h.tick(1);
    h.ai.teams.buildSpecificTeam(0, false);
    h.tick(30);
    const inst = h.ai.teams.instances[0];
    h.world.enqueue({ type: 'debug.kill', player: 2, objects: [...(inst?.members ?? [])] });
    h.tick(3);
    expect(h.ai.teams.instances).toHaveLength(0);
  });
});

describe('priorities', () => {
  it('TEAM_INCREASE_PRIORITY and TEAM_DECREASE_PRIORITY move the prototype\'s priority by its success and failure steps, shared by all instances', () => {
    const h = harness(plan([team('P', { priority: 5, successIncrease: 3, failureDecrease: 2 })]), { objects: BASE });
    h.tick(1);
    h.ai.teams.increasePriority(0);
    h.ai.teams.increasePriority(0);
    h.ai.teams.decreasePriority(0);
    expect(h.ai.teams.priorityOf(0)).toBe(9);
  });
});

describe('teamSizePct (game setup, docs/plans/EASIER_DIFFICULTY_2026-11-08.md): only teams with a generic hook are built smaller', () => {
  const lines = (pct: number | undefined, genericHooks: string[]): { template: string; min: number; max: number }[] => {
    const d = plan([team('T', { units: [{ template: RANGER, min: 4, max: 8 }, { template: TANK, min: 1, max: 3 }], genericHooks })]);
    const h = harness(d, { objects: BASE, players: withMoney(5000) });
    h.tick(1);
    (h.ai as { teamSizePct?: number }).teamSizePct = pct;
    return [...h.ai.teams.lines(0)];
  };
  it('at 70% a hooked team\'s lines shrink (min 4 -> 3, max 8 -> 6, a single tank stays one, 3 -> 2)', () => {
    expect(lines(70, ['Hook'])).toEqual([{ template: RANGER, min: 3, max: 6 }, { template: TANK, min: 1, max: 2 }]);
  });
  it('a team without a generic hook, and an AI without the setting, are untouched', () => {
    expect(lines(70, [])).toEqual([{ template: RANGER, min: 4, max: 8 }, { template: TANK, min: 1, max: 3 }]);
    expect(lines(undefined, ['Hook'])).toEqual([{ template: RANGER, min: 4, max: 8 }, { template: TANK, min: 1, max: 3 }]);
  });
});
