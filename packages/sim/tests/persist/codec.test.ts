// Save/load stage 2: the state codec (src/persist/codec.ts) on its own, with a minimal environment (no world).
import { describe, expect, it } from 'vitest';
import { encodeGraph, patchGraph, PersistError } from '../../src/persist/codec';
import type { CodecEnv } from '../../src/persist/codec';
import { persistClasses, persistTransient, recipe, withState } from '../../src/persist/registry';

const env: CodecEnv = { token: () => undefined, deref: () => { throw new Error('no tokens'); } };
const roundTrip = <T extends object>(v: T, shell: object): object => {
  const g = encodeGraph(v, env);
  patchGraph(JSON.parse(JSON.stringify(g)), shell, env);
  return shell;
};

class Counter { n = 0; tags = new Set<string>(); bump(): void { this.n++; } }
class Cached { base = 1; cache = new Map<number, number>(); }
persistClasses(Counter, Cached);
persistTransient(Cached, ['cache'], (c) => { c.cache = new Map(); });
class Unregistered { x = 1; }

describe('the state codec', () => {
  it('keeps values the JSON cannot (NaN, infinities, -0, undefined), shared references and cycles', () => {
    const shared = { k: 1 };
    const v: Record<string, unknown> = { a: Number.NaN, b: Number.POSITIVE_INFINITY, c: -0, d: undefined, e: [shared, shared], m: new Map<unknown, unknown>([['x', shared]]), s: new Set([1, 2]), t: new Float64Array([1.5, -2]) };
    v.self = v;
    const out = roundTrip(v, {}) as Record<string, unknown>;
    expect(Number.isNaN(out.a)).toBe(true);
    expect(out.b).toBe(Number.POSITIVE_INFINITY);
    expect(Object.is(out.c, -0)).toBe(true);
    expect('d' in out && out.d === undefined).toBe(true);
    const e = out.e as object[];
    expect(e[0]).toBe(e[1]);
    expect((out.m as Map<string, object>).get('x')).toBe(e[0]);
    expect([...(out.s as Set<number>)]).toEqual([1, 2]);
    expect([...(out.t as Float64Array)]).toEqual([1.5, -2]);
    expect(out.self).toBe(out);
  });

  it('writes into the rebuilt objects (same identity), including a registered class instance, and drops fields the saved world did not have', () => {
    const saved = { c: new Counter(), list: [1, 2, 3] };
    saved.c.n = 7;
    saved.c.tags.add('a');
    const shellCounter = new Counter();
    const shellList = [9];
    const shell = { c: shellCounter, list: shellList, extra: 5 } as Record<string, unknown>;
    roundTrip(saved, shell);
    expect(shell.c).toBe(shellCounter);
    expect(shellCounter.n).toBe(7);
    expect([...shellCounter.tags]).toEqual(['a']);
    expect(shell.list).toBe(shellList);
    expect(shellList).toEqual([1, 2, 3]);
    expect('extra' in shell).toBe(false);
  });

  it('a closure record published with withState is written into the record the closures hold', () => {
    const make = (): { tick(): number } => {
      const st = { n: 0 };
      return withState({ tick: () => ++st.n }, st);
    };
    const a = make();
    a.tick(); a.tick(); a.tick();
    const b = make();
    roundTrip({ a }, { a: b });
    expect(b.tick()).toBe(4); // the closure's own record now holds 3
  });

  it('refuses what a load could not restore, naming the path: an unregistered class, a symbol, a WeakMap', () => {
    expect(() => encodeGraph({ deep: { u: new Unregistered() } }, env)).toThrow(/unregistered class Unregistered .*at root\.deep\.u/);
    expect(() => encodeGraph({ s: Symbol('x') }, env)).toThrow(PersistError);
    expect(() => encodeGraph({ w: new WeakMap() }, env)).toThrow(/WeakMap cannot be saved at root\.w/);
  });

  it('a function the rebuilt world lacks, or has with other code, refuses the load, naming the path', () => {
    const g = encodeGraph({ o: { run: () => 1 } }, env);
    expect(() => patchGraph(g, { o: {} }, env)).toThrow(/has a function here that the rebuilt world does not at root\.o\.run/);
    expect(() => patchGraph(g, { o: { run: () => 2 } }, env)).toThrow(/function here .*at root\.o\.run/); // other code is no match: the object is made new and has none
    expect(() => patchGraph(g, { o: { run: () => 1 } }, env)).not.toThrow();
  });

  it('an object a recipe made while the game ran is made again from its arguments, then its state written in', () => {
    const counterOf = recipe('test.counter', (start: number) => {
      const st = { n: start };
      return withState({ next: () => ++st.n }, st);
    });
    const c = counterOf(10);
    c.next(); c.next();
    const shell: Record<string, unknown> = { slot: null };
    roundTrip({ slot: c }, shell);
    const back = shell.slot as { next(): number };
    expect(back).not.toBe(c);
    expect(back.next()).toBe(13);
  });

  it('a transient cache is neither saved nor kept from the rebuilt object: it is emptied', () => {
    const saved = new Cached();
    saved.base = 4;
    saved.cache.set(1, 99);
    const g = encodeGraph({ c: saved }, env);
    expect(JSON.stringify(g)).not.toContain('cache');
    const shell = new Cached();
    shell.cache.set(2, 7);
    patchGraph(g, { c: shell }, env);
    expect(shell.base).toBe(4);
    expect(shell.cache.size).toBe(0);
  });
});
