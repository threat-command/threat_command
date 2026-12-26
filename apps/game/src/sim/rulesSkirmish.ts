// The `skirmish` block of the sim setup a 2050 rules skirmish starts with: ONE builder, called by the page (`App.beginRulesSkirmishOn`) and by the headless test-save maker
// (scripts/testSaves/lib.ts `simSetupOf`), so a field the page sends for a setup-screen game reaches the save maker by construction. A save records the world these fields make
// (the handicaps, the mode table, the no-rush time are all hashed), and a page that builds another block plays another world and refuses the save ("the world diverged").
// Pure, no DOM. The page's QA-only extras (`autopilot`, `autopilotHuman`) are not here: the page adds them on top.
import type { GeneralEntry, ModeEntry } from '@threat-command/client/content/contentSet';
import { noRushTicksOf } from '@threat-command/client/ui/skirmishSetup';
import { aiAssistFor, assistFor, generalUpgradesFor, modeUpgradesFor } from '../ui/theme2050/modeView';
import { SUPERWEAPON_LIMIT_2050, preludeOf } from './inProgress';
import type { Opening } from './inProgress';
import type { SkirmishSetup, SkirmishSlotSetup } from './protocol';
import type { VictoryMode } from '@threat-command/sim';
import type { MissionStart } from '@threat-command/packs/sim';

/** What the setup screen's choices are, as the sim setup needs them. */
export interface RulesSkirmishChoices {
  /** Every slot, the human first. */
  slots: readonly SkirmishSlotSetup[];
  startingCash: number;
  queueLimit?: number;
  /** No rush, in minutes. */
  noRush?: number;
  /** "Start in progress": the opening the sim plays before the person takes over. */
  prelude?: Opening | null;
  /** The game's skirmish modes (`content/games/2050.json` `setup.modes`). */
  modes: readonly ModeEntry[];
  /** The game's generals (`content/games/2050.json` `setup.generals`): required, so a caller cannot forget them and send a setup the save maker would not build. */
  generals: readonly GeneralEntry[];
  /** The setup screen's Superweapons choice: how many of one kind a player may own (0 = unlimited). Absent: the game's default of one. */
  superweaponRestriction?: number;
  /** The setup screen's "None": no superweapon can be built. */
  noSuperweapons?: boolean;
  /** The setup screen's win condition (ways to win). Absent or 'annihilation' is the default and sends nothing. */
  victoryMode?: VictoryMode;
  /** Campaign: the mission this game plays; absent is a plain skirmish and the setup is unchanged. */
  mission?: MissionStart;
}

export function rulesSkirmishOf(c: RulesSkirmishChoices): SkirmishSetup {
  const human = c.slots[0] as SkirmishSlotSetup;
  const modeUpgrades = modeUpgradesFor(c.slots, c.modes);
  const generalUpgrades = generalUpgradesFor(c.slots, c.generals);
  const assist = assistFor(c.slots);
  const aiAssist = aiAssistFor(c.slots);
  return {
    faction: human.faction, start: human.start, opponent: { kind: 'none' }, startingCash: c.startingCash,
    ...(c.prelude == null ? {} : { prelude: preludeOf(c.prelude) }),
    ...(c.queueLimit === undefined ? {} : { queueLimit: c.queueLimit }),
    ...(c.noRush === undefined ? {} : { noRushTicks: noRushTicksOf(c.noRush) }),
    superweaponRestriction: c.superweaponRestriction ?? SUPERWEAPON_LIMIT_2050,
    ...(c.noSuperweapons === true ? { noSuperweapons: true } : {}),
    ...(c.victoryMode === undefined || c.victoryMode === 'annihilation' ? {} : { victoryMode: c.victoryMode }),
    ...(c.mission === undefined ? {} : { mission: c.mission }),
    slots: c.slots as SkirmishSlotSetup[],
    ...(modeUpgrades === undefined ? {} : { modeUpgrades }),
    ...(generalUpgrades === undefined ? {} : { generalUpgrades }),
    ...(assist === undefined ? {} : { assist }),
    ...(aiAssist === undefined ? {} : { aiAssist: aiAssist as NonNullable<SkirmishSetup['aiAssist']> }),
  };
}
