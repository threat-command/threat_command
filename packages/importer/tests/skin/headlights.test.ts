import { describe, expect, it } from 'vitest';
import type { ModelInfo } from '../../src/contracts';
import { buildVisualStates } from '../../src/skin/visualStates';
import { draw } from '../helpers/ini';

// Headlight sub-objects are hidden unless the model condition includes NIGHT
// (W3DModelDraw::hideAllHeadlights, run after the state's own hide/show).

type Sub = ModelInfo['subObjects'][number];
const sub = (n: string, kind: Sub['kind'] = 'mesh'): Sub => ({ name: n, fullName: `TRUCK.${n}`, node: `TRUCK.${n}`, bone: 0, kind, hiddenByDefault: false });
const truck = (): ModelInfo => ({
  key: 'truck',
  asset: 'models/truck.glb',
  hierarchy: null,
  bones: [{ name: 'ROOT', node: 'ROOT', parent: -1 }],
  subObjects: [sub('CHASSIS'), sub('HEADLIGHT01'), sub('HEADLIGHT02'), sub('TAILLIGHT01'), sub('HEADLIGHTBOX', 'box')],
});

const run = (body: string) =>
  buildVisualStates({ id: 'zh.T', modules: [draw(body)], models: (k) => (k === 'truck' ? truck() : undefined), clips: () => undefined }).parts[0]!;

describe('headlight sub-objects', () => {
  it('are hidden in a daytime state, and only sub-objects whose name contains HEADLIGHT', () => {
    const part = run(`DefaultConditionState
      Model = Truck
    End`);
    expect(part.states[0]!.hiddenNodes).toEqual(['TRUCK.HEADLIGHT01', 'TRUCK.HEADLIGHT02']);
  });

  it('are shown in a state whose every condition set includes NIGHT', () => {
    const part = run(`DefaultConditionState
      Model = Truck
    End
    ConditionState = NIGHT
      Model = Truck
    End
    ConditionState = NIGHT REALLYDAMAGED
      Model = Truck
    End`);
    expect(part.states.map((s) => s.hiddenNodes)).toEqual([['TRUCK.HEADLIGHT01', 'TRUCK.HEADLIGHT02'], [], []]);
  });

  it('stay hidden when only some condition sets of a state include NIGHT', () => {
    const part = run(`DefaultConditionState
      Model = Truck
    End
    ConditionState = NIGHT
      Model = Truck
    End
    AliasConditionState = SNOW`);
    expect(part.states[1]!.hiddenNodes).toEqual(['TRUCK.HEADLIGHT01', 'TRUCK.HEADLIGHT02']);
  });

  it('win over a ShowSubObject in a daytime state, as the engine hides them after the hide/show list', () => {
    const part = run(`DefaultConditionState
      Model = Truck
      ShowSubObject = HEADLIGHT01
    End`);
    expect(part.states[0]!.hiddenNodes).toEqual(['TRUCK.HEADLIGHT01', 'TRUCK.HEADLIGHT02']);
  });
});
