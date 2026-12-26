// Campaign rework Track S (docs/plans/campaign-rework.md section 4, A1 and A2): `not`, the timed `areaHas` (a hold), and the timer clear. Hand-built worlds, read through what
// the page sees: says, the mission view's timers, the command log, a restored checkpoint.
import { describe, expect, it } from 'vitest';
import type { Condition, MissionDoc } from '@threat-command/packs/sim';
import { setStatus } from '../../src/core/status';
import type { SimObject } from '../../src';
import { issued, missionDoc, missionWorld } from './missionWorld';
import type { MissionWorld } from './missionWorld';

const says = (g: MissionWorld): string[] => g.ofType('missionSay').map((e) => e.line);
const timers = (g: MissionWorld): { id: string; end: number }[] => [...(g.world.mission?.()?.timers ?? [])];
const inLanding = { type: 'areaHas', area: 'landing', player: 1, count: 1 } as const;
const gone = (o: SimObject): void => setStatus(o.status, 'destroyed', true);
const hold = (extra: Partial<MissionDoc> = {}, before: Condition[] = [], secs = 2): MissionDoc => missionDoc({
  timers: [{ id: 'uplink', shown: true }],
  triggers: [{ id: 'h', when: [...before, { ...inLanding, forSeconds: secs, timer: 'uplink' }], do: [{ type: 'say', line: 'uplinked' }] }],
  ...extra,
});

describe('not', () => {
  const doc = (when: Condition[]): MissionDoc => missionDoc({ triggers: [{ id: 't', when, do: [{ type: 'say', line: 'x' }] }] });
  it('is true while the inner condition fails, false while it holds, and flips when the world changes', () => {
    const g = missionWorld(doc([{ type: 'not', of: inLanding }]));
    g.run(2);
    expect(says(g)).toEqual(['x']); // nothing in the circle: not(areaHas) holds
    const h = missionWorld(doc([{ type: 'not', of: inLanding }]));
    h.make('u2050.Levy', 1, 600, 600);
    h.run(3);
    expect(says(h)).toEqual([]); // a unit is inside: not(areaHas) is false
  });
  it('nests: not(not(x)) is x, and it works inside any', () => {
    const inside = missionWorld(doc([{ type: 'not', of: { type: 'not', of: inLanding } }]));
    inside.make('u2050.Levy', 1, 600, 600);
    inside.run(2);
    expect(says(inside)).toEqual(['x']);
    const empty = missionWorld(doc([{ type: 'not', of: { type: 'not', of: inLanding } }]));
    empty.run(2);
    expect(says(empty)).toEqual([]);
    const anyOf = missionWorld(doc([{ type: 'any', of: [inLanding, { type: 'not', of: { type: 'time', atLeast: 100 } }] }]));
    anyOf.run(2);
    expect(says(anyOf)).toEqual(['x']);
  });
});

describe('a timed areaHas (a hold)', () => {
  it('is true on exactly the tick the hold reaches its seconds, and its shown timer runs from the tick the hold began', () => {
    const g = missionWorld(hold());
    g.make('u2050.Levy', 1, 600, 600);
    g.run(1);
    const [t] = timers(g);
    expect(t?.id).toBe('uplink');
    const end = t?.end as number;
    let at = -1;
    for (let i = 0; i < 100 && at < 0; i++) {
      const tick = g.world.tick;
      g.run(1);
      if (says(g).length > 0) at = tick;
    }
    expect(at + 1).toBe(end); // the director of the step that starts at tick `at` reads tick at+1: 2 s = 60 ticks after the hold began
    expect(end).toBe(61); // began on the first director tick (1)
    expect(says(g)).toEqual(['uplinked']);
  });

  it('resets when the object leaves and re-enters: the timer is cleared on the break and the count starts over', () => {
    const g = missionWorld(hold({}, [], 4));
    const first = g.make('u2050.Levy', 1, 600, 600);
    g.run(60); // 2 s in
    expect(timers(g)).toHaveLength(1);
    gone(first);
    g.run(1);
    expect(timers(g)).toEqual([]); // the break cleared the shown timer
    g.run(30);
    g.make('u2050.Levy', 1, 600, 600); // re-enters at about 3.2 s
    g.run(100); // 3.3 s later: a hold that kept its first start would be done (first began at 0, 4 s)
    expect(says(g)).toEqual([]);
    g.run(40);
    expect(says(g)).toEqual(['uplinked']);
  });

  it('updates even when it is listed after a false condition: it begins, shows its timer, and resets while an earlier condition is still false', () => {
    const g = missionWorld(hold({}, [{ type: 'time', atLeast: 1000 }], 2));
    const o = g.make('u2050.Levy', 1, 600, 600);
    g.run(10);
    expect(timers(g)).toHaveLength(1); // the hold began although `time` is false
    gone(o);
    g.run(2);
    expect(timers(g)).toEqual([]); // and it reset when the area emptied
    g.make('u2050.Levy', 1, 600, 600);
    g.run(10);
    expect(timers(g)).toHaveLength(1);
    expect(timers(g)[0]?.end).toBeGreaterThan(60 + 10); // a fresh 2 s from the re-entry, not the first start
  });

  it('with the earlier condition true only later, the hold that began first is the one counted', () => {
    const g = missionWorld(hold({}, [{ type: 'time', atLeast: 1 }], 2)); // time is true from 30 ticks; the hold from tick 0
    g.make('u2050.Levy', 1, 600, 600);
    g.run(59);
    expect(says(g)).toEqual([]);
    g.run(3);
    expect(says(g)).toEqual(['uplinked']);
  });

  it('works for a team count and issues the timer as the director\'s own commands', () => {
    const g = missionWorld(hold());
    g.make('u2050.Levy', 1, 600, 600);
    g.run(70);
    expect(issued(g).filter((l) => l.command.type === 'mission.timer').map((l) => l.command)).toEqual([{ type: 'mission.timer', player: 0, timer: 'uplink', seconds: 2 }]);
  });

  it('a mission without a timed areaHas keeps no record of holds', () => {
    const g = missionWorld(missionDoc({ triggers: [{ id: 't', when: [inLanding], do: [{ type: 'say', line: 'x' }] }] }));
    g.run(2);
    const saved = JSON.stringify(g.world.checkpoint());
    expect(saved).not.toContain('"holds"');
  });
});

describe('the timer clear', () => {
  it('seconds null removes a running timer and leaves a stopped one alone; timerDone is false again', () => {
    const doc = missionDoc({ timers: [{ id: 'a', shown: true }, { id: 'b', shown: true }], triggers: [{ id: 't', when: [{ type: 'timerDone', timer: 'a' }], do: [{ type: 'say', line: 'a done' }] }, { id: 's', when: [{ type: 'time', atLeast: 0 }], do: [{ type: 'startTimer', timer: 'a', seconds: 5 }, { type: 'startTimer', timer: 'b', seconds: 5 }] }] });
    const g = missionWorld(doc);
    g.run(2);
    expect(timers(g).map((t) => t.id)).toEqual(['a', 'b']);
    g.world.enqueue({ type: 'mission.timer', player: 0, timer: 'a', seconds: null }, 'ai');
    g.world.enqueue({ type: 'mission.timer', player: 0, timer: 'zzz', seconds: null }, 'ai');
    g.run(1);
    expect(timers(g).map((t) => t.id)).toEqual(['b']);
    g.run(200);
    expect(says(g)).toEqual([]);
  });
});

describe('a checkpoint in the middle of a hold', () => {
  type Saved = ReturnType<MissionWorld['world']['checkpoint']>;
  const through = (g: MissionWorld, omit?: Parameters<MissionWorld['world']['checkpoint']>[0]): Saved => JSON.parse(JSON.stringify(g.world.checkpoint(omit))) as Saved;
  const holdingWorld = (): MissionWorld => { const g = missionWorld(hold({}, [], 4)); g.make('u2050.Levy', 1, 600, 600); return g; };

  it('restores with equal hashes and completes on the same tick as the world it was taken from', () => {
    const a = holdingWorld();
    a.run(50);
    const saved = through(a);
    const b = missionWorld(hold({}, [], 4));
    b.make('u2050.Levy', 1, 600, 600);
    b.world.restore(saved); // refuses itself on a differing hash or controllers hash
    expect(b.world.controllersHash()).toBe(a.world.controllersHash());
    expect(timers(b)).toEqual(timers(a));
    const doneAt = (g: MissionWorld): number => { for (let i = 0; i < 400; i++) { const t = g.world.tick; g.run(1); if (says(g).length > 0) return t; } return -1; };
    const ta = doneAt(a);
    expect(ta).toBe(120); // began at tick 0, 4 s
    expect(doneAt(b)).toBe(ta);
  });

  it('a checkpoint that leaves out the holds is refused at the restore', () => {
    const a = holdingWorld();
    a.run(50);
    const omit = { field: 'holds', match: (v: object): boolean => Array.isArray((v as { fired?: unknown }).fired) && Array.isArray((v as { holds?: unknown }).holds) };
    const saved = through(a, { omit });
    const b = missionWorld(hold({}, [], 4));
    b.make('u2050.Levy', 1, 600, 600);
    expect(() => b.world.restore(saved)).toThrow();
  });
});

describe('an all hold that names what broke it', () => {
  const doc = (): MissionDoc => missionDoc({
    timers: [{ id: 'uplink', shown: true }],
    triggers: [{ id: 'h', when: [{ type: 'all', forSeconds: 4, timer: 'uplink', of: [
      { type: 'owns', player: 1, template: 'u2050.Levy', count: 2, brokenSay: 'fewer' },
      { ...inLanding, brokenSay: 'left' },
    ] }], do: [{ type: 'say', line: 'uplinked' }] }],
  });
  it('says only the line of the condition that failed, once per break', () => {
    const g = missionWorld(doc());
    const inside = g.make('u2050.Levy', 1, 600, 600);
    const outside = g.make('u2050.Levy', 1, 1500, 1500);
    g.run(30);
    gone(outside); // two Levies are owned no longer; one is still in the area
    g.run(30);
    expect(says(g)).toEqual(['fewer']);
    g.make('u2050.Levy', 1, 1500, 1500);
    g.run(30);
    gone(inside); // now the area is empty
    g.make('u2050.Levy', 1, 1500, 1500);
    g.run(30);
    expect(says(g)).toEqual(['fewer', 'left']);
  });
});
