// The callers of the OCL runtime (plan 6.3): death.spawn (CreateObjectDie), the one-shot spawn (SpawnBehavior) and the M4 slow death.
// Spec: docs/components/ocl.md R16-R24, docs/components/spawn.md. Numbers typed by hand from the fixture (tests/fixtures/baseC.ts).
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, ExitSlot, SimEvent, SimObject, TemplateDef } from '../../src';
import { hasStatus } from '../../src';
import { baseCRuleset, makeCWorld } from '../fixtures/baseC';

const created = (events: readonly SimEvent[], template: string): number[] =>
  events.filter((e): e is Extract<SimEvent, { type: 'objectCreated' }> => e.type === 'objectCreated' && e.template === template).map((e) => e.id);
const killWith = (w: ReturnType<typeof makeCWorld>, o: SimObject, deathType: string): void =>
  w.world.kill(o.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType, amount: 0, weapon: null }, killer: null });

describe('death.spawn (CreateObjectDie)', () => {
  it('runs its list at the dying object when the die filter accepts the death (GEN-C-D1)', () => {
    const w = makeCWorld();
    const o = w.make('fx.C.Leaver', 1, 300, 300);
    o.yaw = 0;
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [o.id] });
    const events = w.world.step().events;
    const made = created(events, 'fx.C.Rider').filter((id) => id !== o.id);
    expect(made).toHaveLength(1);
    const r = w.world.get(made[0] as number) as SimObject;
    expect([r.pos.x, r.pos.y, r.owner]).toEqual([310, 300, 1]); // offset (10, 0) from the corpse
    expect(r.slots.body?.health).toBe(100);
  });

  it('the die filter: a module for burned deaths ignores a normal death and answers a burned one (GEN-C-D2)', () => {
    const w = makeCWorld();
    const a = w.make('fx.C.OnlyBurn', 1, 300, 300);
    const b = w.make('fx.C.OnlyBurn', 1, 600, 300);
    const before = w.world.objects().length;
    killWith(w, a, 'normal');
    expect(w.world.objects().length).toBe(before);
    killWith(w, b, 'burned');
    expect(w.world.objects().length).toBe(before + 1);
  });

  it('transferPreviousHealth: the new object starts as damaged as the old one was before the killing blow (GEN-C-D3)', () => {
    const w = makeCWorld();
    const o = w.make('fx.C.Carcass', 1, 300, 300);
    const body = o.slots.body!;
    body.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 30, weapon: null });
    expect(body.health).toBe(70);
    body.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 100, weapon: null });
    const events = w.world.step().events;
    const made = w.world.get(created(events, 'fx.C.Replacement')[0] as number) as SimObject;
    expect(made.slots.body?.health).toBe(70); // 100 max, 30 points taken before the blow that killed
  });

  it('without transferPreviousHealth the new object is whole', () => {
    const w = makeCWorld();
    const o = w.make('fx.C.Leaver', 1, 300, 300);
    o.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 20, weapon: null });
    o.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 100, weapon: null });
    const made = w.world.get(created(w.world.step().events, 'fx.C.Rider').filter((id) => id !== o.id)[0] as number) as SimObject;
    expect(made.slots.body?.health).toBe(100);
  });
});

describe('the M4 slow death now makes what its phase lists name (GEN-C-D4)', () => {
  it('a real slowDeath.basic runs the initial phase list at once and the final one when the delay ends', () => {
    const w = makeCWorld();
    const o = w.make('fx.C.Wreck', 1, 300, 300);
    const requests: string[] = [];
    const madeAt: number[] = [];
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [o.id] });
    for (let t = 1; t <= 30; t++) {
      const events = w.world.step().events;
      for (const e of events) if (e.type === 'oclRequested') requests.push(e.ocl);
      for (const id of created(events, 'fx.C.Rider')) madeAt.push(t);
    }
    expect(requests).toEqual(['fx.C.OclGround', 'fx.C.OclLike']);
    expect(madeAt).toHaveLength(2);
    expect(madeAt[0]).toBe(1); // the initial phase, on the tick of the death
    expect(madeAt[1]).toBeGreaterThanOrEqual(9); // 300 ms is 9 ticks of delay before the final phase
    expect(madeAt[1]).toBeLessThanOrEqual(11);
  });
});

describe('hulks and inactive bodies (InactiveBody::estimateDamage)', () => {
  it('a unit with a gun does not choose a hulk (an inactive body: no health, so no damage can be done to it) as a target (GEN-C-D6)', () => {
    const w = makeCWorld();
    const gunner = w.make('fx.C.Rider', 1, 400, 400);
    const hulk = w.make('fx.C.Hulk', 2, 430, 400);
    const truck = w.make('fx.C.Truck', 2, 440, 400);
    expect(gunner.slots.weapons?.chooseFor({ kind: 'object', id: hulk.id })).toBeNull();
    expect(gunner.slots.weapons?.chooseFor({ kind: 'object', id: truck.id })).toBe('primary');
    const events: SimEvent[] = [];
    for (let i = 0; i < 90; i++) events.push(...w.world.step().events);
    const shotsAt = (id: number) => events.filter((e) => e.type === 'weaponFired' && e.source === gunner.id && e.target.kind === 'object' && e.target.id === id).length;
    expect(shotsAt(hulk.id)).toBe(0);
    expect(shotsAt(truck.id)).toBeGreaterThan(0); // it shoots the truck, so the hulk was passed over rather than the gunner idling
  });
});

/** A stand-in for a production exit module: `busy` doors are refused that many times first. */
function exitDouble(log: string[], busyFor: { n: number }): ComponentFactory {
  return {
    type: 'test.exit',
    phase: 'normal',
    status: 'ported',
    create(obj): Component {
      const slot: ExitSlot = {
        reserveDoor(t: TemplateDef) {
          log.push(`reserve ${t.id}`);
          if (busyFor.n > 0) {
            busyFor.n--;
            return null;
          }
          return 3;
        },
        exitObject(o: SimObject, door: number) {
          log.push(`exit ${o.template.id} via ${door}`);
          o.pos.x += 100;
        },
        setRally() {},
        rally: () => null,
        naturalRally: () => ({ x: 0, y: 0 }),
      };
      obj.slots.exit = slot;
      return { type: 'test.exit', key: 'door', writeHash: () => {} };
    },
  };
}

describe('spawn (one-shot SpawnBehavior)', () => {
  it('makes spawnNumber objects from the template list in turn, once the object is complete, and then stops (GEN-C-S1)', () => {
    const w = makeCWorld();
    const f = w.make('fx.C.Factory', 1, 300, 300);
    expect(w.world.objects().filter((o) => o.producer === f.id)).toHaveLength(0); // not at the call itself
    const events: SimEvent[] = [];
    for (let t = 0; t < 120; t++) events.push(...w.world.step().events);
    const kids = w.world.objects().filter((o) => o.producer === f.id);
    expect(kids.map((k) => k.template.id)).toEqual(['fx.C.Rider', 'fx.C.Veteran']);
    expect(kids.every((k) => k.owner === 1)).toBe(true);
    expect(created(events, 'fx.C.Rider').length + created(events, 'fx.C.Veteran').length).toBe(2);
  });

  it('waits for the construction to finish and spawns on the tick after completion (GEN-C-S2)', () => {
    const w = makeCWorld();
    const f = w.world.create('fx.C.Factory', 1, { x: 300, y: 300, z: 0 }, 0, { underConstruction: true });
    w.run(40);
    expect(w.world.objects().filter((o) => o.producer === f.id)).toHaveLength(0);
    w.world.completeConstruction(f, null);
    w.world.step();
    expect(w.world.objects().filter((o) => o.producer === f.id)).toHaveLength(2);
  });

  it('a neutral object never spawns', () => {
    const w = makeCWorld();
    const f = w.make('fx.C.Factory', 0, 300, 300);
    w.run(60);
    expect(w.world.objects().filter((o) => o.producer === f.id)).toHaveLength(0);
  });

  it('goes through the exit module: a busy door is retried every 15 ticks, and the exit module places the object (GEN-C-S3)', () => {
    const log: string[] = [];
    const busy = { n: 2 };
    const w = makeCWorld({ extraFactories: [exitDouble(log, busy)] });
    const f = w.make('fx.C.DoorFactory', 1, 300, 300);
    const when: number[] = [];
    for (let t = 1; t <= 70; t++) {
      w.world.step();
      if (log.length > (when.length === 0 ? 0 : log.length)) when.push(t);
    }
    expect(log.slice(0, 5)).toEqual([
      'reserve fx.C.Rider', // tick 1: busy
      'reserve fx.C.Rider', // tick 16: busy
      'reserve fx.C.Rider', // tick 31: free
      'exit fx.C.Rider via 3',
      'reserve fx.C.Rider', // the second object, same tick
    ]);
    const kids = w.world.objects().filter((o) => o.producer === f.id);
    expect(kids).toHaveLength(2);
    expect(kids.every((k) => k.pos.x === 400)).toBe(true); // the exit module moved them 100 along
  });

  it('spawnedRequireSpawner: the spawned object dies with its spawner; otherwise it lives on and forgets its producer (GEN-C-S4)', () => {
    const w = makeCWorld();
    const mother = w.make('fx.C.Mother', 1, 300, 300);
    const free = w.make('fx.C.Factory', 1, 600, 300);
    w.run(5);
    const child = w.world.objects().find((o) => o.producer === mother.id) as SimObject;
    const kids = w.world.objects().filter((o) => o.producer === free.id);
    expect(child).toBeDefined();
    expect(kids).toHaveLength(2);
    killWith(w, mother, 'normal');
    killWith(w, free, 'normal');
    expect(hasStatus(child.status, 'dying')).toBe(true);
    expect(child.producer).toBeNull();
    for (const k of kids) {
      expect(hasStatus(k.status, 'dying')).toBe(false);
      expect(k.producer).toBeNull();
    }
  });

  it('Milestone 6b: a spawn that is not one-shot keeps spawnNumber objects alive (the continuous mode, tests/drones/drones.test.ts)', () => {
    const rs = baseCRuleset();
    const factory = (rs.objects ?? []).find((o) => o.id === 'fx.C.Factory') as { components: { type: string; config: Record<string, unknown> }[] };
    const spawn = factory.components.find((c) => c.type === 'spawn') as { config: Record<string, unknown> };
    spawn.config = { ...spawn.config, oneShot: false };
    const w = makeCWorld({ ruleset: rs });
    const f = w.make('fx.C.Factory', 1, 300, 300);
    w.run(100);
    expect(w.world.objects().filter((o) => o.producer === f.id)).toHaveLength(spawn.config.spawnNumber as number);
  });
});
