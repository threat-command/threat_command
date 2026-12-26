// A save keeps its map (docs/formats/save.md `start.mapSource`). The generator is stubbed to make another map from the same seed, as a generator change does: a save from before
// (no map source) is refused as it always was, a save with its map source still loads and passes every hash checkpoint.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parseSave } from '@threat-command/client/save/format';
import type { SaveV1 } from '@threat-command/client/save/format';

const gen = vi.hoisted(() => ({ changed: false, calls: 0 }));
vi.mock('@threat-command/mapkit', async (orig) => {
  const m = await orig<typeof import('@threat-command/mapkit')>();
  return {
    ...m,
    generateMap: (o: Parameters<typeof m.generateMap>[0]) => {
      gen.calls++;
      return m.generateMap(gen.changed ? { ...o, settings: { ...o.settings, seed: o.settings.seed + 1 } } : o);
    },
  };
});

const { encodeFolder, generateMap } = await import('@threat-command/mapkit');
const { REPO, compileMap, loadSave } = await import('../../../../scripts/testSaves/lib');
const { MAP_SOURCE_FILES, mapOfSave, packMapSource, savedMapSourceOf, unpackMapSource } = await import('../../src/save/mapSource');
const { settingsOfForm, generatedMapId, PALETTE_2050 } = await import('../../src/ui/theme2050/maps');
const { settingsOf } = await import('../../src/editor/ui/generate');
const { loadBiome, loadPalette } = await import('../../../../packages/mapkit/cli/fixtureHost');
import type { Setup2050 } from '../../src/ui/theme2050/setupModel';

const ID = 'argent-1v1-hard-mid';
const preM0 = (): SaveV1 => parseSave(JSON.parse(readFileSync(`${REPO}content/test-saves/${ID}.tcsave`, 'utf8')));
const setupOf = (save: SaveV1): Setup2050 => (save.start as unknown as { setup: Setup2050 }).setup;

/** The save as M0 makes it: the same save, with the source of the map it was played on. */
async function withMapSource(save: SaveV1): Promise<{ save: SaveV1; chars: number }> {
  expect(gen.changed).toBe(false);
  const setup = setupOf(save);
  const c = await compileMap(setup);
  expect(c.logicHash).toBe(save.meta.map.logicHash);
  if (setup.map.source !== 'generate') throw new Error('a generated map is expected');
  const settings = settingsOfForm(setup.map.form, settingsOf);
  const folder = generateMap({ settings, palette: loadPalette(PALETTE_2050), biome: loadBiome(settings.biome), id: generatedMapId(settings) });
  const mapSource = await packMapSource(encodeFolder(folder), c.sourceHash);
  return { save: { ...save, start: { ...save.start, mapSource } }, chars: JSON.stringify(mapSource).length };
}

describe('a save keeps its map', () => {
  it('packs and unpacks the four source files byte for byte, and refuses data that is not a map source', async () => {
    const files = { 'map.json': new TextEncoder().encode('{"a":1}'), 'height.png': Uint8Array.of(1, 2, 3), 'paint.png': Uint8Array.of(4), 'passability.png': Uint8Array.of(5, 6) };
    const saved = await packMapSource({ ...files, 'extra.txt': Uint8Array.of(9) }, 'abc');
    expect(saved).toMatchObject({ v: 1, sourceHash: 'abc' });
    const back = await unpackMapSource(saved);
    expect(Object.keys(back).sort()).toEqual([...MAP_SOURCE_FILES].sort());
    expect([...(back['height.png'] as Uint8Array)]).toEqual([1, 2, 3]);
    expect(new TextDecoder().decode(back['map.json'])).toBe('{"a":1}');
    await expect(unpackMapSource({ ...saved, data: 'not-gzip' })).rejects.toThrow();
    expect(savedMapSourceOf({ mapSource: saved })).toEqual(saved);
    expect(savedMapSourceOf({})).toBeNull();
    expect(savedMapSourceOf({ mapSource: { v: 2, data: 'x', sourceHash: 'y' } })).toBeNull();
  });

  it('with the generator changed, a save from before M0 is refused as it was, and a save with its map source loads and passes every hash checkpoint', async () => {
    const old = preM0();
    expect(savedMapSourceOf(old.start)).toBeNull();
    const { save, chars } = await withMapSource(old);
    console.log(`map source in ${ID}: ${chars} characters in the save`);
    expect(old.sim.checkpoints.length).toBe(48); // the 8:00 save: a checkpoint every 300 ticks to tick 14400

    gen.changed = true;
    try {
      // the stub really makes another map
      expect((await compileMap(setupOf(old))).logicHash).not.toBe(old.meta.map.logicHash);
      // from before M0: made again, a different map, refused
      await expect(loadSave(old, false)).rejects.toThrow(/not the same map any more/);
      // with its source: played as saved, never generated; the replay reached every checkpoint (a divergence says "diverged by tick")
      const generated = gen.calls;
      const { result } = await loadSave(save, false);
      expect(gen.calls, 'the saved map is not generated again').toBe(generated);
      expect(result).toMatchObject({ ok: true, tick: 14400, hash: old.sim.hash, controllersHash: old.sim.controllersHash, via: 'replay' });
    } finally {
      gen.changed = false;
    }
  }, 300_000);

  it('a map source that cannot be read, or is another map, falls back to making the map again', async () => {
    const mk = (logicHash: string) => ({ logicHash });
    const regen = async () => mk('regen');
    const one = Uint8Array.of(1);
    const saved = await packMapSource({ 'map.json': one, 'height.png': one, 'paint.png': one, 'passability.png': one }, 's');
    expect(await mapOfSave({ mapSource: saved }, 'want', async () => mk('want'), regen)).toEqual(mk('want'));
    expect(await mapOfSave({ mapSource: saved }, 'want', async () => mk('other'), regen)).toEqual(mk('regen'));
    expect(await mapOfSave({ mapSource: saved }, 'want', async () => { throw new Error('bad png'); }, regen)).toEqual(mk('regen'));
    expect(await mapOfSave({ mapSource: { ...saved, data: 'x' } }, 'want', async () => mk('want'), regen)).toEqual(mk('regen'));
    expect(await mapOfSave({}, 'want', async () => mk('want'), regen)).toEqual(mk('regen'));
  });

  it('preserves the first mismatch when the one legacy attempt mismatches or throws', async () => {
    const start = { kind: '2050.skirmish', setup: { map: { source: 'generate' } } };
    const current = { logicHash: 'current' };
    const compile = vi.fn(async () => ({ logicHash: 'saved' }));
    const regenerate = vi.fn().mockResolvedValueOnce(current).mockResolvedValue({ logicHash: 'legacy' });
    expect(await mapOfSave(start, 'saved', compile, regenerate)).toBe(current);
    expect(regenerate.mock.calls).toEqual([[], ['1.11.0'], ['1.10.0'], ['1.9.0']]);

    const error = new Error('legacy generator failed');
    regenerate.mockClear().mockResolvedValueOnce(current).mockRejectedValue(error);
    expect(await mapOfSave(start, 'saved', compile, regenerate)).toBe(current);
    expect(regenerate.mock.calls).toEqual([[], ['1.11.0'], ['1.10.0'], ['1.9.0']]);

    regenerate.mockClear().mockRejectedValueOnce(error);
    await expect(mapOfSave(start, 'saved', compile, regenerate)).rejects.toBe(error);
    expect(regenerate.mock.calls).toEqual([[]]);
    expect(compile).not.toHaveBeenCalled();
  });

  it.each([
    ['2050.skirmish', 'generate', null], ['2050.skirmish', 'generate', ''], ['2050.skirmish', 'core', 'saved'],
    ['2050.skirmish', 'mine', 'saved'], ['setup.skirmish', 'generate', 'saved'],
  ])('does not retry an ineligible start (%s, %s, %s)', async (kind, source, hash) => {
    const current = { logicHash: 'current' };
    const regenerate = vi.fn(async () => current);
    const compile = vi.fn(async () => ({ logicHash: 'saved' }));
    expect(await mapOfSave({ kind, setup: { map: { source } } }, hash, compile, regenerate)).toBe(current);
    expect(regenerate.mock.calls).toEqual([[]]);
    expect(compile).not.toHaveBeenCalled();
  });

  it('still tries the legacy generator when an eligible embedded source cannot give the saved hash', async () => {
    const one = Uint8Array.of(1);
    const packed = await packMapSource({ 'map.json': one, 'height.png': one, 'paint.png': one, 'passability.png': one }, 's');
    const start = { kind: '2050.skirmish', setup: { map: { source: 'generate' } }, mapSource: packed };
    const wrong = vi.fn(async () => ({ logicHash: 'wrong embedded hash' }));
    const regenerate = vi.fn(async (version?: string) => ({ logicHash: version === '1.9.0' ? 'saved' : 'current' }));
    expect(await mapOfSave(start, 'saved', wrong, regenerate)).toEqual({ logicHash: 'saved' });
    expect(wrong).toHaveBeenCalledOnce();
    expect(regenerate.mock.calls).toEqual([[], ['1.11.0'], ['1.10.0'], ['1.9.0']]);

    // a save drawn with 1.10.0 stops at 1.10.0 after 1.11.0 was tried
    const from110 = vi.fn(async (version?: string) => ({ logicHash: version === '1.10.0' ? 'saved' : 'current' }));
    expect(await mapOfSave(start, 'saved', wrong, from110)).toEqual({ logicHash: 'saved' });
    expect(from110.mock.calls).toEqual([[], ['1.11.0'], ['1.10.0']]);

    // a save drawn with 1.11.0 (the river version) stops at 1.11.0, the first earlier generator
    const from111 = vi.fn(async (version?: string) => ({ logicHash: version === '1.11.0' ? 'saved' : 'current' }));
    expect(await mapOfSave(start, 'saved', wrong, from111)).toEqual({ logicHash: 'saved' });
    expect(from111.mock.calls).toEqual([[], ['1.11.0']]);

    regenerate.mockClear();
    wrong.mockClear();
    expect(await mapOfSave({ ...start, mapSource: { ...packed, data: 'not-gzip' } }, 'saved', wrong, regenerate)).toEqual({ logicHash: 'saved' });
    expect(wrong).not.toHaveBeenCalled();
    expect(regenerate.mock.calls).toEqual([[], ['1.11.0'], ['1.10.0'], ['1.9.0']]);
  });

  it('a save from before M0 loads as today with the generator unchanged', async () => {
    const old = preM0();
    expect(gen.changed).toBe(false);
    const { result } = await loadSave(old, false);
    expect(result).toMatchObject({ ok: true, tick: 14400, hash: old.sim.hash, via: 'replay' });
  }, 300_000);
});
