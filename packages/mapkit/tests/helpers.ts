import { analyze, compile, generateMap } from '../src';
import type { CompiledMap, MapSrcFolder } from '../src';
import type { MapGenSettingsV0 } from '@threat-command/packs';
import { fixtureHost, loadBiome, loadPalette } from '../cli/fixtureHost';

export const palette = loadPalette('fixture');
export const biome = loadBiome('generic');

export const settingsOf = (seed: number, extra: Partial<MapGenSettingsV0> = {}): MapGenSettingsV0 => ({ schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed, ...extra });

const folders = new Map<string, MapSrcFolder>();
const compiled = new Map<string, CompiledMap>();

/**
 * A generated source, cached per recipe (tests that mutate it clone it first). These are the maps of generator 1.1.0, the version the tests of the earlier features were written
 * against (pads of 260, S = 2,000 units, no bridges); `modernFolderOf` is the current generator.
 */
export function folderOf(seed: number, extra: Partial<MapGenSettingsV0> = {}): MapSrcFolder {
  const key = JSON.stringify([seed, extra]);
  let f = folders.get(key);
  if (f === undefined) { f = generateMap({ settings: settingsOf(seed, extra), palette, biome, version: '1.1.0' }); folders.set(key, f); }
  return f;
}

export async function compiledOf(seed: number, extra: Partial<MapGenSettingsV0> = {}): Promise<CompiledMap> {
  const key = JSON.stringify([seed, extra]);
  let c = compiled.get(key);
  if (c === undefined) { c = await compile(folderOf(seed, extra), { palette }); compiled.set(key, c); }
  return c;
}

/** Generator 1.2.0 (pinned: the tests of its features were written against it), with the u2050 palette and biome: larger bases, rivers with bridges, props. Cached per recipe. */
export const palette2050 = loadPalette('u2050');
export const biome2050 = loadBiome('u2050.temperate');
const modern = new Map<string, MapSrcFolder>();
const modernCompiled = new Map<string, CompiledMap>();
export function modernFolderOf(seed: number, extra: Partial<MapGenSettingsV0> = {}): MapSrcFolder {
  const key = JSON.stringify([seed, extra]);
  let f = modern.get(key);
  if (f === undefined) { f = generateMap({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: palette2050, biome: biome2050, version: '1.2.0' }); modern.set(key, f); }
  return f;
}
export async function modernCompiledOf(seed: number, extra: Partial<MapGenSettingsV0> = {}): Promise<CompiledMap> {
  const key = JSON.stringify([seed, extra]);
  let c = modernCompiled.get(key);
  if (c === undefined) { c = await compile(modernFolderOf(seed, extra), { palette: palette2050 }); modernCompiled.set(key, c); }
  return c;
}

/** The Gate S1 generator (1.0.0, frozen): the maps committed under content/maps/core and the fixtures of the tests written against them (the analyser, the editor, scenario refs). */
const legacyFolders = new Map<string, MapSrcFolder>();
const legacyCompiled = new Map<string, CompiledMap>();
export function legacyFolderOf(seed: number, extra: Partial<MapGenSettingsV0> = {}): MapSrcFolder {
  const key = JSON.stringify([seed, extra]);
  let f = legacyFolders.get(key);
  if (f === undefined) { f = generateMap({ settings: settingsOf(seed, extra), palette, biome, version: '1.0.0' }); legacyFolders.set(key, f); }
  return f;
}
export async function legacyCompiledOf(seed: number, extra: Partial<MapGenSettingsV0> = {}): Promise<CompiledMap> {
  const key = JSON.stringify([seed, extra]);
  let c = legacyCompiled.get(key);
  if (c === undefined) { c = await compile(legacyFolderOf(seed, extra), { palette }); legacyCompiled.set(key, c); }
  return c;
}

export const host = fixtureHost();

export function analyzeCompiled(c: Pick<CompiledMap, 'map' | 'heights' | 'cliffs' | 'logicHash'> & Partial<Pick<CompiledMap, 'roads' | 'waterLocked'>>, withHost = true): ReturnType<typeof analyze> {
  const meta = c.map.meta.lineage.generator;
  const symmetry = meta === null ? null : { symmetry: meta.settings.symmetry ?? 'auto', players: meta.settings.players ?? 2 };
  return analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: 4, ...(c.roads === undefined ? {} : { roads: c.roads }), ...(c.waterLocked === undefined ? {} : { waterLocked: c.waterLocked }) }, { palette, symmetry, ...(withHost ? { host } : {}) });
}

/** The current generator (1.3.0: layout families), with the u2050 palette and biome. Cached per recipe. */
const layoutFolders = new Map<string, MapSrcFolder>();
export function layoutFolderOf(seed: number, extra: Partial<MapGenSettingsV0> = {}): MapSrcFolder {
  const key = JSON.stringify([seed, extra]);
  let f = layoutFolders.get(key);
  if (f === undefined) { f = generateMap({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: palette2050, biome: biome2050 }); layoutFolders.set(key, f); }
  return f;
}
