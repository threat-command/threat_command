// The native 2050 game (docs/plans/two-paths.md TP4 and TP5): a skirmish on the `u2050` ruleset (content/packs/u2050-rules, built by tools/content) on a map generated in the map worker
// with the game's palette, wearing the unit art the shipped release binds to the ruleset's ids (`unit-bindings.json`). It reads nothing of Zero Hour and needs no install: the ruleset and
// its bindings are bundled by Vite as asset URLs, the maps are made on the spot, and the art comes from the content downloader (or, offline, the committed Sabre pilot pack).
import type { PackLayout } from '@threat-command/client/content/contentSet';
import { PackContentSource } from '../data/contentSource';
import type { ContentSource, ReadPackFile } from '../data/contentSource';
import { mapRefsOf, parseScenario } from '@threat-command/sim';
import type { MapPackInput } from '@threat-command/sim';
import type { ScenarioRefMap, ScenarioWatch } from '../sim/protocol';
import { GeneratedMapsSource } from '../data/generatedMaps';
import type { MapGenSettingsV0, PackSource, UiCameoV0, UiStringsV0 } from '@threat-command/packs';
import type { UiDocs } from '../data/rulesWorker';
import type { GeneratedMapResult } from '../maps/protocol';
import { defaultSizeFor } from '../editor/ui/generate';
import type { AltSkins } from './altSkins';
import type { PilePlace, ShotPoints } from '@threat-command/client/fx/muzzle';
import { ACTION_WORDS } from '../ui/theme2050/book';
import type { CameoBook } from '@threat-command/client/ui/cameoBook';
import type { CameoImages } from '../ui/cameoImages';

const RULES_DIR = '../../../../content/packs/u2050-rules/';
const RULES_FILES = import.meta.glob('../../../../content/packs/u2050-rules/**/*.json', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

/** The bundled ruleset pack's files keyed by pack-relative path (`rules/objects.json`). */
export function bundledRulesFiles(): Record<string, () => Promise<string>> {
  const out: Record<string, () => Promise<string>> = {};
  for (const [key, load] of Object.entries(RULES_FILES)) if (key.startsWith(RULES_DIR)) out[key.slice(RULES_DIR.length)] = load;
  return out;
}

/** The ruleset as a `PackContentSource`: `<rules pack>/rules/<kind>.json` read from the bundle. */
export function nativeRulesSource(label: string, layout: PackLayout, pack: PackSource): PackContentSource {
  const read: ReadPackFile = (path) => pack.read(path.startsWith(`${layout.rules}/`) ? path.slice(layout.rules.length + 1) : path);
  return new PackContentSource(label, layout, read);
}

/**
 * The control bar's documents for a game with no UI atlas: the ruleset's own strings (`ui/strings/en.json`, `gen.strings/0`) as button labels and tooltips, and no pictures (a button
 * with no image draws its label, which is what the bar does for any button the art lacks). A command gets the label `<id>.label` and the tooltip `<id>.tip` when the strings have them;
 * a command the strings do not name (rally, sell) gets the 2050 theme's words for its action, as the themed bar does, rather than its raw id.
 */
export function nativeUiDocs(strings: UiStringsV0, commands: readonly { id: string; action: string }[]): UiDocs {
  const have = new Set(strings.strings.map((s) => s.key));
  const extra = new Map<string, string>();
  const cameos = commands.flatMap(({ id, action }): UiCameoV0[] => {
    const key = id.toLowerCase();
    const words = ACTION_WORDS[action];
    let textLabel: string | null = have.has(`${key}.label`) ? `${key}.label` : null;
    let descriptLabel: string | null = have.has(`${key}.tip`) ? `${key}.tip` : null;
    if (textLabel === null && words !== undefined) { textLabel = `theme2050.${action.toLowerCase()}.label`; extra.set(textLabel, words.label); }
    if (descriptLabel === null && words !== undefined) { descriptLabel = `theme2050.${action.toLowerCase()}.tip`; extra.set(descriptLabel, words.tip); }
    if (textLabel === null) return [];
    return [{ kind: 'commands', id, buttonImage: null, selectPortrait: null, upgradeCameos: [], textLabel, descriptLabel }];
  });
  const all = { ...strings, strings: [...strings.strings, ...[...extra].map(([key, value]) => ({ key, value }))] };
  return { images: { schema: 'gen.ui-images/0', atlases: [], images: [] }, cameos: { schema: 'gen.ui-cameos/0', cameos }, strings: all, atlases: {} };
}

/** A generated-maps source that also brings the game's ruleset: what `App.beginRulesSkirmishOn` plays. */
export class NativeSource extends GeneratedMapsSource implements ContentSource {
  /** The control bar's labels and tooltips from the game's strings (set by `startNative2050`). */
  override ui: UiDocs | null = null;

  constructor(label: string, layout: PackLayout, skin: PackSource, private readonly rules: ContentSource) {
    super(label, layout, skin);
  }

  override buildRules(): ReturnType<ContentSource['buildRules']> {
    return this.rules.buildRules();
  }
}

/** What `unit-bindings.json` (`gen.unit-bindings/0`) says per template: the art it wears, the scale that art is drawn at, and the unit art of its wreck. */
export interface ArtBindings {
  alias: Record<string, string>;
  /** Engine world units per model unit (tools/content fits the art to the object's footprint; Zero Hour art has no entry and draws at 1). */
  scale: Record<string, number>;
  wreck: Record<string, string>;
  /** Radians about the up axis the art is turned on its footprint (a model generated turned, squared to its heading); a template without one is not turned. */
  turn: Record<string, number>;
  /** Model units the art is shifted in its own frame (x forward, y up, z right): a model centred on its bounding box whose blocking part is off centre. */
  offset: Record<string, [number, number, number]>;
  /** A colour multiplier (linear RGB) on a template's art (`unit-bindings.json` `tint`). */
  /** Per-axis multipliers on `scale` (model axes x, up, z), by template. */
  stretch: Record<string, [number, number, number]>;
  tint: Record<string, [number, number, number]>;
  /** Where a shot leaves the art of an armed template (`unit-bindings.json` `muzzle`), model units; a template without an entry has no data (the unit layer works a point out of the geometry). */
  muzzle: Record<string, ShotPoints>;
  /** Where the crate pile of a supply source stands on its deck. */
  pile: Record<string, PilePlace>;
  /** Templates that have no model by design (helper objects): nothing is drawn for them, not even the stand-in. */
  noModel: Set<string>;
}

export async function readBindings(pack: PackSource): Promise<ArtBindings> {
  const doc = JSON.parse(new TextDecoder().decode(await pack.read('unit-bindings.json'))) as { schema?: string; bindings?: Record<string, { art: string; scale?: number; wreck?: string | null; turnDeg?: number; offset?: [number, number, number]; stretch?: [number, number, number]; tint?: [number, number, number]; muzzle?: ShotPoints; pile?: PilePlace }>; noModel?: string[] };
  if (doc.schema !== 'gen.unit-bindings/0' || doc.bindings === undefined) throw new Error('unit-bindings.json is not a gen.unit-bindings/0 file');
  const out: ArtBindings = { alias: {}, scale: {}, wreck: {}, turn: {}, offset: {}, stretch: {}, tint: {}, muzzle: {}, pile: {}, noModel: new Set(doc.noModel ?? []) };
  for (const [id, b] of Object.entries(doc.bindings)) {
    out.alias[id] = b.art;
    if (typeof b.scale === 'number' && b.scale > 0) out.scale[id] = b.scale;
    if (typeof b.wreck === 'string') out.wreck[id] = b.wreck;
    if (typeof b.turnDeg === 'number' && b.turnDeg !== 0) out.turn[id] = (b.turnDeg * Math.PI) / 180;
    if (Array.isArray(b.offset) && b.offset.length === 3 && b.offset.every((c) => Number.isFinite(c))) out.offset[id] = b.offset;
    if (Array.isArray(b.stretch) && b.stretch.length === 3 && b.stretch.every((c) => Number.isFinite(c) && c > 0)) out.stretch[id] = b.stretch;
    if (Array.isArray(b.tint) && b.tint.length === 3 && b.tint.every((c) => Number.isFinite(c) && c >= 0)) out.tint[id] = b.tint;
    if (b.muzzle !== undefined && b.muzzle.points.length > 0) out.muzzle[id] = b.muzzle;
    if (b.pile !== undefined) out.pile[id] = b.pile;
  }
  return out;
}

/** The template to the unit art it wears. */
export async function bindingsAlias(pack: PackSource): Promise<Record<string, string>> {
  return (await readBindings(pack)).alias;
}

/** The same art, asked for under the ruleset's own ids, at the scale and with the wrecks the bindings name. */
export const withBindings = (skins: AltSkins, b: ArtBindings): AltSkins => ({ ...skins, alias: b.alias, scale: b.scale, wreck: b.wreck, turn: b.turn, offset: b.offset, stretch: b.stretch, tint: b.tint, muzzle: b.muzzle, pile: b.pile, noModel: b.noModel });

/** The skins a 2050 game plays with: the art under the ruleset's ids, at the bindings' scale, with their wrecks. Every 2050 entry point (the direct `?game=2050&mapseed=`, the main menu's shell) uses this, so none can draw the art at 1 again. */
export async function skinsFromRules(skins: AltSkins, rulesPack: PackSource): Promise<AltSkins> {
  return withBindings(skins, await readBindings(rulesPack));
}

/** The same art, asked for under the ruleset's own ids. */
export const withAlias = (skins: AltSkins, alias: Readonly<Record<string, string>>): AltSkins => ({ ...skins, alias });

/** What `startNative2050` needs of the App. */
export interface NativeHost2050 {
  altSkins: AltSkins | null;
  beginRulesSkirmishOn(source: ContentSource, mapId: string, params: URLSearchParams): Promise<void>;
  showMapIdentity?(text: string, logicHash: string): void;
}

/** The map the 2050 game plays when the URL names none: a small 2-player map from this seed (`?mapseed=<n>` plays another; `&mapsettings={"players":4}` more players). */
export const DEFAULT_MAP_SEED = 12;

/** What `startNative2050` reads from outside; each has a default for the page, and a test passes its own. */
export interface NativeDeps {
  rulesPack?: PackSource;
  skinPack?: PackSource;
  generate?: (settings: MapGenSettingsV0, palette: string, mapId: string) => Promise<GeneratedMapResult>;
  set?: { label: string; namespace: string; layout: PackLayout };
  /** The theme's art for a scenario page (theme2050/index.ts `scenarioArt2050`); without it the buttons are the strings' labelled tiles. */
  art?: (rules: PackContentSource, rulesPack: PackSource) => Promise<ThemedArt | null>;
}

/** The buttons read the ruleset's own strings, so they carry the names and tooltips of the faction documents, not raw ids. */
async function attachUiDocs(source: NativeSource, rules: PackContentSource, rulesPack: PackSource): Promise<void> {
  try {
    const strings = JSON.parse(new TextDecoder().decode(await rulesPack.read('ui/strings/en.json'))) as UiStringsV0;
    const commands = ((await rules.buildRules())['commands']?.entries ?? []) as { id: string; action: string }[];
    source.ui = nativeUiDocs(strings, commands);
  } catch { /* a ruleset pack without strings keeps the labelled tiles */ }
}

/** What `startScenario2050` needs of the App. */
export interface ScenarioHost2050 {
  altSkins: AltSkins | null;
  /** The scenario file `id` names (its path under `packages/sim/scenarios`, or its own dotted id), or null. */
  scenarioText(id: string): Promise<{ id: string; text: string } | null>;
  beginScenarioOn(source: ContentSource, watch: ScenarioWatch, mapId: string | null, art?: ThemedArt): Promise<void>;
}

/** The 2050 theme's button art: the book of the ruleset's commands with the icon index's pictures, and the source that draws them (theme2050/rulesBook.ts, icons.ts). */
export interface ThemedArt { book: CameoBook; images: CameoImages }

/**
 * `?game=2050&scenario=<id>` (docs/plans/2050-faction-identity.md section 12, the FI-9 check): the scenario plays in the page on the game's ruleset, art and HUD. A scenario on a
 * `{ ref, logicHash }` map gets that map from the committed map sources (compiled in the map worker, as `npm run scenario --map-refs` does); a synthetic one is drawn on the plain ground.
 */
export async function startScenario2050(app: ScenarioHost2050, params: URLSearchParams, skins: AltSkins, deps: NativeDeps = {}): Promise<void> {
  const [{ UrlMapPackSource, genericSkinSource, installGenericLook }, maps, games, contentSet] = await Promise.all([
    import('./placeholder2050'), deps.generate === undefined ? import('../maps/client') : null, deps.set === undefined ? import('../content/games') : null, deps.set === undefined ? import('@threat-command/client/content/contentSet') : null,
  ]);
  const wanted = params.get('scenario') as string;
  const found = await app.scenarioText(wanted);
  if (found === null) throw new Error(`?scenario=${wanted}: no scenario file of that name`);
  const set = deps.set ?? (contentSet!.hasActiveContentSet() ? contentSet!.activeContentSet() : games!.ensureContentSet(params));
  const rulesPack = deps.rulesPack ?? new UrlMapPackSource(bundledRulesFiles());
  app.altSkins = await skinsFromRules(skins, rulesPack);
  const rules = nativeRulesSource(set.label, set.layout, rulesPack);
  const source = new NativeSource(`${set.label} (scenario)`, set.layout, deps.skinPack ?? genericSkinSource(), rules);
  await attachUiDocs(source, rules, rulesPack);
  // the shortcut column, the promotion cards and the bar draw the renders, as in the shell's game; the labelled tiles were all a scenario page showed
  const art = deps.art === undefined ? null : await deps.art(rules, rulesPack);
  const parsed = parseScenario(found.text);
  if (!parsed.scenario) throw new Error(`scenario ${found.id} is invalid: ${parsed.errors.map((e) => `${e.path} ${e.message}`).join('; ')}`);
  const refs: Record<string, ScenarioRefMap> = {};
  let mapId: string | null = null;
  for (const r of mapRefsOf(parsed.scenario.map)) {
    const lib = await maps!.librarySourceByRef(r.ref);
    if (lib === null) throw new Error(`scenario ${found.id} names the map ${r.ref}, which this build does not have`);
    const result = await maps!.compileSourceInWorker(lib.files, lib.palette);
    mapId = source.add(result);
    refs[r.ref] = { map: (await source.mapForSim(mapId) as { map: MapPackInput }).map, logicHash: result.logicHash };
  }
  installGenericLook(mapId === null ? null : source);
  await app.beginScenarioOn(source, { id: found.id, text: found.text, ...(Object.keys(refs).length > 0 ? { refs } : {}) }, mapId, art ?? undefined);
}

export async function startNative2050(app: NativeHost2050, params: URLSearchParams, skins: AltSkins, deps: NativeDeps = {}): Promise<void> {
  const [{ UrlMapPackSource, genericSkinSource, installGenericLook, PLACEHOLDER_BIOME }, maps, games, contentSet] = await Promise.all([
    import('./placeholder2050'), deps.generate === undefined ? import('../maps/client') : null, deps.set === undefined ? import('../content/games') : null, deps.set === undefined ? import('@threat-command/client/content/contentSet') : null,
  ]);
  const set = deps.set ?? (contentSet!.hasActiveContentSet() ? contentSet!.activeContentSet() : games!.ensureContentSet(params));
  let rulesPack = deps.rulesPack ?? new UrlMapPackSource(bundledRulesFiles());
  // dev server only (docs/plans/base-shield.md "Running the open map"): `?openmap=1` plays the open-map variant of the ruleset the dev server builds; a production build holds none of this
  if (import.meta.env.DEV && deps.rulesPack === undefined && params.get('openmap') === '1') rulesPack = (await import('./openPack')).openPackSource(UrlMapPackSource, Object.keys(bundledRulesFiles()));
  const skinPack = deps.skinPack ?? genericSkinSource();
  const generate = deps.generate ?? maps!.generateMapInWorker;
  app.altSkins = await skinsFromRules(skins, rulesPack);
  const seedParam = params.get('mapseed') ?? String(DEFAULT_MAP_SEED);
  const seed = Number(seedParam);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error(`?mapseed=${seedParam} is not a seed (an integer 0..4294967295)`);
  const size = params.get('mapsize');
  const more = params.get('mapsettings');
  const extra = more === null ? {} : (JSON.parse(more) as Record<string, unknown>);
  // no ?mapsize= : the size that suits the player count (2 players Medium, 3 or 4 Large, 5 or more Huge), unless &mapsettings= names one
  const players = typeof extra['players'] === 'number' ? extra['players'] : 2;
  const sizeId = size === 'S' || size === 'M' || size === 'L' || size === 'XL' ? size : defaultSizeFor(players);
  const tag = `-${sizeId.toLowerCase()}${more === null ? '' : `-${[...more].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7).toString(16)}`}`;
  const settings = { schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed, biome: PLACEHOLDER_BIOME, roads: 'some', size: sizeId, ...extra } as MapGenSettingsV0;
  // the game's palette is named like its namespace (content/maps/palettes/<namespace>.json): the supply docks and approach-path labels of its ruleset
  const result = await generate(settings, set.namespace, `${set.namespace}.seed-${seed}${tag}`);
  const rules = nativeRulesSource(set.label, set.layout, rulesPack);
  const source = new NativeSource(`${set.label} (generated map)`, set.layout, skinPack, rules);
  await attachUiDocs(source, rules, rulesPack);
  const id = source.add(result);
  app.showMapIdentity?.(`map ${id} · seed ${seed} · generated in ${result.ms.generate} ms, compiled in ${result.ms.compile} ms`, result.logicHash);
  installGenericLook(source);
  await app.beginRulesSkirmishOn(source, id, params);
}

export type { FetchLike };
