// 2050: Ctrl + click on a wreck force-fires at the wreck object (any player may shoot a wreck down), not at the ground under it. A plain right-click on a wreck is unchanged (a Tinker gathers it).
// The real committed pack is read for the kinds of the Wreck.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Relationship } from '@threat-command/sim';
import { contextOrders, evaluateContext } from '../../src/input/context';
import type { ContextEnv, ContextTarget, ContextUnit } from '../../src/input/context';
import { cursorFor, defaultLeftClick } from '../../src/input/mouse';
import { ordersFor } from '../../src/input/orders';

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const objects = JSON.parse(readFileSync(`${root}/content/packs/u2050-rules/rules/objects.json`, 'utf8')).entries as { id: string; kinds: string[] }[];
const kindsOf = (id: string): string[] => objects.find((e) => e.id === id)!.kinds;
const rel = (a: number, b: number): Relationship => (a === b ? 'allies' : 'neutrals' as Relationship);
const env: ContextEnv = { player: 1, relation: rel, canRally: false };
const at = { x: 300, y: 300 };
const wreck: ContextTarget = { id: 60, x: 301, y: 302, owner: 0, kinds: kindsOf('u2050.Wreck'), health: 1, construction: -1 };
const tank: ContextUnit = { id: 3, x: 120, y: 100, owner: 1, kinds: ['selectable', 'vehicle'], health: 1, construction: -1 };
const tinker: ContextUnit = { id: 2, x: 100, y: 100, owner: 1, kinds: kindsOf('u2050.Tinker'), health: 1, construction: -1, gatherer: true };
const keys = { ctrl: false, alt: false, shift: false };
const ctrl = { ...keys, ctrl: true };

describe('Ctrl + click on a wreck', () => {
  it('FW1: an armed unit gets an attack on the wreck object, not an attack on the ground', () => {
    expect(evaluateContext([tank], at, wreck, env, { forceAttack: true })).toEqual({ kind: 'forceAttack', commands: [{ type: 'attackObject', player: 1, objects: [3], target: 60 }] });
    expect(defaultLeftClick([tank], at, wreck, env, ctrl)).toEqual({ type: 'commands', kind: 'forceAttack', commands: [{ type: 'attackObject', player: 1, objects: [3], target: 60 }] });
  });

  it('FW2: the cursor is the attack cursor', () => {
    expect(cursorFor({ model: 'default', armed: 'none', selection: [tank], ground: at, target: wreck, env, keys: ctrl })).toBe('attack');
  });

  it('FW3: the app\'s Ctrl + right-click (forceFire with a wreck target) is an attack on the object; any other target is still a shot at its spot', () => {
    expect(ordersFor({ kind: 'forceFire', ground: at, target: { id: 60, owner: 0, x: 301, y: 302, wreck: true } }, [{ id: 3, x: 0, y: 0 }], 1, rel)).toEqual([{ type: 'attackObject', player: 1, objects: [3], target: 60 }]);
    expect(ordersFor({ kind: 'forceFire', ground: at, target: { id: 61, owner: 2, x: 5, y: 6 } }, [{ id: 3, x: 0, y: 0 }], 1, rel)).toEqual([{ type: 'attackPosition', player: 1, objects: [3], to: { x: 5, y: 6 } }]);
  });

  it('FW4: a plain right-click on a wreck is unchanged: a Tinker gathers it', () => {
    expect(contextOrders([tinker], at, wreck, env)).toEqual([{ type: 'gatherScrap', player: 1, objects: [2], target: 60 }]);
  });

  it('FW5: Ctrl + click on a non-wreck neutral object is still a shot at the ground spot', () => {
    const rock: ContextTarget = { id: 70, x: 40, y: 50, owner: 0, kinds: ['prop'], health: 1, construction: -1 };
    expect(evaluateContext([tank], at, rock, env, { forceAttack: true }).commands).toEqual([{ type: 'attackPosition', player: 1, objects: [3], to: { x: 40, y: 50 } }]);
  });
});

// A civilian building (3.4's array blocks) is attacked as an object too: ground fire's splash hurts enemies only, so a shot at the spot never burns it.
describe('Ctrl + click on a civilian building', () => {
  const block: ContextTarget = { id: 80, x: 40, y: 50, owner: 0, kinds: kindsOf('u2050.garrison.CivWarehouse'), health: 1, construction: -1 };
  const onIt = [{ type: 'attackObject', player: 1, objects: [3], target: 80 }];

  it('CB1: an armed unit attacks the building, by the right button and the left', () => {
    expect(evaluateContext([tank], at, block, env, { forceAttack: true }).commands).toEqual(onIt);
    expect(defaultLeftClick([tank], at, block, env, ctrl)).toEqual({ type: 'commands', kind: 'forceAttack', commands: onIt });
  });

  it('CB2: a prop (no health to shoot at) and another player\'s own building keep the shot at the spot', () => {
    for (const other of [{ ...block, kinds: kindsOf('u2050.prop.CivWarehouse') }, { ...block, owner: 1 }]) {
      expect(evaluateContext([tank], at, other, env, { forceAttack: true }).commands).toEqual([{ type: 'attackPosition', player: 1, objects: [3], to: { x: 40, y: 50 } }]);
    }
  });
});
