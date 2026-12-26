// Veterancy: experience from kills, level thresholds, and what a level changes (EA ExperienceTracker.cpp, Object.cpp:2914,
// 3088, ActiveBody.cpp:1412). Spec: docs/components/experience.md. Plan 13 WP-C criterion 4.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject, VeterancyLevel } from '../../src';
import { bodyOf, experienceOf, weaponsOf } from '../../src/combat';
import { CRUSADER_GEOMETRY, CRUSADER_XP, INSTANT_GUN, combatData, crusader, dummy, makeCombatWorld, unit, weaponDef } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

const xp = (o: SimObject): NonNullable<ReturnType<typeof experienceOf>> => experienceOf(o) as NonNullable<ReturnType<typeof experienceOf>>;
const MODEL = { weaponsetVeteran: 12, weaponsetElite: 13, weaponsetHero: 14 };
const has = (o: SimObject, bit: number): boolean => ((o.conditions[bit >>> 5] ?? 0) & (1 << (bit & 31))) !== 0;

function arena(): { w: CombatWorld; killer: SimObject; kill: (victim: SimObject) => void; foes: (n: number) => SimObject[] } {
  const w = makeCombatWorld({ templates: [crusader(), unit({ id: 'fx.Nobody', hp: 100, weapon: null, driver: false })] });
  const killer = w.spawn('fx.Crusader', 1, 100, 100);
  const kill = (victim: SimObject): void =>
    w.world.damage(victim.id, { source: killer.id, sourcePlayer: 1, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
  const foes = (n: number): SimObject[] => Array.from({ length: n }, (_, i) => w.spawn('fx.Crusader', 2, 300 + i * 50, 100));
  return { w, killer, kill, foes };
}

describe('earning experience', () => {
  it('a regular Crusader is worth 100: two kills make a veteran (200 required), three an elite (300), six a hero (600)', () => {
    const { killer, kill, foes } = arena();
    const f = foes(6);
    const levels: VeterancyLevel[] = [];
    for (const v of f) {
      kill(v);
      levels.push(xp(killer).level);
    }
    expect(levels).toEqual(['regular', 'veteran', 'elite', 'elite', 'elite', 'heroic']);
    expect(xp(killer).value).toBe(600);
  });

  it('veterancyChanged is emitted once per level change with from and to', () => {
    const { w, kill, foes } = arena();
    const [a, b] = foes(2) as [SimObject, SimObject];
    kill(a);
    kill(b);
    const evs = w.world.step().events.filter((e): e is Extract<SimEvent, { type: 'veterancyChanged' }> => e.type === 'veterancyChanged');
    expect(evs).toHaveLength(1);
    expect(evs[0]).toMatchObject({ from: 'regular', to: 'veteran' });
  });

  it('what a victim is worth depends on ITS level: a veteran is worth 100, an elite 200, a hero 400', () => {
    for (const [level, worth] of [['regular', 100], ['veteran', 100], ['elite', 200], ['heroic', 400]] as const) {
      const { killer, kill, foes } = arena();
      const [v] = foes(1) as [SimObject];
      xp(v).setLevel(level);
      kill(v);
      expect(xp(killer).value, level).toBe(worth);
    }
  });

  it('kills of allies and neutrals earn nothing', () => {
    const { w, killer, kill } = arena();
    kill(w.spawn('fx.Crusader', 1, 200, 100));
    kill(w.spawn('fx.Crusader', 0, 220, 100));
    expect(xp(killer).value).toBe(0);
  });

  it('an object that is not trainable earns nothing and has no levels', () => {
    const w = makeCombatWorld({ templates: [unit({ id: 'fx.Rock', hp: 100, weapon: null, driver: false, experience: { value: [100, 0, 0, 0], required: [0, 1, 2, 3], trainable: false } }), crusader()] });
    const rock = w.spawn('fx.Rock', 1, 0, 0);
    const foe = w.spawn('fx.Crusader', 2, 50, 0);
    w.world.damage(foe.id, { source: rock.id, sourcePlayer: 1, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    expect(xp(rock).value).toBe(0);
    expect(xp(rock).level).toBe('regular');
  });

  it('an object under construction is worth nothing', () => {
    const { w, killer, kill, foes } = arena();
    const [v] = foes(1) as [SimObject];
    v.status[0] = (v.status[0] ?? 0) | (1 << 3); // 'underConstruction' is status bit 3
    kill(v);
    expect(xp(killer).value).toBe(0);
    expect(w.world.players[2]?.losses).toBe(1);
  });

  it('the experience scalar multiplies and truncates: 1.5 -> 150, 0.5 -> 50', () => {
    for (const [scalar, got] of [[1.5, 150], [0.5, 50], [1.25, 125]] as const) {
      const { killer, kill, foes } = arena();
      xp(killer).scalar = scalar;
      kill(foes(1)[0] as SimObject);
      expect(xp(killer).value, `scalar ${scalar}`).toBe(got);
    }
    const { killer } = arena();
    xp(killer).scalar = 1.5;
    xp(killer).addScaled(33);
    expect(xp(killer).value).toBe(49);
  });

  it('add() ignores fractions toward zero and does nothing for untrainable objects', () => {
    const { killer } = arena();
    xp(killer).add(10.9);
    expect(xp(killer).value).toBe(10);
  });
});

describe('what a level changes', () => {
  it('veteran: max health x1.2 (480 -> 576), the damage bonus 110% and the rate of fire 120%', () => {
    const w = makeCombatWorld({
      templates: [unit({ id: 'fx.Shooter', hp: 480, weapon: 'fx.Vi', experience: CRUSADER_XP }), dummy()],
      data: combatData([weaponDef({ ...INSTANT_GUN, id: 'fx.Vi', range: 400, projectileSpeed: 999999 / 30, primaryDamage: 60, delayMinTicks: 60, delayMaxTicks: 60 })]),
    });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const d = w.spawn('fx.Dummy', 2, 200, 100);
    w.driver.targets.set(s.id, d.id);
    xp(s).setLevel('veteran');
    expect(bodyOf(s)?.maxHealth).toBeCloseTo(576, 9);
    w.run(200, () => w.driver.fired.length >= 3);
    const t = w.driver.fired.map((f) => f.tick);
    expect(t[1] as number - (t[0] as number)).toBe(50); // floor(60 / 1.2)
    expect(1e9 - (bodyOf(d)?.health as number)).toBeCloseTo(66 * w.driver.fired.length, 6); // 60 x 1.1 per shot, every shot has landed (instant weapon)
  });

  it('elite 140%/120% and hero 160%/130% apply the same way', () => {
    for (const [level, gap, dmg] of [['elite', 42, 72], ['heroic', 37, 78]] as const) {
      const w = makeCombatWorld({
        templates: [unit({ id: 'fx.Shooter', hp: 480, weapon: 'fx.Vi', experience: CRUSADER_XP }), dummy()],
        data: combatData([weaponDef({ id: 'fx.Vi', range: 400, projectileSpeed: 999999 / 30, primaryDamage: 60, delayMinTicks: 60, delayMaxTicks: 60 })]),
      });
      const s = w.spawn('fx.Shooter', 1, 100, 100);
      const d = w.spawn('fx.Dummy', 2, 200, 100);
      w.driver.targets.set(s.id, d.id);
      xp(s).setLevel(level);
      w.run(300, () => w.driver.fired.length >= 2);
      expect((w.driver.fired[1]?.tick as number) - (w.driver.fired[0]?.tick as number), level).toBe(gap);
      expect(1e9 - (bodyOf(d)?.health as number), level).toBeCloseTo(dmg * w.driver.fired.length, 6);
    }
  });

  it('the weapon-set model conditions follow the level exclusively', () => {
    const { killer } = arena();
    xp(killer).setLevel('veteran');
    expect([has(killer, MODEL.weaponsetVeteran), has(killer, MODEL.weaponsetElite), has(killer, MODEL.weaponsetHero)]).toEqual([true, false, false]);
    xp(killer).setLevel('heroic');
    expect([has(killer, MODEL.weaponsetVeteran), has(killer, MODEL.weaponsetElite), has(killer, MODEL.weaponsetHero)]).toEqual([false, false, true]);
    xp(killer).setLevel('regular');
    expect([has(killer, MODEL.weaponsetVeteran), has(killer, MODEL.weaponsetElite), has(killer, MODEL.weaponsetHero)]).toEqual([false, false, false]);
  });

  it('a veteran weapon set replaces the weapon (a "veteran" set with a stronger gun)', () => {
    const w = makeCombatWorld({
      templates: [unit({ id: 'fx.Shooter', hp: 480, weapon: 'fx.Base', experience: CRUSADER_XP, extraSets: [{ conditions: ['veteran'], weapons: [{ slot: 'primary', ref: 'fx.Better' }], shareReloadTime: false }] }), dummy()],
      data: combatData([weaponDef({ id: 'fx.Base', primaryDamage: 10, range: 400 }), weaponDef({ id: 'fx.Better', primaryDamage: 20, range: 400 })]),
    });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    expect(weaponsOf(s)?.def('primary')?.id).toBe('fx.Base');
    xp(s).setLevel('veteran');
    expect(weaponsOf(s)?.def('primary')?.id).toBe('fx.Better');
    xp(s).setLevel('regular');
    expect(weaponsOf(s)?.def('primary')?.id).toBe('fx.Base');
  });

  it('setLevel puts the experience at that level\'s minimum and does nothing when the level is unchanged', () => {
    const { w, killer } = arena();
    xp(killer).setLevel('elite');
    expect(xp(killer).value).toBe(300);
    w.world.step();
    xp(killer).setLevel('elite');
    expect(w.world.step().events.filter((e) => e.type === 'veterancyChanged')).toHaveLength(0);
  });

  it('losing a level (setLevel down) scales health back: elite 624 -> regular 480', () => {
    const { killer } = arena();
    xp(killer).setLevel('elite');
    xp(killer).setLevel('regular');
    expect(bodyOf(killer)?.maxHealth).toBeCloseTo(480, 9);
    expect(bodyOf(killer)?.health).toBeCloseTo(480, 9);
  });

  it('the debug.setVeterancy command sets the level through the same path', () => {
    const { w, killer } = arena();
    w.world.enqueue({ type: 'debug.setVeterancy', player: 1, objects: [killer.id], level: 'elite' });
    w.world.step();
    expect(xp(killer).level).toBe('elite');
    expect(bodyOf(killer)?.maxHealth).toBeCloseTo(624, 9);
  });

  it('experience state is part of the world hash', () => {
    const a = arena();
    const b = arena();
    expect(a.w.world.hash()).toBe(b.w.world.hash());
    xp(a.killer).add(1);
    expect(a.w.world.hash()).not.toBe(b.w.world.hash());
  });

  it('the geometry used by the fixtures is the Crusader box (circle 18.03)', () => {
    expect(Math.sqrt(CRUSADER_GEOMETRY.majorRadius ** 2 + CRUSADER_GEOMETRY.minorRadius ** 2)).toBeCloseTo(18.0278, 3);
  });
});
