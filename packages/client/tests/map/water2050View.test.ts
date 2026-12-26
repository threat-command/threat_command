// The water look switch (src/map/water.ts, terrainView.ts): EA's look unless the 2050 look is asked for, and what each draws. The 2050 game asks for it (apps/game render/water2050.ts);
// the Zero Hour game, the viewer and the editor never do.
import { Constants, NullEngine, RawTexture, Scene, ShaderMaterial, TransformNode } from '@babylonjs/core';
import { describe, expect, it, vi } from 'vitest';
import { WaterView, type WaterInput } from '../../src/map/water';
import { TerrainView } from '../../src/map/terrainView';
import { createFloatTexture } from '../../src/map/terrainMaterial';
import { buildSyntheticInput } from '../../src/map/syntheticGrid';
import { stubMapAndLook, stubWaterSettings } from '../../src/map/stubMap';
import { WorldLookUniforms } from '../../src/look/worldLook';

// the null engine has no 2D array textures: the terrain's texture array is a plain stand-in here (the water does not read it)
vi.mock('../../src/map/textureArray', async (orig) => ({
  ...(await orig<typeof import('../../src/map/textureArray')>()),
  createTerrainTextureArray: (scene: Scene) => RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene),
}));

// 21 x 21 samples, no border: ground at 100, a basin at 40 over samples 5..15, a lake polygon round it at height 60 (water.test's synthetic basin)
function basinInput(scene: Scene, extra: Partial<WaterInput>): WaterInput {
  const S = 21;
  const heights = new Uint8Array(S * S).fill(160);
  for (let j = 5; j <= 15; j++) for (let i = 5; i <= 15; i++) heights[j * S + i] = 64;
  const { look } = stubMapAndLook();
  const texels = new Float32Array(S * S * 4);
  for (let k = 0; k < S * S; k++) texels[k * 4] = heights[k]!;
  return {
    areas: [{ name: 'w01', kind: 'standing', height: 60, riverStart: null, points: [[45, 45, 60], [155, 45, 60], [155, 155, 60], [45, 155, 60]] }],
    look: { ...look, water: { ...look.water, transparentDepth: 3, minOpacity: 0.5 } },
    settings: stubWaterSettings(),
    texture: null,
    grid: { samplesX: S, samplesY: S, border: 0 },
    heightTexture: createFloatTexture(scene, texels, S, S),
    cellsTexture: createFloatTexture(scene, new Float32Array((S - 1) * (S - 1) * 4), S - 1, S - 1),
    heights,
    rivers: [{ water: 'w01', centerline: [[0, 100], [200, 100]], width: 100, closed: false }],
    ...extra,
  };
}

const sceneOf = (): { scene: Scene; root: TransformNode } => { const scene = new Scene(new NullEngine()); return { scene, root: new TransformNode('root', scene) }; };

describe('WaterView: the look', () => {
  it('without a style it draws EA\'s water: the trapezoid quads with the sparkle shader, no 2050 surface', () => {
    const { scene, root } = sceneOf();
    const view = new WaterView(scene, root);
    view.load(basinInput(scene, {}));
    expect(view.snapshot().style).toBe('zh');
    expect(scene.getMeshByName('standingWater')).not.toBeNull();
    expect(scene.getMeshByName('water2050')).toBeNull();
    expect(scene.getMaterialByName('water2050')).toBeNull();
  });

  it('style 2050 draws one mesh of whole cells with the flow on its vertices, blended premultiplied, and no EA water', () => {
    const { scene, root } = sceneOf();
    const look = new WorldLookUniforms();
    const view = new WaterView(scene, root, look);
    view.load(basinInput(scene, { style: '2050' }));
    const snap = view.snapshot();
    expect(snap.style).toBe('2050');
    expect(snap.cells).toBe(144);
    expect(snap.courses).toBe(1);
    expect(snap.rivers).toBe(1);
    expect(scene.getMeshByName('standingWater')).toBeNull();
    const mesh = scene.getMeshByName('water2050');
    expect(mesh).not.toBeNull();
    const flow = mesh!.getVerticesData('flow')!;
    const pos = mesh!.getVerticesData('position')!;
    expect(flow.length).toBe((pos.length / 3) * 2);
    // on the river's centre line (y = 100) the water runs east at 9
    let onLine = 0;
    for (let v = 0; v < pos.length / 3; v++) if (pos[v * 3 + 1] === 100) { onLine++; expect(flow[v * 2]).toBeCloseTo(9, 5); }
    expect(onLine).toBeGreaterThan(0);
    const mat = mesh!.material as ShaderMaterial;
    expect(mat.name).toBe('water2050');
    expect(mat.alphaMode).toBe(Constants.ALPHA_PREMULTIPLIED);
    expect(mat.disableDepthWrite).toBe(true);
    // registered with the look uniforms: the shadow map and the clouds reach it as they reach the terrain
    expect(look.materialCount).toBe(1);
    view.dispose();
    expect(look.materialCount).toBe(0);
    expect(scene.getMeshByName('water2050')).toBeNull();
  });

  it('the 2050 look follows the scene\'s sun and the clock each frame; the clock can be pinned', () => {
    const { scene, root } = sceneOf();
    const view = new WaterView(scene, root);
    view.load(basinInput(scene, { style: '2050' }));
    const mat = scene.getMaterialByName('water2050') as unknown as { _vectors3: Record<string, { x: number; y: number; z: number }>; _floats: Record<string, number> };
    // not the material's starting values (straight down, white), so a binder that never runs cannot pass
    const sun = { name: 'sun', direction: { x: 3, y: -4, z: 0 }, diffuse: { r: 1, g: 0.9, b: 0.8 } };
    (scene as unknown as { getLightByName: (n: string) => unknown }).getLightByName = (n) => (n === 'sun' ? sun : null);
    view.setTime(12.5);
    scene.onBeforeRenderObservable.notifyObservers(scene);
    expect(mat._floats.waterTime).toBe(12.5);
    expect(mat._vectors3.sunDir!.x).toBeCloseTo(0.6, 6);
    expect(mat._vectors3.sunDir!.y).toBeCloseTo(-0.8, 6);
    expect(mat._vectors3.sunDir!.z).toBeCloseTo(0, 6);
    expect(mat._vectors3.sunColor).toMatchObject({ x: 1, y: 0.9, z: 0.8 });
  });
});

describe('TerrainView: the water look it asks for', () => {
  it('EA\'s by default, the 2050 look when asked (the same map)', () => {
    for (const [style, want] of [[undefined, 'zh'], ['2050', '2050']] as const) {
      const { scene, root } = sceneOf();
      const view = style === undefined ? new TerrainView(scene, root) : new TerrainView(scene, root, undefined, style);
      const input = buildSyntheticInput(64, 3);
      view.load(input);
      const water = view.snapshot().water;
      expect(water?.style).toBe(want);
      expect(water?.drawn).toBe(1);
    }
  });
});
