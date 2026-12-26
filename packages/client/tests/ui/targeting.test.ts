// Power targeting (Milestone 6b WP-D, mutation 28): the ring follows the cursor at the def's radius, never a constant; the cursor mode and the red/green follow the options and
// the sim's verdict; a confirmed click becomes the right command.
import { describe, expect, it } from 'vitest';
import type { TargetSpec } from '../../src/ui/powerModel';
import { targetSpecOf } from '../../src/ui/powerModel';
import { confirmCommand, cursorModeOf, hoverFits, immediateCommand, ringFor, startDropTargeting, startTargeting } from '../../src/ui/targeting';
import type { Hover } from '../../src/ui/targeting';

const POS: TargetSpec = { kind: 'target', position: true, enemy: false, neutral: false, ally: false };
const ENEMY: TargetSpec = { kind: 'target', position: false, enemy: true, neutral: false, ally: false };
const ground: Hover = { kind: 'ground', pos: { x: 300, y: 450 } };
const enemy: Hover = { kind: 'object', id: 41, relation: 'enemy', pos: { x: 310, y: 460 } };
const ally: Hover = { kind: 'object', id: 42, relation: 'ally', pos: { x: 10, y: 20 } };

describe('the targeting ring (mutation 28)', () => {
  it('is drawn at the radius the power button carries, so two powers with different RadiusCursorRadius get different rings', () => {
    const particle = startTargeting({ power: 'zh.SpecialPowerParticleUplinkCannon', target: POS, radius: 200, shortcut: false }, [5]);
    const neutron = startTargeting({ power: 'zh.SpecialPowerNeutronMissile', target: POS, radius: 350, shortcut: false }, [6]);
    expect(ringFor(particle, ground)).toEqual({ x: 300, y: 450, radius: 200, valid: true });
    expect(ringFor(neutron, ground)).toEqual({ x: 300, y: 450, radius: 350, valid: true });
    expect(ringFor(neutron, { kind: 'ground', pos: { x: 1, y: 2 } })?.radius).toBe(350); // it follows the cursor but keeps the radius
  });
  it('a power without a radius draws no ring, and neither does a missing hover', () => {
    const none = startTargeting({ power: 'p', target: POS, radius: 0, shortcut: false }, []);
    expect(ringFor(none, ground)).toBeNull();
    expect(ringFor(startTargeting({ power: 'p', target: POS, radius: 120, shortcut: false }, []), null)).toBeNull();
  });
  it('is red when the sim refuses the target and green when it fits; the options decide until the sim has answered', () => {
    const t = startTargeting({ power: 'p', target: ENEMY, radius: 120, shortcut: false }, [1]);
    expect(ringFor(t, enemy)?.valid).toBe(true);
    expect(ringFor(t, ally)?.valid).toBe(false);
    expect(ringFor(t, ground)?.valid).toBe(false); // an enemy-object power does not take the ground
    expect(ringFor(t, enemy, 'invalidTarget')?.valid).toBe(false); // the verdict wins
    expect(ringFor(t, ally, null)?.valid).toBe(true);
  });
});

describe('cursor mode and hover', () => {
  it('a position button shows the ground cursor; an object-only button shows the cursor of the first relation it takes', () => {
    expect(cursorModeOf(POS)).toBe('ground');
    expect(cursorModeOf(ENEMY)).toBe('enemy');
    expect(cursorModeOf({ kind: 'target', position: false, enemy: false, neutral: false, ally: true })).toBe('ally');
    expect(cursorModeOf({ kind: 'target', position: false, enemy: false, neutral: true, ally: false })).toBe('neutral');
    expect(cursorModeOf({ kind: 'none' })).toBe('ground');
  });
  it('hoverFits mirrors the sim: ground needs a position button, objects need an allowed relation or a position button', () => {
    expect([hoverFits(POS, ground), hoverFits(POS, enemy), hoverFits(ENEMY, enemy), hoverFits(ENEMY, ally), hoverFits(ENEMY, ground), hoverFits({ kind: 'none' }, ground)]).toEqual([true, true, true, false, false, true]);
  });
});

describe('confirming a target', () => {
  it('a ground click fires specialPower from the selected objects with the position', () => {
    const t = startTargeting({ power: 'zh.SpecialPowerA10Strike', target: POS, radius: 100, shortcut: false }, [5, 6]);
    expect(confirmCommand(t, 1, ground)).toEqual({ type: 'specialPower', player: 1, objects: [5, 6], power: 'zh.SpecialPowerA10Strike', pos: { x: 300, y: 450 } });
  });
  it('an object click carries the target id and no position', () => {
    const t = startTargeting({ power: 'p', target: ENEMY, radius: 0, shortcut: false }, [9]);
    expect(confirmCommand(t, 1, enemy)).toEqual({ type: 'specialPower', player: 1, objects: [9], power: 'p', target: 41 });
  });
  it('a shortcut power fires specialPowerShortcut and ignores the selection', () => {
    const t = startTargeting({ power: 'p', target: POS, radius: 90, shortcut: true }, [9]);
    expect(t.sources).toEqual([]);
    expect(confirmCommand(t, 1, ground, 1.5)).toEqual({ type: 'specialPowerShortcut', player: 1, power: 'p', pos: { x: 300, y: 450 }, yaw: 1.5 });
  });
  it('a hover the options refuse confirms nothing; a no-target power fires at once', () => {
    expect(confirmCommand(startTargeting({ power: 'p', target: ENEMY, radius: 0, shortcut: false }, [9]), 1, ally)).toBeNull();
    expect(immediateCommand({ power: 'p', shortcut: false }, 1, [3])).toEqual({ type: 'specialPower', player: 1, objects: [3], power: 'p' });
    expect(immediateCommand({ power: 'p', shortcut: true }, 1, [3])).toEqual({ type: 'specialPowerShortcut', player: 1, power: 'p' });
  });
});

describe('the Combat Drop button (EA Command_CombatDrop: a point or any object)', () => {
  const ANY: TargetSpec = { kind: 'target', position: true, enemy: true, neutral: true, ally: true };
  it('a click on the ground sends combatDrop with the point, from every selected Chinook', () => {
    expect(confirmCommand(startDropTargeting({ target: ANY }, 'zh.Command_CombatDrop', [7, 8]), 1, ground)).toEqual({ type: 'combatDrop', player: 1, objects: [7, 8], pos: { x: 300, y: 450 } });
  });
  it('a click on an object sends combatDrop with that object as the target', () => {
    expect(confirmCommand(startDropTargeting({ target: ANY }, 'zh.Command_CombatDrop', [7]), 1, enemy)).toEqual({ type: 'combatDrop', player: 1, objects: [7], target: 41 });
  });
  it('with no Chinook selected there is no command to send', () => {
    expect(confirmCommand(startDropTargeting({ target: ANY }, 'zh.Command_CombatDrop', []), 1, ground)).toBeNull();
  });
  it('a selection power (needSelection:6, FI-7 A3) has no cursor: it sends the first 6 selected ids as objs, from the shortcut bar or a host', () => {
    const spec = targetSpecOf(['needSelection:6', 'needSpecialPowerScience']);
    expect(spec).toEqual({ kind: 'selection', max: 6 });
    expect(targetSpecOf(['needSelection:0'])).toEqual({ kind: 'none' }); // a cap of 0 is not a selection power, and a Zero Hour button is unchanged
    expect(targetSpecOf(['needSelection:x'])).toEqual({ kind: 'none' });
    expect(cursorModeOf(spec)).toBe('ground');
    expect(hoverFits(spec, ground)).toBe(true);
    const click = { power: 'u2050.Power_Recall', target: spec };
    expect(immediateCommand({ ...click, shortcut: true }, 1, [1, 2, 3, 4, 5, 6, 7, 8])).toEqual({ type: 'specialPowerShortcut', player: 1, power: 'u2050.Power_Recall', objs: [1, 2, 3, 4, 5, 6] });
    expect(immediateCommand({ ...click, shortcut: true }, 1, [4, 9])).toEqual({ type: 'specialPowerShortcut', player: 1, power: 'u2050.Power_Recall', objs: [4, 9] });
    expect(immediateCommand({ ...click, shortcut: false }, 1, [4, 9])).toEqual({ type: 'specialPower', player: 1, objects: [4, 9], power: 'u2050.Power_Recall', objs: [4, 9] });
  });
});
