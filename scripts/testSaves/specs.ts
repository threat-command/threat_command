// The twelve test saves (docs/qa/test-saves.md): 2050 games started in progress, one file each in content/test-saves/. Each spec is the setup screen's choices (the person's side first,
// then the AIs, with teams), the map's generator form, a stage in game-minutes and the first sim seed to try (the maker moves to the next seed when the person's side is wiped before
// the stage, as the page does). Everything is made from 2050 content only. Regenerate with `npm run test-saves` after the rules, the sim or the map generator changed.
import type { GenerateForm } from '../../apps/game/src/editor/ui/generate';
import type { VictoryMode } from '@threat-command/sim';

export type Side = 'argent' | 'kiln' | 'fray' | 'null-directive';
export interface SlotSpec {
  mode: 'human' | 'easy' | 'normal' | 'hard';
  side: Side;
  team?: number;
  /** The slot's general: `standard` or a `setup.generals` key of its faction (an AI slot may name `random`, drawn with the maker's fixed random: the first general). Absent is Standard; a faction without generals ignores it. */
  general?: string;
}

export interface TestSaveSpec {
  /** File stem and library id (`test:<id>`). */
  id: string;
  title: string;
  /** Game-minutes the opening plays before the person takes over. */
  minutes: number;
  /** The first sim seed tried. */
  seed: number;
  /** Generator form fields over the default form (`players` is the slot count). */
  form: Partial<GenerateForm> & { seed: number };
  slots: SlotSpec[];
  cash?: number;
  /** Build queue size of the setup (absent: each producer's own limit). */
  queueLimit?: number;
  /** Game setup "No rush", in minutes: no AI attacks before it (the AIs of the opening too). It stays in force after the handover while it lasts. */
  noRush?: number;
  /** A quiet opening: the AIs hold their attacks until the handover (reaches late stages in a duel). */
  quiet?: boolean;
  /** The setup's Victory choice (ways to win). Absent is Annihilation, the setup every save was made with before. */
  victory?: VictoryMode;
  /** The map generator version the save's map is made with (absent: the current one). A save that stays on an older generator is the fixture of the old-map recovery tests (apps/game/tests/theme2050/saveMap.test.ts). */
  mapVersion?: string;
  /** What to look at in this save (goes into docs/qa/test-saves.md). */
  focus: string;
}

const you = (side: Side, team?: number, general?: string): SlotSpec => ({ mode: 'human', side, ...(team === undefined ? {} : { team }), ...(general === undefined ? {} : { general }) });
const ai = (mode: 'easy' | 'normal' | 'hard', side: Side, team?: number, general?: string): SlotSpec => ({ mode, side, ...(team === undefined ? {} : { team }), ...(general === undefined ? {} : { general }) });

export const SPECS: readonly TestSaveSpec[] = [
  {
    id: 'argent-1v1-hard-mid', title: 'Argent vs Null Directive, 1v1 Hard, Mid 8:00', minutes: 8, seed: 149,
    form: { layout: 'valley', seed: 1101, players: 2, size: 'M', symmetry: 'mirror-x', water: 'none', roads: 'some' },
    slots: [you('argent'), ai('hard', 'null-directive')],
    noRush: 5,
    focus: 'The standard duel: two developed bases on a mirrored medium map, armies in the field by minute 8 (the hard AI wipes most seeds out by minute 9).',
  },
  {
    id: 'kiln-1v1-normal-late', title: 'Kiln vs Fray, 1v1 Medium, Late 20:00', minutes: 20, seed: 102,
    form: { layout: 'ring', seed: 1102, players: 2, size: 'L', symmetry: 'rotate', water: 'lakes', waterAmount: 35, roads: 'many', expansions: 3 },
    slots: [you('kiln'), ai('normal', 'fray')],
    quiet: true,
    mapVersion: '1.9.0',
    focus: 'A long Kiln game on a large lake map: late tech, upgrades and expansions for both sides.',
  },
  {
    id: 'fray-1v1-hard-mid', title: 'Fray vs Argent, 1v1 Hard, Mid 12:00', minutes: 12, seed: 103,
    form: { layout: 'corridors', seed: 1103, players: 2, size: 'M', symmetry: 'auto', water: 'river', roads: 'some', tech: 'some' },
    slots: [you('fray'), ai('hard', 'argent')],
    quiet: true,
    focus: 'Fray against Argent across a river, with tech buildings on the map.',
  },
  {
    id: 'argent-2v2-hard-late', title: 'Argent + Kiln vs Fray + Argent, 2v2 Hard, Late 20:00', minutes: 20, seed: 104,
    form: { layout: 'fronts', seed: 1104, players: 4, size: 'L', symmetry: 'mirror-xy', water: 'none', roads: 'some', expansions: 2 },
    slots: [you('argent', 1), ai('hard', 'kiln', 1), ai('hard', 'fray', 2), ai('hard', 'argent', 2)],
    quiet: true,
    focus: 'A 2v2 with an allied Kiln AI: shared fights, four developed bases, late-game armies.',
  },
  {
    id: 'kiln-ffa3-normal-mid', title: 'Kiln vs Argent vs Fray, free-for-all 3, Mid 12:00', minutes: 12, seed: 105,
    form: { layout: 'scatter', seed: 1105, players: 3, size: 'L', symmetry: 'auto', water: 'coast', roads: 'some' },
    slots: [you('kiln'), ai('normal', 'argent'), ai('normal', 'fray')],
    quiet: true,
    focus: 'Three factions, nobody allied, on a coast map: all three sides against each other.',
  },
  {
    id: 'fray-2v2-normal-mid', title: 'Fray + Argent vs Kiln + Kiln, 2v2 Medium, Mid 12:00', minutes: 12, seed: 106,
    form: { layout: 'star', seed: 1106, players: 4, size: 'L', symmetry: 'rotate', water: 'lakes', roads: 'many', resources: 'high' },
    slots: [you('fray', 1), ai('normal', 'argent', 1), ai('normal', 'kiln', 2), ai('normal', 'kiln', 2)],
    quiet: true,
    focus: 'Fray with an Argent ally against two Kiln AIs; high resources, so large armies by minute 12.',
  },
  {
    id: 'argent-ffa4-easy-early', title: 'Argent, free-for-all 4 against Easy AIs, Early 5:00', minutes: 5, seed: 107,
    form: { layout: 'scatter', seed: 1107, players: 4, size: 'L', symmetry: 'auto', water: 'none', roads: 'none' },
    slots: [you('argent'), ai('easy', 'kiln'), ai('easy', 'fray'), ai('easy', 'argent')],
    focus: 'The early game of a four-player free-for-all: first expansions, first tech, first scouting contacts.',
  },
  {
    id: 'kiln-1v1-easy-late', title: 'Kiln vs Argent, 1v1 Easy, Late 20:00 (small map)', minutes: 20, seed: 108,
    form: { layout: 'star', seed: 1108, players: 2, size: 'S', symmetry: 'mirror-y', water: 'coast', roads: 'some', relief: 70, cliffs: 60 },
    slots: [you('kiln'), ai('easy', 'argent')],
    quiet: true,
    focus: 'A late game on a small, hilly coast map against an Easy AI: a crowded base area and high rank.',
  },
  {
    id: 'fray-ffa4-hard-early', title: 'Fray, free-for-all 4 against Hard AIs, Early 5:00', minutes: 5, seed: 109,
    form: { layout: 'ring', seed: 1109, players: 4, size: 'L', symmetry: 'rotate', water: 'river', roads: 'some' },
    slots: [you('fray'), ai('hard', 'argent'), ai('hard', 'kiln'), ai('hard', 'fray')],
    focus: 'Fray in a four-player free-for-all against Hard AIs five minutes in: the first big attack wave is on its way.',
  },
  {
    id: 'argent-1v1-hard-mid-xl', title: 'Argent vs Argent, 1v1 Hard, Mid 12:00 (extra large map)', minutes: 12, seed: 110,
    form: { layout: 'corridors', seed: 1110, players: 2, size: 'XL', symmetry: 'auto', water: 'lakes', waterAmount: 20, roads: 'some', expansions: 4, density: 70 },
    slots: [you('argent'), ai('hard', 'argent')],
    noRush: 5,
    focus: 'The largest map size with four expansions per side: long routes, many supply docks, units spread out.',
  },
  {
    id: 'nulldirective-1v1-normal-mid', title: 'Null Directive vs Argent, 1v1 Medium, Mid 10:00', minutes: 10, seed: 111,
    form: { layout: 'valley', seed: 1111, players: 2, size: 'M', symmetry: 'mirror-x', water: 'none', roads: 'some' },
    slots: [you('null-directive'), ai('normal', 'argent')],
    quiet: true,
    focus: 'The Null Directive in play: its units and structures are present and selectable (voices, selects, brownout tiers, Blackout), against an Argent AI.',
  },
  {
    id: 'argent-ffa3-easy-hard-mid', title: 'Argent vs Kiln Easy vs Fray Hard, free-for-all 3, Mid 7:00', minutes: 7, seed: 112,
    form: { layout: 'scatter', seed: 1112, players: 3, size: 'M', symmetry: 'auto', water: 'none', roads: 'some' },
    slots: [you('argent'), ai('easy', 'kiln'), ai('hard', 'fray')],
    noRush: 5,
    focus: 'A mixed match: one Easy and one Hard AI against you. Your Easy-level help (more damage dealt, less damage taken) counts against the Easy Kiln AI only, not against the Hard Fray AI.',
  },
  {
    id: 'domination-2v2-mid', title: 'Argent + Kiln vs Fray + Fray, 2v2 Hard, Mid 12:00, Domination', minutes: 12, seed: 113,
    form: { layout: 'fronts', seed: 1113, players: 4, size: 'M', symmetry: 'rotate', water: 'none', roads: 'some' },
    slots: [you('argent', 1), ai('hard', 'kiln', 1), ai('hard', 'fray', 2), ai('hard', 'fray', 2)],
    quiet: true,
    victory: 'domination',
    focus: 'Ways to win, Domination: eight objectives on the map to hold for 3:00 to win (no hold runs at the save). Esc, then Surrender and confirm, to see the score screen and the replay.',
  },
];
