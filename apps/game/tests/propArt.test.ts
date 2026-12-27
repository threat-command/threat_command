// The real art of the map props (docs/plans/map-props-art.md 0): the release's files per template, the part names and alpha test a glb gives after gltfpack, the
// geometry a loaded mesh hands the layer, the tint mask shader, the composite fallback to the stand-ins, and the prop layer's far level of detail.
import { Mesh, NullEngine, PBRMaterial, Scene, StandardMaterial, TransformNode, Vector3, VertexBuffer, VertexData } from '@babylonjs/core';
import type { ContentIndexV0 } from '@threat-command/packs';
import { flatGrid } from '@threat-command/client/map/placement';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@babylonjs/loaders/glTF/2.0';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pitchFor, viewInsets, zoomForHeight } from '../src/input/camera';
import { ArtPropProvider, CompositePropProvider, PROP_FAR_FROM, farFromOf, alphaNodesOfGlb, materialSetOfGlb, partFromMesh, partNameOf, propArtFiles, propArtFromDownloader, wreckTemplateOf } from '../src/render/propArt';
import { PropLayer, WALL_PAINTS, lookOf, type PropMeshProvider, type PropVariantPart } from '../src/render/propLayer';
import { wallWeight, PROP_TINT_GLSL, PROP_TINT_PLUGIN_NAME, PropTintPlugin, tintedAlbedoFactor, withPropTint } from '../src/render/propTint';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

/** A glb that is only its JSON chunk (what alphaNodesOfGlb reads). */
function glbJson(json: unknown): Uint8Array {
  const body = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (body.length % 4)) % 4;
  const out = new Uint8Array(20 + body.length + pad);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true); dv.setUint32(12, body.length + pad, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(body, 20); out.fill(0x20, 20 + body.length);
  return out;
}

describe('the release says which templates have art, and with which files', () => {
  const f = (h: string): { hash: string; size: number } => ({ hash: h.repeat(64).slice(0, 64), size: 1 });
  const index: ContentIndexV0 = {
    schema: 'gen.content-index/0', game: '2050', version: '1', engine: '0.1',
    packs: { 'u2050-props': { 'models/prop/Pine_0.glb': f('a'), 'models/prop/Pine_10.glb': f('b'), 'models/prop/Pine_2.glb': f('c'), 'models/prop/Pine_0_far.glb': f('d'), 'textures/x.ktx2': f('e'), 'models/bridge/Span_Segment_1.glb': f('1'), 'models/bridge/Span_Segment_0.glb': f('2'), 'models/bridge/Span_AbutmentFrom_0.glb': f('3') }, 'u2050-argent': { 'models/sabre_lod1.glb': f('9') } },
    groups: {
      'prop:Pine': { kind: 'unit', bytes: 4, files: ['u2050-props:models/prop/Pine_10.glb', 'u2050-props:models/prop/Pine_0.glb', 'u2050-props:models/prop/Pine_0_far.glb', 'u2050-props:models/prop/Pine_2.glb', 'u2050-props:textures/x.ktx2'] },
      'prop:bridge.Span': { kind: 'unit', bytes: 3, files: ['u2050-props:models/bridge/Span_Segment_1.glb', 'u2050-props:models/bridge/Span_Segment_0.glb', 'u2050-props:models/bridge/Span_AbutmentFrom_0.glb'] },
      'unit:u2050.Sabre': { kind: 'unit', bytes: 1, files: ['u2050-argent:models/sabre_lod1.glb'] },
    },
    units: { 'u2050.prop.Pine': { pack: 'u2050-props', group: 'prop:Pine', family: 'trees' }, 'u2050.bridge.Span': { pack: 'u2050-props', group: 'prop:bridge.Span', family: 'bridge' }, 'u2050.Sabre': { pack: 'u2050-argent', group: 'unit:u2050.Sabre' } },
  };

  it('a garrisonable variant (u2050.garrison.X) finds the files of its prop, and its wreck those of the prop\'s wreck', () => {
    const idx: ContentIndexV0 = {
      schema: 'gen.content-index/0', game: '2050', version: '1', engine: '0.1',
      packs: { 'u2050-props': { 'models/prop/PoliceStation_0.glb': f('a'), 'models/prop/PoliceStationWreck_0.glb': f('b') } },
      groups: { 'prop:PoliceStation': { kind: 'unit', bytes: 1, files: ['u2050-props:models/prop/PoliceStation_0.glb'] }, 'prop:PoliceStationWreck': { kind: 'unit', bytes: 1, files: ['u2050-props:models/prop/PoliceStationWreck_0.glb'] } },
      units: { 'u2050.prop.PoliceStation': { pack: 'u2050-props', group: 'prop:PoliceStation', family: 'village' }, 'u2050.prop.PoliceStationWreck': { pack: 'u2050-props', group: 'prop:PoliceStationWreck', family: 'village' } },
    } as unknown as ContentIndexV0;
    const asked: string[] = [];
    const source = propArtFromDownloader({ index: idx, ensureGroup: (g) => { asked.push(g); return Promise.resolve(); }, packSource: (p) => ({ pack: p }) as never });
    expect(source.files('u2050.garrison.PoliceStation')?.variants).toEqual(['models/prop/PoliceStation_0.glb']);
    expect(source.files('u2050.prop.PoliceStation')?.variants).toEqual(['models/prop/PoliceStation_0.glb']);
    expect(source.files(wreckTemplateOf('u2050.garrison.PoliceStation') as string)?.variants).toEqual(['models/prop/PoliceStationWreck_0.glb']);
    expect(source.files('u2050.garrison.Hospital')).toBeNull();
    void source.ensure('u2050.garrison.PoliceStation');
    expect(asked).toEqual(['prop:PoliceStation']);
  });

  it('says whether a prop is here already with the wreck it leaves, without fetching either', async () => {
    const f = (hash: string) => ({ hash, size: 1 });
    const idx = {
      schema: 'gen.content-index/0', game: '2050', version: '1', engine: '0.1',
      packs: { 'u2050-props': { 'models/prop/PoliceStation_0.glb': f('a'), 'models/prop/PoliceStationWreck_0.glb': f('b') } },
      groups: { 'prop:PoliceStation': { kind: 'unit', bytes: 1, files: ['u2050-props:models/prop/PoliceStation_0.glb'] }, 'prop:PoliceStationWreck': { kind: 'unit', bytes: 1, files: ['u2050-props:models/prop/PoliceStationWreck_0.glb'] } },
      units: { 'u2050.prop.PoliceStation': { pack: 'u2050-props', group: 'prop:PoliceStation', family: 'village' }, 'u2050.prop.PoliceStationWreck': { pack: 'u2050-props', group: 'prop:PoliceStationWreck', family: 'village' } },
    } as unknown as ContentIndexV0;
    const here = new Set(['prop:PoliceStation']);
    const asked: string[] = [];
    const source = propArtFromDownloader({
      index: idx, ensureGroup: (g) => { asked.push(g); return Promise.resolve(); }, packSource: (p) => ({ pack: p }) as never,
      plan: async (groups) => ({ files: groups.filter((g) => !here.has(g)).length }),
    });
    expect(await source.stored?.('u2050.prop.PoliceStation')).toBe(false); // its wreck is still to come
    here.add('prop:PoliceStationWreck');
    expect(await source.stored?.('u2050.prop.PoliceStation')).toBe(true);
    expect(asked).toEqual([]);
  });

  it('only entries with a family are props; variants sort by number (10 after 2), the far level of detail and the textures are apart', () => {
    const m = propArtFiles(index);
    expect([...m.keys()].sort()).toEqual(['u2050.bridge.Span', 'u2050.prop.Pine']);
    const pine = m.get('u2050.prop.Pine')!;
    expect(pine.variants).toEqual(['models/prop/Pine_0.glb', 'models/prop/Pine_2.glb', 'models/prop/Pine_10.glb']);
    expect(pine.far).toEqual(['models/prop/Pine_0_far.glb']);
    expect(pine.family).toBe('trees');
  });

  it('a bridge kit is its pieces, each list in variant order', () => {
    const span = propArtFiles(index).get('u2050.bridge.Span')!;
    expect(span.variants).toEqual([]);
    expect(span.pieces).toEqual({ Segment: ['models/bridge/Span_Segment_0.glb', 'models/bridge/Span_Segment_1.glb'], AbutmentFrom: ['models/bridge/Span_AbutmentFrom_0.glb'] });
  });

  it('a destroyed car shows CarWreck, a building its own wreck, an indestructible prop none', () => {
    expect(wreckTemplateOf('u2050.prop.CarSedan')).toBe('u2050.prop.CarWreck');
    expect(wreckTemplateOf('u2050.prop.CivHouse')).toBe('u2050.prop.CivHouseWreck');
    expect(wreckTemplateOf('u2050.prop.TreePine')).toBeNull();
  });
});

describe('a glb after gltfpack: the part names and their alpha test', () => {
  // gltfpack keeps the named node and hangs the mesh on an unnamed child carrying its dequantisation (the shipped TreePine_0.glb, 2026-10-25)
  const shipped = { nodes: [{ mesh: 0 }, { mesh: 1 }, { name: 'TRUNK', children: [0] }, { name: 'CARDS', children: [1] }], meshes: [{ primitives: [{ material: 0 }] }, { primitives: [{ material: 1 }] }], materials: [{ name: 'prop:trees' }, { name: 'prop:trees:cards', alphaMode: 'MASK' }] };

  it('the cards are alpha-tested through their unnamed child, the trunk is not', () => {
    const a = alphaNodesOfGlb(glbJson(shipped));
    expect(a.get('CARDS')).toBe(true);
    expect(a.get('TRUNK')).toBe(false);
  });

  it('a loaded mesh named after its unnamed node finds its part through its parent', () => {
    const a = alphaNodesOfGlb(glbJson(shipped));
    const cards = { name: 'CARDS', parent: null };
    expect(partNameOf({ name: 'node1', parent: cards }, a)).toBe('CARDS');
    expect(partNameOf({ name: 'TRUNK_primitive0', parent: null }, a)).toBe('TRUNK');
  });
});

describe('the geometry of a loaded mesh, as the layer takes it', () => {
  let engine: NullEngine; let scene: Scene;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); });
  afterEach(() => { scene.dispose(); engine.dispose(); });

  it('positions and normals go through the node transform (gltfpack quantises positions under a scale and offset); colours become RGBA', () => {
    const parent = new TransformNode('CARDS', scene);
    parent.position = new Vector3(10, 0, -5); parent.scaling = new Vector3(0.5, 0.5, 0.5);
    const mesh = new Mesh('node1', scene); mesh.parent = parent;
    const vd = new VertexData();
    vd.positions = [0, 0, 0, 2, 0, 0, 0, 2, 0]; vd.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1]; vd.indices = [0, 1, 2]; vd.uvs = [0, 0, 1, 0, 0, 1];
    vd.applyToMesh(mesh);
    mesh.setVerticesData(VertexBuffer.ColorKind, [1, 0.5, 1, 0, 0.8, 1, 1, 1, 1], false, 3);
    const out = partFromMesh(mesh)!;
    expect(Array.from(out.positions!)).toEqual([10, 0, -5, 11, 0, -5, 10, 1, -5]);
    expect(Array.from(out.normals!).map((n) => Math.round(n * 1000) / 1000)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
    expect(Array.from(out.colors!)).toEqual([1, 0.5, 1, 1, 0, 0.8, 1, 1, 1, 1, 1, 1]);
    expect(Array.from(out.indices!)).toEqual([0, 1, 2]);
  });
});

describe('the tint mask: vertex red weighs the instance tint, green shades', () => {
  it('a painted vertex takes the tint, glass and tyres keep their colour, the shade darkens either', () => {
    const r = (v: number[]): number[] => v.map((x) => Math.round(x * 1e6) / 1e6);
    expect(r(tintedAlbedoFactor(1, 1, [0.8, 0.2, 0.2]))).toEqual([0.8, 0.2, 0.2]);
    expect(r(tintedAlbedoFactor(0, 1, [0.8, 0.2, 0.2]))).toEqual([1, 1, 1]);
    expect(r(tintedAlbedoFactor(0.5, 0.5, [0.6, 1, 1]))).toEqual([0.4, 0.5, 0.5]);
    expect(r(tintedAlbedoFactor(1, 0.7, null))).toEqual([0.7, 0.7, 0.7]);   // a bridge piece: no instances, the shade only
  });

  it('the vertex shader replaces Babylon\'s colour product with that mix, only for meshes with vertex colours', () => {
    const code = PROP_TINT_GLSL.mainEnd;
    expect(code).toContain('mix(vec3(1.0), instanceColor.rgb, colorUpdated.r) * colorUpdated.g');
    expect(code).toContain('vec3(colorUpdated.g)');
    expect(code).toMatch(/#if defined\(GEN_PROP_TINT\) && defined\(VERTEXCOLOR\)/);
  });

  it('the plugin goes on a material once, turns its define on and injects the code at the end of the vertex shader', () => {
    const engine = new NullEngine(); const scene = new Scene(engine);
    const m = new PBRMaterial('prop:test', scene);
    withPropTint(m); withPropTint(m);
    const p = m.pluginManager!.getPlugin(PROP_TINT_PLUGIN_NAME) as PropTintPlugin;
    expect(p).toBeInstanceOf(PropTintPlugin);
    const defines: Record<string, unknown> = {};
    p.prepareDefines(defines);
    expect(defines['GEN_PROP_TINT']).toBe(true);
    expect(defines['GEN_PROP_WALL']).toBe(true);
    expect(p.getCustomCode('vertex')).toEqual({ CUSTOM_VERTEX_DEFINITIONS: PROP_TINT_GLSL.vertexDefinitions, CUSTOM_VERTEX_MAIN_END: PROP_TINT_GLSL.mainEnd });
    expect(p.getCustomCode('fragment')).toEqual({ CUSTOM_FRAGMENT_DEFINITIONS: PROP_TINT_GLSL.fragmentDefinitions, CUSTOM_FRAGMENT_UPDATE_ALBEDO: PROP_TINT_GLSL.fragmentAlbedo, CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: PROP_TINT_GLSL.fragmentEmissive });
    scene.dispose(); engine.dispose();
  });

  it('a season adds its own code to the plugin, one define each, and only on a map that has one: a summer material gets the code above', () => {
    const engine = new NullEngine(); const scene = new Scene(engine);
    for (const [season, on, off] of [['winter', 'GEN_PROP_SNOW', 'GEN_PROP_AUTUMN'], ['autumn', 'GEN_PROP_AUTUMN', 'GEN_PROP_SNOW']] as const) {
      const m = new PBRMaterial(`prop:${season}`, scene);
      withPropTint(m, season);
      const p = m.pluginManager!.getPlugin(PROP_TINT_PLUGIN_NAME) as PropTintPlugin;
      const defines: Record<string, unknown> = {};
      p.prepareDefines(defines);
      expect([defines[on], defines[off], defines['GEN_PROP_TINT']], season).toEqual([true, false, true]);
      const code = p.getCustomCode('fragment') ?? {};
      expect(code['CUSTOM_FRAGMENT_UPDATE_ALBEDO'], season).toContain(`defined(${on})`);
      expect(code['CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION'], season).toBeDefined();
      // the snow is matt: its injection point must be registered while the plugin is being made
      const points = (m.pluginManager as unknown as { _codeInjectionPoints: Record<string, Record<string, boolean>> })._codeInjectionPoints;
      expect(points['fragment']?.['CUSTOM_FRAGMENT_UPDATE_METALLICROUGHNESS'], season).toBe(true);
    }
    const plain = new PBRMaterial('prop:summer', scene);
    withPropTint(plain, 'summer');
    expect(JSON.stringify((plain.pluginManager!.getPlugin(PROP_TINT_PLUGIN_NAME) as PropTintPlugin).getCustomCode('fragment'))).not.toMatch(/SNOW|AUTUMN/);
    scene.dispose(); engine.dispose();
  });

  it('a StandardMaterial (the stand-ins) keeps the whole-part tint: no wall mode (the fragment code is offered but inert without the define)', () => {
    const engine = new NullEngine(); const scene = new Scene(engine);
    const m = new StandardMaterial('prop:std', scene);
    withPropTint(m);
    const p = m.pluginManager!.getPlugin(PROP_TINT_PLUGIN_NAME) as PropTintPlugin;
    const defines: Record<string, unknown> = {};
    p.prepareDefines(defines);
    expect(defines['GEN_PROP_WALL']).toBe(false);
    expect(Object.keys(p.getCustomCode('fragment') ?? {}).length).toBe(3);
    scene.dispose(); engine.dispose();
  });
});

describe('wall tint: painted siding takes the colour, brick, roofs and glass keep their own', () => {
  it('weighs a texel by brightness and lack of saturation', () => {
    const r = (v: number): number => Math.round(v * 100) / 100;
    expect(r(wallWeight([0.8, 0.78, 0.74]))).toBe(1);        // white siding
    expect(r(wallWeight([0.45, 0.12, 0.08]))).toBe(0);       // red brick
    expect(r(wallWeight([0.04, 0.04, 0.05]))).toBe(0);       // dark roof or window
    expect(r(wallWeight([0.2, 0.5, 0.2]))).toBe(0);          // a saturated green awning
    expect(wallWeight([0.5, 0.47, 0.42])).toBeGreaterThan(0.5); // shaded cream wall still paints
  });

  it('only near-vertical surfaces take the tint: a light grey roof (world normal up) keeps its colour, the same grey on a wall paints', () => {
    const grey: [number, number, number] = [0.7, 0.7, 0.7];
    expect(wallWeight(grey, 0)).toBe(1);        // wall
    expect(wallWeight(grey, -0.1)).toBe(1);     // the back of a wall
    expect(wallWeight(grey, 0.7)).toBe(0);      // a 45 degree roof pitch
    expect(wallWeight(grey, 0.9)).toBe(0);      // a shallow roof
    expect(wallWeight(grey, -0.9)).toBe(0);     // an eave soffit
  });

  it('the fragment shader uses the same thresholds as wallWeight', () => {
    expect(PROP_TINT_GLSL.fragmentAlbedo).toContain('smoothstep(0.260, 0.500, pLum)');
    expect(PROP_TINT_GLSL.fragmentAlbedo).toContain('smoothstep(0.180, 0.400, pSat)');
    expect(PROP_TINT_GLSL.fragmentAlbedo).toContain('smoothstep(0.300, 0.550, vPropUp)');   // the scene is Y-up: the map root turns the Z-up world; vPropUp is the world normal's |y| (the albedo block is a function with no normalW)
    expect(PROP_TINT_GLSL.fragmentAlbedo).toContain('mix(vec3(1.0), vPropTint, pW)');
    expect(PROP_TINT_GLSL.mainEnd).toContain('vPropTint = instanceColor.rgb;');
  });

  it('houses and shops draw from muted, varied wall colours; landmarks keep their own; barns lean red or grey', () => {
    const tints = (tpl: string): Set<string> => new Set(Array.from({ length: 300 }, (_, i) => lookOf(`u${i}`, tpl).tint.map((v) => v.toFixed(3)).join()));
    expect(tints('u2050.prop.CivHouse').size).toBeGreaterThanOrEqual(8);
    expect(tints('u2050.prop.CivShop').size).toBeGreaterThanOrEqual(6);
    for (const l of ['Church', 'GrainElevator', 'WaterTower', 'GasStation']) expect([...tints(`u2050.prop.${l}`)]).toEqual(['1.000,1.000,1.000']);
    for (const t of Array.from({ length: 300 }, (_, i) => lookOf(`b${i}`, 'u2050.prop.Barn').tint)) { expect(t[0] > t[1] * 1.5 || Math.max(...t) / Math.min(...t) < 1.15).toBe(true); }
    expect(lookOf('u7', 'u2050.prop.CivHouse').tint).toEqual(lookOf('u7', 'u2050.prop.CivHouse').tint);
    // realistic: no wall paint is saturated (the tan, the most colourful, is under 2.5x between channels in linear light), none is dark
    for (const t of WALL_PAINTS) { expect(Math.max(...t) / Math.min(...t)).toBeLessThan(2.5); expect(0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2]).toBeGreaterThan(0.7); }
    // about half the houses stay white or off-white
    const near = (t: readonly number[]): boolean => Math.max(...t) / Math.min(...t) < 1.2 && Math.min(...t) > 0.8;
    const share = Array.from({ length: 4000 }, (_, i) => lookOf(`h${i}`, 'u2050.prop.CivHouse').tint).filter(near).length / 4000;
    expect(share).toBeGreaterThan(0.42); expect(share).toBeLessThan(0.62);
  });

  it('paints cars in muted real-world colours, mostly white, silver and grey (solar.io, 2026-12-05)', () => {
    const tints = Array.from({ length: 2000 }, (_, i) => lookOf(`c${i}`, 'u2050.prop.CarSedan').tint);
    for (const t of tints) expect(Math.max(...t) / Math.max(0.01, Math.min(...t)), t.join()).toBeLessThan(2.8);
    const neutral = tints.filter((t) => Math.max(...t) - Math.min(...t) < 0.05).length / tints.length;
    expect(neutral).toBeGreaterThan(0.5);
  });
});

/** A provider with one quad per variant and a far level of detail, like the art: what the layer does with it is the point, not the shapes. */
class FakeArt implements PropMeshProvider {
  readonly built: string[] = [];
  constructor(private readonly scene: Scene, private readonly n = 1, private readonly far = true) {}
  private part(name: string): PropVariantPart[] {
    const vd = new VertexData();
    vd.positions = [0, 0, 0, 1, 0, 0, 0, 1, 0]; vd.normals = [0, 0, 1, 0, 0, 1, 0, 0, 1]; vd.indices = [0, 1, 2]; vd.colors = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
    return [{ vertexData: vd, material: new StandardMaterial(name, this.scene), tint: true, name }];
  }
  build(t: string, v: number): PropVariantPart[] { this.built.push(`${t}#${v}`); return this.part('near'); }
  buildFar(_t: string, _v: number): PropVariantPart[] | null { return this.far ? this.part('far') : null; }
  buildWreck(): PropVariantPart[] | null { return null; }
  variants(): number { return this.n; }
  farFrom(): number | null { return this.far ? PROP_FAR_FROM : null; }
  dispose(): void {}
}

describe('the prop layer with real art: far level of detail, the art\'s variant count, glTF winding', () => {
  let engine: NullEngine; let scene: Scene; let root: TransformNode;
  beforeEach(() => { engine = new NullEngine(); scene = new Scene(engine); root = new TransformNode('root', scene); });
  afterEach(() => { scene.dispose(); engine.dispose(); });
  const grid = flatGrid(400, 400, 30, 40);
  const pines = (n: number, x0: number): { template: string; x: number; y: number; angle: number; uid: string }[] =>
    Array.from({ length: n }, (_, i) => ({ template: 'u2050.prop.TreePine', x: x0 + i * 20, y: 100, angle: 0, uid: `p${x0}-${i}` }));

  it('trees past 400 units from the camera\'s ground point draw their far level of detail, nearer ones the full tree', () => {
    const layer = new PropLayer(scene, root, new FakeArt(scene));
    layer.build([...pines(5, 100), ...pines(5, 1000)], grid);   // five at x 100..180, five at x 1000..1080
    layer.cull(100, 100, 3000);
    expect(layer.snapshot.visibleInstances).toBe(10);
    expect(layer.snapshot.farInstances).toBe(5);
    const count = (tag: string): number => layer.meshes.filter((m) => m.name.includes(tag) && m.isEnabled()).reduce((n, m) => n + m.thinInstanceCount, 0);
    expect(count('#0far')).toBe(5);
    expect(count('#0.near')).toBe(5);
    layer.cull(1040, 100, 3000);   // the camera moved to the far group: they swap
    expect(count('#0far')).toBe(5);
    expect(layer.meshes.filter((m) => m.name.includes('#0.near') && m.isEnabled())[0]?.thinInstanceCount).toBe(5);
    layer.dispose();
  });

  it('a template without a far level of detail draws in full at any distance', () => {
    const layer = new PropLayer(scene, root, new FakeArt(scene, 1, false));
    layer.build([...pines(5, 100), ...pines(5, 1500)], grid);
    layer.cull(100, 100, 3000);
    expect(layer.snapshot.farInstances).toBe(0);
    expect(layer.snapshot.visibleInstances).toBe(10);
    layer.dispose();
  });

  it('art with one variant makes one mesh set however many variants the catalogue lists (no duplicate meshes of the same art)', () => {
    const art = new FakeArt(scene, 1);
    const layer = new PropLayer(scene, root, art);
    layer.build(pines(30, 100), grid);
    expect(new Set(art.built)).toEqual(new Set(['u2050.prop.TreePine#0']));
    expect(lookOf('x', 'u2050.prop.TreePine', 1).variant).toBe(0);
    expect(new Set(Array.from({ length: 40 }, (_, i) => lookOf(`u${i}`, 'u2050.prop.TreePine').variant)).size).toBe(3);   // the stand-ins keep the catalogue's three
    layer.dispose();
  });

  it('the meshes keep glTF\'s counter-clockwise front faces, as the loader marks its own in this right-handed scene', () => {
    scene.useRightHandedSystem = true;   // the game's scene (render/scene.ts): a new mesh's default there is clockwise, which drew the art inside out
    const layer = new PropLayer(scene, root, new FakeArt(scene));
    layer.build(pines(1, 100), grid);
    for (const m of layer.meshes) expect(m.sideOrientation).toBe(1);   // Material.CounterClockWiseSideOrientation
    layer.dispose();
  });
});

/** A real glb: one triangle under a node named `node`, its material named `material` (no textures), as props_pack.py writes them. */
function triangleGlb(node: string, material: string): Uint8Array {
  const bin = new Uint8Array(36 + 8);
  new Float32Array(bin.buffer, 0, 9).set([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  new Uint16Array(bin.buffer, 36, 3).set([0, 1, 2]);
  const json = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: node, mesh: 0 }],
    meshes: [{ name: node, primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ name: material, pbrMetallicRoughness: { metallicFactor: 0 } }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }], buffers: [{ byteLength: bin.length }],
  };
  let js = new TextEncoder().encode(JSON.stringify(json));
  const jpad = (4 - (js.length % 4)) % 4;
  const out = new Uint8Array(12 + 8 + js.length + jpad + 8 + bin.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, js.length + jpad, true); dv.setUint32(16, 0x4e4f534a, true); out.set(js, 20); out.fill(0x20, 20 + js.length, 20 + js.length + jpad);
  const at = 20 + js.length + jpad;
  dv.setUint32(at, bin.length, true); dv.setUint32(at + 4, 0x004e4942, true); out.set(bin, at + 8);
  js = new Uint8Array(0);
  return out;
}

describe('a family on more than one texture page (the village): each glb uses its own page\'s material set', () => {
  it('reads the page from the material name: prop:<family> is the first page, prop:<family>#<n> another, the cards share their page', () => {
    expect(materialSetOfGlb(glbJson({ materials: [{ name: 'prop:village' }, { name: 'prop:village:cards' }] }))).toBe('village');
    expect(materialSetOfGlb(glbJson({ materials: [{ name: 'prop:village#2' }, { name: 'prop:village#2:cards' }] }))).toBe('village#2');
    expect(materialSetOfGlb(glbJson({ materials: [{ name: 'Material.001' }] }))).toBeNull();
  });

  it('two variants of one template on different pages draw with different materials; each page loads once', async () => {
    const engine = new NullEngine(); const scene = new Scene(engine);
    const files: Record<string, Uint8Array> = {
      'models/prop/CivHouse_0.glb': triangleGlb('BODY', 'prop:village'),
      'models/prop/CivHouse_1.glb': triangleGlb('BODY', 'prop:village#1'),
      'models/prop/CivHouse_2.glb': triangleGlb('BODY', 'prop:village#1'),
    };
    const pack = { read: async (p: string) => { const b = files[p]; if (b === undefined) throw new Error(p); return b; }, has: async (p: string) => files[p] !== undefined };
    const source = { files: (t: string) => (t === 'u2050.prop.CivHouse' ? { family: 'village', variants: Object.keys(files), far: [], pieces: {} } : null), ensure: async () => {}, pack: () => pack };
    const art = new ArtPropProvider(scene, source);
    await art.prepare(['u2050.prop.CivHouse']);
    expect(art.stats.failed).toEqual([]);
    expect(art.has('u2050.prop.CivHouse')).toBe(true);
    const mat = (v: number): string => art.build('u2050.prop.CivHouse', v)[0]!.material.name;
    expect([mat(0), mat(1), mat(2)]).toEqual(['prop:village', 'prop:village#1', 'prop:village#1']);
    expect(art.stats.families).toBe(2);
    art.dispose(); scene.dispose(); engine.dispose();
  });
});

describe('where each class switches to its far level of detail (map-props-art.md 1)', () => {
  it('a building draws its full model up to the camera height of EA\'s widest view (310), and its far model takes the top of the 2050 camera\'s widest view (500 high)', () => {
    const maxHeight2050 = (JSON.parse(readFileSync(join(ROOT, 'content/games/2050.json'), 'utf8')) as { camera: { maxHeight: number } }).camera.maxHeight;
    expect(maxHeight2050).toBe(500);
    // the top corners are the farthest ground in view, and the prop layer draws to 1.05 times that (shadows.ts footprintRadius); EA's 50 degrees across, whatever the screen
    const reach = (height: number, aspect: number): number => {
      const zoom = zoomForHeight(height);
      const i = viewInsets(zoom, pitchFor(zoom), 0, 2 * Math.atan(Math.tan((50 * Math.PI) / 360) / aspect), aspect);
      return Math.hypot(Math.max(i.left, i.right), i.up) * 1.05;
    };
    const buildings = ['u2050.prop.CivHouse', 'u2050.prop.CivBlock', 'u2050.prop.TownHouse', 'u2050.prop.SuburbRanch', 'u2050.prop.RowShop', 'u2050.prop.Farmhouse', 'u2050.prop.Barn'];
    // the wide screens: a 16:10 laptop, 16:9, solar.io's 2274 x 1299 window, 21:9 (a 4:3 screen sees further up and starts the far band lower)
    for (const aspect of [16 / 10, 16 / 9, 2274 / 1299, 21 / 9]) {
      for (const t of buildings) expect(farFromOf(t), `${t} at 310 high, ${aspect.toFixed(2)}`).toBeGreaterThan(reach(310, aspect));
      expect(reach(maxHeight2050, aspect), `the 2050 widest view at ${aspect.toFixed(2)} reaches the far band`).toBeGreaterThan(farFromOf('u2050.prop.TownHouse'));
    }
    expect(farFromOf('u2050.prop.TreeOak')).toBe(PROP_FAR_FROM);
  });

  it('the art provider hands the layer its class distance: 600 for a house, 400 for a tree', async () => {
    const engine = new NullEngine(); const scene = new Scene(engine);
    const files: Record<string, Uint8Array> = {
      'models/prop/TownHouse_0.glb': triangleGlb('BODY', 'prop:village'), 'models/prop/TownHouse_0_far.glb': triangleGlb('BODY', 'prop:village#2'),
      'models/prop/TreeOak_0.glb': triangleGlb('TRUNK', 'prop:trees'), 'models/prop/TreeOak_0_far.glb': triangleGlb('TRUNK', 'prop:trees'),
    };
    const pack = { read: async (p: string) => { const b = files[p]; if (b === undefined) throw new Error(p); return b; }, has: async (p: string) => files[p] !== undefined };
    const of = (name: string, family: string) => ({ family, variants: [`models/prop/${name}_0.glb`], far: [`models/prop/${name}_0_far.glb`], pieces: {} });
    const source = { files: (t: string) => (t === 'u2050.prop.TownHouse' ? of('TownHouse', 'village') : t === 'u2050.prop.TreeOak' ? of('TreeOak', 'trees') : null), ensure: async () => {}, pack: () => pack };
    const art = new ArtPropProvider(scene, source);
    await art.prepare(['u2050.prop.TownHouse', 'u2050.prop.TreeOak']);
    expect(art.stats.failed).toEqual([]);
    expect(art.farFrom('u2050.prop.TownHouse')).toBe(600);
    expect(art.farFrom('u2050.prop.TreeOak')).toBe(400);
    expect(art.buildFar('u2050.prop.TownHouse', 0)?.[0]?.material.name).toBe('prop:village#2');   // the shared far sheet's page, not the near model's
    art.dispose(); scene.dispose(); engine.dispose();
  });
});

describe('the composite provider: art where the release has it, stand-ins elsewhere', () => {
  it('asks the art only for templates it has, and falls back to the stand-in for the rest and for a missing wreck', () => {
    const calls: string[] = [];
    const part = (n: string): PropVariantPart[] => { calls.push(n); return []; };
    const art = { has: (t: string) => t === 'u2050.prop.CivHouse', build: () => part('art'), buildWreck: (t: string) => (t === 'u2050.prop.CivHouse' ? part('art-wreck') : null), buildFar: () => part('art-far'), variants: () => 1, farFrom: () => 400, dispose: () => {} } as unknown as ArtPropProvider;
    const stand: PropMeshProvider = { build: () => part('stand'), buildWreck: () => part('stand-wreck'), dispose: () => {} };
    const c = new CompositePropProvider(art, stand);
    const scene = {} as Scene;
    c.build('u2050.prop.CivHouse', 0, scene); c.build('u2050.prop.TreeOak', 0, scene);
    c.buildWreck('u2050.prop.CivHouse', scene); c.buildWreck('u2050.prop.CarSedan', scene);
    expect(calls).toEqual(['art', 'stand', 'art-wreck', 'stand-wreck']);
    expect(c.buildFar('u2050.prop.TreeOak', 0)).toBeNull();
    expect(c.variants('u2050.prop.TreeOak')).toBeNull();
    expect(c.variants('u2050.prop.CivHouse')).toBe(1);
  });
});
