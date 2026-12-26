// Power buttons as data (Milestone 6b WP-D): the target spec of a button's options, the plan a Strategy Center button selects, what a click on each kind of power button does,
// and the mm:ss / "Ready" readout of a recharging power.
import { describe, expect, it } from 'vitest';
import type { PowerView } from '@threat-command/sim';
import { clickFor } from '../../src/ui/controlBarModel';
import { battlePlanOf, hackTip, mmss, powerClickFor, readoutOf, targetSpecOf } from '../../src/ui/powerModel';
import { hoverFits } from '../../src/ui/targeting';

const view = (over: Partial<PowerView> = {}): PowerView => ({ power: 'zh.SpecialPowerA10Strike', source: 7, readyTick: 900, paused: false, percent: 40, ...over });

describe('targetSpecOf', () => {
  it('a button with no needTarget option takes no target', () => {
    expect(targetSpecOf([])).toEqual({ kind: 'none' });
    expect(targetSpecOf(['needSpecialPowerScience', 'okForMultiSelect'])).toEqual({ kind: 'none' });
  });
  it('reads the position and the three object relations independently', () => {
    expect(targetSpecOf(['needTargetPos'])).toEqual({ kind: 'target', position: true, enemy: false, neutral: false, ally: false });
    expect(targetSpecOf(['needTargetEnemyObject'])).toEqual({ kind: 'target', position: false, enemy: true, neutral: false, ally: false });
    expect(targetSpecOf(['needTargetNeutralObject', 'needTargetAllyObject'])).toEqual({ kind: 'target', position: false, enemy: false, neutral: true, ally: true });
    expect(targetSpecOf(['needTargetPos', 'needTargetEnemyObject', 'needTargetNeutralObject', 'needTargetAllyObject'])).toEqual({ kind: 'target', position: true, enemy: true, neutral: true, ally: true });
  });
  it('an own-object button (FI-7 K2) aims at objects in the ally relation only', () => {
    expect(targetSpecOf(['needTargetOwnObject:u2050.DrillYard,u2050.Hive', 'needSpecialPowerScience'])).toEqual({ kind: 'target', position: false, enemy: false, neutral: false, ally: true });
  });
});

describe('battlePlanOf', () => {
  it('maps OPTION_ONE, TWO and THREE to the three Strategy Center plans, and anything else to none', () => {
    expect(battlePlanOf(['optionOne'])).toBe('bombardment');
    expect(battlePlanOf(['optionTwo', 'okForMultiSelect'])).toBe('holdTheLine');
    expect(battlePlanOf(['optionThree'])).toBe('searchAndDestroy');
    expect(battlePlanOf(['needTargetPos'])).toBeNull();
  });
});

describe('powerClickFor / clickFor', () => {
  it('a position power starts aiming with the def radius; the shortcut action sets shortcut', () => {
    const facts = { power: 'zh.SpecialPowerParticleUplinkCannon', options: ['needTargetPos'], radius: 200 };
    expect(powerClickFor('specialPower', facts)).toEqual({ kind: 'power', power: 'zh.SpecialPowerParticleUplinkCannon', target: { kind: 'target', position: true, enemy: false, neutral: false, ally: false }, radius: 200, shortcut: false });
    expect(powerClickFor('specialPowerFromShortcut', facts)).toMatchObject({ kind: 'power', shortcut: true, radius: 200 });
  });
  it('a battle-plan button is a plan click, not a power', () => {
    expect(powerClickFor('specialPower', { power: 'zh.SpecialPowerChangeBattlePlans', options: ['optionTwo'], radius: 0 })).toEqual({ kind: 'battlePlan', plan: 'holdTheLine' });
  });
  it('a button naming no power has no click; the control bar maps the three new actions', () => {
    expect(powerClickFor('specialPower', { power: null, options: [], radius: 0 })).toBeNull();
    const base = { object: null, upgrade: null };
    expect(clickFor({ ...base, action: 'specialPower' })).toEqual({ kind: 'none' });
    expect(clickFor({ ...base, action: 'specialPower', power: { power: 'p', options: [], radius: 0 } })).toMatchObject({ kind: 'power', target: { kind: 'none' } });
    expect(clickFor({ ...base, action: 'purchaseScience', science: { id: 'zh.SCIENCE_PaladinTank', cost: 1, prerequisites: [] } })).toEqual({ kind: 'science', science: 'zh.SCIENCE_PaladinTank' });
    expect(clickFor({ ...base, action: 'purchaseScience' })).toEqual({ kind: 'none' });
    expect(clickFor({ ...base, action: 'sell' })).toEqual({ kind: 'sell' }); // the old cases are untouched
  });
});

describe('mmss / readoutOf', () => {
  it('rounds up to whole seconds and formats minutes', () => {
    expect([mmss(0), mmss(1), mmss(30), mmss(31), mmss(1800), mmss(7200), mmss(-5)]).toEqual(['00:00', '00:01', '00:01', '00:02', '01:00', '04:00', '00:00']);
  });
  it('a charged power reads Ready at 100, a charging one its countdown and percent, a paused one --:--, none an empty readout', () => {
    expect(readoutOf(view({ readyTick: 100 }), 100)).toEqual({ percent: 100, ready: true, label: 'Ready' });
    expect(readoutOf(view({ readyTick: 900 }), 0)).toEqual({ percent: 40, ready: false, label: '00:30' });
    expect(readoutOf(view({ paused: true, readyTick: 10 }), 100)).toEqual({ percent: 40, ready: false, label: '--:--' });
    expect(readoutOf(undefined, 5)).toEqual({ percent: 0, ready: false, label: '' });
  });
});

describe('the hack button (Null Directive pilot P4)', () => {
  const facts = { categories: ['power', 'supply'], secondsPerHacker: 1, maxSeconds: 15, cashBasisPointsPerSecond: 150, hackers: 5, enemies: [2, 3] };

  it('needTargetEnemyPlayer is a pick from a list, never an aim on the map', () => {
    expect(targetSpecOf(['needTargetEnemyPlayer', 'needSpecialPowerScience'])).toEqual({ kind: 'enemyPlayer' });
    expect(hoverFits({ kind: 'enemyPlayer' }, { kind: 'ground', pos: { x: 1, y: 1 } })).toBe(false);
    expect(hoverFits({ kind: 'enemyPlayer' }, { kind: 'object', id: 4, relation: 'enemy', pos: { x: 1, y: 1 } })).toBe(false);
  });

  it('its click carries the facts the picker needs', () => {
    const click = powerClickFor('specialPower', { power: 'u2050.Power_MeshHack', options: ['needTargetEnemyPlayer'], radius: 0, hack: facts });
    expect(click).toEqual({ kind: 'power', power: 'u2050.Power_MeshHack', target: { kind: 'enemyPlayer' }, radius: 0, shortcut: false, hack: facts });
  });

  it('the tip says the length now, the cap and the cash share of that length', () => {
    expect(hackTip(facts)).toBe('5 hackers inside: a 5 s hack (at most 15 s). A cash hack takes 7.5 percent of their money.');
    expect(hackTip({ ...facts, hackers: 1 })).toBe('1 hacker inside: a 1 s hack (at most 15 s). A cash hack takes 1.5 percent of their money.');
    expect(hackTip({ ...facts, hackers: 30 })).toBe('30 hackers inside: a 15 s hack (at most 15 s). A cash hack takes 22.5 percent of their money.');
  });
});
