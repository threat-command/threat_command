// The shader-side team paint route (decision T): a material flagged `extras.gen.teamMask` is recoloured by a plugin, not by texture copies.
// The shader's pixels are checked live in the viewer (docs/plans/skin2050-model-gaps.md); this covers the wiring a GPU is not needed for.
import { Constants, NullEngine, PBRMaterial, RawTexture, Scene, ShaderLanguage, Texture } from '@babylonjs/core';
import { encodePngRaw } from '@threat-command/formats';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HouseColorizer } from '../src/render/houseColorApply';
import { TEAM_MASK_GLSL, TEAM_MASK_PLUGIN_NAME, TeamMaskPlugin } from '../src/render/houseColorMask';

const MASK = 'textures/unit_hull_team.png';
const maskPng = (): Uint8Array => encodePngRaw({ width: 2, height: 2, channels: 1, bitDepth: 8, data: Uint8Array.of(0, 255, 255, 0) });

describe('HouseColorizer, team mask route', () => {
  let engine: NullEngine;
  let scene: Scene;
  let reads: string[];
  let colorizer: HouseColorizer;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    reads = [];
    colorizer = new HouseColorizer(scene, {
      pathOf: () => 'models/unit.glb#base',
      read: async (p) => { reads.push(p); return maskPng(); },
    });
  });
  afterEach(() => { colorizer.dispose(); scene.dispose(); engine.dispose(); });

  const material = (name: string, extras: unknown): PBRMaterial => {
    const m = new PBRMaterial(name, scene);
    m.albedoTexture = new RawTexture(new Uint8Array(16), 2, 2, Constants.TEXTUREFORMAT_RGBA, scene);
    m.metadata = { gltf: { extras } };
    return m;
  };
  const pluginOf = (m: PBRMaterial): TeamMaskPlugin | null => (m.pluginManager?.getPlugin(TEAM_MASK_PLUGIN_NAME) as TeamMaskPlugin | undefined) ?? null;

  it('puts a plugin on a masked material, with the mask texture and the house colour as uniforms', async () => {
    const m = material('hull', { gen: { teamColor: 'texture', teamMask: MASK } });
    const authored = m.albedoTexture;
    await colorizer.apply(m, 'texture', 0x3050ff);
    const p = pluginOf(m);
    expect(p).not.toBeNull();
    expect(p?.mask).not.toBeNull();
    expect(p?.mask?.name).toBe(`${MASK}#mask`);
    const [hue, sat, weight] = p?.uniform ?? [];
    expect(hue).toBeCloseTo(230.72, 1);             // 0x3050ff: blue
    expect(sat).toBeCloseTo(0.8118, 3);
    expect(weight).toBe(1);
    expect(m.albedoTexture).toBe(authored);          // the base texture itself is never replaced
    expect(reads).toEqual([MASK]);
  });

  it('makes no texture copies: eight colours on two materials decode the mask once and recolour nothing', async () => {
    const a = material('a', { gen: { teamColor: 'texture', teamMask: MASK } });
    const b = material('b', { gen: { teamColor: 'texture', teamMask: MASK } });
    for (const c of [0xff0000, 0x00ff00, 0x0000ff, 0xffff00, 0xff00ff, 0x00ffff, 0xff8a1f, 0x3050ff]) {
      await colorizer.apply(a, 'texture', c);
      await colorizer.apply(b, 'texture', c);
    }
    expect(colorizer.stats.recolouredTextures).toBe(0);
    expect(colorizer.stats.maskTextures).toBe(1);
    expect(reads).toEqual([MASK]);
    expect(pluginOf(a)?.mask).toBe(pluginOf(b)?.mask);
    expect(colorizer.stats.failures).toEqual([]);
  });

  it('a null colour sets the weight to 0 and leaves the authored material', async () => {
    const m = material('hull', { gen: { teamColor: 'texture', teamMask: MASK } });
    const authored = m.albedoTexture;
    await colorizer.apply(m, 'texture', 0x3050ff);
    expect(pluginOf(m)?.uniform[2]).toBe(1);
    await colorizer.apply(m, 'texture', null);
    expect(pluginOf(m)?.uniform[2]).toBe(0);
    expect(m.albedoTexture).toBe(authored);
    expect(m.albedoColor.toHexString()).toBe('#FFFFFFFF'.slice(0, 7));
  });

  it('a material without teamMask takes the old routes: no plugin, no mask read', async () => {
    const m = material('zh', { gen: { teamColor: 'mesh' } });
    await colorizer.apply(m, 'mesh', 0xff0000);
    expect(pluginOf(m)).toBeNull();
    expect(m.albedoColor.r).toBe(1);
    const z = material('zh2', { gen: { teamColor: 'texture' } });
    await colorizer.apply(z, 'texture', 0xff0000); // a texture the ZHC rules do not recognise: nothing happens, as before
    expect(pluginOf(z)).toBeNull();
    expect(reads).toEqual([]);
  });

  it('a masked texture that is missing is a recorded failure, not a crash, and the material stays authored', async () => {
    const bad = new HouseColorizer(scene, { pathOf: () => null, read: async () => { throw new Error('gone'); } });
    const m = material('hull', { gen: { teamColor: 'texture', teamMask: MASK } });
    await bad.apply(m, 'texture', 0x3050ff);
    expect(pluginOf(m)).toBeNull();
    expect(bad.stats.failures[0]).toContain('gone');
  });
});

describe('team mask shader', () => {
  it('injects the recolour after the albedo block, in GLSL only, and samples the mask with the albedo UVs', () => {
    expect(TEAM_MASK_GLSL.updateAlpha).toContain('texture2D(teamMaskSampler, vAlbedoUV');
    expect(TEAM_MASK_GLSL.updateAlpha).toContain('surfaceAlbedo = mix(surfaceAlbedo');
    expect(TEAM_MASK_GLSL.updateAlpha).toContain('smoothstep(0.0, 0.4,');   // the reference weight in houseColor.ts (MASK_FULL)
    const engine = new NullEngine(); const scene = new Scene(engine);
    const p = new TeamMaskPlugin(new PBRMaterial('m', scene));
    expect(p.isCompatible(ShaderLanguage.GLSL)).toBe(true);
    expect(p.isCompatible(ShaderLanguage.WGSL)).toBe(false);
    expect(p.getCustomCode('vertex')).toBeNull();
    expect(Object.keys(p.getCustomCode('fragment') ?? {}).sort()).toEqual(['CUSTOM_FRAGMENT_DEFINITIONS', 'CUSTOM_FRAGMENT_UPDATE_ALPHA']);
    const defines: Record<string, unknown> = {};
    p.prepareDefines(defines);
    expect(defines.GEN_TEAM_MASK).toBe(false);       // no mask yet: the shader is unchanged
    p.setMask(new Texture('data:,', scene));
    p.prepareDefines(defines);
    expect(defines.GEN_TEAM_MASK).toBe(true);
    scene.dispose(); engine.dispose();
  });
});
