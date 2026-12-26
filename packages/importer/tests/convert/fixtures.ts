/** Synthetic W3D files shared by the convert tests (no EA data). */
import { readW3d } from '@threat-command/formats';
import type { W3dHierarchy } from '@threat-command/formats';
import { SHADER_OPAQUE, boxChunk, hierarchyChunk, hlodChunk, meshChunk, w3dFile } from '@threat-command/formats/testing';
import type { MeshSpec } from '@threat-command/formats/testing';
import { convertW3dFile } from '../../src/convert/w3dModel';
import type { ConvertOptions } from '../../src/contracts';
import { textureKey } from '../../src/convert/textures';

export const S = Math.SQRT1_2;

export const OPTS: ConvertOptions = { textureUri: (n) => `../textures/${textureKey(n)}.png`, generator: 'gen-test' };

/**
 * Pivots (world transform of each is derived by hand in the tests):
 *   0 ROOTTRANSFORM  identity
 *   1 ARM    child of 0, translation (1,0,0), rotation 90 degrees about Z
 *   2 HAND   child of 1, translation (0,2,0), rotation 90 degrees about X
 */
export function testHierarchy(name = 'TESTMODEL_SKL', extra: { name: string; parent: number }[] = []) {
  return hierarchyChunk({
    name,
    pivots: [
      { name: 'ROOTTRANSFORM', parent: -1 },
      { name: 'ARM', parent: 0, translation: [1, 0, 0], rotation: [0, 0, S, S] },
      { name: 'HAND', parent: 1, translation: [0, 2, 0], rotation: [S, 0, 0, S] },
      ...extra,
    ],
  });
}

export const RIGID: MeshSpec = {
  name: 'RIGID',
  container: 'TESTMODEL',
  positions: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
  triangles: [0, 1, 2],
  triangleNormals: [0.57735, 0.57735, 0.57735],
  shaders: [SHADER_OPAQUE],
  vertexMaterials: [{ name: 'vm', diffuse: [255, 128, 0] }],
  textures: [{ name: 'TESTMODEL.TGA' }],
  passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }],
};

export const SKIN: MeshSpec = {
  name: 'SKIN',
  container: 'TESTMODEL',
  attributes: 0x20000,
  positions: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
  triangles: [0, 1, 2],
  triangleNormals: [0.57735, -0.57735, 0.57735],
  vertexBones: [1, 2, 2],
  shaders: [SHADER_OPAQUE],
  vertexMaterials: [{ name: 'vm' }],
  textures: [{ name: 'TESTMODEL.TGA' }],
  passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }],
};

/** Hierarchy + rigid mesh on HAND + skin on bone 0 (vertices on bones 1 and 2) + a box on ARM. */
export function skinnedModelFile(): Uint8Array {
  return w3dFile(
    testHierarchy(),
    meshChunk(RIGID),
    meshChunk(SKIN),
    boxChunk({ name: 'TESTMODEL.PICKBOX', center: [0, 0, 1], extent: [1, 1, 1] }),
    hlodChunk({
      name: 'TESTMODEL',
      hierarchyName: 'TESTMODEL_SKL',
      lods: [
        {
          subObjects: [
            { boneIndex: 2, name: 'TESTMODEL.RIGID' },
            { boneIndex: 0, name: 'TESTMODEL.SKIN' },
            { boneIndex: 1, name: 'TESTMODEL.PICKBOX' },
          ],
        },
      ],
    }),
  );
}

export function convert(bytes: Uint8Array, fileName = 'testmodel.w3d', lookup: (n: string) => W3dHierarchy | undefined = () => undefined) {
  const file = readW3d(bytes, fileName);
  return { file, out: convertW3dFile(file, lookup, OPTS) };
}

/** HLOD for a single-LOD, single-mesh model on `bone`. */
export function singleMeshFile(mesh: MeshSpec, bone = 2, hierarchy = testHierarchy()): Uint8Array {
  return w3dFile(
    hierarchy,
    meshChunk(mesh),
    hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: bone, name: `${mesh.container ?? 'TESTMODEL'}.${mesh.name}` }] }] }),
  );
}
