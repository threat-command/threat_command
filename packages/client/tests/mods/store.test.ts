// The stores: `LayeredModStore` over in-memory fakes of the dev and browser stores, the dev store's browser client over a fake fetch, and the revision rule of the
// IndexedDB store. The IndexedDB adapter itself is exercised in browser QA (this repo has no fake IndexedDB, and none is added).
import { describe, expect, it } from 'vitest';
import { DevModStore, IdbModStore, LayeredModStore, checkRev, emptyModState, serializeModState } from '../../src/mods';
import type { ModCache, ModState, ModStore, SaveResult } from '../../src/mods';
import { NOW, blank, stateWith } from './helpers';

/** An in-memory store with the revision rule every real store has. */
class MemoryStore implements ModCache {
  readonly kind: 'dev' | 'browser';
  data = new Map<string, ModState>();
  calls: string[] = [];
  up = true;
  putFails = false;
  constructor(kind: 'dev' | 'browser', private readonly isAvailable = true) { this.kind = kind; }
  async available(): Promise<boolean> { this.calls.push('available'); return this.isAvailable; }
  async load(game: string): Promise<ModState | null> {
    this.calls.push('load');
    if (!this.up) throw new Error('connection refused');
    return this.data.get(game) ?? null;
  }
  async save(state: ModState, expectedRev: number): Promise<SaveResult> {
    this.calls.push('save');
    if (!this.up) return { ok: false, reason: 'unavailable', message: 'connection refused' };
    const current = this.data.get(state.game) ?? null;
    if (!checkRev(current, expectedRev)) return { ok: false, reason: 'conflict', current };
    const next = { ...state, rev: expectedRev + 1 };
    this.data.set(state.game, next);
    return { ok: true, state: next, via: this.kind === 'dev' ? 'dev' : 'browser' };
  }
  async put(state: ModState): Promise<void> {
    this.calls.push('put');
    if (this.putFails) throw new Error('quota');
    this.data.set(state.game, state);
  }
}

const profile = () => stateWith(blank('u2050-rules', 'cheap'), '2050');

describe('mods.store: LayeredModStore', () => {
  it('without a dev store it is the browser store: loads and saves go there and the dev store sees only the availability probe', async () => {
    const dev = new MemoryStore('dev', false);
    const cache = new MemoryStore('browser');
    const store = new LayeredModStore(dev, cache);
    expect(await store.available()).toBe(true);
    expect(await store.load('2050')).toBeNull();
    const saved = await store.save(profile(), 0);
    expect(saved).toMatchObject({ ok: true, via: 'browser' });
    expect(cache.data.get('2050')?.rev).toBe(1);
    expect(dev.calls).toEqual(['available']);
    expect((await store.load('2050'))?.rev).toBe(1);
  });

  it('with a dev store a save goes to it and is mirrored into the browser store at the same revision', async () => {
    const dev = new MemoryStore('dev');
    const cache = new MemoryStore('browser');
    const store = new LayeredModStore(dev, cache);
    const r = await store.save(profile(), 0);
    expect(r).toMatchObject({ ok: true, via: 'dev' });
    expect([dev.data.get('2050')?.rev, cache.data.get('2050')?.rev]).toEqual([1, 1]);
    expect(cache.calls).toEqual(['put']);
    const r2 = await store.save({ ...profile(), favorites: ['u2050.Bison'] }, 1);
    expect(r2.ok && r2.state.rev).toBe(2);
    expect(cache.data.get('2050')?.favorites).toEqual(['u2050.Bison']);
  });

  it('a load from the dev store refreshes the browser copy; the dev store is the truth when it has nothing', async () => {
    const dev = new MemoryStore('dev');
    const cache = new MemoryStore('browser');
    cache.data.set('2050', { ...profile(), rev: 9 });
    const store = new LayeredModStore(dev, cache);
    expect(await store.load('2050')).toBeNull(); // nothing on the service: the stale browser copy is not resurrected
    dev.data.set('2050', { ...profile(), rev: 4 });
    expect((await store.load('2050'))?.rev).toBe(4);
    expect(cache.data.get('2050')?.rev).toBe(4);
  });

  it('when the service goes away mid-session the game still reads the last copy this browser saw, and a save fails visibly instead of going to the browser', async () => {
    const dev = new MemoryStore('dev');
    const cache = new MemoryStore('browser');
    const store = new LayeredModStore(dev, cache);
    await store.save(profile(), 0);
    dev.up = false;
    expect((await store.load('2050'))?.rev).toBe(1);
    const r = await store.save({ ...profile(), favorites: ['x'] }, 1);
    expect(r).toEqual({ ok: false, reason: 'unavailable', message: 'connection refused' });
    expect(cache.data.get('2050')?.favorites).toEqual([]);
    dev.up = true;
    expect((await store.save({ ...profile(), favorites: ['x'] }, 1)).ok).toBe(true);
  });

  it('a conflict from the dev store is passed on and the browser copy is not touched; a failing mirror does not fail the save', async () => {
    const dev = new MemoryStore('dev');
    const cache = new MemoryStore('browser');
    const store = new LayeredModStore(dev, cache);
    dev.data.set('2050', { ...profile(), rev: 3 });
    const r = await store.save(profile(), 0);
    expect(r).toMatchObject({ ok: false, reason: 'conflict' });
    expect(cache.data.size).toBe(0);
    cache.putFails = true;
    expect((await store.save(profile(), 3)).ok).toBe(true);
  });

  it('probes the dev store once', async () => {
    const dev = new MemoryStore('dev');
    const store = new LayeredModStore(dev, new MemoryStore('browser'));
    await store.save(profile(), 0);
    await store.load('2050');
    await store.available();
    expect(dev.calls.filter((c) => c === 'available')).toHaveLength(1);
  });

  it('neither store: not available', async () => {
    const cache = new MemoryStore('browser', false);
    expect(await new LayeredModStore(new MemoryStore('dev', false), cache).available()).toBe(false);
  });
});

describe('mods.store: the revision rule and the IndexedDB adapter without IndexedDB', () => {
  it('a save expects the revision it loaded; nothing stored is revision 0', () => {
    expect([checkRev(null, 0), checkRev(null, 1), checkRev({ ...profile(), rev: 3 }, 3), checkRev({ ...profile(), rev: 3 }, 2)]).toEqual([true, false, true, false]);
  });

  it('with no IndexedDB the adapter is unavailable, saves report unavailable with the reason, and loads throw', async () => {
    const store = new IdbModStore(undefined);
    expect(await store.available()).toBe(false);
    const r = await store.save(profile(), 0);
    expect(r).toEqual({ ok: false, reason: 'unavailable', message: 'mods cannot be saved in this browser: this browser has no IndexedDB' });
    await expect(store.load('2050')).rejects.toThrow('this browser has no IndexedDB');
  });
});

describe('mods.devModStore: the client of /__gen/mods/', () => {
  type Call = { url: string; method: string; headers: Record<string, string>; body: string | undefined };
  function fake(reply: (c: Call) => { status: number; body?: string } | Error) {
    const calls: Call[] = [];
    const store = new DevModStore(async (url, init) => {
      const c: Call = { url, method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body };
      calls.push(c);
      const r = reply(c);
      if (r instanceof Error) throw r;
      return { status: r.status, ok: r.status >= 200 && r.status < 300, text: async () => r.body ?? '' };
    });
    return { store, calls };
  }

  it('available() needs {"mods": true} from the status route', async () => {
    expect(await fake(() => ({ status: 200, body: '{"overlays":true,"mods":true}' })).store.available()).toBe(true);
    expect(await fake(() => ({ status: 200, body: '{"overlays":true}' })).store.available()).toBe(false);
    expect(await fake(() => ({ status: 404 })).store.available()).toBe(false);
    expect(await fake(() => new Error('refused')).store.available()).toBe(false);
  });

  it('save PUTs the state as revision expected+1, with the write header and If-Match', async () => {
    const { store, calls } = fake(() => ({ status: 200, body: '{"saved":"2050.json","rev":6}' }));
    const r = await store.save(profile(), 5);
    expect(r.ok && r.state.rev).toBe(6);
    expect(calls).toHaveLength(1);
    expect([calls[0]!.method, calls[0]!.url, calls[0]!.headers['X-Gen-Overlay-Write'], calls[0]!.headers['If-Match']]).toEqual(['PUT', '/__gen/mods/2050.json', '1', '5']);
    expect(calls[0]!.body).toBe(serializeModState({ ...profile(), rev: 6 }));
  });

  it('a 409 carries the stored state as the conflict; a 400 is refused with the server\'s words; a thrown fetch is unavailable', async () => {
    const stored = { ...profile(), rev: 8, updatedAt: NOW };
    const conflict = await fake(() => ({ status: 409, body: serializeModState(stored) })).store.save(profile(), 5);
    expect(conflict).toMatchObject({ ok: false, reason: 'conflict', current: { rev: 8 } });
    expect(await fake(() => ({ status: 409, body: '' })).store.save(profile(), 5)).toEqual({ ok: false, reason: 'conflict', current: null });
    expect(await fake(() => ({ status: 400, body: 'active: bad' })).store.save(profile(), 5)).toEqual({ ok: false, reason: 'refused', message: 'active: bad' });
    expect(await fake(() => new Error('refused')).store.save(profile(), 5)).toEqual({ ok: false, reason: 'unavailable', message: 'refused' });
  });

  it('load: 404 is nothing saved, a good file is the state, a bad file throws', async () => {
    expect(await fake(() => ({ status: 404 })).store.load('2050')).toBeNull();
    const state = { ...profile(), rev: 2 };
    expect((await fake(() => ({ status: 200, body: serializeModState(state) })).store.load('2050'))?.rev).toBe(2);
    await expect(fake(() => ({ status: 200, body: '{"schema":"x"}' })).store.load('2050')).rejects.toThrow(/cannot be read/);
    await expect(fake(() => ({ status: 500 })).store.load('2050')).rejects.toThrow('the mod store answered 500');
    expect(emptyModState('2050').rev).toBe(0);
  });
});

// keep the interface honest: a fake is a ModStore
const _check: ModStore = new MemoryStore('dev');
void _check;
