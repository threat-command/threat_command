// The skirmish setup screen's model (Milestone 6 plan 7.4 item 4): one slot per start position of the map, each Human (exactly one), an AI of three
// difficulties or closed; side, colour (eight, unique among the open slots), start position (a number or random) and the game's start money.
// Pure data in, data out: the DOM screen draws it and `requestOf` turns it into what the sim worker starts. Nothing here knows the ruleset beyond the two faction ids.
import type { Side, SideChoice } from './skirmishChoice';
import { DEFAULT_CASH, RANDOM_SIDE, defaultSide, drawSide, otherSide, sideChoiceFromParam, sideInfo } from './skirmishChoice';

export type Difficulty = 'easy' | 'normal' | 'hard';
/**
 * A level a slot can be set to. `easiest` is the 2050 game's extra level below Easy; the sim never sees it (`SimHost` plays it as `easy` and the 2050 start path
 * grants the human its bonuses), and Zero Hour's lists do not offer it.
 */
export type AiLevel = Difficulty | 'easiest';
export type SlotMode = 'human' | AiLevel | 'closed';

export const SLOT_MODES: readonly { mode: SlotMode; label: string }[] = [
  { mode: 'human', label: 'Human' }, { mode: 'easy', label: 'Easy AI' }, { mode: 'normal', label: 'Medium AI' }, { mode: 'hard', label: 'Hard AI' }, { mode: 'closed', label: 'Closed' },
];

/** The eight multiplayer colours, in the order of the original game's colour list [stand-in values until the importer carries `MultiplayerSettings.ini`]. */
export const PLAYER_COLORS: readonly { name: string; hex: string }[] = [
  { name: 'Gold', hex: '#ffc21f' }, { name: 'Red', hex: '#e0382c' }, { name: 'Blue', hex: '#2f6de0' }, { name: 'Green', hex: '#2fb34c' },
  { name: 'Orange', hex: '#f08a22' }, { name: 'Cyan', hex: '#29c4d6' }, { name: 'Purple', hex: '#8a45c8' }, { name: 'Pink', hex: '#ec6fb1' },
];

/** Start-money choices [unverified: the original lists its own in `MultiplayerSettings.ini`]. */
export const CASH_CHOICES: readonly number[] = [5000, 10000, 20000, 50000];

/**
 * "Build queue size" (solar.io, 2026-10-20: the original game's limit is 9, make it configurable). `limit: null` is Original: every producer keeps its own
 * `MaxQueueEntries` (stock 9) and the game sets nothing; a number replaces every producer's limit for that game (`SimConfig.queueLimit`).
 */
export const QUEUE_CHOICES: readonly { limit: number | null; label: string }[] = [
  { limit: null, label: 'Original (9)' }, { limit: 5, label: '5' }, { limit: 10, label: '10' }, { limit: 15, label: '15' }, { limit: 20, label: '20' }, { limit: 99, label: '99' },
];

/** The largest limit the setup accepts from a URL or from storage. */
export const QUEUE_LIMIT_MAX = 99;

/** A stored or typed queue limit as a game setting: a whole number from 1 to `QUEUE_LIMIT_MAX`, else Original (null). */
export function queueLimitOf(value: unknown): number | null {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= QUEUE_LIMIT_MAX ? n : null;
}

/**
 * "No rush" (solar.io, 2026-10-25, the 2050 setup): AI players start no attack for this many minutes of game time (`SimConfig.noRushTicks`, aiplayer/noRush.ts). `minutes: null` is Off:
 * the game sets nothing and plays as before. You are not restricted, only the AIs.
 */
export const NO_RUSH_CHOICES: readonly { minutes: number | null; label: string }[] = [
  { minutes: null, label: 'Off' }, { minutes: 1, label: '1 min' }, { minutes: 3, label: '3 min' }, { minutes: 5, label: '5 min' }, { minutes: 10, label: '10 min' },
];

/** A stored or typed no-rush choice as a game setting: one of the offered minutes (a number or a numeric string), else Off (null). */
export function noRushOf(value: unknown): number | null {
  const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  return typeof n === 'number' && NO_RUSH_CHOICES.some((c) => c.minutes === n) ? n : null;
}

/** The no-rush window in sim ticks: `minutes` of game time at the sim's 30 ticks a second (`TICKS_PER_SECOND`). */
export const noRushTicksOf = (minutes: number): number => Math.round(minutes * 60 * 30);

export const MAX_SLOTS = 8;

export interface SlotChoice {
  mode: SlotMode;
  /** One of the twelve sides, or Random (drawn when the game starts, `requestOf`). */
  side: SideChoice;
  /** Index into `PLAYER_COLORS`. */
  color: number;
  /** 1-based start position of the map, or `random`. */
  start: number | 'random';
  /** Team: 0 (None, also absent) or 1 to 4; players on one team are allies (`requestOf` passes it on only above 0). */
  team?: number;
}

/** The team numbers a slot offers: None, then teams 1 to 4 (the original's `team:0` to `team:4` strings). */
export const TEAM_CHOICES: readonly number[] = [0, 1, 2, 3, 4];

export interface SetupModel {
  mapId: string;
  /** One entry per start position of the map (at most `MAX_SLOTS`). */
  slots: SlotChoice[];
  cash: number;
  /** Build queue size: absent is Original (each producer's own limit, the game sets nothing); a number overrides every producer's limit. */
  queueLimit?: number;
  /** No rush, in minutes (1, 3, 5 or 10): AI players start no attack before that much game time has passed. Absent is Off. */
  noRush?: number;
}

/** The screen's first answer for a map: you (the default side, blue, position 1) against a Medium AI of the other army (red, position 2); every further slot closed. */
export function defaultSetup(mapId: string, players: number): SetupModel {
  const n = Math.max(2, Math.min(MAX_SLOTS, Math.trunc(players)));
  const slots: SlotChoice[] = [];
  const mine = defaultSide();
  const theirs = otherSide(mine);
  for (let i = 0; i < n; i++) {
    if (i === 0) slots.push({ mode: 'human', side: mine, color: 2, start: 1 });
    else if (i === 1) slots.push({ mode: 'normal', side: theirs, color: 1, start: 2 });
    else slots.push({ mode: 'closed', side: i % 2 === 0 ? mine : theirs, color: freeColor(slots), start: i + 1 });
  }
  return { mapId, slots, cash: DEFAULT_CASH };
}

const isOpen = (s: SlotChoice): boolean => s.mode !== 'closed';

/** The lowest colour no open slot uses. */
export function freeColor(slots: readonly SlotChoice[]): number {
  const used = new Set(slots.filter(isOpen).map((s) => s.color));
  for (let c = 0; c < PLAYER_COLORS.length; c++) if (!used.has(c)) return c;
  return 0;
}

/** The lowest start position (1 to `starts`) no open slot holds, or `random` when every one is held. */
export function freeStart(slots: readonly SlotChoice[], starts: number): number | 'random' {
  const used = new Set(slots.filter(isOpen).map((s) => s.start));
  for (let p = 1; p <= starts; p++) if (!used.has(p)) return p;
  return 'random';
}

/**
 * Changes one slot. Choosing Human for a slot makes the previous human an Medium AI (there is exactly one); choosing a colour another open slot already
 * has swaps the two colours, so colours stay unique; choosing a start position another open slot has leaves that slot with no start (Random). Opening a closed slot whose colour or
 * start another player took while it was closed gives it a free one. Returns a new model.
 */
export function setSlot(m: SetupModel, index: number, patch: Partial<SlotChoice>): SetupModel {
  const slots = m.slots.map((s) => ({ ...s }));
  const me = slots[index];
  if (me === undefined) return m;
  const before = { ...me };
  Object.assign(me, patch);
  if (patch.mode === 'human') {
    slots.forEach((s, i) => { if (i !== index && s.mode === 'human') s.mode = 'normal'; });
  }
  if (patch.mode !== undefined && patch.mode !== 'closed' && before.mode === 'closed') {
    // opening a slot: make sure its colour and its start are free (an open player may have taken this slot's start while it was closed)
    const clash = slots.findIndex((s, i) => i !== index && isOpen(s) && s.color === me.color);
    if (clash >= 0) me.color = freeColor(slots.filter((_, i) => i !== index));
    const others = slots.filter((_, i) => i !== index);
    if (before.start !== 'random' && others.some((s) => isOpen(s) && s.start === before.start)) {
      // its old start counts as the first free one, also for a swap below (a start asked for in the same change)
      before.start = freeStart(others, slots.length);
      if (patch.start === undefined) me.start = before.start;
    }
  }
  if (patch.color !== undefined && isOpen(me)) {
    const other = slots.find((s, i) => i !== index && isOpen(s) && s.color === me.color);
    if (other !== undefined) other.color = before.color;
  }
  if (patch.start !== undefined && patch.start !== 'random' && isOpen(me)) {
    // the player who had it is left with no start (Random: a free one is drawn when the game starts), so placing one player never moves another (solar.io, 2026-12-09)
    const other = slots.find((s, i) => i !== index && isOpen(s) && s.start === me.start);
    if (other !== undefined) other.start = 'random';
  }
  return { ...m, slots };
}

export function setCash(m: SetupModel, cash: number): SetupModel {
  return { ...m, cash: Math.max(0, Math.trunc(Number.isFinite(cash) ? cash : DEFAULT_CASH)) };
}

/** Sets the game-wide queue limit (null = Original). Returns a new model. */
export function setQueueLimit(m: SetupModel, limit: number | null): SetupModel {
  const { queueLimit: _old, ...rest } = m;
  void _old;
  const next = queueLimitOf(limit);
  return next === null ? rest : { ...rest, queueLimit: next };
}

/** Sets the no-rush window (null = Off). Returns a new model. */
export function setNoRush(m: SetupModel, minutes: number | null): SetupModel {
  const { noRush: _old, ...rest } = m;
  void _old;
  const next = noRushOf(minutes);
  return next === null ? rest : { ...rest, noRush: next };
}

/** The index in `NO_RUSH_CHOICES` a model shows (Off when it has none). */
export function noRushChoiceIndex(m: SetupModel): number {
  if (m.noRush === undefined) return 0;
  const i = NO_RUSH_CHOICES.findIndex((c) => c.minutes === m.noRush);
  return i >= 0 ? i : 0;
}

/** The index in `QUEUE_CHOICES` a model shows: its limit if that is one of the choices, else the nearest (a URL may ask for 12). */
export function queueChoiceIndex(m: SetupModel): number {
  if (m.queueLimit === undefined) return 0;
  const exact = QUEUE_CHOICES.findIndex((c) => c.limit === m.queueLimit);
  return exact >= 0 ? exact : 0;
}

/** What stops the game from starting: nothing when the list is empty. */
export function problems(m: SetupModel): string[] {
  const out: string[] = [];
  const open = m.slots.filter(isOpen);
  if (open.filter((s) => s.mode === 'human').length !== 1) out.push('There must be exactly one human player.');
  if (open.length < 2) out.push('Open at least one more slot for an opponent.');
  const colors = open.map((s) => s.color);
  if (new Set(colors).size !== colors.length) out.push('Two players share a colour.');
  const fixed = open.map((s) => s.start).filter((s): s is number => s !== 'random');
  if (new Set(fixed).size !== fixed.length) out.push('Two players share a start position.');
  if (fixed.some((s) => s < 1 || s > m.slots.length)) out.push('A start position is not on this map.');
  return out;
}

/** What the sim worker is told for one slot. */
export interface SkirmishSlotRequest {
  kind: 'human' | 'ai';
  difficulty: AiLevel | null;
  faction: string;
  /** Index into `PLAYER_COLORS`. */
  color: number;
  /** 1-based start position (resolved). */
  start: number;
  side: Side;
  /** Team 1 to 4; absent when the slot has none (so a game without teams asks the sim exactly as before). */
  team?: number;
}

export interface SkirmishRequestV2 {
  /** The human first (player 1), then the AIs in slot order (players 2...). */
  slots: SkirmishSlotRequest[];
  startingCash: number;
  /** Build queue size; absent unless the game sets one. */
  queueLimit?: number;
  /** No rush in minutes; absent unless the game sets one. */
  noRush?: number;
}

/** Resolves random start positions with `random()` (a number in [0, 1)) among the positions the other slots leave free; the human is player 1. */
export function requestOf(m: SetupModel, random: () => number = Math.random): SkirmishRequestV2 {
  const bad = problems(m);
  if (bad.length > 0) throw new RangeError(bad.join(' '));
  const open = m.slots.filter(isOpen);
  const taken = new Set(open.map((s) => s.start).filter((s): s is number => s !== 'random'));
  const free: number[] = [];
  for (let p = 1; p <= m.slots.length; p++) if (!taken.has(p)) free.push(p);
  const resolved = open.map((s): SkirmishSlotRequest => {
    let start: number;
    if (s.start === 'random') {
      const pick = free.splice(Math.min(free.length - 1, Math.floor(random() * free.length)), 1)[0];
      if (pick === undefined) throw new RangeError('no start position left for a random slot');
      start = pick;
    } else start = s.start;
    return {
      kind: s.mode === 'human' ? 'human' : 'ai',
      difficulty: s.mode === 'easiest' || s.mode === 'easy' || s.mode === 'normal' || s.mode === 'hard' ? s.mode : null,
      // a Random slot draws its side from the offered sides after the start positions are settled, in slot order
      faction: '', color: s.color, start, side: defaultSide(),
      ...(s.team === undefined || s.team <= 0 ? {} : { team: s.team }),
    };
  });
  open.forEach((s, i) => {
    const side: Side = s.side === RANDOM_SIDE ? drawSide(random) : s.side;
    resolved[i] = { ...(resolved[i] as SkirmishSlotRequest), side, faction: sideInfo(side).faction };
  });
  resolved.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'human' ? -1 : 1));
  return { slots: resolved, startingCash: m.cash, ...(m.queueLimit === undefined ? {} : { queueLimit: m.queueLimit }), ...(m.noRush === undefined ? {} : { noRush: m.noRush }) };
}

/**
 * `?map=<id>` and friends for QA: `faction=<side key or faction id: usa, usaLaser, chinaNuke ...>`, `ai=easy|medium|normal|hard|none` (one opponent; default medium), `color=0..7`, `aicolor=0..7`, `start=<n>`,
 * `aistart=<n>`, `cash=<n>`, `queue=<1..99>` (build queue size; absent is Original), `norush=<1|3|5|10>` (minutes the AIs do not attack; absent is Off), `opponents=<n>` (several identical AIs, up to the map's slots). Returns the model; the caller decides whether to show it or start it.
 */
export function setupFromParams(params: URLSearchParams, mapId: string, players: number): SetupModel {
  const m = defaultSetup(mapId, players);
  const side: SideChoice = sideChoiceFromParam(params.get('faction'));
  const num = (key: string): number | null => {
    const v = params.get(key);
    if (v === null) return null;
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) ? n : null;
  };
  const ai = params.get('ai');
  const mode: SlotMode = ai === 'easy' ? 'easy' : ai === 'hard' ? 'hard' : ai === 'none' ? 'closed' : 'normal';
  const opponents = Math.max(mode === 'closed' ? 0 : 1, Math.min(m.slots.length - 1, num('opponents') ?? 1));
  const slots = m.slots.map((s) => ({ ...s }));
  const human = slots[0] as SlotChoice;
  human.side = side;
  const start = num('start');
  if (start !== null && start >= 1 && start <= slots.length) human.start = start;
  const color = num('color');
  if (color !== null && color >= 0 && color < PLAYER_COLORS.length) human.color = color;
  const aiColor = num('aicolor');
  const aiStart = num('aistart');
  const used = new Set<number>([human.start as number]);
  const colorsUsed = new Set<number>([human.color]);
  for (let i = 1; i < slots.length; i++) {
    const s = slots[i] as SlotChoice;
    if (i > opponents) { s.mode = 'closed'; continue; }
    s.mode = mode === 'closed' ? 'closed' : mode;
    s.side = side === RANDOM_SIDE ? RANDOM_SIDE : otherSide(side);
    // positions and colours: the one asked for (slot 1 only), else the default's, else the first free
    const wantStart = i === 1 && aiStart !== null && aiStart >= 1 && aiStart <= slots.length ? aiStart : (m.slots[i] as SlotChoice).start;
    let p = typeof wantStart === 'number' && !used.has(wantStart) ? wantStart : 0;
    if (p === 0) for (let q = 1; q <= slots.length; q++) if (!used.has(q)) { p = q; break; }
    s.start = p;
    used.add(p);
    const wantColor = i === 1 && aiColor !== null && aiColor >= 0 && aiColor < PLAYER_COLORS.length ? aiColor : (m.slots[i] as SlotChoice).color;
    let c = !colorsUsed.has(wantColor) ? wantColor : -1;
    if (c < 0) for (let q = 0; q < PLAYER_COLORS.length; q++) if (!colorsUsed.has(q)) { c = q; break; }
    s.color = c;
    colorsUsed.add(c);
  }
  const cash = num('cash');
  const queue = queueLimitOf(params.get('queue'));
  const noRush = noRushOf(params.get('norush'));
  return { mapId, slots, cash: cash !== null && cash >= 0 ? cash : DEFAULT_CASH, ...(queue === null ? {} : { queueLimit: queue }), ...(noRush === null ? {} : { noRush }) };
}
