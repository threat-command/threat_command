// The team keys WP-C's importer carries and EA's Team::updateState / TeamTemplateInfo read: teamOnDestroyedScript with teamDestroyedThreshold, teamOnIdleScript,
// teamOnUnitDestroyedScript, teamEnemySightedScript / teamAllClearScript, teamIsSingleton, and teamAttackCommonTarget (through the hunt command). Spec: docs/components/skirmish-ai.md.
// Each case names the arithmetic it checks; the merge note shows the mutation that fails it.

import { describe, expect, it } from 'vitest';
import type { AiTeamDef, SkirmishAiDef } from '../../src';
import { teamAttackArea, teamHunt } from '../../src/aiplayer/behaviours';
import { aiWorld } from './helpers';
import { act, cond, def, harness, script, teamDef } from './harness';
import type { HarnessOptions } from './harness';

const RANGER = 'fx.Ranger';
const BASE: HarnessOptions['objects'] = [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000]];
const bump = (name: string) => script(name, { subroutine: true, when: [[cond('always')]], then: [act('incrementCounter', name, 1)] });
const plan = (teams: AiTeamDef[], names: string[]): SkirmishAiDef => def({ teams, scripts: names.map(bump) });

/** An active team of `n` rangers at (1000 + 10 i, 1000), created this tick so the next team-state pass sees `created`. */
function activeTeam(over: Partial<AiTeamDef>, names: string[], n: number, extra: HarnessOptions['objects'] = []) {
  const objects: HarnessOptions['objects'] = [...(BASE ?? []), ...Array.from({ length: n }, (_, i) => [RANGER, 2, 1000 + 10 * i, 1000] as const), ...(extra ?? [])];
  const h = harness(plan([teamDef('T', over)], names), { objects });
  h.tick(1);
  const inst = h.ai.teams.createInstance(0, true);
  inst.created = true;
  for (const o of h.world.objects()) if (o.template.id === RANGER && o.owner === 2) h.ai.teams.join(inst, o.id);
  return { h, inst };
}
const killOne = (h: ReturnType<typeof harness>, inst: { members: number[] }): void => {
  const id = inst.members[0] as number;
  h.world.enqueue({ type: 'debug.kill', player: 2, objects: [id] });
  h.tick(2);
};

describe('teamOnDestroyedScript and teamDestroyedThreshold (Team.cpp:1820-1832, 1884-1897)', () => {
  it('runs once when the live members fall to count - count x threshold: 4 members, threshold 0.5, the second loss (4 - 4 x 0.5 = 2 left) and no later one', () => {
    const { h, inst } = activeTeam({ onDestroyed: 'Destroyed', destroyedThreshold: 0.5 }, ['Destroyed'], 4);
    h.tick(2);
    expect(h.ai.rules.getCounter('Destroyed')).toBe(0);
    killOne(h, inst);
    expect(h.ai.rules.getCounter('Destroyed')).toBe(0); // 3 left, above 2
    killOne(h, inst);
    expect(h.ai.rules.getCounter('Destroyed')).toBe(1); // 2 left
    killOne(h, inst);
    killOne(h, inst);
    expect(h.ai.rules.getCounter('Destroyed')).toBe(1); // "don't trigger again"
  });

  it('threshold 1 means the last member: the script runs when the team is emptied, before the empty team is dropped', () => {
    const { h, inst } = activeTeam({ onDestroyed: 'Destroyed', destroyedThreshold: 1 }, ['Destroyed'], 2);
    h.tick(2);
    killOne(h, inst);
    expect(h.ai.rules.getCounter('Destroyed')).toBe(0);
    killOne(h, inst);
    expect(h.ai.rules.getCounter('Destroyed')).toBe(1);
    expect(h.ai.teams.instances).toHaveLength(0);
  });

  it('the stock shape of a team with a threshold above its size is clamped to count - 1, so one survivor does not end it but the next loss does', () => {
    const { h, inst } = activeTeam({ onDestroyed: 'Destroyed', destroyedThreshold: 1 }, ['Destroyed'], 3);
    h.tick(2);
    killOne(h, inst);
    killOne(h, inst);
    expect(h.ai.rules.getCounter('Destroyed')).toBe(0);
    killOne(h, inst);
    expect(h.ai.rules.getCounter('Destroyed')).toBe(1);
  });
});

describe('teamOnUnitDestroyedScript (Team::notifyTeamOfObjectDeath)', () => {
  it('runs once for every member that dies', () => {
    const { h, inst } = activeTeam({ onUnitDestroyed: 'Lost' }, ['Lost'], 3);
    h.tick(2);
    killOne(h, inst);
    expect(h.ai.rules.getCounter('Lost')).toBe(1);
    killOne(h, inst);
    killOne(h, inst);
    expect(h.ai.rules.getCounter('Lost')).toBe(3);
  });
});

describe('teamOnIdleScript (Team.cpp:1900-1925)', () => {
  it('runs on every pass after the second consecutive idle pass, and not at all while a member is busy', () => {
    const { h, inst } = activeTeam({ onIdle: 'Idle' }, ['Idle'], 2);
    h.tick(1); // pass 1: the team was not known idle before, so only wasIdle is set
    expect(h.ai.rules.getCounter('Idle')).toBe(0);
    h.tick(3);
    expect(h.ai.rules.getCounter('Idle')).toBe(3); // passes 2, 3, 4
    const mover = inst.members[0] as number;
    h.world.enqueue({ type: 'move', player: 2, objects: [mover], to: { x: 1000, y: 1400 } });
    h.tick(10);
    const busy = h.ai.rules.getCounter('Idle');
    h.tick(20);
    expect(h.ai.rules.getCounter('Idle')).toBe(busy); // a moving member keeps the team from counting as idle
  });
});

describe('teamEnemySightedScript and teamAllClearScript (Team.cpp:1851-1894)', () => {
  it('sighted runs when a member first has an enemy inside its vision range, all clear when none has any more', () => {
    const { h, inst } = activeTeam({ enemySighted: 'Sighted', allClear: 'Clear' }, ['Sighted', 'Clear'], 1, [['fx.Ranger', 1, 1030, 1000]]);
    const member = h.world.get(inst.members[0] as number);
    expect(member?.template.visionRange ?? 0).toBeGreaterThan(40); // the enemy is 30 away
    h.tick(3);
    expect(h.ai.rules.getCounter('Sighted')).toBe(1);
    expect(h.ai.rules.getCounter('Clear')).toBe(0);
    h.tick(10);
    expect(h.ai.rules.getCounter('Sighted')).toBe(1); // only on the change
    for (const o of h.world.objects()) if (o.owner === 1 && o.template.id === RANGER) h.world.enqueue({ type: 'debug.kill', player: 1, objects: [o.id] });
    h.tick(5);
    expect(h.ai.rules.getCounter('Clear')).toBe(1);
  });
});

describe('teamIsSingleton', () => {
  it('a singleton team template is never a second instance, whatever its maxInstances', () => {
    const always = script('Always', { subroutine: true, when: [[cond('always')]], then: [] });
    const build = (singleton: boolean) => {
      const objects: HarnessOptions['objects'] = [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], ['fx.PowerPlant', 2, 1100, 1100], ['fx.Barracks', 2, 1000, 1100], ['fx.WarFactory', 2, 1100, 1000]];
      const players: HarnessOptions['players'] = [
        { index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
        { index: 2, faction: 'fx.AiChina', color: 2, money: 5000, type: 'computer', difficulty: 'normal' },
      ];
      const h = harness(def({ teams: [teamDef('S', { productionCondition: 'Always', maxInstances: 3, singleton })], scripts: [always] }), { objects, players });
      h.tick(1);
      h.ai.teams.createInstance(0, true);
      return h.ai.teams.selectTeamToBuild();
    };
    expect(build(false)).toBe(true);
    expect(build(true)).toBe(false);
  });
});

describe('teamAttackCommonTarget (AIStates.cpp:7175-7215): the hunt command of a team with the flag', () => {
  // Two tanks 400 apart each have an enemy ranger next to them. Hunting alone each walks to its own; ordered as a team with the flag, the first scan's pick is shared by both.
  const firstTargets = (commonTarget: boolean): Set<number> => {
    const w = aiWorld({ controllers: false });
    const a = w.create('fx.Tank', 1, 200, 200);
    const b = w.create('fx.Tank', 1, 200, 800);
    w.create('fx.Ranger', 2, 700, 200);
    w.create('fx.Ranger', 2, 700, 800);
    w.step();
    w.world.enqueue(commonTarget ? { type: 'hunt', player: 1, objects: [a.id, b.id], commonTarget: true } : { type: 'hunt', player: 1, objects: [a.id, b.id] }, 'ai');
    w.step(1200);
    const firstBySource = new Map<number, number>();
    for (const e of w.of('weaponFired')) if (e.target.kind === 'object' && !firstBySource.has(e.source)) firstBySource.set(e.source, e.target.id);
    return new Set(firstBySource.values());
  };

  it('without the flag the two tanks shoot two different rangers first', () => {
    expect(firstTargets(false).size).toBe(2);
  });

  it('with the flag both open fire on the same ranger', () => {
    expect(firstTargets(true).size).toBe(1);
  });
});

describe('the team orders carry the flag', () => {
  it('teamHunt and teamAttackArea of a team whose template has the flag issue it; an unflagged team does not', () => {
    const run = (flag: boolean) => {
      const { h, inst } = activeTeam({ attackCommonTarget: flag }, [], 2);
      h.tick(2);
      teamHunt(h.ai, inst);
      teamAttackArea(h.ai, inst, 'InnerPerimeter1');
      return { hunt: h.commandsOf('hunt').at(-1), attackArea: h.commandsOf('attackArea').at(-1) };
    };
    const flagged = run(true);
    expect(flagged.hunt?.commonTarget).toBe(true);
    expect(flagged.attackArea?.commonTarget).toBe(true);
    const plain = run(false);
    expect(plain.hunt?.commonTarget).toBeUndefined();
    expect(plain.attackArea?.commonTarget).toBeUndefined();
  });
});
