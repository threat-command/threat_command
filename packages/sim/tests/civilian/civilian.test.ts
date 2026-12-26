// The civilian modules (docs/components/civilian.md; vectors tests/vectors/civilian.json): collapse, topple, keep, crushed, float, fire-when-damaged. Timelines are worked out by hand from the
// EA recurrences (StructureCollapseUpdate.cpp:170-272, StructureToppleUpdate.cpp:210-314) with the stock AsianBank / StanTallTower blocks.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { hasCondition, hasStatus, setCondition } from '../../src/core/status';
import { collapseOf, toppleOf } from '../../src/civilian';
import { makeDamageInfo } from '../../src/combat/damage';
import { garrisonOf } from '../../src/contain/garrison';
import vectors from '../vectors/civilian.json';
import { lakeMap, m6bBWorld } from '../fixtures/m6bBWorld';

const KILL = { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null } as const;
const health = (o: SimObject): number => o.slots.body?.health ?? 0;

describe('structureCollapse', () => {
  it('CV1 the Bank waits 15..30 ticks, bursts, sinks for exactly 53 more ticks and runs its FINAL list; the INITIAL list goes off at death', () => {
    const w = m6bBWorld({ seed: 5 });
    const bank = w.spawn('fx.B.Bank', 1, 500, 500);
    expect(vectors.collapse.sinkUpdates).toBe(54);
    w.step(3);
    const died = w.world.tick;
    w.world.kill(bank.id, KILL);
    const marks: { ocl: string; tick: number }[] = [];
    for (let i = 0; i < 200; i++) {
      for (const e of w.step(1)) if (e.type === 'oclRequested') marks.push({ ocl: e.ocl, tick: e.tick });
    }
    const initial = marks.find((m) => m.ocl === 'fx.B.OclInitial');
    const fin = marks.find((m) => m.ocl === 'fx.B.OclFinal');
    expect(initial?.tick).toBe(died);
    expect(fin).toBeDefined();
    // the state machine: the first update is the one after death; the collapse starts at the first update at or after the chosen delay
    const startedBy = (fin?.tick ?? 0) - vectors.collapse.sinkUpdates + 1; // the update that began the sink
    expect(startedBy - died).toBeGreaterThanOrEqual(vectors.collapse.minDelayTicks);
    expect(startedBy - died).toBeLessThanOrEqual(vectors.collapse.maxDelayTicks);
    expect(collapseOf(bank)!.progress().state).toBe('done');
    expect(hasCondition(bank.conditions, 'postCollapse')).toBe(true);
    // bursts in between come from the DELAY list (BURST has no OCL here), spaced 8..24 ticks (250..800 ms)
    const delays = marks.filter((m) => m.ocl === 'fx.B.OclDelay').map((m) => m.tick);
    expect(delays.length).toBeGreaterThanOrEqual(1);
    for (let i = 1; i < delays.length; i++) {
      expect((delays[i] as number) - (delays[i - 1] as number)).toBeGreaterThanOrEqual(vectors.collapse.minBurstTicks);
      expect((delays[i] as number) - (delays[i - 1] as number)).toBeLessThanOrEqual(vectors.collapse.maxBurstTicks);
    }
  });

  it('CV2 a collapsed building stays in the world as a ruin (it has no destroy module), and its garrison walks out alive (DamagePercentToUnits default 0)', () => {
    const w = m6bBWorld();
    const bank = w.spawn('fx.B.Bank', 1, 500, 500);
    const r = w.spawn('fx.Ranger', 1, 440, 500);
    w.world.enqueue({ type: 'enter', player: 1, objects: [r.id], target: bank.id });
    for (let i = 0; i < 300 && garrisonOf(bank)!.count() < 1; i++) w.step(1);
    expect(garrisonOf(bank)!.count()).toBe(1);
    w.world.kill(bank.id, KILL);
    w.step(150);
    expect(w.world.get(bank.id)).toBeDefined();
    expect(hasStatus(bank.status, 'dying')).toBe(true);
    expect(r.containedBy).toBeNull();
    expect(health(r)).toBeGreaterThan(0);
  });
});

describe('structureTopple', () => {
  it('CV3 the Tower falls away from its killer (within PI / 8), sweeping the ground with the crushing weapon; it is done when flat', () => {
    const w = m6bBWorld({ seed: 11 });
    const tower = w.spawn('fx.B.Tower', 1, 500, 500);
    const killer = w.spawn('fx.B.Enemy', 2, 440, 500); // west of the tower: it falls east
    w.step(2);
    const died = w.world.tick;
    w.world.kill(tower.id, { damage: { source: killer.id, sourcePlayer: 2, damageType: 'armorPiercing', deathType: 'normal', amount: 10, weapon: null }, killer: killer.id });
    const dir = toppleOf(tower)!.progress().direction;
    expect(Math.abs(dir)).toBeLessThanOrEqual(Math.PI / 8 + 1e-9); // east is 0
    const victim = w.spawn('fx.B.Target', 2, 500 + 50 * Math.cos(dir), 500 + 50 * Math.sin(dir));
    let doneAt = -1;
    for (let i = 0; i < 400 && doneAt < 0; i++) {
      w.step(1);
      if (toppleOf(tower)!.progress().state === 'done') doneAt = w.world.tick;
    }
    expect(doneAt).toBeGreaterThan(died + vectors.topple.minDelayTicks);
    expect(health(victim)).toBe(0); // the 9999 weapon went off along the fall
    expect(health(killer)).toBeGreaterThan(0); // 60 away from the middle, outside the sweep (the tower is 80 tall but the killer is behind it)
    expect(toppleOf(tower)!.progress().angle).toBeCloseTo(Math.PI / 2, 9);
  });

  it('CV4 the fall time follows the recurrence v += 0.02 sin(a)(1 - integrity), a += v from a = 0.001: flat after the vector\'s number of updates', () => {
    const w = m6bBWorld({ seed: 3 });
    const tower = w.spawn('fx.B.Tower', 1, 500, 500);
    w.step(1);
    w.world.kill(tower.id, KILL);
    let startTick = -1;
    let doneAt = -1;
    for (let i = 0; i < 400 && doneAt < 0; i++) {
      w.step(1);
      const p = toppleOf(tower)!.progress();
      if (p.state === 'toppling' && startTick < 0) startTick = w.world.tick;
      if (p.state === 'done') doneAt = w.world.tick;
    }
    expect(startTick).toBeGreaterThan(0);
    // updates from the first toppling one to the one that reaches PI / 2, then one more to leave waitingForDone (toppleTick = that update's tick)
    expect(doneAt - startTick).toBe(vectors.topple.fallUpdates);
  });
});

describe('death.keep and death.crushed', () => {
  it('CV5 a monument with KeepObjectDie stays where it fell', () => {
    const w = m6bBWorld();
    const m = w.spawn('fx.B.Monument', 0, 500, 500);
    w.world.kill(m.id, KILL);
    w.step(100);
    expect(w.world.get(m.id)).toBeDefined();
    expect(hasStatus(m.status, 'destroyed')).toBe(false);
  });

  it('CV6 a car crushed at its front end goes flat there, one crushed in the middle goes flat all over, one already flat in front and hit at the back is crushed totally', () => {
    const w = m6bBWorld();
    const crusher = w.spawn('fx.Tank', 2, 700, 700);
    const crush = (car: SimObject, x: number, y: number): void => {
      crusher.pos.x = x;
      crusher.pos.y = y;
      w.world.damage(car.id, makeDamageInfo({ source: crusher.id, sourcePlayer: 2, damageType: 'crush', deathType: 'crushed', amount: 9999 }));
    };
    const a = w.spawn('fx.B.Car', 1, 300, 300);
    crush(a, 310, 300); // east of the middle, the front end is at x + 6
    expect(hasCondition(a.conditions, 'frontCrushed')).toBe(true);
    expect(hasCondition(a.conditions, 'backCrushed')).toBe(false);
    const b = w.spawn('fx.B.Car', 1, 400, 400);
    crush(b, 400, 400);
    expect(hasCondition(b.conditions, 'frontCrushed') && hasCondition(b.conditions, 'backCrushed')).toBe(true);
    const c = w.spawn('fx.B.Car', 1, 500, 500);
    setCondition(c.conditions, 'frontCrushed'); // an earlier death left the front end flat
    crush(c, 490, 500); // west of the middle: the back end is the nearest crush point, and the front is gone already
    expect(hasCondition(c.conditions, 'frontCrushed') && hasCondition(c.conditions, 'backCrushed')).toBe(true);
    expect(vectors.crush.cases.map((k) => k.expect)).toEqual(['front', 'total', 'total']);
  });
});

describe('float', () => {
  it('CV7 an enabled floater sits on the water surface (z 5 over ground 0) and is left alone on dry ground', () => {
    const w = m6bBWorld({ map: lakeMap() });
    const wet = w.spawn('fx.B.Boat', 1, 300, 300);
    const dry = w.spawn('fx.B.Boat', 1, 900, 300);
    w.step(3);
    expect(wet.pos.z).toBe(5);
    expect(dry.pos.z).toBe(0);
  });
});

describe('fireWeapon.whenDamaged', () => {
  it('CV8 a damaged bunker leaks the poison weapon at itself when a hit lands, once per weapon delay; a pristine one fires nothing; a ruined one leaks continuously', () => {
    const w = m6bBWorld();
    const bunker = w.spawn('fx.B.ChemBunker', 1, 500, 500);
    const victim = w.spawn('fx.B.Target', 2, 520, 500);
    const shooter = w.spawn('fx.B.Enemy', 2, 700, 500);
    const hit = (): void => w.world.damage(bunker.id, makeDamageInfo({ source: shooter.id, sourcePlayer: 2, damageType: 'smallArms', amount: 5 }));
    hit(); // pristine: no reaction weapon is named
    expect(health(victim)).toBe(400);
    bunker.slots.body!.changeHealth(-bunker.slots.body!.maxHealth * 0.4); // 60% left: damaged
    expect(bunker.slots.body!.damageState()).toBe('damaged');
    hit();
    expect(health(victim)).toBe(400 - vectors.spill.damage); // one pulse
    hit(); // the weapon is reloading (15 ticks): nothing more this tick
    expect(health(victim)).toBe(400 - vectors.spill.damage);
    w.step(vectors.spill.delayTicks);
    hit();
    expect(health(victim)).toBe(400 - 2 * vectors.spill.damage);
    bunker.slots.body!.changeHealth(-bunker.slots.body!.maxHealth * 0.4); // 20% left: really damaged: the continuous weapon starts
    const before = health(victim);
    w.step(vectors.spill.delayTicks * 4 + 1);
    expect(before - health(victim)).toBeGreaterThanOrEqual(3 * vectors.spill.damage);
    expect(hasStatus(victim.status, 'destroyed')).toBe(false);
  });
});

export type { SimEvent };
