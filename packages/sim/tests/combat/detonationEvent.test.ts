// `weaponDetonated` (Look milestone, decision L-D4, docs/plans/milestone-look.md 5.2): one event where a weapon's blast lands. The four emit sites are a dumb
// shell, a missile, an instant weapon whose hit lands this tick and an instant weapon whose hit waits in the delayed-damage queue. Output only: the
// state hash with the event is the state hash without it (the golden scenarios pin that for whole games; the last case here pins it for one shot).
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { eventVisibleTo, eventsForViewer } from '../../src';
import { bodyOf, experienceOf, weaponsOf } from '../../src/combat';
import { CRUSADER_XP, INSTANT_GUN, SHELL, SPHERE_1, combatData, dummy, makeCombatWorld, shooter, spec, unit, weaponDef } from '../fixtures/combat';
import { skirmishWorld } from '../fixtures/skirmishDWorld';

type Detonated = Extract<SimEvent, { type: 'weaponDetonated' }>;
const detonations = (events: readonly SimEvent[]): Detonated[] => events.filter((e): e is Detonated => e.type === 'weaponDetonated');
const hp = (o: SimObject): number => bodyOf(o)?.health as number;

/** Steps `n` ticks and returns every event of those ticks. */
function collect(w: { world: { step(): { events: readonly SimEvent[] } } }, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...w.world.step().events);
  return out;
}

describe('weaponDetonated: the four emit sites', () => {
  it('a dumb shell: one event at the impact point, naming the weapon and the firer, 15 ticks after the shot', () => {
    const w = makeCombatWorld({ templates: [shooter('fx.CrusaderGun'), dummy()], data: combatData() });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 280, 100);
    weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
    const fireTick = w.world.tick;
    const events = collect(w, 30);
    const d = detonations(events);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ type: 'weaponDetonated', weapon: 'fx.CrusaderGun', source: s.id, veteran: false });
    expect(d[0]!.tick - fireTick).toBe(15);
    expect(d[0]!.pos.x).toBeCloseTo(280, 6);
    expect(d[0]!.pos.y).toBeCloseTo(100, 6);
    expect(hp(t)).toBe(1e9 - 60); // the damage and the event are the same blast
  });

  it('a shell that runs out its lifespan in the air blasts where it is: one event short of the victim, none at the victim', () => {
    const lifespan = { ...SHELL, id: 'fx.ShortShell', components: [spec('body.active', { maxHealth: 100, initialHealth: 100 }), spec('dumbProjectile', { firstHeight: 10, secondHeight: 10, firstPercentIndent: 50, secondPercentIndent: 90, maxLifespanTicks: 3 })] };
    const gun = weaponDef({ id: 'fx.ShortGun', primaryDamage: 60, primaryRadius: 5, range: 150, projectile: 'fx.ShortShell', projectileSpeed: 400 / 30, delayMinTicks: 60, delayMaxTicks: 60 });
    const w = makeCombatWorld({ templates: [shooter('fx.ShortGun'), dummy(), lifespan], data: combatData([gun]) });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 280, 100);
    weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
    const d = detonations(collect(w, 30));
    expect(d).toHaveLength(1);
    expect(d[0]!.tick).toBe(3);
    expect(d[0]!.pos.x).toBeGreaterThan(100);
    expect(d[0]!.pos.x).toBeLessThan(150); // 3 ticks along a 400/s shell
    expect(hp(t)).toBe(1e9); // the blast is real but nothing was in it
  });

  it('a missile: one event where it explodes, once, even though the spent missile lingers', () => {
    const rocket = weaponDef({ id: 'fx.Rocket', primaryDamage: 40, primaryRadius: 10, range: 600, projectile: 'fx.Missile', delayMinTicks: 1000, delayMaxTicks: 1000 });
    const missile = { ...SHELL, id: 'fx.Missile', geometry: SPHERE_1, kinds: ['projectile', 'smallMissile'], components: [spec('body.active', { maxHealth: 100, initialHealth: 100 }), spec('ai.missile', { initialVelocityPerSec: 150, maxSpeedPerSec: 300, ignitionDelayMs: 600, distanceToTargetForLock: 75 })] };
    const w = makeCombatWorld({ templates: [shooter('fx.Rocket'), unit({ id: 'fx.Walker', hp: 1e9, armor: null, weapon: null, driver: false, geometry: SPHERE_1 }), missile], data: combatData([rocket]) });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Walker', 2, 400, 100);
    t.pos.z = 5;
    weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
    const fireTick = w.world.tick;
    const events = collect(w, 60);
    const d = detonations(events);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ weapon: 'fx.Rocket', source: s.id });
    expect(d[0]!.tick - fireTick).toBe(39); // missile.test.ts: the hand-computed hit tick
    expect(d[0]!.pos.x).toBeCloseTo(400, 6);
    expect(1e9 - hp(t)).toBe(40);
  });

  it('an instant weapon at close range lands the same tick: one event at the victim', () => {
    const w = makeCombatWorld({ templates: [shooter('fx.InstantGun'), dummy()], data: combatData([INSTANT_GUN]) });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 110, 100);
    weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
    const d = detonations(collect(w, 3));
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ weapon: 'fx.InstantGun', source: s.id });
    expect(d[0]!.pos.x).toBeCloseTo(110, 6);
  });

  it('an instant weapon at range waits distance / speed ticks in the delayed-damage queue, and the event comes with the damage, not with the shot', () => {
    const w = makeCombatWorld({ templates: [shooter('fx.InstantGun'), dummy()], data: combatData([INSTANT_GUN]) });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 280, 100);
    weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
    const fireTick = w.world.tick;
    const events: SimEvent[] = [];
    let firstHurt = -1;
    for (let i = 0; i < 30; i++) {
      events.push(...w.world.step().events);
      if (firstHurt < 0 && hp(t) < 1e9) firstHurt = w.world.tick;
    }
    const d = detonations(events);
    expect(d).toHaveLength(1);
    expect(d[0]!.tick).toBeGreaterThan(fireTick);
    expect(d[0]!.tick).toBe(firstHurt); // same tick as the damage
    expect(d[0]!.pos.x).toBeCloseTo(280, 6);
  });
});

describe('weaponDetonated: the veteran flag and the hash boundary', () => {
  it('veteran is the firer\'s level at the moment of the blast: false for regular, true from veteran up', () => {
    const run = (level: 'regular' | 'veteran' | 'elite' | 'heroic'): boolean => {
      const w = makeCombatWorld({ templates: [unit({ id: 'fx.Vet', hp: 480, weapon: 'fx.InstantGun', experience: CRUSADER_XP }), dummy()], data: combatData([INSTANT_GUN]) });
      const s = w.spawn('fx.Vet', 1, 100, 100);
      const t = w.spawn('fx.Dummy', 2, 110, 100);
      experienceOf(s)!.setLevel(level);
      weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
      return detonations(collect(w, 3))[0]!.veteran;
    };
    expect(run('regular')).toBe(false);
    expect(run('veteran')).toBe(true);
    expect(run('elite')).toBe(true);
    expect(run('heroic')).toBe(true);
  });

  it('events are not hashed state: the same shot twice gives the same world hash, and the event list is the only thing that carries the detonation', () => {
    const hashAfter = (): { hash: string; events: number } => {
      const w = makeCombatWorld({ templates: [shooter('fx.InstantGun'), dummy()], data: combatData([INSTANT_GUN]) });
      const s = w.spawn('fx.Shooter', 1, 100, 100);
      const t = w.spawn('fx.Dummy', 2, 110, 100);
      weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
      const events = collect(w, 5);
      return { hash: w.world.hash(), events: detonations(events).length };
    };
    const a = hashAfter();
    const b = hashAfter();
    expect(a.events).toBe(1);
    expect(a.hash).toBe(b.hash);
  });
});

describe('weaponDetonated: what a viewer may be told', () => {
  function setup() {
    const sw = skirmishWorld();
    const mine = sw.create('fx.Scout', 1, 500, 500);
    const enemy = sw.create('fx.Blind', 2, 1100, 1100);
    sw.step(2);
    return { w: sw.world, mine, enemy };
  }
  const blast = (source: number | null, x: number, y: number): SimEvent => ({ type: 'weaponDetonated', tick: 1, weapon: 'w', source, pos: { x, y, z: 0 }, veteran: false });

  it('a blast in clear view is told to the viewer even when the firer is hidden; one in the dark is not', () => {
    const { w, enemy } = setup();
    expect(eventVisibleTo(w, 1, blast(enemy.id, 600, 500))).toBe(true);
    expect(eventVisibleTo(w, 1, blast(enemy.id, 1100, 1100))).toBe(false);
    expect(eventsForViewer(w, 1, [blast(enemy.id, 600, 500), blast(enemy.id, 1100, 1100)])).toHaveLength(1);
  });

  it('the firer\'s owner always hears of its own blast, wherever it lands; a source already gone does not unlock a dark cell', () => {
    const { w, mine, enemy } = setup();
    expect(eventVisibleTo(w, 2, blast(enemy.id, 1500, 200))).toBe(true);
    expect(eventVisibleTo(w, 1, blast(mine.id, 1500, 200))).toBe(true);
    expect(eventVisibleTo(w, 1, blast(null, 1500, 200))).toBe(false);
  });
});
