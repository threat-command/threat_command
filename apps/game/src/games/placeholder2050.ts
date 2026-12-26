// The 2050 card's placeholder (docs/plans/two-paths.md TP1, section 6.1): the engine's own fixture skirmish (its rules, AI plans and map are synthetic) with the committed Sabre
// pilot model drawn on the fixture tank. It reads nothing of Zero Hour: the pack comes from this repo (`content/packs/u2050-argent-pilot`, bundled by Vite as asset URLs),
// and the App is told not to probe or open the Zero Hour data endpoint at all.
import { PackNotFoundError } from '@threat-command/packs';
import type { PackSource } from '@threat-command/packs';
import { openPackSource } from '@threat-command/client/data/unitSource';
import type { LoadedUnit } from '@threat-command/client/data/unitSource';
import type { ContentSource } from '../data/contentSource';
import type { AltSkins } from './altSkins';
import { setLookDataSource, lookData } from '@threat-command/client/look/lookData';
import { fxDataSource, setFxDataSource } from '../render/fx/fxData';
import { setWeaponKinds } from '../audio/weaponSounds';
import { readSkinDoc } from '../data/skinDocPaths';
import { propArtFromDownloader } from '../render/propArt';

export type { AltSkins } from './altSkins';

const PACK_DIR = '../../../../content/packs/u2050-argent-pilot/';
const PACK_FILES = import.meta.glob('../../../../content/packs/u2050-argent-pilot/**/*', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

/** Fixture templates that wear the Sabre, to the pilot pack's unit id. */
export const SABRE_ALIAS: Readonly<Record<string, string>> = { 'fx.Tank': 'u2050.Sabre', 'fx.HeavyTank': 'u2050.Sabre' };

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

/** A pack read through Vite's asset URLs: `files` maps a pack-relative path to a function that resolves to its URL. */
export class UrlMapPackSource implements PackSource {
  constructor(
    private readonly files: Readonly<Record<string, () => Promise<string>>>,
    private readonly fetchImpl: FetchLike = (u) => (globalThis as unknown as { fetch: FetchLike }).fetch(u),
  ) {}

  async read(path: string): Promise<Uint8Array> {
    const url = this.files[path];
    if (url === undefined) throw new PackNotFoundError(path);
    const res = await this.fetchImpl(await url());
    if (!res.ok) throw new Error(`pack read ${path}: HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }

  async has(path: string): Promise<boolean> { return this.files[path] !== undefined; }
}

/** The bundled pilot pack's files keyed by pack-relative path (`models/sabre.glb`). */
export function bundledPilotFiles(): Record<string, () => Promise<string>> {
  const out: Record<string, () => Promise<string>> = {};
  for (const [key, load] of Object.entries(PACK_FILES)) if (key.startsWith(PACK_DIR)) out[key.slice(PACK_DIR.length)] = load;
  return out;
}

export function sabreSkins(files: Readonly<Record<string, () => Promise<string>>> = bundledPilotFiles(), fetchImpl?: FetchLike): AltSkins {
  let source: ReturnType<typeof openPackSource> | null = null;
  return {
    label: '2050 preview (Sabre pilot model)',
    alias: SABRE_ALIAS,
    async load(id: string): Promise<LoadedUnit> {
      source ??= openPackSource('2050 pilot pack', new UrlMapPackSource(files, fetchImpl));
      return (await source).load(id);
    },
  };
}

/**
 * The Sabre (and any unit the fixture binds) read through the content downloader (DS-3): `ContentSource.loadUnit` fetches a unit's group the first time the unit is asked for, and
 * `prefetch` is the build-button call. Returns null when no shipped release is served on this origin or `?content=bundled` asks for the committed pilot pack.
 */
export async function downloadedSkins(params: URLSearchParams): Promise<AltSkins | null> {
  if (params.get('content') === 'bundled') return null;
  const [{ sharedContent2050 }, { knownGames }] = await Promise.all([import('../content/content2050'), import('../content/manifests')]);
  const set = knownGames().get('2050');
  if (set === undefined) return null;
  const content = await sharedContent2050(set.layout);
  if (content === null) return null;
  (window as unknown as { __content2050?: unknown }).__content2050 = content; // the QA readers (requests, stats) and the console
  return {
    label: `${content.source.label}, ${content.storeLabel}`,
    alias: SABRE_ALIAS,
    load: (id, priority) => content.source.loadUnit(id, priority),
    demand: (units) => content.source.demandUnits(units),
    prefetch: (id) => { void content.source.prefetchUnit(id).catch(() => {}); },
    bytesOf: (id) => content.source.groupInfo(id)?.bytes ?? 0,
    groupOf: (id) => content.source.groupInfo(id)?.group ?? id,
    preload: (ids, onProgress) => content.source.preloadUnits(ids, onProgress),
    props: propArtFromDownloader(content.downloader),
  };
}

/** What `start2050` needs of the App (the real one satisfies it; the test passes a recorder). */
export interface Host2050 {
  altSkins: AltSkins | null;
  beginFixtureSkirmish(params: URLSearchParams): Promise<void>;
  /** The fixture skirmish on a map a `ContentSource` supplies (MK-4); absent in a recorder that only checks the default path. */
  beginFixtureSkirmishOn?(source: ContentSource, mapId: string, params: URLSearchParams): Promise<void>;
  /** Shows the identity of the map being played (`?debug`). */
  showMapIdentity?(text: string, logicHash: string): void;
  /** A skirmish on the game's own ruleset (TP4/TP5): present in the App, absent in a recorder that only checks the placeholder path. */
  beginRulesSkirmishOn?(source: ContentSource, mapId: string, params: URLSearchParams): Promise<void>;
  /** `?scenario=<id>`: a scenario watched on the game's own ruleset and art (FI-9); absent in a recorder. */
  scenarioText?(id: string): Promise<{ id: string; text: string } | null>;
  beginScenarioOn?(source: ContentSource, watch: import('../sim/protocol').ScenarioWatch, mapId: string | null, art?: import('./native2050').ThemedArt): Promise<void>;
  /** Plays the 2050 audio pack (content/packs/u2050-audio) as the whole sound catalogue; absent in a recorder. */
  useSkinAudioOnly?(): Promise<void>;
}

/**
 * The skin pack the generated maps and the 2050 look read: the engine's generic pack (`content/packs/engine-generic`: the generic terrain, the look documents, the FX textures) with the
 * 2050 temperate world pack (`content/packs/u2050-world`: CC0 terrain tiles and road atlases) over it. Both are bundled by Vite as asset URLs.
 */
const GENERIC_DIR = '../../../../content/packs/engine-generic/';
const WORLD_DIR = '../../../../content/packs/u2050-world/';
const GENERIC_FILES = import.meta.glob('../../../../content/packs/{engine-generic,u2050-world}/**/*', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

/** The world pack's terrain list lives beside the generic one; a read of `terrain/types.json` answers both lists as one (a map of either biome finds its types). */
const WORLD_TYPES = 'terrain/types.u2050.json';

export function genericSkinFiles(): Record<string, () => Promise<string>> {
  const out: Record<string, () => Promise<string>> = {};
  for (const [key, load] of Object.entries(GENERIC_FILES)) {
    if (key.startsWith(GENERIC_DIR)) out[key.slice(GENERIC_DIR.length)] = load;
    else if (key.startsWith(WORLD_DIR)) { const rel = key.slice(WORLD_DIR.length); out[rel === 'terrain/types.json' ? WORLD_TYPES : rel] = load; }
  }
  return out;
}

/** `PackSource` over the bundled skin files, answering `terrain/types.json` with the generic and the world lists joined. */
export class GenericSkinSource extends UrlMapPackSource {
  override async read(path: string): Promise<Uint8Array> {
    const bytes = await super.read(path);
    if (path !== 'terrain/types.json' || !(await this.has(WORLD_TYPES))) return bytes;
    const a = JSON.parse(new TextDecoder().decode(bytes)) as { schema: string; types: { id: string }[] };
    const b = JSON.parse(new TextDecoder().decode(await super.read(WORLD_TYPES))) as { types: { id: string }[] };
    return new TextEncoder().encode(JSON.stringify({ ...a, types: [...a.types, ...b.types].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)) }));
  }
}

/** The generic skin pack as a `PackSource`. */
export function genericSkinSource(fetchImpl?: FetchLike): GenericSkinSource { return new GenericSkinSource(genericSkinFiles(), fetchImpl); }

let installedLook: object | null = null;

/**
 * Gives the look subsystems and the FX the engine-generic skin documents (docs/plans/two-paths.md TP4 WP-4D): sky, clouds, light map, water, the FX set and the scorch sheet, all from
 * `content/packs/engine-generic`, so a 2050 game looks complete without any Zero Hour art. `maps` answers a map's `look.json` (the generated maps' look); `null` before one exists.
 * Leaves alone a data source the opened game content already registered (the downloaded 2050 content carries its own look documents).
 */
export function installGenericLook(maps: { loadMap(id: string, objects: boolean): Promise<{ look: unknown }> } | null, fetchImpl?: FetchLike): void {
  const skin = genericSkinSource(fetchImpl);
  const source = {
    isOpen: true,
    skinDoc: (doc: string, key?: string): Promise<unknown | null> => readSkinDoc(skin, doc, key),
    skinFile: async (path: string): Promise<Uint8Array | null> => ((await skin.has(path)) ? skin.read(path) : null),
    mapLook: async (id: string): Promise<never | null> => (maps === null ? null : ((await maps.loadMap(id, false)).look as never)),
  };
  if (!lookData.available || installedLook !== null) setLookDataSource(source);
  const fx = fxDataSource();
  if (fx === null || !fx.isOpen || installedLook !== null) setFxDataSource(source);
  installedLook = source;
  // which kind of weapon each 2050 weapon is: the stand-in shot sounds are chosen by it (the fire and impact FX are, in fx/objects.json)
  void skin.has('weapon-kinds.json').then(async (has) => { if (has) setWeaponKinds(JSON.parse(new TextDecoder().decode(await skin.read('weapon-kinds.json')))); }).catch(() => undefined);
}

/** The palette the 2050 placeholder's maps are made for: the sim's fixture game, until the 2050 ruleset (and its palette) exists. */
export const PLACEHOLDER_PALETTE = 'fixture';

/** The biome a 2050 game's generated maps are painted with (CC0 temperate terrain, `content/packs/u2050-world`); `&mapsettings={"biome":"generic.temperate"}` picks the engine's plain one. */
export const PLACEHOLDER_BIOME = 'u2050.temperate';

/**
 * Starts the 2050 game. By default a skirmish on the u2050 ruleset on a generated map (native2050.ts); with `&rules=fixture` the placeholder: the fixture skirmish, wearing the Sabre. Never touches the Zero Hour data (the App is built with `probeDev: false`, and no `open*` call is made here).
 * `?mapseed=<n>` plays it on a map generated from that seed in the map worker (`&mapsize=S|M|L|XL`), `?mapcore=<slug>` on a committed core map (content/maps/core/<slug>), and with
 * neither it is the fixture's own flat map. Both map choices go through a `ContentSource` (`GeneratedMapsSource`), as every other map does.
 */
export async function start2050(app: Host2050, params: URLSearchParams, given?: AltSkins): Promise<void> {
  // the 2050 game's own sounds (content/packs/u2050-audio): voices, weapons, hits and deaths; without them every cue was a stand-in
  void app.useSkinAudioOnly?.().catch(() => undefined);
  const skins = given ?? (await downloadedSkins(params)) ?? sabreSkins();
  app.altSkins = skins;
  // WP-4F: `?game=2050` opens the 2050 main menu (ui/theme2050) on the real App; a link with a direct-start parameter (`mapseed=`, `rules=fixture` ...) starts a game at once, as before
  if ('uiHost' in app) {
    // `?scenario=<id>` plays that scenario on the game's own art and HUD (no menu, no skirmish)
    if (params.has('scenario') && app.scenarioText !== undefined && app.beginScenarioOn !== undefined) {
      const [{ startScenario2050 }, { applyScenarioTheme, scenarioArt2050 }] = await Promise.all([import('./native2050'), import('../ui/theme2050')]);
      // the HUD it shows (the shortcut column, the promotion cards) in the theme's look and with its art, as the shell's game has them: before, the cards and the column were labelled dark tiles
      applyScenarioTheme();
      await startScenario2050(app as never, params, skins, { art: scenarioArt2050 });
      return;
    }
    const { opensShell, startShell2050 } = await import('../ui/theme2050');
    if (opensShell(params)) { await startShell2050(app as never, params, skins); return; }
    // `?mapseed=` / `?mapcore=` start at once, on the shell's own start so the page has the 2050 theme and HUD
    const { isDirectMapStart, directSetup } = await import('../ui/theme2050/directStart');
    if (isDirectMapStart(params)) {
      const [shell, { coreMeta }, { activeContentSet }] = await Promise.all([startShell2050(app as never, params, skins), import('../maps/client'), import('@threat-command/client/content/contentSet')]);
      await shell.start(await directSetup(params, async (slug) => (await coreMeta(slug)).players, activeContentSet().generals), null);
      return;
    }
  }
  // the game plays its own ruleset (content/packs/u2050-rules) on a generated map; `&rules=fixture` keeps the placeholder (the sim's fixture skirmish wearing the Sabre) for comparison
  if (params.get('rules') !== 'fixture' && app.beginRulesSkirmishOn !== undefined) {
    const { startNative2050 } = await import('./native2050');
    await startNative2050(app as Required<Pick<Host2050, 'beginRulesSkirmishOn'>> & Host2050, params, skins);
    return;
  }
  installGenericLook(null);
  const seedParam = params.get('mapseed');
  const core = params.get('mapcore');
  if ((seedParam === null && core === null) || app.beginFixtureSkirmishOn === undefined) {
    await app.beginFixtureSkirmish(params);
    return;
  }
  const { generateMapInWorker, compileCoreInWorker } = await import('../maps/client');
  const { GeneratedMapsSource } = await import('../data/generatedMaps');
  const { activeContentSet, hasActiveContentSet } = await import('@threat-command/client/content/contentSet');
  const { ensureContentSet } = await import('../content/games');
  const set = hasActiveContentSet() ? activeContentSet() : ensureContentSet(params);
  const size = params.get('mapsize');
  let result;
  if (seedParam !== null) {
    const seed = Number(seedParam);
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error(`?mapseed=${seedParam} is not a seed (an integer 0..4294967295)`);
    // `&mapsettings={"players":4,"symmetry":"mirror-xy","water":"river"}` adds any other generator setting (docs/plans/maps-2050.md 4.2)
    const more = params.get('mapsettings');
    const extra = more === null ? {} : (JSON.parse(more) as Record<string, unknown>);
    const tag = `${size === null ? '' : `-${size.toLowerCase()}`}${more === null ? '' : `-${[...more].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0, 7).toString(16)}`}`;
    result = await generateMapInWorker({ schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed, biome: PLACEHOLDER_BIOME, roads: 'some', ...(size === 'S' || size === 'M' || size === 'L' || size === 'XL' ? { size } : {}), ...extra }, PLACEHOLDER_PALETTE, `${set.namespace}.seed-${seed}${tag}`);
  } else {
    result = await compileCoreInWorker(core as string, PLACEHOLDER_PALETTE);
  }
  const source = new GeneratedMapsSource(`${set.label} generated maps`, set.layout, genericSkinSource());
  const id = source.add(result);
  installGenericLook(source);
  app.showMapIdentity?.(`map ${id} · ${seedParam !== null ? `seed ${seedParam}` : `core ${core}`} · generated in ${result.ms.generate} ms, compiled in ${result.ms.compile} ms`, result.logicHash);
  await app.beginFixtureSkirmishOn(source, id, params);
}
