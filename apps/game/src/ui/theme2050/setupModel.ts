// The 2050 skirmish setup as data (WP-4F): which map (a core map, one of the player's own, or one generated from settings), one slot per start position of that map (You, an AI
// of three difficulties, or Closed; faction, colour, team and start), the start money, the build queue size and the no-rush time. The slot rules are the setup model every UI shares
// (`@threat-command/client/ui/skirmishSetup`: one human, unique colours, unique starts); this file adds the map choice, teams, and what the game is started with. Pure.
import { defaultSetup, freeColor, MAX_SLOTS, noRushOf, PLAYER_COLORS, problems, queueLimitOf, requestOf, setCash, setNoRush, setQueueLimit, setSlot } from '@threat-command/client/ui/skirmishSetup';
import type { SetupModel, SlotChoice, SlotMode } from '@threat-command/client/ui/skirmishSetup';
import { RANDOM_SIDE, sideInfo } from '@threat-command/client/ui/skirmishChoice';
import type { SkirmishSlotSetup } from '../../sim/protocol';
import type { GenerateForm } from '../../editor/ui/generate';
import { stageOf } from '../../sim/inProgress';
import type { GeneralEntry, ModeEntry } from '@threat-command/client/content/contentSet';
import { VICTORY_MODES, VICTORY_RULES } from '@threat-command/sim';
import type { VictoryMode } from '@threat-command/sim';
import { seasonOf } from '@threat-command/packs';

export type MapPick = { source: 'generate'; form: GenerateForm } | { source: 'core'; slug: string } | { source: 'mine'; id: string };

export interface Setup2050 {
  map: MapPick;
  /** The start positions of the chosen map: one slot row per start. */
  starts: number;
  model: SetupModel;
  /** Per slot: 0 is no team, 1 to 4 a team (players on one team are allies). */
  teams: number[];
  /**
   * Per slot, the skirmish mode (P5, docs/plans/2050-originality.md): a `ModeEntry.key` of the game, or `MODE_RANDOM` (an AI slot only; drawn when the game starts). Absent, short, or a key the game does not have
   * reads as Random for an AI slot and the game's first mode for the person's (`modeOf`). The mode is hidden from the other players: nothing but your own slot ever shows it in a game.
   */
  modes?: string[];
  /**
   * Per slot, the general (docs/plans/2050-generals-build.md section 5): `GENERAL_STANDARD`, a `GeneralEntry.key` of the slot's faction, or `GENERAL_RANDOM` (an AI slot only; drawn when the game starts,
   * never Standard). Absent, short, or a key the faction does not have reads as Random for an AI slot and Standard for the person's (`generalOf`). A faction with generals takes a general and no mode: its stored mode is ignored. A general is public
   * in a game except one drawn at random (`SkirmishSlotSetup.generalHidden`).
   */
  generals?: string[];
  /** "Start in progress": game-minutes the match is played before the person takes over (docs/decisions.md "Start in progress"); absent or null is a new game. */
  stage?: number | null;
  /** "Start in progress", quiet opening: the AIs hold their attacks until the handover, so a late stage is reachable (`SkirmishSetup.prelude.quiet`). */
  quiet?: boolean;
  /** "Superweapons": how many each player may hold at once (`SUPERWEAPON_CHOICES`); absent is one, the 2050 game's rule before the setting existed, so an older setup or save plays as it did. */
  superweapons?: SuperweaponChoice;
  /** Ways to win (docs/plans/ways-to-win.md): the win condition, saved under the stored key `victory`. Absent is 'annihilation' (the last alliance standing), so an older setup plays as it did. */
  victory?: VictoryMode;
}

/**
 * The setup's "Superweapons" choices and what each one sends the sim: `superweaponRestriction` (0 is no limit) and, for None, `noSuperweapons` (the sim reads a restriction of 0 as no limit,
 * so None is its own flag).
 */
export type SuperweaponChoice = 'none' | 'one' | 'unlimited';
export const SUPERWEAPON_CHOICES: readonly { value: SuperweaponChoice; label: string; title: string; /** The line under the choices. */ hint: string; restriction: number }[] = [
  { value: 'none', label: 'None', title: 'No player may build a superweapon', hint: 'Nobody can build one.', restriction: 0 },
  { value: 'one', label: 'One', title: 'Each player may have one superweapon at a time', hint: 'One per player at a time.', restriction: 1 },
  { value: 'unlimited', label: 'Unlimited', title: 'Each player may build as many superweapons as they can pay for', hint: 'As many as each can pay for.', restriction: 0 },
];
export const superweaponChoiceOf = (s: Pick<Setup2050, 'superweapons'>): SuperweaponChoice => (SUPERWEAPON_CHOICES.some((c) => c.value === s.superweapons) ? (s.superweapons as SuperweaponChoice) : 'one');
/** The `SimConfig.superweaponRestriction` a setup starts its game with: 1 unless the setup says Unlimited or None (0; None also sets `noSuperweaponsOf`). */
export const superweaponRestrictionOf = (s: Pick<Setup2050, 'superweapons'>): number => SUPERWEAPON_CHOICES.find((c) => c.value === superweaponChoiceOf(s))?.restriction ?? 1;
/** The setup says None: the game starts with `SimConfig.noSuperweapons`. */
export const noSuperweaponsOf = (s: Pick<Setup2050, 'superweapons'>): boolean => superweaponChoiceOf(s) === 'none';
export const withSuperweapons = (s: Setup2050, v: SuperweaponChoice): Setup2050 => {
  const { superweapons: _old, ...rest } = s;
  return v === 'one' ? rest : { ...rest, superweapons: v };
};

/**
 * The setup's "Victory" choices (ways to win, docs/plans/ways-to-win.md): how the match is won. Annihilation, the last alliance standing, is every skirmish's rule and still applies under
 * the other two. `hint` is the line under the choices; `title` each choice's tooltip. The hold time is the sim's (`VICTORY_RULES`), so a change there changes the words.
 */
export const VICTORY_CHOICES: readonly { value: VictoryMode; label: string; title: string; hint: string }[] = [
  { value: 'annihilation', label: 'Annihilation', title: 'Destroy every enemy base to win: the last side with buildings standing wins', hint: 'Destroy every enemy base to win.' },
  { value: 'decapitation', label: 'Decapitation', title: 'A player whose headquarters are all destroyed is out. Destroying every enemy base still wins too.', hint: 'Lose your last headquarters and you are out.' },
  {
    value: 'domination', label: 'Domination',
    title: `Hold every objective on the map for ${holdWords(VICTORY_RULES.dominationHoldSeconds)} in a row to win; losing one resets the clock. Destroying every enemy base still wins too.`,
    hint: `Hold every objective for ${holdWords(VICTORY_RULES.dominationHoldSeconds)} to win.`,
  },
];
/** A hold time in words: "3 minutes", "1 minute", or "2:30" for a time that is not whole minutes. */
export function holdWords(seconds: number): string {
  if (seconds % 60 === 0) return seconds === 60 ? '1 minute' : `${seconds / 60} minutes`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
/** The choice a setup shows: its stored mode when it is one, else Annihilation (an older setup, or a value this build does not know). */
export const victoryChoiceOf = (s: Pick<Setup2050, 'victory'>): VictoryMode => (VICTORY_MODES.includes(s.victory as VictoryMode) ? (s.victory as VictoryMode) : 'annihilation');
/** Annihilation is never written, so a setup that keeps the default is stored, saved and hashed as before. */
export const withVictory = (s: Setup2050, v: VictoryMode): Setup2050 => {
  const { victory: _old, ...rest } = s;
  return v === 'annihilation' || !VICTORY_MODES.includes(v) ? rest : { ...rest, victory: v };
};
/** Why Domination cannot be picked on the held map (`objectives`: its count of objectives, null while the map is not made yet), or null when it can. */
export function dominationBlock(objectives: number | null): string | null {
  if (objectives === null) return 'Domination waits for the map: it needs objectives to hold.';
  return objectives > 0 ? null : 'This map has no objectives to hold, so Domination cannot be played on it.';
}
/**
 * The mode a game starts with: the setup's choice, except Domination on a map with no objectives (`objectives` 0), which starts as Annihilation: a remembered Domination never makes a
 * game that nobody can win by holding.
 */
export function victoryModeOf(s: Pick<Setup2050, 'victory'>, objectives: number): VictoryMode {
  const v = victoryChoiceOf(s);
  return v === 'domination' && objectives <= 0 ? 'annihilation' : v;
}

/**
 * What the setup's Victory row shows for the held map (`objectives`: its count, null while the map is not made yet): the choice drawn as picked (a remembered Domination shows as
 * Annihilation on a map with no objectives, as it would start), why Domination cannot be picked (its tooltip; null when it can), the line under the choices, and, on a map with no
 * objectives, the reason in words beside them.
 */
export function victoryRowOf(s: Pick<Setup2050, 'victory'>, objectives: number | null): { shown: VictoryMode; dominationOff: string | null; hint: string; why: string | null } {
  const chosen = victoryChoiceOf(s);
  const shown = objectives === 0 ? victoryModeOf(s, 0) : chosen;
  return {
    shown,
    dominationOff: dominationBlock(objectives),
    hint: VICTORY_CHOICES.find((c) => c.value === shown)?.hint ?? '',
    why: objectives !== 0 ? null : chosen === 'domination' ? 'No objectives here, so this plays as Annihilation.' : 'No objectives on this map, so Domination is off.',
  };
}

export const TEAMS: readonly number[] = [0, 1, 2, 3, 4];

/** The AI slots' extra mode choice: the mode is drawn when the game starts and recorded in the slot, so a save or a report replays the draw. */
export const MODE_RANDOM = 'random';
export const MODE_RANDOM_LABEL = 'Random';

/**
 * The mode a slot starts the game with: its stored key when the game has it (`random` only for an AI slot, a person's falls back to the default). With none stored, an AI slot is
 * Random, so every AI's mode is drawn when the game starts and a player meets both (solar.io, 2026-12-12), and the person's own slot is the game's first mode. Empty when the game has no modes.
 */
export function modeOf(s: Setup2050, i: number, modes: readonly ModeEntry[]): string {
  if (modes.length === 0) return '';
  const human = s.model.slots[i]?.mode === 'human';
  const stored = s.modes?.[i];
  if (stored === MODE_RANDOM) return human ? (modes[0] as ModeEntry).key : MODE_RANDOM;
  if (modes.some((m) => m.key === stored)) return stored as string;
  return human ? (modes[0] as ModeEntry).key : MODE_RANDOM;
}
export const modeLabel = (key: string, modes: readonly ModeEntry[]): string => (key === MODE_RANDOM ? MODE_RANDOM_LABEL : modes.find((m) => m.key === key)?.label ?? key);
/** The modes a slot's menu offers: the game's modes, and Random for an AI slot (the person's own slot has no Random). */
export function modeChoices(s: Setup2050, i: number, modes: readonly ModeEntry[]): { key: string; label: string }[] {
  return [...modes.map((m) => ({ key: m.key, label: m.label })), ...(s.model.slots[i]?.mode === 'human' ? [] : [{ key: MODE_RANDOM, label: MODE_RANDOM_LABEL }])];
}
export function withMode(s: Setup2050, i: number, key: string, modes: readonly ModeEntry[]): Setup2050 {
  if (i < 0 || i >= s.model.slots.length || !(key === MODE_RANDOM ? s.model.slots[i]?.mode !== 'human' : modes.some((m) => m.key === key))) return s;
  const next = s.model.slots.map((_, k) => (k === i ? key : s.modes?.[k] ?? ''));
  return { ...s, modes: next };
}

/** The general picks of a slot: Standard (no general), a faction's generals, and for an AI slot Random (drawn when the game starts from the faction's generals, never Standard; solar.io, 2026-12-12). */
export const GENERAL_STANDARD = 'standard';
export const GENERAL_STANDARD_LABEL = 'Standard';
export const GENERAL_RANDOM = 'random';
export const GENERAL_RANDOM_LABEL = 'Random';

/** The generals slot `i` may take: its faction's entries; a slot on a Random side may end on any faction, so every entry (the draw checks again). Empty: the slot takes a mode instead. */
export function generalsOfSlot(s: Setup2050, i: number, generals: readonly GeneralEntry[]): GeneralEntry[] {
  const side = s.model.slots[i]?.side;
  if (side === undefined) return [];
  if (side === RANDOM_SIDE) return [...generals];
  const faction = sideInfo(side).faction;
  return generals.filter((g) => g.faction === faction);
}
/**
 * The general slot `i` starts the game with: its stored key when its faction has it (Standard, a general, or `random` for an AI slot). With none stored, or one it cannot take, an AI slot is
 * Random, as its mode is (`modeOf`; solar.io, 2026-12-12), and the person's own slot is Standard. Empty when the slot's faction has no generals (it takes a mode).
 */
export function generalOf(s: Setup2050, i: number, generals: readonly GeneralEntry[]): string {
  const own = generalsOfSlot(s, i, generals);
  if (own.length === 0) return '';
  const human = s.model.slots[i]?.mode === 'human';
  const stored = s.generals?.[i];
  if (stored === GENERAL_STANDARD || own.some((g) => g.key === stored)) return stored as string;
  return human ? GENERAL_STANDARD : GENERAL_RANDOM;
}
export const generalLabel = (key: string, generals: readonly GeneralEntry[]): string => (key === GENERAL_RANDOM ? GENERAL_RANDOM_LABEL : key === GENERAL_STANDARD ? GENERAL_STANDARD_LABEL : generals.find((g) => g.key === key)?.label ?? key);
/** The picks slot `i`'s menu offers: Standard, the faction's generals, and Random for an AI slot (the person's own slot has no Random). Empty when the faction has no generals. */
export function generalChoices(s: Setup2050, i: number, generals: readonly GeneralEntry[]): { key: string; label: string }[] {
  const own = generalsOfSlot(s, i, generals);
  if (own.length === 0) return [];
  return [{ key: GENERAL_STANDARD, label: GENERAL_STANDARD_LABEL }, ...own.map((g) => ({ key: g.key, label: g.label })), ...(s.model.slots[i]?.mode === 'human' ? [] : [{ key: GENERAL_RANDOM, label: GENERAL_RANDOM_LABEL }])];
}
export function withGeneral(s: Setup2050, i: number, key: string, generals: readonly GeneralEntry[]): Setup2050 {
  if (!generalChoices(s, i, generals).some((c) => c.key === key)) return s;
  return { ...s, generals: s.model.slots.map((_, k) => (k === i ? key : s.generals?.[k] ?? '')) };
}
export const teamLabel = (t: number): string => (t === 0 ? 'No team' : `Team ${t}`);

/** The slot choices in the order the menu lists them, with the 2050 setup's words ("You" rather than "Human": there is one person at the keyboard). */
export const SLOT_CHOICES: readonly { mode: SlotMode; label: string }[] = [
  { mode: 'human', label: 'You' }, { mode: 'easiest', label: 'Easiest AI' }, { mode: 'easy', label: 'Easy AI' }, { mode: 'normal', label: 'Medium AI' }, { mode: 'hard', label: 'Hard AI' }, { mode: 'closed', label: 'Closed' },
];
export const slotLabel = (m: SlotMode): string => SLOT_CHOICES.find((c) => c.mode === m)?.label ?? m;

/** The start money choices: the Zero Hour setup's list x1.5, as the 2050 economy is (solar.io, docs/decisions.md "Economy x1.5"), and its default. */
export const CASH: readonly number[] = [7500, 15000, 30000, 75000];
export const DEFAULT_CASH_2050 = 15000;

/** The model's map key: what a remembered setup and the preview cache are keyed by. */
export function mapKey(p: MapPick): string {
  if (p.source === 'core') return `core:${p.slug}`;
  if (p.source === 'mine') return `mine:${p.id}`;
  const f = p.form;
  // every field of the form that reaches the generator, so two forms that make different maps never share a picture or a cached map
  return `generate:${f.seed}:${f.players}:${f.size}:${f.water}:${f.waterAmount}:${f.roads}:${f.resources}:${f.relief}:${f.layout ?? 'auto'}:${f.symmetry}${f.wild ? 'w' : ''}:${f.cliffs}:${f.plateaus}:${f.density}:${f.expansions}:${f.tech}:${f.lanes}:${f.biome}:${seasonOf(f.season)}`;
}

/**
 * The made map of one choice, handed back only for that choice's key. A map made for another choice (the player count or size just changed, the new one still being made) is never
 * shown, and so never gets its picture stored under the new choice's key: that put the 2-player map's start areas under the 4-player map's start markers (solar.io, 2026-10-26).
 */
export class HeldMap<T> {
  private held: { key: string; value: T } | null = null;
  set(key: string, value: T | null): void { this.held = value === null ? null : { key, value }; }
  get(key: string): T | null { return this.held !== null && this.held.key === key ? this.held.value : null; }
}

const clampStarts = (n: number): number => Math.max(2, Math.min(MAX_SLOTS, Math.trunc(n)));

/** A new setup on a map with `starts` start positions: you against a Medium AI of the other faction, every further slot closed, no teams, $15,000 each. */
export function newSetup(map: MapPick, starts: number): Setup2050 {
  const n = clampStarts(starts);
  return { map, starts: n, model: { ...defaultSetup(mapKey(map), n), cash: DEFAULT_CASH_2050 }, teams: new Array<number>(n).fill(0) };
}

/**
 * Another map, keeping what can be kept: the first slots keep their choices, a slot past the new map's starts goes, a new one comes in closed, a start the map does not have
 * becomes Random, and if the person's own slot went the first slot becomes theirs.
 */
export function withMap(s: Setup2050, map: MapPick, starts: number): Setup2050 {
  const n = clampStarts(starts);
  const slots: SlotChoice[] = s.model.slots.slice(0, n).map((x) => ({ ...x, start: typeof x.start === 'number' && x.start > n ? 'random' : x.start }));
  const teams = s.teams.slice(0, n);
  const modes = s.modes === undefined ? undefined : s.modes.slice(0, n);
  const generals = s.generals === undefined ? undefined : s.generals.slice(0, n);
  while (slots.length < n) {
    const i = slots.length;
    slots.push({ mode: 'closed', side: slots[i % 2]?.side ?? slots[0]?.side ?? '', color: freeColor(slots), start: i + 1 });
    teams.push(0);
    modes?.push('');
    generals?.push('');
  }
  if (!slots.some((x) => x.mode === 'human')) (slots[0] as SlotChoice).mode = 'human';
  // colours stay unique among open slots, and two fixed starts may not meet
  const seenColor = new Set<number>();
  const seenStart = new Set<number>();
  for (const x of slots) {
    if (x.mode === 'closed') continue;
    if (seenColor.has(x.color)) x.color = freeColor(slots.filter((o) => o !== x));
    seenColor.add(x.color);
    if (typeof x.start === 'number') { if (seenStart.has(x.start)) x.start = 'random'; else seenStart.add(x.start); }
  }
  return { ...s, map, starts: n, model: { ...s.model, mapId: mapKey(map), slots }, teams, ...(modes === undefined ? {} : { modes }), ...(generals === undefined ? {} : { generals }) };
}

/** The setup the map editor's "Play in a skirmish" opens: the last setup moved onto the player's saved map `id` (which has `starts` start positions), or a new setup on it. */
export function setupForSavedMap(last: Setup2050 | null, id: string, starts: number): Setup2050 {
  const pick: MapPick = { source: 'mine', id };
  return last === null ? newSetup(pick, starts) : withMap(last, pick, starts);
}

export const withSlot = (s: Setup2050, i: number, patch: Partial<SlotChoice>): Setup2050 => ({ ...s, model: setSlot(s.model, i, patch) });
export function withTeam(s: Setup2050, i: number, team: number): Setup2050 {
  if (i < 0 || i >= s.teams.length || !TEAMS.includes(team)) return s;
  const teams = [...s.teams];
  teams[i] = team;
  return { ...s, teams };
}
export const withCash = (s: Setup2050, cash: number): Setup2050 => ({ ...s, model: setCash(s.model, cash) });
export const withQueue = (s: Setup2050, limit: number | null): Setup2050 => ({ ...s, model: setQueueLimit(s.model, limit) });
export const withNoRush = (s: Setup2050, minutes: number | null): Setup2050 => ({ ...s, model: setNoRush(s.model, minutes) });
export const withQuiet = (s: Setup2050, quiet: boolean): Setup2050 => {
  const { quiet: _old, ...rest } = s;
  return quiet ? { ...rest, quiet: true } : rest;
};
/** "Start in progress": the stage in game-minutes (clamped by `stageOf`), or null for a new game. */
export const withStage = (s: Setup2050, minutes: number | null): Setup2050 => {
  const { stage: _old, ...rest } = s;
  const st = stageOf(minutes);
  return st === null ? rest : { ...rest, stage: st };
};

const isOpen = (x: SlotChoice): boolean => x.mode !== 'closed';

/** What stops the game from starting (the shared rules, plus: the open players may not all be one team). Empty when it can start. */
export function setupProblems(s: Setup2050): string[] {
  const out = problems(s.model);
  const open = s.model.slots.map((x, i) => ({ x, team: s.teams[i] ?? 0 })).filter((o) => isOpen(o.x));
  if (open.length >= 2 && open.every((o) => o.team > 0 && o.team === open[0]?.team)) out.push('Everyone is on one team: there is nobody to fight.');
  return out;
}

/**
 * The slots the game starts with (`App.beginRulesSkirmishOn`): the person at the keyboard first (player 1), then the AIs in slot order, each with its faction drawn when Random,
 * its start resolved when Random, and its team. `random` is a number in [0, 1) per call, taken in a fixed order, so one seeded `random` always gives the same slots: `requestOf` draws the
 * factions and starts first, then each slot in that order takes at most one more number, for its general (an AI drawing one) or its mode (Random).
 */
export function slotsForGame(s: Setup2050, random: () => number = Math.random, modes: readonly ModeEntry[] = [], generals: readonly GeneralEntry[] = []): SkirmishSlotSetup[] {
  const req = requestOf(s.model, random);
  const open = s.model.slots.map((x, i) => ({ x, i })).filter((o) => isOpen(o.x));
  // requestOf keeps the open slots in order and moves the human to the front (a stable sort)
  const order = [...open.filter((o) => o.x.mode === 'human'), ...open.filter((o) => o.x.mode !== 'human')];
  return req.slots.map((r, k) => {
    const at = order[k]?.i ?? -1;
    const team = s.teams[at] ?? 0;
    // a faction with generals takes a general and no mode. Random (an AI slot only) is drawn here from the faction's generals, never Standard, and recorded with the slot hidden from the other players
    const own = generals.filter((g) => g.faction === r.faction);
    if (own.length > 0) {
      const base = { kind: r.kind, difficulty: r.difficulty, faction: r.faction, color: r.color, start: r.start, ...(team > 0 ? { team } : {}) };
      // a slot on a Random faction has no General control (its faction is not known until now): an AI there plays a general drawn at random, never Standard (solar.io, 2026-12-12); the person
      // plays a general stored for that faction, else Standard, as before
      const stored = s.generals?.[at];
      const picked = s.model.slots[at]?.side !== RANDOM_SIDE ? generalOf(s, at, generals) : r.kind === 'ai' ? GENERAL_RANDOM : own.some((g) => g.key === stored) ? (stored as string) : GENERAL_STANDARD;
      if (picked === GENERAL_RANDOM && r.kind === 'ai') return { ...base, general: (own[Math.min(own.length - 1, Math.floor(random() * own.length))] as GeneralEntry).key, generalHidden: true as const };
      return { ...base, general: own.some((g) => g.key === picked) ? picked : GENERAL_STANDARD };
    }
    // the mode, drawn here when Random: the slot records the result, so a save or a report replays it and the sim's own random stream is untouched
    const picked = modeOf(s, at, modes);
    const mode = picked === MODE_RANDOM ? (modes[Math.min(modes.length - 1, Math.floor(random() * modes.length))] as ModeEntry).key : picked;
    return { kind: r.kind, difficulty: r.difficulty, faction: r.faction, color: r.color, start: r.start, ...(team > 0 ? { team } : {}), ...(mode === '' ? {} : { mode }) };
  });
}

// ── memory: the last setup, so the screen opens on it (localStorage `gen.2050.setup.last`; every access guarded by the caller)

export const MEMORY_KEY = 'gen.2050.setup.last';

interface Stored { v: 1; map: MapPick; starts: number; slots: SlotChoice[]; teams: number[]; modes?: string[]; generals?: string[]; cash: number; queue: number | null; noRush?: number | null; stage?: number | null; quiet?: boolean; superweapons?: SuperweaponChoice; victory?: VictoryMode }

export function encodeSetup(s: Setup2050): string {
  const sw = superweaponChoiceOf(s);
  const stored: Stored = { v: 1, map: s.map, starts: s.starts, slots: s.model.slots, teams: s.teams, ...(s.modes === undefined ? {} : { modes: s.modes }), ...(s.generals === undefined ? {} : { generals: s.generals }), cash: s.model.cash, queue: s.model.queueLimit ?? null, noRush: s.model.noRush ?? null, ...(s.stage === undefined || s.stage === null ? {} : { stage: s.stage }), ...(s.quiet === true ? { quiet: true } : {}), ...(sw === 'one' ? {} : { superweapons: sw }), ...(s.victory === undefined || victoryChoiceOf(s) === 'annihilation' ? {} : { victory: victoryChoiceOf(s) }) };
  return JSON.stringify(stored);
}

const MODES: readonly SlotMode[] = ['human', 'easiest', 'easy', 'normal', 'hard', 'closed'];
/** A stored `victory`: kept only when it is a mode this build knows and not the default (absent, unknown or 'annihilation' reads as Annihilation). */
const withVictoryOf = (v: unknown): { victory?: VictoryMode } => (typeof v === 'string' && v !== 'annihilation' && VICTORY_MODES.includes(v as VictoryMode) ? { victory: v as VictoryMode } : {});

/**
 * A remembered setup, checked field by field against the offered sides; null for anything that is not one (the screen then starts from a new setup). With the game's `generals`, a slot on a faction that
 * has generals loses a stored mode (an Argent "Defensive" from before generals opens on Standard for the person, Random for an AI) and keeps only a general its faction has.
 */
export function decodeSetup(text: string | null, sides: readonly string[], formOk: (f: unknown) => GenerateForm | null, generals: readonly GeneralEntry[] = []): Setup2050 | null {
  if (text === null) return null;
  let raw: Partial<Stored>;
  try { raw = JSON.parse(text) as Partial<Stored>; } catch { return null; }
  if (raw.v !== 1 || typeof raw.starts !== 'number' || !Array.isArray(raw.slots) || !Array.isArray(raw.teams)) return null;
  const n = clampStarts(raw.starts);
  const m = raw.map as MapPick | undefined;
  let map: MapPick | null = null;
  if (m?.source === 'core' && typeof m.slug === 'string') map = { source: 'core', slug: m.slug };
  else if (m?.source === 'mine' && typeof m.id === 'string') map = { source: 'mine', id: m.id };
  else if (m?.source === 'generate') { const f = formOk(m.form); if (f !== null) map = { source: 'generate', form: f }; }
  if (map === null || raw.slots.length !== n || raw.teams.length !== n) return null;
  const slots: SlotChoice[] = [];
  for (const x of raw.slots as Partial<SlotChoice>[]) {
    if (!MODES.includes(x.mode as SlotMode)) return null;
    const side = typeof x.side === 'string' && (sides.includes(x.side) || x.side === 'random') ? x.side : sides[0];
    if (side === undefined) return null;
    const color = typeof x.color === 'number' && Number.isInteger(x.color) && x.color >= 0 && x.color < PLAYER_COLORS.length ? x.color : 0;
    const start = x.start === 'random' || (typeof x.start === 'number' && Number.isInteger(x.start) && x.start >= 1 && x.start <= n) ? x.start : 'random';
    slots.push({ mode: x.mode as SlotMode, side, color, start });
  }
  const teams = (raw.teams as unknown[]).map((t) => (typeof t === 'number' && TEAMS.includes(t) ? t : 0));
  let modes = Array.isArray(raw.modes) && raw.modes.length === n ? (raw.modes as unknown[]).map((m) => (typeof m === 'string' ? m : '')) : undefined;
  let picks = Array.isArray(raw.generals) && raw.generals.length === n ? (raw.generals as unknown[]).map((g) => (typeof g === 'string' ? g : '')) : undefined;
  if (generals.length > 0) {
    // the slots whose faction has generals: no mode, and a general only if the faction has it
    slots.forEach((x, i) => {
      if (x.side === RANDOM_SIDE) return;
      const own = generals.filter((g) => g.faction === sideInfo(x.side).faction);
      if (own.length === 0) return;
      if (modes?.[i]) modes = modes.map((m, k) => (k === i ? '' : m));
      const g = picks?.[i];
      if (g !== undefined && g !== '' && !own.some((e) => e.key === g) && !(g === GENERAL_RANDOM && x.mode !== 'human')) picks = picks?.map((p, k) => (k === i ? '' : p));
    });
  }
  const cash = typeof raw.cash === 'number' && CASH.includes(raw.cash) ? raw.cash : DEFAULT_CASH_2050;
  const queue = queueLimitOf(raw.queue);
  const noRush = noRushOf(raw.noRush);
  const stage = stageOf(raw.stage);
  const sw = superweaponChoiceOf({ superweapons: raw.superweapons as SuperweaponChoice | undefined });
  const out: Setup2050 = { map, starts: n, model: { mapId: mapKey(map), slots, cash, ...(queue === null ? {} : { queueLimit: queue }), ...(noRush === null ? {} : { noRush }) }, teams, ...(modes === undefined ? {} : { modes }), ...(picks === undefined ? {} : { generals: picks }), ...(stage === null ? {} : { stage }), ...(raw.quiet === true ? { quiet: true } : {}), ...(sw === 'one' ? {} : { superweapons: sw }), ...withVictoryOf(raw.victory) };
  // a stored setup that breaks the rules (edited by hand, or an older build's) is not used
  return problems(out.model).length === 0 ? out : null;
}

// ── the Sides block and the setup's shortcuts

export interface SideGroup { label: string; team: number; slots: number[] }

/**
 * The match as it will be played, grouped by side (docs/skins/2050/ui view 4, "Sides"): each team is one side, and a player on no team is a side alone. `verdict` says whether
 * the game can start ("2 vs 1. Ready to start.") or the first thing that stops it.
 */
export function sidesOf(s: Setup2050): { groups: SideGroup[]; verdict: { ok: boolean; text: string } } {
  const groups: SideGroup[] = [];
  s.model.slots.forEach((x, i) => {
    if (x.mode === 'closed') return;
    const team = s.teams[i] ?? 0;
    const g = team > 0 ? groups.find((o) => o.team === team) : undefined;
    if (g !== undefined) g.slots.push(i);
    else groups.push({ label: team > 0 ? `Team ${team}` : slotLabel(x.mode), team, slots: [i] });
  });
  const bad = setupProblems(s);
  return { groups, verdict: bad.length > 0 ? { ok: false, text: bad[0] as string } : { ok: true, text: `${groups.map((g) => g.slots.length).join(' vs ')}. Ready to start.` } };
}

/** Every closed slot becomes a Medium AI, its faction the other army's and the person's in turn (the setup's "Fill open slots"). */
export function fillOpen(s: Setup2050, sides: readonly string[]): Setup2050 {
  let out = s;
  const human = s.model.slots.find((x) => x.mode === 'human')?.side ?? sides[0] ?? '';
  const other = sides.find((k) => k !== human) ?? human;
  s.model.slots.forEach((x, i) => { if (x.mode === 'closed') out = withSlot(out, i, { mode: 'normal', side: i % 2 === 1 ? other : human }); });
  return out;
}

/** The main menu's line under Play last setup: "Argent with 3 AI · Generated map, seed 2050 · $15,000". `side` names a faction key, `mapName` the map. Pure. */
export function describeSetup(s: Setup2050, side: (k: string) => string, mapName: (p: MapPick) => string): string {
  const me = s.model.slots.find((x) => x.mode === 'human');
  const ais = s.model.slots.filter((x) => x.mode !== 'human' && x.mode !== 'closed').length;
  const from = s.stage === undefined || s.stage === null ? '' : ` · from ${s.stage}:00`;
  const v = victoryChoiceOf(s);
  const win = v === 'annihilation' ? '' : ` · ${VICTORY_CHOICES.find((c) => c.value === v)?.label ?? v}`;
  return `${me === undefined ? 'You' : side(me.side)} with ${ais} AI · ${mapName(s.map)} · $${s.model.cash.toLocaleString('en-US')}${from}${win}`;
}

/**
 * The core map the setup opens on (solar.io, 2026-12-12: the setup opens on Core maps, not Generate): the remembered map when it is one of `cards`, else the first that holds exactly
 * the remembered number of starts, else the first with room for every open player, else the first. Null when there are no core maps.
 */
export function openingCore<T extends { pick: MapPick; players: number }>(cards: readonly T[], s: Setup2050): T | null {
  const key = mapKey(s.map);
  const open = s.model.slots.filter(isOpen).length;
  return cards.find((c) => mapKey(c.pick) === key) ?? cards.find((c) => c.players === s.starts) ?? cards.find((c) => c.players >= open) ?? cards[0] ?? null;
}

/** The person takes start `n` (a click on its marker in the preview); whoever had it takes the person's old one. */
export function withHumanStart(s: Setup2050, n: number): Setup2050 {
  const i = s.model.slots.findIndex((x) => x.mode === 'human');
  return i < 0 || n < 1 || n > s.starts ? s : withSlot(s, i, { start: n });
}
