// The streak renderer draws a tracer by its look (2050 audit #2): a missile's body is an alpha ribbon with a texture of its own, its flare and a bullet's streak are additive ones, a flame is its
// own layer. Run under the null engine: what is checked is which ribbons are built and which textures they use, not pixels.
import { NullEngine, Scene } from '@babylonjs/core';
import type { Mesh } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TracerDraw, TracerLook } from '@threat-command/client/fx/index';
import { LAYER_SIZE } from '@threat-command/client/fx/weaponLook';
import { StreakRenderer } from '../src/render/fx/streakRenderer';
import type { TextureCache } from '../src/render/fx/textures';

let engine: NullEngine;
let scene: Scene;
let renderer: StreakRenderer;
beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); renderer = new StreakRenderer(scene, { get: () => null } as unknown as TextureCache); });
afterEach(() => { renderer.dispose(); scene.dispose(); engine.dispose(); });

const seg = (look: TracerLook, over: Partial<TracerDraw> = {}): TracerDraw => ({ x0: 0, y0: 0, z0: 5, x1: 30, y1: 0, z1: 5, width: 2, r: 1, g: 0.8, b: 0.5, a: 1, look, f0: 0, f1: 1, life: 0, ...over });
/** The streak meshes that are drawn now, by name. */
const drawn = (): string[] => scene.meshes.filter((m) => m.name.startsWith('fx-streak-') && m.isEnabled(false)).map((m) => m.name).sort();

describe('the streak renderer draws a tracer by its look', () => {
  it('a bullet is two additive ribbons, a streak and a core', () => {
    renderer.update([], [seg('bolt')]);
    expect(drawn()).toEqual(['fx-streak-look:core|additive', 'fx-streak-look:streak|additive']);
    expect(renderer.ribbons).toBe(2);
  });

  it('a missile has an alpha body of its own, a glow and a flare: three different draws', () => {
    renderer.update([], [seg('missile')]);
    expect(drawn()).toEqual(['fx-streak-look:body|alpha', 'fx-streak-look:glow|additive', 'fx-streak-look:streak|additive']);
  });

  it('a beam is a glow and a core; a flame a glow and a flame layer; a pulse its bands; a shell a glow, a streak and a core', () => {
    renderer.update([], [seg('beam')]);
    expect(drawn()).toEqual(['fx-streak-look:core|additive', 'fx-streak-look:glow|additive']);
    renderer.update([], [seg('flame', { f0: 0, f1: 0.5 })]);
    expect(drawn()).toEqual(['fx-streak-look:flame|additive', 'fx-streak-look:glow|additive']);
    renderer.update([], [seg('pulse', { f0: 0, f1: 0.5 })]);
    expect(drawn()).toEqual(['fx-streak-look:pulse|additive']);
    renderer.update([], [seg('shell')]);
    expect(drawn()).toEqual(['fx-streak-look:core|additive', 'fx-streak-look:glow|additive', 'fx-streak-look:streak|additive']);
  });

  it('a layer is drawn with its own procedural texture, of the size the look module says', () => {
    renderer.update([], [seg('missile'), seg('flame', { f0: 0, f1: 0.5 })]);
    for (const layer of ['body', 'glow', 'streak', 'flame'] as const) {
      const g = scene.getMeshByName(`fx-streak-look:${layer}|${layer === 'body' ? 'alpha' : 'additive'}`) as Mesh;
      const tex = g.material?.getActiveTextures()[0];
      expect(tex?.name, layer).toBe(`fx-look-${layer}`);
      expect(tex?.getSize().width, layer).toBe(LAYER_SIZE[layer][0]);
      expect(tex?.getSize().height, layer).toBe(LAYER_SIZE[layer][1]);
    }
  });

  it('puts the ribbon where the shot is: sim (x, y, z) is scene (x, z, -y)', () => {
    renderer.update([], [seg('bolt', { x0: 10, y0: 20, z0: 7, x1: 40, y1: 20, z1: 7 })]);
    const m = scene.getMeshByName('fx-streak-look:streak|additive') as Mesh;
    const p = Array.from(m.getVerticesData('position') as ArrayLike<number>);
    expect(p.slice(0, 3)).toEqual([10, 7, -20]);
    expect(p.slice(6, 9)).toEqual([40, 7, -20]);
  });

  it('draws nothing for a look when no tracer of it is in flight', () => {
    renderer.update([], [seg('missile')]);
    renderer.update([], [seg('beam')]);
    expect(drawn()).toEqual(['fx-streak-look:core|additive', 'fx-streak-look:glow|additive']);
    renderer.update([], []);
    expect(drawn()).toEqual([]);
  });
});
