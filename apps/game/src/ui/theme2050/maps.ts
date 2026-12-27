// Where the 2050 setup's maps come from (WP-4F): the committed core maps (content/maps/core), the player's own maps (the map editor's library), and maps generated from settings.
// Every one is compiled in the map worker with the 2050 palette, so a map made in the editor (which still places the fixture palette's objects, MAP-Q8) gets the 2050 ruleset's
// supply docks: `repalette` swaps each object a palette role names for the 2050 palette's object of the same role before the compile.
import type { MapPaletteV0, MapGenSettingsV0, MapSeasonV0 } from '@threat-command/packs';
import type { GeneratedMapResult } from '../../maps/protocol';
import type { GenerateForm } from '../../editor/ui/generate';
import type { MapPick } from './setupModel';
import { mapOfSave, packMapSource, savedMapSourceOf } from '../../save/mapSource';
import type { SavedMapSource } from '../../save/mapSource';

/** The 2050 game's map palette (content/maps/palettes/u2050.json): its supply dock and AI labels. */
export const PALETTE_2050 = 'u2050';
/** The biome a generated 2050 map is painted with (CC0 temperate terrain, content/packs/u2050-world). */
export const BIOME_2050 = 'u2050.temperate';
/** The biomes a generated 2050 map can be asked for (content/maps/biomes): the default first. */
export const BIOMES_2050: readonly string[] = [BIOME_2050, 'u2050.arid'];
/** A form's biome as a generated 2050 map takes it: one of `BIOMES_2050`, else the default (a remembered form from before a biome existed). */
export const biome2050Of = (id: string | null | undefined): string => (id !== null && id !== undefined && BIOMES_2050.includes(id) ? id : BIOME_2050);

/** The seasons a 2050 map can be drawn in, as the setup and the map editor offer them: the default first. A season is only a look. */
export const SEASONS_2050: readonly { value: MapSeasonV0; label: string; title: string }[] = [
  { value: 'summer', label: 'Summer', title: 'The country as it is: green leaves and grass' },
  { value: 'autumn', label: 'Autumn', title: 'Red and gold trees, fallen leaves, dry grass and a low sun' },
  { value: 'winter', label: 'Winter', title: 'Snow on the ground and the roofs, bare trees, ice along the water. Units move as they always do' },
];
export const seasonLabel = (season: MapSeasonV0): string => (SEASONS_2050.find((s) => s.value === season) as { label: string }).label;

/** Object ids by role of a palette: supply main and expansion, then tech in order. */
function roles(p: MapPaletteV0): Map<string, string> {
  const out = new Map<string, string>([['supply.main', p.supply.main], ['supply.expansion', p.supply.expansion]]);
  (p.tech as readonly unknown[]).forEach((t, i) => { const id = typeof t === 'string' ? t : (t as { template?: string }).template; if (typeof id === 'string') out.set(`tech.${i}`, id); });
  return out;
}

/**
 * A source `map.json` (`gen.map-src/0`) moved from palette `from` to palette `to`: each object whose template is one of `from`'s role objects takes `to`'s object of that role, and
 * the map says it needs `to`. Everything else (props, starts, paths) is kept. Returns the new document and how many objects changed. Pure.
 */
export function repalette(doc: unknown, from: MapPaletteV0, to: MapPaletteV0): { doc: unknown; changed: number } {
  if (from.id === to.id) return { doc, changed: 0 };
  const a = roles(from);
  const b = roles(to);
  const swap = new Map<string, string>();
  for (const [role, id] of a) { const t = b.get(role); if (t !== undefined && t !== id) swap.set(id, t); }
  const src = doc as { meta?: { requires?: { palette?: string } }; objects?: { template: string }[] };
  let changed = 0;
  const objects = (src.objects ?? []).map((o) => { const t = swap.get(o.template); if (t === undefined) return o; changed++; return { ...o, template: t }; });
  const meta = src.meta === undefined ? undefined : { ...src.meta, requires: { ...(src.meta.requires ?? {}), palette: to.id } };
  return { doc: { ...src, objects, ...(meta === undefined ? {} : { meta }) }, changed };
}

/** The palette a source map.json says it was made for (`meta.requires.palette`), or null. */
export const paletteOfSource = (doc: unknown): string | null => {
  const p = (doc as { meta?: { requires?: { palette?: unknown } } }).meta?.requires?.palette;
  return typeof p === 'string' ? p : null;
};

/** The map sizes in words, as the setup's Generate tab offers them. */
export const SIZE_NAMES = { S: 'Small', M: 'Medium', L: 'Large', XL: 'Huge' } as const;

/**
 * A map's size in words from its playable width and height in world units. The size class a map records is `custom` for every map made by hand or at a size of its own, which tells a
 * player nothing, so the word comes from the ground itself: the generator's size it is nearest to. The limits sit between the sizes of both generator tables (mapkit's `SIZE_CELLS` and
 * `SIZE_CELLS_V12`), so a generated map gets the word it was asked for with. Pure.
 */
export function mapSizeName(extent: readonly [number, number]): string {
  const side = Math.sqrt(extent[0] * extent[1]);
  return side < 2800 ? SIZE_NAMES.S : side < 3600 ? SIZE_NAMES.M : side < 4400 ? SIZE_NAMES.L : SIZE_NAMES.XL;
}

/** The size word of a source `map.json` (its sample grid less the border on each side, 10 world units a cell); null for a document without a grid. */
export function sizeOfSource(doc: unknown): string | null {
  const g = (doc as { grid?: { samplesX?: unknown; samplesY?: unknown; border?: unknown } } | null)?.grid;
  if (typeof g?.samplesX !== 'number' || typeof g.samplesY !== 'number' || typeof g.border !== 'number') return null;
  return mapSizeName([(g.samplesX - 1 - 2 * g.border) * 10, (g.samplesY - 1 - 2 * g.border) * 10]);
}

/** What the map worker and the libraries are, for the screens (the real ones in the page, fakes in the tests). */
export interface MapServices {
  generate(settings: MapGenSettingsV0, palette: string, mapId: string, version?: string): Promise<GeneratedMapResult>;
  compile(files: Record<string, Uint8Array>, palette: string): Promise<GeneratedMapResult>;
  paletteOf(id: string): MapPaletteV0;
  coreSlugs(): string[];
  /** `size` is the playable extent in world units, width and height. */
  coreMeta(slug: string): Promise<{ id: string; title: string; players: number; size?: readonly [number, number] }>;
  coreSource(slug: string): Promise<Record<string, Uint8Array>>;
  /** The player's own maps; empty when the library cannot be opened. */
  mine(): Promise<{ id: string; title: string; updatedAt: string }[]>;
  mineSource(id: string): Promise<Record<string, Uint8Array> | null>;
}

/** `size` is the map's size in words ("Medium"), null when it is not known. */
export interface MapCard { pick: MapPick; title: string; players: number; size: string | null; note: string | null }

const dec = new TextDecoder();
const enc = new TextEncoder();
const readJson = (b: Uint8Array | undefined): unknown => (b === undefined ? null : JSON.parse(dec.decode(b)));

/** The core maps as cards. */
export async function coreCards(s: MapServices): Promise<MapCard[]> {
  // all at once: Start waits for this list on the first visit, and each map is its own download
  const all = await Promise.all(s.coreSlugs().map(async (slug): Promise<MapCard | null> => {
    try { const m = await s.coreMeta(slug); return { pick: { source: 'core', slug }, title: m.title, players: m.players, size: m.size === undefined ? null : mapSizeName(m.size), note: null }; } catch { return null; /* a core map this build cannot read is not offered */ }
  }));
  return all.filter((c) => c !== null);
}

/** The player's own maps as cards (their start count and size read from each `map.json`). */
export async function mineCards(s: MapServices): Promise<MapCard[]> {
  const out: MapCard[] = [];
  for (const e of await s.mine()) {
    try {
      const files = await s.mineSource(e.id);
      const doc = readJson(files?.['map.json']) as { players?: unknown[] } | null;
      if (doc === null || !Array.isArray(doc.players)) continue;
      out.push({ pick: { source: 'mine', id: e.id }, title: e.title, players: doc.players.length, size: sizeOfSource(doc), note: null });
    } catch { /* a damaged map is left to the editor's library, which can say what is wrong */ }
  }
  return out;
}

/** The generator settings of a form, on the 2050 biome. */
export function settingsOfForm(form: GenerateForm, settingsOf: (f: GenerateForm) => MapGenSettingsV0): MapGenSettingsV0 {
  return settingsOf({ ...form, biome: biome2050Of(form.biome) });
}

/** The id a generated map is played under: the seed and a tag of its other settings, so two settings never share an id. */
export function generatedMapId(settings: MapGenSettingsV0): string {
  const tag = JSON.stringify({ ...settings, seed: 0 });
  const h = [...tag].reduce((x, ch) => (Math.imul(x, 31) + ch.charCodeAt(0)) >>> 0, 7).toString(16);
  return `${PALETTE_2050}.seed-${settings.seed}-${h}`;
}

/** Compiles the chosen map for the 2050 game. A source made for another palette is moved to the 2050 one first. */
export async function resolveMap(s: MapServices, pick: MapPick, settingsOf: (f: GenerateForm) => MapGenSettingsV0, version?: string): Promise<GeneratedMapResult> {
  if (pick.source === 'generate') {
    const settings = settingsOfForm(pick.form, settingsOf);
    return s.generate(settings, PALETTE_2050, generatedMapId(settings), version);
  }
  const files = pick.source === 'core' ? await s.coreSource(pick.slug) : await s.mineSource(pick.id);
  if (files === null) throw new Error('that map is no longer in your library');
  const doc = readJson(files['map.json']);
  const from = paletteOfSource(doc);
  if (from !== null && from !== PALETTE_2050) {
    const moved = repalette(doc, s.paletteOf(from), s.paletteOf(PALETTE_2050));
    return s.compile({ ...files, 'map.json': enc.encode(JSON.stringify(moved.doc)) }, PALETTE_2050);
  }
  return s.compile(files, PALETTE_2050);
}

/**
 * The map a game starts on (the shell's `launch`): the one the setup already compiled, else, for a save, the map source the save kept (docs/formats/save.md `start.mapSource`), else the
 * pick made again (a generated map from its seed, a core or library map from its source). A save without a source, or one that cannot be read, makes the map again as before.
 */
export async function launchMap(
  s: MapServices, pick: MapPick, settingsOf: (f: GenerateForm) => MapGenSettingsV0, given: GeneratedMapResult | null, load?: { logicHash: string | null; start?: Record<string, unknown> },
): Promise<GeneratedMapResult> {
  if (given !== null) return given;
  const again = (version?: string): Promise<GeneratedMapResult> => resolveMap(s, pick, settingsOf, version);
  return load?.start === undefined ? again() : mapOfSave(load.start, load.logicHash, (files) => s.compile(files, PALETTE_2050), again);
}

/** What the new game's save keeps of its map: the source the worker returned, else (a map without one) the save's own it was loaded from. */
export async function keptMapSource(result: GeneratedMapResult, load?: { start?: Record<string, unknown> }): Promise<SavedMapSource | null> {
  if (result.source !== undefined) return packMapSource(result.source, result.sourceHash);
  return load?.start === undefined ? null : savedMapSourceOf(load.start);
}
