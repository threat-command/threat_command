import { describe, expect, it } from 'vitest';
import * as sim from '../src/sim';

const SCENARIO = {
  schema: 'gen.scenario/0',
  id: 'fx.minimal',
  description: 'two fixture tanks on flat ground',
  ruleset: { pack: 'fixture:mini', schema: '^1' },
  seed: 1,
  map: { synthetic: { kind: 'flat', cells: [80, 60], height: 0 } },
  players: [{ id: 'a', faction: 'fx.A', enemies: ['b'] }, { id: 'b', faction: 'fx.B', enemies: ['a'] }],
  objects: [{ ref: 'u1', template: 'fx.Tank', owner: 'a', pos: [150, 240], yawDeg: 0 }],
  commands: [{ tick: 1, player: 'a', type: 'move', objects: ['u1'], to: [650, 300] }],
  run: { maxTicks: 100 },
  expect: [{ check: 'endTick', min: 1, max: 100 }],
};

describe('@threat-command/packs/sim', () => {
  it('exports the validators as functions', () => {
    for (const name of ['validateScenario', 'validateSimMap', 'validateComponentConfig'] as const) {
      expect(typeof sim[name]).toBe('function');
    }
  });

  it('does not export anything that touches fetch or the DOM (no pack readers)', () => {
    expect(Object.keys(sim)).not.toContain('HttpPackSource');
    expect(Object.keys(sim).filter((k) => /Source$/.test(k))).toEqual([]);
  });

  it('validateScenario accepts a minimal scenario and names what is wrong otherwise', () => {
    const ok = sim.validateScenario(SCENARIO);
    expect(ok.errors).toEqual([]);
    expect(ok.ok).toBe(true);
    const bad = sim.validateScenario({ ...SCENARIO, schema: 'gen.scenario/9', seed: 1.5, run: {}, expect: [{ check: 'nope' }] });
    expect(bad.ok).toBe(false);
    expect(bad.errors.map((e) => e.path).sort()).toEqual(['expect[0].check', 'run.maxTicks', 'schema', 'seed']);
    expect(sim.validateScenario(null).ok).toBe(false);
    expect(sim.validateScenario([]).ok).toBe(false);
  });

  it('validateSimMap checks the schema tag and the recipe', () => {
    const good = { schema: 'gen.sim-map/0', id: 'm', recipe: { kind: 'flat', cells: [80, 60], height: 0 } };
    expect(sim.validateSimMap(good).ok).toBe(true);
    expect(sim.validateSimMap({ ...good, recipe: { kind: 'flat', cells: [0, 60], height: 0 } }).errors.map((e) => e.path)).toEqual(['recipe.cells']);
    expect(sim.validateSimMap({ ...good, recipe: { kind: 'mountain' } }).errors.map((e) => e.path)).toEqual(['recipe.kind']);
    expect(sim.validateSimMap({ ...good, schema: 'x', id: '' }).errors.map((e) => e.path)).toEqual(['schema', 'id']);
    const field = { ...good, recipe: { kind: 'heightField', samples: [3, 3], heights: new Array(9).fill(0) } };
    expect(sim.validateSimMap(field).ok).toBe(true);
  });

  it('validateComponentConfig checks every M4 type exactly and passes unknown types through', () => {
    const body = { maxHealth: 480, initialHealth: 480, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 };
    expect(sim.validateComponentConfig('body.active', body).ok).toBe(true);
    expect(sim.validateComponentConfig('body.active', { maxHealth: 480 }).errors.map((e) => e.path).sort()).toEqual(
      ['initialHealth', 'subdualDamageCap', 'subdualHealAmount', 'subdualHealRateMs']);
    expect(sim.validateComponentConfig('body.active', { ...body, extra: 1 }).errors).toEqual([{ path: 'extra', message: 'unknown field' }]);
    expect(sim.validateComponentConfig('body.active', { ...body, maxHealth: Number.NaN }).errors).toEqual([{ path: 'maxHealth', message: 'expected a finite number' }]);
    expect(sim.validateComponentConfig('physics', {}).ok).toBe(false);
    expect(sim.validateComponentConfig('mystery', {}).ok).toBe(true);
    expect(sim.validateComponentConfig('physics', 3).ok).toBe(false);
    expect(sim.validateComponentConfig('lifetime', { minLifetimeMs: 5000, maxLifetimeMs: 5000 }).ok).toBe(true);
  });

  it('lists the 19 first-set component types and recognises them', () => {
    expect(sim.SIM_COMPONENT_TYPES).toHaveLength(19);
    expect(sim.isSimComponentType('ai.basic')).toBe(true);
    expect(sim.isSimComponentType('upgrade.armorSet')).toBe(false);
  });

  it('condition and status name tables resolve to their bit index', () => {
    expect(sim.MODEL_CONDITIONS).toHaveLength(117);
    expect(sim.conditionBit('toppled')).toBe(0);
    expect(sim.conditionBit('disguised')).toBe(116);
    expect(sim.statusBit('destroyed')).toBe(0);
    expect(() => sim.conditionBit('FIRING_A')).toThrow(/unknown model condition/);
  });
});
