// The campaign screens' model (docs/plans/campaign.md section 4, docs/plans/campaign-act1.md section 5): the setup a mission starts with, the objectives as the panel lists them,
// the timers it counts down, the difficulty's line, the general a mission lets you pick, the board's stages and locks, the `?mission=` link and the score screen's line. Pure: no
// DOM, no storage, no clock.
import { MISSION_DIFFICULTIES } from '@threat-command/packs';
import type { CompiledMission, MissionDifficulty, MissionDoc, MissionObjective, MissionStart, ObjectiveState } from '@threat-command/packs';
import { TICKS_PER_SECOND } from '@threat-command/sim';
import type { MissionView } from '@threat-command/sim';
import { sideInfo } from '@threat-command/client/ui/skirmishChoice';
import type { GeneralEntry, ModeEntry } from '@threat-command/client/content/contentSet';
import type { SkirmishSlotSetup } from '../../../sim/protocol';
import { FACTION_LABEL, factionLookOf, joinList } from '../factions';
import type { FactionKey } from '../factions';
import { GENERAL_RANDOM, GENERAL_STANDARD, MODE_RANDOM, generalOf, modeOf, newSetup, withCash, withNoRush, withSlot, withSuperweapons, withTeam } from '../setupModel';
import type { Setup2050 } from '../setupModel';
import { isDifficulty } from './store';
import type { CampaignStore } from './store';

export const DIFFICULTY_LABEL: Readonly<Record<MissionDifficulty, string>> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

/** The AI level's name as the skirmish setup says it (`SLOT_MODES`: a Normal AI is called Medium there). */
const AI_LEVEL_WORDS: Readonly<Record<MissionDifficulty, string>> = { easy: 'an Easy AI', normal: 'a Medium AI', hard: 'a Hard AI' };

/** A mission faction as the theme's key (the look's emblem and lamp); null for one the theme does not know. */
export function missionFaction(f: string): FactionKey | null {
  const k = factionLookOf(f);
  return k === null || k === 'random' ? null : k;
}

/** The person's faction in a mission (slot 1). */
export function playerFaction(doc: Pick<MissionDoc, 'players'>): FactionKey | null {
  const p = doc.players.find((x) => x.kind === 'human');
  return p === undefined ? null : missionFaction(p.faction);
}

const factionLabel = (f: string): string => { const k = missionFaction(f); return k === null ? f : FACTION_LABEL[k]; };

/** A side as the screens name it ("Kiln", "Null Directive"); one the theme does not know keeps its key. */
export const sideName = (side: string): string => factionLabel(side);

/**
 * The sides in a mission's words: "Argent against Kiln" (the person's faction, then the others', each once). Computer players on your team are your allies: "Kiln with Argent and
 * Fray against Null Directive". A mission that lets you pick your side, read before the pick, offers its sides: "Argent, Kiln or Fray against Null Directive".
 */
export function sidesOf(doc: Pick<MissionDoc, 'players'> & Partial<Pick<MissionDoc, 'sides'>>): string {
  const mine = doc.players.find((p) => p.kind === 'human');
  const foes = [...new Set(doc.players.filter((p) => p.kind !== 'human' && p.team !== mine?.team).map((p) => factionLabel(p.faction)))];
  const picking = mine !== undefined && mine.faction === SIDE_PICK && picksSide(doc);
  const me = mine === undefined ? '' : picking ? joinList((doc.sides ?? []).map(factionLabel)) : factionLabel(mine.faction);
  const allies = picking ? [] : alliesOf(doc);
  const withAllies = allies.length === 0 ? me : `${me} with ${joinList(allies, 'and')}`;
  return foes.length === 0 ? withAllies : `${withAllies} against ${foes.join(' and ')}`;
}

/** The computer players on your team, by side ("Argent", "Fray"), each once: the allies the briefing names and the result card lists. Empty in every mission before the finale. */
export function alliesOf(doc: Pick<MissionDoc, 'players'>): string[] {
  const mine = doc.players.find((p) => p.kind === 'human');
  if (mine === undefined) return [];
  return [...new Set(doc.players.filter((p) => p.kind === 'ai' && p.team === mine.team).map((p) => factionLabel(p.faction)))];
}

// ── the side a mission lets you pick (docs/plans/campaign-act4.md section 3, E3; docs/formats/mission.md, Sides)

/** The human `faction` that lets the person pick their side at the briefing (with the document's `sides`). */
export const SIDE_PICK = 'pick';

/** Whether the mission lets the person pick their side: it lists two or more `sides`. */
export function picksSide(doc: Partial<Pick<MissionDoc, 'sides'>>): boolean {
  return (doc.sides?.length ?? 0) >= 2;
}

/**
 * A mission as one side plays it: every player, group, team, object and trigger with a `side` list kept only for that side (the list dropped), and the person's faction `"pick"`
 * made that side. It is the projection `compileMission` makes (packages/packs/src/mission.ts), so the briefing, the panel and the result card read the same players and lines
 * the game runs. A side that is not one of `sides` reads as the first; a mission with no `sides` comes back as it is.
 */
export function sideDoc(doc: MissionDoc, side: string | null | undefined): MissionDoc {
  if (!picksSide(doc)) return doc;
  const sides = doc.sides as string[];
  const s = side !== null && side !== undefined && sides.includes(side) ? side : (sides[0] as string);
  const keep = <T extends { side?: string[] }>(list: readonly T[]): T[] =>
    list.filter((e) => e.side === undefined || e.side.includes(s)).map((e) => { const { side: _list, ...rest } = e; return rest as T; });
  const players = keep(doc.players).map((p) => (p.kind === 'human' && p.faction === SIDE_PICK ? { ...p, faction: s } : p));
  return { ...doc, players, units: keep(doc.units), teams: keep(doc.teams), triggers: keep(doc.triggers), ...(doc.objects === undefined ? {} : { objects: keep(doc.objects) }) };
}

/** One card of the briefing's Side picker: the side's key as the document names it (`kiln`), the theme's look for it, its name and one line on it. */
export interface SideChoice { key: string; faction: FactionKey | null; name: string; line: string }

/** The sides the briefing offers, in the document's order, each with its faction's one-line identity (`identity`, read from the ruleset's strings). Empty for a mission with no pick. */
export function sideChoices(doc: Partial<Pick<MissionDoc, 'sides'>>, identity: (k: FactionKey) => string): SideChoice[] {
  if (!picksSide(doc)) return [];
  return (doc.sides ?? []).map((key) => { const faction = missionFaction(key); return { key, faction, name: factionLabel(key), line: faction === null ? '' : identity(faction) }; });
}

/**
 * The side a briefing opens on, for a mission that lets you pick one: the first of `prefer` (the link's `&side=`, the side last started on this mission, the side its best win
 * was won with) that the mission offers; else its first side. Null for a mission with no pick.
 */
export function briefingSide(doc: Partial<Pick<MissionDoc, 'sides'>>, ...prefer: readonly (string | null | undefined)[]): string | null {
  if (!picksSide(doc)) return null;
  const sides = doc.sides as string[];
  return prefer.find((s): s is string => typeof s === 'string' && sides.includes(s)) ?? (sides[0] as string);
}

/** A save's or a replay's `start.mission`, when it is one (the launcher wrote it; anything else is not a mission game). */
export function asMissionStart(x: unknown): MissionStart | null {
  if (x === null || typeof x !== 'object') return null;
  const { id, difficulty, mission } = x as Record<string, unknown>;
  if (typeof id !== 'string' || id === '' || !isDifficulty(difficulty) || mission === null || typeof mission !== 'object') return null;
  if ((mission as { schema?: unknown }).schema !== 'gen.mission/0' || (mission as { id?: unknown }).id !== id) return null;
  return x as MissionStart;
}

/** The slot colours, as the challenges and the first game give them: you in the second colour, the first AI in the first. */
const COLORS = [2, 1, 0, 3, 4, 5, 6, 7];

/**
 * The skirmish setup a mission starts with: one slot per start of its map; each slot player at the setup slot of its number (you at slot 1), with its faction, start, team, AI
 * level and general pinned, so nothing is drawn at random; every other start closed. The money, the no-rush time and the superweapons come from the mission. Script players are not
 * slots: the host adds them from `SkirmishSetup.mission`.
 */
export function missionSetup(m: CompiledMission, mapStarts: number): Setup2050 {
  const slotPlayers = m.players.filter((p) => p.kind !== 'script');
  const starts = Math.max(mapStarts, ...slotPlayers.map((p) => p.slot), ...slotPlayers.map((p) => p.start));
  let s = newSetup({ source: 'core', slug: m.map.core }, starts);
  const modes: string[] = [];
  const generals: string[] = [];
  for (let i = 0; i < s.model.slots.length; i++) {
    const p = slotPlayers.find((x) => x.slot === i + 1);
    const color = COLORS[i] ?? i;
    modes.push('defensive');
    if (p === undefined) {
      s = withSlot(s, i, { mode: 'closed', start: i + 1, color });
      generals.push('standard');
      continue;
    }
    s = withSlot(s, i, { mode: p.kind === 'human' ? 'human' : p.level, side: missionFaction(p.faction) ?? p.faction, color, start: p.start });
    s = withTeam(s, i, p.team);
    // a "pick" the compile was not given a choice for plays Standard (the launcher always passes the briefing's pick, so this is only a guard)
    generals.push(p.general === GENERAL_PICK ? GENERAL_STANDARD : p.general);
  }
  s = withCash(s, m.setup.cash);
  // the mission's no-rush time as it is: the setup's own choices (1, 3, 5, 10 minutes) do not have to include it, and the game takes any number of minutes
  const noRush = m.setup.noRushMinutes;
  s = withNoRush(s, null);
  if (noRush !== undefined && noRush > 0) s = { ...s, model: { ...s.model, noRush } };
  s = withSuperweapons(s, m.setup.superweapons === 'none' ? 'none' : 'one');
  return { ...s, modes, generals };
}

/**
 * The slots a mission game starts with, read straight from its setup: every open slot in slot order (you first), each faction, start, team and general as the mission pins them, so
 * nothing is drawn. The skirmish path (`slotsForGame`) asks the shared setup rules first, which refuse a game with one open slot; a mission may have only you (Pine Recon, Lift and
 * Dark Harbour: docs/plans/campaign-act1.md section 1, row 4), so it does not go through them. For a mission with an opponent slot it gives what `slotsForGame` gives.
 */
export function missionSlots(s: Setup2050, modes: readonly ModeEntry[] = [], generals: readonly GeneralEntry[] = []): SkirmishSlotSetup[] {
  const out: SkirmishSlotSetup[] = [];
  s.model.slots.forEach((x, i) => {
    if (x.mode === 'closed' || x.side === 'random' || x.start === 'random') return;
    const faction = sideInfo(x.side).faction;
    const team = s.teams[i] ?? 0;
    const difficulty = x.mode === 'easiest' || x.mode === 'easy' || x.mode === 'normal' || x.mode === 'hard' ? x.mode : null;
    const base: SkirmishSlotSetup = { kind: x.mode === 'human' ? 'human' : 'ai', difficulty, faction, color: x.color, start: x.start, ...(team > 0 ? { team } : {}) };
    if (generals.some((g) => g.faction === faction)) {
      const g = generalOf(s, i, generals);
      out.push({ ...base, general: g === GENERAL_RANDOM || g === '' ? GENERAL_STANDARD : g });
      return;
    }
    const mode = modeOf(s, i, modes);
    const pinned = mode === MODE_RANDOM ? modes[0]?.key ?? '' : mode;
    out.push(pinned === '' ? base : { ...base, mode: pinned });
  });
  return [...out.filter((o) => o.kind === 'human'), ...out.filter((o) => o.kind !== 'human')];
}

// ── the general a mission lets you pick (docs/plans/campaign-act1.md section 1, row 10)

/** The human `general` that lets the person choose at the briefing. */
export const GENERAL_PICK = 'pick';

/** Whether the mission lets the person pick their general. */
export function picksGeneral(doc: Pick<MissionDoc, 'players'>): boolean {
  return doc.players.some((p) => p.kind === 'human' && p.general === GENERAL_PICK);
}

/** The builders a mission can hand a person as their whole start: that start is there to raise a base (4.1 Boot), not to do without one. */
const BASE_BUILDERS: ReadonlySet<string> = new Set(['u2050.Assembler']);

/** Whether the person starts with no base (`base: "none"`) and stays without: they command only the units they are given. */
export function isBare(doc: Pick<MissionDoc, 'players'> & Partial<Pick<MissionDoc, 'units'>>): boolean {
  if (!doc.players.some((p) => p.kind === 'human' && p.base === 'none')) return false;
  const given = (doc.units ?? []).filter((t) => t.owner === 1).flatMap((t) => t.units.map((u) => u.template));
  return given.length === 0 || !given.every((t) => BASE_BUILDERS.has(t));
}

/** One choice of the briefing's General: its key, its name and one line on what it changes. */
export interface GeneralChoice { key: string; name: string; line: string }

/**
 * The generals the briefing offers for a pick mission: Standard first (the full roster, no tilt), then the faction's own generals in the game's order (Argent: Skyward, Hardlight,
 * Netrunner). Each line is the general's own tagline. Empty for a mission that does not let you pick. `faction` is the person's ruleset faction (`u2050.FactionArgent`) and its
 * label ("Argent"); `strings` reads the game's strings (`general.<key>.name`, `.tagline`).
 */
export function generalChoices(doc: Pick<MissionDoc, 'players'>, faction: { id: string; label: string }, generals: readonly GeneralEntry[], strings: (key: string) => string | undefined): GeneralChoice[] {
  if (!picksGeneral(doc)) return [];
  return [
    { key: GENERAL_STANDARD, name: 'Standard', line: `The full ${faction.label} roster, no tilt.` },
    ...generals.filter((g) => g.faction === faction.id).map((g) => ({ key: g.key, name: strings(`general.${g.key}.name`) ?? g.label, line: strings(`general.${g.key}.tagline`) ?? '' })),
  ];
}

/** The general a briefing opens on: the link's, when it is one of the choices, else Standard. Null for a mission with no choice. */
export function briefingGeneral(choices: readonly GeneralChoice[], link: string | null): string | null {
  if (choices.length === 0) return null;
  return choices.some((c) => c.key === link) ? (link as string) : GENERAL_STANDARD;
}

// ── the board (docs/plans/campaign-act1.md section 5): an act's missions in stages, each card Locked, Open, Next or Done

export type CardState = 'locked' | 'open' | 'next' | 'done';

/** In-act `after`: the ids a mission waits on that are missions of the same act. */
const inAct = (doc: Pick<MissionDoc, 'after'>, ids: ReadonlySet<string>): string[] => (doc.after ?? []).filter((id) => ids.has(id));

/**
 * An act's missions in stages, in play order: a mission's stage is one past the latest stage of the missions of its act it waits on (`after`), and a mission that waits on none of
 * them is in the first. A stage of more than one mission is played in any order (Act 1: 1.1, then 1.2 to 1.4, then 1.5). `missions` are one act's, in play order.
 */
export function stagesOf<T extends Pick<MissionDoc, 'id' | 'after'>>(missions: readonly T[]): T[][] {
  const byId = new Map(missions.map((m) => [m.id, m]));
  const ids = new Set(byId.keys());
  const level = new Map<string, number>();
  const visiting = new Set<string>();
  const levelOf = (m: T): number => {
    const known = level.get(m.id);
    if (known !== undefined) return known;
    if (visiting.has(m.id)) return 0; // a loop the validator should have refused: read it as no wait
    visiting.add(m.id);
    const deps = inAct(m, ids).map((id) => byId.get(id) as T);
    const l = deps.length === 0 ? 0 : 1 + Math.max(...deps.map(levelOf));
    visiting.delete(m.id);
    level.set(m.id, l);
    return l;
  };
  const stages: T[][] = [];
  for (const m of missions) { const l = levelOf(m); (stages[l] ??= []).push(m); }
  return stages.filter((s) => s !== undefined);
}

/** "1.1", "1.2 and 1.3", "1.2, 1.3 and 1.4". */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] as string}`;
}

/**
 * Why a mission is locked, or null when it is open: "Win 1.1 first", "Win 1.3 and 1.4 first" (the missions it waits on that are not won yet, by number). An `after` naming no
 * committed mission is not waited on (the content check refuses one; a mission removed later must not lock the board for good).
 */
export function lockOf(doc: Pick<MissionDoc, 'after'>, all: readonly Pick<MissionDoc, 'id' | 'number'>[], store: Pick<CampaignStore, 'missions'>): string | null {
  const open = (doc.after ?? []).flatMap((id) => { const m = all.find((x) => x.id === id); return m === undefined || store.missions[id] !== undefined ? [] : [m.number]; });
  return open.length === 0 ? null : `Win ${listWords(open)} first`;
}

/**
 * Every mission's card state, from `after` and the progress store: Done once won; Locked while a mission it waits on is not won; Next for the first open one not done, in play
 * order across the acts; Open for the rest. `lock` says why a locked one is locked.
 */
export function cardStates(all: readonly Pick<MissionDoc, 'id' | 'number' | 'after'>[], store: Pick<CampaignStore, 'missions'>): Map<string, { state: CardState; lock: string | null }> {
  const out = new Map<string, { state: CardState; lock: string | null }>();
  let next = false;
  for (const m of all) {
    if (store.missions[m.id] !== undefined) { out.set(m.id, { state: 'done', lock: null }); continue; }
    const lock = lockOf(m, all, store);
    if (lock !== null) { out.set(m.id, { state: 'locked', lock }); continue; }
    out.set(m.id, { state: next ? 'open' : 'next', lock: null });
    next = true;
  }
  return out;
}

/**
 * The mission that closes its act, or null while the act is still being written: the one that waits on every other mission of the act, directly or through the missions it waits
 * on (Act 1: 1.5 waits on 1.2 to 1.4, which wait on 1.1). An act of one mission has none, so Act 1 before 1.5 still says it continues in a later update.
 */
export function finaleOf<T extends Pick<MissionDoc, 'id' | 'after'>>(missions: readonly T[]): T | null {
  const byId = new Map(missions.map((m) => [m.id, m]));
  const ids = new Set(byId.keys());
  const ancestors = (m: T): Set<string> => {
    const seen = new Set<string>();
    const walk = (x: T): void => { for (const id of inAct(x, ids)) if (!seen.has(id)) { seen.add(id); walk(byId.get(id) as T); } };
    walk(m);
    return seen;
  };
  for (const m of missions) {
    if (inAct(m, ids).length === 0) continue;
    const before = ancestors(m);
    if (missions.every((x) => x.id === m.id || before.has(x.id))) return m;
  }
  return null;
}

/**
 * The campaign's last mission, or null while its last act is still being written: in the last act the words name (`CampaignWords.lastAct`), the mission that closes that act
 * (`finaleOf`), or the act's only mission (the finale is an act of one, which `finaleOf` cannot close: docs/plans/campaign-act4.md section 1, rows 8 and 13). Winning it completes
 * the campaign. An earlier act never does, however many of its missions are in.
 */
export function campaignFinaleOf<T extends Pick<MissionDoc, 'id' | 'after' | 'act'>>(missions: readonly T[], lastAct: number | null): T | null {
  if (lastAct === null) return null;
  const act = missions.filter((m) => m.act === lastAct);
  return finaleOf(act) ?? (act.length === 1 ? (act[0] as T) : null);
}

// ── timers (docs/plans/campaign-act1.md section 1, row 8)

/** A shown timer as the panel counts it down: its label and the whole seconds left (rounded up, so it reads 0:01 until the last tick). */
export interface TimerRow { id: string; label: string; seconds: number }

/**
 * The timers the panel shows now: each `shown` timer the mission has started and that has not run out, in the mission's order, with the seconds left at `tick`. A timer at zero
 * leaves the panel (the mission's own lines say what happens then). `label` reads the timer's words.
 */
export function timerRows(doc: Pick<MissionDoc, 'timers'>, view: Pick<MissionView, 'timers'> | null | undefined, tick: number, label: (id: string) => string): TimerRow[] {
  const running = new Map((view?.timers ?? []).map((t) => [t.id, t.end]));
  const out: TimerRow[] = [];
  for (const t of doc.timers ?? []) {
    const end = running.get(t.id);
    if (!t.shown || end === undefined) continue;
    const seconds = Math.ceil((end - tick) / TICKS_PER_SECOND);
    if (seconds > 0) out.push({ id: t.id, label: label(t.id), seconds });
  }
  return out;
}

/** The panel's `data-timers` marker: each timer it shows as `id:secondsLeft`. */
export const timersMarker = (rows: readonly Pick<TimerRow, 'id' | 'seconds'>[]): string => rows.map((r) => `${r.id}:${r.seconds}`).join(',');

// ── objectives

export type ShownState = Exclude<ObjectiveState, 'hidden'>;

/** One row of the objectives list: an objective the player has been given. */
export interface ObjectiveRow { id: string; kind: 'primary' | 'optional'; state: ShownState }

/** Each objective's state: the sim's view where it has one, else the state the mission starts it in. */
export function statesOf(objectives: readonly MissionObjective[], view: Pick<MissionView, 'objectives'> | null | undefined): Map<string, ObjectiveState> {
  const out = new Map<string, ObjectiveState>(objectives.map((o) => [o.id, o.start]));
  for (const o of view?.objectives ?? []) if (out.has(o.id)) out.set(o.id, o.state);
  return out;
}

/** The objectives the panel lists: the primary ones first, then the optional ones, each in the mission's order. A hidden objective is never listed. */
export function objectiveRows(objectives: readonly MissionObjective[], states: ReadonlyMap<string, ObjectiveState>): ObjectiveRow[] {
  const rows: ObjectiveRow[] = [];
  for (const kind of ['primary', 'optional'] as const) {
    for (const o of objectives) {
      if (o.kind !== kind) continue;
      const state = states.get(o.id) ?? o.start;
      if (state !== 'hidden') rows.push({ id: o.id, kind, state });
    }
  }
  return rows;
}

/**
 * A won mission's rows: a primary still open reads as done (the win is what it asked for, even where the trigger that would tick it shares the winning step, 4.4's relays),
 * and a way to do a primary that was not taken (`choiceOf`, 3.2's fourth crossing) is left out. A failed one stays failed.
 */
export function wonRows<T extends ObjectiveRow>(objectives: readonly MissionObjective[], rows: readonly T[]): T[] {
  const choice = new Set(objectives.filter((o) => o.choiceOf !== undefined).map((o) => o.id));
  return rows
    .filter((r) => !(r.state === 'active' && choice.has(r.id)))
    .map((r) => (r.state === 'active' && r.kind === 'primary' ? { ...r, state: 'complete' as const } : r));
}

/** The panel's `data-objectives` marker: every objective as `id:state`, in the mission's order (QA reads it; the panel never shows a hidden one). */
export const objectivesMarker = (objectives: readonly MissionObjective[], states: ReadonlyMap<string, ObjectiveState>): string =>
  objectives.map((o) => `${o.id}:${states.get(o.id) ?? o.start}`).join(',');

/** What changed between two readings, in the mission's order: objectives newly given, and objectives newly complete or failed. */
export function objectiveChanges(objectives: readonly MissionObjective[], before: ReadonlyMap<string, ObjectiveState>, now: ReadonlyMap<string, ObjectiveState>): { id: string; state: ShownState }[] {
  const out: { id: string; state: ShownState }[] = [];
  for (const o of objectives) {
    const a = before.get(o.id) ?? o.start;
    const b = now.get(o.id) ?? o.start;
    if (a !== b && b !== 'hidden') out.push({ id: o.id, state: b });
  }
  return out;
}

/** The objectives the briefing lists (those the mission starts with), and whether more come later. */
export function briefingObjectives(objectives: readonly MissionObjective[]): { rows: ObjectiveRow[]; more: boolean } {
  const rows = objectiveRows(objectives, new Map(objectives.map((o) => [o.id, o.start])));
  return { rows, more: objectives.some((o) => o.start === 'hidden') };
}

// ── difficulty

/** Whether any enemy force the mission sends is sized by the difficulty. */
function scales(doc: Pick<MissionDoc, 'teams' | 'units'>): boolean {
  return [...doc.teams, ...doc.units].some((t) => t.units.some((u) => typeof u.count !== 'number' && (u.count.easy !== u.count.normal || u.count.hard !== u.count.normal)));
}

/** "Medium AIs": a level said of more than one computer player. */
const AI_LEVEL_PLURAL: Readonly<Record<MissionDifficulty, string>> = { easy: 'Easy AIs', normal: 'Medium AIs', hard: 'Hard AIs' };

/**
 * What a difficulty means in this mission: the enemy AI's level (the first computer player not on your team), and fewer or more troops when the mission scales them ("Kiln plays
 * as an Easy AI and sends fewer troops at you."). A mission with allies says their level after it ("Argent and Fray fight beside you as Medium AIs.").
 */
export function difficultyLine(doc: Pick<MissionDoc, 'players' | 'teams' | 'units'>, d: MissionDifficulty): string {
  const mine = doc.players.find((p) => p.kind === 'human');
  const ai = doc.players.find((p) => p.kind === 'ai' && p.team !== mine?.team);
  const scaled = scales(doc);
  const troops = !scaled || d === 'normal' ? '' : d === 'easy' ? ' and sends fewer troops at you' : ' and sends more troops at you';
  let foe: string;
  if (ai === undefined || ai.kind !== 'ai') foe = scaled && d !== 'normal' ? `The enemy sends ${d === 'easy' ? 'fewer' : 'more'} troops at you.` : `${DIFFICULTY_LABEL[d]} difficulty.`;
  else { const f = missionFaction(ai.faction); foe = `${f === null ? 'The enemy' : FACTION_LABEL[f]} plays as ${AI_LEVEL_WORDS[ai.level[d]]}${troops}.`; }
  const allies = doc.players.flatMap((p) => (p.kind === 'ai' && mine !== undefined && p.team === mine.team ? [{ name: factionLabel(p.faction), level: p.level[d] }] : []));
  const one = allies[0];
  if (one === undefined) return foe;
  const beside = allies.length === 1 ? `${one.name} fights beside you as ${AI_LEVEL_WORDS[one.level]}.`
    : allies.every((a) => a.level === one.level) ? `${joinList(allies.map((a) => a.name), 'and')} fight beside you as ${AI_LEVEL_PLURAL[one.level]}.`
      : `${joinList(allies.map((a) => `${a.name} as ${AI_LEVEL_WORDS[a.level]}`), 'and')} fight beside you.`;
  return `${foe} ${beside}`;
}

/** The difficulty a briefing opens on: the link's, else the one last started, else the mission's own default (Easy for 1.1). */
export function briefingDifficulty(doc: Pick<MissionDoc, 'difficulty'>, link: MissionDifficulty | null, last: MissionDifficulty | undefined): MissionDifficulty {
  return link ?? last ?? doc.difficulty.default;
}

// ── the link

/**
 * `?mission=<id>[&difficulty=easy|normal|hard][&general=<key>][&side=<key>]`: the mission the link names, its difficulty (null when not given or not one of the three) and the
 * general it picks (null when not given; the briefing keeps it only for a mission that lets you pick, and only when it is one of the choices), or null with no mission. `side` is
 * there only when the link names one (the briefing keeps it only when the mission offers that side).
 */
export function missionLinkOf(params: URLSearchParams): { id: string; difficulty: MissionDifficulty | null; general: string | null; side?: string } | null {
  const id = params.get('mission')?.trim() ?? '';
  if (id === '') return null;
  const d = params.get('difficulty')?.trim().toLowerCase() ?? null;
  const g = params.get('general')?.trim().toLowerCase() ?? '';
  const side = params.get('side')?.trim().toLowerCase() ?? '';
  return { id, difficulty: isDifficulty(d) ? d : null, general: g === '' ? null : g, ...(side === '' ? {} : { side }) };
}

// ── the end

export type MissionResult = 'won' | 'lost';

/** How a finished game ended for the mission: won when the player's side won it, lost otherwise. The sim's `ended` decides when it has one; else the outcome. */
export function resultOf(outcome: 'victory' | 'defeat', ended: 'win' | 'lose' | null | undefined): MissionResult {
  if (ended === 'win') return 'won';
  if (ended === 'lose') return 'lost';
  return outcome === 'victory' ? 'won' : 'lost';
}

/** A mission's time in whole game seconds: the one value the progress keeps, and the one both the result card and the board show. */
export const completionSeconds = (tick: number): number => Math.floor(tick / TICKS_PER_SECOND);

/** Game seconds as m:ss (h:mm:ss past the hour): the one formatter for a mission's time. */
export function clockOf(seconds: number): string {
  const t = Math.max(0, Math.floor(seconds));
  const hh = Math.floor(t / 3600);
  const mm = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return hh > 0 ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

/** A brief's first sentences, up to about `max` characters, for the campaign list's card. */
export function teaser(text: string, max = 150): string {
  const sentences = text.match(/[^.!?]+[.!?]+(\s|$)/g)?.map((s) => s.trim()) ?? [text.trim()];
  let out = '';
  for (const s of sentences) {
    if (out !== '' && out.length + 1 + s.length > max) break;
    out = out === '' ? s : `${out} ${s}`;
  }
  return out;
}

export { MISSION_DIFFICULTIES };
