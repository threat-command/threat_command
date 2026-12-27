// The season of a generated map, from the choice on the screen to the map that is played: the setup screen and the editor's generator offer all three, the settings carry it, the preview shows it,
// a saved game keeps it, and a map with no season is asked for with the very settings (so the very map id) it always was.
import { afterEach, describe, expect, it } from 'vitest';
import { compile, decodeFolder, encodeFolder, generateMap } from '@threat-command/mapkit';
import type { CompiledMap } from '@threat-command/mapkit';
import { MAP_SEASONS } from '@threat-command/packs';
import type { MapGenSettingsV0, MapSeasonV0 } from '@threat-command/packs';
import { loadBiome, loadPalette } from '../../../../packages/mapkit/cli/fixtureHost';
import { defaultForm, formFrom as formOfSettings, settingsOf } from '../../src/editor/ui/generate';
import type { GenerateForm } from '../../src/editor/ui/generate';
import { GenerateScreen } from '../../src/editor/ui/generateScreen';
import { mapOfSave, packMapSource } from '../../src/save/mapSource';
import { directSetup } from '../../src/ui/theme2050/directStart';
import { previewPixels } from '../../src/ui/theme2050/mapPreview';
import { generatedMapId, SEASONS_2050, seasonLabel, settingsOfForm } from '../../src/ui/theme2050/maps';
import { newSetup } from '../../src/ui/theme2050/setupModel';
import type { Setup2050 } from '../../src/ui/theme2050/setupModel';
import { formFrom } from '../../src/ui/theme2050/shell';
import { installFakeDom, type FakeElement } from './fakeDom';

const palette = loadPalette('u2050');
const form = (season?: MapSeasonV0): GenerateForm => ({ ...defaultForm(1234, 'u2050.temperate'), players: 2, size: 'M', layout: 'star', ...(season === undefined ? {} : { season }) });
const madeOnce = new Map<string, Promise<{ files: Record<string, Uint8Array>; c: CompiledMap }>>();
const made = (f: GenerateForm): Promise<{ files: Record<string, Uint8Array>; c: CompiledMap }> => {
  const key = JSON.stringify(settingsOf(f));
  const m = madeOnce.get(key) ?? make(f);
  madeOnce.set(key, m);
  return m;
};
const make = async (f: GenerateForm): Promise<{ files: Record<string, Uint8Array>; c: CompiledMap }> => {
  const settings = settingsOfForm(f, settingsOf);
  const folder = generateMap({ settings, palette, biome: loadBiome(settings.biome as string), id: generatedMapId(settings), maxAttempts: 1 });
  return { files: encodeFolder(folder), c: await compile(folder, { palette }) };
};

let restore = (): void => undefined;
afterEach(() => restore());

describe('the settings carry the season', () => {
  it('a cold season is written; summer and no season are the settings, and the map id, from before there were seasons', () => {
    for (const s of ['autumn', 'winter'] as const) expect(settingsOf(form(s)).season).toBe(s);
    const plain = settingsOf(form());
    expect('season' in plain).toBe(false);
    expect(JSON.stringify(settingsOf(form('summer')))).toBe(JSON.stringify(plain));
    expect(generatedMapId(settingsOf(form('summer')))).toBe(generatedMapId(plain));
    expect(new Set(MAP_SEASONS.map((s) => generatedMapId(settingsOf(form(s))))).size).toBe(3);
  });

  it('comes back out of the settings a map was made from, and out of a remembered setup; one nobody knows is dropped', () => {
    expect(formOfSettings(settingsOf(form('winter')), form()).season).toBe('winter');
    expect(formFrom(form('autumn'))?.season).toBe('autumn');
    expect(formFrom({ ...form(), season: 'monsoon' })).toMatchObject({ seed: 1234 });
    expect(formFrom({ ...form(), season: 'monsoon' })?.season).toBeUndefined();
  });

  it('a direct link asks for one with `mapseason`', async () => {
    const of = async (q: string): Promise<unknown> => { const s = await directSetup(new URLSearchParams(q), () => Promise.reject(new Error('no core map'))); return s.map.source === 'generate' ? s.map.form.season : 'not generated'; };
    expect(await of('mapseed=7&mapseason=winter')).toBe('winter');
    expect(await of('mapseed=7')).toBeUndefined();
    expect(await of('mapseed=7&mapseason=monsoon')).toBeUndefined();
  });
});

describe('the choice on the screen', () => {
  it('names every season once, summer first, each with a line of its own', () => {
    expect(SEASONS_2050.map((o) => o.value)).toEqual([...MAP_SEASONS]);
    expect(SEASONS_2050.map((o) => o.label)).toEqual(['Summer', 'Autumn', 'Winter']);
    expect(new Set(SEASONS_2050.map((o) => o.title)).size).toBe(3);
    expect(seasonLabel('winter')).toBe('Winter');
  });

  it('the skirmish setup: Winter and Autumn reach the map that is started, and back to Summer leaves no field', async () => {
    const dom = installFakeDom();
    const g = globalThis as unknown as { window?: unknown; ResizeObserver?: unknown };
    const had = [g.window, g.ResizeObserver];
    restore = () => { dom.restore(); g.window = had[0]; g.ResizeObserver = had[1]; restore = () => undefined; };
    g.window = { addEventListener: () => undefined, removeEventListener: () => undefined, innerWidth: 1920, innerHeight: 1080 };
    g.ResizeObserver = class { observe(): void {} disconnect(): void {} };
    const { SetupScreen } = await import('../../src/ui/theme2050/screens/setup');
    const no = (): Promise<never> => Promise.reject(new Error('no map in this test'));
    const maps = { generate: no, compile: no, paletteOf: () => { throw new Error('no palette'); }, coreSlugs: () => [], coreMeta: no, coreSource: no, mine: () => Promise.resolve([]), mineSource: () => Promise.resolve(null) };
    const s = new SetupScreen(maps as never, { keys: ['argent', 'kiln'], label: (k) => k, identity: () => '', modes: [] }, { back() {}, start() {}, openEditor() {}, remember() {} }, newSetup({ source: 'generate', form: form() }, 2));
    s.show();
    const root = s.el as unknown as FakeElement;
    const choice = (name: string): FakeElement => root.querySelectorAll('button').find((b) => b.textContent === name) as FakeElement;
    const chosen = (): MapSeasonV0 | undefined => { const m = (s.model as Setup2050).map; return m.source === 'generate' ? m.form.season : undefined; };
    if (choice('Winter') === undefined) choice('Generate').fire('click'); // the screen may open on the core maps
    expect(chosen()).toBeUndefined();
    for (const [name, season] of [['Winter', 'winter'], ['Autumn', 'autumn']] as const) { choice(name).fire('click'); expect(chosen()).toBe(season); }
    choice('Summer').fire('click');
    expect(settingsOf((s.model.map as { form: GenerateForm }).form).season).toBeUndefined();
  });

  it('the map editor\'s generator asks for the season chosen there', async () => {
    const dom = installFakeDom();
    restore = () => { dom.restore(); restore = () => undefined; };
    const asked: MapGenSettingsV0[] = [];
    const screen = new GenerateScreen({ state: () => ({ biome: 'u2050.temperate', mapId: 'm', revision: 0, generatedFrom: null }), api: { newMap: async (x: MapGenSettingsV0) => void asked.push(x), preview: async () => null } } as never, () => undefined);
    screen.open();
    const choices = (): FakeElement[] => (screen.el as unknown as FakeElement).querySelectorAll('[data-opt="season"]');
    expect(choices().map((c) => c.textContent)).toEqual(['Summer', 'Autumn', 'Winter']);
    (choices()[2] as FakeElement).fire('click');
    expect(choices().map((c) => c.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true']);
    await new Promise((r) => setTimeout(r, 500)); // the preview runner waits for the settings to settle
    expect(asked.at(-1)).toMatchObject({ season: 'winter' });
  });
});

describe('the map that is made', () => {
  it('previews each season in its own colours: winter the palest, autumn orange, summer green, over one and the same map', async () => {
    const mean: Record<string, [number, number, number]> = {};
    const hashes = new Set<string>();
    for (const s of MAP_SEASONS) {
      const { c } = await made(form(s));
      hashes.add(c.logicHash);
      const px = previewPixels({ map: c.map, heights: c.heights, cliffs: c.cliffs, startRadius: 390 }, 160).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) sum[k] = (sum[k] as number) + (px[i + k] as number);
      mean[s] = sum.map((v) => v / (px.length / 4)) as [number, number, number];
    }
    expect(hashes.size).toBe(1);
    const [summer, autumn, winter] = [mean.summer, mean.autumn, mean.winter] as [number, number, number][];
    expect(summer![1]).toBeGreaterThan(summer![0]);
    expect(autumn![0]).toBeGreaterThan(autumn![1] + 15);
    for (let k = 0; k < 3; k++) expect(winter![k]).toBeGreaterThan(summer![k]! + 40);
  }, 60_000);

  it('a saved game keeps its season: from the map kept in the save, and when the map is made again from the setup', async () => {
    const { files, c } = await made(form('winter'));
    const setup = { map: { source: 'generate', form: form('winter') } };
    const again = async (): Promise<CompiledMap> => (await made(JSON.parse(JSON.stringify(setup)).map.form as GenerateForm)).c;
    const compileFiles = async (f: Record<string, Uint8Array>): Promise<CompiledMap> => compile(await decodeFolder(f), { palette });
    const kept = await mapOfSave({ kind: '2050.skirmish', setup, mapSource: await packMapSource(files, c.sourceHash) }, c.logicHash, compileFiles, () => Promise.reject(new Error('the kept map was not used')));
    expect([kept.map.meta.season, kept.logicHash]).toEqual(['winter', c.logicHash]);
    const remade = await mapOfSave({ kind: '2050.skirmish', setup }, c.logicHash, compileFiles, again);
    expect([remade.map.meta.season, remade.logicHash]).toEqual(['winter', c.logicHash]);
  }, 60_000);
});
