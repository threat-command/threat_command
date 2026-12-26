// Campaign Act 2 engine, unit E1 (docs/plans/campaign-act2.md section 3): D1 `deny`, A6 neutral objects and `owns { team }`, A7 a timed `owns`, A8 `areaHas.template`,
// A9 `atLeast`. Hand-built worlds, read through what the page sees (says, timers, the command log, a restored checkpoint).
import { describe, expect, it } from 'vitest';
import type { Condition, MissionDoc } from '@threat-command/packs/sim';
import { compileContent, createSim, flat, realParts, rulesetFromFiles, setStatus } from '../../src';
import { canBuild } from '../../src/commands';
import { loadU2050Files } from '../fixtures/u2050';
import { missionDoc, missionWorld } from './missionWorld';
import type { MissionWorld } from './missionWorld';

const says = (g: MissionWorld): string[] => g.ofType('missionSay').map((e) => e.line);
const timers = (g: MissionWorld): { id: string; end: number }[] => [...(g.world.mission?.()?.timers ?? [])];
const NODE = 'u2050.CommandHub'; // any finished structure will do as a node
const NODES = [[600, 600], [900, 600], [1200, 600]] as const;
const nodeDoc = (owner: 0 | 1 | 2 | 3, when: Condition[], extra: Partial<MissionDoc> = {}): MissionDoc => missionDoc({
  objects: NODES.map(([x, y]) => ({ team: 'grid', owner, template: NODE, at: [x, y] as [number, number] })),
  teams: [{ id: 'grid', owner, units: [] }],
  triggers: [{ id: 't', when, do: [{ type: 'say', line: 'yes' }] }],
  ...extra,
});
const ownsGrid = (count: number, player: 1 | 2 | 3 = 1): Condition => ({ type: 'owns', player, team: 'grid', count });
const nodesOf = (g: MissionWorld, owner: number) => g.world.objectsOf(owner).filter((o) => o.template.id === NODE && o.pos.x >= 600 && o.pos.y === 600 && o.pos.x <= 1200);

describe('A6: neutral mission objects and owns { team }', () => {
  it('owner 0 objects exist, are neutral, and belong to the team; the player counts none until it holds them', () => {
    const g = missionWorld(nodeDoc(0, [ownsGrid(1)]));
    expect(g.world.missionState?.teams.find((t) => t.id === 'grid')?.members).toHaveLength(3);
    expect(nodesOf(g, 0)).toHaveLength(3);
    g.run(3);
    expect(says(g)).toEqual([]); // false: the player owns none of them
  });
  it('is true once enough members are captured by the player, and false for another player', () => {
    const g = missionWorld(nodeDoc(0, [ownsGrid(2)]));
    const nodes = nodesOf(g, 0);
    g.world.changeOwner(nodes[0]!, 1, 'capture');
    g.run(2);
    expect(says(g)).toEqual([]); // one of two
    g.world.changeOwner(nodes[1]!, 1, 'capture');
    g.run(2);
    expect(says(g)).toEqual(['yes']);
    const other = missionWorld(nodeDoc(0, [ownsGrid(1, 2)]));
    other.world.changeOwner(nodesOf(other, 0)[0]!, 1, 'capture');
    other.run(2);
    expect(says(other)).toEqual([]); // slot 2 owns none
  });
  it('a destroyed member does not count; members the player owns count', () => {
    const g = missionWorld(nodeDoc(1, [ownsGrid(3)]));
    g.run(2);
    expect(says(g)).toEqual(['yes']);
    const h = missionWorld(nodeDoc(1, [ownsGrid(3)]));
    setStatus(nodesOf(h, 1)[1]!.status, 'destroyed', true);
    h.run(2);
    expect(says(h)).toEqual([]);
  });
  it('the template form is unchanged', () => {
    const g = missionWorld(missionDoc({ triggers: [{ id: 't', when: [{ type: 'owns', player: 1, template: NODE, count: 1 }], do: [{ type: 'say', line: 'yes' }] }] }));
    g.run(2);
    expect(says(g)).toEqual(['yes']);
  });
});

describe('A7: a timed owns (A2\'s four tests again)', () => {
  const hold = (before: Condition[] = [], secs = 2): MissionDoc => nodeDoc(0, [...before, { ...ownsGrid(1), forSeconds: secs, timer: 'bell' }], { timers: [{ id: 'bell', shown: true }] });
  const grab = (g: MissionWorld) => {
    const n = nodesOf(g, 0)[0]!;
    g.world.changeOwner(n, 1, 'capture');
    return n;
  };
  it('is true on exactly the tick the hold reaches its seconds, and its timer runs from the tick the hold began', () => {
    const g = missionWorld(hold());
    grab(g);
    g.run(1);
    const end = timers(g)[0]?.end as number;
    expect(end).toBe(61);
    let at = -1;
    for (let i = 0; i < 100 && at < 0; i++) { const tick = g.world.tick; g.run(1); if (says(g).length > 0) at = tick; }
    expect(at + 1).toBe(end);
    expect(says(g)).toEqual(['yes']);
  });
  it('resets when the member is lost and retaken: the timer clears on the break and the count starts over', () => {
    const g = missionWorld(hold([], 4));
    const n = grab(g);
    g.run(60);
    expect(timers(g)).toHaveLength(1);
    g.world.changeOwner(n, 0, 'revert');
    g.run(1);
    expect(timers(g)).toEqual([]);
    g.run(30);
    g.world.changeOwner(n, 1, 'capture');
    g.run(100);
    expect(says(g)).toEqual([]);
    g.run(40);
    expect(says(g)).toEqual(['yes']);
  });
  it('updates even when listed after a false condition', () => {
    const g = missionWorld(hold([{ type: 'time', atLeast: 1000 }], 2));
    const n = grab(g);
    g.run(10);
    expect(timers(g)).toHaveLength(1);
    g.world.changeOwner(n, 0, 'revert');
    g.run(2);
    expect(timers(g)).toEqual([]);
    g.world.changeOwner(n, 1, 'capture');
    g.run(10);
    expect(timers(g)).toHaveLength(1);
    expect(timers(g)[0]?.end).toBeGreaterThan(70);
  });
  describe('a checkpoint in the middle of the hold', () => {
    type Saved = ReturnType<MissionWorld['world']['checkpoint']>;
    const through = (g: MissionWorld, omit?: Parameters<MissionWorld['world']['checkpoint']>[0]): Saved => JSON.parse(JSON.stringify(g.world.checkpoint(omit))) as Saved;
    const fresh = (): MissionWorld => { const g = missionWorld(hold([], 4)); grab(g); return g; };
    it('restores with equal hashes and completes on the same tick as the world it was taken from', () => {
      const a = fresh();
      a.run(50);
      const saved = through(a);
      const b = fresh();
      b.world.restore(saved);
      expect(b.world.controllersHash()).toBe(a.world.controllersHash());
      const doneAt = (g: MissionWorld): number => { for (let i = 0; i < 400; i++) { const t = g.world.tick; g.run(1); if (says(g).length > 0) return t; } return -1; };
      const ta = doneAt(a);
      expect(ta).toBe(120);
      expect(doneAt(b)).toBe(ta);
    });
    it('a checkpoint that leaves out the holds is refused at the restore', () => {
      const a = fresh();
      a.run(50);
      const omit = { field: 'holds', match: (v: object): boolean => Array.isArray((v as { fired?: unknown }).fired) && Array.isArray((v as { holds?: unknown }).holds) };
      const saved = through(a, { omit });
      expect(() => fresh().world.restore(saved)).toThrow();
    });
  });
  it('an untimed owns keeps no record of holds', () => {
    const g = missionWorld(nodeDoc(0, [ownsGrid(1)]));
    g.run(2);
    expect(JSON.stringify(g.world.checkpoint())).not.toContain('"holds"');
  });
});

describe('A8: areaHas.template', () => {
  const doc = (template: string | undefined): MissionDoc => missionDoc({ triggers: [{ id: 't', when: [{ type: 'areaHas', area: 'landing', player: 1, ...(template === undefined ? {} : { template }), count: 1 }], do: [{ type: 'say', line: 'yes' }] }] });
  it('counts only that template: true with a matching unit, false with only another kind inside', () => {
    const yes = missionWorld(doc('u2050.Levy'));
    yes.make('u2050.Levy', 1, 600, 600);
    yes.run(2);
    expect(says(yes)).toEqual(['yes']);
    const no = missionWorld(doc('u2050.Levy'));
    no.make('u2050.Buzzard', 1, 600, 600);
    no.run(2);
    expect(says(no)).toEqual([]);
  });
  it('without template any object counts, as before', () => {
    const g = missionWorld(doc(undefined));
    g.make('u2050.Buzzard', 1, 600, 600);
    g.run(2);
    expect(says(g)).toEqual(['yes']);
  });
});

describe('A9: atLeast', () => {
  const never: Condition = { type: 'time', atLeast: 100000 };
  const now: Condition = { type: 'time', atLeast: 0 };
  const check = (count: number, of: Condition[]): string[] => {
    const g = missionWorld(missionDoc({ triggers: [{ id: 't', when: [{ type: 'atLeast', count, of }], do: [{ type: 'say', line: 'yes' }] }] }));
    g.run(3);
    return says(g);
  };
  it('is true with exactly count conditions holding and false with one more needed', () => {
    expect(check(2, [now, never, now])).toEqual(['yes']);
    expect(check(3, [now, never, now])).toEqual([]);
    expect(check(1, [never, never, now])).toEqual(['yes']);
    expect(check(1, [never, never])).toEqual([]);
  });
  it('nests with not and any', () => {
    expect(check(2, [{ type: 'not', of: never }, { type: 'any', of: [never, now] }])).toEqual(['yes']);
    expect(check(2, [{ type: 'not', of: now }, { type: 'any', of: [never, now] }])).toEqual([]);
  });
});

describe('D1: a human deny list', () => {
  const DENIED = 'u2050.Mason';
  const withDeny = (deny: string[] | undefined): MissionDoc => {
    const d = missionDoc();
    return { ...d, players: d.players.map((p) => (p.slot === 1 && p.kind === 'human' && deny !== undefined ? { ...p, deny } : p)) };
  };
  it('refuses a denied template for slot 1 only; an AI slot, another template and a mission with no deny are unchanged', () => {
    const g = missionWorld(withDeny([DENIED]));
    const plain = missionWorld(withDeny(undefined));
    const t = g.world.content.template(DENIED)!;
    expect(canBuild(plain.world, 1, t)).toBeNull(); // buildable with no deny: the baseline the refusal is measured against
    expect(canBuild(g.world, 1, t)).toBe('notBuildable');
    expect(canBuild(g.world, 2, t)).toBe(canBuild(plain.world, 2, t));
    expect(canBuild(g.world, 3, t)).toBe(canBuild(plain.world, 3, t));
    const other = g.world.content.template('u2050.Buzzard')!;
    expect(canBuild(g.world, 1, other)).toBe(canBuild(plain.world, 1, other));
  });
  it('a non-mission world is unchanged', () => {
    const map = flat(300, 300, 0);
    const c = compileContent(rulesetFromFiles(loadU2050Files()));
    const parts = realParts(map, c);
    const world = createSim({ seed: 1, content: parts.content ?? c, map, players: [{ index: 1, faction: 'u2050.FactionArgent', color: 1, money: 1000 }], factories: parts.factories, services: parts.services });
    parts.bind?.(world);
    expect(world.missionSpec).toBeUndefined();
    expect(canBuild(world, 1, world.content.template(DENIED)!)).toBeNull();
  });
  it('the refusal reaches the command: a denied train order for slot 1 is rejected, and the same order by the AI slot is not', () => {
    const rejected = (g: MissionWorld, player: 1 | 2): string[] => {
      g.world.enqueue({ type: 'train', player, objects: [g.hubs[player]!.id], template: DENIED }, 'player');
      return g.run(2).flatMap((e) => (e.type === 'commandRejected' ? [e.reason] : []));
    };
    expect(rejected(missionWorld(withDeny([DENIED])), 1)).toEqual(['notBuildable']);
    expect(rejected(missionWorld(withDeny(undefined)), 1)).toEqual([]);
    expect(rejected(missionWorld(withDeny([DENIED])), 2)).toEqual([]);
  });
});
