// gen.content-index/0: the validator the game runs on every index it reads, and the diff between two releases (docs/formats/content-index.md).
import { describe, expect, it } from 'vitest';
import { compareEngineVersion, diffIndexes, filesOfGroup, splitRef, validateContentIndex } from '../src/contentIndex';
import type { ContentIndexV0 } from '../src/contentIndex';

const H = (c: string): string => c.repeat(64);
function index(over: Partial<ContentIndexV0> = {}): ContentIndexV0 {
  return {
    schema: 'gen.content-index/0', game: '2050', version: '2026.10.21-1', engine: '0.1',
    packs: { p: { 'pack.json': { hash: H('a'), size: 10 }, 'models/m.glb': { hash: H('b'), size: 100, group: 'unit:u' }, 'textures/t.ktx2': { hash: H('c'), size: 1000, group: 'unit:u' } } },
    groups: { core: { kind: 'core', bytes: 10, files: ['p:pack.json'] }, 'unit:u': { kind: 'unit', bytes: 1100, files: ['p:models/m.glb', 'p:textures/t.ktx2'], lod: 'game' } },
    units: { u: { pack: 'p', group: 'unit:u' } },
    ...over,
  };
}

describe('validateContentIndex', () => {
  it('accepts a well-formed index', () => { expect(validateContentIndex(index())).toMatchObject({ ok: true }); });

  const bad: [string, (i: ContentIndexV0) => unknown, RegExp][] = [
    ['a wrong schema', (i) => ({ ...i, schema: 'gen.content-index/1' }), /schema/],
    ['a hash that is not lower-case hex SHA-256', (i) => { (i.packs.p as Record<string, { hash: string }>)['pack.json']!.hash = 'ABC'; return i; }, /hash/],
    ['a path that climbs out of the pack', (i) => { (i.packs.p as Record<string, unknown>)['../x'] = { hash: H('d'), size: 1 }; return i; }, /safe pack path/],
    ['a group naming a file the index does not hold', (i) => { i.groups.core!.files.push('p:nope.bin'); return i; }, /not a file of the index/],
    ['a unit naming a missing group', (i) => { i.units.u!.group = 'unit:zzz'; return i; }, /not a group/],
    ['an engine that is not major.minor', (i) => ({ ...i, engine: '1' }), /engine/],
    ['a negative size', (i) => { (i.packs.p as Record<string, { size: number }>)['pack.json']!.size = -1; return i; }, /size/],
    ['an unknown group kind', (i) => { (i.groups.core as { kind: string }).kind = 'music'; return i; }, /kind/],
  ];
  for (const [what, mutate, re] of bad) {
    it(`refuses ${what}`, () => {
      const r = validateContentIndex(mutate(structuredClone(index())));
      expect(r.ok).toBe(false);
      expect(r.errors.map((e) => `${e.path} ${e.message}`).join('\n')).toMatch(re);
    });
  }

  it('refuses a value that is not an object at all', () => {
    expect(validateContentIndex(null).ok).toBe(false);
    expect(validateContentIndex([]).ok).toBe(false);
  });
});

describe('index helpers', () => {
  it('splitRef and filesOfGroup', () => {
    expect(splitRef('p:models/m.glb')).toEqual(['p', 'models/m.glb']);
    expect(splitRef('nocolon')).toBeNull();
    expect(splitRef('p:../x')).toBeNull();
    expect(filesOfGroup(index(), 'unit:u').map((f) => f.path)).toEqual(['models/m.glb', 'textures/t.ktx2']);
    expect(() => filesOfGroup(index(), 'unit:none')).toThrow(/no group/);
  });

  it('compareEngineVersion orders major.minor numerically', () => {
    expect(compareEngineVersion('0.2', '0.10')).toBeLessThan(0);
    expect(compareEngineVersion('1.0', '0.9')).toBeGreaterThan(0);
    expect(compareEngineVersion('0.1', '0.1')).toBe(0);
  });

  it('diffIndexes counts hashes: a changed file is fetched, a renamed file is free, a vanished file is dropped', () => {
    const before = index();
    const after = index({ version: '2' });
    (after.packs.p as Record<string, unknown>)['textures/t.ktx2'] = { hash: H('e'), size: 2000 }; // changed
    (after.packs.p as Record<string, unknown>)['models/renamed.glb'] = { hash: H('b'), size: 100 }; // the old model's bytes under a new name
    delete (after.packs.p as Record<string, unknown>)['models/m.glb'];
    const d = diffIndexes(before, after);
    expect(d.fetch).toEqual([{ hash: H('e'), size: 2000 }]);
    expect(d.fetchBytes).toBe(2000);
    expect(d.keepBytes).toBe(110);
    expect(d.drop).toEqual([H('c')]);
    expect(diffIndexes(null, after).fetch.length).toBe(3);
  });
});
