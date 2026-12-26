// Zero Hour's mouse command model (CommandXlat.cpp `evaluateContextCommand`, SelectionXlat.cpp / SelectionInfo.cpp `contextCommandForNewSelection`, GuiCommandTranslator.cpp `doGuardCommand`).
import { describe, expect, it } from 'vitest';
import type { Relationship } from '@threat-command/sim';
import { evaluateContext } from '../../src/input/context';
import type { ContextEnv, ContextTarget, ContextUnit } from '../../src/input/context';
import { cursorFor, defaultLeftClick, doubleClickButton, guardTargetOf, mouseModelOf, rightClickAction } from '../../src/input/mouse';
import type { CursorQuery } from '../../src/input/mouse';

/** Player 1 is the viewer; 2 an enemy; 3 an ally; 0 the neutral player. */
const rel = (a: number, b: number): Relationship => (a === b ? 'allies' : a + b === 4 ? 'allies' : a === 0 || b === 0 ? 'neutral' : 'enemies');
const env = (over: Partial<ContextEnv> = {}): ContextEnv => ({ player: 1, relation: rel, canRally: false, ...over });
const ground = { x: 500, y: 600 };
const keys = { ctrl: false, alt: false, shift: false };

const unit = (id: number, kinds: string[], over: Partial<ContextUnit> = {}): ContextUnit => ({ id, x: id * 10, y: id * 10, owner: 1, kinds, health: 1, construction: -1, ...over });
const tank = (id = 3, over: Partial<ContextUnit> = {}): ContextUnit => unit(id, ['selectable', 'vehicle'], over);
const ranger = (id = 4, over: Partial<ContextUnit> = {}): ContextUnit => unit(id, ['selectable', 'infantry'], over);
const dozer = (id = 1): ContextUnit => unit(id, ['selectable', 'vehicle', 'dozer'], { armed: false });
const target = (kinds: string[], over: Partial<ContextTarget> = {}): ContextTarget => ({ id: 50, x: 300, y: 300, owner: 1, kinds, health: 1, construction: -1, ...over });

describe('left click, default model: the order under the cursor (SelectionXlat.cpp:632, CommandXlat.cpp:3741)', () => {
  it('M1: a selected tank and a left click on an enemy attacks it', () => {
    expect(defaultLeftClick([tank()], ground, target(['vehicle'], { owner: 2 }), env(), keys)).toEqual({
      type: 'commands', kind: 'attack', commands: [{ type: 'attackObject', player: 1, objects: [3], target: 50 }],
    });
  });

  it('M2: a left click on the ground moves the selection there (EA MSG_DO_MOVETO), and is not a selection change', () => {
    expect(defaultLeftClick([tank(), ranger()], ground, null, env(), keys)).toEqual({
      type: 'commands', kind: 'move', commands: [{ type: 'move', player: 1, objects: [3, 4], to: ground }],
    });
  });

  it('M3: a left click on an own unit that nothing fits selects it (EA: no command, the selection translator picks it)', () => {
    expect(defaultLeftClick([tank(3)], ground, target(['vehicle'], { id: 60 }), env(), keys)).toEqual({ type: 'select' });
    expect(defaultLeftClick([tank(3)], ground, target(['structure'], { id: 61 }), env(), keys)).toEqual({ type: 'select' });
  });

  it('M4: nothing selected: a click on an own unit selects it, on an enemy is looked at (no order), on the ground does nothing', () => {
    expect(defaultLeftClick([], ground, target(['vehicle']), env(), keys)).toEqual({ type: 'select' });
    expect(defaultLeftClick([], ground, target(['vehicle'], { owner: 2 }), env(), keys)).toEqual({ type: 'inspect' });
    expect(defaultLeftClick([], ground, null, env(), keys)).toEqual({ type: 'ignore' });
  });

  it('M5: a selection that cannot attack (a dozer) gives an enemy no order, no attack and no move: the click only looks at it', () => {
    expect(defaultLeftClick([dozer()], ground, target(['vehicle'], { owner: 2 }), env(), keys)).toEqual({ type: 'inspect' });
  });

  it('M6: infantry on an own transport enter it; a click on an own transport with a tank that cannot ride selects it', () => {
    const apc = target(['vehicle', 'transport'], { id: 60 });
    expect(defaultLeftClick([ranger()], ground, apc, env(), keys)).toMatchObject({ type: 'commands', kind: 'enter', commands: [{ type: 'enter', objects: [4], target: 60 }] });
    // the transport itself (selected) clicked again is a selection, not "enter myself"
    expect(defaultLeftClick([unit(60, ['vehicle', 'transport'])], ground, apc, env(), keys)).toEqual({ type: 'select' });
  });

  it('M7: a dozer on its damaged own structure repairs, on one under construction resumes; a healthy one is selected', () => {
    expect(defaultLeftClick([dozer()], ground, target(['structure'], { health: 0.4 }), env(), keys)).toMatchObject({ kind: 'repair', commands: [{ type: 'repair', objects: [1], target: 50 }] });
    expect(defaultLeftClick([dozer()], ground, target(['structure'], { construction: 40 }), env(), keys)).toMatchObject({ kind: 'resume', commands: [{ type: 'resumeBuild' }] });
    expect(defaultLeftClick([dozer()], ground, target(['structure']), env(), keys)).toEqual({ type: 'select' });
  });

  it('M8: a damaged vehicle on a repair pad docks, a damaged ranger on a heal pad walks in; healthy ones select the pad', () => {
    const pad = target(['structure', 'repairPad']);
    expect(defaultLeftClick([tank(3, { health: 0.5 })], ground, pad, env(), keys)).toMatchObject({ kind: 'getRepaired', commands: [{ type: 'dock', objects: [3], target: 50 }] });
    expect(defaultLeftClick([tank()], ground, pad, env(), keys)).toEqual({ type: 'select' });
    const heal = target(['structure', 'healPad']);
    expect(defaultLeftClick([ranger(4, { health: 0.5 })], ground, heal, env(), keys)).toMatchObject({ kind: 'getHealed', commands: [{ type: 'enter', objects: [4], target: 50 }] });
    expect(defaultLeftClick([ranger()], ground, heal, env(), keys)).toEqual({ type: 'select' });
  });

  it('M9: infantry garrison an own building with room, a neutral one that is empty and not a faction structure; not a full one, an occupied one, or a faction structure', () => {
    const house = (over: Partial<ContextTarget>): ContextTarget => target(['structure', 'garrisonable'], { garrisonMax: 5, garrison: 0, ...over });
    expect(defaultLeftClick([ranger()], ground, house({ garrison: 2 }), env(), keys)).toMatchObject({ kind: 'garrison', commands: [{ type: 'enter', objects: [4], target: 50 }] });
    expect(defaultLeftClick([ranger()], ground, house({ garrison: 5 }), env(), keys)).toEqual({ type: 'select' });
    expect(defaultLeftClick([ranger()], ground, house({ owner: 0 }), env(), keys)).toMatchObject({ kind: 'garrison' });
    expect(defaultLeftClick([ranger()], ground, house({ owner: 0, garrison: 1 }), env(), keys)).toEqual({ type: 'inspect' });
    expect(defaultLeftClick([ranger()], ground, house({ owner: 2, kinds: ['structure', 'fsBarracks'] }), env(), keys)).toMatchObject({ kind: 'attack' });
    // a tank cannot garrison
    expect(defaultLeftClick([tank()], ground, house({ garrison: 0 }), env(), keys)).toEqual({ type: 'select' });
  });

  it('M10: selected producers set their rally point on the ground; a building with a weapon attacks an enemy; one without does nothing', () => {
    const barracks = unit(70, ['selectable', 'structure'], { armed: false });
    expect(defaultLeftClick([barracks], ground, null, env({ canRally: true }), keys)).toMatchObject({ kind: 'rally', commands: [{ type: 'setRally', objects: [70], to: ground }] });
    expect(defaultLeftClick([barracks], ground, null, env({ canRally: false }), keys)).toEqual({ type: 'ignore' });
    expect(defaultLeftClick([barracks], ground, target(['vehicle'], { owner: 2 }), env({ canRally: true }), keys)).toEqual({ type: 'inspect' });
    const patriot = unit(71, ['selectable', 'structure']);
    expect(defaultLeftClick([patriot], ground, target(['vehicle'], { owner: 2 }), env(), keys)).toMatchObject({ kind: 'attack', commands: [{ type: 'attackObject', objects: [71] }] });
  });

  it('M11: mixed selection: the dozer repairs, the tank that is no dozer is not asked to and selects nothing extra (the click selects the building)', () => {
    const v = evaluateContext([dozer(1), tank(3)], ground, target(['structure'], { health: 0.4 }), env());
    expect(v.commands).toEqual([{ type: 'repair', player: 1, objects: [1], target: 50 }]);
    expect(v.kind).toBe('repair');
  });
});

describe('modifier keys (EA CommandMap.ini: Ctrl force-attack, Alt force-move, Shift prefer-selection)', () => {
  it('K1: Ctrl + click on the ground force-fires there; on a friendly object, at its position; nobody armed does nothing', () => {
    const ctrl = { ...keys, ctrl: true };
    expect(defaultLeftClick([tank()], ground, null, env(), ctrl)).toEqual({ type: 'commands', kind: 'forceAttack', commands: [{ type: 'attackPosition', player: 1, objects: [3], to: ground }] });
    expect(defaultLeftClick([tank()], ground, target(['vehicle'], { id: 60, x: 7, y: 8 }), env(), ctrl)).toMatchObject({ kind: 'forceAttack', commands: [{ type: 'attackPosition', to: { x: 7, y: 8 } }] });
    expect(defaultLeftClick([dozer()], ground, null, env(), ctrl)).toEqual({ type: 'ignore' });
  });

  it('K2: Ctrl fires only the armed units of a mixed selection', () => {
    const v = evaluateContext([tank(3), dozer(1)], ground, null, env(), { forceAttack: true });
    expect(v.commands).toEqual([{ type: 'attackPosition', player: 1, objects: [3], to: ground }]);
  });

  it('K3: Alt + click is a move to the ground, whatever is under the cursor (EA isInForceMoveToMode)', () => {
    const alt = { ...keys, alt: true };
    expect(defaultLeftClick([tank()], ground, target(['vehicle'], { owner: 2 }), env(), alt)).toMatchObject({ kind: 'move', commands: [{ type: 'move', objects: [3], to: ground }] });
  });

  it('K4: Shift + click on an own transport selects it instead of boarding (CommandXlat.cpp:1470); on an enemy it still attacks', () => {
    const shift = { ...keys, shift: true };
    expect(defaultLeftClick([ranger()], ground, target(['vehicle', 'transport'], { id: 60 }), env(), shift)).toEqual({ type: 'select' });
    expect(defaultLeftClick([tank()], ground, target(['vehicle'], { owner: 2 }), env(), shift)).toMatchObject({ kind: 'attack' });
  });
});

describe('the alternate model (UseAlternateMouse)', () => {
  it('A1: the right click on a friendly object that nothing fits still moves to it, as this engine always did', () => {
    expect(evaluateContext([tank()], ground, target(['vehicle'], { id: 60, x: 7, y: 8 }), env(), { legacy: true }).commands).toEqual([{ type: 'move', player: 1, objects: [3], to: { x: 7, y: 8 } }]);
  });

  it('A2: which button commands, which deselects, and which double click guards', () => {
    expect([rightClickAction('default'), rightClickAction('alternate')]).toEqual(['deselect', 'command']);
    expect([doubleClickButton('default'), doubleClickButton('alternate')]).toEqual(['left', 'right']);
    expect([mouseModelOf(false), mouseModelOf(true)]).toEqual(['default', 'alternate']);
  });
});

describe('guard target (GuiCommandTranslator.cpp:222-256)', () => {
  it('G1: an own or allied object is guarded; an enemy, a neutral object and the ground are places', () => {
    const e = { player: 1, relation: rel };
    expect(guardTargetOf({ id: 9, owner: 1 }, e)).toBe(9);
    expect(guardTargetOf({ id: 9, owner: 3 }, e)).toBe(9);
    expect(guardTargetOf({ id: 9, owner: 2 }, e)).toBeNull();
    expect(guardTargetOf({ id: 9, owner: 0 }, e)).toBeNull();
    expect(guardTargetOf(null, e)).toBeNull();
  });
});

describe('the cursor shows what a click would do', () => {
  const q = (over: Partial<CursorQuery> = {}): CursorQuery => ({ model: 'default', armed: '', selection: [tank()], ground, target: null, env: env(), keys, ...over });

  it('C1: attack over an enemy, move over the ground, enter over a transport, repair over a damaged building, select over an own object', () => {
    expect(cursorFor(q({ target: target(['vehicle'], { owner: 2 }) }))).toBe('attack');
    expect(cursorFor(q())).toBe('move');
    expect(cursorFor(q({ selection: [ranger()], target: target(['vehicle', 'transport'], { id: 60 }) }))).toBe('enter');
    expect(cursorFor(q({ selection: [dozer()], target: target(['structure'], { health: 0.3 }) }))).toBe('repair');
    expect(cursorFor(q({ target: target(['vehicle'], { id: 61 }) }))).toBe('select');
    expect(cursorFor(q({ selection: [tank(3, { health: 0.4 })], target: target(['structure', 'repairPad']) }))).toBe('dock');
    expect(cursorFor(q({ selection: [unit(70, ['structure'], { armed: false })], target: null, env: env({ canRally: true }) }))).toBe('rally');
  });

  it('C2: a Guard or Attack Move waiting for its click owns the cursor; Ctrl with nobody armed is the no-go one; nothing selected over the ground is the arrow', () => {
    expect(cursorFor(q({ armed: 'guard', target: target(['vehicle'], { owner: 2 }) }))).toBe('guard');
    expect(cursorFor(q({ armed: 'attackMove' }))).toBe('attackMove');
    expect(cursorFor(q({ selection: [dozer()], keys: { ...keys, ctrl: true } }))).toBe('cannot');
    expect(cursorFor(q({ selection: [] }))).toBe('arrow');
    expect(cursorFor(q({ selection: [], target: target(['vehicle']) }))).toBe('select');
    expect(cursorFor(q({ selection: [dozer()], target: target(['vehicle'], { owner: 2 }) }))).toBe('arrow');
  });

  it('C3: the alternate model shows the select cursor over an own object (its left click selects), and the order cursors elsewhere', () => {
    expect(cursorFor(q({ model: 'alternate', target: target(['vehicle'], { id: 61 }) }))).toBe('select');
    expect(cursorFor(q({ model: 'alternate', target: target(['vehicle'], { owner: 2 }) }))).toBe('attack');
    expect(cursorFor(q({ model: 'alternate' }))).toBe('move');
  });
});
