import { mat4Invert, mat4Multiply, mat4TransformPoint } from '@threat-command/formats';
import { SHADER_ADD, SHADER_ALPHATEST, SHADER_BLEND, SHADER_OPAQUE, boxChunk, hierarchyChunk, hlodChunk, meshChunk, w3dFile } from '@threat-command/formats/testing';
import type { MeshSpec } from '@threat-command/formats/testing';
import { describe, expect, it } from 'vitest';
import { OPTS, RIGID, S, SKIN, convert, singleMeshFile, skinnedModelFile, testHierarchy } from './fixtures';
import { hasNode, loadGlb, nodeIndex, pathOf, readAccessor, worldMatrices } from './glbTools';
import type { Json } from './glbTools';
import { FLIP_V } from '../../src/convert/materials';

function model(bytes: Uint8Array, fileName?: string) {
  const { out, file } = convert(bytes, fileName);
  expect(out.models).toHaveLength(1);
  return { m: out.models[0]!, out, file };
}

/** Model-space coordinates then the glb root: Z-up -> Y-up is (x, y, z) -> (x, z, -y). */
const yUp = (p: readonly number[]) => [p[0]!, p[2]!, -p[1]!];

function g_extrasHidden(glb: Uint8Array): boolean {
  const g = loadGlb(glb);
  return g.json.nodes[nodeIndex(g, 'TESTMODEL.RIGID')].extras.gen.hiddenByDefault;
}

function approx(actual: readonly number[], expected: readonly number[], digits = 5) {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((v, i) => expect(actual[i]).toBeCloseTo(v, digits));
}

describe('convertW3dFile: model structure', () => {
  const { m } = model(skinnedModelFile());
  const g = loadGlb(m.glb);

  it('builds exactly the section 5.5 node tree: root, pivots, one |meshes group, skins under the root', () => {
    expect(m.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    const names = (g.json.nodes as Json[]).map((n) => n.name).sort();
    expect(names).toEqual(['ARM', 'HAND', 'HAND|meshes', 'ROOTTRANSFORM', 'TESTMODEL.RIGID', 'TESTMODEL.SKIN', 'testmodel']);
    expect(pathOf(g, nodeIndex(g, 'TESTMODEL.RIGID'))).toEqual(['testmodel', 'ROOTTRANSFORM', 'ARM', 'HAND', 'HAND|meshes', 'TESTMODEL.RIGID']);
    expect(pathOf(g, nodeIndex(g, 'TESTMODEL.SKIN'))).toEqual(['testmodel', 'TESTMODEL.SKIN']);
    expect(g.json.scenes).toEqual([{ name: 'testmodel', nodes: [0] }]);
    // the Z-up -> Y-up root rotation: -90 degrees about X
    const root = g.json.nodes[0];
    expect(root.name).toBe('testmodel');
    approx(root.rotation, [-S, 0, 0, S], 6);
  });

  it('puts the |meshes group only on the pivot that carries a rigid sub-object', () => {
    const groups = (g.json.nodes as Json[]).filter((n) => String(n.name).endsWith('|meshes'));
    expect(groups.map((n) => n.name)).toEqual(['HAND|meshes']);
    expect(hasNode(g, 'ARM|meshes')).toBe(false);
    expect(hasNode(g, 'ROOTTRANSFORM|meshes')).toBe(false);
  });

  it('writes pivot rest transforms from the hierarchy', () => {
    const arm = g.json.nodes[nodeIndex(g, 'ARM')];
    expect(arm.translation).toEqual([1, 0, 0]);
    approx(arm.rotation, [0, 0, S, S], 6);
    const hand = g.json.nodes[nodeIndex(g, 'HAND')];
    expect(hand.translation).toEqual([0, 2, 0]);
    approx(hand.rotation, [S, 0, 0, S], 6);
    expect(g.json.nodes[nodeIndex(g, 'ROOTTRANSFORM')].translation).toBeUndefined();
  });

  it('creates a skin over all 3 pivots with the inverse bind matrices and the root pivot as skeleton', () => {
    expect(g.json.skins).toHaveLength(1);
    const skin = g.json.skins[0];
    expect(skin.joints).toEqual([nodeIndex(g, 'ROOTTRANSFORM'), nodeIndex(g, 'ARM'), nodeIndex(g, 'HAND')]);
    expect(skin.joints).toHaveLength(3);
    expect(skin.skeleton).toBe(nodeIndex(g, 'ROOTTRANSFORM'));
    const ibm = g.json.accessors[skin.inverseBindMatrices];
    expect(ibm).toMatchObject({ type: 'MAT4', componentType: 5126, count: 3 });
    expect(g.json.nodes[nodeIndex(g, 'TESTMODEL.SKIN')].skin).toBe(0);
    expect(g.json.nodes[nodeIndex(g, 'TESTMODEL.RIGID')].skin).toBeUndefined();
  });

  it('skinned vertices land on bindWorld[bone] * v_local: the glb bind pose evaluated in-test', () => {
    // Hand derivation. ARM = T(1,0,0) Rz90: p -> (-p.y + 1, p.x, p.z).  HAND = T(0,2,0) Rx90 under ARM, so
    // bone 2: p -> (p.z - 1, p.x, p.y).  Skin vertices: v0 bone1 (1,0,0) -> (1,1,0); v1 bone2 (0,1,0) ->
    // (-1,0,1); v2 bone2 (0,0,1) -> (0,0,0).  Then the glb root maps (x,y,z) -> (x, z, -y).
    const expectedModel = [[1, 1, 0], [-1, 0, 1], [0, 0, 0]];
    const world = worldMatrices(g);
    const meshNode = nodeIndex(g, 'TESTMODEL.SKIN');
    const skin = g.json.skins[0];
    const ibm = readAccessor(g, skin.inverseBindMatrices);
    const prim = g.json.meshes[g.json.nodes[meshNode].mesh].primitives[0];
    const pos = readAccessor(g, prim.attributes.POSITION);
    const joints = readAccessor(g, prim.attributes.JOINTS_0);
    const weights = readAccessor(g, prim.attributes.WEIGHTS_0);
    const bones = [1, 2, 2];
    const meshInv = mat4Invert(world[meshNode]!);
    for (let v = 0; v < 3; v++) {
      expect(joints[v * 4]).toBe(bones[v]);
      expect(weights.slice(v * 4, v * 4 + 4)).toEqual([1, 0, 0, 0]);
      const j = skin.joints[joints[v * 4]!];
      const jointMatrix = mat4Multiply(mat4Multiply(meshInv, world[j]!), Float64Array.from(ibm.slice(joints[v * 4]! * 16, joints[v * 4]! * 16 + 16)));
      const skinned = mat4TransformPoint(mat4Multiply(world[meshNode]!, jointMatrix), [pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!]);
      approx(skinned, yUp(expectedModel[v]!), 5);
      // the stored POSITION is already in model space (bone-space input transformed by the bind pose)
      approx(pos.slice(v * 3, v * 3 + 3), expectedModel[v]!, 5);
    }
  });

  it('places rigid vertices (stored in bone space) under the group so their world position is bindWorld * v', () => {
    // bone 2: p -> (p.z - 1, p.x, p.y): (1,0,0)->(-1,1,0), (0,1,0)->(-1,0,1), (0,0,1)->(0,0,0)
    const world = worldMatrices(g);
    const node = nodeIndex(g, 'TESTMODEL.RIGID');
    const pos = readAccessor(g, g.json.meshes[g.json.nodes[node].mesh].primitives[0].attributes.POSITION);
    // stored untouched (bone space)
    expect(pos).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const expected = [[-1, 1, 0], [-1, 0, 1], [0, 0, 0]];
    for (let v = 0; v < 3; v++) approx(mat4TransformPoint(world[node]!, pos.slice(v * 3, v * 3 + 3) as [number, number, number]), yUp(expected[v]!), 5);
  });

  it('reports the box as kind box, writes no node for it, and fills ModelInfo exactly', () => {
    expect(hasNode(g, 'TESTMODEL.PICKBOX')).toBe(false);
    expect(m.info).toEqual({
      key: 'testmodel',
      asset: 'models/testmodel.glb',
      hierarchy: 'testmodel_skl',
      bones: [
        { name: 'ROOTTRANSFORM', node: 'ROOTTRANSFORM', parent: -1 },
        { name: 'ARM', node: 'ARM', parent: 0 },
        { name: 'HAND', node: 'HAND', parent: 1 },
      ],
      subObjects: [
        { name: 'RIGID', fullName: 'TESTMODEL.RIGID', node: 'TESTMODEL.RIGID', bone: 2, kind: 'mesh', hiddenByDefault: false },
        { name: 'SKIN', fullName: 'TESTMODEL.SKIN', node: 'TESTMODEL.SKIN', bone: 0, kind: 'skin', hiddenByDefault: false },
        { name: 'PICKBOX', fullName: 'TESTMODEL.PICKBOX', node: 'TESTMODEL.PICKBOX', bone: 1, kind: 'box', hiddenByDefault: true },
      ],
    });
  });

  it('carries extras.gen on mesh nodes and lists the textures it uses', () => {
    expect(g.json.nodes[nodeIndex(g, 'TESTMODEL.RIGID')].extras).toEqual({ gen: { subObject: 'RIGID', bone: 2, hiddenByDefault: false } });
    expect(g.json.nodes[nodeIndex(g, 'TESTMODEL.SKIN')].extras).toEqual({ gen: { subObject: 'SKIN', bone: 0, hiddenByDefault: false } });
    expect(m.textureNames).toEqual(['TESTMODEL.TGA']);
    expect(g.json.images).toEqual([{ uri: '../textures/testmodel.png', mimeType: 'image/png' }]);
  });

  it('is deterministic: converting the same bytes twice gives identical glb bytes', () => {
    const a = convert(skinnedModelFile()).out.models[0]!.glb;
    const b = convert(skinnedModelFile()).out.models[0]!.glb;
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(a.length).toBeGreaterThan(500);
  });
});

describe('convertW3dFile: sub-object selection and hierarchy handling', () => {
  it('converts the TOP LOD, which is the last LOD array', () => {
    const lowOnly: MeshSpec = { ...RIGID, name: 'LOW' };
    const bytes = w3dFile(
      testHierarchy(),
      meshChunk(lowOnly),
      meshChunk({ ...RIGID, name: 'HIGH' }),
      hlodChunk({
        name: 'TESTMODEL',
        hierarchyName: 'TESTMODEL_SKL',
        lods: [{ subObjects: [{ boneIndex: 2, name: 'TESTMODEL.LOW' }] }, { subObjects: [{ boneIndex: 2, name: 'TESTMODEL.HIGH' }] }],
      }),
    );
    const { m } = model(bytes);
    expect(m.info.subObjects.map((s) => s.name)).toEqual(['HIGH']);
    expect(hasNode(loadGlb(m.glb), 'TESTMODEL.LOW')).toBe(false);
  });

  it('fails a model whose hierarchy is missing and whose sub-objects use other bones', () => {
    const bytes = w3dFile(meshChunk(RIGID), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'NOWHERE_SKL', lods: [{ subObjects: [{ boneIndex: 2, name: 'TESTMODEL.RIGID' }] }] }));
    const { m } = model(bytes);
    expect(m.glb).toHaveLength(0);
    expect(m.diagnostics.map((d) => [d.severity, d.code])).toEqual([['error', 'missing-hierarchy']]);
  });

  it('converts rigidly under the root, with a warning, when the hierarchy is missing but every sub-object is on bone 0', () => {
    const bytes = w3dFile(meshChunk(RIGID), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'NOWHERE_SKL', lods: [{ subObjects: [{ boneIndex: 0, name: 'TESTMODEL.RIGID' }] }] }));
    const { m } = model(bytes);
    expect(m.glb.length).toBeGreaterThan(0);
    expect(m.diagnostics.map((d) => [d.severity, d.code])).toEqual([['warning', 'missing-hierarchy']]);
    const g = loadGlb(m.glb);
    expect(pathOf(g, nodeIndex(g, 'TESTMODEL.RIGID'))).toEqual(['testmodel', 'TESTMODEL.RIGID']);
    expect(m.info.hierarchy).toBeNull();
    expect(m.info.bones).toEqual([{ name: 'testmodel', node: 'testmodel', parent: -1 }]);
  });

  it('resolves an external hierarchy through the lookup', () => {
    const external = convert(testHierarchy()).file.hierarchies[0]!;
    const bytes = w3dFile(meshChunk(RIGID), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 2, name: 'TESTMODEL.RIGID' }] }] }));
    const { out } = convert(bytes, 'testmodel.w3d', (n) => (n.toLowerCase() === 'testmodel_skl' ? external : undefined));
    expect(out.models[0]!.diagnostics).toEqual([]);
    expect(out.models[0]!.info.bones).toHaveLength(3);
  });

  it('turns every mesh into a root-level rigid node, with a warning, when the file has no HLOD', () => {
    const { m } = model(w3dFile(meshChunk(RIGID), meshChunk({ ...RIGID, name: 'SECOND' })), 'Loose.w3d');
    expect(m.info.key).toBe('loose');
    expect(m.diagnostics.map((d) => [d.severity, d.code])).toEqual([['warning', 'no-hlod']]);
    const g = loadGlb(m.glb);
    expect(pathOf(g, nodeIndex(g, 'TESTMODEL.RIGID'))).toEqual(['loose', 'TESTMODEL.RIGID']);
    expect(pathOf(g, nodeIndex(g, 'TESTMODEL.SECOND'))).toEqual(['loose', 'TESTMODEL.SECOND']);
    expect(m.info.subObjects.map((s) => s.kind)).toEqual(['mesh', 'mesh']);
  });

  it('keys the model by the file stem, not by the 16-character HLOD name', () => {
    const bytes = w3dFile(hierarchyChunk({ name: 'LONGNAME_SKL', pivots: [{ name: 'ROOTTRANSFORM', parent: -1 }] }), meshChunk({ ...RIGID, container: 'LONGNAMEXXXXXXXX' }), hlodChunk({ name: 'LONGNAMEXXXXXXXX', hierarchyName: 'LONGNAME_SKL', lods: [{ subObjects: [{ boneIndex: 0, name: 'LONGNAMEXXXXXXXX.RIGID' }] }] }));
    const { m } = model(bytes, 'Art/W3D/LongNameXXXXXXXXXXX.W3D');
    expect(m.info.key).toBe('longnamexxxxxxxxxxx');
    expect(m.info.asset).toBe('models/longnamexxxxxxxxxxx.glb');
  });

  it('warns about a sub-object that is neither mesh nor box and carries on', () => {
    const bytes = w3dFile(testHierarchy(), meshChunk(RIGID), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 2, name: 'TESTMODEL.RIGID' }, { boneIndex: 2, name: 'TESTMODEL.GHOST' }] }] }));
    const { m } = model(bytes);
    expect(m.diagnostics.map((d) => d.code)).toEqual(['missing-subobject-mesh']);
    expect(m.info.subObjects.map((s) => s.name)).toEqual(['RIGID']);
  });

  it('matches sub-object names case-insensitively and flags hidden meshes', () => {
    const bytes = w3dFile(testHierarchy(), meshChunk({ ...RIGID, attributes: 0x1000 }), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 2, name: 'testmodel.rigid' }] }] }));
    const { m } = model(bytes);
    expect(m.info.subObjects[0]).toMatchObject({ fullName: 'testmodel.rigid', hiddenByDefault: true, kind: 'mesh' });
    // the glTF node is named after the mesh itself, the sub-object keeps the HLOD's spelling
    expect(m.info.subObjects[0]!.node).toBe('TESTMODEL.RIGID');
    expect(hasNode(loadGlb(m.glb), 'TESTMODEL.RIGID')).toBe(true);
    expect(g_extrasHidden(m.glb)).toBe(true);
  });

  it('rejects a sub-object whose bone is outside the hierarchy', () => {
    const bytes = w3dFile(testHierarchy(), meshChunk(RIGID), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 9, name: 'TESTMODEL.RIGID' }] }] }));
    const { m } = model(bytes);
    expect(m.diagnostics.map((d) => d.code)).toContain('bone-out-of-range');
    expect(m.info.subObjects).toHaveLength(0);
  });

  it('gives duplicate pivot names a #<index> suffix, first occurrence unchanged', () => {
    const h = hierarchyChunk({
      name: 'TESTMODEL_SKL',
      pivots: [{ name: 'ROOTTRANSFORM', parent: -1 }, { name: 'BONE', parent: 0 }, { name: 'BONE', parent: 0 }],
    });
    const { m } = model(singleMeshFile(RIGID, 2, h));
    const g = loadGlb(m.glb);
    expect(m.info.bones.map((b) => b.node)).toEqual(['ROOTTRANSFORM', 'BONE', 'BONE#2']);
    expect(hasNode(g, 'BONE#2')).toBe(true);
    expect(hasNode(g, 'BONE#2|meshes')).toBe(true);
  });
});

describe('convertW3dFile: geometry and materials', () => {
  const triangle = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], triangles: [0, 1, 2] };

  it('maps shaders to glTF materials exactly: opaque, MASK with the 0x60 cutoff, BLEND, additive BLEND', () => {
    const mesh: MeshSpec = {
      name: 'MATS',
      container: 'TESTMODEL',
      ...triangle,
      triangles: [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2],
      shaders: [SHADER_OPAQUE, SHADER_ALPHATEST, SHADER_BLEND, SHADER_ADD],
      vertexMaterials: [{ name: 'vm', diffuse: [255, 128, 0], emissive: [0, 51, 0], opacity: 0.5 }],
      textures: [{ name: 'Art\\Textures\\MyTex.tga' }],
      passes: [{ vertexMaterialIds: [0], shaderIds: [0, 1, 2, 3], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }],
    };
    const { m } = model(singleMeshFile(mesh));
    const g = loadGlb(m.glb);
    const prims = g.json.meshes[0].primitives as Json[];
    expect(prims).toHaveLength(4);
    expect(prims.map((p) => p.material)).toEqual([0, 1, 2, 3]);
    const mats = g.json.materials as Json[];
    const base = (x: Json) => {
      expect(x.pbrMetallicRoughness.metallicFactor).toBe(0);
      expect(x.pbrMetallicRoughness.roughnessFactor).toBe(1);
      expect(x.pbrMetallicRoughness.baseColorTexture).toEqual({ index: 0 });
      approx(x.pbrMetallicRoughness.baseColorFactor, [1, 128 / 255, 0, 0.5], 6);
      approx(x.emissiveFactor, [0, 0.2, 0], 6);
    };
    mats.forEach(base);
    expect(mats[0].alphaMode).toBeUndefined();
    expect(mats[0].extras).toBeUndefined();
    expect(mats[1].alphaMode).toBe('MASK');
    expect(mats[1].alphaCutoff).toBeCloseTo(0x60 / 255, 7); // 0.3765: the engine's alpha-test reference 0x60
    expect(mats[2]).toMatchObject({ alphaMode: 'BLEND', extras: { gen: { depthWrite: false } } });
    expect(mats[3]).toMatchObject({ alphaMode: 'BLEND', extras: { gen: { blend: 'add', depthWrite: false } } });
    expect(mats[3].alphaCutoff).toBeUndefined();
    expect(m.textureNames).toEqual(['Art\\Textures\\MyTex.tga']);
    expect(g.json.images).toEqual([{ uri: '../textures/mytex.png', mimeType: 'image/png' }]);
    // the source shader numbers never leak into the glTF
    expect(JSON.stringify(g.json)).not.toMatch(/srcBlend|destBlend|alphaTest\b/);
  });

  it('clamps a vertex-material opacity above 1 (stock data has 1.0958) to the glTF range, with an info diagnostic', () => {
    const mesh: MeshSpec = { ...RIGID, name: 'GLOW', vertexMaterials: [{ name: 'vm', opacity: 1.0958333, diffuse: [255, 255, 255] }] };
    const { m } = model(singleMeshFile(mesh));
    expect(loadGlb(m.glb).json.materials[0].pbrMetallicRoughness.baseColorFactor).toEqual([1, 1, 1, 1]);
    expect(m.diagnostics.map((d) => [d.severity, d.code])).toEqual([['info', 'opacity-clamped']]);
    const negative = model(singleMeshFile({ ...RIGID, name: 'NEG', vertexMaterials: [{ name: 'vm', opacity: -0.5 }] }));
    expect(loadGlb(negative.m.glb).json.materials[0].pbrMetallicRoughness.baseColorFactor[3]).toBe(0);
  });

  it('maps multiply and screen blends, unlit decals, two-sided meshes and the colour hints', () => {
    const mk = (shader: Partial<typeof SHADER_OPAQUE>, extra: Partial<MeshSpec> = {}, texture = 'plain.tga'): Json => {
      const mesh: MeshSpec = {
        name: 'M',
        container: 'TESTMODEL',
        ...triangle,
        shaders: [{ ...SHADER_OPAQUE, ...shader }],
        vertexMaterials: [{ name: 'vm' }],
        textures: [{ name: texture }],
        passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }],
        ...extra,
      };
      const { m } = model(singleMeshFile(mesh));
      return loadGlb(m.glb).json;
    };
    expect(mk({ srcBlend: 0, destBlend: 2 }).materials[0]).toMatchObject({ alphaMode: 'BLEND', extras: { gen: { blend: 'multiply' } } });
    expect(mk({ srcBlend: 1, destBlend: 3 }).materials[0]).toMatchObject({ alphaMode: 'BLEND', extras: { gen: { blend: 'screen' } } });
    const unlit = mk({ priGradient: 0 });
    expect(unlit.materials[0].extensions).toEqual({ KHR_materials_unlit: {} });
    expect(unlit.extensionsUsed).toEqual(['KHR_materials_unlit']);
    expect(mk({}, { attributes: 0x2000 }).materials[0].doubleSided).toBe(true);
    expect(mk({}).materials[0].doubleSided).toBeUndefined();
    expect(mk({}, { name: 'HOUSECOLOR02' }).materials[0].extras).toEqual({ gen: { teamColor: 'mesh' } });
    expect(mk({}, {}, 'ZHCA_Ranger.tga').materials[0].extras).toEqual({ gen: { teamColor: 'texture' } });
    expect(mk({}, {}, 'zhca_ranger.TGA').materials[0].extras).toEqual({ gen: { teamColor: 'texture' } });
  });

  it('reads UPerSec/VPerSec of a linear-offset stage-0 mapping into extras.gen.uvScroll, in glTF texcoord space', () => {
    const mesh: MeshSpec = {
      name: 'TREADS',
      container: 'TESTMODEL',
      ...triangle,
      shaders: [SHADER_OPAQUE],
      vertexMaterials: [{ name: 'vm', attributes: 0x40000, mapperArgs0: 'UPerSec=0.5\r\nVPerSec=0.25' }],
      textures: [{ name: 't.tga' }],
      passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }],
    };
    const g = loadGlb(model(singleMeshFile(mesh)).m.glb);
    // V is flipped to glTF space, so a +V scroll in the file is a -V scroll in the glb
    expect(g.json.materials[0].extras.gen.uvScroll).toEqual([0.5, FLIP_V ? -0.25 : 0.25]);
  });

  it('does not apply a texture whose stage-0 mapping generates coordinates (environment map), and says so', () => {
    const mesh: MeshSpec = {
      name: 'ENV',
      container: 'TESTMODEL',
      ...triangle,
      shaders: [SHADER_OPAQUE],
      vertexMaterials: [{ name: 'vm', attributes: 0x10000 }],
      textures: [{ name: 'sky.tga' }],
      passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }],
    };
    const { m } = model(singleMeshFile(mesh));
    const g = loadGlb(m.glb);
    expect(g.json.materials[0].pbrMetallicRoughness.baseColorTexture).toBeUndefined();
    expect(g.json.textures).toBeUndefined();
    expect(m.textureNames).toEqual([]);
    expect(m.diagnostics.map((d) => [d.severity, d.code])).toEqual([['info', 'texgen-ignored']]);
  });

  it('emits an extra primitive for a non-opaque UV pass, tagged extras.gen.pass, and skips opaque or texgen passes', () => {
    const base = {
      name: 'TWO',
      container: 'TESTMODEL',
      ...triangle,
      textures: [{ name: 'a.tga' }, { name: 'b.tga' }],
    };
    const twoPass = (second: { shader: typeof SHADER_ADD; vmAttrs?: number }) =>
      model(
        singleMeshFile({
          ...base,
          shaders: [SHADER_OPAQUE, second.shader],
          vertexMaterials: [{ name: 'v0' }, { name: 'v1', attributes: second.vmAttrs ?? 0 }],
          passes: [
            { vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] },
            { vertexMaterialIds: [1], shaderIds: [1], stages: [{ textureIds: [1], texcoords: [0.5, 0.5, 1, 0.5, 0.5, 1] }] },
          ],
        }),
      );
    const add = twoPass({ shader: SHADER_ADD });
    const g = loadGlb(add.m.glb);
    const prims = g.json.meshes[0].primitives as Json[];
    expect(prims).toHaveLength(2);
    expect(g.json.materials[prims[1]!.material].extras).toEqual({ gen: { blend: 'add', depthWrite: false, pass: 1 } });
    // pass 1 has its own texcoords: a second TEXCOORD_0 accessor, not the pass-0 one
    expect(prims[1]!.attributes.TEXCOORD_0).not.toBe(prims[0]!.attributes.TEXCOORD_0);
    expect(prims[1]!.attributes.POSITION).toBe(prims[0]!.attributes.POSITION);
    expect(add.m.textureNames).toEqual(['a.tga', 'b.tga']);

    const opaque = twoPass({ shader: SHADER_OPAQUE });
    expect(loadGlb(opaque.m.glb).json.meshes[0].primitives).toHaveLength(1);
    expect(opaque.m.diagnostics.map((d) => d.code)).toEqual(['pass-skipped:opaque']);

    const env = twoPass({ shader: SHADER_ADD, vmAttrs: 0x10000 });
    expect(loadGlb(env.m.glb).json.meshes[0].primitives).toHaveLength(1);
    expect(env.m.diagnostics.map((d) => d.code)).toEqual(['pass-skipped:0x10000']);
  });

  it('ignores a second texture stage with an info diagnostic', () => {
    const mesh: MeshSpec = {
      name: 'DETAIL',
      container: 'TESTMODEL',
      ...triangle,
      shaders: [SHADER_OPAQUE],
      vertexMaterials: [{ name: 'vm' }],
      textures: [{ name: 'a.tga' }, { name: 'b.tga' }],
      passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }, { textureIds: [1], texcoords: [0, 0, 1, 0, 0, 1] }] }],
    };
    const { m } = model(singleMeshFile(mesh));
    expect(m.diagnostics.map((d) => [d.severity, d.code])).toEqual([['info', 'stage1-ignored']]);
    expect(m.textureNames).toEqual(['a.tga']);
  });

  it('deduplicates identical materials across primitives and meshes, first-seen order', () => {
    const second: MeshSpec = { ...RIGID, name: 'RIGID2' };
    const bytes = w3dFile(
      testHierarchy(),
      meshChunk(RIGID),
      meshChunk(second),
      hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 2, name: 'TESTMODEL.RIGID' }, { boneIndex: 1, name: 'TESTMODEL.RIGID2' }] }] }),
    );
    const g = loadGlb(model(bytes).m.glb);
    expect(g.json.materials).toHaveLength(1);
    expect(g.json.textures).toHaveLength(1);
    expect(g.json.meshes).toHaveLength(2);
  });

  it('uses clamp wrap modes from the texture info flags', () => {
    const mesh: MeshSpec = { ...RIGID, name: 'CLAMP', textures: [{ name: 'c.tga', attributes: 0x08 | 0x10 }] };
    const g = loadGlb(model(singleMeshFile(mesh)).m.glb);
    expect(g.json.samplers).toEqual([{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }]);
    const repeat = loadGlb(model(singleMeshFile({ ...RIGID, name: 'REP', textures: [{ name: 'r.tga' }] })).m.glb);
    expect(repeat.json.samplers).toEqual([{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }]);
  });

  it('writes untextured meshes without a texture or TEXCOORD_0', () => {
    const mesh: MeshSpec = { name: 'PLAIN', container: 'TESTMODEL', ...triangle, shaders: [{ srcBlend: 1, destBlend: 0, texturing: 0 }], vertexMaterials: [{ name: 'vm', diffuse: [10, 20, 30] }], passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [] }] };
    const g = loadGlb(model(singleMeshFile(mesh)).m.glb);
    expect(g.json.meshes[0].primitives[0].attributes.TEXCOORD_0).toBeUndefined();
    expect(g.json.materials[0].pbrMetallicRoughness.baseColorTexture).toBeUndefined();
    expect(g.json.images).toBeUndefined();
  });

  it('writes a mesh with no material data as one default primitive', () => {
    const g = loadGlb(model(singleMeshFile({ name: 'BARE', container: 'TESTMODEL', ...triangle })).m.glb);
    expect(g.json.meshes[0].primitives).toHaveLength(1);
    expect(g.json.materials[0].pbrMetallicRoughness).toEqual({ metallicFactor: 0, roughnessFactor: 1 });
  });

  it('settles the V flip: file texcoord (U, V) becomes glTF (U, 1 - V), pinned with an asymmetric coordinate', () => {
    // V rises with model height in the data and the engine flips it on load (`1.0f - texcoord.V`)
    const mesh: MeshSpec = { ...RIGID, passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0.25, 0.75, 1, 0, 0.5, 0.125] }] }] };
    const g = loadGlb(model(singleMeshFile(mesh)).m.glb);
    const uv = readAccessor(g, g.json.meshes[0].primitives[0].attributes.TEXCOORD_0);
    expect(uv).toEqual([0.25, 0.25, 1, 1, 0.5, 0.875]);
    expect(FLIP_V).toBe(true);
  });

  it('keeps triangle index order (front faces stay counter-clockwise) and gives a first-seen-order index accessor', () => {
    const mesh: MeshSpec = { ...RIGID, triangles: [2, 0, 1] };
    const g = loadGlb(model(singleMeshFile(mesh)).m.glb);
    const idx = readAccessor(g, g.json.meshes[0].primitives[0].indices);
    expect(idx).toEqual([2, 0, 1]);
    expect(g.json.accessors[g.json.meshes[0].primitives[0].indices]).toMatchObject({ componentType: 5123, type: 'SCALAR' });
  });

  it('warns when triangle winding disagrees with the stored normals, and stays quiet when it agrees', () => {
    const agree: MeshSpec = { name: 'OK', container: 'TESTMODEL', ...triangle, triangleNormals: [0, 0, 1] };
    expect(model(singleMeshFile(agree)).m.diagnostics.filter((d) => d.code.startsWith('winding'))).toEqual([]);
    const flipped: MeshSpec = { ...agree, name: 'FLIP', triangleNormals: [0, 0, -1] };
    const d = model(singleMeshFile(flipped)).m.diagnostics.filter((x) => x.code.startsWith('winding'));
    expect(d.map((x) => [x.severity, x.code])).toEqual([['warning', 'winding-mismatch'], ['info', 'winding-check']]);
    expect(d[1]!.message).toMatch(/1 of 1 triangles \(100\.00%\)/);
  });

  it('measures skinned winding in model space, not in the raw bone space', () => {
    const { m } = model(skinnedModelFile());
    expect(m.diagnostics.filter((d) => d.code.startsWith('winding'))).toEqual([]);
  });

  it('writes DCG as normalized unsigned-byte COLOR_0', () => {
    const mesh: MeshSpec = { ...RIGID, passes: [{ vertexMaterialIds: [0], shaderIds: [0], dcg: [255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }] };
    const g = loadGlb(model(singleMeshFile(mesh)).m.glb);
    const attr = g.json.meshes[0].primitives[0].attributes;
    expect(g.json.accessors[attr.COLOR_0]).toMatchObject({ componentType: 5121, normalized: true, type: 'VEC4', count: 3 });
    expect(readAccessor(g, attr.COLOR_0)).toEqual([255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 0]);
  });

  it('renormalizes stored normals, replaces zero-length ones, and drops a NORMAL array of the wrong length', () => {
    const odd: MeshSpec = { ...RIGID, name: 'ODD', normals: [0, 0, 2, 0, 0, 0, 3, 0, 4] };
    const { m } = model(singleMeshFile(odd));
    const g = loadGlb(m.glb);
    expect(readAccessor(g, g.json.meshes[0].primitives[0].attributes.NORMAL)).toEqual([0, 0, 1, 0, 0, 1, expect.closeTo(0.6, 6), 0, expect.closeTo(0.8, 6)]);
    expect(m.diagnostics.map((d) => d.code)).toEqual(['degenerate-normals']);
    const missing = model(singleMeshFile({ ...RIGID, name: 'NONORM', normals: [0, 0, 1] }));
    expect(loadGlb(missing.m.glb).json.meshes[0].primitives[0].attributes.NORMAL).toBeUndefined();
    expect(missing.m.diagnostics.map((d) => d.code)).toEqual(['missing-normals']);
  });

  it('uses 32-bit indices when a mesh has more than 65535 vertices', () => {
    const n = 65536;
    const positions = new Array<number>(n * 3).fill(0);
    positions[(n - 1) * 3] = 1;
    const mesh: MeshSpec = { name: 'BIG', container: 'TESTMODEL', positions, normals: new Array<number>(n * 3).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), triangles: [0, 1, n - 1] };
    const g = loadGlb(model(singleMeshFile(mesh)).m.glb);
    const acc = g.json.accessors[g.json.meshes[0].primitives[0].indices];
    expect(acc.componentType).toBe(5125);
    expect(readAccessor(g, g.json.meshes[0].primitives[0].indices)).toEqual([0, 1, n - 1]);
  });

  it('drops triangles that reference vertices past the end', () => {
    const { m } = model(singleMeshFile({ ...RIGID, triangles: [0, 1, 2, 0, 1, 7] }));
    expect(m.diagnostics.map((d) => d.code)).toEqual(['bad-triangle-index']);
    const g = loadGlb(m.glb);
    expect(readAccessor(g, g.json.meshes[0].primitives[0].indices)).toEqual([0, 1, 2]);
  });

  it('keeps non-finite coordinates out of the glb', () => {
    const { m } = model(singleMeshFile({ ...RIGID, positions: [NaN, 0, 0, 0, 1, 0, 0, 0, Infinity] }));
    expect(m.diagnostics.map((d) => d.code)).toContain('non-finite-vertex');
    const g = loadGlb(m.glb);
    expect(readAccessor(g, g.json.meshes[0].primitives[0].attributes.POSITION).every(Number.isFinite)).toBe(true);
  });

  it('skips geometry-free meshes but keeps the sub-object entry and node', () => {
    const { m } = model(singleMeshFile({ name: 'EMPTY', container: 'TESTMODEL', positions: [], triangles: [] }));
    expect(m.diagnostics.map((d) => d.code)).toEqual(['empty-mesh']);
    expect(m.info.subObjects.map((s) => s.name)).toEqual(['EMPTY']);
    const g = loadGlb(m.glb);
    expect(g.json.meshes).toBeUndefined();
  });
});

describe('convertW3dFile: reader diagnostics and options', () => {
  it('passes reader diagnostics through with the file name', () => {
    const bytes = w3dFile(skinnedModelFile(), Uint8Array.of(1, 2, 3));
    const { out } = convert(bytes, 'Art/W3D/Cut.w3d');
    expect(out.diagnostics.map((d) => [d.severity, d.code, d.file])).toEqual([['error', 'chunk-overrun', 'Art/W3D/Cut.w3d']]);
    expect(out.models).toHaveLength(1);
  });

  it('converts a model-less file (hierarchy only) to no models', () => {
    const { out } = convert(w3dFile(testHierarchy()));
    expect(out.models).toHaveLength(0);
    expect(out.animations).toHaveLength(0);
    expect(out.diagnostics).toEqual([]);
  });

  it('puts the generator in the glb asset', () => {
    const { out } = convert(skinnedModelFile());
    expect(loadGlb(out.models[0]!.glb).json.asset).toEqual({ version: '2.0', generator: OPTS.generator });
  });

  it('does not use a box mesh as a rendered mesh even when a mesh has the same name pattern', () => {
    const bytes = w3dFile(testHierarchy(), boxChunk({ name: 'TESTMODEL.BOX' }), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 1, name: 'TESTMODEL.BOX' }] }] }));
    const { m } = model(bytes);
    expect(m.info.subObjects).toEqual([{ name: 'BOX', fullName: 'TESTMODEL.BOX', node: 'TESTMODEL.BOX', bone: 1, kind: 'box', hiddenByDefault: true }]);
    expect(m.diagnostics.map((d) => d.code)).toEqual(['empty-model']);
  });

  it('treats a SKIN-flagged mesh without influences as rigid, with a warning', () => {
    const noInf: MeshSpec = { ...SKIN, vertexBones: undefined };
    const { m } = model(singleMeshFile(noInf, 2));
    expect(m.diagnostics.map((d) => d.code)).toEqual(['skin-as-rigid']);
    expect(m.info.subObjects[0]!.kind).toBe('mesh');
    expect(loadGlb(m.glb).json.skins).toBeUndefined();
  });
});
