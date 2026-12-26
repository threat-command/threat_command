// The Zero Hour Hacker's Hack Internet button and the Combat Chinook's Combat Drop button (EA `Command_ChinaInfantryHackerInternetHack`, `Command_CombatDrop`). The sim
// used to answer `noHandler` for both actions, so the bar hid them. Now a unit with the module gets an active button, and a unit without it does not.
import { describe, expect, it } from 'vitest';
import type { CommandDef } from '../../src';
import { buttonStatus } from '../../src/commands';
import { cWorld } from '../fixtures/m6bCWorld';

const cmd = (action: string, options: string[] = []): CommandDef => ({ id: `zh.test.${action}`, action, object: null, upgrade: null, specialPower: null, sciences: [], weaponSlot: null, options });

describe('the Hacker\'s Hack Internet button', () => {
  it('is active on a Hacker, and not on an infantry unit without the hack module', () => {
    const w = cWorld();
    const hacker = w.spawn('fxc.HackerUnit', 1, 400, 400);
    const plain = w.spawn('fxc.PlainOperator', 1, 420, 400);
    expect(buttonStatus(w.world, hacker, cmd('hackInternet', ['okForMultiSelect']))).toEqual({ state: 'active' });
    expect(buttonStatus(w.world, plain, cmd('hackInternet', ['okForMultiSelect'])).state).toBe('restricted');
  });
});

describe('the Combat Chinook\'s Combat Drop button', () => {
  const options = ['needTargetEnemyObject', 'needTargetNeutralObject', 'needTargetAllyObject', 'needTargetPos', 'okForMultiSelect', 'contextModeCommand'];

  it('is active on a Combat Chinook (rope drop fields), and not on a Hacker', () => {
    const w = cWorld();
    const heli = w.spawn('fxc.CombatChinook', 1, 300, 400);
    const hacker = w.spawn('fxc.HackerUnit', 1, 400, 400);
    expect(buttonStatus(w.world, heli, cmd('combatDrop', options))).toEqual({ state: 'active' });
    expect(buttonStatus(w.world, hacker, cmd('combatDrop', options)).state).toBe('restricted');
  });
});
