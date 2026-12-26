// FI-5d: which object wears a Defensive tell, and when (packages/client/src/render/modeLookRules.ts). The bit of `user1` is written out from MODEL_CONDITIONS.
import { describe, expect, it } from 'vitest';
import { coilGlow, modeLookForPose, modeLookOf } from '../../src/render/modeLookRules';
import { drawnAs } from '../../src/ui/glaModel';

const COMPLETE = 255; // any value the pose's construction equals when the object is finished

const USER1_BIT = 114; // MODEL_CONDITIONS: 114 EA names, then user1, user2, disguised (117 in all)
const words = (...bits: number[]): Uint32Array => {
  const w = new Uint32Array(5);
  for (const b of bits) w[b >> 5] = (w[b >> 5] ?? 0) | (1 << (b & 31));
  return w;
};
const live = { ghost: false, dead: false, building: false, disguised: false };

describe('the Defensive tells', () => {
  it('each of the three objects wears its own look while user1 is on, and nothing else does', () => {
    expect(modeLookOf('u2050.RelayPylon', words(USER1_BIT), live)).toBe('arcCoil');
    expect(modeLookOf('u2050.RotaryTurret', words(USER1_BIT), live)).toBe('smog');
    expect(modeLookOf('u2050.Blockhouse', words(USER1_BIT), live)).toBe('smog');
    expect(modeLookOf('u2050.FusionFurnace', words(USER1_BIT), live)).toBeNull();
    expect(modeLookOf('u2050.Tinker', words(USER1_BIT), live)).toBe('towHitch');
    expect(modeLookOf('u2050.RelayPylon', words(), live)).toBeNull();
    expect(modeLookOf('u2050.RelayPylon', words(USER1_BIT + 1), live)).toBeNull();
    expect(modeLookOf('u2050.CommandHub', words(USER1_BIT), live)).toBeNull();
  });

  it('never on a ghost, a dead object or a site; the QA switch forces it on a live one', () => {
    expect(modeLookOf('u2050.RelayPylon', words(USER1_BIT), { ...live, ghost: true })).toBeNull();
    expect(modeLookOf('u2050.RelayPylon', words(USER1_BIT), { ...live, dead: true })).toBeNull();
    expect(modeLookOf('u2050.RotaryTurret', words(USER1_BIT), { ...live, building: true })).toBeNull();
    expect(modeLookOf('u2050.Tinker', words(), live, true)).toBe('towHitch');
    expect(modeLookOf('u2050.Tinker', words(), { ...live, dead: true }, true)).toBeNull();
  });

  it('a disguised object wears no tell: neither its own nor the one its disguise would have', () => {
    // a Fray unit drawn as a Relay Pylon, its Defensive condition set: the caller passes the object's own template and `disguised`
    expect(modeLookOf('u2050.Tinker', words(USER1_BIT), { ...live, disguised: true })).toBeNull();
    expect(modeLookOf('u2050.RelayPylon', words(USER1_BIT), { ...live, disguised: true })).toBeNull();
    expect(modeLookOf('u2050.RelayPylon', words(USER1_BIT), { ...live, disguised: true }, true)).toBeNull();
  });

  it('the unit layer: a Fray unit disguised as a Relay Pylon, Defensive condition set, wears no mode look; the real pylon does', () => {
    const pose = { template: 'u2050.Partisan', owner: 2, conditions: words(USER1_BIT), ghost: false, dead: false, masked: false, contained: false, construction: COMPLETE };
    const disguisedPose = { ...pose, disguise: { template: 'u2050.RelayPylon', player: 1 } };
    expect(drawnAs(disguisedPose).template).toBe('u2050.RelayPylon');
    expect(modeLookForPose(disguisedPose, drawnAs(disguisedPose), COMPLETE)).toBeNull();
    expect(modeLookForPose(disguisedPose, drawnAs(disguisedPose), COMPLETE, true)).toBeNull();
    const pylon = { ...pose, template: 'u2050.RelayPylon', owner: 1 };
    expect(modeLookForPose(pylon, drawnAs(pylon), COMPLETE)).toBe('arcCoil');
    // a real pylon whose picture is some other template (no disguise record) is treated as disguised too
    expect(modeLookForPose(pylon, { template: 'u2050.Partisan', disguised: false }, COMPLETE)).toBeNull();
    expect(modeLookForPose({ ...pylon, masked: true }, drawnAs(pylon), COMPLETE)).toBeNull();
    expect(modeLookForPose({ ...pylon, construction: 40 }, drawnAs(pylon), COMPLETE)).toBeNull();
  });

  it('the coil glow stays between 0.55 and 1', () => {
    for (let t = 0; t < 4; t += 0.01) {
      const g = coilGlow(t);
      expect(g).toBeGreaterThanOrEqual(0.55);
      expect(g).toBeLessThanOrEqual(1);
    }
  });
});
