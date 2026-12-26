// Who may see a player's skirmish mode (P5, docs/plans/2050-originality.md section 15: "Opponents are not told the mode"). The sim's state is not secret (the game is lockstep: every
// browser runs the whole world, and a player's mode is a plain upgrade in it), so hiding the mode is a rule of this client, kept in one place: a view built for a viewer is handed
// `publicSlots` and never the raw slots, and the only mode a game draws is `ownModeLabel`, the viewer's own. Pure.
import { modeUpgradeTable } from '@threat-command/client/content/contentSet';
import { generalUpgradeTable } from '@threat-command/client/content/contentSet';
import type { GeneralEntry, ModeEntry } from '@threat-command/client/content/contentSet';
import { AI_LEVEL_ASSIST } from '@threat-command/sim';
import type { PlayerAssist } from '@threat-command/sim';
import { simLevel } from '../../sim/inProgress';
import type { SkirmishSetup, SkirmishSlotSetup } from '../../sim/protocol';

/** The person at the keyboard is always player 1 (`LOCAL_PLAYER`). */
const VIEWER = 1;

/**
 * The slots as a view built for the person at the keyboard may read them: every slot keeps its faction, colour, team, start and general, and only the viewer's own keeps its mode. A general is
 * public (the load screen names each side's) unless the slot's was drawn at random (`generalHidden`): that slot keeps the flag, so the view can say "General unknown", and loses the general.
 */
export function publicSlots(slots: readonly SkirmishSlotSetup[], viewer: number = VIEWER): SkirmishSlotSetup[] {
  return slots.map((s, i) => {
    if (i === viewer - 1) return s;
    const hideGeneral = s.generalHidden === true;
    if (s.mode === undefined && !(hideGeneral && s.general !== undefined)) return s;
    const { mode: _mode, ...rest } = s;
    if (!hideGeneral) return rest;
    const { general: _general, ...open } = rest;
    return open;
  });
}

/** The label of the viewer's own mode ("Aggressive"), or null when the game has no modes or the slot has none. Reads the viewer's slot and no other. */
export function ownModeLabel(slots: readonly SkirmishSlotSetup[], modes: readonly ModeEntry[], viewer: number = VIEWER): string | null {
  const key = slots[viewer - 1]?.mode;
  return key === undefined ? null : modes.find((m) => m.key === key)?.label ?? null;
}

/** The mode table the sim is given for a match whose slots carry modes (`SkirmishSetup.modeUpgrades`); undefined when no slot has one (Zero Hour), so that game's setup is what it was. */
export function modeUpgradesFor(slots: readonly SkirmishSlotSetup[], modes: readonly ModeEntry[]): Record<string, string> | undefined {
  return slots.some((s) => s.mode !== undefined) ? modeUpgradeTable(modes) : undefined;
}

/** The general table the sim is given for a match whose slots carry generals (`SkirmishSetup.generalUpgrades`); undefined when no slot has one (Zero Hour, a game without generals), so that setup is what it was. */
export function generalUpgradesFor(slots: readonly SkirmishSlotSetup[], generals: readonly GeneralEntry[]): Record<string, string> | undefined {
  return slots.some((s) => s.general !== undefined) ? generalUpgradeTable(generals) : undefined;
}

/**
 * The general a direct-start link names (`&general=<key>`) for the person's slot, or null when it names none. `faction` is that slot's ruleset faction. A link that names a general its faction does not have
 * (or one on a faction with no generals) throws with the reason: a typo must not start a Standard game that looks like the one asked for. `random` is the AI slots' pick, so it is not accepted here.
 */
export function generalFromParam(raw: string | null, faction: string, generals: readonly GeneralEntry[]): string | null {
  if (raw === null) return null;
  const own = generals.filter((g) => g.faction === faction);
  if (own.length === 0) throw new Error(`&general=${raw}: the first slot's faction (${faction}) has no generals`);
  if (raw === 'standard' || own.some((g) => g.key === raw)) return raw;
  throw new Error(`&general=${raw} is not a general of ${faction} (standard, ${own.map((g) => g.key).join(', ')})`);
}

/** The bonuses the person at the keyboard gets against an Easiest or Easy AI (docs/plans/EASIER_DIFFICULTY_2026-11-08.md); `assistFor` says where each applies. */
export const ASSIST_EASIEST: PlayerAssist = { income: 3, buildTime: 2, armor: 4, damage: 2, range: 2, sight: 2 };
export const ASSIST_EASY: PlayerAssist = { income: 2, buildTime: 1.5, armor: 2, damage: 1.5, range: 1, sight: 1 };
const ASSIST_NONE: PlayerAssist = { income: 1, buildTime: 1, armor: 1, damage: 1, range: 1, sight: 1 };
/** Attack teams of an Easiest or Easy AI are built at this percentage of their listed size. */
export const SMALL_TEAM_PCT = 70;

/**
 * `SkirmishSetup.assist` of a 2050 match: the person's bonuses are aimed at the Easiest and Easy AIs that are its enemies ("Only against the Easy AI itself", solar.io, 2026-12-12), and every
 * Easiest or Easy AI slot, an ally too, builds smaller attack teams. Only the 2050 start paths call this, so Zero Hour can never get an assist.
 * - Every enemy AI at one Easy-class level: that level's bonuses, match-wide (the object this function always made for such a match).
 * - A mixed match: damage dealt and taken are rows in `versus`, one per Easy-class enemy AI at its own level; against an enemy AI of Medium or Hard there is none. Income, build time, range and
 *   sight cannot be aimed at one opponent, so they come from the STRONGEST enemy AI (Easy's when only Easiest and Easy AIs are enemies, none when any enemy AI is Medium or Hard): no AI gets
 *   more help against it than its own level grants. An override of that reading is a change here and in `docs/decisions.md`.
 * - An AI on the person's team (the same team number above 0) gives no help, whatever its level.
 * Undefined for a match with no Easy-class AI at all, so that setup, and its hashes, are what they were. `human` is absent when no enemy AI is Easy-class.
 */
export function assistFor(slots: readonly Pick<SkirmishSlotSetup, 'kind' | 'difficulty' | 'team'>[]): NonNullable<SkirmishSetup['assist']> | undefined {
  const ais = slots.map((s, i) => ({ s, player: i + 1 })).filter((x) => x.s.kind === 'ai');
  const small = ais.filter((x) => x.s.difficulty === 'easiest' || x.s.difficulty === 'easy').map((x) => x.player);
  if (small.length === 0) return undefined;
  const mine = slots[0]?.team ?? 0;
  const enemies = ais.filter((x) => mine === 0 || x.s.team !== mine);
  const aimed = enemies.filter((x) => x.s.difficulty === 'easiest' || x.s.difficulty === 'easy');
  if (aimed.length === 0) return { smallTeams: small, teamSizePct: SMALL_TEAM_PCT };
  const levelOf = (x: { s: { difficulty: unknown } }): PlayerAssist => (x.s.difficulty === 'easiest' ? ASSIST_EASIEST : ASSIST_EASY);
  const first = levelOf(aimed[0] as (typeof aimed)[number]);
  if (aimed.length === enemies.length && aimed.every((x) => levelOf(x) === first)) return { human: { ...first }, smallTeams: small, teamSizePct: SMALL_TEAM_PCT };
  const rest = aimed.length < enemies.length ? ASSIST_NONE : aimed.some((x) => levelOf(x) === ASSIST_EASY) ? ASSIST_EASY : ASSIST_EASIEST;
  return {
    human: { income: rest.income, buildTime: rest.buildTime, armor: 1, damage: 1, range: rest.range, sight: rest.sight, versus: aimed.map((x) => ({ player: x.player, armor: levelOf(x).armor, damage: levelOf(x).damage })) },
    smallTeams: small, teamSizePct: SMALL_TEAM_PCT,
  };
}

/**
 * `SkirmishSetup.aiAssist` of a 2050 match: the ladder handicap (`AI_LEVEL_ASSIST`) of every Easy, Easiest or Hard AI slot, so Hard beats Medium and Medium beats Easy. Medium has none.
 * Undefined when no slot has one; only the 2050 start paths call this, so Zero Hour hashes as before.
 */
export function aiAssistFor(slots: readonly Pick<SkirmishSlotSetup, 'kind' | 'difficulty'>[]): { player: number; assist: PlayerAssist }[] | undefined {
  const out: { player: number; assist: PlayerAssist }[] = [];
  slots.forEach((s, i) => {
    if (s.kind !== 'ai') return;
    const a = AI_LEVEL_ASSIST[simLevel(s.difficulty) ?? 'normal'];
    if (a !== undefined) out.push({ player: i + 1, assist: { ...a } });
  });
  return out.length === 0 ? undefined : out;
}
