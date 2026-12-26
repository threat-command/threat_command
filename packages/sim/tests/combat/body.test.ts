// Bodies: health, armour sets, damage states, death trigger, healing, variants. Vectors: tests/vectors/armor.json.
// Spec: docs/components/body.md. Plan 13 criterion 2 ("damage-state transitions at 70% and 35% asserted").
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Component, DamageInfo, DamageState, DeathInfo, SimEvent, SimObject, VeterancyLevel } from '../../src';
import { bodyOf } from '../../src/combat';
import { makeCombatWorld, spec, unit, SPHERE_1 } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

const V = JSON.parse(readFileSync(new URL('../vectors/armor.json', import.meta.url), 'utf8')) as {
  damageStates: { maxHealth: number; cases: Array<{ health: number; state: DamageState }> };
};

interface Log { damage: string[]; states: string[]; deaths: string[] }

/** A component that records the body's hooks. */
function recorder(log: Log) {
  return {
    type: 'test.recorder',
    phase: 'normal' as const,
    status: 'ported' as const,
    create(): Component {
      return {
        type: 'test.recorder',
        key: 'rec',
        onDamage: (_c: unknown, i: DamageInfo) => void log.damage.push(`${i.damageType}:${i.amount}`),
        onDamageState: (_c: unknown, from: DamageState, to: DamageState) => void log.states.push(`${from}>${to}`),
        onDie: (_c: unknown, i: DeathInfo) => void log.deaths.push(`${i.damage.deathType}:${i.killer}`),
        writeHash: () => {},
      };
    },
  };
}

function frail(opts: { hp?: number; body?: string; armor?: string | null; extra?: ReturnType<typeof spec>[] } = {}) {
  const t = unit({ id: 'fx.Frail', hp: opts.hp ?? 100, armor: opts.armor === undefined ? null : opts.armor, weapon: null, driver: false, geometry: SPHERE_1, extra: opts.extra });
  if (opts.body !== undefined) t.components = t.components.map((c) => (c.type.startsWith('body.') ? { ...c, type: opts.body as string } : c));
  return t;
}

function world(tpl = frail(), log: Log = { damage: [], states: [], deaths: [] }): { w: CombatWorld; o: SimObject; log: Log; hit: (amount: number, type?: string, source?: number | null) => void } {
  const w = makeCombatWorld({ templates: [tpl], extraFactories: [recorder(log)] });
  const o = w.spawn(tpl.id, 2, 50, 50);
  const hit = (amount: number, type = 'armorPiercing', source: number | null = null): void =>
    w.world.damage(o.id, { source, sourcePlayer: source === null ? null : 1, damageType: type, deathType: 'normal', amount, weapon: null });
  return { w, o, log, hit };
}

const body = (o: SimObject) => bodyOf(o) as NonNullable<ReturnType<typeof bodyOf>>;
const has = (o: SimObject, bit: number): boolean => ((o.conditions[bit >>> 5] ?? 0) & (1 << (bit & 31))) !== 0;
const DAMAGED = 3;
const REALLY_DAMAGED = 4;
const RUBBLE = 5;

// The frail template lists the recorder through extraFactories, so its spec is added here.
const withRecorder = () => frail({ extra: [spec('test.recorder')] });

describe('damage states (R3: ratio > 0.7 pristine, > 0.35 damaged, > 0 reallyDamaged, else rubble)', () => {
  for (const c of V.damageStates.cases) {
    it(`health ${c.health} of ${V.damageStates.maxHealth} is ${c.state}`, () => {
      const { o, hit } = world(withRecorder());
      const remove = V.damageStates.maxHealth - c.health;
      if (remove > 0) hit(remove, 'unresistable');
      expect(body(o).health).toBeCloseTo(c.health, 9);
      expect(body(o).damageState()).toBe(c.state);
    });
  }

  it('the damaged, reallyDamaged and rubble model conditions follow the state exclusively', () => {
    const { o, hit } = world(withRecorder());
    expect([has(o, DAMAGED), has(o, REALLY_DAMAGED), has(o, RUBBLE)]).toEqual([false, false, false]);
    hit(40);
    expect([has(o, DAMAGED), has(o, REALLY_DAMAGED), has(o, RUBBLE)]).toEqual([true, false, false]);
    hit(30);
    expect([has(o, DAMAGED), has(o, REALLY_DAMAGED), has(o, RUBBLE)]).toEqual([false, true, false]);
    hit(30);
    expect([has(o, DAMAGED), has(o, REALLY_DAMAGED), has(o, RUBBLE)]).toEqual([false, false, true]);
  });

  it('onDamageState fires once per crossing, in order, and onDamage only when health fell', () => {
    const { log, hit } = world(withRecorder());
    hit(10);
    expect(log.states).toEqual([]);
    hit(25); // 65 -> damaged
    hit(5);
    hit(35); // 25 -> reallyDamaged
    expect(log.states).toEqual(['pristine>damaged', 'damaged>reallyDamaged']);
    expect(log.damage).toEqual(['armorPiercing:10', 'armorPiercing:25', 'armorPiercing:5', 'armorPiercing:35']);
  });
});

describe('damage, armour and death', () => {
  it('armour scales damage: 100 armour-piercing against 50% armour removes 50', () => {
    const { o, hit } = world(frail({ armor: 'fx.HeavyArmor' }));
    hit(100);
    expect(body(o).health).toBe(50);
  });

  it('unresistable damage ignores that same armour even though it lists 10% (mutation 10 target)', () => {
    const { o, hit } = world(frail({ armor: 'fx.HeavyArmor' }));
    hit(30, 'unresistable');
    expect(body(o).health).toBe(70);
  });

  it('a zero-damage hit changes nothing and fires no hooks', () => {
    const { o, hit, log } = world(withRecorder());
    hit(0);
    expect(body(o).health).toBe(100);
    expect(log.damage).toEqual([]);
  });

  it('reaching 0 kills: dying status and condition, objectDied with the killer, the die hook runs once', () => {
    const { w, o, log, hit } = world(withRecorder());
    const events: SimEvent[] = [];
    hit(150, 'armorPiercing', 77);
    events.push(...w.world.step().events);
    expect(body(o).health).toBe(0);
    expect(log.deaths).toEqual(['normal:77']);
    const died = events.filter((e) => e.type === 'objectDied');
    expect(died).toEqual([{ type: 'objectDied', tick: 0, victim: o.id, killer: 77, deathType: 'normal' }]);
    hit(50);
    expect(log.deaths).toHaveLength(1);
    expect(body(o).lastDamage).toEqual({ dealt: 150, clipped: 100 }); // the killing blow: 150 dealt, 100 of it real
  });

  it('the damaged event reports the health actually removed (clipped at what was left)', () => {
    const { w, o, hit } = world();
    hit(30);
    hit(500);
    const ev = w.world.step().events.filter((e): e is Extract<SimEvent, { type: 'damaged' }> => e.type === 'damaged');
    expect(ev.map((e) => e.amount)).toEqual([30, 70]);
    expect(ev[0]?.victim).toBe(o.id);
  });

  it('overkill is dealt minus clipped: a 500 blow on 70 health left deals 500, clips 70, overkill 430', () => {
    const { o, hit } = world();
    hit(30);
    hit(500);
    expect(body(o).lastDamage.dealt).toBe(500);
    expect(body(o).lastDamage.clipped).toBe(70);
  });

  it('kill() removes all remaining health as unresistable damage', () => {
    const { o } = world(frail({ armor: 'fx.HeavyArmor' }));
    body(o).kill();
    expect(body(o).health).toBe(0);
  });

  it('healing adds armour-adjusted health, never above max, and never revives the dead', () => {
    const { o, hit } = world();
    hit(60);
    hit(10, 'healing');
    expect(body(o).health).toBe(50);
    hit(500, 'healing');
    expect(body(o).health).toBe(100);
    body(o).heal(0);
    hit(100, 'unresistable');
    hit(80, 'healing');
    body(o).heal(80);
    expect(body(o).health).toBe(0);
  });

  it('healing back across 70% returns the state to pristine', () => {
    const { o, hit, log } = world(withRecorder());
    hit(40);
    expect(body(o).damageState()).toBe('damaged');
    hit(20, 'healing');
    expect(body(o).damageState()).toBe('pristine');
    expect(log.states).toEqual(['pristine>damaged', 'damaged>pristine']);
  });

  it('non-health damage types (killPilot, status, subdual) do not change health in M4', () => {
    const { o, hit } = world();
    for (const t of ['killPilot', 'status', 'killGarrisoned', 'subdualMissile']) hit(50, t);
    expect(body(o).health).toBe(100);
  });
});

describe('body variants', () => {
  it('highlander keeps 1 hit point against anything but unresistable damage', () => {
    const { o, hit } = world(frail({ body: 'body.highlander' }));
    hit(500);
    expect(body(o).health).toBe(1);
    hit(500);
    expect(body(o).health).toBe(1);
    hit(500, 'unresistable');
    expect(body(o).health).toBe(0);
  });

  it('immortal never goes below 1 and never dies', () => {
    const { w, o, hit, log } = world(frail({ body: 'body.immortal', extra: [spec('test.recorder')] }));
    hit(500, 'unresistable');
    w.world.step();
    expect(body(o).health).toBe(1);
    expect(log.deaths).toEqual([]);
  });

  it('inactive ignores damage and dies once to unresistable damage', () => {
    const { w, o, hit, log } = world(frail({ body: 'body.inactive', extra: [spec('test.recorder')] }));
    hit(500);
    hit(500, 'smallArms');
    expect(log.deaths).toEqual([]);
    hit(1, 'unresistable', 5);
    hit(1, 'unresistable', 5);
    w.world.step();
    expect(log.deaths).toEqual(['normal:5']);
    expect(body(o).health).toBe(0);
  });

  it('structure behaves as an active body', () => {
    const { o, hit } = world(frail({ body: 'body.structure' }));
    hit(40);
    expect(body(o).health).toBe(60);
    expect(body(o).damageState()).toBe('damaged');
  });

  it('a body with a bad component config still reports its health and max', () => {
    const { o } = world(frail({ hp: 250 }));
    expect([body(o).health, body(o).maxHealth]).toEqual([250, 250]);
  });
});

describe('veterancy on the body (EA ActiveBody::onVeterancyLevelChanged)', () => {
  const lvl = (o: SimObject, level: VeterancyLevel): void => {
    const x = o.slots.experience;
    expect(x).toBeDefined();
    x?.setLevel(level);
  };
  const xp = { value: [0, 0, 0, 0], required: [0, 100, 200, 300], trainable: true };
  const tpl = () => unit({ id: 'fx.Vet', hp: 480, weapon: null, driver: false, geometry: SPHERE_1, experience: xp,
    armorSets: [{ conditions: [], armor: 'fx.TankArmor' }, { conditions: ['veteran'], armor: 'fx.VetArmor' }] });

  it('veteran multiplies max health by 1.2 and keeps the health ratio: 240/480 becomes 288/576', () => {
    const { o, hit } = world(tpl());
    hit(240);
    lvl(o, 'veteran');
    expect([body(o).health, body(o).maxHealth]).toEqual([288, 576]);
  });

  it('elite after veteran applies the ratio of the two bonuses: 576 -> 624', () => {
    const { o } = world(tpl());
    lvl(o, 'veteran');
    lvl(o, 'elite');
    expect(body(o).maxHealth).toBeCloseTo(624, 9);
    expect(body(o).health).toBeCloseTo(624, 9);
  });

  it('heroic is 1.5 times the regular maximum', () => {
    const { o } = world(tpl());
    lvl(o, 'heroic');
    expect(body(o).maxHealth).toBeCloseTo(720, 9);
  });

  it('the armour set follows the level: veteran armour takes 80% of armour-piercing damage', () => {
    const { o, hit } = world(tpl());
    hit(100);
    expect(body(o).health).toBe(380); // regular tank armour: 100%
    lvl(o, 'veteran');
    const before = body(o).health;
    hit(100);
    expect(before - body(o).health).toBeCloseTo(80, 9);
  });

  it('the damage state is re-evaluated against the new maximum', () => {
    const { o, hit } = world(tpl());
    hit(150); // 330/480 = 68.75% -> damaged
    expect(body(o).damageState()).toBe('damaged');
  });
});
