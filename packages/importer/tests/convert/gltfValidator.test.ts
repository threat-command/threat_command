import { ANIM_CHANNEL } from '@threat-command/formats';
import { SHADER_ADD, SHADER_ALPHATEST, SHADER_BLEND, SHADER_OPAQUE, animationChunk, boxChunk, compressedAnimationChunk, hierarchyChunk, hlodChunk, meshChunk, timecodedBitChannelChunk, timecodedChannelChunk, w3dFile } from '@threat-command/formats/testing';
import type { MeshSpec } from '@threat-command/formats/testing';
import * as validatorModule from 'gltf-validator';
import { describe, expect, it } from 'vitest';
import { RIGID, S, SKIN, convert, skinnedModelFile, testHierarchy } from './fixtures';
import { missingTexturePng } from '../../src/convert/placeholder';

// gltf-validator ships no type declarations
interface ValidationReport {
  issues: { numErrors: number; numWarnings: number; numInfos: number; messages: { code: string; message: string; pointer?: string; severity: number }[] };
  info: { extensionsUsed?: string[] };
}
const validator = (validatorModule as unknown as { default?: unknown }).default ?? validatorModule;
const validateBytes = (validator as { validateBytes(data: Uint8Array, options?: unknown): Promise<ValidationReport> }).validateBytes;

/** Every external texture reference resolves to a valid PNG, so only the glTF itself is judged. */
async function validate(glb: Uint8Array): Promise<ValidationReport> {
  return validateBytes(glb, {
    externalResourceFunction: async () => missingTexturePng(),
    maxIssues: 50,
  });
}

function labelled(): { label: string; glb: Uint8Array }[] {
  const out: { label: string; glb: Uint8Array }[] = [];
  const addAll = (label: string, bytes: Uint8Array, name = 'testmodel.w3d') => {
    const r = convert(bytes, name).out;
    for (const m of r.models) out.push({ label: `${label} model ${m.info.key}`, glb: m.glb });
    const seen = new Set<Uint8Array>();
    for (const a of r.animations) {
      if (seen.has(a.glb)) continue;
      seen.add(a.glb);
      out.push({ label: `${label} anim ${a.clip}`, glb: a.glb });
    }
  };

  addAll('skinned', skinnedModelFile());

  const tri = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], triangleNormals: [0, 0, 1] };
  const mats: MeshSpec = {
    name: 'MATS',
    container: 'TESTMODEL',
    ...tri,
    triangles: [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2],
    triangleNormals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    attributes: 0x2000,
    shaders: [SHADER_OPAQUE, SHADER_ALPHATEST, SHADER_BLEND, { ...SHADER_ADD, priGradient: 0 }],
    vertexMaterials: [{ name: 'vm', diffuse: [255, 128, 0], emissive: [0, 51, 0], opacity: 0.5, attributes: 0x40000, mapperArgs0: 'UPerSec=0.5\r\nVPerSec=0.25' }],
    textures: [{ name: 'a.tga', attributes: 0x18 }],
    passes: [
      { vertexMaterialIds: [0], shaderIds: [0, 1, 2, 3], dcg: [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] },
      { vertexMaterialIds: [0], shaderIds: [3], stages: [{ textureIds: [0], texcoords: [0.5, 0.5, 1, 0.5, 0.5, 1] }] },
    ],
  };
  addAll(
    'materials',
    w3dFile(testHierarchy(), meshChunk(mats), meshChunk({ ...RIGID, name: 'HIDDEN', attributes: 0x1000 }), boxChunk({ name: 'TESTMODEL.BOX' }), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 1, name: 'TESTMODEL.MATS' }, { boneIndex: 2, name: 'TESTMODEL.HIDDEN' }, { boneIndex: 2, name: 'TESTMODEL.BOX' }] }] })),
  );
  addAll('loose meshes', w3dFile(meshChunk(RIGID), meshChunk({ ...SKIN, vertexBones: undefined })), 'loose.w3d');
  addAll(
    'duplicate pivots',
    w3dFile(hierarchyChunk({ name: 'D_SKL', pivots: [{ name: 'ROOTTRANSFORM', parent: -1 }, { name: 'B', parent: 0 }, { name: 'B', parent: 0, translation: [1, 2, 3] }] }), meshChunk(RIGID), hlodChunk({ name: 'D', hierarchyName: 'D_SKL', lods: [{ subObjects: [{ boneIndex: 2, name: 'TESTMODEL.RIGID' }] }] })),
    'd.w3d',
  );
  const n = 65536;
  addAll(
    '32-bit indices',
    w3dFile(
      testHierarchy(),
      meshChunk({ name: 'BIG', container: 'TESTMODEL', positions: Array.from({ length: n * 3 }, (_, i) => (i % 3 === 0 ? i / 3 / n : 0)), normals: Array.from({ length: n * 3 }, (_, i) => (i % 3 === 2 ? 1 : 0)), triangles: [0, 1, n - 1], triangleNormals: [0, 0, 1] }),
      hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 2, name: 'TESTMODEL.BIG' }] }] }),
    ),
    'big.w3d',
  );

  const clips = (n1: string, n2: string) =>
    w3dFile(
      testHierarchy(),
      animationChunk({
        name: n1,
        hierarchyName: 'TESTMODEL_SKL',
        numFrames: 4,
        frameRate: 30,
        channels: [
          { pivot: 1, type: ANIM_CHANNEL.X, firstFrame: 0, lastFrame: 3, values: [0, 1, 2, 3] },
          { pivot: 1, type: ANIM_CHANNEL.Q, firstFrame: 0, lastFrame: 3, values: Array.from({ length: 4 }, (_, f) => [S * f * 0.2, 0, 0, Math.sqrt(1 - 0.5 * (f * 0.2) ** 2)]).flat() },
          { pivot: 2, type: ANIM_CHANNEL.Y, firstFrame: 1, lastFrame: 2, values: [4, 5] },
        ],
        bitChannels: [{ pivot: 2, firstFrame: 0, lastFrame: 3, defaultVal: 1, bits: [1, 0, 0, 1] }],
      }),
      animationChunk({ name: n2, hierarchyName: 'TESTMODEL_SKL', numFrames: 3, frameRate: 15, channels: [{ pivot: 2, type: ANIM_CHANNEL.Z, firstFrame: 0, lastFrame: 2, values: [0, 1, 2] }] }),
    );
  addAll('two clips', clips('ONE', 'TWO'), 'clips.w3d');
  addAll('bare mesh', w3dFile(testHierarchy(), meshChunk({ name: 'BARE', container: 'TESTMODEL', ...tri }), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 1, name: 'TESTMODEL.BARE' }] }] })), 'bare.w3d');
  addAll(
    'environment map',
    w3dFile(
      testHierarchy(),
      meshChunk({ name: 'ENV', container: 'TESTMODEL', ...tri, shaders: [SHADER_OPAQUE, SHADER_ADD], vertexMaterials: [{ name: 'e', attributes: 0x10000 }, { name: 'u' }], textures: [{ name: 'sky.tga' }, { name: 'a.tga' }], passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }, { vertexMaterialIds: [1], shaderIds: [1], stages: [{ textureIds: [1], texcoords: [0, 0, 1, 0, 0, 1] }] }] }),
      hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 2, name: 'TESTMODEL.ENV' }] }] }),
    ),
    'env.w3d',
  );
  addAll('box only', w3dFile(testHierarchy(), boxChunk({ name: 'TESTMODEL.BOX' }), hlodChunk({ name: 'TESTMODEL', hierarchyName: 'TESTMODEL_SKL', lods: [{ subObjects: [{ boneIndex: 1, name: 'TESTMODEL.BOX' }] }] })), 'box.w3d');
  addAll('timecoded clip', w3dFile(testHierarchy(), compressedAnimationChunk({ name: 'TC', hierarchyName: 'TESTMODEL_SKL', numFrames: 5, frameRate: 30, flavor: 0, channels: [timecodedChannelChunk({ pivot: 1, type: ANIM_CHANNEL.TIMECODED_X, keys: [{ time: 0, values: [0] }, { time: 4, values: [4] }] }), timecodedChannelChunk({ pivot: 2, type: ANIM_CHANNEL.TIMECODED_Q, keys: [{ time: 0, values: [0, 0, 0, 1] }, { time: 4, values: [0, 0, S, S] }] })], bitChannels: [timecodedBitChannelChunk({ pivot: 2, keys: [{ time: 0, visible: true }, { time: 2, visible: false }] })] })), 'tc.w3d');
  addAll('static clip', w3dFile(testHierarchy(), animationChunk({ name: 'STILL', hierarchyName: 'TESTMODEL_SKL', numFrames: 2, frameRate: 30, channels: [] })), 'still.w3d');
  return out;
}

describe('every glb the synthetic conversions produce passes the Khronos glTF validator with 0 errors', () => {
  const all = labelled();

  it('covers models, skins, materials, 32-bit indices and animations (non-vacuous: at least 10 glbs)', () => {
    expect(all.length).toBeGreaterThanOrEqual(10);
    expect(all.every((x) => x.glb.length > 200)).toBe(true);
    expect(all.some((x) => x.label.includes('anim'))).toBe(true);
    expect(all.some((x) => x.label.includes('skinned'))).toBe(true);
  });

  it.each(labelled().map((x) => [x.label, x.glb] as const))('%s', async (_label, glb) => {
    const report = await validate(glb);
    const errors = report.issues.messages.filter((m) => m.severity === 0).map((m) => `${m.code} ${m.pointer ?? ''} ${m.message}`);
    expect(errors).toEqual([]);
    expect(report.issues.numErrors).toBe(0);
  });

  it('the validator really rejects a broken glb (the check can fail)', async () => {
    const broken = skinnedModelFile();
    const glb = convert(broken).out.models[0]!.glb.slice();
    // corrupt the first accessor's component type in the JSON chunk: 5126 (float) -> 5127 (invalid)
    const text = new TextDecoder().decode(glb);
    const i = text.indexOf('"componentType":5126');
    expect(i).toBeGreaterThan(0);
    glb[i + '"componentType":512'.length] = '7'.charCodeAt(0);
    const report = await validate(glb);
    expect(report.issues.numErrors).toBeGreaterThan(0);
  });
});
