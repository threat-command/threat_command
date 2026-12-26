// Death modules: destroy, instant, slow death (EA DestroyDie, InstantDeathBehavior, SlowDeathBehavior).
// Spec: docs/components/death.md. Plan 13 WP-C criterion 3.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject, VeterancyLevel } from '../../src';
import { experienceOf } from '../../src/combat';
import { CRUSADER_XP, SPHERE_1, combatData, dummy, makeCombatWorld, spec, unit, weaponDef } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';


function tpl(id: string, extra: ReturnType<typeof spec>[], hp = 100) {
  return unit({ id, hp, geometry: SPHERE_1, armor: null, weapon: null, driver: false, extra, experience: CRUSADER_XP });
}
function kill(w: CombatWorld, o: SimObject, deathType = 'normal', amount = 1e9): void {
  w.world.damage(o.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType, amount, weapon: null });
}
function collect(w: CombatWorld, steps: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < steps; i++) out.push(...w.world.step().events);
  return out;
}
const destroyedAt = (evs: SimEvent[], id: number): number | undefined => evs.find((e) => e.type === 'objectDestroyed' && e.id === id)?.tick;
const oclEvents = (evs: SimEvent[]): Array<Extract<SimEvent, { type: 'oclRequested' }>> => evs.filter((e): e is Extract<SimEvent, { type: 'oclRequested' }> => e.type === 'oclRequested');

describe('death.destroy', () => {
  it('removes the object in the tick it dies', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.D', [spec('death.destroy')])] });
    const o = w.spawn('fx.D', 1, 0, 0);
    kill(w, o);
    const evs = collect(w, 1);
    expect(destroyedAt(evs, o.id)).toBe(1);
    expect(w.world.get(o.id)).toBeUndefined();
  });

  it('honours its death-type filter: an "exploded"-only module ignores a normal death and takes an exploded one', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.D', [spec('death.destroy', { deathTypes: ['exploded'] })])] });
    const a = w.spawn('fx.D', 1, 0, 0);
    const b = w.spawn('fx.D', 1, 10, 0);
    kill(w, a, 'normal');
    kill(w, b, 'exploded');
    collect(w, 1);
    expect(w.world.get(a.id)).toBeDefined();
    expect(w.world.get(b.id)).toBeUndefined();
  });

  it('honours the veterancy filter', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.D', [spec('death.destroy', { veterancyLevels: ['elite'] })])] });
    const reg = w.spawn('fx.D', 1, 0, 0);
    const elite = w.spawn('fx.D', 1, 10, 0);
    experienceOf(elite)?.setLevel('elite');
    kill(w, reg);
    kill(w, elite);
    collect(w, 1);
    expect(w.world.get(reg.id)).toBeDefined();
    expect(w.world.get(elite.id)).toBeUndefined();
  });

  it('exemptStatus and requiredStatus gate the module', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.D', [spec('death.destroy', { requiredStatus: ['airborneTarget'] })])] });
    const ground = w.spawn('fx.D', 1, 0, 0);
    const air = w.spawn('fx.D', 1, 10, 0);
    air.status[0] = (air.status[0] ?? 0) | (1 << 7); // 'airborneTarget' is status bit 7
    kill(w, ground);
    kill(w, air);
    collect(w, 1);
    expect([w.world.get(ground.id) !== undefined, w.world.get(air.id) !== undefined]).toEqual([true, false]);
  });
});

describe('death.instant', () => {
  it('requests the OCL and removes the object at once; one of several effects is picked from the logic RNG', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.I', [spec('death.instant', { ocl: ['ocl.A', 'ocl.B', 'ocl.C'] })])] });
    const picks = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const o = w.spawn('fx.I', 1, i, 0);
      kill(w, o);
      const evs = collect(w, 1);
      expect(destroyedAt(evs, o.id)).toBeDefined();
      for (const e of oclEvents(evs)) picks.add(e.ocl);
    }
    expect([...picks].sort()).toEqual(['ocl.A', 'ocl.B', 'ocl.C']);
  });

  it('fires a death weapon at its own position, hurting enemies nearby', () => {
    const boom = weaponDef({ id: 'fx.Boom', primaryDamage: 50, primaryRadius: 30, range: 0 });
    const w = makeCombatWorld({ templates: [tpl('fx.I', [spec('death.instant', { weapons: ['fx.Boom'] })]), dummy('fx.Near', 1000, SPHERE_1)], data: combatData([boom]) });
    const bomber = w.spawn('fx.I', 1, 100, 100);
    const near = w.spawn('fx.Near', 2, 110, 100);
    const far = w.spawn('fx.Near', 2, 300, 100);
    kill(w, bomber);
    expect([near.slots.body?.health, far.slots.body?.health]).toEqual([950, 1000]);
  });

  it('only the first applicable instant module acts (EA markAsDead)', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.I', [spec('death.instant', { ocl: ['ocl.First'] }, 'a'), spec('death.instant', { ocl: ['ocl.Second'] }, 'b')])] });
    const o = w.spawn('fx.I', 1, 0, 0);
    kill(w, o);
    expect(oclEvents(collect(w, 1)).map((e) => e.ocl)).toEqual(['ocl.First']);
  });
});

describe('slowDeath.basic', () => {
  const slow = (cfg: object, key = 'sd'): ReturnType<typeof spec> => spec('slowDeath.basic', cfg, key);

  it('removes the object exactly destructionDelay ticks after death (3000 ms = 90 ticks)', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.S', [slow({ destructionDelayMs: 3000 })])] });
    const o = w.spawn('fx.S', 1, 0, 0);
    kill(w, o);
    const evs = collect(w, 120);
    expect(destroyedAt(evs, o.id)).toBe(90);
  });

  it('the object stays in the world, dying, until then, and ignores further damage', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.S', [slow({ destructionDelayMs: 3000 })])] });
    const o = w.spawn('fx.S', 1, 0, 0);
    kill(w, o);
    collect(w, 50);
    expect(w.world.get(o.id)).toBeDefined();
    expect(o.slots.body?.health).toBe(0);
  });

  it('destruction delay + a uniform variance: 400 deaths all land in [delay, delay + variance] and spread across it', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.S', [slow({ destructionDelayMs: 1000, destructionDelayVarianceMs: 500 })])] });
    const objs = Array.from({ length: 400 }, (_, i) => w.spawn('fx.S', 1, i, 0));
    for (const o of objs) kill(w, o);
    const evs = collect(w, 80);
    const at = objs.map((o) => destroyedAt(evs, o.id) as number);
    expect(at.every((t) => t !== undefined)).toBe(true);
    expect(Math.min(...at)).toBeGreaterThanOrEqual(30); // 1000 ms = 30 ticks
    expect(Math.max(...at)).toBeLessThanOrEqual(45); // + 500 ms = 15 ticks
    expect(new Set(at).size).toBeGreaterThanOrEqual(14);
  });

  it('phases: initial at death, midpoint between 35% and 65% of the delay, final just before removal', () => {
    const phases = { initial: { ocl: ['ocl.Init'] }, midpoint: { ocl: ['ocl.Mid'] }, final: { ocl: ['ocl.Fin'] } };
    const w = makeCombatWorld({ templates: [tpl('fx.S', [slow({ destructionDelayMs: 3000, phases })])] });
    const o = w.spawn('fx.S', 1, 0, 0);
    kill(w, o);
    const evs = collect(w, 100);
    const when = (ocl: string): number => oclEvents(evs.filter((e) => 'ocl' in e && e.ocl === ocl)).map((e) => e.tick)[0] as number;
    expect(when('ocl.Init')).toBe(0);
    expect(when('ocl.Mid')).toBeGreaterThanOrEqual(31);
    expect(when('ocl.Mid')).toBeLessThanOrEqual(58);
    expect(when('ocl.Fin')).toBe(90);
    expect(destroyedAt(evs, o.id)).toBe(90);
    expect(oclEvents(evs)).toHaveLength(3);
  });

  it('sinks at sinkRatePerSec after the sink delay (30/s = 1 per tick after 9 ticks)', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.S', [slow({ destructionDelayMs: 3000, sinkRatePerSec: 30, sinkDelayMs: 300 })])] });
    const o = w.spawn('fx.S', 1, 0, 0);
    o.pos.z = 50;
    kill(w, o);
    collect(w, 9);
    expect(o.pos.z).toBe(49); // tick 9 is the first sinking tick
    collect(w, 10);
    expect(o.pos.z).toBe(39); // ticks 9 through 19 each sank 1
  });

  it('a weapon phase fires once at the dying object\'s position', () => {
    const boom = weaponDef({ id: 'fx.Boom', primaryDamage: 25, primaryRadius: 20, range: 0 });
    const w = makeCombatWorld({
      templates: [tpl('fx.S', [slow({ destructionDelayMs: 300, phases: { final: { weapons: ['fx.Boom'] } } })]), dummy('fx.Near', 1000, SPHERE_1)],
      data: combatData([boom]),
    });
    const o = w.spawn('fx.S', 1, 100, 100);
    const near = w.spawn('fx.Near', 2, 105, 100);
    kill(w, o);
    collect(w, 20);
    expect(near.slots.body?.health).toBe(975);
  });
});

describe('slow death choice (R6)', () => {
  const weights = [10, 30, 60];
  const mods = (): ReturnType<typeof spec>[] => weights.map((p, i) => spec('slowDeath.basic', { probabilityModifier: p, destructionDelayMs: 100, phases: { initial: { ocl: [`ocl.${i}`] } } }, `m${i}`));

  it('10,000 deaths choose among three modules in proportion to their weights 10:30:60, each within 2 points', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.S', mods())], seed: 12345 });
    const N = 10000;
    for (let i = 0; i < N; i++) kill(w, w.spawn('fx.S', 1, i % 500, Math.floor(i / 500)));
    const counts = [0, 0, 0];
    for (const e of oclEvents(collect(w, 1))) counts[Number(e.ocl.slice(4))]++;
    expect(counts.reduce((a, b) => a + b, 0)).toBe(N);
    const total = weights.reduce((a, b) => a + b, 0);
    weights.forEach((p, i) => expect(Math.abs((counts[i] as number) / N - p / total), `module ${i}`).toBeLessThan(0.02));
  });

  it('exactly one module starts per death, never two', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.S', mods())] });
    const os = Array.from({ length: 50 }, (_, i) => w.spawn('fx.S', 1, i, 0));
    for (const o of os) kill(w, o);
    expect(oclEvents(collect(w, 1))).toHaveLength(50);
  });

  it('a module whose death-type filter does not match is never chosen', () => {
    const only = [spec('slowDeath.basic', { probabilityModifier: 10, deathTypes: ['exploded'], phases: { initial: { ocl: ['ocl.Boom'] } } }, 'a'),
      spec('slowDeath.basic', { probabilityModifier: 10, deathTypes: ['normal'], phases: { initial: { ocl: ['ocl.Quiet'] } } }, 'b')];
    const w = makeCombatWorld({ templates: [tpl('fx.S', only)] });
    for (let i = 0; i < 30; i++) kill(w, w.spawn('fx.S', 1, i, 0), 'normal');
    expect(new Set(oclEvents(collect(w, 1)).map((e) => e.ocl))).toEqual(new Set(['ocl.Quiet']));
  });

  it('a veteran-only module is chosen only for veteran objects', () => {
    const only = [spec('slowDeath.basic', { probabilityModifier: 10, veterancyLevels: ['veteran'], phases: { initial: { ocl: ['ocl.Vet'] } } }, 'a'),
      spec('slowDeath.basic', { probabilityModifier: 10, veterancyLevels: ['regular'], phases: { initial: { ocl: ['ocl.Reg'] } } }, 'b')];
    const w = makeCombatWorld({ templates: [tpl('fx.S', only)] });
    const lv = (level: VeterancyLevel): string[] => {
      const os = Array.from({ length: 20 }, (_, i) => { const o = w.spawn('fx.S', 1, i, 0); experienceOf(o)?.setLevel(level); return o; });
      for (const o of os) kill(w, o);
      return [...new Set(oclEvents(collect(w, 1)).map((e) => e.ocl))];
    };
    expect(lv('regular')).toEqual(['ocl.Reg']);
    expect(lv('veteran')).toEqual(['ocl.Vet']);
  });

  it('overkill raises a module weight: bonus 100 per 100% overkill makes a 100%-overkill death pick it ~92% of the time (110 vs 10)', () => {
    const two = [spec('slowDeath.basic', { probabilityModifier: 10, modifierBonusPerOverkillPercent: 10000, phases: { initial: { ocl: ['ocl.Big'] } } }, 'a'),
      spec('slowDeath.basic', { probabilityModifier: 10, phases: { initial: { ocl: ['ocl.Small'] } } }, 'b')];
    const run = (amount: number): number => {
      const w = makeCombatWorld({ templates: [tpl('fx.S', two, 100)], seed: 99 });
      const N = 3000;
      for (let i = 0; i < N; i++) kill(w, w.spawn('fx.S', 1, i % 100, Math.floor(i / 100)), 'normal', amount);
      return oclEvents(collect(w, 1)).filter((e) => e.ocl === 'ocl.Big').length / N;
    };
    expect(Math.abs(run(200) - 110 / 120)).toBeLessThan(0.02); // dealt 200, clipped 100: overkill 100 / max 100 = 1.0
    expect(Math.abs(run(100) - 0.5)).toBeLessThan(0.03); // exact kill: no overkill, equal weights
  });

  it('probabilityModifier below 1 is refused when the object is created', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.Bad', [spec('slowDeath.basic', { probabilityModifier: 0 })])] });
    expect(() => w.spawn('fx.Bad', 1, 0, 0)).toThrow(/probabilityModifier/);
  });

  it('an airborne helicopter and jet are not ended by the base destruction delay: they run their own clock (tests/combat/slowDeathAir.test.ts)', () => {
    const w = makeCombatWorld({ templates: [tpl('fx.H', [spec('slowDeath.helicopter', { destructionDelayMs: 300 })]), tpl('fx.J', [spec('slowDeath.jet', { destructionDelayMs: 300 })])] });
    const h = w.spawn('fx.H', 1, 0, 0);
    const j = w.spawn('fx.J', 1, 10, 0);
    h.pos.z = 500; // in the air (a jet or helicopter on the ground has its own death)
    j.pos.z = 500;
    kill(w, h);
    kill(w, j);
    const evs = collect(w, 20); // well past 300 ms (9 ticks)
    expect([destroyedAt(evs, h.id), destroyedAt(evs, j.id)]).toEqual([undefined, undefined]);
  });
});

describe('death sequences are deterministic', () => {
  it('two worlds with the same seed destroy the same objects on the same ticks and hash the same', () => {
    const run = (seed: number): { at: number[]; hash: number } => {
      const w = makeCombatWorld({ templates: [tpl('fx.S', [spec('slowDeath.basic', { destructionDelayMs: 1000, destructionDelayVarianceMs: 1000 })])], seed });
      const os = Array.from({ length: 60 }, (_, i) => w.spawn('fx.S', 1, i, 0));
      for (const o of os) kill(w, o);
      const evs = collect(w, 80);
      return { at: os.map((o) => destroyedAt(evs, o.id) as number), hash: w.world.hash() };
    };
    expect(run(5)).toEqual(run(5));
    expect(run(5).at).not.toEqual(run(6).at);
  });
});
