// The physics component reads the config `compileContent` produces: the ruleset's `*FrictionPerSec` fields arrive as
// `*FrictionPerTick`. The engine once read un-suffixed keys, so a custom value was silently ignored (stock values happen
// to equal the defaults). These tests use the compiled key, not a hand-written one.
import { describe, expect, it } from 'vitest';
import type { RulesetInput } from '../../src';
import { compileContent } from '../../src';
import { DEFAULT_PHYSICS, physicsConfigOf } from '../../src/move/physics';

const RULES: RulesetInput = {
  objects: [{
    id: 'x.Slider',
    kinds: ['vehicle'],
    components: [{ key: 'physics', type: 'physics', config: { mass: 5, forwardFrictionPerSec: 9, lateralFrictionPerSec: 12, zFrictionPerSec: 15, aerodynamicFrictionPerSec: 3 } }],
  }],
  weapons: [], armors: [], locomotors: [],
};

describe('physicsConfigOf', () => {
  it('reads the per-tick keys that compileContent emits from the ruleset per-second values', () => {
    const cfg = compileContent(RULES).template('x.Slider')?.components.find((c) => c.type === 'physics')?.config;
    expect(cfg).toMatchObject({ forwardFrictionPerTick: 0.3, lateralFrictionPerTick: 0.4, zFrictionPerTick: 0.5, aerodynamicFrictionPerTick: 0.1 });
    const p = physicsConfigOf(cfg);
    expect(p.mass).toBe(5);
    expect(p.forwardFriction).toBeCloseTo(0.3, 12);
    expect(p.lateralFriction).toBeCloseTo(0.4, 12);
    expect(p.zFriction).toBeCloseTo(0.5, 12);
    expect(p.aerodynamicFriction).toBeCloseTo(0.1, 12);
  });

  it('falls back to the defaults for missing, non-numeric or un-suffixed keys', () => {
    expect(physicsConfigOf({})).toEqual(DEFAULT_PHYSICS);
    expect(physicsConfigOf(null)).toEqual(DEFAULT_PHYSICS);
    expect(physicsConfigOf({ forwardFrictionPerTick: 'x' })).toEqual(DEFAULT_PHYSICS);
    expect(physicsConfigOf({ forwardFriction: 0.5 })).toEqual(DEFAULT_PHYSICS);
  });
});
