// Independent QA checks for 2050 rule F (tester run, uncommitted). Uses the committed rules pack as shipped (no edit hook), real engine parts, flat map.
import { describe, expect, it, vi } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { hasStatus, setStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FROM = { x: 100, y: 150 };
const TO = { x: 700, y: 150 };
const FOE_AT = { x: 400, y: 210 }; // 60 off the road, midway: inside the 180 Coilgun reach for about 6 s of the drive
const TICKS = 600;
const DISABLE_AT = 200; // a tick at which the Sabre is already shooting on its road
const KILL_AT = 200;

type Shot = Extract<SimEvent, { type: 'weaponFired' }>;

interface Opts {
  template?: string;
  foe?: string | null;
  foeHeal?: boolean;
  retaliation?: boolean;
  order?: 'move' | 'attackMove';
  computer?: boolean;
  ticks?: number;
  /** Runs before the first tick. */
  before?: (w: U2050World, driver: SimObject, foe: SimObject | undefined) => void;
  /** Runs before each tick n (0-based). */
  each?: (n: number, w: U2050World, driver: SimObject, foe: SimObject | undefined) => void;
  /** Spy on the threat-ranked query. */
  spy?: boolean;
}

interface Run {
  w: U2050World;
  driver: SimObject;
  foe: SimObject | undefined;
  track: string[];
  states: string[];
  xs: number[];
  shots: { tick: number; target: number | null; dist: number }[];
  foeDeadAt: number | null;
  findRankedCalls: number;
}

function run(o: Opts = {}): Run {
  const w = u2050World(1);
  if (o.computer === true) w.world.players[ARGENT]!.type = 'computer';
  else w.world.enqueue({ type: 'setRetaliation', player: ARGENT, on: o.retaliation !== false });
  const driver = w.make(o.template ?? 'u2050.Sabre', ARGENT, FROM.x, FROM.y);
  const foe = o.foe === null ? undefined : w.make(o.foe ?? 'u2050.Hauler', KILN, FOE_AT.x, FOE_AT.y);
  o.before?.(w, driver, foe);
  const order = o.order ?? 'move';
  w.world.enqueue({ type: order, player: ARGENT, objects: [driver.id], to: TO }, o.computer === true ? 'ai' : 'player');
  const targeting = w.world.services.combat.targeting;
  const spy = o.spy === true ? vi.spyOn(targeting, 'findRanked') : undefined;
  const r: Run = { w, driver, foe, track: [], states: [], xs: [], shots: [], foeDeadAt: null, findRankedCalls: 0 };
  const n = o.ticks ?? TICKS;
  for (let i = 0; i < n; i++) {
    o.each?.(i, w, driver, foe);
    const callsBefore = spy?.mock.calls.length ?? 0;
    const stateBefore = driver.slots.ai!.stateName();
    for (const e of w.run(1)) {
      if (e.type === 'weaponFired' && e.source === driver.id) {
        const t = (e as Shot).target;
        r.shots.push({ tick: i + 1, target: t.kind === 'object' ? t.id : null, dist: foe === undefined ? -1 : Math.hypot(foe.pos.x - driver.pos.x, foe.pos.y - driver.pos.y) });
      }
    }
    if (spy !== undefined && stateBefore === 'moveTo' && driver.slots.ai!.stateName() === 'moveTo') r.findRankedCalls += spy.mock.calls.length - callsBefore; // only the calls made while on the move
    if (foe !== undefined && o.foeHeal !== false && foe.slots.body !== undefined) foe.slots.body.heal(foe.slots.body.maxHealth);
    if (foe !== undefined && r.foeDeadAt === null && ((foe.slots.body?.health ?? 1) <= 0 || hasStatus(foe.status, 'dying') || hasStatus(foe.status, 'destroyed'))) r.foeDeadAt = i + 1;
    r.track.push(`${driver.pos.x.toFixed(4)},${driver.pos.y.toFixed(4)},${driver.yaw.toFixed(5)}`);
    r.xs.push(driver.pos.x);
    r.states.push(driver.slots.ai!.stateName());
  }
  spy?.mockRestore();
  return r;
}

const moved = (r: Run): string[] => { const k = r.states.findIndex((s) => s !== 'moveTo'); return k < 0 ? r.track : r.track.slice(0, k); };
const movingShots = (r: Run): number => r.shots.filter((_, i) => r.states[r.shots[i]!.tick - 1] === 'moveTo').length;

describe('cond 2: a move order is obeyed while the turret fires', () => {
  it('Sabre: fires at the foe on the move; position and yaw match the no-foe run tick for tick; still moving while it fires', () => {
    const alone = run({ foe: null });
    const shooting = run({});
    expect(movingShots(shooting)).toBeGreaterThanOrEqual(2);
    expect(shooting.track).toEqual(alone.track);
    const firstShot = shooting.shots[0]!.tick;
    expect(shooting.states.slice(0, firstShot + 5).every((s) => s === 'moveTo')).toBe(true);
    expect(shooting.xs[TICKS - 1]).toBeGreaterThan(690);
  });

  it.each(['u2050.Vigil', 'u2050.Thresher', 'u2050.Dart', 'u2050.Ram'])('%s: fires on the move, track identical to no-foe run', (t) => {
    const alone = run({ template: t, foe: null });
    const shooting = run({ template: t });
    expect(movingShots(shooting)).toBeGreaterThanOrEqual(1);
    expect(moved(shooting).length).toBeGreaterThan(200);
    expect(moved(shooting)).toEqual(moved(alone));
  });

  it('attack-move keeps its meaning: the Sabre stops to fight and does not finish the road', () => {
    const r = run({ order: 'attackMove' });
    expect(r.shots.length).toBeGreaterThan(0);
    const stopX = r.xs[r.shots[0]!.tick - 1]!;
    expect(r.xs[TICKS - 1]!).toBeLessThan(TO.x - 100);
    expect(Math.abs(r.xs[TICKS - 1]! - stopX)).toBeLessThan(5);
  });

  it('retaliation off (person): no shot on the move, same road', () => {
    const off = run({ retaliation: false });
    const alone = run({ foe: null });
    expect(off.shots.length).toBe(0);
    expect(off.track).toEqual(alone.track);
  });

  it('stealthed Sabre (not detected) on a move: no shot, same road', () => {
    const alone = run({ foe: null });
    const r = run({ before: (_w, d) => setStatus(d.status, 'stealthed') });
    expect(r.shots.length).toBe(0);
    expect(r.track).toEqual(alone.track);
  });

  it('EMP-disabled Sabre: no shot once disabled, and the road is the same as a disabled move with nothing to shoot', () => {
    const disable = (n: number, w: U2050World, d: SimObject): void => { if (n === DISABLE_AT) w.world.setDisabled(d, 'emp', true); };
    const alone = run({ foe: null, each: disable });
    const r = run({ each: disable });
    expect(r.shots.filter((s) => s.tick <= DISABLE_AT).length).toBeGreaterThan(0); // it was firing before
    expect(r.shots.filter((s) => s.tick > DISABLE_AT + 1).length).toBe(0);
    expect(r.track).toEqual(alone.track);
  });
});

describe('cond 3: only the turreted vehicles get the slot', () => {
  it.each(['u2050.Hail', 'u2050.Pyre', 'u2050.Hush', 'u2050.Static'])('%s on a move with an enemy in reach: no shot on the move, same road', (t) => {
    const alone = run({ template: t, foe: null });
    const r = run({ template: t });
    expect(movingShots(r)).toBe(0);
    expect(moved(r).length).toBeGreaterThan(200);
    expect(moved(r)).toEqual(moved(alone));
  });
});

describe('cond 4: no new range scan per moving unit per tick', () => {
  it('Sabre on a 300-tick move with an enemy in reach: at most one threat query per 30 ticks', () => {
    const r = run({ spy: true, ticks: 300 });
    expect(r.findRankedCalls).toBeGreaterThan(0); // the scan does run (the count is not vacuous)
    expect(r.findRankedCalls).toBeLessThanOrEqual(11);
  });
  it('Sabre on a 300-tick move with nothing near: at most one threat query per 30 ticks', () => {
    const r = run({ spy: true, ticks: 300, foe: null });
    expect(r.findRankedCalls).toBeLessThanOrEqual(11);
  });
  it('Hail (fused gun) on a 300-tick move: no threat query from rule F at all', () => {
    const r = run({ spy: true, ticks: 300, template: 'u2050.Hail' });
    expect(r.findRankedCalls).toBe(0); // only the calls made while the Hail was on its move
  });
});

describe('victim leaves reach or dies mid-move', () => {
  it('every shot is inside reach, and the road is unchanged', () => {
    const alone = run({ foe: null });
    const r = run({ foeHeal: false });
    expect(r.shots.every((s) => s.dist <= 200)).toBe(true);
    expect(r.shots.length).toBeGreaterThan(0);
    expect(r.track).toEqual(alone.track);
  });

  it('the victim destroyed while the Sabre is shooting: shots before, none after, and the road is unchanged', () => {
    const alone = run({ foe: null });
    const r = run({ each: (n, _w, _d, foe) => { if (n === KILL_AT) setStatus(foe!.status, 'destroyed'); } });
    expect(r.shots.filter((s) => s.tick <= KILL_AT).length).toBeGreaterThan(0);
    expect(r.shots.filter((s) => s.tick > KILL_AT + 1).length).toBe(0);
    expect(r.track).toEqual(alone.track);
  });
});

describe('more cases: computer side, mid-ability, dying, save and load', () => {
  it('computer-run Sabre on a move with an enemy in reach: fires on the move, road unchanged', () => {
    const alone = run({ foe: null, computer: true });
    const r = run({ computer: true });
    expect(movingShots(r)).toBeGreaterThanOrEqual(1);
    expect(moved(r)).toEqual(moved(alone));
  });

  it('Sabre mid-ability (usingAbility) on a move: no shot, same road', () => {
    const alone = run({ foe: null });
    const r = run({ before: (_w, d) => setStatus(d.status, 'usingAbility') });
    expect(r.shots.length).toBe(0);
    expect(r.track).toEqual(alone.track);
  });

  it('Sabre that starts dying at tick 100: no shot after it starts dying, road unchanged', () => {
    const alone = run({ foe: null });
    const r = run({ each: (n, _w, d) => { if (n === 100) setStatus(d.status, 'dying'); } });
    expect(r.shots.filter((s) => s.tick > 100).length).toBe(0);
    expect(moved(r).slice(0, 100)).toEqual(moved(alone).slice(0, 100));
  });

  it('saved mid-move while the turret fires (victim held), restored, runs on identically', () => {
    const scene = (): Run => run({ ticks: 0 });
    const a = scene();
    const b = scene();
    void a; void b;
    // Rebuild two identical worlds by hand: the run helper does not expose the world before its loop.
    const mk = () => {
      const w = u2050World(1);
      w.world.enqueue({ type: 'setRetaliation', player: ARGENT, on: true });
      const d = w.make('u2050.Sabre', ARGENT, FROM.x, FROM.y);
      w.make('u2050.Hauler', KILN, FOE_AT.x, FOE_AT.y);
      w.world.enqueue({ type: 'move', player: ARGENT, objects: [d.id], to: TO }, 'player');
      return { w, d };
    };
    const A = mk();
    A.w.run(150); // in reach, firing on the move
    expect(A.w.events.some((e) => e.type === 'weaponFired' && (e as Shot).source === A.d.id)).toBe(true);
    const saved = JSON.parse(JSON.stringify(A.w.world.checkpoint())) as Parameters<typeof A.w.world.restore>[0];
    const B = mk();
    B.w.world.restore(saved as never);
    expect(B.w.world.hash()).toBe(A.w.world.hash());
    for (let i = 0; i < 200; i++) {
      A.w.run(1);
      B.w.run(1);
      if (i % 10 === 0) expect(B.w.world.hash()).toBe(A.w.world.hash());
    }
    expect(B.w.world.hash()).toBe(A.w.world.hash());
    expect(B.w.world.get(B.d.id)!.pos.x).toBe(A.d.pos.x); // the restored object is a new instance: look it up by id
    expect(A.d.pos.x).toBeGreaterThan(500);
  });
});

describe('a move order given while the unit is already shooting', () => {
  /** The unit attacks the foe from tick 0; with `orderAt` it gets a move order then. Returns the ticks of its shots, where it was at the order and at the end, and its states. */
  function attackThenMove(template: string, orderAt: number | null, retaliation = true): { shots: number[]; xOrder: number; xEnd: number; states: string[] } {
    const w = u2050World(1);
    w.world.enqueue({ type: 'setRetaliation', player: ARGENT, on: retaliation });
    const d = w.make(template, ARGENT, FROM.x, FROM.y);
    const f = w.make('u2050.Hauler', KILN, FOE_AT.x, FOE_AT.y);
    w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [d.id], target: f.id }, 'player');
    const shots: number[] = [];
    const states: string[] = [];
    let xOrder = 0;
    for (let i = 1; i <= 240; i++) {
      if (i === orderAt) {
        xOrder = d.pos.x;
        w.world.enqueue({ type: 'move', player: ARGENT, objects: [d.id], to: TO }, 'player');
      }
      f.slots.body?.heal(f.slots.body.maxHealth);
      for (const e of w.run(1)) if (e.type === 'weaponFired' && e.source === d.id) shots.push(i);
      states.push(d.slots.ai!.stateName());
    }
    return { shots, xOrder, xEnd: d.pos.x, states };
  }

  // The unit's shots with no order give its own reload rhythm; after the order it must fire no later than it would have without it. The Dart and the Thresher fire every 9 and 7 ticks, so a pause of up
  // to 30 ticks shows at once; the Sabre (every 48) is the reproduction the tester reported.
  it.each([['u2050.Sabre', 100], ['u2050.Vigil', 100], ['u2050.Dart', 100], ['u2050.Thresher', 100]] as const)('%s: ordered to move at tick %i it fires on time and drives on', (t, orderAt) => {
    const control = attackThenMove(t, null);
    const r = attackThenMove(t, orderAt);
    const wouldHave = control.shots.find((k) => k > orderAt);
    const first = r.shots.find((k) => k > orderAt);
    expect(wouldHave).toBeDefined();
    expect(first).toBeDefined();
    expect(first!).toBeLessThanOrEqual(wouldHave! + 1);
    expect(r.states.slice(orderAt).every((s) => s === 'moveTo')).toBe(true);
    expect(r.xEnd).toBeGreaterThan(r.xOrder + 50);
  });

  it('Retaliation off: the order is obeyed and no shot follows it', () => {
    const r = attackThenMove('u2050.Sabre', 60, false);
    expect(r.shots.filter((k) => k > 60).length).toBe(0);
    expect(r.xEnd).toBeGreaterThan(r.xOrder + 50);
  });
});
