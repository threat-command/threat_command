// WP-D: the role-to-component mapping, and that every role the views bind is one the importer's `WND_ROLE_MAP` writes (a renamed role fails here, not silently in the browser).
import { describe, expect, it } from 'vitest';
import { WND_ROLE_MAP } from '../../../../importer/src/skin/ui/wndRoles';
import { CB, LOAD, MAPSEL, MENU, MSG, OPTIONS, PROMO, QUIT, SC, SCORE, SETUP, componentFor, duplicateRoles, indexed, parseRole, rolesOf, series } from '../../../src/ui/wnd/roles';
import { fullControlBar } from '../../fixtures/lookD';

describe('componentFor', () => {
  it('binds the control bar roles to their components', () => {
    expect(componentFor({ role: 'commandButton[3]', gadget: 'button' })).toBe('commandButton');
    expect(componentFor({ role: 'queueButton[0]', gadget: 'button' })).toBe('queueButton');
    expect(componentFor({ role: 'upgradeCameo[4]', gadget: 'user' })).toBe('upgradeCameo');
    expect(componentFor({ role: 'radar', gadget: 'user' })).toBe('radar');
    expect(componentFor({ role: 'cameoWindow', gadget: 'user' })).toBe('portrait');
    expect(componentFor({ role: 'money', gadget: 'text' })).toBe('money');
    expect(componentFor({ role: 'power', gadget: 'user' })).toBe('power');
    expect(componentFor({ role: 'generalPoints', gadget: 'user' })).toBe('expBar');
    expect(componentFor({ role: 'optionsButton', gadget: 'button' })).toBe('schemeButton');
    expect(componentFor({ role: 'shortcutBar.button[2]', gadget: 'button' })).toBe('shortcutButton');
    expect(componentFor({ role: 'promotion.rank3[14]', gadget: 'button' })).toBe('scienceButton');
    expect(componentFor({ role: 'setup.startPosition[7]', gadget: 'button' })).toBe('startPosition');
    expect(componentFor({ role: 'load.preview', gadget: 'user' })).toBe('mapPreview');
  });

  it('falls back to the gadget for windows without a bound role', () => {
    expect(componentFor({ role: null, gadget: 'button' })).toBe('pushButton');
    expect(componentFor({ role: 'menu.skirmish', gadget: 'button' })).toBe('pushButton');
    expect(componentFor({ role: null, gadget: 'combo' })).toBe('comboBox');
    expect(componentFor({ role: null, gadget: 'track' })).toBe('user');
    expect(componentFor({ role: null, gadget: 'progress' })).toBe('progressBar');
  });
});

describe('role index', () => {
  it('finds windows by role and series', () => {
    const bar = fullControlBar();
    expect(rolesOf(bar).get('radar')).toBeGreaterThan(0);
    const cmds = series(bar, 'commandButton', 14);
    expect(cmds.every((i) => i !== null)).toBe(true);
    expect(series(bar, 'commandButton', 15)[14]).toBeNull();
    expect(duplicateRoles(bar)).toEqual([]);
    expect(parseRole('queueButton[8]')).toEqual({ name: 'queueButton', index: 8 });
    expect(parseRole('radar')).toEqual({ name: 'radar', index: -1 });
  });
});

describe('the importer writes every role the views bind', () => {
  const written = new Set(Object.values(WND_ROLE_MAP));
  const has = (role: string): boolean => written.has(role);
  it('the plain roles', () => {
    expect(written.size).toBeGreaterThan(200);
    const plain = [
      ...Object.values(CB).filter((r) => !['commandButton', 'queueButton', 'upgradeCameo'].includes(r)), SC.root, ...Object.values(PROMO),
      ...Object.values(MENU), ...Object.values(SETUP).filter((r) => !/^setup\.(slot|startPosition)/.test(r)), ...Object.values(MAPSEL).filter((r) => r !== MAPSEL.startPosition),
      ...Object.values(OPTIONS), LOAD.root, LOAD.preview, LOAD.generalName, LOAD.generalPortrait, LOAD.generalFeatures, SCORE.root, SCORE.ok, SCORE.continue, SCORE.saveReplay,
      SCORE.players, SCORE.advice, ...Object.values(QUIT), ...Object.values(MSG),
    ];
    expect(plain.filter((r) => !has(r))).toEqual([]);
  });
  it('the indexed roles', () => {
    const want: [string, number][] = [
      [CB.commandButton, 14], [CB.queueButton, 9], [CB.upgradeCameo, 5], [SC.button, 11], [SC.slot, 11], ['promotion.rank1', 4], ['promotion.rank3', 15], ['promotion.rank8', 4],
      [SETUP.side, 8], [SETUP.color, 8], [SETUP.team, 8], [SETUP.startPosition, 8], [MAPSEL.startPosition, 8], [LOAD.progress, 8], [LOAD.playerName, 8], [LOAD.side, 8],
      [LOAD.team, 8], [LOAD.startPosition, 8], [SCORE.rowPlayer, 8], [SCORE.rowUnitsBuilt, 8], [SCORE.rowUnitsLost, 8], [SCORE.rowUnitsKilled, 8], [SCORE.rowBuildingsBuilt, 8],
      [SCORE.rowBuildingsLost, 8], [SCORE.rowBuildingsKilled, 8], [SCORE.rowResources, 8], [SCORE.rowWinner, 8], [SCORE.rowObserver, 8],
    ];
    const missing = want.flatMap(([name, n]) => Array.from({ length: n }, (_, i) => indexed(name, i)).filter((r) => !has(r)));
    expect(missing).toEqual([]);
    // the setup's AI rows: ComboBoxPlayer1..7 are setup.slot.player[0..6] (row 0 is the human's name entry)
    expect(Array.from({ length: 7 }, (_, i) => indexed(SETUP.player, i)).filter((r) => !has(r))).toEqual([]);
  });
});
