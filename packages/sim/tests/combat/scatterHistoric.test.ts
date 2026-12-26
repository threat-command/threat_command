// Scatter-target patterns (EA Weapon.cpp 1888, 2608) and the historic bonus weapon (Weapon.cpp 1240). Spec: docs/components/weapon.md R6b, R11.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject, Vec3 } from '../../src';
import { bodyOf, projectileOf, weaponsOf } from '../../src/combat';
import { CRUSADER_GUN, SPHERE_1, combatData, dummy, makeCombatWorld, shooter, weaponDef } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

const TARGET = { x: 500, y: 500 };
const ws = (o: SimObject): NonNullable<ReturnType<typeof weaponsOf>> => weaponsOf(o) as NonNullable<ReturnType<typeof weaponsOf>>;
const hp = (o: SimObject): number => bodyOf(o)?.health as number;

// ---- scatter targets ----

const PATTERN = [{ x: 1, y: 0 }, { x: 0, y: 2 }, { x: -3, y: 0 }];
const POD = weaponDef({
  ...CRUSADER_GUN, id: 'fx.Pod', range: 1000, clipSize: 3, delayMinTicks: 1, delayMaxTicks: 1, clipReloadTicks: 5,
  native: { scatter: { radius: 0, vsInfantry: 0, targetScalar: 10, targets: PATTERN } },
});

function podWorld(seed = 4242): { w: CombatWorld; shooter: SimObject; target: SimObject } {
  const w = makeCombatWorld({ templates: [shooter(POD.id), { ...dummy(), geometry: SPHERE_1 }], data: combatData([POD]), seed });
  return { w, shooter: w.spawn('fx.Shooter', 1, 0, 0), target: w.spawn('fx.Dummy', 2, TARGET.x, TARGET.y) };
}

/** Fires `n` shots at the target, one per ready tick; returns where each missile was aimed, relative to the target. */
function volley(w: CombatWorld, s: SimObject, t: SimObject, n: number): Array<{ dx: number; dy: number; victim: number | null }> {
  const out: Array<{ dx: number; dy: number; victim: number | null }> = [];
  for (let guard = 0; out.length < n && guard < 200; guard++) {
    if (ws(s).fire('primary', { kind: 'object', id: t.id })) {
      const ev = w.world.step().events.find((e): e is Extract<SimEvent, { type: 'projectileLaunched' }> => e.type === 'projectileLaunched');
      const p = projectileOf(w.world.get(ev?.projectile as number) as SimObject);
      const aim = p?.aimPoint as Vec3;
      out.push({ dx: aim.x - t.pos.x, dy: aim.y - t.pos.y, victim: (p as unknown as { victim?: number | null }).victim ?? null });
    } else w.world.step();
  }
  return out;
}

const byOffset = (a: { dx: number; dy: number }, b: { dx: number; dy: number }): number => a.dx - b.dx || a.dy - b.dy;

describe('scatter targets (Weapon.cpp 2608)', () => {
  it('the three shots of a clip take the three pattern offsets, each once, scaled by the scalar (10)', () => {
    const { w, shooter: s, target } = podWorld();
    const shots = volley(w, s, target, 3).map(({ dx, dy }) => ({ dx, dy }));
    expect([...shots].sort(byOffset)).toEqual([{ dx: -30, dy: 0 }, { dx: 0, dy: 20 }, { dx: 10, dy: 0 }]);
  });

  it('the order is a deterministic draw of the logic RNG (seed 4242)', () => {
    const a = volley(...(Object.values(podWorld(4242)) as [CombatWorld, SimObject, SimObject]), 3);
    const b = volley(...(Object.values(podWorld(4242)) as [CombatWorld, SimObject, SimObject]), 3);
    expect(a).toEqual(b);
    const c = volley(...(Object.values(podWorld(99)) as [CombatWorld, SimObject, SimObject]), 3);
    expect([...c].sort(byOffset)).toEqual([...a].sort(byOffset)); // another seed: same set, drawn in its own order
  });

  it('a reload hands the whole pattern back: the second clip is again the three offsets once each', () => {
    const { w, shooter: s, target } = podWorld();
    const shots = volley(w, s, target, 6).map(({ dx, dy }) => ({ dx, dy }));
    expect(shots.slice(3).sort(byOffset)).toEqual([{ dx: -30, dy: 0 }, { dx: 0, dy: 20 }, { dx: 10, dy: 0 }]);
  });

  it('the missile has no victim object to follow once it carries a pattern offset', () => {
    const { w, shooter: s, target } = podWorld();
    expect(volley(w, s, target, 3).every((x) => x.victim === null)).toBe(true);
  });

  it('a weapon with no pattern still aims every shot at the target exactly', () => {
    const plain = weaponDef({ ...POD, id: 'fx.Plain', native: {} });
    const w = makeCombatWorld({ templates: [shooter(plain.id), { ...dummy(), geometry: SPHERE_1 }], data: combatData([plain]) });
    const t = w.spawn('fx.Dummy', 2, TARGET.x, TARGET.y);
    expect(volley(w, w.spawn('fx.Shooter', 1, 0, 0), t, 3).map(({ dx, dy }) => ({ dx, dy }))).toEqual([{ dx: 0, dy: 0 }, { dx: 0, dy: 0 }, { dx: 0, dy: 0 }]);
  });

  it('a save taken mid-clip restores the unused targets: same hash, and the rest of the clip lands on the same points', () => {
    const a = podWorld();
    volley(a.w, a.shooter, a.target, 1);
    const saved = JSON.parse(JSON.stringify(a.w.world.checkpoint())) as ReturnType<typeof a.w.world.checkpoint>;
    const b = podWorld();
    b.w.world.restore(saved);
    expect(b.w.world.hash()).toBe(a.w.world.hash());
    const restA = volley(a.w, a.shooter, a.target, 2).map(({ dx, dy }) => ({ dx, dy }));
    const restB = volley(b.w, b.w.world.get(a.shooter.id) as SimObject, b.w.world.get(a.target.id) as SimObject, 2).map(({ dx, dy }) => ({ dx, dy }));
    expect(restB).toEqual(restA);
    expect(b.w.world.hash()).toBe(a.w.world.hash());
    expect(restA.length).toBe(2);
  });
});

// ---- historic bonus ----

const NAPALM = weaponDef({
  id: 'fx.Napalm', primaryDamage: 1, range: 1000, delayMinTicks: 5, delayMaxTicks: 5,
  native: { historicBonus: { timeTicks: 90, radius: 50, count: 3, weapon: 'fx.Firestorm' } },
});
const FIRESTORM = weaponDef({ id: 'fx.Firestorm', primaryDamage: 1000, primaryRadius: 30, range: 0, damageType: 'unresistable' });

function napalmWorld(napalm: ReturnType<typeof weaponDef> = NAPALM): { w: CombatWorld; shooter: SimObject; target: SimObject } {
  const w = makeCombatWorld({ templates: [shooter(napalm.id), { ...dummy('fx.Dummy', 1e6), geometry: SPHERE_1 }], data: combatData([napalm, FIRESTORM]) });
  return { w, shooter: w.spawn('fx.Shooter', 1, 0, 0), target: w.spawn('fx.Dummy', 2, TARGET.x, TARGET.y) };
}

/** Fires one shot at `target` as soon as the weapon is ready, and returns the damage the target has taken in all. */
function shoot(w: CombatWorld, s: SimObject, t: SimObject): number {
  for (let guard = 0; guard < 400; guard++) {
    if (ws(s).fire('primary', { kind: 'object', id: t.id })) break;
    w.world.step();
  }
  w.world.step();
  return 1e6 - hp(t);
}

describe('historic bonus weapon (Weapon.cpp 1240)', () => {
  it('the bonus weapon fires on the third hit within the radius and the window, and not on the first two', () => {
    const { w, shooter: s, target } = napalmWorld();
    expect(shoot(w, s, target)).toBe(1);
    expect(shoot(w, s, target)).toBe(2);
    expect(shoot(w, s, target)).toBe(3 + 1000); // the third completes the count: three napalm hits and the firestorm
  });

  it('the record is cleared when the bonus fires: the next hit starts counting again', () => {
    const { w, shooter: s, target } = napalmWorld();
    for (let i = 0; i < 3; i++) shoot(w, s, target);
    expect(shoot(w, s, target)).toBe(1004);
    expect(shoot(w, s, target)).toBe(1005);
    expect(shoot(w, s, target)).toBe(2006); // the sixth hit completes a new count: a second firestorm
  });

  it('hits spaced wider than the window never complete the count (shots every 50 ticks, window 90)', () => {
    const slow = weaponDef({ ...NAPALM, id: 'fx.SlowNapalm', delayMinTicks: 50, delayMaxTicks: 50 });
    const { w, shooter: s, target } = napalmWorld(slow);
    const damage = [shoot(w, s, target), shoot(w, s, target), shoot(w, s, target), shoot(w, s, target)];
    expect(damage).toEqual([1, 2, 3, 4]);
  });

  it('hits further apart than the radius do not count together', () => {
    const { w, shooter: s, target } = napalmWorld();
    const far = w.spawn('fx.Dummy', 2, TARGET.x, TARGET.y - 400);
    expect(shoot(w, s, target)).toBe(1);
    shoot(w, s, far);
    shoot(w, s, target);
    expect(1e6 - hp(target)).toBe(2);
    expect(1e6 - hp(far)).toBe(1);
  });

  it('a save taken mid-window restores the hit record: same hash, and the third hit fires the bonus in both worlds', () => {
    const a = napalmWorld();
    shoot(a.w, a.shooter, a.target);
    shoot(a.w, a.shooter, a.target);
    const saved = JSON.parse(JSON.stringify(a.w.world.checkpoint())) as ReturnType<typeof a.w.world.checkpoint>;
    const b = napalmWorld();
    b.w.world.restore(saved);
    expect(b.w.world.hash()).toBe(a.w.world.hash());
    expect(shoot(a.w, a.shooter, a.target)).toBe(1003);
    expect(shoot(b.w, b.w.world.get(a.shooter.id) as SimObject, b.w.world.get(a.target.id) as SimObject)).toBe(1003);
    expect(b.w.world.hash()).toBe(a.w.world.hash());
  });

  it('the hit record is part of the hash: the same shots with and without a historic bonus hash differently', () => {
    const a = napalmWorld();
    const b = napalmWorld(weaponDef({ ...NAPALM, native: {} }));
    shoot(a.w, a.shooter, a.target);
    shoot(b.w, b.shooter, b.target);
    expect(a.w.world.tick).toBe(b.w.world.tick);
    expect(a.w.world.hash()).not.toBe(b.w.world.hash());
  });
});

describe('historic bonus weapon makes its fire field at the blast (EA: the projectile is the source)', () => {
  const SHELL_W = weaponDef({
    id: 'zh.InfernoLike', primaryDamage: 1, range: 1000, projectile: 'fx.Shell', projectileSpeed: 400 / 30, delayMinTicks: 5, delayMaxTicks: 5,
    native: { historicBonus: { timeTicks: 300, radius: 50, count: 2, weapon: 'zh.FirestormMaker' } },
  });
  const MAKER = weaponDef({ id: 'zh.FirestormMaker', primaryDamage: 0, range: 0, native: { fireOcl: 'x.Firestorm' } });

  it('a zh. weapon whose second blast completes the count creates the firestorm list at the blast, not at the firer', () => {
    const w = makeCombatWorld({ templates: [shooter(SHELL_W.id), { ...dummy('fx.Dummy', 1e6), geometry: SPHERE_1 }], data: combatData([SHELL_W, MAKER]) });
    const calls: Array<{ ocl: string; pos: Vec3 }> = [];
    (w.world.services.ocl as { run: (ocl: string, ctx: { pos: Vec3 }) => number[] }).run = (ocl, ctx) => {
      calls.push({ ocl, pos: { ...ctx.pos } });
      return [];
    };
    const s = w.spawn('fx.Shooter', 1, 0, 0);
    const t = w.spawn('fx.Dummy', 2, TARGET.x, TARGET.y);
    for (let shots = 0; shots < 2; ) {
      if (ws(s).fire('primary', { kind: 'object', id: t.id })) shots++;
      w.world.step();
    }
    for (let i = 0; i < 400 && calls.length === 0; i++) w.world.step();
    expect(calls.map((c) => c.ocl)).toEqual(['x.Firestorm']);
    expect(calls[0]!.pos.x).toBeCloseTo(TARGET.x, 0);
    expect(calls[0]!.pos.y).toBeCloseTo(TARGET.y, 0);
  });
});
