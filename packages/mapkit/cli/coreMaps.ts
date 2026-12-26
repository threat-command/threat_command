// The committed core maps (content/maps/core/<slug>/) and their goldens (content/maps/core/index.json), for `maps:build` and the core-map gate test
// (docs/plans/maps-2050.md 6.3; docs/plans/tc-visual/MAP01_BUILD_PLAN.md S0). Node only.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MapPaletteV0 } from '@threat-command/packs';
import { analyze, compile, decodeFolder, symmetryOf } from '../src';
import type { CompiledMap, MapAnalysis, MapSrcFolder, PocketBars } from '../src';
import type { AnalysisHost } from '../src/analyze';
import type { GroupName } from '../src/generate/symmetry';
import { fixtureHost, loadPalette } from './fixtureHost';
import { u2050Host } from './u2050Host';

export const CORE_DIR = fileURLToPath(new URL('../../../content/maps/core/', import.meta.url));
export const CORE_INDEX = join(CORE_DIR, 'index.json');

/** What a hero map asks of its pockets (docs/plans/tc-visual/MAP01_BUILD_PLAN.md 2.3); a map without the row is analysed as before, with no pocket bars. */
export interface CorePocketRow {
  /** Clear ground beyond this from a start is the far side. */
  farRadius: number;
  /** The pad disc; absent: the analyser's base-area radius. */
  padRadius?: number;
  bars: PocketBars;
}

export interface CoreIndexRow {
  logicHash: string;
  sourceHash: string;
  /** The codes of the analyser's warnings, sorted: the warnings of a map may not grow (a new one fails the gate until it is fixed or recorded). */
  warnings: string[];
  /** The symmetry group of a hand-made map (a generated map records its own): `c2` for a point-symmetric two-player map. The residual is measured against it. */
  symmetry?: GroupName;
  pocket?: CorePocketRow;
}

export interface CoreIndex {
  schema: 'gen.core-index/0';
  /** Slug (the folder name) to the goldens of that map. */
  maps: Record<string, CoreIndexRow>;
}

/** The slugs of the folders under content/maps/core that hold a map (a `map.json`). */
export function coreSlugs(dir = CORE_DIR): string[] {
  return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && readdirSync(join(dir, e.name)).includes('map.json')).map((e) => e.name).sort();
}

export function readCoreIndex(file = CORE_INDEX): CoreIndex {
  return JSON.parse(readFileSync(file, 'utf8')) as CoreIndex;
}

export function writeCoreIndex(index: CoreIndex, file = CORE_INDEX): void {
  const maps = Object.fromEntries(Object.entries(index.maps).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(file, `${JSON.stringify({ schema: index.schema, maps }, null, 2)}\n`);
}

export async function readCoreFolder(slug: string, dir = CORE_DIR): Promise<MapSrcFolder> {
  const d = join(dir, slug);
  const files: Record<string, Uint8Array> = {};
  for (const f of readdirSync(d)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(d, f)));
  return decodeFolder(files);
}

/** The ruleset side the analyser needs for a palette: the 2050 ruleset for `u2050`, the fixture game for `fixture`; a palette with neither has none (its ruleset checks are skipped, and named so). */
export function hostFor(palette: MapPaletteV0): AnalysisHost | undefined {
  if (palette.id === 'fixture') return fixtureHost();
  if (palette.id === 'u2050') return u2050Host();
  return undefined;
}

export interface CoreMapResult {
  folder: MapSrcFolder;
  compiled: CompiledMap;
  report: MapAnalysis;
}

/** Compiles and analyses one core map the way the gate does: its own palette, the matching host, the symmetry of its row (or lineage) and the pocket measure when its row asks for it. */
export async function checkCoreMap(slug: string, row: CoreIndexRow | undefined, dir = CORE_DIR): Promise<CoreMapResult> {
  const folder = await readCoreFolder(slug, dir);
  const palette = loadPalette(folder.doc.meta.requires.palette);
  const compiled = await compile(folder, { palette });
  const players = compiled.map.startPositions.length;
  const symmetry = row?.symmetry !== undefined ? { symmetry: 'rotate', players, group: row.symmetry } : symmetryOf(folder.doc);
  const host = hostFor(palette);
  const report = analyze(
    { map: compiled.map, heights: compiled.heights, cliffs: compiled.cliffs, logicHash: compiled.logicHash, textureCount: compiled.look.textures.length, roads: compiled.roads, waterLocked: compiled.waterLocked },
    { palette, symmetry, ...(host === undefined ? {} : { host }), ...(row?.pocket === undefined ? {} : { pocket: { farRadius: row.pocket.farRadius, ...(row.pocket.padRadius === undefined ? {} : { padRadius: row.pocket.padRadius }) } }) },
  );
  return { folder, compiled, report };
}
