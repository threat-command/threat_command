// The context right-click (plan 6.12 step 4; mutation 25: a right-click on an own unfinished building issues `move`).
import { describe, expect, it } from 'vitest';
import type { Relationship } from '@threat-command/sim';
import { contextOrders, isUnderConstruction } from '../../src/input/context';
import type { ContextEnv, ContextTarget, ContextUnit } from '../../src/input/context';

const rel = (a: number, b: number): Relationship => (a === b ? 'allies' : 'enemies');
const env = (over: Partial<ContextEnv> = {}): ContextEnv => ({ player: 1, relation: rel, canRally: false, ...over });
const ground = { x: 500, y: 600 };

const unit = (id: number, kinds: string[], over: Partial<ContextUnit> = {}): ContextUnit => ({ id, x: id * 10, y: id * 10, owner: 1, kinds, health: 1, construction: -1, ...over });
const dozer = (id = 1): ContextUnit => unit(id, ['selectable', 'vehicle', 'dozer']);
const truck = (id = 2): ContextUnit => unit(id, ['selectable', 'vehicle', 'harvester']);
const tank = (id = 3): ContextUnit => unit(id, ['selectable', 'vehicle']);
const ranger = (id = 4): ContextUnit => unit(id, ['selectable', 'infantry']);
const target = (kinds: string[], over: Partial<ContextTarget> = {}): ContextTarget => ({ id: 50, x: 300, y: 300, owner: 1, kinds, health: 1, construction: -1, ...over });

describe('construction state', () => {
  it('0..99 is under construction; complete (-1), full (100) and selling (below -1) are not', () => {
    expect([isUnderConstruction(0), isUnderConstruction(40), isUnderConstruction(99.5)]).toEqual([true, true, true]);
    expect([isUnderConstruction(-1), isUnderConstruction(100), isUnderConstruction(-30)]).toEqual([false, false, false]);
  });
});

describe('dozer', () => {
  it('CX1: right-click on its own unfinished structure resumes the build (not a move)', () => {
    const out = contextOrders([dozer()], ground, target(['structure'], { construction: 40 }), env());
    expect(out).toEqual([{ type: 'resumeBuild', player: 1, objects: [1], target: 50 }]);
  });

  it('CX2: on its own damaged structure it repairs; on an undamaged finished one it moves', () => {
    expect(contextOrders([dozer()], ground, target(['structure'], { health: 0.4 }), env())).toEqual([{ type: 'repair', player: 1, objects: [1], target: 50 }]);
    expect(contextOrders([dozer()], ground, target(['structure'], { health: 1 }), env())).toEqual([{ type: 'move', player: 1, objects: [1], to: { x: 300, y: 300 } }]);
  });

  it('CX3: an enemy structure under construction is attacked, never resumed', () => {
    const out = contextOrders([dozer()], ground, target(['structure'], { owner: 2, construction: 40 }), env());
    expect(out).toEqual([{ type: 'attackObject', player: 1, objects: [1], target: 50 }]);
  });

  it('CX4: units that are not dozers in the same selection take the ordinary order', () => {
    const out = contextOrders([dozer(1), tank(3)], ground, target(['structure'], { construction: 40 }), env());
    expect(out).toEqual([
      { type: 'resumeBuild', player: 1, objects: [1], target: 50 },
      { type: 'move', player: 1, objects: [3], to: { x: 300, y: 300 } },
    ]);
  });
});

describe('harvester, transport and repair pad', () => {
  it('CX5: a harvester on a supply source or on its own supply centre docks; on an enemy supply centre it attacks', () => {
    expect(contextOrders([truck()], ground, target(['structure', 'supplySource'], { owner: 0 }), env())).toEqual([{ type: 'dock', player: 1, objects: [2], target: 50 }]);
    expect(contextOrders([truck()], ground, target(['structure', 'fsSupplyCenter']), env())).toEqual([{ type: 'dock', player: 1, objects: [2], target: 50 }]);
    expect(contextOrders([truck()], ground, target(['structure', 'fsSupplyCenter'], { owner: 2 }), env())).toEqual([{ type: 'attackObject', player: 1, objects: [2], target: 50 }]);
  });

  it('CX6: infantry and vehicles on their own transport enter it; the transport itself and structures do not', () => {
    const apc = unit(60, ['selectable', 'vehicle', 'transport']);
    const out = contextOrders([ranger(4), tank(3), apc], ground, target(['vehicle', 'transport'], { id: 60 }), env());
    expect(out[0]).toEqual({ type: 'enter', player: 1, objects: [4, 3], target: 60 });
    expect(out.slice(1)).toEqual([{ type: 'move', player: 1, objects: [60], to: { x: 300, y: 300 } }]);
  });

  it('CX7: a damaged vehicle on its own repair pad docks; a healthy one just moves', () => {
    const pad = target(['structure', 'repairPad']);
    expect(contextOrders([{ ...tank(3), health: 0.5 }], ground, pad, env())).toEqual([{ type: 'dock', player: 1, objects: [3], target: 50 }]);
    expect(contextOrders([tank(3)], ground, pad, env())).toEqual([{ type: 'move', player: 1, objects: [3], to: { x: 300, y: 300 } }]);
  });

  it('CX8: a structure still being built is not docked with or entered', () => {
    expect(contextOrders([truck()], ground, target(['structure', 'fsSupplyCenter'], { construction: 30 }), env())[0]).toMatchObject({ type: 'move' });
  });
});

describe('selected buildings and the M4 orders', () => {
  it('CX9: producers on the ground set their rally point; without a rally button the click does nothing', () => {
    const barracks = unit(70, ['selectable', 'structure']);
    expect(contextOrders([barracks], ground, null, env({ canRally: true }))).toEqual([{ type: 'setRally', player: 1, objects: [70], to: { x: 500, y: 600 } }]);
    expect(contextOrders([barracks], ground, null, env({ canRally: false }))).toEqual([]);
  });

  it('CX10: units move on the ground, attack enemies, and an empty or foreign selection gives nothing', () => {
    expect(contextOrders([tank()], ground, null, env())).toEqual([{ type: 'move', player: 1, objects: [3], to: ground }]);
    expect(contextOrders([tank()], ground, target(['vehicle'], { owner: 2 }), env())).toEqual([{ type: 'attackObject', player: 1, objects: [3], target: 50 }]);
    expect(contextOrders([], ground, null, env())).toEqual([]);
    expect(contextOrders([{ ...tank(3), owner: 2 }], ground, null, env())).toEqual([]);
  });
});

describe('aircraft and airfields', () => {
  const jet = (over: Partial<ContextUnit> = {}): ContextUnit => unit(70, ['selectable', 'vehicle', 'aircraft'], { airborne: true, ...over });
  const strip = (over: Partial<ContextTarget> = {}): ContextTarget => target(['structure', 'fsAirfield'], { reach: 70, ...over });
  const allied = env({ relation: (a, b) => (a === b || b === 3 ? 'allies' : 'enemies') });
  const enter = [{ type: 'enter', player: 1, objects: [70], target: 50 }];

  it('CX-A1: a right-click lands on its own airfield or an ally\'s, not a move; an enemy\'s is attacked', () => {
    expect(contextOrders([jet()], ground, strip(), env())).toEqual(enter);
    expect(contextOrders([jet()], ground, strip({ owner: 3 }), allied)).toEqual(enter);
    expect(contextOrders([jet()], ground, strip({ owner: 2 }), env())).toEqual([{ type: 'attackObject', player: 1, objects: [70], target: 50 }]);
  });

  it('CX-A2: one standing elsewhere is rebased there; one already standing on it, a harvester aircraft and an unfinished field are left as before', () => {
    expect(contextOrders([jet({ airborne: false, x: 900, y: 900 })], ground, strip(), env())).toEqual(enter);
    expect(contextOrders([jet({ airborne: false, x: 320, y: 290 })], ground, strip(), env())[0]).toMatchObject({ type: 'move' });
    expect(contextOrders([jet({ kinds: ['vehicle', 'aircraft', 'harvester'] })], ground, strip(), env())[0]).toMatchObject({ type: 'move' });
    expect(contextOrders([jet()], ground, strip({ construction: 40 }), env())[0]).toMatchObject({ type: 'move' });
  });
});
