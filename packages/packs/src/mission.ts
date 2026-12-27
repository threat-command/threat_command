// `gen.mission/0`: a campaign mission (docs/formats/mission.md, plan docs/plans/campaign.md section 2).
// The types are the contract between the content, the host and the sim's mission director. `compileMission` is the only way a document reaches the sim.
// Pure: no DOM, no Node, no clock. Relative imports carry the .ts extension because `sim.ts` re-exports this file (see its header).

import { stableJson } from './json.ts';

/** 1-based player index in the match. Slot 1 is the person at the keyboard. */
export type Slot = number;
/** A count that depends on the difficulty. A plain number is the same on all three. */
export type Scaled = number | { easy: number; normal: number; hard: number };
export type MissionDifficulty = 'easy' | 'normal' | 'hard';
export type MissionAiLevel = 'easy' | 'normal' | 'hard';
export type ObjectiveState = 'hidden' | 'active' | 'complete' | 'failed';

/** `shown: true` draws the area as a ring on the ground, and `name` writes that name on a shown ring and the radar (both client only; never compiled). */
export interface MissionArea { id: string; circle: [x: number, y: number, r: number]; shown?: true; name?: string }
export interface MissionUnitCount { template: string; count: Scaled }
/**
 * The theft switch (campaign act 2, Five Fingers): while the mission runs, the named special power (the Jack's Override) also takes enemy objects of the listed kinds and keeps them until
 * they die. Compiled with the rest of `setup`; absent, the mission starts as every other one does and nothing is written to the world.
 */
export interface MissionOverrideTheft { power: string; kinds: string[] }

/** Units placed at the start (setup, not commands). */
export interface MissionGroup { team: string; owner: Slot; at: string; units: MissionUnitCount[]; side?: string[] }
/** Units a trigger spawns later. */
export interface MissionTeam { id: string; owner: Slot; units: MissionUnitCount[]; side?: string[] }
/** A shown timer's label is the words key `<words>.timer.<id>`. */
export interface MissionTimer { id: string; shown: boolean }
/**
 * A single object (a structure or unit), owned by `owner` and recorded under `team`. Owner `0` is neutral (a prop or a capturable): it is ignored by the spacing check.
 * Placed at the start, or, with `later: true`, not until a `placeObjects` action names its team (campaign act 3, A5). A team may mix start and later objects.
 */
export interface MissionObject { team: string; owner: Slot; template: string; at: [x: number, y: number]; yaw?: number; later?: true; side?: string[] }
/** `tally` (optional) names the flag that completes the objective: the panel then counts its progress, from the `atLeast` of `teamDestroyed` in the trigger that sets the flag. */
/** `choiceOf` (optional) names the primary objective this one is one way to complete (3.2's crossings): a won mission's result card leaves out the ways not taken. */
export interface MissionObjective { id: string; kind: 'primary' | 'optional'; start: 'hidden' | 'active'; tally?: string; choiceOf?: string }
/** A neutral object of the map that this mission leaves out: the one of `template` standing at `at`. */
export interface MissionWithout { template: string; at: [x: number, y: number] }

export type MissionPlayer =
  /**
   * `general` may be `"pick"` (the person chooses at the briefing); `base: 'none'` starts the player with no base. `deny`: templates the person may not build (slot 1 only; the AI is unaffected).
   * `faction` may be `"pick"` (the person's side, only with the document's `sides`). Every player may carry a `side` list: it is compiled only for those sides, and the list never reaches the compiled form.
   */
  | { slot: 1; kind: 'human'; faction: string; general: string; start: number; team: number; base?: 'none'; deny?: string[]; side?: string[] }
  | { slot: Slot; kind: 'ai'; faction: string; general: string; start: number; team: number; level: Record<MissionDifficulty, MissionAiLevel>; side?: string[] }
  /** A script player takes its colour from `colorOf` (another slot's) or `color` (a palette index). */
  | { slot: Slot; kind: 'script'; faction: string; team: number; colorOf?: Slot; color?: number; side?: string[] };

export type Condition =
  | { type: 'time'; atLeast: number }                                   // game seconds
  /**
   * The player has at least `count` live, finished objects. Exactly one of `template` and `team` (the team's recorded members). `forSeconds` and `timer` are
   * as for `areaHas`: a hold, top level of a trigger's `when` only.
   */
  | { type: 'owns'; player: Slot; template?: string; team?: string; count: number; /** With `template`: also count an object packed up from that template, which unpacks into it again (a Hideout on the road as a Caravan). */ packed?: true; forSeconds?: number; timer?: string; brokenSay?: string }
  | { type: 'teamDestroyed'; team: string; left?: number }             // had members, no more than `left` (default 0) alive
  | { type: 'playerDefeated'; player: Slot }
  | { type: 'objective'; id: string; is: ObjectiveState }
  | { type: 'flag'; name: string }
  /**
   * Live, finished objects inside the area (aircraft overhead count). Exactly one of `player` and `team`.
   * `forSeconds`: true only once the test has held without a break for that many game seconds (resets the moment it fails);
   * allowed only at the top level of a trigger's `when`. `timer` (only with `forSeconds`) names a declared shown timer that
   * the director starts when a hold begins and clears when it breaks.
   */
  | { type: 'areaHas'; area: string; player?: Slot; team?: string; /** Counts only objects of this template; not with `team`. */ template?: string; count: number; forSeconds?: number; timer?: string; brokenSay?: string }
  /**
   * The player is browned out: its power is short (any deficit), or a Blackout or a `powerCut` has cut it. `forSeconds` and `timer` are as for `areaHas`: a hold,
   * top level of a trigger's `when` only; the hold breaks the tick the supply returns.
   */
  | { type: 'brownout'; player: Slot; forSeconds?: number; timer?: string }
  /**
   * Every inner condition holds, together and without a break, for `forSeconds`: one hold with one clock, so any of them failing restarts it and clears the `timer`.
   * An inner `owns` or `areaHas` may name a `brokenSay` line: it is said when that condition is the one that breaks a running hold (the first failing one, in the order listed).
   * Top level of a trigger's `when` only; no timed condition inside.
   */
  | { type: 'all'; of: Condition[]; forSeconds: number; timer?: string }
  /** True when at least `count` (1 to the list's length) of the inner conditions hold. Pure; no timed condition inside. */
  | { type: 'atLeast'; count: number; of: Condition[] }
  /** True when the inner condition does not hold. Pure and stateless. */
  | { type: 'not'; of: Condition }
  /** False until the timer has been started. */
  | { type: 'timerDone'; timer: string }
  | { type: 'any'; of: Condition[] }
  /**
   * Exactly one of `player` and `team`. With `player`: the player still has at least one object that counts for victory (as the victory service counts them), and no more
   * than `atMost`. With `team`: the team still has at least one live member, and no more than `atMost`.
   */
  | { type: 'standing'; player?: Slot; team?: string; atMost: number }
  /** The player has destroyed nothing (its kill count has not risen) for `forSeconds` game seconds, counted from the start of the mission. */
  | { type: 'noKills'; player: Slot; forSeconds: number };
export type Action =
  | { type: 'spawnTeam'; team: string; at: string }
  | { type: 'orderTeam'; team: string; order: 'attackMove' | 'move' | 'guard'; to: string; /** Areas to pass through first; only with `move` and `attackMove`. */ via?: string[] }
  | { type: 'objective'; id: string; state: 'active' | 'complete' | 'failed' }
  | { type: 'say'; line: string }                                       // words key; client event only
  | { type: 'setFlag'; name: string }
  /** Starting a running timer restarts it. */
  | { type: 'startTimer'; timer: string; seconds: Scaled }
  | { type: 'powerCut'; player: Slot; seconds: Scaled }
  /** Places the team's `later` objects (campaign act 3, A5). Once per team. */
  | { type: 'placeObjects'; team: string }
  | { type: 'camera'; to: string }
  /** One radar mark (`missionPing`) at the area's centre: the mission points at a place without moving the camera. */
  | { type: 'ping'; to: string }
  /**
   * Marks on the radar (`missionPing`, one per object; a client event only) each object that `standing` would count with the same `player` or `team`: the player's
   * objects that count for victory, or the team's live members.
   */
  | { type: 'pingStanding'; player?: Slot; team?: string }
  | { type: 'end'; result: 'win' | 'lose' };

/** `difficulty`: the trigger is compiled only at these difficulties (absent: at all three); the list itself never reaches the compiled form. `side` is the same for the person's side (the document's `sides`). */
export interface MissionTrigger { id: string; difficulty?: MissionDifficulty[]; side?: string[]; when: Condition[]; do: Action[] }

/** Game seconds from `from` up to `to`. As a `powerHackHold`, a power hack on slot 1 is refused inside the window (the hacker keeps its charge and launches after it). */
export interface MissionWindow { from: number; to: number }

/**
 * A ring shown while an objective is open (the client's alone, never compiled): on the ground and the radar while any `while` objective is active and, where given, once any `after`
 * objective is complete and until any `until` objective is. `at` is an area's id (its circle, unless `r` is given) or a point with `r`.
 */
export interface MissionMark { while: string[]; after?: string[]; until?: string[]; at: string | [x: number, y: number]; r?: number; name?: string }

export interface MissionDoc {
  schema: 'gen.mission/0';
  /** Stable key: progress, URL, saves ("landfall"). */
  id: string;
  /** Bump when the content changes. */
  version: number;
  /** Shown, "1.1". */
  number: string;
  act: number;
  /** Words file id. */
  words: string;
  /** Core map slug. */
  map: { core: string };
  difficulty: { default: MissionDifficulty };
  /** The faction ids the person picks from (two or more). Slot 1's `faction: "pick"` is allowed only with it; `compileMission` takes the pick, or the first by default. Never compiled. */
  sides?: string[];
  setup: { cash: number; noRushMinutes?: Scaled; superweapons?: 'none'; overrideTheft?: MissionOverrideTheft; powerHackHold?: MissionWindow };
  players: MissionPlayer[];
  areas: MissionArea[];
  units: MissionGroup[];
  teams: MissionTeam[];
  timers?: MissionTimer[];
  objects?: MissionObject[];
  /** Neutral map objects the mission leaves out of the match (a gun over the ground the person must build on). */
  without?: MissionWithout[];
  /** Mission ids that must be won first. The board reads it; it is not compiled, so it never reaches the sim or the hash. */
  after?: string[];
  /** The area the camera opens on when a new game starts, where the start building is not the force to look at (Five Fingers' Jacks). The client's alone: not compiled, so not in the sim or the hash. */
  startView?: string;
  /** Where an open objective sends the person (docs/formats/mission.md, "Marks"). */
  marks?: MissionMark[];
  /** What this mission calls a template on screen (Redcut's crusher heads are Solar Towers in the rules). A key `template@slot` names that slot's only (4.4's relays). The client's alone, as `startView`. */
  names?: Record<string, string>;
  objectives: MissionObjective[];
  /** Each fires once; its conditions are ANDed. */
  triggers: MissionTrigger[];
  /** Reserved for E9. */
  feats?: [];
}

// ---------------------------------------------------------------------------------------------------------
// The compiled form: all the sim ever sees. The difficulty table stays in the client.

export interface CompiledArea { id: string; x: number; y: number; r: number }
export interface CompiledUnitCount { template: string; count: number }
export interface CompiledGroup { team: string; owner: Slot; at: string; units: CompiledUnitCount[] }
export interface CompiledTeam { id: string; owner: Slot; units: CompiledUnitCount[] }
/** A slot player with the AI level for the chosen difficulty already picked. */
export type CompiledPlayer =
  | { slot: 1; kind: 'human'; faction: string; general: string; start: number; team: number; base?: 'none'; deny?: string[] }
  | { slot: Slot; kind: 'ai'; faction: string; general: string; start: number; team: number; level: MissionAiLevel }
  | { slot: Slot; kind: 'script'; faction: string; team: number; colorOf?: Slot; color?: number };

export interface CompiledMission {
  schema: 'gen.mission/0';
  id: string;
  version: number;
  number: string;
  act: number;
  words: string;
  map: { core: string };
  /** The difficulty this compile resolved. */
  difficulty: MissionDifficulty;
  setup: { cash: number; noRushMinutes?: number; superweapons?: 'none'; overrideTheft?: MissionOverrideTheft; powerHackHold?: MissionWindow };
  /** Slot players (human, ai) first in file order, then script players in file order. */
  players: CompiledPlayer[];
  areas: CompiledArea[];
  units: CompiledGroup[];
  teams: CompiledTeam[];
  /** Absent when the document declares none. */
  timers?: MissionTimer[];
  /** Absent when the document declares none. */
  objects?: MissionObject[];
  /** Absent when the document declares none. */
  without?: MissionWithout[];
  objectives: MissionObjective[];
  triggers: MissionTrigger[];
  /** FNV-1a 32 over the canonical JSON of every other field. */
  hash: number;
}

/** What a game start carries: the mission and the difficulty it was compiled at. Held in `SkirmishSetup.mission` and in a save's `start.mission`. `general` and `side` are the person's picks, when the mission lets them choose. */
export interface MissionStart { id: string; difficulty: MissionDifficulty; mission: CompiledMission; general?: string; /** The person's side, when the mission lets them choose (`sides`). */ side?: string }

export const MISSION_DIFFICULTIES: readonly MissionDifficulty[] = ['easy', 'normal', 'hard'];

const scaled = (s: Scaled, d: MissionDifficulty): number => (typeof s === 'number' ? s : s[d]);

function fnv1a32Text(text: string): number {
  let h = 0x811c9dc5;
  const mix = (b: number): void => { h = Math.imul(h ^ b, 0x01000193); };
  // UTF-8 bytes of the canonical text (the packs' tsconfig has no TextEncoder)
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) mix(c);
    else if (c < 0x800) { mix(0xc0 | (c >> 6)); mix(0x80 | (c & 63)); }
    else if (c < 0x10000) { mix(0xe0 | (c >> 12)); mix(0x80 | ((c >> 6) & 63)); mix(0x80 | (c & 63)); }
    else { mix(0xf0 | (c >> 18)); mix(0x80 | ((c >> 12) & 63)); mix(0x80 | ((c >> 6) & 63)); mix(0x80 | (c & 63)); }
  }
  return h >>> 0;
}

/** The setup with its no-rush minutes resolved for `difficulty` (a plain number stays as it was, so a mission that writes one compiles as before). */
const setupOf = (setup: MissionDoc['setup'], d: MissionDifficulty): CompiledMission['setup'] => {
  // spread first, so the key stays where the document put it (the hash follows key order)
  const { noRushMinutes } = setup;
  return noRushMinutes === undefined ? (setup as CompiledMission['setup']) : { ...setup, noRushMinutes: scaled(noRushMinutes, d) };
};

const unitsOf = (list: readonly MissionUnitCount[], d: MissionDifficulty): CompiledUnitCount[] =>
  list.map((u) => ({ template: u.template, count: scaled(u.count, d) }));

/** An entry with a `side` list is kept only for that side; one with none is kept for every side. */
const forSide = <T extends { side?: string[] }>(list: readonly T[], side: string | undefined): T[] =>
  list.filter((e) => e.side === undefined || (side !== undefined && e.side.includes(side)));

/**
 * Resolves each `Scaled` to a number for `difficulty` (default: the document's), each area to a point and radius, and each AI level to the one for
 * that difficulty. A human `general: "pick"` becomes `general` (the person's choice), and a human `faction: "pick"` becomes the side. Fields the document leaves out stay out of the result (`timers`, `objects`); `after` and `sides` are never compiled. A trigger
 * with a `difficulty` list is kept only at those difficulties, without the list. A player, group, team, object or trigger with a `side` list is kept only for that side (default: the first of `sides`), without the list.
 * Slot players come first, then script players, each in file order. `hash` is FNV-1a 32 over the canonical JSON of the rest.
 * Does not validate: a document the validator refuses may still compile (the validator runs first).
 */
export function compileMission(doc: MissionDoc, difficulty: MissionDifficulty = doc.difficulty.default, general?: string, side: string | undefined = doc.sides?.[0]): CompiledMission {
  const players: CompiledPlayer[] = [];
  const mine = forSide(doc.players, side);
  for (const { side: _kept, ...p } of mine) {
    if (p.kind === 'human') players.push({ ...p, faction: p.faction === 'pick' && side !== undefined ? side : p.faction, general: p.general === 'pick' && general !== undefined ? general : p.general });
    else if (p.kind === 'ai') { const { level, ...rest } = p; players.push({ ...rest, level: level[difficulty] }); }
  }
  for (const { side: _kept, ...p } of mine) if (p.kind === 'script') players.push({ ...p });
  const body: Omit<CompiledMission, 'hash'> = {
    schema: 'gen.mission/0',
    id: doc.id, version: doc.version, number: doc.number, act: doc.act, words: doc.words,
    map: { core: doc.map.core },
    difficulty,
    setup: setupOf(doc.setup, difficulty),
    players,
    areas: doc.areas.map((a) => ({ id: a.id, x: a.circle[0], y: a.circle[1], r: a.circle[2] })),
    units: forSide(doc.units, side).map((g) => ({ team: g.team, owner: g.owner, at: g.at, units: unitsOf(g.units, difficulty) })),
    teams: forSide(doc.teams, side).map((t) => ({ id: t.id, owner: t.owner, units: unitsOf(t.units, difficulty) })),
    objectives: doc.objectives.map((o) => ({ ...o })),
    // a trigger kept to some difficulties or sides is left out of the others, and its lists are dropped: a mission that lists none compiles as before
    triggers: (JSON.parse(JSON.stringify(forSide(doc.triggers, side))) as MissionTrigger[])
      .filter((t) => t.difficulty === undefined || t.difficulty.includes(difficulty))
      .map(({ difficulty: _kept, side: _side, ...t }) => t),
  };
  if (doc.timers !== undefined) body.timers = doc.timers.map((t) => ({ ...t }));
  if (doc.objects !== undefined) body.objects = forSide(doc.objects, side).map(({ side: _kept, ...o }) => ({ ...o, at: [o.at[0], o.at[1]] }));
  if (doc.without !== undefined) body.without = doc.without.map((w) => ({ template: w.template, at: [w.at[0], w.at[1]] }));
  return { ...body, hash: fnv1a32Text(stableJson(body)) };
}
