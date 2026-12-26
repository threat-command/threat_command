import { describe, expect, it } from 'vitest';
import { SLEEP_FOREVER, hasCondition, hasStatus } from '../../src';
import type { Command, DamageInfo, SimEvent } from '../../src';
import { aiRecorderFactory, makeWorld, newProbe, probeFactory, spec } from '../fixtures/core';

const P = { x: 0, y: 0, z: 0 };
const DMG: DamageInfo = { source: null, sourcePlayer: null, damageType: 'normal', deathType: 'normal', amount: 1, weapon: null };

function ofType<T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] {
  return events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
}

describe('ids and lifecycle', () => {
  it('assigns ids from 1 upward and never reuses one after destruction', () => {
    const w = makeWorld({ templates: [{ id: 't.a', components: [] }] });
    const a = w.create('t.a', 1, P, 0);
    const b = w.create('t.a', 1, P, 0);
    expect([a.id, b.id]).toEqual([1, 2]);
    w.destroy(a.id);
    w.step();
    expect(w.get(a.id)).toBeUndefined();
    expect(w.create('t.a', 1, P, 0).id).toBe(3);
    expect(w.objects().map((o) => o.id)).toEqual([2, 3]);
  });

  it('removes a destroyed object at the end of the tick, not before, and reports it once', () => {
    const w = makeWorld({ templates: [{ id: 't.a', components: [] }] });
    const a = w.create('t.a', 1, P, 0);
    w.step(); // flushes the creation event
    w.destroy(a.id);
    w.destroy(a.id); // idempotent
    expect(w.get(a.id)).toBeDefined();
    expect(hasStatus(a.status, 'destroyed')).toBe(true);
    const r = w.step();
    expect(ofType(r.events, 'objectDestroyed')).toEqual([{ type: 'objectDestroyed', tick: 2, id: a.id }]);
    expect(w.get(a.id)).toBeUndefined();
    expect(w.step().events).toEqual([]);
  });

  it('returns setup events with the first step, then clears them', () => {
    const w = makeWorld({ templates: [{ id: 't.a', components: [] }] });
    w.create('t.a', 2, P, 0);
    const first = w.step();
    expect(ofType(first.events, 'objectCreated')).toEqual([{ type: 'objectCreated', tick: 0, id: 1, template: 't.a', owner: 2 }]);
    expect(w.step().events).toEqual([]);
  });

  it('throws on an unknown template or owner', () => {
    const w = makeWorld({ templates: [{ id: 't.a', components: [] }] });
    expect(() => w.create('t.none', 1, P, 0)).toThrow(/unknown template/);
    expect(() => w.create('t.a', 9, P, 0)).toThrow(/unknown owner/);
  });

  it('always has the neutral player 0 and rejects gaps in player indexes', () => {
    expect(makeWorld().players.map((p) => p.index)).toEqual([0, 1, 2]);
    expect(() => makeWorld({ players: [{ index: 2, faction: 'x', color: 0 }] })).toThrow(/contiguous/);
  });

  it('reports each unported component type once per game, never fatally', () => {
    const w = makeWorld({ templates: [{ id: 't.a', components: [spec('mystery.module')] }] });
    w.create('t.a', 1, P, 0);
    w.create('t.a', 1, P, 0);
    const events = ofType(w.step().events, 'unportedComponent');
    expect(events).toEqual([{ type: 'unportedComponent', tick: 0, componentType: 'mystery.module', template: 't.a' }]);
    expect(w.objects()[0]?.components).toHaveLength(0);
  });

  it('exposes subsystems only when provided', () => {
    const w = makeWorld();
    expect(() => w.step()).not.toThrow();
    expect(() => w.services.pathfinder).toThrow(/not available/);
  });
});

describe('scheduler order (plan 5.3 step 2)', () => {
  it('runs due updates by phase, then object id, then module index', () => {
    const probe = newProbe();
    const factories = [
      probeFactory('c.physics', 'physics', probe),
      probeFactory('c.normal', 'normal', probe),
      probeFactory('c.final', 'final', probe),
      probeFactory('c.initial', 'initial', probe),
    ];
    const w = makeWorld({
      factories,
      templates: [
        { id: 't.one', components: [spec('c.final'), spec('c.normal'), spec('c.initial')] },
        { id: 't.two', components: [spec('c.physics'), spec('c.normal')] },
      ],
    });
    w.create('t.one', 1, P, 0); // id 1
    w.create('t.two', 1, P, 0); // id 2
    w.step();
    expect(probe.calls).toEqual([
      'initial:1:c.initial@1',
      'physics:2:c.physics@1',
      'normal:1:c.normal@1',
      'normal:2:c.normal@1',
      'final:1:c.final@1',
    ]);
  });

  it('keeps id order after create and destroy churn', () => {
    const probe = newProbe();
    const w = makeWorld({ factories: [probeFactory('c.normal', 'normal', probe)], templates: [{ id: 't', components: [spec('c.normal')] }] });
    const [a, b] = [w.create('t', 1, P, 0), w.create('t', 1, P, 0)];
    w.create('t', 1, P, 0);
    w.step();
    w.destroy((b ?? a).id);
    w.step();
    w.create('t', 1, P, 0);
    probe.calls.length = 0;
    w.step();
    expect(probe.calls).toEqual(['normal:1:c.normal@3', 'normal:3:c.normal@3', 'normal:4:c.normal@3']);
  });

  it('honours sleep, SLEEP_FOREVER and wake', () => {
    const probe = newProbe();
    probe.sleeps.set('c.slow', 3);
    probe.sleeps.set('c.never', SLEEP_FOREVER);
    const w = makeWorld({
      factories: [probeFactory('c.slow', 'normal', probe), probeFactory('c.never', 'normal', probe)],
      templates: [{ id: 't', components: [spec('c.slow'), spec('c.never')] }],
    });
    const obj = w.create('t', 1, P, 0);
    for (let i = 0; i < 8; i++) w.step();
    expect(probe.calls.filter((c) => c.includes('c.slow'))).toEqual(['normal:1:c.slow@1', 'normal:1:c.slow@4', 'normal:1:c.slow@7']);
    expect(probe.calls.filter((c) => c.includes('c.never'))).toEqual(['normal:1:c.never@1']);
    w.wake(obj, obj.components[1] as NonNullable<(typeof obj.components)[number]>);
    w.step();
    expect(probe.calls.filter((c) => c.includes('c.never'))).toEqual(['normal:1:c.never@1', 'normal:1:c.never@9']);
  });

  it('rejects an invalid sleep value', () => {
    const probe = newProbe();
    probe.sleeps.set('c.bad', 0);
    const w = makeWorld({ factories: [probeFactory('c.bad', 'normal', probe)], templates: [{ id: 't', components: [spec('c.bad')] }] });
    w.create('t', 1, P, 0);
    expect(() => w.step()).toThrow(/invalid sleep/);
  });

  it('does not update an object created during the tick until the next tick', () => {
    const probe = newProbe();
    const spawner = {
      type: 'c.spawner',
      phase: 'normal' as const,
      status: 'ported' as const,
      create: () => ({
        type: 'c.spawner',
        key: 'k',
        update: (ctx: { world: ReturnType<typeof makeWorld> }) => {
          if (ctx.world.objects().length < 2) ctx.world.create('t.child', 1, P, 0);
          return 1;
        },
        writeHash: () => {},
      }),
    };
    const w = makeWorld({
      factories: [spawner, probeFactory('c.normal', 'normal', probe)],
      templates: [
        { id: 't.parent', components: [spec('c.spawner')] },
        { id: 't.child', components: [spec('c.normal')] },
      ],
    });
    w.create('t.parent', 1, P, 0);
    w.step();
    expect(probe.calls).toEqual([]);
    w.step();
    expect(probe.calls).toEqual(['normal:2:c.normal@2']);
  });

  it('skips the updates of an object destroyed earlier in the same tick', () => {
    const probe = newProbe();
    const killer = {
      type: 'c.killer',
      phase: 'initial' as const,
      status: 'ported' as const,
      create: () => ({
        type: 'c.killer',
        key: 'k',
        update: (ctx: { world: ReturnType<typeof makeWorld> }) => (ctx.world.destroy(2), 1),
        writeHash: () => {},
      }),
    };
    const w = makeWorld({
      factories: [killer, probeFactory('c.normal', 'normal', probe)],
      templates: [{ id: 't.k', components: [spec('c.killer')] }, { id: 't.v', components: [spec('c.normal')] }],
    });
    w.create('t.k', 1, P, 0);
    w.create('t.v', 1, P, 0);
    w.step();
    expect(probe.calls).toEqual([]);
    expect(w.get(2)).toBeUndefined();
  });
});

describe('commands (plan 5.4)', () => {
  function setup() {
    const calls: string[] = [];
    const w = makeWorld({
      factories: [aiRecorderFactory(calls)],
      templates: [{ id: 't', components: [spec('test.ai')] }],
    });
    w.create('t', 1, P, 0); // 1, player 1
    w.create('t', 1, P, 0); // 2, player 1
    w.create('t', 2, P, 0); // 3, player 2
    w.step(); // flush creation
    return { w, calls };
  }

  it('applies commands on the next tick, in arrival order, through the AI slot', () => {
    const { w, calls } = setup();
    w.enqueue({ type: 'move', player: 1, objects: [1, 2], to: { x: 10, y: 20 } });
    w.enqueue({ type: 'stop', player: 1, objects: [2] });
    expect(calls).toEqual([]);
    const r = w.step();
    expect(r.tick).toBe(2);
    expect(calls).toEqual(['1:move 10,20', '2:move 10,20', '2:stop']);
    w.step();
    expect(calls).toHaveLength(3); // not re-applied
    expect(w.commandLog()).toEqual([
      { tick: 2, command: { type: 'move', player: 1, objects: [1, 2], to: { x: 10, y: 20 } }, source: 'player' },
      { tick: 2, command: { type: 'stop', player: 1, objects: [2] }, source: 'player' },
    ]);
  });

  it('drops objects the player does not own or that do not exist, and emits commandRejected', () => {
    const { w, calls } = setup();
    w.enqueue({ type: 'attackObject', player: 1, objects: [1, 3, 99], target: 3 });
    const r = w.step();
    expect(calls).toEqual(['1:attackObject 3']);
    expect(ofType(r.events, 'commandRejected')).toEqual([
      { type: 'commandRejected', tick: 2, player: 1, commandType: 'attackObject', objects: [99], reason: 'unknownObject' },
      { type: 'commandRejected', tick: 2, player: 1, commandType: 'attackObject', objects: [3], reason: 'notOwner' },
    ]);
  });

  it('rejects debug commands unless enabled, and an unknown player', () => {
    const { w, calls } = setup();
    const spawn: Command = { type: 'debug.spawn', player: 1, template: 't', owner: 1, pos: P, yaw: 0 };
    w.enqueue(spawn);
    w.enqueue({ type: 'stop', player: 7, objects: [1] });
    const r = w.step();
    expect(calls).toEqual([]);
    expect(w.objects()).toHaveLength(3);
    expect(ofType(r.events, 'commandRejected').map((e) => e.reason)).toEqual(['debugDisabled', 'unknownPlayer']);
  });

  it('runs debug commands when enabled, without an ownership check', () => {
    const calls: string[] = [];
    const w = makeWorld({ debugCommands: true, factories: [aiRecorderFactory(calls)], templates: [{ id: 't', components: [spec('test.ai')] }] });
    w.create('t', 2, P, 0);
    w.enqueue({ type: 'debug.spawn', player: 1, template: 't', owner: 1, pos: { x: 5, y: 6, z: 7 }, yaw: 1 });
    w.enqueue({ type: 'debug.kill', player: 1, objects: [1] });
    const r = w.step();
    expect(w.objects().map((o) => o.id)).toEqual([1, 2]);
    expect(w.get(2)?.pos).toEqual({ x: 5, y: 6, z: 7 });
    expect(hasStatus(w.get(1)?.status ?? new Uint32Array(2), 'dying')).toBe(true);
    expect(ofType(r.events, 'objectDied')).toHaveLength(1);
  });

  it('reports an unhandled command type instead of dropping it silently', () => {
    const calls: string[] = [];
    const w = makeWorld({ debugCommands: true, factories: [aiRecorderFactory(calls)], templates: [{ id: 't', components: [spec('test.ai')] }] });
    w.create('t', 1, P, 0);
    w.enqueue({ type: 'train', player: 1, objects: [1], template: 'u', count: 1 }); // M5 command types have no handler until their work package registers one
    expect(ofType(w.step().events, 'commandRejected').map((e) => e.reason)).toEqual(['noHandler']);
  });

  it('lets a package replace a handler', () => {
    const { w, calls } = setup();
    w.registerCommandHandler('move', (_w, c) => void calls.push(`group ${c.type === 'move' ? c.objects.join('+') : ''}`));
    w.enqueue({ type: 'move', player: 1, objects: [1, 2], to: { x: 1, y: 1 } });
    w.step();
    expect(calls).toEqual(['group 1+2']);
  });
});

describe('death (plan 5.7)', () => {
  it('runs onDie on every component in module order, once, and sets dying', () => {
    const probe = newProbe();
    const w = makeWorld({
      factories: [probeFactory('c.a', 'normal', probe), probeFactory('c.b', 'normal', probe)],
      templates: [{ id: 't', components: [spec('c.b'), spec('c.a')] }],
    });
    const obj = w.create('t', 2, P, 0);
    const killer = w.create('t', 1, P, 0);
    w.step();
    w.kill(obj.id, { damage: { ...DMG, deathType: 'exploded' }, killer: killer.id });
    w.kill(obj.id, { damage: DMG, killer: null }); // idempotent
    expect(probe.deaths).toEqual(['c.b:1:exploded', 'c.a:1:exploded']);
    expect(hasStatus(obj.status, 'dying')).toBe(true);
    expect(hasCondition(obj.conditions, 'dying')).toBe(true);
    expect(w.players[1]?.kills).toBe(1);
    expect(w.players[2]?.losses).toBe(1);
    expect(ofType(w.step().events, 'objectDied')).toEqual([{ type: 'objectDied', tick: 1, victim: 1, killer: 2, deathType: 'exploded' }]);
  });
});
