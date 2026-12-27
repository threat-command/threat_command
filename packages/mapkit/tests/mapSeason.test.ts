// The season of a map (docs/formats/map-src.md "Season"): look only. Pinned here by name: a season never moves `logicHash` (saves and replays would break), a map without one keeps the
// `lookHash` it had before there were seasons (the literals below were measured with the map code of f96882f26, the commit before the first season code), summer is written as no season at
// all, and the season survives every way a map travels: generated, compiled, exported and imported, edited, undone.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAP_SEASONS, seasonOf, validateMapSrc } from '@threat-command/packs';
import type { MapGenSettingsV0, MapSeasonV0 } from '@threat-command/packs';
import { cloneFolder, compile, decodeFolder, encodeFolder, generateMap, packTcmap, renderPreviewPixels, unpackTcmap } from '../src';
import type { CompiledMap, MapSrcFolder } from '../src';
import { MapDoc } from '../src/editor';
import { loadBiome } from '../cli/fixtureHost';
import { palette2050 } from './helpers';

type Triple = [logicHash: string, lookHash: string, sourceHash: string];
/** The core maps. A map whose source has been edited since is known by its `sourceHash`, and its line says nothing any more; s1-first-light is never edited. */
const CORE_BEFORE: Readonly<Record<string, Triple>> = {
  'ashgrove': ['bd9f80e6e40789651ec107d1f491ee1b79b70f8ac3ac97e06b57f6a204e00abe', '05810a277d6c6f008e32ff25704d9c849f9df4126968ff76527531f6fdb72c5b', '1b0e3c89a6083d3a19faf1a2b1d437f33451f1c597fb2ee3a777207f715e4040'],
  'brightmesa': ['f74a64ad90da8c22f776ae9393eeb9857e0e3b374903dd06dc53512a23c3a8ea', '1c18f133c008a6662054ad4c9b8f2fddd7037219d9b0b18b9813c8949e9d3e8b', '117638a39b5ed8c04bca06567ac0ed510594b00fd5d8ca6e66fe2927fdb4c7f6'],
  'calder-ford': ['5477f6a9392216071a3e6b5d7fb4b573faebd3fc72115f62a297e151d7e60719', '7eb2184ae6245f620ad93cb9003dcedc01b4607658bea629e88779bbcb35bdcb', 'e88e6e16cc8584f6f43ab4bafc674bdb1b7014df4b10007dd5163904647d2c3a'],
  'coldwater': ['bbfc772554b02e5c3122af7bad9201d85210b8e27437506527bcfee239ee7840', '55f40901cc049e069dd3d5148d796f6b424ffcad894f2a3f2acce7ee9fb1aa2e', '04ec2de119b4adc13c3f143c506ae2a09dc2040b479cf3110eee3be07f7dfbd7'],
  'hollow-pines': ['8d17ed1b2941ab011f1e5e2f72f200fb46578bb6613169ccfb8fa7d7b22d4813', '042685d2002ca86a4f4d3818f19242d50ea0de7884b3348d3e47851f502f33b8', 'bfe6b7bcd4688879925985725c55dcaa0333b1c308939bcb36ac34c5894d9607'],
  'hollowmere': ['9fa5b27f6f75987af696385ea0bd395288f3c12ba2008b61bfa9a9facf12e80a', 'e08f2fb9d628801d3c30fa8e812e2847643bb99a1e7651a62d6584713b1ce753', '790775c613f8b01918f9f2ba9edde0cd2ec185f9b8a7da85bff260999081350c'],
  'ironvale': ['17dddc9c7f8b4b7029d2915379de3c71b39b4f6391572bfab91c83a271e08868', '51414e070da64b6b845a24c0a23583c394679b0a40de94d71bda666e460e5b7f', 'a616040b8682a4c3762cdfa9e0fc7f8aa29765261a5f344cc731fda52ea545bb'],
  'marrowdyke': ['d2605455fa46c4a5052f53e66565c049c9727d60147b0e41103f67374919b733', 'a102b719682a6c5558a822474452a2f79584357b3b02707d5ac42b9c0ed5dbdb', 'c1bd59812b1160e16e3822617e6da3cee20fa3546b70f082021cda2831ec1429'],
  'redcut': ['0327b48eb6ba78ab48eb3d24455c9007056df2d418b2e2e11cf0758ceb9e6cf6', '9cd96defd5f5a9fb54ade9e3a10d141833b2ab409798527b9e46fb44609e8551', '73fb2104b5c2797f73fe0452345046ab474d182aea54e407ee24067d3337e280'],
  's1-first-light': ['3b831f07e4debc80eedfb13c25a71886090a708ebc3c4700a9751dad5f4c8fad', '0d2a92994ade6980330fb0027b7ad577586b9c7b1b379334a74a2799b2280f1b', '0b1cd2043f167bca19c02b8908ac1185769c061a290e805ae21a88a3780e3732'],
  'saltreach': ['28f60b37d83be90ef56d5d79ab95fbcd4f472d83663de243616911c271c3883f', 'b3703c58b2356f1f261dbf9cf21ea71515a4cb760b9cfc62984fdde65518f692', '1db1f1113065c46d2aa844338de01ac51e2064c804624f653a00e2d7688e630a'],
};
/** Maps of the current generator, 2 players, size M, by biome and seed. */
const GENERATED_BEFORE: Readonly<Record<string, Triple>> = {
  'temperate 7': ['e33c3fcef202266a01f17431274d8e8589897d37a49114803eb91165c6954555', '0ee2c667884e2d7769bb1c4ab9d810c8de5f080f3ba12967a3263fcc4fca75a9', '66dea0779863554debf3ad6a36328e319d95285ae5538f0aa2f910bcef988e8c'],
  'temperate 3946004546': ['6c3ec58ec66c02114cc3b2cfe74055956b4a769c2261a253a06c565084b2df55', '18ced8d429e46bfa27e98c7801081e9ffe6020451557fc1c3ee5ec9b98c31926', 'a140ca5c246b0f33301689a73da9f7146b409c64f6a931ad56925b8dd8e89cfb'],
  'arid 7': ['b45e92bd5d0aebd900fa8ed02dfbae16f389792aa616be090795ede1a6a18db4', '02906a3de53f8af59d3acb385ff59acab08b37f8c7319382475c077748c3781f', 'fd5d2a6640f2d6dd23f97b7cc11c48012cd764c75b6d76644c82be2d05ca150a'],
  'arid 3946004546': ['4ed9cb32d2f8fcc6fa96a07c1513f060a07906a18d6aaaf9249cae1177343359', 'c138663bcdefeb92351d32f736020adf7f1d93d7690c597457688236aedd5755', '5304639f0a660804a27f2cc7d17c35236ffba24f95028d4a3d974c951f339bee'],
};

const triple = (c: Pick<CompiledMap, 'logicHash' | 'lookHash' | 'sourceHash'>): Triple => [c.logicHash, c.lookHash, c.sourceHash];
const CORE = new URL('../../../content/maps/core/', import.meta.url);
async function coreFolder(slug: string): Promise<MapSrcFolder> {
  const files: Record<string, Uint8Array> = {};
  for (const n of readdirSync(new URL(`${slug}/`, CORE))) if (/\.(json|png)$/.test(n)) files[n] = new Uint8Array(readFileSync(new URL(`${slug}/${n}`, CORE)));
  return decodeFolder(files);
}
const madeOnce = new Map<string, MapSrcFolder>();
/** A map of the current generator, made once per recipe (nothing here changes one it did not clone). */
const made = (seed: number, biome: string, season?: MapSeasonV0): MapSrcFolder => {
  const key = `${seed} ${biome} ${season ?? ''}`;
  const f = madeOnce.get(key) ?? make(seed, biome, season);
  madeOnce.set(key, f);
  return f;
};
const make = (seed: number, biome: string, season?: MapSeasonV0): MapSrcFolder => generateMap({
  settings: { schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed, biome, players: 2, size: 'M', symmetry: 'auto', water: 'mixed', roads: 'some', ...(season === undefined ? {} : { season }) } as MapGenSettingsV0,
  palette: palette2050, biome: loadBiome(biome), id: `t.${seed}`,
});
const inSeason = (f: MapSrcFolder, season: MapSeasonV0 | undefined): MapSrcFolder => { const c = cloneFolder(f); if (season === undefined) delete c.doc.meta.season; else c.doc.meta.season = season; return c; };

describe('maps from before seasons are the maps they were', () => {
  it('every core map keeps its logicHash, lookHash and sourceHash', async () => {
    let checked = 0;
    for (const [slug, before] of Object.entries(CORE_BEFORE)) {
      const c = await compile(await coreFolder(slug), { palette: palette2050 });
      if (c.sourceHash !== before[2] && slug !== 's1-first-light') continue;
      expect(triple(c), slug).toEqual(before);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  }, 120_000);

  it('a generated map with no season asked for keeps its three hashes, on both biomes', async () => {
    for (const [name, before] of Object.entries(GENERATED_BEFORE)) {
      const [biome, seed] = name.split(' ') as [string, string];
      const f = made(Number(seed), `u2050.${biome}`);
      expect('season' in f.doc.meta, name).toBe(false);
      expect(triple(await compile(f, { palette: palette2050 })), name).toEqual(before);
    }
  }, 120_000);

  it('summer is written as no season: asked for in the settings, it makes the very same source', async () => {
    const plain = made(7, 'u2050.temperate');
    const summer = made(7, 'u2050.temperate', 'summer');
    expect(summer.doc).toEqual(plain.doc);
    const written = await compile(inSeason(plain, 'summer'), { palette: palette2050 });
    expect([written.logicHash, written.lookHash]).toEqual((GENERATED_BEFORE['temperate 7'] as Triple).slice(0, 2));
    expect('season' in written.map.meta).toBe(false);
  }, 60_000);
});

describe('a season is look only', () => {
  it('the same seed gives the same logicHash, ground, paint and objects in every season, and a lookHash of its own', async () => {
    for (const [biome, seasons] of [['u2050.temperate', MAP_SEASONS], ['u2050.arid', ['summer', 'winter']]] as const) {
      const all = await Promise.all(seasons.map(async (s) => { const f = s === 'summer' ? made(7, biome) : made(7, biome, s); return { s, f, c: await compile(f, { palette: palette2050 }) }; }));
      const [summer, ...cold] = all as [(typeof all)[number], ...(typeof all)];
      for (const x of cold) {
        expect(x.c.logicHash, x.s).toBe(summer.c.logicHash);
        expect(x.f.doc.objects, x.s).toEqual(summer.f.doc.objects);
        expect(Array.from(x.c.heights), x.s).toEqual(Array.from(summer.c.heights));
        expect(x.c.look, x.s).toEqual(summer.c.look);
        const sim = (m: CompiledMap['map']): unknown => { const { season: _s, lookHash: _l, sourceHash: _h, lineage: _g, ...meta } = m.meta; return { ...m, meta }; };
        expect(sim(x.c.map), x.s).toEqual(sim(summer.c.map));
      }
      expect(new Set(all.map((x) => x.c.lookHash)).size).toBe(seasons.length);
    }
  }, 120_000);
});

describe('the season stays with the map', () => {
  it('goes from the settings into the source, its lineage and the compiled map', async () => {
    for (const season of ['autumn', 'winter'] as const) {
      const f = made(7, 'u2050.temperate', season);
      expect(f.doc.meta.season).toBe(season);
      expect(f.doc.meta.lineage.generator?.settings.season).toBe(season);
      expect((await compile(f, { palette: palette2050 })).map.meta.season).toBe(season);
    }
  }, 60_000);

  it('survives the source files and an exported .tcmap', async () => {
    const f = inSeason(made(7, 'u2050.temperate'), 'winter');
    const c = await compile(f, { palette: palette2050 });
    expect((await decodeFolder(encodeFolder(f))).doc.meta.season).toBe('winter');
    const un = await unpackTcmap(await packTcmap({ files: encodeFolder(f), title: 'winter map', logicHash: c.logicHash, sourceHash: c.sourceHash }));
    const back = await decodeFolder(un.files);
    expect(back.doc.meta.season).toBe('winter');
    expect(triple(await compile(back, { palette: palette2050 }))).toEqual(triple(c));
  }, 60_000);

  it('is one step in the editor: set, changed, taken away and undone', () => {
    const d = new MapDoc(cloneFolder(made(7, 'u2050.temperate')));
    const now = (): unknown => d.folder.doc.meta.season;
    d.apply({ op: 'meta.set', args: { season: 'winter' } });
    expect(now()).toBe('winter');
    d.apply({ op: 'meta.set', args: { season: 'autumn' } });
    d.apply({ op: 'meta.set', args: { season: 'summer' } });
    expect('season' in d.folder.doc.meta, 'summer leaves no field').toBe(false);
    d.undo();
    expect(now()).toBe('autumn');
    d.undo();
    d.undo();
    expect('season' in d.folder.doc.meta, 'back to a map without one').toBe(false);
    d.redo();
    expect(now()).toBe('winter');
    expect(() => d.apply({ op: 'meta.set', args: { season: 'monsoon' as MapSeasonV0 } })).toThrow(/monsoon/);
  });

  it('a season nobody knows is refused in a map source, and reads as summer where it is only looked at', () => {
    const f = inSeason(made(7, 'u2050.temperate'), 'monsoon' as MapSeasonV0);
    const r = validateMapSrc(f.doc);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toContain('meta.season');
    expect(validateMapSrc(inSeason(made(7, 'u2050.temperate'), 'winter').doc).ok).toBe(true);
    expect([seasonOf('monsoon'), seasonOf(undefined), seasonOf('winter')]).toEqual(['summer', 'summer', 'winter']);
  });

  it('the preview picture of a pack or a .tcmap shows it: winter pale, autumn orange, summer green', () => {
    const mean = (season: MapSeasonV0): number[] => {
      const px = renderPreviewPixels(inSeason(made(7, 'u2050.temperate'), season), { palette: palette2050 }).data;
      const sum = [0, 0, 0];
      px.forEach((v, i) => { sum[i % 3] = (sum[i % 3] as number) + v; });
      return sum.map((v) => (v * 3) / px.length);
    };
    const [summer, autumn, winter] = MAP_SEASONS.map(mean) as [number[], number[], number[]];
    expect(renderPreviewPixels(inSeason(made(7, 'u2050.temperate'), 'summer')).data).toEqual(renderPreviewPixels(inSeason(made(7, 'u2050.temperate'), undefined)).data);
    for (let k = 0; k < 3; k++) expect(winter[k]).toBeGreaterThan((summer[k] as number) + 20);
    expect((autumn[0] as number) / (autumn[1] as number)).toBeGreaterThan(((summer[0] as number) / (summer[1] as number)) * 1.1);
  });
});
