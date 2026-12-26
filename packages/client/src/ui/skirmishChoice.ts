// The skirmish setup screen's choices as data (plan 6.12 step 5): which maps are offered, what a choice turns into. Pure.
import type { MapIndexV0 } from '@threat-command/packs';
import { qualify } from '../content/ids';
import type { SideInfo } from '../content/sides';

export type { SideInfo };

// The sides a game offers come from its ruleset's factions and its manifest (content/sides.ts), set once the ruleset is known (`configureSides`). The engine names no side: a key is a
// string, and the first side is the default, the one a new setup gives the person at the keyboard.
const table = new Map<string, SideInfo>();
export type Side = string;
/** The keys of the offered sides in order. Filled in place by `configureSides`, so a module that imported the array sees the sides of the game being played. */
export const SIDE_KEYS: Side[] = [];

/** The setup screen's extra entry: a side drawn from the offered sides with the setup's random source when the game starts (EA offers Random, `GUIUtil.cpp:245`). */
export const RANDOM_SIDE = 'random' as const;
export type SideChoice = Side | typeof RANDOM_SIDE;
/** What a side drop-down lists: the offered sides in order, then Random. Filled in place like `SIDE_KEYS`. */
export const SIDE_CHOICES: SideChoice[] = [RANDOM_SIDE];

/** Sets the offered sides (`sideTable` of content/sides.ts). Replaces the previous game's. */
export function configureSides(sides: readonly (readonly [Side, SideInfo])[]): void {
  table.clear();
  SIDE_KEYS.length = 0;
  for (const [key, info] of sides) { table.set(key, info); SIDE_KEYS.push(key); }
  SIDE_CHOICES.length = 0;
  SIDE_CHOICES.push(...SIDE_KEYS, RANDOM_SIDE);
}

/**
 * The first offered side: the default of a new setup and of an unknown `?faction=`. Before the ruleset is loaded there are none, and the setup screen already holds a placeholder model
 * (replaced when the screen is shown); that model names no side (`''`), and `sideInfo` refuses to resolve it.
 */
export function defaultSide(): Side {
  return SIDE_KEYS[0] ?? '';
}

/** What a key stands for. A key the game does not offer (a stale saved choice, another game's) is the default side's. */
export function sideInfo(side: SideChoice): SideInfo {
  const info = table.get(side) ?? table.get(defaultSide());
  if (info === undefined) throw new Error('no sides are configured: the ruleset has not been loaded');
  return info;
}

export const sideLabel = (c: SideChoice): string => (c === RANDOM_SIDE ? 'Random' : sideInfo(c).label);

/** The side a random choice becomes: one of the offered sides, uniformly, from `random()` in [0, 1). */
export function drawSide(random: () => number): Side {
  return SIDE_KEYS[Math.min(SIDE_KEYS.length - 1, Math.max(0, Math.floor(random() * SIDE_KEYS.length)))] as Side;
}

/** The side whose faction id this is (a skirmish player's faction), or null. */
export const sideOfFaction = (faction: string): Side | null => SIDE_KEYS.find((k) => sideInfo(k).faction === faction) ?? null;

/** The faction of the first offered side of an army (`family`), or null when the game has none. */
export const firstFactionOfFamily = (family: string): string | null => {
  const k = SIDE_KEYS.find((s) => sideInfo(s).family === family);
  return k === undefined ? null : sideInfo(k).faction;
};

/** `?faction=` value to a side: the key, the key lower-cased, or the faction id; anything else is the default side. */
export function sideFromParam(raw: string | null): Side {
  if (raw === null) return defaultSide();
  const lower = raw.toLowerCase();
  return SIDE_KEYS.find((k) => k.toLowerCase() === lower || sideInfo(k).faction.toLowerCase() === lower) ?? defaultSide();
}

/** `?faction=random` is the Random entry; anything else is `sideFromParam`. */
export function sideChoiceFromParam(raw: string | null): SideChoice {
  return raw !== null && raw.toLowerCase() === RANDOM_SIDE ? RANDOM_SIDE : sideFromParam(raw);
}

/** `label` is what a list shows: the map's name and its number of starting positions, "Tournament Desert (2)" (EA's `MapCache::addMap` appends ` (%d)` to every map with two or more). */
export interface SkirmishMapChoice { id: string; label: string; players: number; /** The name alone, without the count. */ name: string }

/**
 * Maps EA keeps out of its skirmish list on purpose: `populateMapListboxNoReset` skips these two files ("Patch 1.03 -- Purposely filter out these broken maps that exist in
 * Generals", MapUtil.cpp). They stay loadable by `?map=`.
 */
const EA_HIDDEN_MAPS: ReadonlySet<string> = new Set(['zh.armored-fury', 'zh.scorched-earth']);

const byName = (a: string, b: string): number => { const x = a.toLowerCase(); const y = b.toLowerCase(); return x < y ? -1 : x > y ? 1 : 0; };

const choiceOf = (m: MapIndexV0['maps'][number]): SkirmishMapChoice => { const name = m.label ?? m.id; return { id: m.id, name, label: `${name} (${m.players})`, players: m.players }; };
const byGroup = (a: SkirmishMapChoice, b: SkirmishMapChoice): number => a.players - b.players || byName(a.label, b.label);

/**
 * The official skirmish maps with room for two players or more, as EA's skirmish list shows them (`populateMapListboxNoReset`): grouped by number of starting
 * positions, fewest first, each group by name without regard to case; every label ends with the count, "Name (4)".
 */
export function skirmishMaps(index: MapIndexV0): SkirmishMapChoice[] {
  return index.maps.filter((m) => m.official && m.skirmish && m.players >= 2 && !EA_HIDDEN_MAPS.has(m.id)).map(choiceOf).sort(byGroup);
}

/**
 * The custom skirmish maps: the ones that are not EA's (a player's, from the install's `Maps/` folder), in the same order and labels as the official list. EA's second list is
 * the "user maps" radio of `SkirmishMapSelectMenu` (`populateMapListbox(listbox, usesSystemMapDir = false)`).
 */
export function customSkirmishMaps(index: MapIndexV0): SkirmishMapChoice[] {
  return index.maps.filter((m) => !m.official && m.skirmish && m.players >= 2).map(choiceOf).sort(byGroup);
}

/** The two lists of the setup screen: EA's "Official Maps" and the rest, "Custom Maps". */
export interface SkirmishMapLists { official: readonly SkirmishMapChoice[]; custom: readonly SkirmishMapChoice[] }
export const skirmishMapLists = (index: MapIndexV0): SkirmishMapLists => ({ official: skirmishMaps(index), custom: customSkirmishMaps(index) });

export interface SetupChoice {
  mapId: string;
  side: Side;
  /** 1-based start position of the local player. */
  start: number;
  /** `none` = an empty map, `inert` = an enemy base (command center and dozer, no AI; decision S3). */
  opponent: 'none' | 'inert';
  cash: number;
}

export const DEFAULT_CASH = 10000;

/** The other side: the inert base is the first offered side of another army (in the stock game: USA meets China; China and GLA meet USA). */
export const otherSide = (s: Side): Side => SIDE_KEYS.find((k) => sideInfo(k).family !== sideInfo(s).family) ?? defaultSide();

/** The start position the inert opponent takes: the first free one counting from 1. */
export function opponentStart(start: number, players: number): number {
  for (let i = 1; i <= players; i++) if (i !== start) return i;
  return start;
}

export interface SkirmishRequest {
  faction: string;
  start: number;
  opponent: { kind: 'none' } | { kind: 'inert'; faction: string; start: number };
  startingCash: number;
}

/** What the sim worker is asked to start. Throws for a start position the map does not have. */
export function skirmishRequest(c: SetupChoice, players: number): SkirmishRequest {
  if (!Number.isInteger(c.start) || c.start < 1 || c.start > players) throw new RangeError(`start position ${c.start} is not one of the map's ${players}`);
  return {
    faction: sideInfo(c.side).faction,
    start: c.start,
    opponent: c.opponent === 'none' ? { kind: 'none' } : { kind: 'inert', faction: sideInfo(otherSide(c.side)).faction, start: opponentStart(c.start, players) },
    startingCash: Math.max(0, Math.trunc(c.cash)),
  };
}

/**
 * Parses `?map=`, `?faction=`, `?start=`, `?opponent=`, `?cash=` into a choice (a map given without the others starts a game as the default side against the inert base). A bare map
 * slug is a map of `namespace`, the game's id namespace.
 */
export function choiceFromParams(params: URLSearchParams, namespace: string): SetupChoice | null {
  const raw = params.get('map');
  if (raw === null) return null;
  const side = sideFromParam(params.get('faction'));
  const start = Number.parseInt(params.get('start') ?? '1', 10);
  const cash = Number.parseInt(params.get('cash') ?? String(DEFAULT_CASH), 10);
  return {
    mapId: qualify(namespace, raw),
    side, start: Number.isFinite(start) && start >= 1 ? start : 1,
    opponent: params.get('opponent') === 'none' ? 'none' : 'inert',
    cash: Number.isFinite(cash) && cash >= 0 ? cash : DEFAULT_CASH,
  };
}
