// WP-D: the shell's screens and the shell events the music director consumes (mutation D-4: the Skirmish button must raise ShellSkirmishOpened), and the skirmish menu's rules
// (start positions as SkirmishGameOptionsMenu.cpp:1690-1764 does them; changing map; the human's Random side drawn before the start).
import { beforeAll, describe, expect, it } from 'vitest';
import { useStockSides } from './sides';
import { MENU_ENABLED, SHELL_EVENTS, SHELL_START, clickStartPosition, hiddenInOptions, hiddenUnderMapSelect, loadProgressOf, menuPanelOf, scoreRows, resolveHumanSide, setRowColor, setRowMode, setRowTeam, setupRows, shellEventFor, shellStep, withMap } from '../../src/ui/shellModel';
import type { ShellAction, ShellState } from '../../src/ui/shellModel';
import { defaultSetup, problems, requestOf } from '../../src/ui/skirmishSetup';
import type { SetupModel } from '../../src/ui/skirmishSetup';

beforeAll(() => { useStockSides(); });

const run = (from: ShellState, ...actions: ShellAction[]): { state: ShellState; events: string[] } => {
  let state = from;
  const events: string[] = [];
  for (const a of actions) { const r = shellStep(state, a); state = r.state; events.push(...r.events); }
  return { state, events };
};

describe('shell events (D-4)', () => {
  it('the Skirmish button opens the skirmish menu and raises ShellSkirmishOpened', () => {
    const r = run(SHELL_START, 'singlePlayer', 'skirmish');
    expect(r.state.screen).toBe('skirmishSetup');
    expect(r.events).toEqual(['ShellSkirmishOpened']);
    expect(shellEventFor('skirmishSetup')).toBe(SHELL_EVENTS.skirmishOpened);
  });

  it('back closes it, options open and close, a game started from it closes it', () => {
    expect(run(SHELL_START, 'skirmish', 'setupBack').events).toEqual(['ShellSkirmishOpened', 'ShellSkirmishClosed']);
    expect(run(SHELL_START, 'options', 'closeOptions')).toEqual({ state: SHELL_START, events: ['ShellOptionsOpened', 'ShellOptionsClosed'] });
    const started = run(SHELL_START, 'skirmish', 'start');
    expect(started.state.screen).toBe('loading');
    expect(started.events).toEqual(['ShellSkirmishOpened', 'ShellSkirmishClosed']);
  });

  it('the whole loop: load, play, quit menu, game over, score, back to the skirmish menu entered from the game', () => {
    const r = run(SHELL_START, 'singlePlayer', 'skirmish', 'selectMap', 'closeMapSelect', 'start', 'loaded', 'quitMenu', 'returnToGame', 'gameOver', 'scoreDone', 'setupBack');
    expect(r.events).toEqual(['ShellSkirmishOpened', 'ShellSkirmishClosed', 'ShellSkirmishEnteredFromGame', 'ShellSkirmishClosed']);
    expect(r.state).toEqual({ screen: 'mainMenu', panel: 'single', overlay: null });
  });

  it('options from the quit menu return to it; a failed load returns to the menu', () => {
    const inGame = run(SHELL_START, 'skirmish', 'start', 'loaded', 'quitMenu').state;
    expect(run(inGame, 'options', 'closeOptions').state.overlay).toBe('quit');
    expect(run(SHELL_START, 'skirmish', 'start', 'loadFailed').state.screen).toBe('skirmishSetup');
  });

  it('out-of-place actions change nothing', () => {
    expect(shellStep(SHELL_START, 'gameOver')).toEqual({ state: SHELL_START, events: [] });
    expect(shellStep(SHELL_START, 'returnToGame')).toEqual({ state: SHELL_START, events: [] });
  });

  it('scope L-S7 and save/load: Solo Play, Skirmish, Load with its Load Game, Options, Exit and the backs are live; Replay is not', () => {
    expect(MENU_ENABLED.has('menu.skirmish')).toBe(true);
    expect(MENU_ENABLED.has('menu.campaign.usa')).toBe(false);
    expect(MENU_ENABLED.has('menu.multiplayer')).toBe(false);
    expect(MENU_ENABLED.has('menu.replayBrowse')).toBe(true);
    expect(MENU_ENABLED.has('menu.loadGame')).toBe(true);
    expect(MENU_ENABLED.has('menu.replay')).toBe(false);
    expect(menuPanelOf('menu.skirmish')).toBe('single');
    expect(menuPanelOf('menu.exit')).toBe('main');
    expect(menuPanelOf('menu.loadGame')).toBe('load');
  });

  it('save and load: the window opens over the quit menu or the main menu and closes back to it; a load shows the load screen until its game runs', () => {
    const quit = { screen: 'game' as const, panel: 'single' as const, overlay: 'quit' as const };
    expect(shellStep(quit, 'saveLoad').state.overlay).toBe('saveLoad');
    expect(shellStep({ ...quit, overlay: null }, 'saveLoad').state.overlay).toBeNull();
    expect(shellStep({ ...quit, overlay: 'saveLoad' }, 'closeSaveLoad').state.overlay).toBe('quit');
    const menu = shellStep(shellStep(SHELL_START, 'loadPanel').state, 'saveLoad').state;
    expect(menu).toEqual({ screen: 'mainMenu', panel: 'load', overlay: 'saveLoad' });
    expect(shellStep(menu, 'closeSaveLoad').state.overlay).toBeNull();
    expect(shellStep(menu, 'loadSave').state).toMatchObject({ screen: 'loading', overlay: null });
    expect(shellStep({ ...quit, overlay: 'saveLoad' }, 'loadSave').state).toMatchObject({ screen: 'loading', overlay: null });
    expect(shellStep({ screen: 'loading', panel: 'load', overlay: null }, 'loaded').state.screen).toBe('game');
    expect(shellStep(menu, 'backToMain').state.panel).toBe('load'); // the window first, then the panel
  });
});

const four = (): SetupModel => {
  const m = defaultSetup('zh.map', 4);
  return { ...m, slots: m.slots.map((s, i) => ({ ...s, start: 'random' as const, mode: i === 0 ? 'human' : i === 1 ? 'normal' : i === 2 ? 'easy' : 'closed' })) };
};

describe('clickStartPosition', () => {
  it('left on a free spot puts the first open slot without a position there', () => {
    const m = clickStartPosition(four(), 3, 'left');
    expect(m.slots.map((s) => s.start)).toEqual([3, 'random', 'random', 'random']);
    const n = clickStartPosition(m, 1, 'left');
    expect(n.slots.map((s) => s.start)).toEqual([3, 1, 'random', 'random']);
  });

  it('left on a taken spot moves it to the next slot after the owner that has none', () => {
    const m = clickStartPosition(clickStartPosition(four(), 3, 'left'), 3, 'left');
    expect(m.slots.map((s) => s.start)).toEqual(['random', 3, 'random', 'random']);
  });

  it('right frees a taken spot; closed slots never take one', () => {
    const m = clickStartPosition(clickStartPosition(four(), 2, 'left'), 2, 'right');
    expect(m.slots.map((s) => s.start)).toEqual(['random', 'random', 'random', 'random']);
    const all = [1, 2, 3, 4].reduce((acc, p) => clickStartPosition(acc, p, 'left'), four());
    expect(all.slots[3]?.start).toBe('random');
    expect(clickStartPosition(four(), 9, 'left')).toEqual(four());
  });
});

describe('rows, map changes and the human side', () => {
  it('eight rows, the ones off the map closed', () => {
    const rows = setupRows(defaultSetup('m', 2));
    expect(rows).toHaveLength(8);
    expect(rows.filter((r) => r.onMap)).toHaveLength(2);
    expect(rows[0]?.human).toBe(true);
  });

  it('an AI row takes Closed or an AI level, never Human; colours stay unique', () => {
    const m = setRowMode(defaultSetup('m', 3), 2, 'hard');
    expect(m.slots[2]?.mode).toBe('hard');
    expect(setRowMode(m, 0, 'easy')).toBe(m);
    expect(setRowMode(m, 1, 'human')).toBe(m);
    const c = setRowColor(m, 2, m.slots[0]?.color as number);
    expect(problems(c)).toEqual([]);
  });

  it('a new map keeps the rows that still fit and the cash', () => {
    const m = { ...setRowMode(defaultSetup('a', 4), 2, 'hard'), cash: 20000 };
    const n = withMap(m, 'b', 2);
    expect(n.mapId).toBe('b');
    expect(n.slots).toHaveLength(2);
    expect(n.cash).toBe(20000);
    expect(problems(n)).toEqual([]);
    const wide = withMap(n, 'c', 4);
    expect(wide.slots[2]?.mode).toBe('closed');
  });

  it('draws the human Random side before the start; the request then carries it', () => {
    const base = defaultSetup('m', 2);
    const m: SetupModel = { ...base, slots: base.slots.map((s, i) => (i === 0 ? { ...s, side: 'random' as const } : s)) };
    const resolved = resolveHumanSide(m, () => 0.99);
    expect(resolved.slots[0]?.side).toBe('glaToxin');
    expect(requestOf(resolved, () => 0).slots[0]?.faction).toBe('zh.FactionGLAToxinGeneral');
    expect(resolveHumanSide(base)).toBe(base);
  });

  it('the load bar reads app.ts progress lines and never moves backwards', () => {
    expect(loadProgressOf('Loading the map', 0)).toBe(5);
    expect(loadProgressOf('Building rules 30 / 60', 5)).toBe(48);
    expect(loadProgressOf('Building rules 60 / 60', 48)).toBe(85);
    expect(loadProgressOf('Building rules 1 / 60', 48)).toBe(48);
    expect(loadProgressOf('Starting', 85)).toBe(90);
    expect(loadProgressOf(null, 37)).toBe(37);
    expect(loadProgressOf('Terrain', 20)).toBe(25);
  });
});

describe('map select and score screen rules', () => {
  it('hides the windows SkirmishMapSelectMenu.cpp names, not the title or the player names', () => {
    for (const n of ['MapWindow', 'StaticTextTeam', 'StaticTextFaction', 'StaticTextColor', 'StaticTextMapPreview', 'ComboBoxTeam0', 'ComboBoxColor7', 'ComboBoxPlayerTemplate3', 'TextEntryMapDisplay', 'ButtonSelectMap', 'ButtonStart']) {
      expect(hiddenUnderMapSelect(`SkirmishGameOptionsMenu.wnd:${n}`)).toBe(true);
    }
    for (const n of ['StaticTextTitle', 'ComboBoxPlayer1', 'StaticTextPlayers', 'ButtonBack', 'ButtonReset', 'ComboBoxStartingCash', 'ComboBoxTeam8']) {
      expect(hiddenUnderMapSelect(`SkirmishGameOptionsMenu.wnd:${n}`)).toBe(false);
    }
  });

  it('lists the game slots only on the score screen', () => {
    const rows = [{ player: 0, name: 'Player' }, { player: 1, name: 'USA' }, { player: 2, name: 'China' }, { player: 3, name: 'extra' }];
    expect(scoreRows(rows, 2).map((r) => r.name)).toEqual(['USA', 'China']);
    expect(scoreRows(rows, 0).map((r) => r.name)).toEqual(['USA', 'China', 'extra']);
  });

  it('hides the advanced display panel in the options menu, and nothing by name beyond it (its two panels are its children)', () => {
    expect(hiddenInOptions('OptionsMenu.wnd:WinAdvancedDisplayOptions')).toBe(true);
    for (const n of ['ScrollParent', 'SliderScrollSpeed', 'LabelVersion', 'ComboBoxDetail', 'LowResWin', 'ParticleCapWin']) expect(hiddenInOptions(`OptionsMenu.wnd:${n}`)).toBe(false);
  });
});

describe('the Team combo of a row', () => {
  it('sets team 0 (None) to 4 on that row, and refuses any other number', () => {
    const m = defaultSetup('zh.tournament-desert', 3);
    expect(setRowTeam(m, 1, 3).slots[1]?.team).toBe(3);
    expect(setRowTeam(setRowTeam(m, 1, 3), 1, 0).slots[1]?.team).toBe(0);
    expect(setRowTeam(m, 1, 5)).toBe(m);
    expect(setRowTeam(m, 1, -1)).toBe(m);
    expect(setRowTeam(m, 1, 1.5)).toBe(m);
  });
});
