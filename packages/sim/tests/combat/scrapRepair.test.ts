// Bolt-on (`power.scrapRepair`, FI-7 R1, docs/components/scrap-repair.md) and Scrap Rain's piles (`wreck` with `startScrap`) on the real 2050 rules. The Fray (player 3) has a Hideout, the
// Bolt-on card, and scrap. Expected numbers are written out by hand: a Rattler is given 240 health here (it has 220 on the rules since the Fray pass item 2; the fixture pins the arithmetic of the power, not the unit) and the power heals 20% of it a second (48), 10 health to the scrap, so 120 health is 12 scrap.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { ScrapRepair } from '../../src/combat/scrapRepair';
import { wreckOf } from '../../src/scrap';
import { u2050World } from '../fixtures/u2050';

const POWER = 'u2050.Power_BoltOn';
const CARD = 'u2050.Science_BoltOn';

type World = ReturnType<typeof u2050World>;

const scene = (scrap: number, warm = true, seed = 5) => {
  const w = u2050World(seed);
  const hideout = w.make('u2050.Hideout', 3, 300, 300);
  w.world.players[3]!.sciences.add(CARD);
  w.world.players[3]!.scrap = scrap;
  if (warm) w.run(1800); // the power's 60 s reload runs from the day the Hideout stands (a world a checkpoint is restored into is not run)
  return { w, hideout };
};

/** The fixture's vehicle holds 240 at most (the Rattler's own maximum is 220 since the Fray pass item 2, so it is set here: the tests pin the power's arithmetic). */
const withMax240 = (o: SimObject): SimObject => {
  o.slots.body!.maxHealth = 240;
  o.slots.body!.health = 240;
  return o;
};

const hurt = (w: World, template: string, owner: number, x: number, y: number, health: number): SimObject => {
  const o = w.make(template, owner, x, y);
  if (template === 'u2050.Rattler') withMax240(o);
  o.slots.body!.health = health;
  return o;
};

const press = (w: World, hideout: SimObject, x: number, y: number): void => {
  w.world.enqueue({ type: 'specialPower', player: 3, objects: [hideout.id], power: POWER, pos: { x, y } } as never);
};

const rejected = (w: World, reason: string): number => w.events.filter((e) => e.type === 'commandRejected' && (e as { reason?: string }).reason === reason).length;
const scrapOf = (w: World): number => w.world.players[3]!.scrap ?? 0;
const health = (o: SimObject): number => o.slots.body!.health;

describe('Bolt-on repairs and charges scrap', () => {
  it('a Rattler at half health returns to full over five seconds and 120 health costs 12 scrap; a far Rattler and infantry are left alone', () => {
    const { w, hideout } = scene(100);
    const near = hurt(w, 'u2050.Rattler', 3, 500, 500, 120);
    const far = hurt(w, 'u2050.Rattler', 3, 500, 800, 120); // 300 from the point
    const walker = hurt(w, 'u2050.Tinker', 3, 480, 500, 20);
    press(w, hideout, 500, 500);
    w.run(2);
    expect(rejected(w, 'cannotAfford')).toBe(0);
    w.run(200);
    expect(health(near)).toBeCloseTo(240, 6);
    expect(scrapOf(w)).toBe(88);
    expect(health(far)).toBe(120);
    expect(health(walker)).toBe(20);
  });

  it('an enemy vehicle in range is not healed and costs nothing', () => {
    const { w, hideout } = scene(100);
    const foe = hurt(w, 'u2050.Anvil', 2, 520, 500, 400);
    press(w, hideout, 500, 500);
    w.run(200);
    expect(health(foe)).toBe(400);
    expect(scrapOf(w)).toBe(100);
  });

  it('the repair takes time: after one second a Rattler has gained 48, not the whole 120', () => {
    const { w, hideout } = scene(100);
    const near = hurt(w, 'u2050.Rattler', 3, 500, 500, 120);
    press(w, hideout, 500, 500);
    w.run(1 + 30);
    expect(health(near)).toBeGreaterThan(120 + 40);
    expect(health(near)).toBeLessThan(120 + 56);
  });

  it('with 40 scrap the press is refused cannotAfford and nothing is spent or repaired; with 50 it is taken', () => {
    const poor = scene(40);
    const r = hurt(poor.w, 'u2050.Rattler', 3, 500, 500, 120);
    press(poor.w, poor.hideout, 500, 500);
    poor.w.run(200);
    expect(rejected(poor.w, 'cannotAfford')).toBe(1);
    expect(health(r)).toBe(120);
    expect(scrapOf(poor.w)).toBe(40);
    const ok = scene(50);
    const r2 = hurt(ok.w, 'u2050.Rattler', 3, 500, 500, 120);
    press(ok.w, ok.hideout, 500, 500);
    ok.w.run(200);
    expect(rejected(ok.w, 'cannotAfford')).toBe(0);
    expect(health(r2)).toBeCloseTo(240, 6);
    expect(scrapOf(ok.w)).toBe(38);
  });

  it('it stops when the scrap runs out: 50 scrap pays for exactly 500 health across three Rattlers at 1 health', () => {
    const { w, hideout } = scene(50);
    const rs = [hurt(w, 'u2050.Rattler', 3, 500, 500, 1), hurt(w, 'u2050.Rattler', 3, 530, 500, 1), hurt(w, 'u2050.Rattler', 3, 560, 500, 1)];
    press(w, hideout, 500, 500);
    w.run(200);
    expect(scrapOf(w)).toBe(0);
    expect(rs.reduce((n, o) => n + health(o), 0)).toBeCloseTo(3 + 500, 6);
    expect(rs.every((o) => health(o) < 240)).toBe(true);
    expect(w.world.objects().flatMap((o) => o.components).some((c) => c.type === 'power.scrapRepair' && (c as ScrapRepair).running())).toBe(false);
  });

  it('a full-health Rattler costs nothing: the run spends no scrap', () => {
    const { w, hideout } = scene(100);
    const r = withMax240(w.make('u2050.Rattler', 3, 500, 500));
    press(w, hideout, 500, 500);
    w.run(200);
    expect(health(r)).toBe(240);
    expect(scrapOf(w)).toBe(100);
  });

  it('a checkpoint taken mid-repair restores to the same hash and ends with the same health and scrap', () => {
    const build = (warm: boolean) => {
      const s = scene(100, warm);
      const r = hurt(s.w, 'u2050.Rattler', 3, 500, 500, 120);
      return { ...s, r };
    };
    const a = build(true);
    press(a.w, a.hideout, 500, 500);
    a.w.run(60);
    const saved = JSON.parse(JSON.stringify(a.w.world.checkpoint())) as ReturnType<typeof a.w.world.checkpoint>;
    const b = build(false);
    b.w.world.restore(saved as never);
    expect(b.w.world.hash()).toBe(a.w.world.hash());
    a.w.run(140);
    b.w.run(140);
    expect(b.w.world.hash()).toBe(a.w.world.hash());
    expect(scrapOf(b.w)).toBe(88);
  });

  it('a save without the run state is refused at restore', () => {
    const a = scene(100);
    hurt(a.w, 'u2050.Rattler', 3, 500, 500, 120);
    press(a.w, a.hideout, 500, 500);
    a.w.run(60);
    const cp = JSON.parse(JSON.stringify(a.w.world.checkpoint({ omit: { match: (v: object) => v instanceof ScrapRepair, field: 'runs' } }))) as ReturnType<typeof a.w.world.checkpoint>;
    const b = scene(100, false);
    hurt(b.w, 'u2050.Rattler', 3, 500, 500, 120);
    expect(() => b.w.world.restore(cp as never)).toThrow();
  });
});

describe('Scrap Rain piles', () => {
  it('a pile made from the rain object holds 60 scrap, does not block, and a Tinker takes it like a wreck', () => {
    const w = u2050World(7);
    const tinker = w.make('u2050.Tinker', 3, 500, 500);
    const pile = w.make('u2050.ScrapRainPile', 3, 530, 500);
    expect(wreckOf(pile)?.scrap).toBe(60);
    expect(pile.template.kinds).toContain('noCollide');
    w.world.enqueue({ type: 'gatherScrap', player: 3, objects: [tinker.id], target: pile.id } as never);
    w.run(400);
    expect(w.world.players[3]!.scrap).toBe(60);
    expect(w.world.objects().some((o) => o.id === pile.id)).toBe(false);
  });

  it('the five piles of one rain land apart: each 40 to 90 from the point, none on top of another', () => {
    for (const seed of [1, 7, 71]) {
      const w = u2050World(seed);
      const hideout = w.make('u2050.Hideout', 3, 300, 300);
      w.world.services.ocl.run('u2050.OCL_ScrapRain', { source: hideout, owner: 3, pos: { x: 700, y: 400, z: 0 }, yaw: 0 });
      const piles = w.world.objects().filter((o) => o.template.id === 'u2050.ScrapRainPile');
      expect(piles).toHaveLength(5);
      for (const [i, p] of piles.entries()) {
        const d = Math.hypot(p.pos.x - 700, p.pos.y - 400);
        expect(d).toBeGreaterThanOrEqual(39.9);
        expect(d).toBeLessThanOrEqual(90.1);
        for (const q of piles.slice(i + 1)) expect(Math.hypot(p.pos.x - q.pos.x, p.pos.y - q.pos.y)).toBeGreaterThanOrEqual(23.9);
      }
    }
  });
});
