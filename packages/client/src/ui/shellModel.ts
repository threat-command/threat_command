// Owner: WP-D (The original UI and shell). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1), filled by WP-D: the shell's pure model: screens, the
// transitions between them, and the `shellEvent` names the music director consumes (mutation D-4).
//
// The names are EA's `TheShellHookNames` (Scripts.cpp:86-123) and are raised where EA raises them [verified]: `ShellSkirmishOpened` when the skirmish menu opens from the main menu
// (SkirmishGameOptionsMenu.cpp:1310/1318), `ShellSkirmishClosed` when it shuts down (:1455, also on starting a game), `ShellSkirmishEnteredFromGame` when a game returns to it
// (:1487), `ShellOptionsOpened` / `ShellOptionsClosed` around the options menu (OptionsMenu.cpp:1347/1294). Zero Hour's main menu raises none of its own hooks.
//
// Scope (decision L-S7): the main menu offers Solo Play > Skirmish, Options and Exit; the campaigns, Generals Challenge, custom missions, multiplayer, network, online, replays, load
// game and credits are drawn disabled.
import type { LayoutPatch } from './wnd/layoutPatch';
import type { SideChoice } from './skirmishChoice';
import { RANDOM_SIDE, drawSide } from './skirmishChoice';
import type { SetupModel, SlotChoice, SlotMode } from './skirmishSetup';
import { MAX_SLOTS, PLAYER_COLORS, TEAM_CHOICES, defaultSetup, freeColor, problems, setSlot } from './skirmishSetup';

export type ShellScreen = 'mainMenu' | 'skirmishSetup' | 'mapSelect' | 'options' | 'loading' | 'game' | 'score' | 'quit';

export const SHELL_EVENTS = {
  skirmishOpened: 'ShellSkirmishOpened', skirmishClosed: 'ShellSkirmishClosed', skirmishFromGame: 'ShellSkirmishEnteredFromGame',
  optionsOpened: 'ShellOptionsOpened', optionsClosed: 'ShellOptionsClosed',
} as const;

/** The shell event raised when a screen opens, or null. */
export function shellEventFor(screen: ShellScreen): string | null {
  switch (screen) {
    case 'skirmishSetup': return SHELL_EVENTS.skirmishOpened;
    case 'options': return SHELL_EVENTS.optionsOpened;
    default: return null;
  }
}

/** The main menu's two panels: the top one and Solo Play's. */
/** `load`: the main menu's Load panel (Replay, Load Game), docs/plans/save-load.md section 8. */
export type MenuPanel = 'main' | 'single' | 'load';

export interface ShellState {
  screen: ShellScreen;
  panel: MenuPanel;
  /** A window over the screen: map select over the skirmish menu, options over the main menu or the game, the quit menu over the game, the exit confirmation. */
  overlay: 'mapSelect' | 'options' | 'quit' | 'confirmExit' | 'saveLoad' | null;
}

export const SHELL_START: ShellState = { screen: 'mainMenu', panel: 'main', overlay: null };

export type ShellAction =
  | 'singlePlayer' | 'backToMain' | 'skirmish' | 'options' | 'closeOptions' | 'exit' | 'cancelExit'
  | 'setupBack' | 'selectMap' | 'closeMapSelect' | 'start' | 'loadFailed' | 'loaded'
  | 'quitMenu' | 'returnToGame' | 'quitGame' | 'gameOver' | 'scoreDone'
  | 'showMainMenu' | 'showSetup'
  /** Save and load (docs/plans/save-load.md section 8): the save/load window over the quit menu or the main menu, and a load starting (the load screen until the game runs). */
  | 'saveLoad' | 'closeSaveLoad' | 'loadSave' | 'loadPanel';

/** One step of the shell: the next state and the shell events it raises, in order. Unknown or out-of-place actions change nothing. */
export function shellStep(s: ShellState, a: ShellAction): { state: ShellState; events: string[] } {
  const go = (state: ShellState, ...events: (string | null)[]): { state: ShellState; events: string[] } => ({ state, events: events.filter((e): e is string => e !== null) });
  const same = { state: s, events: [] as string[] };
  switch (a) {
    case 'singlePlayer': return s.screen === 'mainMenu' && s.overlay === null ? go({ ...s, panel: 'single' }) : same;
    case 'backToMain': return s.screen === 'mainMenu' && s.overlay === null ? go({ ...s, panel: 'main' }) : same;
    case 'skirmish': return s.screen === 'mainMenu' ? go({ screen: 'skirmishSetup', panel: 'single', overlay: null }, shellEventFor('skirmishSetup')) : same;
    case 'options': return s.overlay === null || s.overlay === 'quit' ? go({ ...s, overlay: 'options' }, shellEventFor('options')) : same;
    case 'closeOptions': return s.overlay === 'options' ? go({ ...s, overlay: s.screen === 'game' ? 'quit' : null }, SHELL_EVENTS.optionsClosed) : same;
    case 'exit': return s.screen === 'mainMenu' && s.overlay === null ? go({ ...s, overlay: 'confirmExit' }) : same;
    case 'cancelExit': return s.overlay === 'confirmExit' ? go({ ...s, overlay: null }) : same;
    case 'setupBack': return s.screen === 'skirmishSetup' ? go({ screen: 'mainMenu', panel: 'single', overlay: null }, SHELL_EVENTS.skirmishClosed) : same;
    case 'selectMap': return s.screen === 'skirmishSetup' && s.overlay === null ? go({ ...s, overlay: 'mapSelect' }) : same;
    case 'closeMapSelect': return s.overlay === 'mapSelect' ? go({ ...s, overlay: null }) : same;
    case 'start': return s.screen === 'skirmishSetup' ? go({ screen: 'loading', panel: s.panel, overlay: null }, SHELL_EVENTS.skirmishClosed) : same;
    case 'loadFailed': return s.screen === 'loading' ? go({ screen: 'skirmishSetup', panel: s.panel, overlay: null }, shellEventFor('skirmishSetup')) : same;
    case 'loaded': return s.screen === 'loading' || s.screen === 'skirmishSetup' || s.screen === 'mainMenu' ? go({ screen: 'game', panel: s.panel, overlay: null }) : same;
    case 'quitMenu': return s.screen === 'game' && s.overlay === null ? go({ ...s, overlay: 'quit' }) : same;
    case 'returnToGame': return s.screen === 'game' && s.overlay === 'quit' ? go({ ...s, overlay: null }) : same;
    case 'quitGame': return s.screen === 'game' ? go({ screen: 'skirmishSetup', panel: 'single', overlay: null }, SHELL_EVENTS.skirmishFromGame) : same;
    case 'gameOver': return s.screen === 'game' ? go({ screen: 'score', panel: s.panel, overlay: null }) : same;
    case 'scoreDone': return s.screen === 'score' ? go({ screen: 'skirmishSetup', panel: 'single', overlay: null }, SHELL_EVENTS.skirmishFromGame) : same;
    case 'showMainMenu': return s.screen === 'mainMenu' ? same : go({ screen: 'mainMenu', panel: 'main', overlay: null });
    case 'loadPanel': return s.screen === 'mainMenu' && s.overlay === null ? go({ ...s, panel: 'load' }) : same;
    case 'saveLoad': return (s.screen === 'game' && s.overlay === 'quit') || (s.screen === 'mainMenu' && s.overlay === null) ? go({ ...s, overlay: 'saveLoad' }) : same;
    case 'closeSaveLoad': return s.overlay === 'saveLoad' ? go({ ...s, overlay: s.screen === 'game' ? 'quit' : null }) : same;
    case 'loadSave': return s.screen === 'game' || s.screen === 'mainMenu' ? go({ screen: 'loading', panel: s.panel, overlay: null }) : same;
    case 'showSetup': return s.screen === 'skirmishSetup' ? same : go({ screen: 'skirmishSetup', panel: 'single', overlay: null }, shellEventFor('skirmishSetup'));
  }
}

/** The main menu buttons in scope (L-S7). Every other main-menu button is drawn disabled. */
export const MENU_ENABLED: ReadonlySet<string> = new Set(['menu.single', 'menu.skirmish', 'menu.replayBrowse', 'menu.loadGame', 'menu.options', 'menu.exit', 'menu.single.back', 'menu.multiplayer.back', 'menu.replay.back', 'menu.difficulty.back']);
/** Which panel a main-menu role belongs to (the sub-panels other than Solo Play and Load never open). */
export function menuPanelOf(role: string): MenuPanel | 'other' {
  if (['menu.single', 'menu.multiplayer', 'menu.replayBrowse', 'menu.options', 'menu.credits', 'menu.exit'].includes(role)) return 'main';
  if (['menu.campaign.usa', 'menu.campaign.china', 'menu.campaign.gla', 'menu.campaign.challenge', 'menu.skirmish', 'menu.customMission', 'menu.single.back'].includes(role)) return 'single';
  if (['menu.replay', 'menu.loadGame', 'menu.replay.back'].includes(role)) return 'load';
  return 'other';
}

// ---- the skirmish menu ----

/** The Players combo of an AI row, in EA's order (`GUI:Closed`, `GUI:EasyAI`, `GUI:MediumAI`, `GUI:HardAI`); the first row is the human's name. */
export const AI_ROW_MODES: readonly { mode: SlotMode; key: string; text: string }[] = [
  { mode: 'closed', key: 'GUI:Closed', text: 'Closed' }, { mode: 'easy', key: 'GUI:EasyAI', text: 'Easy Army' },
  { mode: 'normal', key: 'GUI:MediumAI', text: 'Medium Army' }, { mode: 'hard', key: 'GUI:HardAI', text: 'Hard Army' },
];

export interface SetupRow {
  index: number;
  /** A row beyond the map's start positions is drawn closed and disabled. */
  onMap: boolean;
  human: boolean;
  slot: SlotChoice | null;
}

/** The eight rows of the menu for a model: the model's slots, the rest off the map. */
export function setupRows(m: SetupModel): SetupRow[] {
  return Array.from({ length: MAX_SLOTS }, (_, i) => {
    const slot = m.slots[i] ?? null;
    return { index: i, onMap: slot !== null, human: slot?.mode === 'human', slot };
  });
}

/** Picks a new map: the slots that still fit keep their player, side and colour; the start positions go back to the map's defaults; the cash is kept. */
export function withMap(m: SetupModel, mapId: string, players: number): SetupModel {
  const fresh = defaultSetup(mapId, players);
  const slots = fresh.slots.map((d, i): SlotChoice => {
    const old = m.slots[i];
    return old === undefined ? d : { ...d, mode: old.mode, side: old.side, color: old.color };
  });
  if (!slots.some((s) => s.mode === 'human') && slots[0] !== undefined) slots[0] = { ...slots[0], mode: 'human' };
  const next: SetupModel = { mapId, slots, cash: m.cash, ...(m.queueLimit === undefined ? {} : { queueLimit: m.queueLimit }) };
  if (problems(next).some((p) => p.includes('colour'))) {
    // a carried colour clashes: the later slot takes the lowest free one
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i] as SlotChoice;
      if (s.mode === 'closed') continue;
      if (slots.some((o, j) => j < i && o.mode !== 'closed' && o.color === s.color)) slots[i] = { ...s, color: freeColor(slots.filter((_, j) => j < i)) };
    }
  }
  return next;
}

/**
 * A click on start position `position` (1-based) of the map preview (SkirmishGameOptionsMenu.cpp:1690-1764): left on a free spot puts the first open slot without a position there
 * (the human when every slot has one); left on a taken spot moves it to the next slot after the owner that has none (or frees it); right frees a taken spot (back to Random).
 */
export function clickStartPosition(m: SetupModel, position: number, button: 'left' | 'right'): SetupModel {
  if (position < 1 || position > m.slots.length) return m;
  const owner = m.slots.findIndex((s) => s.mode !== 'closed' && s.start === position);
  const free = (from: number): number => m.slots.findIndex((s, j) => j >= from && s.mode !== 'closed' && s.start === 'random');
  const slots = m.slots.map((s) => ({ ...s }));
  if (button === 'right') {
    if (owner < 0) return m;
    (slots[owner] as SlotChoice).start = 'random';
    return { ...m, slots };
  }
  if (owner >= 0) {
    const next = free(owner + 1);
    (slots[owner] as SlotChoice).start = 'random';
    if (next >= 0) (slots[next] as SlotChoice).start = position;
    return { ...m, slots };
  }
  let next = free(0);
  if (next < 0) next = slots.findIndex((s) => s.mode === 'human');
  if (next < 0) return m;
  (slots[next] as SlotChoice).start = position;
  return { ...m, slots };
}

/** The Players combo of row `index` changed to an AI mode or Closed (the human's row has a name instead). Opening a row gives it a free colour, as `setSlot` does. */
export function setRowMode(m: SetupModel, index: number, mode: SlotMode): SetupModel {
  if (mode === 'human' || m.slots[index]?.mode === 'human') return m;
  return setSlot(m, index, { mode });
}
export const setRowSide = (m: SetupModel, index: number, side: SideChoice): SetupModel => setSlot(m, index, { side });
/** The Team combo of row `index` changed: 0 is None, 1 to 4 a team (players on one team are allies). */
export const setRowTeam = (m: SetupModel, index: number, team: number): SetupModel => (TEAM_CHOICES.includes(team) ? setSlot(m, index, { team }) : m);
/** A colour another open row has is not offered by EA (`handleColorSelection` refuses it); the model swaps instead, which keeps every colour unique too. */
export const setRowColor = (m: SetupModel, index: number, color: number): SetupModel => (color >= 0 && color < PLAYER_COLORS.length ? setSlot(m, index, { color }) : m);

/**
 * The load bar's percent from the app's progress lines (the multiplayer load screen shows the human's bar): "n / m" when a line carries a count (10..85), otherwise the stage
 * ("Loading the map" 5, "Starting" 90, any other line a step further, at most 85). Never goes back.
 */
export function loadProgressOf(text: string | null, before: number): number {
  if (text === null) return before;
  const m = /(\d+)\s*\/\s*(\d+)/.exec(text);
  if (m !== null && Number(m[2]) > 0) return Math.max(before, Math.min(85, 10 + Math.round((Number(m[1]) / Number(m[2])) * 75)));
  if (/starting/i.test(text)) return Math.max(before, 90);
  if (/loading the map/i.test(text)) return Math.max(before, 5);
  return Math.max(before, Math.min(85, before + 5));
}

/** The human's side drawn now when it is Random, so the shell knows the side's control bar and load screen before the game starts (EA resolves Random at the start too). */
export function resolveHumanSide(m: SetupModel, random: () => number = Math.random): SetupModel {
  const i = m.slots.findIndex((s) => s.mode === 'human');
  const human = m.slots[i];
  if (human === undefined || human.side !== RANDOM_SIDE) return m;
  const slots = m.slots.map((s) => ({ ...s }));
  (slots[i] as SlotChoice).side = drawSide(random);
  return { ...m, slots };
}

/**
 * The skirmish options windows `showSkirmishGameOptionsUnderlyingGUIElements` hides while the map list is up (SkirmishMapSelectMenu.cpp:127-242), by `.wnd` name
 * (`SkirmishGameOptionsMenu.wnd:` prefix optional). The title's line is commented out there, so the title stays; the player-name column stays too. Reset and Back are
 * disabled instead.
 */
const UNDER_MAP_SELECT = /^(MapWindow|StaticText(Team|Faction|Color|MapPreview)|ComboBox(Team|Color|PlayerTemplate)[0-7]|TextEntryMapDisplay|ButtonSelectMap|ButtonStart)$/;
export function hiddenUnderMapSelect(windowName: string): boolean {
  return UNDER_MAP_SELECT.test(windowName.slice(windowName.indexOf(':') + 1));
}

/** The score screen's rows: the game's slots only (ScoreScreen.cpp); the neutral player 0, whose civilian structures a game can destroy, never gets one. */
export function scoreRows<R extends { player: number }>(rows: readonly R[], openSlots: number): R[] {
  return rows.filter((r) => r.player >= 1 && (openSlots === 0 || r.player <= openSlots));
}

/**
 * The options menu window that stays hidden: `WinAdvancedDisplayOptions`, which OptionsMenuInit hides (OptionsMenu.cpp:1452) and only the Detail combo's "Custom" shows
 * (there is no custom detail here). The texture-resolution and particle-cap panels drawn inside its rectangle are its children in the imported layout (EA's parent
 * stack), so hiding it hides them.
 */
const OPTIONS_HIDDEN = /^(WinAdvancedDisplayOptions|NetworkParent)$/;
export function hiddenInOptions(windowName: string): boolean {
  return OPTIONS_HIDDEN.test(windowName.slice(windowName.indexOf(':') + 1));
}

/** The window EA's options menu never shows and the shell reuses as "Mod Units" (EA pushes `KeyboardOptionsMenu.wnd` from it, OptionsMenu.cpp:2053; this engine has no such menu). */
export const MOD_UNITS_WINDOW = 'OptionsMenu.wnd:ButtonKeyboardOptions';
/** The label of that button. */
export const MOD_UNITS_LABEL = 'Mod Units';

/**
 * MOD-D3 (docs/plans/mod-app.md 5.1): the options menu's in-memory window patch. `NetworkParent` (the IP, firewall and proxy controls, dead in an engine without a network) is hidden by
 * `hiddenInOptions`; the spare keyboard button is unhidden at the size of `ButtonAccept` (312, 444 to 471, 476 in the 800 x 600 creation space), so EA's push-button image draws at the
 * same scale, centred in the freed block. Applied to a copy of the layout (`patchLayout`); EA data is never edited.
 */
export const OPTIONS_LAYOUT_PATCH: LayoutPatch = {
  [MOD_UNITS_WINDOW]: { removeStatus: ['hidden'], addStatus: ['enabled'], rect: [312, 444, 159, 32], textFrom: 'OptionsMenu.wnd:ButtonAccept' },
};
