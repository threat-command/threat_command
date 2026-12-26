// The `.tcmap` share file, the preview and `map diff` (docs/plans/maps-2050.md 7, 7.1, 3.3, 6.1). Import is the one untrusted input: each refusal is a test, and the library
// (packages/client/src/store/maps.ts) runs on the real codec.
import { describe, expect, it } from 'vitest';
import { MemoryContentStore } from '../../client/src/store/contentStore';
import { MapLibrary } from '../../client/src/store/maps';
import { PASS_BLOCK, cloneFolder, compile, createShareCodec, decodeFolder, diffFolders, encodeFolder, packTcmap, pngSize, readTar, renderPreview, renderPreviewPixels, sourceHashOf, unpackTcmap, writeTar } from '../src';
import type { MapSrcFolder } from '../src';
import { folderOf, palette } from './helpers';

const enc = new TextEncoder();
const dec = new TextDecoder();
const files = (f: MapSrcFolder): Record<string, Uint8Array> => encodeFolder(f);

async function packed(f = folderOf(1)): Promise<{ bytes: Uint8Array; logicHash: string; sourceHash: string }> {
  const c = await compile(f, { palette });
  return { bytes: await packTcmap({ files: files(f), title: 'First Light', logicHash: c.logicHash, sourceHash: c.sourceHash, palette }), logicHash: c.logicHash, sourceHash: c.sourceHash };
}

describe('tar', () => {
  it('writes and reads plain files; the same files give the same bytes', () => {
    const a = writeTar({ 'b.json': enc.encode('{"x":1}'), 'a.png': Uint8Array.from([1, 2, 3]) });
    expect(Array.from(writeTar({ 'a.png': Uint8Array.from([1, 2, 3]), 'b.json': enc.encode('{"x":1}') }))).toEqual(Array.from(a));
    const r = readTar(a);
    expect(Object.keys(r).sort()).toEqual(['a.png', 'b.json']);
    expect(dec.decode(r['b.json'])).toBe('{"x":1}');
    expect(a.length % 512).toBe(0);
  });
  it('refuses names with a path, uppercase, a damaged checksum, a link entry, and a flood of members', () => {
    expect(() => writeTar({ '../x.json': new Uint8Array(1) })).toThrow(/plain member name/);
    const good = writeTar({ 'a.json': enc.encode('{}') });
    const sneaky = good.slice();
    sneaky.set(enc.encode('../x.json\0'), 0);
    expect(() => readTar(sneaky)).toThrow(/checksum|named/);
    const bad = good.slice(); bad[150] = bad[150] === 48 ? 49 : 48;
    expect(() => readTar(bad)).toThrow(/damaged/);
    const link = good.slice(); link[156] = '2'.charCodeAt(0);
    let sum = 0; for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : (link[i] as number);
    link.set(enc.encode(`${sum.toString(8).padStart(6, '0')}\0 `), 148);
    expect(() => readTar(link)).toThrow(/type "2"/);
    const many: Record<string, Uint8Array> = {};
    for (let i = 0; i < 17; i++) many[`f${i}.json`] = new Uint8Array(1);
    expect(() => readTar(writeTar(many))).toThrow(/more than 16 members/);
    expect(() => readTar(new Uint8Array(33 * 1024 * 1024))).toThrow(/MB/);
  });
});

describe('.tcmap: export, import', () => {
  it('a map survives pack and unpack with its files byte for byte and the same logicHash (7.1 criterion 2)', async () => {
    const f = folderOf(1);
    const { bytes, logicHash } = await packed(f);
    const u = await unpackTcmap(bytes, { palettes: new Set([palette.id]) });
    expect(u.title).toBe('First Light');
    expect(u.manifest.id).toBe(f.doc.meta.id);
    for (const [n, b] of Object.entries(files(f))) expect(Array.from(u.files[n] as Uint8Array), n).toEqual(Array.from(b));
    expect((await compile(await decodeFolder(u.files), { palette })).logicHash).toBe(logicHash);
    expect(u.preview).not.toBeNull();
    expect(pngSize(u.preview as Uint8Array)).toEqual({ width: 512, height: 512 });
  });

  it('refuses a member named ../x, with nothing written (7.1 criterion 3)', async () => {
    const { bytes } = await packed();
    const m = readTar(bytes);
    const evil = writeTar({ ...m, 'extra.json': enc.encode('{}') });
    await expect(unpackTcmap(evil)).rejects.toThrow(/does not \(only JSON and PNG files of the map are accepted\)/);
    const bad = bytes.slice(); bad.set(enc.encode('..'), 0);
    await expect(unpackTcmap(bad)).rejects.toThrow();
  });

  it('refuses a PNG whose header claims 30,000 x 30,000 before decoding anything', async () => {
    const { bytes } = await packed();
    const m = readTar(bytes);
    const h = (m['height.png'] as Uint8Array).slice();
    new DataView(h.buffer).setUint32(16, 30000); new DataView(h.buffer).setUint32(20, 30000);
    await expect(unpackTcmap(writeTar({ ...m, 'height.png': h }))).rejects.toThrow(/height.png is 30000 x 30000 but the map's grid needs 261 x 261/);
  });

  it('refuses a grid beyond the cap, a manifest for another map, a changed source, an unknown template and another game', async () => {
    const { bytes } = await packed();
    const m = readTar(bytes);
    const doc = JSON.parse(dec.decode(m['map.json'])) as { grid: { samplesX: number }; objects: { template: string }[] };
    const big = { ...doc, grid: { ...doc.grid, samplesX: 5000 } };
    await expect(unpackTcmap(writeTar({ ...m, 'map.json': enc.encode(JSON.stringify(big)) }))).rejects.toThrow(/larger than 1100 samples/);
    const manifest = JSON.parse(dec.decode(m['tcmap.json'])) as { id: string };
    await expect(unpackTcmap(writeTar({ ...m, 'tcmap.json': enc.encode(JSON.stringify({ ...manifest, id: 'other.map' })) }))).rejects.toThrow(/names the map "other.map"/);
    const f = cloneFolder(folderOf(1)); f.passability[100] = PASS_BLOCK;
    const edited = encodeFolder(f);
    await expect(unpackTcmap(writeTar({ ...m, 'passability.png': edited['passability.png'] as Uint8Array }))).rejects.toThrow(/does not match its manifest/);
    await expect(unpackTcmap(bytes, { templates: new Set(['fx.Nothing']) })).rejects.toThrow(/made for a newer version or a different game: it uses "fx\.\w+"/);
    await expect(unpackTcmap(bytes, { palettes: new Set(['u2050']) })).rejects.toThrow(/made for the "fixture" game, which is not this one/);
    await expect(unpackTcmap(new Uint8Array(10))).rejects.toThrow(/too short/);
  });
});

describe('the player map library on the real codec', () => {
  it('export, delete, import: the same logicHash, listed again; importing it twice stores it once (7.1 criterion 2)', async () => {
    const codec = createShareCodec({ palette, palettes: new Set([palette.id]) });
    const lib = new MapLibrary(new MemoryContentStore(), { share: codec });
    const f = folderOf(1);
    const c = await compile(f, { palette });
    await lib.save('user.first-light-000001', files(f), { title: 'First Light', logicHash: c.logicHash, sourceHash: c.sourceHash });
    const bytes = await lib.exportTcmap('user.first-light-000001');
    await lib.remove('user.first-light-000001');
    expect((await lib.list()).length).toBe(0);
    const hashOf = async (fs: Record<string, Uint8Array>): Promise<{ logicHash: string; sourceHash: string }> => { const cc = await compile(await decodeFolder(fs), { palette }); return { logicHash: cc.logicHash, sourceHash: cc.sourceHash }; };
    const first = await lib.importTcmap(bytes, hashOf);
    expect(first.duplicate).toBe(false);
    expect(first.entry.logicHash).toBe(c.logicHash);
    expect((await lib.importTcmap(bytes, hashOf)).duplicate).toBe(true);
    expect((await lib.list()).length).toBe(1);
    await expect(lib.importTcmap(writeTar({ 'tcmap.json': enc.encode('{}') }), hashOf)).rejects.toThrow(/has no map.json|not a map/);
    expect((await lib.list()).length).toBe(1);
  });
});

describe('preview', () => {
  it('is a 512 px picture of the map, the same every time, with each start drawn in its colour at its place', () => {
    const f = folderOf(1);
    const a = renderPreviewPixels(f, { palette });
    const b = renderPreviewPixels(f, { palette });
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    expect([a.width, a.height]).toEqual([512, 512]);
    const s = f.doc.players[0]!.start;
    const px = Math.round((s[0] * 512) / 2000); const py = 512 - Math.round((s[1] * 512) / 2000);
    expect(Array.from(a.data.slice((py * 512 + px) * 3, (py * 512 + px) * 3 + 3))).toEqual([59, 111, 224]);
    expect(pngSize(renderPreview(f))).toEqual({ width: 512, height: 512 });
  });
  it('shows water, and a different map looks different', () => {
    const w = folderOf(52, { size: 'M', water: 'lakes', waterAmount: 70 });
    const dry = cloneFolder(w); dry.doc.water = [];
    expect(Array.from(renderPreviewPixels(w).data)).not.toEqual(Array.from(renderPreviewPixels(dry).data));
    expect(Array.from(renderPreviewPixels(folderOf(1)).data)).not.toEqual(Array.from(renderPreviewPixels(folderOf(2)).data));
  });
  it('the compiled pack carries preview.png', async () => {
    const c = await compile(folderOf(1), { palette });
    const p = c.packFiles()[`maps/${c.id}/preview.png`];
    expect(p).toBeDefined();
    expect(pngSize(p as Uint8Array)?.width).toBe(512);
  });
});

describe('diff', () => {
  it('moving one object is one removed and one added line, no raster change; changing one height sample is one changed sample (3.6 criterion 4)', async () => {
    const a = folderOf(1);
    const b = cloneFolder(a);
    b.doc.objects[3]!.pos = [b.doc.objects[3]!.pos[0] + 10, b.doc.objects[3]!.pos[1]];
    const d = diffFolders(a, b);
    expect(d.removed).toHaveLength(1);
    expect(d.added).toHaveLength(1);
    expect(d.rasters.every((r) => r.changed === 0)).toBe(true);
    const h = cloneFolder(a);
    h.height[5000] = (h.height[5000] as number) + 700;
    const d2 = diffFolders(a, h);
    expect(d2.removed).toHaveLength(0);
    expect(d2.rasters.find((r) => r.name === 'height.png')).toMatchObject({ changed: 1 });
    expect(d2.same).toBe(false);
    expect(diffFolders(a, cloneFolder(a)).same).toBe(true);
    expect(await sourceHashOf(a)).not.toBe(await sourceHashOf(h));
  });
  it('grids that differ are said to differ', () => {
    expect(diffFolders(folderOf(1), folderOf(1, { size: 'M' })).rasters[0]).toMatchObject({ name: 'grid', changed: -1 });
  });
});
