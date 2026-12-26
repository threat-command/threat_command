// The eight challenges (docs/plans/challenges.md section 2): their goals and thresholds, and the fixed setup each one starts from. Every slot's start, colour, team, mode and general is
// pinned, so `slotsForGame` draws nothing from `random`: a mode is set for every slot, and a general (`standard` unless named) for every slot, so a faction that gets generals later never
// turns a pinned Standard into a Random draw. Pure; built from the setup screen's own helpers like `firstGameSetup()`.
import { newSetup, withCash, withNoRush, withSlot, withSuperweapons, withTeam } from '../setupModel';
import type { Setup2050, SuperweaponChoice } from '../setupModel';
import type { ChallengeDef, ChallengeId, FactionKey } from './types';
import { themeFaction } from './types';

type Level = 'human' | 'easy' | 'normal' | 'hard';
export interface ChallengeSlotSpec {
  level: Level;
  faction: FactionKey;
  /** 1-based start position of the map. */
  start: number;
  /** The skirmish mode of a faction without generals (a faction with generals ignores it, but it is pinned all the same). */
  mode: 'defensive' | 'aggressive';
  /** `standard`, or a general of the faction (Argent: skyward, hardlight, netrunner). Absent is standard. */
  general?: string;
  /** 0 or absent: no team; AIs on one team are allied. */
  team?: number;
}

/** What a setup is made of besides the map, kept as data so the list screen and the tests can read it. */
export interface ChallengeSetupSpec {
  /** Start positions of the map: one slot row each; a start with no spec is closed. */
  starts: number;
  /** Slot 0 is you. */
  slots: readonly ChallengeSlotSpec[];
  cash: number;
  /** Minutes the AIs hold their attack; null is Off. */
  noRush: number | null;
  superweapons: SuperweaponChoice;
}

const def = (id: ChallengeId, order: number, faction: FactionKey, name: string, pips: 1 | 2 | 3, map: string, goal: ChallengeDef['goal']): ChallengeDef => ({ id, order, faction, name, pips, map, card: `challenge.${id}`, goal });

export const CHALLENGES: readonly ChallengeDef[] = [
  def('argent-clean-sweep', 1, 'argent', 'Clean Sweep', 1, 'calder-ford', { kind: 'winMetric', metric: 'trainedLost', better: 'lower', tiers: [null, 15, 6] }),
  def('argent-overwatch', 2, 'argent', 'Overwatch', 3, 'redcut', { kind: 'survive', tiersSeconds: [600, 840, 1080] }),
  def('kiln-iron-tide', 3, 'kiln', 'Iron Tide', 2, 's1-first-light', { kind: 'winBy', tiersSeconds: [1200, 900, 660] }),
  def('kiln-three-fronts', 4, 'kiln', 'Three Fronts', 3, 'saltreach', { kind: 'winMetric', metric: 'structuresLost', better: 'lower', tiers: [null, 8, 3] }),
  def('fray-headhunter', 5, 'fray', 'Headhunter', 2, 'hollow-pines', { kind: 'killHq', tiersSeconds: [1080, 780, 540] }),
  def('fray-five-finger', 6, 'fray', 'Five-Finger Discount', 2, 'marrowdyke', { kind: 'winMetric', metric: 'machinesTaken', better: 'higher', tiers: [null, 3, 8] }),
  def('null-grid-discipline', 7, 'null', 'Grid Discipline', 2, 'hollowmere', { kind: 'winMetric', metric: 'brownoutSeconds', better: 'lower', tiers: [null, 60, 0] }),
  def('null-consensus', 8, 'null', 'Consensus', 3, 'ashgrove', { kind: 'hold', holdSeconds: 180, tiersSeconds: [1800, 1320, 960] }),
];

export const challengeOf = (id: string): ChallengeDef | undefined => CHALLENGES.find((c) => c.id === id);

const me = (faction: FactionKey, mode: ChallengeSlotSpec['mode'], general?: string): ChallengeSlotSpec => ({ level: 'human', faction, start: 1, mode, ...(general === undefined ? {} : { general }) });
const ai = (level: Exclude<Level, 'human'>, faction: FactionKey, start: number, mode: ChallengeSlotSpec['mode'], general?: string, team?: number): ChallengeSlotSpec =>
  ({ level, faction, start, mode, ...(general === undefined ? {} : { general }), ...(team === undefined ? {} : { team }) });

/** The plan's section 2 table, setup column. */
export const CHALLENGE_SETUPS: Readonly<Record<ChallengeId, ChallengeSetupSpec>> = {
  'argent-clean-sweep': { starts: 2, slots: [me('argent', 'defensive'), ai('easy', 'kiln', 2, 'defensive', 'ironclad')], cash: 15000, noRush: 5, superweapons: 'none' },
  'argent-overwatch': {
    starts: 4, slots: [me('argent', 'defensive', 'hardlight'), ai('hard', 'kiln', 2, 'aggressive', 'host', 1), ai('hard', 'null', 3, 'aggressive', undefined, 1)], cash: 30000, noRush: 3, superweapons: 'one',
  },
  'kiln-iron-tide': { starts: 2, slots: [me('kiln', 'aggressive', 'host'), ai('normal', 'argent', 2, 'defensive')], cash: 7500, noRush: null, superweapons: 'none' },
  'kiln-three-fronts': {
    starts: 4, slots: [me('kiln', 'defensive', 'ironclad'), ai('normal', 'argent', 2, 'defensive', 'skyward'), ai('normal', 'fray', 3, 'defensive', 'ghost-cell'), ai('normal', 'null', 4, 'aggressive')], cash: 15000, noRush: 5, superweapons: 'one',
  },
  'fray-headhunter': { starts: 2, slots: [me('fray', 'aggressive', 'wreckers'), ai('normal', 'null', 2, 'defensive')], cash: 15000, noRush: null, superweapons: 'none' },
  'fray-five-finger': { starts: 4, slots: [me('fray', 'defensive', 'ghost-cell'), ai('normal', 'kiln', 3, 'aggressive', 'host')], cash: 15000, noRush: 5, superweapons: 'none' },
  'null-grid-discipline': { starts: 6, slots: [me('null', 'aggressive'), ai('normal', 'kiln', 4, 'defensive', 'ironclad')], cash: 15000, noRush: 3, superweapons: 'none' },
  'null-consensus': { starts: 4, slots: [me('null', 'defensive'), ai('normal', 'fray', 2, 'aggressive', 'wreckers'), ai('normal', 'argent', 3, 'defensive')], cash: 15000, noRush: 3, superweapons: 'none' },
};

/** The setup a challenge starts from. Colours run 2, 1, 0, 3 in slot order; slots past the spec are closed. */
export function challengeSetup(d: ChallengeDef): Setup2050 {
  const spec = CHALLENGE_SETUPS[d.id];
  const colors = [2, 1, 0, 3, 4, 5];
  let s = newSetup({ source: 'core', slug: d.map }, spec.starts);
  const modes: string[] = [];
  const generals: string[] = [];
  for (let i = 0; i < spec.starts; i++) {
    const x = spec.slots[i];
    if (x === undefined) {
      s = withSlot(s, i, { mode: 'closed', start: i + 1, color: colors[i] as number });
      modes.push('defensive');
      generals.push('standard');
      continue;
    }
    s = withSlot(s, i, { mode: x.level, side: themeFaction(x.faction), color: colors[i] as number, start: x.start });
    s = withTeam(s, i, x.team ?? 0);
    modes.push(x.mode);
    generals.push(x.general ?? 'standard');
  }
  s = withCash(s, spec.cash);
  s = withNoRush(s, spec.noRush);
  s = withSuperweapons(s, spec.superweapons);
  return { ...s, modes, generals };
}
