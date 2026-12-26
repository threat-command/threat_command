// Campaign T1 (docs/plans/campaign-act1.md sections 2, 3 and 6): the conditions `areaHas` and `timerDone`, the actions `startTimer`, `powerCut` and `camera`, a route on
// `orderTeam`, and placed `objects`. Each is checked on a hand-built world through what the player or the page sees: says, events, the command log, the objects.
import { describe, expect, it } from 'vitest';
import type { Action, Condition, MissionDoc } from '@threat-command/packs/sim';
import { setStatus } from '../../src/core/status';
import { inspect } from '../../src';
import { issued, missionDoc, missionWorld } from './missionWorld';
import type { MissionWorld } from './missionWorld';

const says = (g: MissionWorld): string[] => g.ofType('missionSay').map((e) => e.line);
const once = (when: Condition[], line = 'x'): MissionDoc['triggers'] => [{ id: 't', when, do: [{ type: 'say', line }] }];

describe('areaHas', () => {
  const landing = (extra: Partial<MissionDoc> = {}, when: Condition[] = [{ type: 'areaHas', area: 'landing', player: 1, count: 1 }]): MissionDoc => missionDoc({ triggers: once(when), ...extra });

  it('is false with nothing in the circle, true with a finished object of the player inside, false again for an object outside', () => {
    const empty = missionWorld(landing());
    empty.make('u2050.Levy', 1, 900, 900); // the circle is (600, 600) r 100
    empty.run(3);
    expect(says(empty)).toEqual([]);
    const inside = missionWorld(landing());
    inside.make('u2050.Levy', 1, 650, 600);
    inside.run(3);
    expect(says(inside)).toEqual(['x']);
  });

  it('counts only live, finished objects: a destroyed one and one under construction do not count', () => {
    const g = missionWorld(landing());
    const dead = g.make('u2050.Levy', 1, 600, 600);
    setStatus(dead.status, 'destroyed', true);
    const building = g.world.create('u2050.RailBattery', 1, { x: 620, y: 600, z: 0 }, 0);
    setStatus(building.status, 'underConstruction', true);
    g.run(3);
    expect(says(g)).toEqual([]);
    const dying = missionWorld(landing());
    setStatus(dying.make('u2050.Levy', 1, 600, 600).status, 'dying', true);
    dying.run(3);
    expect(says(dying)).toEqual([]);
  });

  it('needs `count` of them, and another player\'s object inside does not count for this player', () => {
    const g = missionWorld(landing({}, [{ type: 'areaHas', area: 'landing', player: 1, count: 2 }]));
    g.make('u2050.Levy', 1, 600, 600);
    g.make('u2050.Levy', 2, 610, 600);
    g.run(3);
    expect(says(g)).toEqual([]);
    g.make('u2050.Levy', 1, 590, 600);
    g.run(3);
    expect(says(g)).toEqual(['x']);
  });

  it('with `team`: counts the team\'s recorded members only, and an aircraft overhead counts', () => {
    const doc = missionDoc({
      units: [{ team: 'air', owner: 1, at: 'ridge', units: [{ template: 'u2050.Kite', count: 1 }] }, { team: 'foot', owner: 1, at: 'landing', units: [{ template: 'u2050.Levy', count: 2 }] }],
      triggers: [
        { id: 'a', when: [{ type: 'areaHas', area: 'ridge', team: 'air', count: 1 }], do: [{ type: 'say', line: 'air at ridge' }] },
        { id: 'b', when: [{ type: 'areaHas', area: 'ridge', team: 'foot', count: 1 }], do: [{ type: 'say', line: 'foot at ridge' }] },
        { id: 'c', when: [{ type: 'areaHas', area: 'landing', team: 'foot', count: 2 }], do: [{ type: 'say', line: 'foot at landing' }] },
        { id: 'd', when: [{ type: 'areaHas', area: 'landing', team: 'foot', count: 3 }], do: [{ type: 'say', line: 'three' }] },
      ],
    });
    const g = missionWorld(doc);
    expect(g.world.objectsOf(1).some((o) => o.template.id === 'u2050.Kite')).toBe(true);
    g.run(3);
    expect(says(g).sort()).toEqual(['air at ridge', 'foot at landing']);
  });
});

describe('startTimer and timerDone', () => {
  const doc = (): MissionDoc => missionDoc({
    timers: [{ id: 'relief', shown: true }, { id: 'never', shown: false }],
    triggers: [
      { id: 'go', when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'startTimer', timer: 'relief', seconds: { easy: 2, normal: 3, hard: 4 } }] },
      { id: 'done', when: [{ type: 'timerDone', timer: 'relief' }], do: [{ type: 'say', line: 'relief' }] },
      { id: 'idle', when: [{ type: 'timerDone', timer: 'never' }], do: [{ type: 'say', line: 'never' }] },
    ],
  });

  it('the timer ends 60 ticks (Easy: 2 s) after its start command, is in the view meanwhile, and `timerDone` is true on exactly the end tick', () => {
    const g = missionWorld(doc());
    expect(g.world.mission?.()?.timers).toEqual([]);
    g.run(200);
    const start = issued(g).find((l) => l.command.type === 'mission.timer');
    expect(start?.command).toEqual({ type: 'mission.timer', player: 0, timer: 'relief', seconds: 2 });
    const end = (start?.tick as number) + 60;
    expect(g.world.mission?.()?.timers).toEqual([{ id: 'relief', end }]);
    const said = g.ofType('missionSay');
    expect(said.map((e) => [e.line, e.tick])).toEqual([['relief', end]]); // 'never' was never started, so it never fires
  });

  it('starting a running timer restarts it', () => {
    const g = missionWorld(doc());
    g.run(40);
    const first = g.world.mission?.()?.timers?.[0]?.end as number;
    g.world.enqueue({ type: 'mission.timer', player: 0, timer: 'relief', seconds: 10 }, 'ai');
    g.run(2);
    const second = g.world.mission?.()?.timers?.[0]?.end as number;
    expect(second).toBeGreaterThan(first);
    expect(g.world.mission?.()?.timers).toHaveLength(1);
  });

  it('a timer the document does not declare is ignored, and a mission with no timers has no `timers` in its view', () => {
    const g = missionWorld(doc());
    g.world.enqueue({ type: 'mission.timer', player: 0, timer: 'ghost', seconds: 1 }, 'ai');
    g.run(2);
    expect(g.world.mission?.()?.timers).toEqual([]);
    const plain = missionWorld(missionDoc());
    plain.world.enqueue({ type: 'mission.timer', player: 0, timer: 'relief', seconds: 1 }, 'ai');
    plain.run(2);
    expect('timers' in (plain.world.mission?.() ?? {})).toBe(false);
  });
});

describe('orderTeam with a route', () => {
  const route = (order: 'move' | 'attackMove', via: string[]): MissionDoc => missionDoc({
    areas: [{ id: 'landing', circle: [600, 600, 100] }, { id: 'ridge', circle: [1500, 600, 100] }, { id: 'ford', circle: [1000, 700, 50] }, { id: 'bridge', circle: [800, 650, 50] }],
    teams: [{ id: 'probe', owner: 3, units: [{ template: 'u2050.Levy', count: 2 }] }],
    triggers: [{ id: 'go', when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'spawnTeam', team: 'probe', at: 'ridge' }, { type: 'orderTeam', team: 'probe', order, to: 'landing', via }] }],
  });

  it.each(['move', 'attackMove'] as const)('%s: the first leg now, each later leg queued behind it, all in one tick', (order) => {
    const g = missionWorld(route(order, ['ford', 'bridge']));
    g.run(80);
    const orders = issued(g).filter((l) => l.command.type === order);
    expect(orders.length).toBe(3);
    expect(new Set(orders.map((l) => l.tick)).size).toBe(1);
    expect(orders.map((l) => { const c = l.command as { to: { x: number; y: number }; queue?: true }; return [c.to.x, c.to.y, c.queue ?? false]; })).toEqual([[1000, 700, false], [800, 650, true], [600, 600, true]]);
  });

  it('without `via` the order is one plain order, as before', () => {
    const g = missionWorld(route('attackMove', []));
    g.run(80);
    const orders = issued(g).filter((l) => l.command.type === 'attackMove').map((l) => l.command);
    expect(orders).toHaveLength(1);
    expect('queue' in (orders[0] as object)).toBe(false);
  });

  it('the units follow the route: they pass the first area before the destination', () => {
    const g = missionWorld(route('move', ['ford']));
    let nearFord = false;
    for (let i = 0; i < 1500 && !nearFord; i++) {
      g.run(1);
      nearFord = g.world.objectsOf(3).some((o) => Math.hypot(o.pos.x - 1000, o.pos.y - 700) < 80);
    }
    expect(nearFord).toBe(true);
  });
});

describe('camera', () => {
  it('emits missionCamera at the area centre; an unknown area emits nothing', () => {
    const triggers: MissionDoc['triggers'] = [{ id: 'c', when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'camera', to: 'ridge' }, { type: 'camera', to: 'nowhere' }] }];
    const g = missionWorld(missionDoc({ triggers }));
    g.run(40);
    expect(g.ofType('missionCamera').map((e) => [e.x, e.y])).toEqual([[1500, 600]]);
  });
});

describe('powerCut and placed objects', () => {
  const site = (): Partial<MissionDoc> => ({
    objects: [
      { team: 'site', owner: 1, template: 'u2050.FusionPlant', at: [900, 900] },
      { team: 'site', owner: 1, template: 'u2050.RailBattery', at: [1000, 900], yaw: 1 },
    ],
    triggers: [{ id: 'cut', when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'powerCut', player: 1, seconds: { easy: 2, normal: 2, hard: 2 } } as Action] }],
  });
  const battery = (g: MissionWorld) => g.world.objectsOf(1).find((o) => o.template.id === 'u2050.RailBattery')!;
  const off = (g: MissionWorld): boolean => inspect(g.world, battery(g).id)?.disabled.includes('underpowered') === true;

  it('placed objects stand at their exact point and yaw, complete, and are recorded in their team', () => {
    const g = missionWorld(missionDoc(site()));
    const b = battery(g);
    expect([b.pos.x, b.pos.y, b.yaw]).toEqual([1000, 900, 1]);
    expect(b.constructionPercent).toBe(-1);
    expect(g.world.missionState?.teams.find((t) => t.id === 'site')?.members).toEqual(g.world.objectsOf(1).filter((o) => o.template.id !== 'u2050.CommandHub').map((o) => o.id));
  });

  it('a placed power source powers a placed defence; without the source the same defence is offline', () => {
    const g = missionWorld(missionDoc({ ...site(), triggers: [] }));
    g.run(5);
    expect(off(g)).toBe(false);
    const bare = missionWorld(missionDoc({ objects: [{ team: 'site', owner: 1, template: 'u2050.RailBattery', at: [1000, 900] }] }));
    bare.run(5);
    expect(off(bare)).toBe(true);
  });

  it('the cut takes the player\'s power for `seconds` on the Blackout\'s ticks: off on T .. T+59, back on at T+60; the defence goes offline and back', () => {
    const g = missionWorld(missionDoc(site()));
    g.run(40);
    const cut = issued(g).find((l) => l.command.type === 'mission.powerCut');
    expect(cut?.command).toEqual({ type: 'mission.powerCut', player: 0, target: 1, seconds: 2 });
    const t = cut?.tick as number;
    expect(off(g)).toBe(true); // the cut has been applied
    g.run(80);
    expect(off(g)).toBe(false); // and has ended
    const changes = g.ofType('powerChanged').filter((e) => e.player === 1).map((e) => [e.tick, e.brownOut]);
    expect(changes).toContainEqual([t, true]);
    expect(changes).toContainEqual([t + 60, false]);
    expect(changes.filter(([tick]) => (tick as number) > t && (tick as number) < t + 60)).toEqual([]); // no change in between
  });
});
