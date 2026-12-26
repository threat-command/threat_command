// Light pulses on the ground (packages/client/src/map/pulseLight.ts and the `lookPulseLight` hook of terrainShaderChunks.ts). The first version drew each pulse as a flat additive disc just over the
// ground, which the relief cut along a contour: saturated purple and orange blotches with hard edges over terrain and units, a washed lower half of a building, a dark band across the nuke.
// EA adds the pulse to the vertex light of the terrain and the roads (HeightMap.cpp `doTheDynamicLight`); these tests pin that formula and that both ground shaders use it.
import { describe, expect, it } from 'vitest';
import type { LightPulse } from '@threat-command/client/fx/types';
import { MAX_GROUND_PULSES, groundPulse, packGroundPulses, pulseLightAt, pulseStrength } from '@threat-command/client/map/pulseLight';
import type { GroundPulse } from '@threat-command/client/map/pulseLight';
import { roadFragmentSource } from '@threat-command/client/map/roadLayer';
import { terrainFragmentSource } from '@threat-command/client/map/terrainMaterial';
import { lookPulseChunk, spliceChunks, terrainChunks } from '@threat-command/client/map/terrainShaderChunks';

const pulse = (over: Partial<LightPulse> = {}): LightPulse => ({ x: 100, y: 100, z: 20, color: [255, 128, 0], radius: 199, increaseTicks: 10, decreaseTicks: 30, startTick: 0, ...over });
const near = (a: readonly number[], b: readonly number[], eps = 1e-6): void => { a.forEach((v, i) => expect(v, `channel ${i}`).toBeCloseTo(b[i] as number, 5)); void eps; };

describe('the pulse as EA makes it (W3DDisplay::createLightPulse, W3DDynamicLight::On_Frame_Update)', () => {
  it('ramps up over IncreaseTime, down over DecreaseTime, and is nothing before and after', () => {
    const p = pulse();
    expect(pulseStrength(p, -1)).toBe(0);
    expect(pulseStrength(p, 5)).toBeCloseTo(0.5, 9);
    expect(pulseStrength(p, 10)).toBe(1);
    expect(pulseStrength(p, 25)).toBeCloseTo(0.5, 9);
    expect(pulseStrength(p, 40)).toBe(0);
  });

  it('has inner radius 1 and reaches 1 + radius; colour and reach both scale with the strength, the reach never under the inner radius', () => {
    const full = groundPulse(pulse(), 10) as GroundPulse;
    expect(full.inner).toBe(1);
    expect(full.range).toBeCloseTo(200, 9);
    near(full.color, [1, 128 / 255, 0]);
    const half = groundPulse(pulse(), 25) as GroundPulse;
    expect(half.range).toBeCloseTo(100, 9);
    near(half.color, [0.5, 64 / 255, 0]);
    const faint = groundPulse(pulse({ decreaseTicks: 1000 }), 10 + 999.9) as GroundPulse;
    expect(faint.range).toBeGreaterThanOrEqual(1);
  });

  it('is not made at all when its reach is under two cells and a bit (EA returns early for innerRadius + width < 2 * 10 + 1)', () => {
    expect(groundPulse(pulse({ radius: 19 }), 10)).toBeNull();
    expect(groundPulse(pulse({ radius: 20 }), 10)).not.toBeNull();
  });

  it('is nothing once the ramp has run out', () => {
    expect(groundPulse(pulse(), 40)).toBeNull();
    expect(groundPulse(pulse(), -2)).toBeNull();
  });
});

describe('the light it adds to a ground vertex (HeightMapRenderObjClass::doTheDynamicLight)', () => {
  const full = groundPulse(pulse({ z: 30, color: [102, 51, 0], radius: 99 }), 10) as GroundPulse; // colour (0.4, 0.2, 0), reach 100, light 30 above z = 0
  it('adds shade * diffuse + factor * ambient, with factor = 1 - (dist - inner) / (range - inner)', () => {
    // a vertex 50 along x and 40 down from the light's height: dist = sqrt(100^2... use (x, y, z) = (100 + 30, 100 + 40, 30 - 30) so d = (30, 40, -30)
    const world: [number, number, number] = [130, 140, 0];
    const dist = Math.hypot(30, 40, 30);
    const factor = 1 - (dist - 1) / (100 - 1);
    const shade = (30 / dist) * factor;
    const out = pulseLightAt([0.2, 0.2, 0.2], world, [full]);
    near(out, [0.2 + (shade + factor) * 0.4, 0.2 + (shade + factor) * 0.2, 0.2]);
  });

  it('reaches every vertex in range whatever the ground does: no vertex in range is left unlit because the relief is above or below some plane', () => {
    // vertices at the same horizontal distance, 25 units below the light, level with it, and 25 above: the old disc lit only the first
    for (const z of [5, 30, 55]) {
      const out = pulseLightAt([0.1, 0.1, 0.1], [100 + 40, 100, z], [full]);
      expect(out[0], `z ${z}`).toBeGreaterThan(0.1);
    }
  });

  it('is zero at and beyond the far range, and untouched with no pulses', () => {
    expect(pulseLightAt([0.3, 0.3, 0.3], [100 + 100, 100, 30], [full])).toEqual([0.3, 0.3, 0.3]);
    expect(pulseLightAt([0.3, 0.3, 0.3], [100 + 500, 100, 30], [full])).toEqual([0.3, 0.3, 0.3]);
    expect(pulseLightAt([0.3, 0.3, 0.3], [100, 100, 30], [])).toEqual([0.3, 0.3, 0.3]);
  });

  it('never lights a vertex past the texture\'s own colour: the total is clamped to 1 per channel', () => {
    const strong = groundPulse(pulse({ z: 30, color: [255, 255, 255], radius: 99 }), 10) as GroundPulse;
    const out = pulseLightAt([0.9, 0.9, 0.9], [100, 100, 0], [strong]);
    expect(out).toEqual([1, 1, 1]);
  });

  it('falls off smoothly with distance: no step anywhere along a line through the light', () => {
    let last = pulseLightAt([0, 0, 0], [101, 100, 0], [full])[0];
    let steepest = 0;
    for (let x = 102; x <= 200; x++) {
      const v = pulseLightAt([0, 0, 0], [x, 100, 0], [full])[0];
      steepest = Math.max(steepest, Math.abs(v - last));
      last = v;
    }
    expect(steepest).toBeLessThan(0.02);
  });

  it('sums two pulses', () => {
    const a = pulseLightAt([0, 0, 0], [130, 140, 0], [full]);
    const both = pulseLightAt([0, 0, 0], [130, 140, 0], [full, full]);
    expect(both[0]).toBeCloseTo(Math.min(1, a[0] * 2), 6);
  });
});

describe('the uniforms', () => {
  it('pack at most MAX_GROUND_PULSES, x y z inner then r g b range, zero filled', () => {
    const g = groundPulse(pulse(), 10) as GroundPulse;
    const packed = packGroundPulses([g, g, g, g, g, g, g, g, g, g]);
    expect(packed.count).toBe(MAX_GROUND_PULSES);
    expect(packed.a).toHaveLength(MAX_GROUND_PULSES * 4);
    expect(packed.b).toHaveLength(MAX_GROUND_PULSES * 4);
    const one = packGroundPulses([g]);
    expect(one.count).toBe(1);
    expect(one.a.slice(0, 4)).toEqual([100, 100, 20, 1]);
    expect(one.b[3]).toBeCloseTo(200, 6);
    expect(one.a.slice(4)).toEqual(new Array((MAX_GROUND_PULSES - 1) * 4).fill(0));
  });
});

describe('the ground shaders take the pulses', () => {
  it('the terrain multiplies its texture by the vertex light WITH the pulses added', () => {
    const src = terrainFragmentSource();
    expect(src).toContain('col *= lookPulseLight(vColor, vWorld);');
    expect(src).not.toMatch(/col \*= vColor;/);
  });

  it('the roads multiply theirs by the vertex light with the pulses added, not by a fixed grey', () => {
    const src = roadFragmentSource();
    expect(src).toContain('lookPulseLight(vColor, vWorld)');
    expect(src).not.toContain('0.86');
  });

  it('the chunk declares what the GLSL declares and the material registers it', () => {
    const chunk = lookPulseChunk();
    expect(chunk.uniforms).toEqual(['lookPulseA', 'lookPulseB', 'lookPulseCount']);
    expect(chunk.glsl).toContain(`uniform vec4 lookPulseA[${MAX_GROUND_PULSES}];`);
    expect(chunk.glsl).toContain(`for (int i = 0; i < ${MAX_GROUND_PULSES}; i++)`);
    const spliced = spliceChunks(terrainChunks());
    for (const u of chunk.uniforms) expect(spliced.uniforms).toContain(u);
    expect(spliced.glsl).toContain('vec3 lookPulseLight(vec3 base, vec3 world)');
  });

  it('the GLSL does what the twin does (EA\'s factor, shade, clamp)', () => {
    const g = lookPulseChunk().glsl;
    expect(g).toContain('float factor = clamp(1.0 - (dist - inner) / (range - inner), 0.0, 1.0);');
    expect(g).toContain('float shade = clamp(clamp(-d.z / dist, 0.0, 1.0) * factor, 0.0, 1.0);');
    expect(g).toContain('light += (shade + factor) * lookPulseB[i].rgb;');
    expect(g).toContain('return clamp(light, 0.0, 1.0);');
  });
});
