// The map editor's way to a played game, end to end on the real pieces (no browser): an edited map is saved to a library (the browser's private storage holds the same files),
// comes back byte for byte, is offered by the 2050 skirmish setup as one of "My maps" and compiles there with its starts, travels as a `.tcmap`, and a map that cannot be played
// is refused by the validator the editor shows. Each test names the mechanism it guards.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyze, compile, decodeFolder, encodeFolder, MapDoc, PASS_BLOCK } from '@threat-command/mapkit';
import type { MapSrcFolder } from '@threat-command/mapkit';
import type { MapPaletteV0, RoadTypesV0 } from '@threat-command/packs';
import { MemoryContentStore } from '@threat-command/client/store/contentStore';
import { MapLibrary } from '@threat-command/client/store/maps';
import { mineCards, PALETTE_2050, resolveMap } from '../../src/ui/theme2050/maps';
import type { MapServices } from '../../src/ui/theme2050/maps';
import { settingsOf } from '../../src/editor/ui/generate';
import { setupForSavedMap } from '../../src/ui/theme2050/setupModel';
import { dryWaterNote } from '../../src/editor/waterNote';
import { defaultRoadOptions, roadTypeIds, withWorldProps } from '../../src/editor/roadTypes';
import { checkModel } from '../../src/editor/ui/check';
import { editorShareCodec } from '../../src/editor/mapShare';
import { firstLight, folderBytes, hill } from '../../../../packages/mapkit/tests/editor/helpers';

const repo = fileURLToPath(new URL('../../../..', import.meta.url));
const palette = (id: string): MapPaletteV0 => JSON.parse(readFileSync(join(repo, 'content/maps/palettes', `${id}.json`), 'utf8')) as MapPaletteV0;
const fixture = palette('fixture');
const u2050 = palette(PALETTE_2050);

/** The palette the editor compiles with (session.ts): the placeholder palette's identity and docks, the 2050 world's props. */
const editorPalette = withWorldProps(fixture, u2050);

/** A library wired the way the editor wires its own (session.ts): the same share codec, so the same `.tcmap` checks. */
async function library(): Promise<MapLibrary> {
  return new MapLibrary(new MemoryContentStore(), { owner: 'test', share: editorShareCodec(editorPalette) });
}

/** What the editor's Save does: the document's files go to the library under the map's id with the compiler's identity. */
async function saveDoc(lib: MapLibrary, doc: MapDoc, title: string): Promise<string> {
  const c = await compile(doc.folder, { palette: fixture });
  const id = doc.folder.doc.meta.id;
  await lib.save(id, encodeFolder(doc.folder), { title, logicHash: c.logicHash, sourceHash: c.sourceHash });
  return id;
}

describe('save, reopen and play an edited map', () => {
  it('an edited map comes back from the library with the same bytes and the same identity', async () => {
    const lib = await library();
    const doc = new MapDoc(firstLight());
    doc.apply(hill(1000, 1000));
    doc.apply({ op: 'object.place', args: { template: 'fx.SupplyDock', pos: [900, 900] } });
    const edited = folderBytes(doc.folder);
    const id = await saveDoc(lib, doc, 'Round trip');
    expect((await lib.list()).map((e) => e.id)).toContain(id);
    const back = await decodeFolder((await lib.load(id)) as Record<string, Uint8Array>);
    expect(folderBytes(back)).toBe(edited);
    expect(folderBytes(back)).not.toBe(folderBytes(firstLight()));
    expect((await compile(back, { palette: fixture })).logicHash).toBe((await compile(doc.folder, { palette: fixture })).logicHash);
  });

  it('the skirmish setup lists the saved map under My maps with its players, and compiles it for 2050 with its starts', async () => {
    const lib = await library();
    const doc = new MapDoc(firstLight());
    doc.apply(hill(1000, 1000));
    const id = await saveDoc(lib, doc, 'Playable');
    let compiledWith: string | null = null;
    const services = {
      mine: () => lib.list(),
      mineSource: (i: string) => lib.load(i),
      paletteOf: (p: string) => (p === PALETTE_2050 ? u2050 : fixture),
      compile: async (files: Record<string, Uint8Array>, paletteId: string) => {
        compiledWith = paletteId;
        const c = await compile(await decodeFolder(files), { palette: u2050 });
        return { starts: c.map.startPositions.length, heights: c.heights };
      },
    } as unknown as MapServices;
    const cards = await mineCards(services);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ pick: { source: 'mine', id }, title: 'Playable', players: 2 });
    const played = (await resolveMap(services, { source: 'mine', id }, settingsOf)) as unknown as { starts: number };
    expect(compiledWith).toBe(PALETTE_2050);
    expect(played.starts).toBe(2);
  });

  it('the editor\'s "Play in a skirmish" opens the setup on the saved map with its start count, keeping the last setup\'s other choices', () => {
    const fresh = setupForSavedMap(null, 'user.mine-1', 3);
    expect(fresh.map).toEqual({ source: 'mine', id: 'user.mine-1' });
    expect(fresh.starts).toBe(3);
    const again = setupForSavedMap({ ...fresh, model: { ...fresh.model, cash: 30000 } }, 'user.other', 2);
    expect(again.map).toEqual({ source: 'mine', id: 'user.other' });
    expect(again.starts).toBe(2);
    expect(again.model.cash).toBe(30000);
  });

  it('a .tcmap exported from the library imports into another one, and the same file is not added twice', async () => {
    const a = await library();
    const doc = new MapDoc(firstLight());
    doc.apply(hill(700, 1200));
    const id = await saveDoc(a, doc, 'Shared');
    const bytes = await a.exportTcmap(id);
    const b = await library();
    const hashOf = async (files: Record<string, Uint8Array>): Promise<{ logicHash: string; sourceHash: string }> => {
      const c = await compile(await decodeFolder(files), { palette: fixture });
      return { logicHash: c.logicHash, sourceHash: c.sourceHash };
    };
    const first = await b.importTcmap(bytes, hashOf);
    expect(first.duplicate).toBe(false);
    expect((await b.list()).map((e) => e.title)).toEqual(['Shared']);
    expect((await b.importTcmap(bytes, hashOf)).duplicate).toBe(true);
    expect(await b.list()).toHaveLength(1);
    expect(folderBytes(await decodeFolder((await b.load(first.entry.id)) as Record<string, Uint8Array>))).toBe(folderBytes(doc.folder));
  });

  // The editor's codec accepted only the placeholder palette, so a copy of any core map but First Light (they ask for "u2050")
  // exported fine and was refused on import as 'made for the "u2050" game, which is not this one'. Found in the browser walkthrough.
  it('a .tcmap of a copied core map (it asks for the 2050 palette) imports, and one made for another game is refused with nothing written', async () => {
    const coreCopy = async (pal: string): Promise<{ files: Record<string, Uint8Array>; hash: { logicHash: string; sourceHash: string } }> => {
      const raw = Object.fromEntries(['map.json', 'height.png', 'paint.png', 'passability.png'].map((n) => [n, new Uint8Array(readFileSync(join(repo, 'content/maps/core/calder-ford', n)))]));
      const folder = await decodeFolder(raw);
      expect(folder.doc.meta.requires.palette).toBe(PALETTE_2050);
      folder.doc.meta.id = 'user.calder-ford-copy-0a1b2c';
      folder.doc.meta.requires.palette = pal;
      const c = await compile(folder, { palette: editorPalette });
      return { files: encodeFolder(folder), hash: { logicHash: c.logicHash, sourceHash: c.sourceHash } };
    };
    const hashOf = async (files: Record<string, Uint8Array>): Promise<{ logicHash: string; sourceHash: string }> => {
      const c = await compile(await decodeFolder(files), { palette: editorPalette });
      return { logicHash: c.logicHash, sourceHash: c.sourceHash };
    };
    const a = await library();
    const ours = await coreCopy(PALETTE_2050);
    await a.save('user.calder-ford-copy-0a1b2c', ours.files, { title: 'Calder Ford (copy)', ...ours.hash });
    const b = await library();
    const back = await b.importTcmap(await a.exportTcmap('user.calder-ford-copy-0a1b2c'), hashOf);
    expect(back.duplicate).toBe(false);
    expect(back.entry.id).toBe('user.calder-ford-copy-0a1b2c');
    expect(back.entry.logicHash).toBe(ours.hash.logicHash);

    const theirs = await coreCopy('zh');
    const z = await library();
    await z.save('user.calder-ford-copy-0a1b2c', theirs.files, { title: 'Calder Ford (Zero Hour)', ...theirs.hash });
    const c = await library();
    await expect(c.importTcmap(await z.exportTcmap('user.calder-ford-copy-0a1b2c'), hashOf)).rejects.toThrow('this map was made for the "zh" game, which is not this one');
    expect(await c.list()).toEqual([]);
  });
});

describe('roads in the editor', () => {
  const worldRoads = JSON.parse(readFileSync(join(repo, 'content/packs/u2050-world/roads.json'), 'utf8')) as RoadTypesV0;

  it('the Roads tools offer the 2050 world pack\'s road types and start on the first (they were an empty list: roads could not be drawn)', () => {
    expect(roadTypeIds(worldRoads)).toEqual(['u2050.road.Asphalt', 'u2050.road.Gravel']);
    expect(defaultRoadOptions(worldRoads).roadType).toBe('u2050.road.Asphalt');
    expect(roadTypeIds(undefined)).toEqual([]);
    expect(defaultRoadOptions(undefined)).toEqual({ roadType: '', bridgeTemplate: '' });
  });

  it('the editor offers the 2050 content\'s props (trees, rocks, houses, cars) while keeping the fixture palette\'s identity and supply dock', () => {
    const p = withWorldProps(fixture, u2050);
    expect(p.id).toBe('fixture');
    expect(p.supply.main).toBe('fx.SupplyDock');
    const templates = Object.values(p.props).flat().flatMap((c) => c.templates);
    expect(templates).toContain('u2050.prop.TreePine');
    expect(templates).toContain('u2050.prop.CivHouse');
    expect(templates.length).toBeGreaterThan(10);
  });

  it('a drawn road is saved with the map and is in the compiled map the skirmish plays', async () => {
    const lib = await library();
    const doc = new MapDoc(firstLight());
    doc.apply({ op: 'road.add', args: { type: defaultRoadOptions(worldRoads).roadType, points: [[500, 500], [900, 700], [1200, 900]] } });
    const id = await saveDoc(lib, doc, 'With road');
    const back = await decodeFolder((await lib.load(id)) as Record<string, Uint8Array>);
    expect(back.doc.roads).toHaveLength(1);
    const played = await compile(back, { palette: u2050, roadTypes: worldRoads });
    expect(played.map.roads.length).toBeGreaterThan(0);
  });
});

describe('what the editor says when a map cannot be played', () => {
  async function verdictOf(f: MapSrcFolder): ReturnType<typeof analyze> {
    const c = await compile(f, { palette: fixture });
    return analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length }, { palette: fixture });
  }

  it('a wall of blocked ground between the starts is an error the check panel states in words', async () => {
    const ok = await verdictOf(firstLight());
    expect(ok.errors).toHaveLength(0);
    const doc = new MapDoc(firstLight());
    const wall = Array.from({ length: 21 }, (_, i) => [1000, i * 100] as [number, number]);
    doc.apply({ op: 'pass.brush', args: { value: PASS_BLOCK as 1, size: 160, points: wall } });
    const report = await verdictOf(doc.folder);
    expect(report.errors.length).toBeGreaterThan(0);
    const players = doc.folder.doc.players.map((p, i) => ({ index: i + 1, team: null, start: [0, 0] as [number, number] }));
    const view = { mode: 'fast' as const, logicHash: 'x', errors: report.errors.map((e) => ({ code: e.code, severity: 'error' as const, message: e.message, pos: null })), warnings: [], skipped: [], ms: 1, stale: false, startDistances: [], perStart: [] };
    const model = checkModel({ validation: view, validating: false, players });
    expect(model.tone).toBe('error');
    expect(model.headline).toMatch(/problems? stops? play|problems stop play/);
    expect(model.findings[0]?.message).toBe(report.errors[0]?.message);
  });

  it('a pond whose ground is above its level says that nothing floods, and says nothing when ground is below it', () => {
    const cmd = { op: 'water.add' as const, args: { kind: 'standing' as const, height: 20, points: [[0, 0], [100, 0], [100, 100]] as [number, number][] } };
    expect(dryWaterNote(cmd, () => 60)).toMatch(/nothing floods.*lower the ground or raise the Water level/);
    expect(dryWaterNote(cmd, (x) => (x > 50 ? 10 : 60))).toBe('');
    expect(dryWaterNote({ op: 'paint.replace', args: { from: 0, to: 1 } }, () => 60)).toBe('');
  });
});
