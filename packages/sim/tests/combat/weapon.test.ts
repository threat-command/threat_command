// Weapon rules: fire schedule, rate-of-fire bonus, range geometry, damage delay, clip and ammo, pre-attack, conditions.
// Vectors: tests/vectors/weapon.json (hand-typed). Spec: docs/components/weapon.md. Mutations 7, 8, 9 (plan 14.1).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WeaponDef } from '../../src/combat';
import { weaponsOf } from '../../src/combat';
import type { SimEvent } from '../../src';
import { dummy, makeCombatWorld, shooter, weaponDef, combatData } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

interface ScheduleVector { name: string; clipSize: number; delayTicks: [number, number]; reloadTicks: number; conditions: string[]; shots: number; expect: number[] }
const V = JSON.parse(readFileSync(new URL('../vectors/weapon.json', import.meta.url), 'utf8')) as {
  schedule: ScheduleVector[];
  range: { weaponRange: number; centreOffsetInside: number; centreOffsetOutside: number; withMinRange: { minRange: number; centreTooClose: number; centreOk: number } };
  damageDelay: Array<{ name: string; distance: number; speedPerSecond: number; expectDelayTicks: number }>;
};

/** A world with one shooter and one huge-health dummy `dist` apart; returns it with the weapon installed. */
function duel(def: WeaponDef, dist = 100, seed = 1): CombatWorld & { s: ReturnType<CombatWorld['spawn']>; t: ReturnType<CombatWorld['spawn']> } {
  const w = makeCombatWorld({ templates: [shooter(def.id), dummy()], data: combatData([def]), seed });
  const s = w.spawn('fx.Shooter', 1, 100, 100);
  const t = w.spawn('fx.Dummy', 2, 100 + dist, 100);
  w.driver.targets.set(s.id, t.id);
  return Object.assign(w, { s, t });
}

describe('weapon fire schedule (R1-R4)', () => {
  it('the vector file has its seven schedules', () => {
    expect(V.schedule.length).toBe(7);
  });
  for (const v of V.schedule) {
    it(`schedule: ${v.name}`, () => {
      const def = weaponDef({ id: 'fx.W', primaryDamage: 1, range: 400, clipSize: v.clipSize, delayMinTicks: v.delayTicks[0], delayMaxTicks: v.delayTicks[1], clipReloadTicks: v.reloadTicks });
      const w = duel(def);
      for (const c of v.conditions) weaponsOf(w.s)?.setBonusCondition(c, true);
      w.run(1000, () => w.driver.fired.length >= v.shots);
      const first = w.driver.fired[0]?.tick as number;
      expect(w.driver.fired.length).toBeGreaterThanOrEqual(v.shots);
      expect(w.driver.fired.slice(0, v.shots).map((f) => f.tick - first)).toEqual(v.expect);
    });
  }

  it('R3: the Overlord-like gun reloads after the last shot of a clip, not before (mutation 8 target)', () => {
    const w = makeCombatWorld({ templates: [shooter('fx.OverlordGun'), dummy()] });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 250, 100);
    w.driver.targets.set(s.id, t.id);
    w.run(200, () => w.driver.fired.length >= 4);
    const f = w.driver.fired.map((x) => x.tick - (w.driver.fired[0]?.tick as number));
    expect(f.slice(0, 4)).toEqual([0, 9, 69, 78]);
  });

  it('a delay range draws uniform integers from the logic RNG, deterministically per seed', () => {
    const def = weaponDef({ id: 'fx.R', primaryDamage: 1, range: 400, delayMinTicks: 10, delayMaxTicks: 30 });
    const gaps = (seed: number): number[] => {
      const w = duel(def, 100, seed);
      w.run(2000, () => w.driver.fired.length >= 40);
      return w.driver.fired.slice(1, 40).map((f, i) => f.tick - (w.driver.fired[i]?.tick as number));
    };
    const a = gaps(7);
    expect(a).toEqual(gaps(7));
    expect(a).not.toEqual(gaps(8));
    expect(Math.min(...a)).toBeGreaterThanOrEqual(10);
    expect(Math.max(...a)).toBeLessThanOrEqual(30);
    expect(new Set(a).size).toBeGreaterThan(8); // really random, not constant
  });

  it('a fixed delay draws nothing from the RNG', () => {
    const def = weaponDef({ id: 'fx.F', primaryDamage: 1, range: 400, delayMinTicks: 20, delayMaxTicks: 20 });
    const w = duel(def);
    const before = w.world.rng.getState().join(',');
    w.run(100, () => w.driver.fired.length >= 3);
    expect(w.world.rng.getState().join(',')).toBe(before);
  });

  it('autoReload "no": the weapon stays empty after the clip and chooseFor skips it', () => {
    const def = weaponDef({ id: 'fx.N', primaryDamage: 1, range: 400, clipSize: 2, delayMinTicks: 5, delayMaxTicks: 5, clipReloadTicks: 30, autoReload: 'no' });
    const w = duel(def);
    w.run(300);
    expect(w.driver.fired.length).toBe(2);
    const ws = weaponsOf(w.s) as NonNullable<ReturnType<typeof weaponsOf>>;
    expect(ws.status('primary')).toBe('outOfAmmo');
    expect(ws.chooseFor({ kind: 'object', id: w.t.id })).toBeNull();
    ws.reloadAll(true);
    expect(ws.status('primary')).toBe('ready');
  });

  it('fire() refuses while the weapon is not ready and does not spend ammo', () => {
    const def = weaponDef({ id: 'fx.G', primaryDamage: 1, range: 400, clipSize: 0, delayMinTicks: 30, delayMaxTicks: 30 });
    const w = duel(def);
    w.driver.targets.clear();
    const ws = weaponsOf(w.s) as NonNullable<ReturnType<typeof weaponsOf>>;
    const target = { kind: 'object' as const, id: w.t.id };
    expect(ws.fire('primary', target)).toBe(true);
    expect(ws.status('primary')).toBe('betweenShots');
    expect(ws.fire('primary', target)).toBe(false);
    expect(ws.shotsFired).toBe(1);
    w.run(30);
    expect(ws.ready('primary')).toBe(true);
  });
});

describe('weapon range (plan 3.5; mutation 7)', () => {
  const r = V.range;
  const def = weaponDef({ id: 'fx.Rg', primaryDamage: 1, range: r.weaponRange, delayMinTicks: 1, delayMaxTicks: 1 });

  it('R5: range is the gap between bounding circles minus 2.5, so a centre offset of 183.5 is in range and 183.6 is not', () => {
    for (const [off, expected] of [[r.centreOffsetInside, true], [r.centreOffsetOutside, false]] as const) {
      const w = duel(def, off);
      const ws = weaponsOf(w.s) as NonNullable<ReturnType<typeof weaponsOf>>;
      expect(ws.inRange('primary', { kind: 'object', id: w.t.id }), `offset ${off}`).toBe(expected);
    }
  });

  it('the same weapon at a centre offset far inside the circles-plus-range total is in range, and rangeOf reports 147.5', () => {
    const w = duel(def, 100);
    const ws = weaponsOf(w.s) as NonNullable<ReturnType<typeof weaponsOf>>;
    expect(ws.inRange('primary', { kind: 'object', id: w.t.id })).toBe(true);
    expect(ws.rangeOf('primary')).toBe(147.5);
    expect(ws.maxRange()).toBe(147.5);
    expect(ws.rangeOf('secondary')).toBe(0);
  });

  it('a position target uses only the firer circle: 18.03 + 147.5 = 165.53', () => {
    const w = duel(def, 100);
    const ws = weaponsOf(w.s) as NonNullable<ReturnType<typeof weaponsOf>>;
    expect(ws.inRange('primary', { kind: 'position', pos: { x: 100 + 165.4, y: 100, z: 0 } })).toBe(true);
    expect(ws.inRange('primary', { kind: 'position', pos: { x: 100 + 165.7, y: 100, z: 0 } })).toBe(false);
  });

  it('minimum range: targets closer than minRange - 2.5 cannot be shot', () => {
    const m = r.withMinRange;
    const md = weaponDef({ id: 'fx.Min', primaryDamage: 1, range: r.weaponRange, minRange: m.minRange, delayMinTicks: 1, delayMaxTicks: 1 });
    const tooClose = duel(md, m.centreTooClose);
    expect(weaponsOf(tooClose.s)?.inRange('primary', { kind: 'object', id: tooClose.t.id })).toBe(false);
    const ok = duel(md, m.centreOk);
    expect(weaponsOf(ok.s)?.inRange('primary', { kind: 'object', id: ok.t.id })).toBe(true);
  });

  it('fire() out of range returns false and spends nothing', () => {
    const w = duel(def, 500);
    const ws = weaponsOf(w.s) as NonNullable<ReturnType<typeof weaponsOf>>;
    expect(ws.fire('primary', { kind: 'object', id: w.t.id })).toBe(false);
    expect(ws.shotsFired).toBe(0);
    expect(ws.ready('primary')).toBe(true);
  });

  it('a range bonus (like a veteran sight upgrade) extends the effective range', () => {
    const bd = weaponDef({ id: 'fx.RB', primaryDamage: 1, range: 100, delayMinTicks: 1, delayMaxTicks: 1, bonuses: [{ condition: 'playerUpgrade', field: 'range', multiplier: 1.5 }] });
    const w = duel(bd, 100);
    const ws = weaponsOf(w.s) as NonNullable<ReturnType<typeof weaponsOf>>;
    expect(ws.rangeOf('primary')).toBe(97.5);
    ws.setBonusCondition('playerUpgrade', true);
    expect(ws.rangeOf('primary')).toBe(147.5);
  });
});

describe('damage without a projectile arrives after distance / speed (R7)', () => {
  for (const v of V.damageDelay) {
    it(`delay: ${v.name}`, () => {
      const def = weaponDef({ id: 'fx.D', primaryDamage: 10, primaryRadius: 0, range: 1000, projectileSpeed: v.speedPerSecond / 30, delayMinTicks: 1000, delayMaxTicks: 1000 });
      const w = duel(def, v.distance);
      const hp = (): number => w.t.slots.body?.health as number;
      const start = hp();
      w.run(60, () => hp() < start);
      const fireTick = w.driver.fired[0]?.tick as number;
      expect(hp()).toBeLessThan(start);
      expect(w.world.tick - fireTick).toBe(v.expectDelayTicks);
    });
  }

  it('delayed damage in flight is part of the world hash and is dealt exactly once', () => {
    const def = weaponDef({ id: 'fx.D2', primaryDamage: 10, range: 1000, projectileSpeed: 300 / 30, delayMinTicks: 1000, delayMaxTicks: 1000 });
    const w = duel(def, 197);
    w.run(1); // fires on tick 1
    const hAfterFire = w.world.hash();
    expect(w.combat.runtime.queue.size).toBe(1);
    w.run(1);
    expect(w.world.hash()).not.toBe(hAfterFire);
    w.run(40);
    expect(w.combat.runtime.queue.size).toBe(0);
    expect((w.t.slots.body?.health as number)).toBe(1e9 - 10);
  });
});

describe('weapon events and model conditions', () => {
  it('weaponFired carries source, slot, weapon and target; firingA is set only on the firing tick', () => {
    const def = weaponDef({ id: 'fx.E', primaryDamage: 1, range: 400, delayMinTicks: 20, delayMaxTicks: 20 });
    const w = duel(def);
    const seen: SimEvent[] = [];
    let firingTicks = 0;
    for (let i = 0; i < 25; i++) {
      const r = w.world.step();
      seen.push(...r.events);
      const bit = 36; // 'firingA' in MODEL_CONDITIONS
      if (((w.s.conditions[bit >>> 5] ?? 0) & (1 << (bit & 31))) !== 0) firingTicks++;
    }
    const fired = seen.filter((e): e is Extract<SimEvent, { type: 'weaponFired' }> => e.type === 'weaponFired');
    expect(fired).toHaveLength(2);
    expect(fired[0]).toMatchObject({ source: w.s.id, slot: 'primary', weapon: 'fx.E', target: { kind: 'object', id: w.t.id } });
    expect(firingTicks).toBe(2); // one tick per shot
  });

  it('betweenFiringShotsA while waiting between shots, reloadingA while the clip reloads', () => {
    const def = weaponDef({ id: 'fx.M', primaryDamage: 1, range: 400, clipSize: 1, delayMinTicks: 5, delayMaxTicks: 5, clipReloadTicks: 20 });
    const w = duel(def);
    const has = (bit: number): boolean => ((w.s.conditions[bit >>> 5] ?? 0) & (1 << (bit & 31))) !== 0;
    const BETWEEN_A = 37;
    const RELOADING_A = 38;
    w.run(2); // fired at tick 1; clip of 1 empties at once, so the weapon is reloading
    expect(has(RELOADING_A)).toBe(true);
    expect(has(BETWEEN_A)).toBe(false);
    w.run(19); // tick 21: the reload ends and the weapon fires again in the same tick
    expect(has(RELOADING_A)).toBe(false);
    w.run(1);
    expect(has(RELOADING_A)).toBe(true); // the second clip is reloading
  });
});

describe('pre-attack delay (EA getPreAttackDelay)', () => {
  const mk = (type: 'perShot' | 'perClip' | 'perAttack', clip = 0): CombatWorld & { s: ReturnType<CombatWorld['spawn']> } => {
    const def = weaponDef({ id: 'fx.P', primaryDamage: 1, range: 400, preAttackDelayTicks: 10, preAttackType: type, clipSize: clip, delayMinTicks: 20, delayMaxTicks: 20, clipReloadTicks: 40 });
    return duel(def);
  };
  const gaps = (w: CombatWorld, n: number): number[] => {
    w.run(400, () => w.driver.fired.length >= n);
    return w.driver.fired.map((f) => f.tick);
  };

  it('perShot: every shot waits 10 ticks, so the first shot is at tick 11 and the gap is delay + pre-attack', () => {
    const t = gaps(mk('perShot'), 3);
    expect(t[0]).toBe(11);
    expect((t[1] as number) - (t[0] as number)).toBe(30); // 20 between shots + 10 pre-attack
    expect((t[2] as number) - (t[1] as number)).toBe(30);
  });

  it('perAttack: only the first shot at a target waits', () => {
    const t = gaps(mk('perAttack'), 3);
    expect(t[0]).toBe(11);
    expect((t[1] as number) - (t[0] as number)).toBe(20);
    expect((t[2] as number) - (t[1] as number)).toBe(20);
  });

  it('perClip: only the first shot of each clip waits', () => {
    const t = gaps(mk('perClip', 2), 4);
    expect(t[0]).toBe(11);
    expect((t[1] as number) - (t[0] as number)).toBe(20); // second of the clip: no pre-attack
    expect((t[2] as number) - (t[1] as number)).toBe(40 + 10); // reload 40, then the pre-attack of the new clip
  });
});
