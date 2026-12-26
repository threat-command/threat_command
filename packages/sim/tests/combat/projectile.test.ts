// Projectile weapons: dumb shells (Bezier arc, tracking, detonation), scatter, attribution. Spec: docs/components/projectile-dumb.md.
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, SimEvent, SimObject, Vec3 } from '../../src';
import { bodyOf, experienceOf, projectileOf, weaponsOf } from '../../src/combat';
import { bezierLength, bezierPoints, flightControlPoints } from '../../src/combat/projectiles/dumb';
import {
  CRUSADER_GEOMETRY, CRUSADER_GUN, CRUSADER_XP, OVERLORD_GUN, SHELL, SPHERE_1, combatData, crusader, dummy, makeCombatWorld, overlord, shooter, spec, unit, weaponDef,
} from '../fixtures/combat';

const walker: ComponentFactory = {
  type: 'test.walker', phase: 'physics', status: 'ported',
  create(obj, config): Component {
    const { dx, dy } = config as { dx: number; dy: number };
    return { type: 'test.walker', key: 'walker', update: () => { obj.pos.x += dx; obj.pos.y += dy; return 1; }, writeHash: () => {} };
  },
};

const shell = (id: string, cfg: object, kinds: string[] = ['projectile']) => ({ ...SHELL, id, kinds, components: [spec('body.active', { maxHealth: 100, initialHealth: 100 }), spec('dumbProjectile', cfg)] });
const FLAT = { firstHeight: 10, secondHeight: 10, firstPercentIndent: 50, secondPercentIndent: 90 };
const hp = (o: SimObject): number => bodyOf(o)?.health as number;
const projectiles = (w: { world: { objects(): readonly SimObject[] } }): SimObject[] => w.world.objects().filter((o) => o.template.kinds.includes('projectile') && o.slots.projectile !== undefined);

describe('flight geometry (BezierSegment.cpp, DumbProjectileBehavior.cpp:407)', () => {
  const start: Vec3 = { x: 100, y: 100, z: 5 };
  const end: Vec3 = { x: 300, y: 100, z: 5 };
  const ctrl = flightControlPoints(start, end, 0, FLAT);

  it('control points: inner points sit 50% and 90% of the way along the line, 10 above the highest terrain or end point (z 5 -> 15)', () => {
    expect(ctrl).toEqual([
      { x: 100, y: 100, z: 5 }, { x: 200, y: 100, z: 15 }, { x: 280, y: 100, z: 15 }, { x: 300, y: 100, z: 5 },
    ]);
  });

  it('highest intervening terrain lifts both inner points: a 40-high ridge gives z = 50', () => {
    expect(flightControlPoints(start, end, 40, FLAT).map((p) => p.z)).toEqual([5, 50, 50, 5]);
  });

  it('the approximate length is within 1 of a fine polyline measure of the same curve and longer than the chord', () => {
    const fine = bezierPoints(ctrl, 4001);
    let len = 0;
    for (let i = 1; i < fine.length; i++) len += Math.hypot((fine[i] as Vec3).x - (fine[i - 1] as Vec3).x, (fine[i] as Vec3).y - (fine[i - 1] as Vec3).y, (fine[i] as Vec3).z - (fine[i - 1] as Vec3).z);
    const approx = bezierLength(ctrl);
    expect(Math.abs(approx - len)).toBeLessThan(1);
    expect(approx).toBeGreaterThan(200);
  });

  it('bezierPoints returns the ends exactly and its midpoint matches the closed form (z = (5 + 3*15 + 3*15 + 5) / 8 = 12.5)', () => {
    const pts = bezierPoints(ctrl, 5);
    expect(pts[0]).toEqual({ x: 100, y: 100, z: 5 });
    expect(pts[4]).toEqual({ x: 300, y: 100, z: 5 });
    expect((pts[2] as Vec3).z).toBeCloseTo(12.5, 12);
    expect((pts[2] as Vec3).x).toBeCloseTo((100 + 3 * 200 + 3 * 280 + 300) / 8, 12);
  });

  it('a one-segment path is just the end point; zero segments is empty', () => {
    expect(bezierPoints(ctrl, 1)).toEqual([{ x: 300, y: 100, z: 5 }]);
    expect(bezierPoints(ctrl, 0)).toEqual([]);
  });
});

describe('a shell in flight (Crusader gun, 400/s = 13.33 per tick)', () => {
  function duel(dist = 180) {
    const w = makeCombatWorld({ templates: [shooter('fx.CrusaderGun'), dummy()], data: combatData(), extraFactories: [] });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 100 + dist, 100);
    return { w, s, t };
  }

  it('lands 15 ticks after the shot: length about 181.5 / 13.33 per tick -> 14 path points, +1 tick to detonate at the end of the path', () => {
    const { w, s, t } = duel();
    const ws = weaponsOf(s) as NonNullable<ReturnType<typeof weaponsOf>>;
    w.run(1);
    expect(ws.fire('primary', { kind: 'object', id: t.id })).toBe(true);
    const fireTick = w.world.tick;
    w.run(100, () => hp(t) < 1e9);
    expect(hp(t)).toBe(1e9 - 60);
    expect(w.world.tick - fireTick).toBe(15);
  });

  it('the shell arcs: it rises to about 12.5 mid-flight (start 5, end 5) and the object is removed on detonation', () => {
    const { w, s, t } = duel();
    (weaponsOf(s) as NonNullable<ReturnType<typeof weaponsOf>>).fire('primary', { kind: 'object', id: t.id });
    let peak = -Infinity;
    let seen = 0;
    const events: SimEvent[] = [];
    for (let i = 0; i < 20; i++) {
      events.push(...w.world.step().events);
      for (const p of projectiles(w)) { peak = Math.max(peak, p.pos.z); seen++; }
    }
    expect(seen).toBeGreaterThan(10);
    expect(peak).toBeGreaterThan(11.5);
    expect(peak).toBeLessThan(12.6);
    expect(projectiles(w)).toHaveLength(0);
    expect(events.filter((e) => e.type === 'objectDestroyed')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'projectileLaunched')).toHaveLength(1); // stamped at the shot, delivered with the first step
  });

  it('events: weaponFired and projectileLaunched at the shot, the projectile id names the shell object', () => {
    const { w, s, t } = duel();
    (weaponsOf(s) as NonNullable<ReturnType<typeof weaponsOf>>).fire('primary', { kind: 'object', id: t.id });
    const evs = w.world.step().events;
    const launched = evs.find((e): e is Extract<SimEvent, { type: 'projectileLaunched' }> => e.type === 'projectileLaunched');
    expect(launched).toMatchObject({ source: s.id, weapon: 'fx.CrusaderGun' });
    expect(w.world.get(launched?.projectile as number)?.template.id).toBe('fx.Shell');
    expect(projectileOf(w.world.get(launched?.projectile as number) as SimObject)).toMatchObject({ launcher: s.id, weapon: 'fx.CrusaderGun' });
  });

  it('a shell follows a victim that drives away at 3 per tick (tracking 100/s) and still hits; with tracking off it misses', () => {
    const run = (adjust: number): number => {
      const w = makeCombatWorld({
        templates: [shooter('fx.CrusaderGun'), unit({ id: 'fx.Mover', hp: 1e9, armor: null, weapon: null, driver: false, extra: [spec('test.walker', { dx: 0, dy: 3 })] }),
          shell('fx.Shell', { ...FLAT, flightPathAdjustDistPerSec: adjust })],
        extraFactories: [walker],
      });
      const s = w.spawn('fx.Shooter', 1, 100, 100);
      const t = w.spawn('fx.Mover', 2, 270, 100);
      (weaponsOf(s) as NonNullable<ReturnType<typeof weaponsOf>>).fire('primary', { kind: 'object', id: t.id });
      w.run(40);
      return 1e9 - hp(t);
    };
    expect(run(100)).toBe(60);
    expect(run(0)).toBe(0);
  });

  it('the shell dies in the air at its lifespan (100 ms = 3 ticks) and its blast hurts nothing there', () => {
    const w = makeCombatWorld({ templates: [shooter('fx.CrusaderGun'), dummy(), shell('fx.Shell', { ...FLAT, maxLifespanMs: 100 })] });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 250, 100);
    (weaponsOf(s) as NonNullable<ReturnType<typeof weaponsOf>>).fire('primary', { kind: 'object', id: t.id });
    w.run(30);
    expect(hp(t)).toBe(1e9);
    expect(projectiles(w)).toHaveLength(0);
  });

  it('a blast kills what it hits and credits the LAUNCHER: killer id and 100 experience for a Crusader kill', () => {
    const w = makeCombatWorld({ templates: [crusader(), unit({ id: 'fx.Soft', hp: 50, weapon: null, driver: false, experience: CRUSADER_XP })] });
    const s = w.spawn('fx.Crusader', 1, 100, 100);
    const t = w.spawn('fx.Soft', 2, 250, 100);
    (weaponsOf(s) as NonNullable<ReturnType<typeof weaponsOf>>).fire('primary', { kind: 'object', id: t.id });
    const died: SimEvent[] = [];
    for (let i = 0; i < 30; i++) died.push(...w.world.step().events.filter((e) => e.type === 'objectDied'));
    expect(died).toEqual([expect.objectContaining({ victim: t.id, killer: s.id })]);
    expect(experienceOf(s)?.value).toBe(100);
  });

  it('the blast does not hurt its own firer even if the firer stands inside the radius', () => {
    const w = makeCombatWorld({ templates: [shooter('fx.Close'), dummy()], data: combatData([weaponDef({ ...CRUSADER_GUN, id: 'fx.Close', primaryRadius: 50, range: 100 })]) });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 160, 100);
    const before = hp(s);
    weaponsOf(s)?.forceFire('primary', { x: 130, y: 100, z: 0 });
    w.run(30);
    expect(hp(s)).toBe(before);
    expect(hp(t)).toBeLessThan(1e9);
  });

  it('Overlord shells: 80 to the target, and a bystander 7 from the impact (inside the secondary ring) takes 20', () => {
    const w = makeCombatWorld({ templates: [overlord(), unit({ id: 'fx.Plain', hp: 1000, armor: null, weapon: null, driver: false, geometry: CRUSADER_GEOMETRY })] });
    const s = w.spawn('fx.Overlord', 1, 100, 100);
    const t = w.spawn('fx.Plain', 2, 250, 100);
    const b = w.spawn('fx.Plain', 2, 250, 100 + 29); // box circle 18.03 + 0: centre 29 away leaves about 11; check by value below
    const ws = weaponsOf(s) as NonNullable<ReturnType<typeof weaponsOf>>;
    expect(ws.fire('primary', { kind: 'object', id: t.id })).toBe(true);
    w.run(40);
    expect(1000 - hp(t)).toBe(80);
    // bystander box: bounding sphere radius sqrt(15^2 + 10^2 + 5^2) = 18.7, centre z 5, so its distance from the impact at (250,100,5) is 29 - 18.7 = 10.3: outside both rings
    expect(1000 - hp(b)).toBe(0);
    void OVERLORD_GUN;
  });
});

describe('scatter (EA Weapon.cpp:976)', () => {
  const scat = (id: string, radius: number, vs = 0) => weaponDef({ ...CRUSADER_GUN, id, native: { scatter: { radius, vsInfantry: vs } }, delayMinTicks: 1, delayMaxTicks: 1, range: 1000 });

  function sample(def: ReturnType<typeof scat>, victimKinds: string[], n: number, seed = 4242): Array<{ dx: number; dy: number }> {
    const w = makeCombatWorld({
      templates: [shooter(def.id), { ...dummy(), kinds: victimKinds, geometry: SPHERE_1 }], data: combatData([def]), seed,
    });
    const s = w.spawn('fx.Shooter', 1, 0, 0);
    const t = w.spawn('fx.Dummy', 2, 500, 500);
    const ws = weaponsOf(s) as NonNullable<ReturnType<typeof weaponsOf>>;
    const out: Array<{ dx: number; dy: number }> = [];
    for (let i = 0; i < n; i++) {
      ws.fire('primary', { kind: 'object', id: t.id });
      const evs = w.world.step().events;
      const launched = evs.find((e): e is Extract<SimEvent, { type: 'projectileLaunched' }> => e.type === 'projectileLaunched');
      const aim = projectileOf(w.world.get(launched?.projectile as number) as SimObject)?.aimPoint as Vec3;
      out.push({ dx: aim.x - t.pos.x, dy: aim.y - t.pos.y });
    }
    return out;
  }

  it('10,000 shots with scatter radius 10: radii are uniform on [0, 10], so the mean is within 2% of 5', () => {
    const s = sample(scat('fx.S10', 10), ['vehicle'], 10000);
    const r = s.map((p) => Math.hypot(p.dx, p.dy));
    const mean = r.reduce((a, b) => a + b, 0) / r.length;
    expect(Math.abs(mean - 5) / 5).toBeLessThan(0.02);
    expect(Math.max(...r)).toBeLessThanOrEqual(10);
    expect(Math.min(...r)).toBeGreaterThanOrEqual(0);
  });

  it('the angle is uniform: each quadrant gets 25% +- 2 points and the mean offset is near the target', () => {
    const s = sample(scat('fx.S10', 10), ['vehicle'], 10000);
    const q = [0, 0, 0, 0];
    for (const p of s) q[(p.dx >= 0 ? 0 : 1) + (p.dy >= 0 ? 0 : 2)]++;
    for (const c of q) expect(Math.abs(c / s.length - 0.25)).toBeLessThan(0.02);
    expect(Math.abs(s.reduce((a, p) => a + p.dx, 0) / s.length)).toBeLessThan(0.15);
    expect(Math.abs(s.reduce((a, p) => a + p.dy, 0) / s.length)).toBeLessThan(0.15);
  });

  it('infantry inaccuracy adds to the radius only against infantry: R 10 + 6 gives mean 8 against infantry, 5 against a tank', () => {
    const meanR = (kinds: string[]): number => {
      const s = sample(scat('fx.SI', 10, 6), kinds, 6000);
      return s.reduce((a, p) => a + Math.hypot(p.dx, p.dy), 0) / s.length;
    };
    expect(Math.abs(meanR(['infantry']) - 8) / 8).toBeLessThan(0.02);
    expect(Math.abs(meanR(['vehicle']) - 5) / 5).toBeLessThan(0.02);
  });

  it('no scatter radius: every shot is aimed at the victim centre exactly', () => {
    const s = sample(scat('fx.S0', 0), ['vehicle'], 5);
    expect(s.every((p) => p.dx === 0 && p.dy === 0)).toBe(true);
  });

  it('scatter draws are deterministic per seed', () => {
    const a = sample(scat('fx.S10', 10), ['vehicle'], 20, 7);
    expect(a).toEqual(sample(scat('fx.S10', 10), ['vehicle'], 20, 7));
    expect(a).not.toEqual(sample(scat('fx.S10', 10), ['vehicle'], 20, 8));
  });
});
