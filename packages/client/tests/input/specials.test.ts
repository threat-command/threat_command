// The special rungs of the click ladder (EA CommandXlat.cpp:1880-2201): hijack, car bomb, sabotage, capture and the hacks on a bare click, from the selection's buttons. Synthetic units,
// targets and buttons only. Each case runs the default model's left click and the alternate model's right click (`legacy`), and the sent command is the one the button's targeting sends.
import { describe, expect, it } from 'vitest';
import type { Relationship } from '@threat-command/sim';
import { evaluateContext } from '../../src/input/context';
import type { ContextEnv, ContextTarget, ContextUnit } from '../../src/input/context';
import { specialsOf } from '../../src/input/specials';
import { cursorFor } from '../../src/input/mouse';
import type { ButtonInfo } from '../../src/ui/controlBarModel';
import { confirmCommand, startEnterTargeting } from '../../src/ui/targeting';

const rel = (a: number, b: number): Relationship => (a === b ? 'allies' : b === 0 ? 'neutral' : 'enemies');
const ground = { x: 500, y: 600 };

const button = (command: string, action: string, over: Partial<ButtonInfo> = {}): ButtonInfo => ({
  slot: 1, command, action, state: 'active', object: null, upgrade: null, cost: null, timeSec: null, ...over,
});
const hijackBtn = button('HijackCmd', 'hijackVehicle', { options: ['needTargetEnemyObject'] });
const carBombBtn = button('CarBombCmd', 'convertToCarBomb', { options: ['needTargetAllyObject', 'needTargetNeutralObject'] });
const sabotageBtn = button('SabotageCmd', 'sabotageBuilding', { options: ['needTargetEnemyObject'] });
const power = (command: string, id: string, mode: string, options = ['needTargetEnemyObject']): ButtonInfo => button(command, 'specialPower', { power: { power: id, options, radius: 0, mode } });
const captureBtn = power('CaptureCmd', 'SP_Capture', 'infantryCaptureBuilding', ['needTargetEnemyObject', 'needTargetNeutralObject']);
const hackVehicleBtn = power('HackVehicleCmd', 'SP_HackVehicle', 'blackLotusDisableVehicleHack');
const stealBtn = power('StealCmd', 'SP_Steal', 'blackLotusStealCashHack');
const hackBuildingBtn = power('HackBuildingCmd', 'SP_HackBuilding', 'hackerDisableBuilding');

const env = (buttons: ButtonInfo[], over: Partial<ContextEnv> = {}): ContextEnv => ({ player: 1, relation: rel, canRally: false, specials: specialsOf(buttons), specialsTemplate: 'Agent', ...over });
const agent = (id = 7, over: Partial<ContextUnit> = {}): ContextUnit => ({ id, x: 10, y: 10, owner: 1, kinds: ['selectable', 'infantry'], health: 1, construction: -1, armed: false, template: 'Agent', ...over });
const target = (kinds: string[], over: Partial<ContextTarget> = {}): ContextTarget => ({ id: 50, x: 300, y: 300, owner: 2, kinds, health: 1, construction: -1, ...over });

/** Both mouse models: the default left click, and the alternate model's right click. */
const both = (units: ContextUnit[], t: ContextTarget, e: ContextEnv) => [
  evaluateContext(units, ground, t, e, {}),
  evaluateContext(units, ground, t, e, { legacy: true }),
];

describe('hijack, car bomb, sabotage', () => {
  it('SP1: a hijacker clicked onto an enemy vehicle sends the hijack the button sends', () => {
    const buttons = [hijackBtn];
    for (const v of both([agent()], target(['vehicle']), env(buttons))) {
      expect(v.kind).toBe('hijack');
      expect(v.commands).toEqual([{ type: 'enterAndCollide', player: 1, objects: [7], target: 50, kind: 'hijack' }]);
    }
    // the same command the button's targeting mode confirms
    const click = specialsOf(buttons)[0]?.click;
    if (click?.kind !== 'enter') throw new Error('no enter click');
    expect(confirmCommand(startEnterTargeting(click, 'HijackCmd', [7]), 1, { kind: 'object', id: 50, relation: 'enemy', pos: { x: 300, y: 300 } })).toEqual({ type: 'enterAndCollide', player: 1, objects: [7], target: 50, kind: 'hijack' });
  });

  it('SP2: hijack comes before attack: an armed unit with the button hijacks, and a click on an aircraft, a drone or a structure does not', () => {
    const e = env([hijackBtn]);
    expect(evaluateContext([agent(7, { armed: true })], ground, target(['vehicle']), e).commands).toEqual([{ type: 'enterAndCollide', player: 1, objects: [7], target: 50, kind: 'hijack' }]);
    for (const kinds of [['vehicle', 'aircraft'], ['vehicle', 'drone'], ['vehicle', 'immuneToCapture'], ['structure']]) {
      expect(evaluateContext([agent(7, { armed: true })], ground, target(kinds), e).commands, kinds.join()).toEqual([{ type: 'attackObject', player: 1, objects: [7], target: 50 }]);
    }
  });

  it('SP3: a friendly or unfinished vehicle is not hijacked (an own one is selected, as before)', () => {
    const e = env([hijackBtn]);
    expect(evaluateContext([agent()], ground, target(['vehicle'], { owner: 1 }), e)).toEqual({ kind: 'select', commands: [] });
    expect(evaluateContext([agent()], ground, target(['vehicle'], { construction: 30 }), e).commands).toEqual([]);
  });

  it('SP4: a car bomb needs a vehicle with a car-bomb weapon set; any other vehicle falls through', () => {
    const e = env([carBombBtn]);
    for (const v of both([agent()], target(['vehicle'], { owner: 1, carBombable: true }), e)) {
      expect(v.kind).toBe('carBomb');
      expect(v.commands).toEqual([{ type: 'enterAndCollide', player: 1, objects: [7], target: 50, kind: 'carBomb' }]);
    }
    expect(evaluateContext([agent()], ground, target(['vehicle'], { owner: 1 }), e)).toEqual({ kind: 'select', commands: [] });
    expect(evaluateContext([agent()], ground, target(['vehicle', 'aircraft'], { owner: 1, carBombable: true }), e)).toEqual({ kind: 'select', commands: [] });
  });

  it('SP5: sabotage on an enemy structure; not on a vehicle or an own structure', () => {
    const e = env([sabotageBtn]);
    for (const v of both([agent()], target(['structure']), e)) {
      expect(v.kind).toBe('sabotage');
      expect(v.commands).toEqual([{ type: 'enterAndCollide', player: 1, objects: [7], target: 50, kind: 'sabotage' }]);
    }
    expect(evaluateContext([agent()], ground, target(['vehicle']), e).commands).toEqual([]);
    expect(evaluateContext([agent()], ground, target(['structure'], { owner: 1 }), e).commands).toEqual([]);
  });
});

describe('capture and the hacks', () => {
  it('SP6: an unarmed capturer clicked onto an enemy structure sends the power the button sends', () => {
    for (const v of both([agent()], target(['structure']), env([captureBtn]))) {
      expect(v.kind).toBe('capture');
      expect(v.commands).toEqual([{ type: 'specialPower', player: 1, objects: [7], power: 'SP_Capture', target: 50 }]);
    }
  });

  it('SP7: a neutral structure is captured only when it is capturable, and never one with a garrison, a hole-free immune or an ally', () => {
    const e = env([captureBtn]);
    expect(evaluateContext([agent()], ground, target(['structure', 'capturable'], { owner: 0 }), e).commands).toEqual([{ type: 'specialPower', player: 1, objects: [7], power: 'SP_Capture', target: 50 }]);
    expect(evaluateContext([agent()], ground, target(['structure'], { owner: 0 }), e).commands).toEqual([]);
    expect(evaluateContext([agent()], ground, target(['structure'], { garrison: 2, garrisonMax: 5 }), e).commands).toEqual([]);
    expect(evaluateContext([agent()], ground, target(['structure', 'immuneToCapture']), e).commands).toEqual([]);
    expect(evaluateContext([agent()], ground, target(['structure', 'capturable'], { owner: 1 }), e).commands).toEqual([]);
  });

  it('SP8: capture comes after attack: an armed unit in the selection attacks the enemy structure instead', () => {
    const e = env([captureBtn]);
    expect(evaluateContext([agent(7), agent(8, { armed: true, template: 'Gunner' })], ground, target(['structure']), e).commands).toEqual([{ type: 'attackObject', player: 1, objects: [8], target: 50 }]);
  });

  it('SP8b: in the 2050 game an armed capturer captures what the attack rung cannot take: a neutral capturable structure, or an enemy-held one that is unattackable (a map structure)', () => {
    const e = env([captureBtn], { objectives: true });
    const capture = [{ type: 'specialPower', player: 1, objects: [7], power: 'SP_Capture', target: 50 }];
    for (const v of both([agent(7, { armed: true })], target(['structure', 'capturable', 'objective', 'unattackable'], { owner: 0 }), e)) {
      expect(v.kind).toBe('capture');
      expect(v.commands).toEqual(capture);
    }
    expect(evaluateContext([agent(7, { armed: true })], ground, target(['structure', 'capturable', 'objective', 'unattackable'], { owner: 2 }), e)).toEqual({ kind: 'capture', commands: capture });
    // still nothing on what it cannot capture: a structure that is not capturable, one with a garrison, its own, a town building
    expect(evaluateContext([agent(7, { armed: true })], ground, target(['structure'], { owner: 0 }), e).commands).toEqual([]);
    expect(evaluateContext([agent(7, { armed: true })], ground, target(['structure', 'capturable'], { owner: 0, garrison: 1, garrisonMax: 5 }), e).kind).not.toBe('capture');
    expect(evaluateContext([agent(7, { armed: true })], ground, target(['structure', 'capturable', 'unattackable'], { owner: 1 }), e).kind).not.toBe('capture');
    expect(evaluateContext([agent(7, { armed: true })], ground, target(['structure', 'immuneToCapture'], { owner: 0 }), e).kind).not.toBe('capture');
  });

  it('SP8c: the Levy\'s hold-to-claim button is a capture rung: its click claims the structure with the power the button sends', () => {
    const claimBtn = power('ClaimCmd', 'SP_Claim', 'holdToClaim', ['needTargetNeutralObject', 'needTargetEnemyObject', 'okForMultiSelect']);
    expect(specialsOf([claimBtn]).map((s) => s.rung)).toEqual(['capture']);
    const v = evaluateContext([agent(7, { armed: true })], ground, target(['structure', 'capturable', 'objective', 'unattackable'], { owner: 0 }), env([claimBtn], { objectives: true }));
    expect(v).toEqual({ kind: 'capture', commands: [{ type: 'specialPower', player: 1, objects: [7], power: 'SP_Claim', target: 50 }] });
    // its own cursor, not the garrison's enter: an empty town building still shows enter for the same infantry
    const q = (t: ContextTarget) => cursorFor({ model: 'default', armed: 'none', selection: [agent(7, { armed: true, kinds: ['selectable', 'infantry', 'garrisoner'] })], ground, target: t, env: env([claimBtn], { objectives: true }), keys: {} });
    expect(q(target(['structure', 'capturable', 'objective', 'unattackable'], { owner: 0 }))).toBe('capture');
    expect(q(target(['structure', 'immuneToCapture'], { owner: 0, garrison: 0, garrisonMax: 5 }))).toBe('enter');
  });

  // Zero Hour (no `objectives` in the env) keeps main's ladder and cursors (solar.io: "Limit to 2050 and rollback any changes to zero hour"). The expected values are main's
  // (d54cab4d7: `evaluateContext` gives the capture rung only to an unarmed selection, and `CURSOR_OF.capture` is 'enter').
  const zhRanger = (over: Partial<ContextUnit> = {}): ContextUnit => agent(7, { armed: true, template: 'Ranger', kinds: ['selectable', 'infantry'], ...over });
  const zhEnv = () => ({ ...env([captureBtn]), specialsTemplate: 'Ranger' });
  const zhCursor = (u: ContextUnit, t: ContextTarget, model: 'default' | 'alternate', e: ContextEnv = zhEnv()) => cursorFor({ model, armed: 'none', selection: [u], ground, target: t, env: e, keys: {} });
  const neutralCapturable = () => target(['structure', 'capturable'], { owner: 0 });

  it('SP8d: Zero Hour, an armed Ranger with the capture button over a neutral capturable building: the verdict and the cursor are main\'s (no capture rung, no capture art)', () => {
    expect(evaluateContext([zhRanger()], ground, neutralCapturable(), zhEnv())).toEqual({ kind: 'select', commands: [] });
    expect(evaluateContext([zhRanger()], ground, neutralCapturable(), zhEnv(), { legacy: true })).toEqual({ kind: 'move', commands: [{ type: 'move', player: 1, objects: [7], to: { x: 300, y: 300 } }] });
    expect(zhCursor(zhRanger(), neutralCapturable(), 'default')).toBe('arrow');
    expect(zhCursor(zhRanger(), neutralCapturable(), 'alternate')).toBe('arrow');
    // an enemy-held one: the armed Ranger attacks it, as on main
    expect(evaluateContext([zhRanger()], ground, target(['structure', 'capturable']), zhEnv())).toEqual({ kind: 'attack', commands: [{ type: 'attackObject', player: 1, objects: [7], target: 50 }] });
    expect(zhCursor(zhRanger(), target(['structure', 'capturable']), 'default')).toBe('attack');
    // `objectives: false` is Zero Hour too
    expect(zhCursor(zhRanger(), neutralCapturable(), 'default', { ...zhEnv(), objectives: false })).toBe('arrow');
  });

  it('SP8e: Zero Hour, an unarmed capturer still captures, under EA\'s enter cursor; the 2050 game gives the same capture its own cursor', () => {
    const lotus = agent(7, { template: 'Ranger' });
    const capture = { kind: 'capture', commands: [{ type: 'specialPower', player: 1, objects: [7], power: 'SP_Capture', target: 50 }] };
    expect(evaluateContext([lotus], ground, neutralCapturable(), zhEnv())).toEqual(capture);
    expect(zhCursor(lotus, neutralCapturable(), 'default')).toBe('enter');
    expect(zhCursor(lotus, neutralCapturable(), 'alternate')).toBe('enter');
    expect(zhCursor(lotus, neutralCapturable(), 'default', { ...zhEnv(), objectives: true })).toBe('capture');
  });

  it('SP8f: the 2050 game, an armed capturer over a neutral map structure gets the capture rung and the capture cursor', () => {
    const e = { ...env([captureBtn], { objectives: true }), specialsTemplate: 'Ranger' };
    const structure = target(['structure', 'capturable', 'objective', 'unattackable'], { owner: 0 });
    expect(evaluateContext([zhRanger()], ground, structure, e)).toEqual({ kind: 'capture', commands: [{ type: 'specialPower', player: 1, objects: [7], power: 'SP_Capture', target: 50 }] });
    expect(zhCursor(zhRanger(), structure, 'default', e)).toBe('capture');
    expect(zhCursor(zhRanger(), structure, 'alternate', e)).toBe('capture');
  });

  it('SP9: the hack of a vehicle takes an enemy ground vehicle, not an aircraft or a structure', () => {
    const e = env([hackVehicleBtn]);
    expect(evaluateContext([agent()], ground, target(['vehicle']), e).commands).toEqual([{ type: 'specialPower', player: 1, objects: [7], power: 'SP_HackVehicle', target: 50 }]);
    expect(evaluateContext([agent()], ground, target(['vehicle', 'aircraft']), e).commands).toEqual([]);
    expect(evaluateContext([agent()], ground, target(['structure']), e).commands).toEqual([]);
  });

  it('SP10: the cash hack takes an enemy capturable cash generator only', () => {
    const e = env([stealBtn]);
    expect(evaluateContext([agent()], ground, target(['structure', 'cashGenerator', 'capturable']), e).commands).toEqual([{ type: 'specialPower', player: 1, objects: [7], power: 'SP_Steal', target: 50 }]);
    expect(evaluateContext([agent()], ground, target(['structure', 'capturable']), e).commands).toEqual([]);
    expect(evaluateContext([agent()], ground, target(['structure', 'cashGenerator', 'capturable', 'rebuildHole']), e).commands).toEqual([]);
  });

  it('SP11: the building hack takes an enemy capturable or technology structure, not a plain one', () => {
    const e = env([hackBuildingBtn]);
    expect(evaluateContext([agent()], ground, target(['structure', 'capturable']), e).commands).toEqual([{ type: 'specialPower', player: 1, objects: [7], power: 'SP_HackBuilding', target: 50 }]);
    expect(evaluateContext([agent()], ground, target(['structure', 'fsTechnology']), e).commands).toEqual([{ type: 'specialPower', player: 1, objects: [7], power: 'SP_HackBuilding', target: 50 }]);
    expect(evaluateContext([agent()], ground, target(['structure']), e).commands).toEqual([]);
  });
});

describe('which buttons count', () => {
  it('SP12: a button that is not ready, a power that is not a capture or a hack, and a shortcut button give no rung', () => {
    expect(specialsOf([{ ...hijackBtn, state: 'restricted' }, power('Strike', 'SP_Strike', 'daisyCutter'), { ...captureBtn, action: 'specialPowerFromShortcut' }])).toEqual([]);
    expect(evaluateContext([agent()], ground, target(['vehicle']), env([{ ...hijackBtn, state: 'restricted' }])).commands).toEqual([]);
  });

  it('SP13: only units of the buttons\' template get the order; the others take the ordinary one', () => {
    const tank = agent(8, { armed: true, template: 'Tank', kinds: ['selectable', 'vehicle'] });
    expect(evaluateContext([agent(7), tank], ground, target(['vehicle']), env([hijackBtn])).commands).toEqual([
      { type: 'enterAndCollide', player: 1, objects: [7], target: 50, kind: 'hijack' },
      { type: 'attackObject', player: 1, objects: [8], target: 50 },
    ]);
  });

  it('SP14: with no buttons nothing changes: an unarmed unit on an enemy vehicle has no order', () => {
    expect(evaluateContext([agent()], ground, target(['vehicle']), env([])).commands).toEqual([]);
    expect(evaluateContext([agent()], ground, target(['vehicle']), { player: 1, relation: rel, canRally: false }).commands).toEqual([]);
  });
});
