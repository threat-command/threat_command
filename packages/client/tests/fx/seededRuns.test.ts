// A power that is running when the client was not told of its launch (a load, a late join, a look not yet on the screen) begins from the snapshot's running-power rows
// (`PowerRuns.seed`, `PlayerBlock.runs`): the look is the one the launch event would have started, at the same age, with the time left the rules give. The expected numbers are the rules'
// seconds (Total Mobilisation 45 s, Final Notice 15 s, Lean Draw 15 s) at 30 ticks a second.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PowerRuns, SKIN, noSkin, powerBook } from '../../src/fx/powerLook';
import type { PowerEvent, PowerPose, PowerRunRow, PowerSkin, PowerWorld } from '../../src/fx/powerLook';

const rules = { objects: JSON.parse(readFileSync(new URL('../../../../content/packs/u2050-rules/rules/objects.json', import.meta.url), 'utf8')) as { entries: unknown[] } };
const book = powerBook(rules);
const T = (s: string): string => `u2050.${s}`;
const pose = (id: number, template: string, owner: number, over: Partial<PowerPose> = {}): PowerPose =>
  ({ id, template: T(template), owner, x: id * 40, y: 0, z: 0, yaw: 0, health: 1, dead: false, ghost: false, contained: false, masked: false, construction: 100, ...over });
const fired = (power: string, tick: number, player: number): PowerEvent => ({ type: 'specialPowerFired', tick, player, power: T(`Power_${power}`) });

/** Player 1 and 3 are allies, player 2 an enemy of both. */
const allies = (a: number, b: number): boolean => a === b || (a !== 2 && b !== 2);
const worldOf = (viewer: number): PowerWorld => ({ viewer, allies, enemies: (a: number, b: number) => !allies(a, b) });
const skinOf = (r: PowerRuns, p: PowerPose, time: number, world: PowerWorld): PowerSkin | null => {
  const s = noSkin();
  return r.skin(p, time, world, s) ? { ...s, rgb: [...s.rgb] as PowerSkin['rgb'] } : null;
};

const yards = (): PowerPose[] => [pose(1, 'DrillYard', 1), pose(2, 'AssemblyPlant', 1), pose(3, 'Hive', 1)];

describe('a run begun from the snapshot', () => {
  it('Total Mobilisation: the sirens of a run seeded from its row are those of the run its launch event began, at the same age', () => {
    const world = worldOf(1);
    const cur = new Map(yards().map((p) => [p.id, p]));
    const byEvent = new PowerRuns(book);
    byEvent.event(fired('TotalMobilisation', 100, 1));
    byEvent.sync(200, cur, cur, world);
    const seeded = new PowerRuns(book);
    seeded.sync(200, cur, cur, world);
    // the launch was 100 ticks ago: its end is 1350 ticks after the launch
    seeded.seed(1, [{ kind: 'mobilise', until: 1450, off: 1450, target: 0 }], 200, world);
    for (const id of [1, 3]) {
      const a = skinOf(byEvent, cur.get(id)!, 200, world);
      expect(a?.kind, `yard ${id} wears the siren`).toBe(SKIN.siren);
      expect(skinOf(seeded, cur.get(id)!, 200, world), `yard ${id}`).toEqual(a);
    }
    expect(skinOf(seeded, cur.get(2)!, 200, world), 'an assembly plant is not a yard').toBeNull();
    for (const t of [230, 900, 1449]) {
      for (const id of [1, 3]) expect(skinOf(seeded, cur.get(id)!, t, world), `tick ${t}, yard ${id}`).toEqual(skinOf(byEvent, cur.get(id)!, t, world));
    }
  });

  it('the time left is the one the snapshot gives: the look is over on the tick its row says', () => {
    const world = worldOf(1);
    const cur = new Map(yards().map((p) => [p.id, p]));
    const r = new PowerRuns(book);
    r.sync(1000, cur, cur, world);
    r.seed(1, [{ kind: 'mobilise', until: 1100, off: 1100, target: 0 }], 1000, world);
    expect(skinOf(r, cur.get(1)!, 1099, world)?.kind).toBe(SKIN.siren);
    r.sync(1100, cur, cur, world);
    expect(r.runs, 'dropped on its end tick').toHaveLength(0);
  });

  it('a row the launch event already began is kept, not doubled', () => {
    const world = worldOf(1);
    const cur = new Map(yards().map((p) => [p.id, p]));
    const r = new PowerRuns(book);
    r.event(fired('TotalMobilisation', 100, 1));
    r.sync(200, cur, cur, world);
    r.seed(1, [{ kind: 'mobilise', until: 1450, off: 1450, target: 0 }], 200, world);
    r.seed(1, [{ kind: 'mobilise', until: 1450, off: 1450, target: 0 }], 201, world);
    expect(r.runs).toHaveLength(1);
    expect(r.runs[0]!.from).toBe(100);
  });

  it('a Final Notice row begins on its own object only', () => {
    const world = worldOf(1);
    const cur = new Map([pose(7, 'Decree', 1), pose(8, 'Decree', 1)].map((p) => [p.id, p]));
    const r = new PowerRuns(book);
    r.sync(300, cur, cur, world);
    r.seed(1, [{ kind: 'notice', until: 750, off: 750, target: 7 }], 300, world);
    // 15 s from the launch at 300: the look rises over its first six ticks, so it is read at tick 310
    expect(skinOf(r, cur.get(7)!, 310, world)?.kind).toBe(SKIN.notice);
    expect(skinOf(r, cur.get(8)!, 310, world)).toBeNull();
  });

  it('a row whose after-state is over is not begun, and a kind with no look is skipped', () => {
    const world = worldOf(1);
    const r = new PowerRuns(book);
    r.sync(500, new Map(), new Map(), world);
    r.seed(1, [{ kind: 'mobilise', until: 500, off: 500, target: 0 }, { kind: 'blackout', until: 900, off: 900, target: 0 }], 500, world);
    expect(r.runs).toHaveLength(0);
  });
});

describe('who is shown a seeded run', () => {
  it('a Lean Draw row of an enemy is not begun; an ally\'s and one\'s own are', () => {
    const cur = new Map([pose(1, 'Levy', 1), pose(4, 'Levy', 2)].map((p) => [p.id, p]));
    const row: PowerRunRow = { kind: 'lean', until: 1000, off: 1000, target: 0 };
    const lean = (viewer: number, by: number): number => {
      const r = new PowerRuns(book);
      r.sync(100, cur, cur, worldOf(viewer));
      r.seed(by, [row], 100, worldOf(viewer));
      return r.runs.length;
    };
    expect(lean(1, 2), 'an enemy of the viewer').toBe(0);
    expect(lean(3, 1), 'an ally of the viewer').toBe(1);
    expect(lean(2, 2), 'its own launcher').toBe(1);
  });

  it('a public run of an enemy is begun for everyone who sees it (a launch is public)', () => {
    const cur = new Map([pose(4, 'DrillYard', 2)].map((p) => [p.id, p]));
    const r = new PowerRuns(book);
    r.sync(100, cur, cur, worldOf(1));
    r.seed(2, [{ kind: 'mobilise', until: 1000, off: 1000, target: 0 }], 100, worldOf(1));
    expect(r.runs).toHaveLength(1);
    expect(r.runs[0]!.by).toBe(2);
  });
});

describe('a Blackout or a hack begun from the snapshot', () => {
  const MESH = T('Power_MeshHack');
  it('a hack seeded from its row is the run its launch events began: same launch, end, victim, category and noise', () => {
    const byEvent = new PowerRuns(book);
    byEvent.event({ type: 'specialPowerFired', tick: 100, player: 1, power: MESH } as PowerEvent);
    byEvent.event({ type: 'hackIncoming', tick: 100, target: 3, by: 1, category: 'power', durationTicks: 90 } as PowerEvent);
    const seeded = new PowerRuns(book);
    seeded.seed(1, [{ kind: 'hack', until: 190, off: 190, target: 0, from: 100, victim: 3, category: 'power', power: MESH }], 130, worldOf(3));
    expect(byEvent.runs).toHaveLength(1);
    expect(seeded.runs).toEqual(byEvent.runs);
    expect(seeded.runs[0]).toMatchObject({ kind: 'hack', from: 100, until: 190, victims: [3], category: 'power', style: 'argent' });
  });

  it('the hacker and the victim are seeded a hack; no other player is', () => {
    const row = [{ kind: 'hack', until: 190, off: 190, target: 0, from: 100, victim: 3, category: 'power', power: MESH }];
    for (const viewer of [1, 3]) {
      const r = new PowerRuns(book);
      r.seed(1, row, 130, worldOf(viewer));
      expect(r.runs, `viewer ${viewer}`).toHaveLength(1);
    }
    const other = new PowerRuns(book);
    other.seed(1, row, 130, worldOf(2));
    expect(other.runs, 'an enemy who is neither').toEqual([]);
  });

  it('a Blackout seeded from one row per victim is the run its launch event began: both victims, the lift after the outage', () => {
    const byEvent = new PowerRuns(book);
    byEvent.event({ type: 'blackoutStarted', tick: 100, by: 1, victims: [2, 3], durationTicks: 150 } as PowerEvent);
    const seeded = new PowerRuns(book);
    seeded.seed(1, [
      { kind: 'blackout', until: 250, off: 250, target: 0, from: 100, victim: 2 },
      { kind: 'blackout', until: 250, off: 250, target: 0, from: 100, victim: 3 },
    ], 130, worldOf(2));
    expect(byEvent.runs).toHaveLength(1);
    expect(seeded.runs).toEqual(byEvent.runs);
    expect(seeded.runs[0]).toMatchObject({ kind: 'blackout', from: 100, until: 250, off: 274, victims: [2, 3] });
  });

  it('a row whose outage is over at the tick is not begun', () => {
    const r = new PowerRuns(book);
    r.seed(1, [{ kind: 'hack', until: 190, off: 190, target: 0, from: 100, victim: 3, category: 'power', power: MESH }], 190, worldOf(3));
    expect(r.runs).toEqual([]);
  });
});

