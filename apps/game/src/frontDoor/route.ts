// The front door's routing (docs/plans/two-paths.md section 3): which game a URL means, how the last choice is remembered, and the URLs that switch games.
// Pure functions over a query string and a storage, so main.ts and the tests share one decision.

import { knownGames } from '../content/manifests';

/** A game's id: one of the manifests in content/games that the front door offers. */
export type GameId = string;
/** `fixture` is the engine's own QA fixtures (`?fixture=skirmish|gla`): no front door, and they run exactly as before. */
export type Route = { kind: 'door' } | { kind: 'game'; game: GameId | 'fixture'; explicit: boolean };

export const MEMORY_KEY = 'gen.frontDoor.game';

/** Parameters that existed before the front door; each one means "Zero Hour", so every old QA link and service URL keeps working. */
export const LEGACY_ZH_PARAMS: readonly string[] = [
  'dev-data', 'scenario', 'map', 'bench', 'setup', 'sandbox', 'armies', 'roster', 'ui', 'ui-scale', 'res', 'lod', 'look', 'freeze', 'cam',
  'skin', 'debug', 'autopilot', 'ai', 'cash', 'cache', 'fog', 'instancing', 'fsa', 'fixture', 'data',
];

export const isGameId = (v: unknown): v is GameId => typeof v === 'string' && knownGames().get(v)?.frontDoor === 'card';

export function routeOf(search: string): Route {
  const p = new URLSearchParams(search);
  const game = p.get('game');
  if (isGameId(game)) return { kind: 'game', game, explicit: true };
  const fixture = p.get('fixture');
  if (fixture === 'skirmish' || fixture === 'gla') return { kind: 'game', game: 'fixture', explicit: false };
  if (LEGACY_ZH_PARAMS.some((k) => p.has(k))) return { kind: 'game', game: 'zh', explicit: false };
  return { kind: 'door' };
}

/** Parameters the front door carries across a switch: only the QA tab marker, so a browser check keeps finding its own page. */
const KEPT = ['qa', 'qa-library'];

function kept(search: string): URLSearchParams {
  const from = new URLSearchParams(search);
  const to = new URLSearchParams();
  for (const k of KEPT) { const v = from.get(k); if (v !== null) to.set(k, v); }
  return to;
}

/** `?game=<id>` for a click on a card (keeps `qa=`; drops everything else). */
export function gameUrl(search: string, game: GameId): string {
  const to = kept(search);
  to.set('game', game);
  return `?${to.toString()}`;
}

/** Parameters the mod app's URL keeps: the QA tab marker, the QA library, and `dev-data` (Zero Hour on the dev data endpoint needs it in the mod app too). */
const MODS_KEPT = ['qa', 'qa-library', 'dev-data'];

/**
 * The mod app of a game (docs/plans/mod-app.md 5.3): `mod.html?game=<id>` beside the game's own page (the site serves it under `/play/`, so never from the root), with `qa`, `qa-library` and `dev-data` carried over from the page's own query and everything
 * else (including `mods=off`) dropped. The options screens open it in the tab named `modsTab(game)`.
 */
export function modsUrl(search: string, game: GameId): string {
  const from = new URLSearchParams(search);
  const to = new URLSearchParams();
  to.set('game', game);
  for (const k of MODS_KEPT) { const v = from.get(k); if (v !== null) to.set(k, v); }
  return `mod.html?${to.toString()}`;
}

/** The name of the browser tab a game's mod app opens in: one per game, reused on the next click so the paused game is never lost. */
export const modsTab = (game: GameId): string => `gen-mod-${game}`;

/** The front door's own URL ("Change game"): the same page with no game and no old QA parameter, which would route straight back into Zero Hour. */
export function doorUrl(search: string): string {
  const s = kept(search).toString();
  return s === '' ? '?' : `?${s}`;
}

/** The remembered choice, or null (nothing stored, a value we do not know, or storage blocked: the page works without it). */
export function lastGame(storage?: Pick<Storage, 'getItem'>): GameId | null {
  try {
    const v = (storage ?? localStorage).getItem(MEMORY_KEY);
    return isGameId(v) ? v : null;
  } catch { return null; }
}

export function rememberGame(game: GameId, storage?: Pick<Storage, 'setItem'>): void {
  try { (storage ?? localStorage).setItem(MEMORY_KEY, game); } catch { /* not persisted */ }
}

/** The name a card shows: the manifest's label. */
export const gameLabel = (game: GameId): string => knownGames().get(game)?.label ?? game;
