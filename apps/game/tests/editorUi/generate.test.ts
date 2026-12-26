// The generate screen (MK-9): the settings it hands `newMap`, Wild mode, seeds, and the live preview runner that generates once per burst of changes and always ends on the latest.
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { defaultForm, formFrom, generateError, parseSeed, PreviewRunner, randomSeed, settingsOf, symmetryChoices } from '../../src/editor/ui/generate';
import type { Timers } from '../../src/editor/ui/generate';

describe('generate settings', () => {
  const f = defaultForm(42, 'generic.temperate');

  it('the defaults make a valid gen.mapgen/1 request', () => {
    expect(settingsOf(f)).toEqual({
      schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 42, players: 2, size: 'M', biome: 'generic.temperate', symmetry: 'auto',
      relief: 50, plateaus: 1, cliffs: 40, water: 'mixed', waterAmount: 30, roads: 'some', resources: 'standard', expansions: 2, tech: 'none', density: 50, lanes: 3, layout: 'auto',
    });
  });

  it('Wild mode is the opt-in asymmetric layout; a mirror that does not suit the player count falls back to auto', () => {
    expect(settingsOf({ ...f, wild: true, symmetry: 'mirror-x' }).symmetry).toBe('none');
    expect(settingsOf({ ...f, players: 2, symmetry: 'mirror-x' }).symmetry).toBe('mirror-x');
    expect(settingsOf({ ...f, players: 4, symmetry: 'mirror-x' }).symmetry).toBe('auto');
    expect(settingsOf({ ...f, players: 4, symmetry: 'mirror-xy' }).symmetry).toBe('mirror-xy');
    expect(symmetryChoices(3).map((c) => c.id)).toEqual(['auto', 'rotate']);
    expect(symmetryChoices(2).map((c) => c.id)).toContain('mirror-diag');
  });

  it('keeps every number inside the generator\'s ranges', () => {
    const s = settingsOf({ ...f, players: 11, seed: -5, density: 140, expansions: 9, lanes: 1, plateaus: 7 });
    expect([s.players, s.seed, s.density, s.expansions, s.lanes, s.plateaus]).toEqual([8, 0, 100, 4, 2, 3]);
    expect(settingsOf({ ...f, players: 1 }).players).toBe(2);
  });

  it('opens on the settings a map was generated with', () => {
    const made: MapGenSettingsV0 = { ...settingsOf({ ...f, players: 4, size: 'L', water: 'river', roads: 'some', seed: 9001 }), symmetry: 'mirror-xy' };
    expect(settingsOf(formFrom(made, f))).toEqual(made);
    expect(formFrom({ ...made, symmetry: 'none' }, f).wild).toBe(true);
    expect(formFrom(null, f)).toBe(f);
  });

  it('a seed is a whole number up to 2^32 - 1; spaces and separators are allowed', () => {
    expect(parseSeed(' 184467 ')).toBe(184467);
    expect(parseSeed('1,234')).toBe(1234);
    expect(parseSeed('4294967295')).toBe(4294967295);
    expect(parseSeed('4294967296')).toBeNull();
    expect(parseSeed('-3')).toBeNull();
    expect(parseSeed('abc')).toBeNull();
    expect(randomSeed(() => -1)).toBe(4294967295);
  });

  it('the generator\'s refusals are said plainly with what to do', () => {
    // every player count and layout family is made now: a refusal is the generator's own words
    expect(generateError('Error: layout fronts needs an even number of players: two sides face each other (got 3)')).toBe('The generator could not make this map: layout fronts needs an even number of players: two sides face each other (got 3)');
    expect(generateError('gen.mapgen/1 v0 supports symmetry "auto" and "rotate" (got "none")')).toMatch(/^This build's generator only makes turned layouts/);
    expect(generateError('kaboom')).toBe('The generator could not make this map: kaboom');
  });
});

/** Timers the test moves by hand. */
function fakeTimers(): Timers & { advance(ms: number): Promise<void> } {
  let t = 0;
  let id = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    set: (fn, ms) => { id++; due.set(id, { at: t + ms, fn }); return id; },
    clear: (h) => { due.delete(h as number); },
    now: () => t,
    async advance(ms: number) {
      t += ms;
      for (const [k, d] of [...due]) if (d.at <= t) { due.delete(k); d.fn(); }
      await new Promise((r) => setTimeout(r, 0));
    },
  };
}

/** A generator the test finishes by hand. */
function fakeGenerator() {
  const calls: { s: MapGenSettingsV0; done: (err?: Error) => void }[] = [];
  const gen = (s: MapGenSettingsV0) => new Promise<void>((resolve, reject) => { calls.push({ s, done: (e) => (e === undefined ? resolve() : reject(e)) }); });
  return { calls, gen };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('the live preview runner', () => {
  const s = (seed: number): MapGenSettingsV0 => ({ schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed });

  it('turns a burst of changes into one generation, with the last settings', async () => {
    const tm = fakeTimers();
    const g = fakeGenerator();
    const r = new PreviewRunner(g.gen, 300, tm);
    r.request(s(1)); await tm.advance(100);
    r.request(s(2)); await tm.advance(100);
    r.request(s(3));
    expect(r.state).toBe('waiting');
    await tm.advance(299);
    expect(g.calls).toHaveLength(0);
    await tm.advance(1);
    expect(g.calls.map((c) => c.s.seed)).toEqual([3]);
    expect(r.state).toBe('generating');
    g.calls[0]!.done();
    await settle();
    expect(r.state).toBe('done');
    expect(r.shown?.seed).toBe(3);
  });

  it('never runs two at once: a change made during a generation runs after it, with the newest settings', async () => {
    const tm = fakeTimers();
    const g = fakeGenerator();
    const r = new PreviewRunner(g.gen, 300, tm);
    r.request(s(1)); await tm.advance(300);
    expect(g.calls).toHaveLength(1);
    r.request(s(2)); r.request(s(3)); await tm.advance(300);
    expect(g.calls).toHaveLength(1);
    g.calls[0]!.done();
    await settle(); await settle();
    expect(g.calls.map((c) => c.s.seed)).toEqual([1, 3]);
    g.calls[1]!.done();
    await settle();
    expect(r.shown?.seed).toBe(3);
    expect(r.state).toBe('done');
  });

  it('a refused generation says why and keeps the last good map as shown', async () => {
    const tm = fakeTimers();
    const g = fakeGenerator();
    const r = new PreviewRunner(g.gen, 300, tm);
    r.request(s(1)); await tm.advance(300); g.calls[0]!.done(); await settle();
    r.request(s(2)); await tm.advance(300); g.calls[1]!.done(new Error('builds 2-player maps')); await settle();
    expect(r.state).toBe('failed');
    expect(r.error).toBe('builds 2-player maps');
    expect(r.shown?.seed).toBe(1);
  });

  it('flush runs a waiting change at once and resolves when the view shows it', async () => {
    const tm = fakeTimers();
    const g = fakeGenerator();
    const r = new PreviewRunner(g.gen, 300, tm);
    r.request(s(7));
    const f = r.flush();
    await settle();
    expect(g.calls.map((c) => c.s.seed)).toEqual([7]);
    g.calls[0]!.done();
    await f;
    expect(r.shown?.seed).toBe(7);
  });
});
