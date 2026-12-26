// The content set of a game: what the page needs to know about the game it is playing, as data (docs/formats/content-set.md, docs/plans/two-paths.md section 5.2 and 6.2). It is read
// from a game manifest (`content/games/<id>.json`, `gen.game/0`), so the engine names no game: the pack directories, the id namespace, the roster, the default map, the sides the
// setup offers and the UI kind are all fields of the manifest, never literals of the page.

import { qualify } from './ids';

/** The three packs a game's data lives in, by directory name: the ruleset, the maps and the skin (models, textures, sounds, UI documents). */
export interface PackLayout {
  readonly rules: string;
  readonly maps: string;
  readonly skin: string;
}

/** An entry of an explicit side list: the key the page and the URL know it by (default: the faction id) and the ruleset faction. Label and family come from the ruleset. */
export interface SideEntry { readonly key?: string; readonly faction: string }

/** `'ruleset'` offers every playable faction of the ruleset in its order; a list offers exactly those factions in that order. */
export type SideSpec = 'ruleset' | readonly SideEntry[];

/**
 * A skirmish mode the game offers per player (`setup.modes`; P5 of docs/plans/2050-originality.md): `key` is what the setup and a save call it, `label` what the person reads, `upgrade` the player
 * upgrade the sim grants at the start (the faction data hangs the bonuses on it). Absent in a game without modes (Zero Hour): the setup shows no Mode control.
 */
export interface ModeEntry { readonly key: string; readonly label: string; readonly upgrade: string }

/** The mode table the sim is given (`SkirmishSetup.modeUpgrades`): each mode key to the player upgrade it grants. */
export const modeUpgradeTable = (modes: readonly ModeEntry[]): Record<string, string> => Object.fromEntries(modes.map((m) => [m.key, m.upgrade]));

/**
 * A general a faction offers (`setup.generals`; docs/plans/2050-generals-build.md section 5): `key` is what the setup and a save call it, `faction` the ruleset faction that may take it, `label` what
 * the person reads, `upgrade` the player upgrade the sim grants at the start (owning it from tick 0 is what makes a player that general). Standard is no entry (no upgrade), and `random` is reserved.
 */
export interface GeneralEntry { readonly key: string; readonly faction: string; readonly label: string; readonly upgrade: string }

/** The general table the sim is given (`SkirmishSetup.generalUpgrades`): each general key to the player upgrade it grants. */
export const generalUpgradeTable = (generals: readonly GeneralEntry[]): Record<string, string> => Object.fromEntries(generals.map((g) => [g.key, g.upgrade]));

export type UiKind = 'wnd' | 'html';

export interface ContentSet {
  /** The game's id (`zh`, `test-native`). */
  readonly id: string;
  readonly label: string;
  /** The namespace of the game's ruleset ids (`zh` for `zh.AmericaTankCrusader`). */
  readonly namespace: string;
  readonly layout: PackLayout;
  /** The roster file stem (`content/rosters/<roster>.json`) a match plays, or null for no roster filter. */
  readonly roster: string | null;
  /** `?roster=<alias>` to a roster file stem. */
  readonly rosterAliases: Readonly<Record<string, string>>;
  /** The map the setup screens select first: a full map id, or null for the first the map list offers. */
  readonly defaultMap: string | null;
  readonly sides: SideSpec;
  /** The skirmish modes a player picks from, in the order the setup lists them; empty for a game without modes. The first is the default. */
  readonly modes: readonly ModeEntry[];
  /** The generals a faction offers (Standard is no entry); empty for a game without generals. A faction with entries here takes a general and no mode. */
  readonly generals: readonly GeneralEntry[];
  /** The UI the game starts in: `wnd` is a game that brings EA-style `.wnd` layouts; everything else uses the HTML UI. `?ui=` overrides it. */
  readonly ui: { readonly kind: UiKind; readonly fallback: 'html' };
  /** How the front door offers the game: a `card`, or `none` (reachable by neither card nor `?game=`: a game the page cannot boot yet, such as the headless test game). */
  readonly frontDoor: 'card' | 'none';
  /** The camera's height limits above the ground, or null for each to keep Zero Hour's (`MinCameraHeight` 120, `MaxCameraHeight` 310). */
  readonly camera: { readonly minHeight: number | null; readonly maxHeight: number | null };
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

function need(cond: boolean, id: string, what: string): void {
  if (!cond) throw new Error(`game manifest ${id}: ${what}`);
}

const str = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** Reads the fields of a `gen.game/0` manifest the page uses. Throws a message that names the manifest and the field. */
export function contentSetOf(manifest: unknown): ContentSet {
  need(isRec(manifest), '?', 'is not an object');
  const m = manifest as Rec;
  const id = m.id;
  need(str(id), '?', 'has no id');
  const gid = id as string;
  need(m.schema === 'gen.game/0', gid, `schema is ${JSON.stringify(m.schema)}, not "gen.game/0"`);
  need(str(m.label), gid, 'has no label');
  need(str(m.namespace) && /^[a-z][a-z0-9]*$/.test(m.namespace as string), gid, 'namespace must be lower-case letters and digits');
  need(isRec(m.packs) && str(m.packs.rules) && str(m.packs.maps) && str(m.packs.skin), gid, 'packs must name the rules, maps and skin pack directories');
  const packs = m.packs as Rec;
  const ui = isRec(m.ui) ? m.ui : {};
  need(ui.kind === undefined || ui.kind === 'wnd' || ui.kind === 'html', gid, 'ui.kind must be "wnd" or "html"');
  const setup = isRec(m.setup) ? m.setup : {};
  let sides: SideSpec = 'ruleset';
  if (setup.sides !== undefined && setup.sides !== 'ruleset') {
    need(Array.isArray(setup.sides) && setup.sides.every((s) => isRec(s) && str(s.faction) && (s.key === undefined || str(s.key))), gid, 'setup.sides must be "ruleset" or a list of { key?, faction }');
    sides = (setup.sides as Rec[]).map((s) => (s.key === undefined ? { faction: s.faction as string } : { key: s.key as string, faction: s.faction as string }));
  }
  let modes: ModeEntry[] = [];
  if (setup.modes !== undefined) {
    need(Array.isArray(setup.modes) && setup.modes.every((x) => isRec(x) && str(x.key) && str(x.label) && str(x.upgrade)), gid, 'setup.modes must be a list of { key, label, upgrade }');
    modes = (setup.modes as Rec[]).map((x) => ({ key: x.key as string, label: x.label as string, upgrade: x.upgrade as string }));
    need(new Set(modes.map((x) => x.key)).size === modes.length && !modes.some((x) => x.key === 'random'), gid, 'setup.modes keys must be unique and none may be "random" (the setup\'s own pick)');
  }
  let generals: GeneralEntry[] = [];
  if (setup.generals !== undefined) {
    need(Array.isArray(setup.generals) && setup.generals.every((x) => isRec(x) && str(x.key) && str(x.faction) && str(x.label) && str(x.upgrade)), gid, 'setup.generals must be a list of { key, faction, label, upgrade }');
    generals = (setup.generals as Rec[]).map((x) => ({ key: x.key as string, faction: x.faction as string, label: x.label as string, upgrade: x.upgrade as string }));
    need(new Set(generals.map((x) => x.key)).size === generals.length && !generals.some((x) => x.key === 'random' || x.key === 'standard'), gid, 'setup.generals keys must be unique and none may be "random" or "standard" (the setup\'s own picks)');
  }
  const aliases: Record<string, string> = {};
  if (m.rosterAliases !== undefined) {
    need(isRec(m.rosterAliases) && Object.values(m.rosterAliases).every(str), gid, 'rosterAliases must map names to roster file stems');
    Object.assign(aliases, m.rosterAliases);
  }
  need(m.roster === undefined || str(m.roster), gid, 'roster must be a file stem');
  need(m.frontDoor === undefined || m.frontDoor === 'card' || m.frontDoor === 'none', gid, 'frontDoor must be "card" or "none"');
  need(setup.defaultMap === undefined || str(setup.defaultMap), gid, 'setup.defaultMap must be a map id');
  const cam = isRec(m.camera) ? m.camera : {};
  const height = (v: unknown): boolean => v === undefined || (typeof v === 'number' && Number.isFinite(v) && v > 0);
  need(height(cam.minHeight) && height(cam.maxHeight), gid, 'camera.minHeight and camera.maxHeight must be positive numbers');
  need(cam.minHeight === undefined || cam.maxHeight === undefined || (cam.minHeight as number) < (cam.maxHeight as number), gid, 'camera.minHeight must be below camera.maxHeight');
  return {
    id: gid, label: m.label as string, namespace: m.namespace as string,
    layout: { rules: packs.rules as string, maps: packs.maps as string, skin: packs.skin as string },
    roster: (m.roster as string | undefined) ?? null, rosterAliases: aliases,
    defaultMap: (setup.defaultMap as string | undefined) ?? null, sides, modes, generals,
    ui: { kind: (ui.kind as UiKind | undefined) ?? 'html', fallback: 'html' },
    frontDoor: (m.frontDoor as 'card' | 'none' | undefined) ?? 'card',
    camera: { minHeight: (cam.minHeight as number | undefined) ?? null, maxHeight: (cam.maxHeight as number | undefined) ?? null },
  };
}

/** A map id as the URL gives it: a bare slug is a map of this game's namespace, an id with a dot is taken as it is. */
export function mapIdOf(content: ContentSet, raw: string): string {
  return qualify(content.namespace, raw);
}

let active: ContentSet | null = null;

/** The content set the page is playing. Set once, when the page decides which game it is (the front door, or the default). */
export function setActiveContentSet(c: ContentSet | null): void {
  active = c;
}

export function activeContentSet(): ContentSet {
  if (active === null) throw new Error('no content set is active: the page has not chosen a game yet');
  return active;
}

/** Whether a content set is active (code that can run before the game is chosen asks first). */
export function hasActiveContentSet(): boolean {
  return active !== null;
}
