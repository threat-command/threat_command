// Owner: save. After a cascade of WebGL context losses the page saves the running game, reloads, and puts the game back (docs/client/context-loss.md, "A cascade: save, reload,
// resume"). This file is the part that outlives the reload: a marker in sessionStorage (one tab, survives `location.reload()`), a cap on how often the page may do it, and the resume.

import { gameClock } from '@threat-command/client/save/format';

/** What the page leaves for its next life. */
export interface ResumeMarker {
  /** The save in the library to load. */
  id: string;
  game: string;
  /** The tick the save was taken at, for the line shown after the resume. */
  tick: number;
  /** Date.now() when the page reloaded. */
  at: number;
}

export type ResumeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const MARKER_KEY = 'gen.contextResume.v1';
const HISTORY_KEY = 'gen.contextResume.history.v1';
/** A page reloads for a cascade at most this often in `RELOAD_WINDOW_MS`: a reload that keeps losing the context must not loop. */
export const MAX_RELOADS = 2;
export const RELOAD_WINDOW_MS = 10 * 60_000;
/** A marker older than this is a stale one from a tab that never came back (the save stays in the library). */
export const MARKER_MAX_AGE_MS = 5 * 60_000;

/** `sessionStorage`, or null where the browser refuses it (a private window, blocked site data). */
export function sessionStore(): ResumeStore | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
}

function history(store: ResumeStore, now: number): number[] {
  try {
    const raw = JSON.parse(store.getItem(HISTORY_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((t): t is number => typeof t === 'number' && now - t < RELOAD_WINDOW_MS) : [];
  } catch { return []; }
}

/** May the page reload for a cascade now? False once it already did `MAX_RELOADS` times in the last ten minutes. */
export function reloadAllowed(store: ResumeStore, now: number): boolean {
  return history(store, now).length < MAX_RELOADS;
}

/** Leaves the marker and counts the reload. False when the store would not take it (then the page must not reload: nothing would bring the game back). */
export function recordReload(store: ResumeStore, marker: ResumeMarker): boolean {
  try {
    store.setItem(HISTORY_KEY, JSON.stringify([...history(store, marker.at), marker.at]));
    store.setItem(MARKER_KEY, JSON.stringify(marker));
    return store.getItem(MARKER_KEY) !== null;
  } catch { return false; }
}

/** The marker the last life left for this game, taken (removed) so a reload of the resumed page does not resume again; null when there is none or it is stale or another game's. */
export function takeMarker(store: ResumeStore, game: string, now: number): ResumeMarker | null {
  let raw: string | null;
  try { raw = store.getItem(MARKER_KEY); store.removeItem(MARKER_KEY); } catch { return null; }
  if (raw === null) return null;
  try {
    const m = JSON.parse(raw) as Partial<ResumeMarker>;
    if (typeof m.id !== 'string' || typeof m.game !== 'string' || typeof m.tick !== 'number' || typeof m.at !== 'number') return null;
    if (m.game !== game || now - m.at > MARKER_MAX_AGE_MS) return null;
    return { id: m.id, game: m.game, tick: m.tick, at: m.at };
  } catch { return null; }
}

/** What the resume needs of the page. */
export interface ResumeHost {
  readonly content: { readonly id: string };
  readonly saves: { load(id: string): Promise<boolean> };
  say(text: string, ms?: number): void;
}

/** Called once the page is up: when the last life left a marker, loads that save (the game, the tick and the camera) and says what happened. Resolves true when it resumed. */
export async function resumeAfterReload(host: ResumeHost, store: ResumeStore | null = sessionStore(), now: number = Date.now()): Promise<boolean> {
  if (store === null) return false;
  const marker = takeMarker(store, host.content.id, now);
  if (marker === null) return false;
  const ok = await host.saves.load(marker.id);
  if (ok) host.say(`The graphics kept failing, so the game was saved and the page reloaded. You are back at ${gameClock(marker.tick)}.`, 14000);
  else host.say('The graphics kept failing and the page reloaded, but the game could not be put back. It is in your saves as "Graphics recovery".', 14000);
  return ok;
}

const QUALITY_KEY = 'gen.contextResume.quality.v1';
/** The quality a tab was on when it lost its WebGL context is kept this long (the tab's session): a reload that comes later starts from the top rung again. */
export const QUALITY_MAX_AGE_MS = 60 * 60_000;

/**
 * A loss outlives the tab: when the browser kills the tab or is quit after the GPU went (desktop player reports: "lost graphics and then the game closed and reopened"), the next page
 * is a new tab with an empty sessionStorage and began at the top rung again, the one that had just failed. The best rung the loss allowed is also kept in localStorage for a day, and
 * a page with no carry of its own starts there (the 2026-11-11 review, "context-loss fallback").
 */
export const QUALITY_DEVICE_MAX_AGE_MS = 24 * 60 * 60_000;
export function deviceStore(): ResumeStore | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}
/** What a fresh tab starts at after a loss on this device: the floor as both the rung and the ceiling. */
export function deviceCarry(carry: QualityCarry): QualityCarry { return { rung: carry.floor, floor: carry.floor, at: carry.at }; }

/** The rung (by name) a page was drawing at, and the best rung it may take again, kept for the next page of the tab. */
export interface QualityCarry { rung: string; floor: string; at: number }

/** Keeps the quality state for the next page of this tab. False when the store refuses. */
export function rememberQuality(store: ResumeStore, carry: QualityCarry): boolean {
  try { store.setItem(QUALITY_KEY, JSON.stringify(carry)); return true; } catch { return false; }
}

/** The quality state the last page of this tab left, or null (none, unreadable, older than an hour). Not removed: a later reload needs it too. */
export function recallQuality(store: ResumeStore, now: number, maxAgeMs: number = QUALITY_MAX_AGE_MS): QualityCarry | null {
  try {
    const raw = store.getItem(QUALITY_KEY);
    if (raw === null) return null;
    const m = JSON.parse(raw) as Partial<QualityCarry>;
    if (typeof m.rung !== 'string' || typeof m.floor !== 'string' || typeof m.at !== 'number' || now - m.at > maxAgeMs) return null;
    return { rung: m.rung, floor: m.floor, at: m.at };
  } catch { return null; }
}
