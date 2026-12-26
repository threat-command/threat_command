import { describe, expect, it } from 'vitest';
import { readW3d } from '../../src/w3d/readW3d';
import { W3D_CHUNK } from '../../src/w3d/ids';
import { SHADER_ALPHATEST, SHADER_BLEND, chunk, meshChunk, w3dFile } from '../../src/testing/w3dBuilder';

describe('w3d mesh reading', () => {
  const mesh = meshChunk({
    name: 'TURRET',
    container: 'AVLEOPARD',
    attributes: 0x1000 | 0x2000, // hidden + two sided
    positions: [0, 0, 0, 2, 0, 0, 0, 3, 0, 5, 5, 5],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0],
    triangles: [0, 1, 2, 1, 3, 2],
    triangleNormals: [0, 0, 1, 0.5, 0.25, 0.75],
    shaders: [SHADER_ALPHATEST, SHADER_BLEND],
    vertexMaterials: [
      { name: 'matA', attributes: 0x40000, diffuse: [10, 20, 30], emissive: [1, 2, 3], opacity: 0.5, mapperArgs0: 'UPerSec=0.1' },
      { name: 'matB' },
    ],
    textures: [{ name: 'AVLeopard.tga', attributes: 0x18 }, { name: 'second.tga' }],
    passes: [
      {
        vertexMaterialIds: [0],
        shaderIds: [0, 1],
        dcg: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
        stages: [
          { textureIds: [0, 1], texcoords: [0, 0, 1, 0, 0, 1, 1, 1] },
          { textureIds: [1], texcoords: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5] },
        ],
      },
      { vertexMaterialIds: [1, 1, 1, 1], shaderIds: [1], stages: [{ textureIds: [1] }] },
    ],
  });

  it('round-trips every field of a mesh with 2 passes, 2 stages, DCG and per-triangle shader ids', () => {
    const file = readW3d(w3dFile(mesh), 'avleopard.w3d');
    expect(file.diagnostics).toEqual([]);
    expect(file.meshes).toHaveLength(1);
    const m = file.meshes[0]!;
    expect(m.name).toBe('TURRET');
    expect(m.container).toBe('AVLEOPARD');
    expect(m.fullName).toBe('AVLEOPARD.TURRET');
    expect(m.isHidden).toBe(true);
    expect(m.isTwoSided).toBe(true);
    expect(m.isSkin).toBe(false);
    expect(Array.from(m.positions)).toEqual([0, 0, 0, 2, 0, 0, 0, 3, 0, 5, 5, 5]);
    expect(Array.from(m.normals)).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 0]);
    expect(Array.from(m.indices)).toEqual([0, 1, 2, 1, 3, 2]);
    expect(Array.from(m.triangleNormals)).toEqual([0, 0, 1, 0.5, 0.25, 0.75]);
    expect(m.boundsMin).toEqual([0, 0, 0]);
    expect(m.boundsMax).toEqual([5, 5, 5]);

    expect(m.shaders).toHaveLength(2);
    expect(m.shaders[0]).toMatchObject({ srcBlend: 1, destBlend: 0, alphaTest: 1, texturing: 1, depthMask: 1, priGradient: 1 });
    expect(m.shaders[1]).toMatchObject({ srcBlend: 2, destBlend: 5, alphaTest: 0, depthMask: 0 });

    expect(m.vertexMaterials).toHaveLength(2);
    expect(m.vertexMaterials[0]).toMatchObject({ name: 'matA', attributes: 0x40000, diffuse: [10, 20, 30], emissive: [1, 2, 3], mapperArgs0: 'UPerSec=0.1' });
    expect(m.vertexMaterials[0]!.opacity).toBeCloseTo(0.5, 6);

    expect(m.textures.map((t) => t.name)).toEqual(['AVLeopard.tga', 'second.tga']);
    expect(m.textures[0]!.info).toEqual({ attributes: 0x18, animType: 0, frameCount: 1, frameRate: 0 });
    expect(m.textures[1]!.info).toBeUndefined();

    expect(m.passes).toHaveLength(2);
    const p0 = m.passes[0]!;
    expect(Array.from(p0.vertexMaterialIds)).toEqual([0]);
    expect(Array.from(p0.shaderIds)).toEqual([0, 1]);
    expect(Array.from(p0.dcg!)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
    expect(p0.stages).toHaveLength(2);
    expect(Array.from(p0.stages[0]!.textureIds)).toEqual([0, 1]);
    expect(Array.from(p0.stages[0]!.texcoords!)).toEqual([0, 0, 1, 0, 0, 1, 1, 1]);
    expect(Array.from(p0.stages[1]!.textureIds)).toEqual([1]);
    const p1 = m.passes[1]!;
    expect(Array.from(p1.vertexMaterialIds)).toEqual([1, 1, 1, 1]);
    expect(p1.dcg).toBeUndefined();
    expect(p1.stages[0]!.texcoords).toBeUndefined();
  });

  it('takes isSkin from the geometry-type attribute bits and reads vertex influences', () => {
    const skin = meshChunk({
      name: 'SKIN',
      container: 'C',
      attributes: 0x20000,
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      triangles: [0, 1, 2],
      vertexBones: [3, 1, 2],
    });
    const plain = meshChunk({ name: 'PLAIN', container: 'C', attributes: 0x10000 | 0x1000, positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2] });
    const file = readW3d(w3dFile(skin, plain), 'skins.w3d');
    const [s, p] = file.meshes;
    expect(s!.isSkin).toBe(true);
    expect(Array.from(s!.vertexBones!)).toEqual([3, 1, 2]);
    expect(s!.geometryType).toBe(2);
    expect(p!.isSkin).toBe(false);
    expect(p!.geometryType).toBe(1);
    expect(p!.vertexBones).toBeUndefined();
  });

  it('trims names at NUL only: a name with a tab survives', () => {
    const m = meshChunk({ name: 'TREADSR02\t', container: 'NVOVRLRD', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2] });
    const file = readW3d(w3dFile(m), 'x.w3d');
    expect(file.meshes[0]!.name).toBe('TREADSR02\t');
    expect(file.meshes[0]!.fullName).toBe('NVOVRLRD.TREADSR02\t');
  });

  it('gives a mesh without a container a bare full name', () => {
    const file = readW3d(w3dFile(meshChunk({ name: 'LONE', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2] })), 'x.w3d');
    expect(file.meshes[0]!.container).toBe('');
    expect(file.meshes[0]!.fullName).toBe('LONE');
  });

  it('skips known uninteresting sub-chunks silently but reports unknown ones', () => {
    const quiet = meshChunk({
      name: 'Q',
      container: 'C',
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      triangles: [0, 1, 2],
      extraChunks: [chunk(W3D_CHUNK.MESH_USER_TEXT, Uint8Array.of(104, 105, 0)), chunk(W3D_CHUNK.VERTEX_SHADE_INDICES, new Uint8Array(12))],
    });
    expect(readW3d(w3dFile(quiet), 'q.w3d').diagnostics).toEqual([]);
    const loud = meshChunk({ name: 'L', container: 'C', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2], extraChunks: [chunk(0x05, new Uint8Array(8))] });
    const file = readW3d(w3dFile(loud), 'l.w3d');
    expect(file.meshes).toHaveLength(1);
    expect(file.diagnostics).toHaveLength(1);
    expect(file.diagnostics[0]).toMatchObject({ code: 'unsupported-chunk', severity: 'warning' });
  });

  it('reports a mesh without a header and keeps reading the rest', () => {
    const noHeader = chunk(W3D_CHUNK.MESH, new Uint8Array(0));
    const good = meshChunk({ name: 'G', container: 'C', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], triangles: [0, 1, 2] });
    const file = readW3d(w3dFile(noHeader, good), 'x.w3d');
    expect(file.meshes.map((m) => m.name)).toEqual(['G']);
    expect(file.diagnostics.map((d) => d.code)).toEqual(['missing-mesh-header']);
  });
});
