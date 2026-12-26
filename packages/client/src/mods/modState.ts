// The mod app's stored state: one `gen.modstate/0` document per game (docs/formats/modstate.md, plan docs/plans/mod-app.md 3.5, decision MOD-D4).
// Profiles are `gen.overlay/1` documents; everything else (favourites, history, undo versions, the screen settings) rides beside them.
//
// This file is imported by the Vite dev store (`dev/overlayStorePlugin.ts`) through a relative `.ts` path, which Vite compiles for Node. So it holds no
// runtime import from a bare package specifier: the overlay validator is passed in (`validateOverlay` from @threat-command/packs), and the types below are erased.
// Pure: no DOM, no Node.

import type { OverlayIssue, OverlayV1 } from '@threat-command/packs';

export const MODSTATE_SCHEMA = 'gen.modstate/0' as const;
/** Oldest history entries are dropped above this. */
export const HISTORY_CAP = 500;
/** The undo versions History can restore (plan 7 item 56). */
export const VERSIONS_CAP = 50;
/** `game` of a state: the content set id (`zh`, `2050`). */
export const MOD_GAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

export const HISTORY_KINDS = ['edit', 'bulk', 'reset', 'import', 'export', 'profile'] as const;
export type ModHistoryKind = (typeof HISTORY_KINDS)[number];
export const DENSITIES = ['compact', 'comfortable'] as const;
export type ModDensity = (typeof DENSITIES)[number];

export interface ModProfile {
  overlay: OverlayV1;
  /** ISO 8601 time of the last change. */
  updatedAt: string;
}

export interface ModHistoryEntry {
  at: string;
  kind: ModHistoryKind;
  title: string;
  detail: string;
  /** The profile (overlay id) it happened in, or null for an entry about no profile. */
  profile: string | null;
  /** How many field changes the step made (0 for a step that changes none). */
  changes: number;
  /** `stackHash` of the profile's overlay after the step, when a version of it is kept in `versions`. */
  stackHash?: string;
}

/** A restorable earlier version of a profile's overlay. */
export interface ModVersion {
  hash: string;
  profile: string;
  at: string;
  overlay: OverlayV1;
}

export interface ModSettings {
  density: ModDensity;
  /** Column ids shown in the grid, in display order. */
  visible: string[];
  filtersOpen: boolean;
  inspectOpen: boolean;
  bulkOpen: boolean;
  /** Show every object, not only the content set's roster. */
  allObjects: boolean;
  /** Group digits with commas in the grid. */
  thousands: boolean;
  /** Confirm destructive actions (Reset unit, Reset all). */
  confirm: boolean;
  /** Retired (solar.io, 2026-11-15, Q4): a mod edit never changes a running game. Old files may still carry it; it is read, ignored and not written again. */
  live?: boolean;
  /** Mark modified cells amber (Forge's "Highlight modified cells"). Absent is on. */
  highlight?: boolean;
}

export interface ModState {
  schema: typeof MODSTATE_SCHEMA;
  game: string;
  /** Counts saves: the optimistic-concurrency token of the stores (0 = never saved). */
  rev: number;
  /** The profile (overlay id) the game plays; null is Vanilla. */
  active: string | null;
  profiles: ModProfile[];
  /** Object ids pinned on the Favorites screen. */
  favorites: string[];
  history: ModHistoryEntry[];
  versions: ModVersion[];
  settings: ModSettings;
}

export interface ModStateIssue {
  /** JSON path inside the document (`settings.density`, `profiles[1].overlay`). */
  at: string;
  message: string;
}

export function defaultSettings(visible: readonly string[] = []): ModSettings {
  return { density: 'compact', visible: [...visible], filtersOpen: true, inspectOpen: true, bulkOpen: false, allObjects: false, thousands: true, confirm: true };
}

/** A new state for a game: Vanilla, no profiles. */
export function emptyModState(game: string, visible: readonly string[] = []): ModState {
  return { schema: MODSTATE_SCHEMA, game, rev: 0, active: null, profiles: [], favorites: [], history: [], versions: [], settings: defaultSettings(visible) };
}

export const profileOf = (state: ModState, id: string | null): ModProfile | null => (id === null ? null : (state.profiles.find((p) => p.overlay.id === id) ?? null));
/** The profile the game plays, or null for Vanilla (or when `active` names no profile: `validateModState` refuses that state). */
export const activeProfile = (state: ModState): ModProfile | null => profileOf(state, state.active);

// ---------------------------------------------------------------------------------------------------------
// Validation

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Every problem in a `gen.modstate/0` document (empty: valid). Unknown keys are errors at every level, as in every pack format. Each profile's and each
 * version's overlay goes through `validate` (`validateOverlay`); only its errors count here (warnings never reject).
 */
export function validateModState(doc: unknown, validate: (overlay: unknown) => OverlayIssue[]): ModStateIssue[] {
  const out: ModStateIssue[] = [];
  const bad = (at: string, message: string): void => { out.push({ at, message }); };
  if (!isRec(doc)) return [{ at: '', message: 'not a JSON object' }];
  const keysOk = (o: Rec, at: string, allowed: readonly string[]): void => {
    for (const k of Object.keys(o)) if (!allowed.includes(k)) bad(at === '' ? k : `${at}.${k}`, `unknown key "${k}"`);
  };
  const overlayOk = (o: unknown, at: string): void => {
    let issues: OverlayIssue[];
    try { issues = validate(o); } catch (e) { bad(at, e instanceof Error ? e.message : String(e)); return; }
    for (const i of issues) if (i.severity === 'error') bad(at, `${i.code}${i.at ? ` at ${i.at}` : ''}: ${i.message}`);
  };

  keysOk(doc, '', ['schema', 'game', 'rev', 'active', 'profiles', 'favorites', 'history', 'versions', 'settings']);
  if (doc.schema !== MODSTATE_SCHEMA) bad('schema', `schema is not ${MODSTATE_SCHEMA}`);
  if (typeof doc.game !== 'string' || !MOD_GAME_PATTERN.test(doc.game)) bad('game', 'game is not a content set id');
  if (typeof doc.rev !== 'number' || !Number.isInteger(doc.rev) || doc.rev < 0) bad('rev', 'rev is not a whole number of 0 or more');

  const ids = new Set<string>();
  if (!Array.isArray(doc.profiles)) bad('profiles', 'profiles is not a list');
  else doc.profiles.forEach((p: unknown, i) => {
    const at = `profiles[${i}]`;
    if (!isRec(p)) return bad(at, 'not an object');
    keysOk(p, at, ['overlay', 'updatedAt']);
    if (typeof p.updatedAt !== 'string' || !ISO.test(p.updatedAt)) bad(`${at}.updatedAt`, 'updatedAt is not an ISO 8601 time');
    overlayOk(p.overlay, `${at}.overlay`);
    const id = isRec(p.overlay) ? p.overlay.id : undefined;
    if (typeof id === 'string') {
      if (ids.has(id)) bad(`${at}.overlay.id`, `profile id "${id}" appears twice`);
      ids.add(id);
    }
  });
  if (doc.active !== null && (typeof doc.active !== 'string' || !ids.has(doc.active))) bad('active', 'active is neither null nor the id of a profile');

  if (!Array.isArray(doc.favorites) || doc.favorites.some((f) => typeof f !== 'string' || f === '')) bad('favorites', 'favorites is not a list of object ids');
  else if (new Set(doc.favorites).size !== doc.favorites.length) bad('favorites', 'favorites lists an object twice');

  if (!Array.isArray(doc.history)) bad('history', 'history is not a list');
  else {
    if (doc.history.length > HISTORY_CAP) bad('history', `history holds more than ${HISTORY_CAP} entries`);
    doc.history.forEach((h: unknown, i) => {
      const at = `history[${i}]`;
      if (!isRec(h)) return bad(at, 'not an object');
      keysOk(h, at, ['at', 'kind', 'title', 'detail', 'profile', 'changes', 'stackHash']);
      if (typeof h.at !== 'string' || !ISO.test(h.at)) bad(`${at}.at`, 'at is not an ISO 8601 time');
      if (!(HISTORY_KINDS as readonly unknown[]).includes(h.kind)) bad(`${at}.kind`, `kind is not one of ${HISTORY_KINDS.join(', ')}`);
      if (typeof h.title !== 'string') bad(`${at}.title`, 'title is not a string');
      if (typeof h.detail !== 'string') bad(`${at}.detail`, 'detail is not a string');
      if (h.profile !== null && typeof h.profile !== 'string') bad(`${at}.profile`, 'profile is neither null nor a string');
      if (typeof h.changes !== 'number' || !Number.isInteger(h.changes) || h.changes < 0) bad(`${at}.changes`, 'changes is not a whole number of 0 or more');
      if (h.stackHash !== undefined && typeof h.stackHash !== 'string') bad(`${at}.stackHash`, 'stackHash is not a string');
    });
  }

  if (!Array.isArray(doc.versions)) bad('versions', 'versions is not a list');
  else {
    if (doc.versions.length > VERSIONS_CAP) bad('versions', `versions holds more than ${VERSIONS_CAP} entries`);
    doc.versions.forEach((v: unknown, i) => {
      const at = `versions[${i}]`;
      if (!isRec(v)) return bad(at, 'not an object');
      keysOk(v, at, ['hash', 'profile', 'at', 'overlay']);
      if (typeof v.hash !== 'string' || v.hash === '') bad(`${at}.hash`, 'hash is not a string');
      if (typeof v.profile !== 'string') bad(`${at}.profile`, 'profile is not a string');
      if (typeof v.at !== 'string' || !ISO.test(v.at)) bad(`${at}.at`, 'at is not an ISO 8601 time');
      overlayOk(v.overlay, `${at}.overlay`);
    });
  }

  const s = doc.settings;
  if (!isRec(s)) bad('settings', 'settings is not an object');
  else {
    keysOk(s, 'settings', ['density', 'visible', 'filtersOpen', 'inspectOpen', 'bulkOpen', 'allObjects', 'thousands', 'confirm', 'live', 'highlight']);
    if (!(DENSITIES as readonly unknown[]).includes(s.density)) bad('settings.density', `density is not one of ${DENSITIES.join(', ')}`);
    if (!Array.isArray(s.visible) || s.visible.some((c) => typeof c !== 'string')) bad('settings.visible', 'visible is not a list of column ids');
    for (const k of ['filtersOpen', 'inspectOpen', 'bulkOpen', 'allObjects', 'thousands', 'confirm'] as const) if (typeof s[k] !== 'boolean') bad(`settings.${k}`, `${k} is not true or false`);
    if (s.live !== undefined && typeof s.live !== 'boolean') bad('settings.live', 'live is not true or false');
    if (s.highlight !== undefined && typeof s.highlight !== 'boolean') bad('settings.highlight', 'highlight is not true or false');
  }
  return out;
}

/** The issues as one line for a message or an HTTP body. */
export const describeModStateIssues = (issues: readonly ModStateIssue[]): string => issues.map((i) => (i.at === '' ? i.message : `${i.at}: ${i.message}`)).join('; ');
