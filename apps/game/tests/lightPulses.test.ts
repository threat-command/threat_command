// The light pulses of the FX lists reach the ground as light (the `lookPulseLight` hook of the terrain and road shaders), not as a mesh. The disc the first version drew over the ground was cut
// along a contour by the relief: purple and orange blotches with hard edges, a washed lower half of a building, a dark band across the nuke.
import { NullEngine, Scene } from '@babylonjs/core';
import type { ShaderMaterial } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LookFrame } from '@threat-command/client/look/contracts';
import { WorldLookUniforms } from '@threat-command/client/look/worldLook';
import type { LookSceneContext } from '@threat-command/client/look/worldLook';
import { fxShared } from '../src/render/fx/fxData';
import { createLightPulsesSubsystem } from '../src/render/fx/lightPulses';

let engine: NullEngine;
let scene: Scene;
let world: WorldLookUniforms;
let ctx: LookSceneContext;

/** What a ground material is to the world uniforms: the setters the binders call. */
function fakeMaterial(): { mat: ShaderMaterial; got: Record<string, unknown> } {
  const got: Record<string, unknown> = {};
  const mat = {
    setFloat: (n: string, v: number) => { got[n] = v; },
    setVector2: () => undefined,
    setArray4: (n: string, v: number[]) => { got[n] = v.slice(); },
    setTexture: () => undefined,
    onDisposeObservable: { addOnce: () => undefined },
  } as unknown as ShaderMaterial;
  return { mat, got };
}

const frame = (tick: number, alpha = 0): LookFrame => ({ dt: 0.033, nowMs: tick * 33, tick, alpha } as unknown as LookFrame);
const pulse = (over: Record<string, unknown> = {}): never => ({ x: 400, y: 500, z: 12, color: [255, 128, 0], radius: 199, increaseTicks: 4, decreaseTicks: 20, startTick: 100, ...over }) as never;

beforeEach(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
  world = new WorldLookUniforms();
  ctx = { scene, engine, world } as unknown as LookSceneContext;
});
afterEach(() => { scene.dispose(); engine.dispose(); });

describe('light pulses', () => {
  it('bind to every ground material as the shader\'s uniforms, with the strength applied to colour and reach', () => {
    const sub = createLightPulsesSubsystem(ctx);
    const { mat, got } = fakeMaterial();
    world.registerMaterial(mat);
    expect(got.lookPulseCount).toBe(0);
    fxShared(scene).pulses.push(pulse());
    sub?.update?.(frame(104)); // the top of the ramp: strength 1
    world.apply();
    expect(got.lookPulseCount).toBe(1);
    const a = got.lookPulseA as number[];
    const b = got.lookPulseB as number[];
    expect(a.slice(0, 4)).toEqual([400, 500, 12, 1]);
    expect(b[0]).toBeCloseTo(1, 6);
    expect(b[1]).toBeCloseTo(128 / 255, 6);
    expect(b[3]).toBeCloseTo(200, 6);
    sub?.update?.(frame(114)); // half way down: half colour, half reach
    world.apply();
    expect((got.lookPulseB as number[])[0]).toBeCloseTo(0.5, 6);
    expect((got.lookPulseB as number[])[3]).toBeCloseTo(100, 6);
  });

  it('draw no mesh and so cost no draw call', () => {
    const sub = createLightPulsesSubsystem(ctx);
    fxShared(scene).pulses.push(pulse());
    sub?.update?.(frame(104));
    expect(scene.meshes.filter((m) => /pulse/i.test(m.name))).toHaveLength(0);
    expect(scene.meshes).toHaveLength(0);
  });

  it('end when their ramp has run out, and a ninth takes the oldest slot', () => {
    const sub = createLightPulsesSubsystem(ctx);
    const { mat, got } = fakeMaterial();
    world.registerMaterial(mat);
    fxShared(scene).pulses.push(pulse());
    sub?.update?.(frame(104));
    sub?.update?.(frame(125)); // 100 + 4 + 20 = 124: over
    world.apply();
    expect(got.lookPulseCount).toBe(0);
    for (let i = 0; i < 9; i++) fxShared(scene).pulses.push(pulse({ x: i * 100, startTick: 200 + i, decreaseTicks: 50 }));
    sub?.update?.(frame(210));
    world.apply();
    expect(got.lookPulseCount).toBe(8);
    const xs = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (got.lookPulseA as number[])[i * 4]);
    expect(xs).not.toContain(0); // the oldest (x 0) went
    expect(xs).toContain(800);
  });

  it('are forgotten when the map changes', () => {
    const sub = createLightPulsesSubsystem(ctx);
    const { mat, got } = fakeMaterial();
    world.registerMaterial(mat);
    fxShared(scene).pulses.push(pulse());
    sub?.update?.(frame(104));
    sub?.mapChanged?.(null);
    sub?.update?.(frame(105));
    world.apply();
    expect(got.lookPulseCount).toBe(0);
    sub?.dispose?.();
  });
});
