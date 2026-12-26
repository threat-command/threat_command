import { describe, expect, it } from 'vitest';
import type { Command, World } from '../../src';
import { aiRecorderFactory, counterFactory, makeWorld, spec, wanderFactory } from '../fixtures/core';

const TEMPLATES = [{ id: 't.walker', components: [spec('test.wander'), spec('test.ai')] }];

function run(seed: number, commands: ReadonlyMap<number, Command[]>, ticks = 120, tweak?: (w: World, tick: number) => void): number[] {
  const w = makeWorld({ seed, debugCommands: true, factories: [wanderFactory(), aiRecorderFactory([])], templates: TEMPLATES });
  for (let i = 0; i < 5; i++) w.create('t.walker', 1 + (i % 2), { x: 10 * i, y: 5, z: 0 }, i * 0.5);
  const hashes: number[] = [];
  for (let t = 1; t <= ticks; t++) {
    for (const c of commands.get(t - 1) ?? []) w.enqueue(c);
    tweak?.(w, t);
    hashes.push(w.step({ hash: true }).hash ?? -1);
  }
  return hashes;
}

const COMMANDS = new Map<number, Command[]>([
  [0, [{ type: 'move', player: 1, objects: [1, 3, 5], to: { x: 100, y: 100 } }]],
  [40, [{ type: 'debug.spawn', player: 1, template: 't.walker', owner: 2, pos: { x: 1, y: 2, z: 0 }, yaw: 0 }]],
  [70, [{ type: 'debug.kill', player: 1, objects: [2] }]],
]);

describe('determinism', () => {
  it('two worlds with the same seed and commands have identical state hashes every tick', () => {
    const a = run(7, COMMANDS);
    const b = run(7, COMMANDS);
    expect(a).toHaveLength(120);
    expect(new Set(a).size).toBeGreaterThan(100); // the state really changes tick to tick
    expect(b).toEqual(a);
  });

  it('a different seed gives a different history', () => {
    const a = run(7, COMMANDS);
    const b = run(8, COMMANDS);
    expect(b[0]).not.toBe(a[0]);
    expect(b[119]).not.toBe(a[119]);
  });

  it('a different command log gives a different history', () => {
    const a = run(7, COMMANDS);
    const none = run(7, new Map());
    expect(none).not.toEqual(a);
  });

  it('the RNG state alone changes the hash (mutation 3: RNG state omitted from the hash)', () => {
    const w1 = makeWorld({ seed: 3 });
    const w2 = makeWorld({ seed: 3 });
    expect(w1.hash()).toBe(w2.hash());
    w2.rng.next32(); // nothing else differs
    expect(w2.hash()).not.toBe(w1.hash());
  });

  it('component state alone changes the hash', () => {
    const mk = (start: number) => {
      const w = makeWorld({ factories: [counterFactory()], templates: [{ id: 't', components: [{ type: 'test.counter', key: 'c', config: { start } }] }] });
      w.create('t', 1, { x: 0, y: 0, z: 0 }, 0);
      return w;
    };
    expect(mk(0).hash()).toBe(mk(0).hash());
    expect(mk(5).hash()).not.toBe(mk(0).hash()); // everything the world itself hashes is equal
  });

  it('hash() is a pure read, and step only computes it on request', () => {
    const w = makeWorld({ factories: [wanderFactory()], templates: [{ id: 't', components: [spec('test.wander')] }] });
    w.create('t', 1, { x: 0, y: 0, z: 0 }, 0);
    expect(w.step().hash).toBeNull();
    expect(w.hash()).toBe(w.hash());
    expect(w.step({ hash: true }).hash).not.toBeNull();
  });
});
