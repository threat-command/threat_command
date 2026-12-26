// Player settings kept in the browser (localStorage, every access guarded: the page works without it). They are the options menu's choices (`@threat-command/client/ui/optionsModel`, EA's
// Options.ini): "WASD camera" (solar.io, 2026-10-20), scroll speed, gamma, retaliation, double click guard, alternate mouse, detail and resolution; the three volumes are kept by the audio player. Each is
// read at start-up and written when the menu's Accept applies it.
import { parseLodParam, parseResParam } from '@threat-command/client/look/params';
import type { LookLodId } from '@threat-command/client/look/params';
import { OPTION_DEFAULTS, alternateMouseDefault, clampPercent, clampScroll } from '@threat-command/client/ui/optionsModel';
import { queueLimitOf } from '@threat-command/client/ui/skirmishSetup';
import { paletteIdOf } from '@threat-command/client/ui/colorVision';
import type { ColorOptions } from '@threat-command/client/ui/colorVision';
import { activeContentSet, hasActiveContentSet } from '@threat-command/client/content/contentSet';
import { DEFAULT_GAME } from './content/manifests';
import { decodeChallenges, encodeChallenges } from './ui/theme2050/challenges/store';
import type { ChallengeStore } from './ui/theme2050/challenges/types';
import { decodeCampaign, encodeCampaign } from './ui/theme2050/campaign/store';
import type { CampaignStore } from './ui/theme2050/campaign/store';

const KEY = (name: string): string => `gen.settings.${name}`;
/** The game the page plays: the active content set's, else the URL's `?game=` (the App reads its settings before the content set is chosen), else the default game. */
export function pageGame(): string {
  if (hasActiveContentSet()) return activeContentSet().id;
  try { return new URLSearchParams(location.search).get('game') ?? DEFAULT_GAME; } catch { return DEFAULT_GAME; }
}
/**
 * The mouse model is kept per game so changing it in one leaves the other alone. The key earlier versions wrote for Zero Hour (`gen.settings.alternateMouse`) is
 * not read: it mostly held EA's default, saved by any Options Accept, and Zero Hour now starts on right-click orders (solar.io, 2026-10-23).
 */
export const alternateMouseKey = (game: string): string => KEY(`alternateMouse.${game}`);
/** The player's own keys for a game: `{ <action>: [chord, ...] }` (`@threat-command/client/input/keymap`). The "WASD camera" option stays its own setting and picks the table's variant. */
export const keyOverridesKey = (game: string): string => KEY(`keys.${game}`);
const WASD_KEY = KEY('wasdCamera');
/** The resolution choice keeps the key the options menu used before it was applied live, so a remembered choice survives. */
const RES_KEY = 'gen.ui.res';
/** The skirmish setup's "Build queue size" (absent = Original). Per game since the front door: `gen.<game>.setup.*`. */
const queueKeyOf = (game: string): string => `gen.${game}.setup.queueLimit`;
/** The key of the game being played (the default game's before one is chosen). */
const queueKey = (): string => queueKeyOf(hasActiveContentSet() ? activeContentSet().id : DEFAULT_GAME);
/** The key before the front door, which was the default game's; moved to that game's key once, the first time either is read or written. */
const LEGACY_QUEUE_KEY = 'gen.setup.queueLimit';

/** One-time move of the pre-front-door key to the default game's (never overwrites a value already stored under the new key). */
export function migrateSettingsKeys(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>): void {
  const old = storage.getItem(LEGACY_QUEUE_KEY);
  if (old === null) return;
  if (storage.getItem(queueKeyOf(DEFAULT_GAME)) === null) storage.setItem(queueKeyOf(DEFAULT_GAME), old);
  storage.removeItem(LEGACY_QUEUE_KEY);
}

export interface Settings {
  wasdCamera: boolean;
  /** 10 to 145 (EA `ScrollFactor`, the slider's own range). */
  scrollSpeed: number;
  /** 0 to 100 (EA `Gamma`). */
  gamma: number;
  retaliation: boolean;
  doubleClickGuard: boolean;
  /** "Alternate Mouse Setup" (EA `UseAlternateMouse`): off is Zero Hour's mouse (left click orders, right click deselects); on is left select, right order. Default: on in 2050, off in Zero Hour; kept per game. */
  alternateMouse: boolean;
  /** The detail the player chose, or null for none yet (the build's own default). */
  detail: LookLodId | null;
  /** A render size `1920x1080`, or '' for the window. */
  res: string;
  /** "Adaptive quality" (on by default): the game lowers render scale, shadows and particles while frames run slow and raises them again when they do not (render/adaptiveQuality.ts). */
  adaptiveQuality: boolean;
}

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; } // storage blocked: the default
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* not persisted */ }
}
const percent = (raw: string | null, fallback: number): number => {
  if (raw === null || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(1000, Math.round(n))) : fallback;
};
const flag = (raw: string | null, fallback: boolean): boolean => (raw === '1' ? true : raw === '0' ? false : fallback);

export function loadSettings(game: string = pageGame()): Settings {
  const res = read(RES_KEY);
  return {
    wasdCamera: read(WASD_KEY) !== '0',
    scrollSpeed: clampScroll(percent(read(KEY('scrollSpeed')), OPTION_DEFAULTS.scroll)),
    gamma: clampPercent(percent(read(KEY('gamma')), OPTION_DEFAULTS.gamma)),
    retaliation: flag(read(KEY('retaliation')), OPTION_DEFAULTS.retaliation),
    doubleClickGuard: flag(read(KEY('doubleClickGuard')), OPTION_DEFAULTS.doubleClickGuard),
    alternateMouse: flag(read(alternateMouseKey(game)), alternateMouseDefault(game)),
    detail: parseLodParam(read(KEY('detail'))),
    res: res !== null && parseResParam(res) !== null ? res : '',
    adaptiveQuality: read(KEY('adaptiveQuality')) !== '0',
  };
}

export function saveWasdCamera(on: boolean): void { write(WASD_KEY, on ? '1' : '0'); }
export function saveScrollSpeed(v: number): void { write(KEY('scrollSpeed'), String(clampScroll(v))); }
export function saveGamma(v: number): void { write(KEY('gamma'), String(clampPercent(v))); }
export function saveRetaliation(on: boolean): void { write(KEY('retaliation'), on ? '1' : '0'); }
export function saveDoubleClickGuard(on: boolean): void { write(KEY('doubleClickGuard'), on ? '1' : '0'); }
export function saveAlternateMouse(on: boolean, game: string = pageGame()): void { write(alternateMouseKey(game), on ? '1' : '0'); }
export function saveDetail(id: LookLodId): void { write(KEY('detail'), id); }
export function saveRes(res: string): void { write(RES_KEY, res); }
export function saveAdaptiveQuality(on: boolean): void { write(KEY('adaptiveQuality'), on ? '1' : '0'); }

/**
 * The first-time tips (2050 review step 6, H3), kept per browser profile: the cards already shown, and whether tips are on (on by default). Tips belong to the 2050 game alone, so the
 * keys are not per game.
 */
const TIPS_SEEN_KEY = KEY('tips.seen');
const TIPS_ON_KEY = KEY('tips.on');
export function loadTipsSeen(): string[] {
  const raw = read(TIPS_SEEN_KEY);
  if (raw === null) return [];
  try { const v: unknown = JSON.parse(raw); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
}
export function saveTipsSeen(ids: readonly string[]): void { write(TIPS_SEEN_KEY, JSON.stringify(ids)); }
export function loadTipsOn(): boolean { return read(TIPS_ON_KEY) !== '0'; }

// the terms accepted on first run (`gen.settings.terms.accepted`)
export { loadTermsAccepted, saveTermsAccepted } from './termsAccepted';
export function saveTipsOn(on: boolean): void { write(TIPS_ON_KEY, on ? '1' : '0'); }

/**
 * The guided first game (ui/theme2050/firstGame): `offered` once the first-run card was answered (either button), `done` once the guided game was won. One JSON value,
 * `{ v: 1, offered, done }`; anything else (nothing stored, storage blocked, damaged) reads as a fresh browser.
 */
const FIRST_GAME_KEY = 'gen.2050.firstgame';
export interface FirstGameSetting { offered: boolean; done: boolean }
export function loadFirstGame(): FirstGameSetting {
  const raw = read(FIRST_GAME_KEY);
  if (raw === null) return { offered: false, done: false };
  try {
    const v = JSON.parse(raw) as { v?: unknown; offered?: unknown; done?: unknown } | null;
    if (v === null || typeof v !== 'object' || v.v !== 1) return { offered: false, done: false };
    return { offered: v.offered === true, done: v.done === true };
  } catch { return { offered: false, done: false }; }
}
export function saveFirstGame(s: FirstGameSetting): void { write(FIRST_GAME_KEY, JSON.stringify({ v: 1, offered: s.offered, done: s.done })); }

/**
 * The challenge scenarios' best results (ui/theme2050/challenges): `{ v: 1, best: { [id]: { medal, metric, tick, at } } }`. A damaged or foreign value, or storage that is blocked, reads as nothing earned; a bad entry
 * is dropped alone (`decodeChallenges`).
 */
const CHALLENGES_KEY = 'gen.2050.challenges';
export function loadChallenges(): ChallengeStore { return decodeChallenges(read(CHALLENGES_KEY)); }
export function saveChallenges(s: ChallengeStore): void { write(CHALLENGES_KEY, encodeChallenges(s)); }

/**
 * The campaign's progress (ui/theme2050/campaign, docs/plans/campaign.md section 4): `{ v: 1, last?, missions: { [id]: { done, difficulty, bestTime, at, side? } } }`, written when a
 * mission is won (and `last` when one is started); `side` is the side the finale was won with (docs/plans/campaign-act4.md, E3), absent for every other mission. A damaged or foreign
 * value, or storage that is blocked, reads as nothing played; a bad entry is dropped alone (`decodeCampaign`).
 */
export const CAMPAIGN_KEY = 'gen.2050.campaign';
export function loadCampaign(): CampaignStore { return decodeCampaign(read(CAMPAIGN_KEY)); }
export function saveCampaign(s: CampaignStore): void { write(CAMPAIGN_KEY, encodeCampaign(s)); }

/** The build queue size the player chose last time, or null for Original (nothing stored, storage blocked, or a stored value that is not 1 to 99). */
export function loadQueueLimit(): number | null {
  try { migrateSettingsKeys(localStorage); return queueLimitOf(localStorage.getItem(queueKey())); } catch { return null; }
}

/** Remembers the player's build queue size choice (null = Original clears it). */
export function saveQueueLimit(limit: number | null): void {
  try {
    migrateSettingsKeys(localStorage);
    if (limit === null) localStorage.removeItem(queueKey());
    else localStorage.setItem(queueKey(), String(limit));
  } catch { /* not persisted */ }
}

/** `{ queueLimit }` for a setup model, from the remembered choice; `{}` for Original. */
export function rememberedQueue(): { queueLimit?: number } {
  const n = loadQueueLimit();
  return n === null ? {} : { queueLimit: n };
}

/** The player's key overrides for a game; anything that is not `{ action: [text, ...] }` is dropped, storage blocked or unparseable is none. */
export function loadKeyOverrides(game: string = pageGame()): Record<string, string[]> {
  const raw = read(keyOverridesKey(game));
  if (raw === null) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
    const out: Record<string, string[]> = {};
    for (const [action, chords] of Object.entries(v)) if (Array.isArray(chords) && chords.every((c) => typeof c === 'string')) out[action] = chords as string[];
    return out;
  } catch { return {}; }
}

/** Remembers the player's key overrides for a game (an empty object clears them). */
export function saveKeyOverrides(overrides: Readonly<Record<string, readonly string[]>>, game: string = pageGame()): void {
  if (Object.keys(overrides).length === 0) { try { localStorage.removeItem(keyOverridesKey(game)); } catch { /* not persisted */ } return; }
  write(keyOverridesKey(game), JSON.stringify(overrides));
}

/**
 * The colour options (2050 review step 6, K7): the player colours drawn (standard or colour-vision-safe) and relation colours, per game. Only the 2050 options screen writes them,
 * so Zero Hour always reads the defaults and draws as it did.
 */
export const paletteKey = (game: string): string => KEY(`palette.${game}`);
export const relationColorsKey = (game: string): string => KEY(`relationColors.${game}`);
export function loadColorOptions(game: string = pageGame()): ColorOptions {
  return { palette: paletteIdOf(read(paletteKey(game))), relations: read(relationColorsKey(game)) === '1' };
}
export function saveColorOptions(o: ColorOptions, game: string = pageGame()): void {
  write(paletteKey(game), o.palette);
  write(relationColorsKey(game), o.relations ? '1' : '0');
}
