import { dataView, diag, readCString, readF32s, readU32s, walkChunks } from './chunks';
import type { ChunkView, ReadCtx } from './chunks';
import { W3D_CHUNK, W3D_MESH_FLAG } from './ids';
import type { Rgb8, W3dMesh, W3dPass, W3dShader, W3dStage, W3dTextureRef, W3dVertexMaterial } from './types';

const MESH_HEADER3_SIZE = 116;
const TRIANGLE_SIZE = 32;
const INFLUENCE_SIZE = 8;
const SHADER_SIZE = 16;
const VERTEX_MATERIAL_INFO_SIZE = 32;
const TEXTURE_INFO_SIZE = 12;

/** Sub-chunks of a MESH that carry nothing the converter uses. Skipped without a diagnostic. */
const IGNORED_MESH_CHUNKS = new Set<number>([
  W3D_CHUNK.MESH_USER_TEXT,
  W3D_CHUNK.VERTEX_SHADE_INDICES,
  W3D_CHUNK.MATERIAL_INFO,
  W3D_CHUNK.DEFORM,
  W3D_CHUNK.PS2_SHADERS,
  W3D_CHUNK.AABTREE,
]);

function rgb(bytes: Uint8Array, at: number): Rgb8 {
  return [bytes[at] as number, bytes[at + 1] as number, bytes[at + 2] as number];
}

function readVertexMaterial(bytes: Uint8Array, chunk: ChunkView, ctx: ReadCtx): W3dVertexMaterial {
  const vm: W3dVertexMaterial = {
    name: '',
    attributes: 0,
    ambient: [255, 255, 255],
    diffuse: [255, 255, 255],
    specular: [0, 0, 0],
    emissive: [0, 0, 0],
    shininess: 1,
    opacity: 1,
    translucency: 0,
    mapperArgs0: '',
    mapperArgs1: '',
  };
  const dv = dataView(bytes);
  for (const c of walkChunks(bytes, chunk.start, chunk.end, ctx)) {
    switch (c.id) {
      case W3D_CHUNK.VERTEX_MATERIAL_NAME:
        vm.name = readCString(bytes, c.start, c.end - c.start);
        break;
      case W3D_CHUNK.VERTEX_MATERIAL_INFO:
        if (c.end - c.start < VERTEX_MATERIAL_INFO_SIZE) {
          diag(ctx, 'warning', 'short-chunk', `vertex material info at ${c.offset} is ${c.end - c.start} bytes`, c.offset);
          break;
        }
        vm.attributes = dv.getUint32(c.start, true);
        vm.ambient = rgb(bytes, c.start + 4);
        vm.diffuse = rgb(bytes, c.start + 8);
        vm.specular = rgb(bytes, c.start + 12);
        vm.emissive = rgb(bytes, c.start + 16);
        vm.shininess = dv.getFloat32(c.start + 20, true);
        vm.opacity = dv.getFloat32(c.start + 24, true);
        vm.translucency = dv.getFloat32(c.start + 28, true);
        break;
      case W3D_CHUNK.VERTEX_MAPPER_ARGS0:
        vm.mapperArgs0 = readCString(bytes, c.start, c.end - c.start);
        break;
      case W3D_CHUNK.VERTEX_MAPPER_ARGS1:
        vm.mapperArgs1 = readCString(bytes, c.start, c.end - c.start);
        break;
      default:
        diag(ctx, 'warning', 'unsupported-chunk', `vertex material sub-chunk 0x${c.id.toString(16)} at ${c.offset}`, c.offset);
    }
  }
  return vm;
}

function readTexture(bytes: Uint8Array, chunk: ChunkView, ctx: ReadCtx): W3dTextureRef {
  const tex: W3dTextureRef = { name: '' };
  const dv = dataView(bytes);
  for (const c of walkChunks(bytes, chunk.start, chunk.end, ctx)) {
    if (c.id === W3D_CHUNK.TEXTURE_NAME) {
      tex.name = readCString(bytes, c.start, c.end - c.start);
    } else if (c.id === W3D_CHUNK.TEXTURE_INFO) {
      if (c.end - c.start < TEXTURE_INFO_SIZE) {
        diag(ctx, 'warning', 'short-chunk', `texture info at ${c.offset} is ${c.end - c.start} bytes`, c.offset);
        continue;
      }
      tex.info = {
        attributes: dv.getUint16(c.start, true),
        animType: dv.getUint16(c.start + 2, true),
        frameCount: dv.getUint32(c.start + 4, true),
        frameRate: dv.getFloat32(c.start + 8, true),
      };
    } else {
      diag(ctx, 'warning', 'unsupported-chunk', `texture sub-chunk 0x${c.id.toString(16)} at ${c.offset}`, c.offset);
    }
  }
  return tex;
}

function readPass(bytes: Uint8Array, chunk: ChunkView, vertexCount: number, ctx: ReadCtx): W3dPass {
  const dv = dataView(bytes);
  const pass: W3dPass = { vertexMaterialIds: new Uint32Array(0), shaderIds: new Uint32Array(0), stages: [] };
  for (const c of walkChunks(bytes, chunk.start, chunk.end, ctx)) {
    const len = c.end - c.start;
    switch (c.id) {
      case W3D_CHUNK.VERTEX_MATERIAL_IDS:
        pass.vertexMaterialIds = readU32s(dv, c.start, len >> 2);
        break;
      case W3D_CHUNK.SHADER_IDS:
        pass.shaderIds = readU32s(dv, c.start, len >> 2);
        break;
      case W3D_CHUNK.DCG: {
        // RGBA per vertex. Keep bytes as stored.
        const n = Math.min(len >> 2, vertexCount);
        pass.dcg = bytes.slice(c.start, c.start + n * 4);
        if (n < vertexCount) diag(ctx, 'warning', 'short-chunk', `DCG at ${c.offset} covers ${n} of ${vertexCount} vertices`, c.offset);
        break;
      }
      case W3D_CHUNK.DIG:
      case W3D_CHUNK.SCG:
        break;
      case W3D_CHUNK.TEXTURE_STAGE:
        pass.stages.push(readStage(bytes, c, ctx));
        break;
      default:
        diag(ctx, 'warning', 'unsupported-chunk', `material pass sub-chunk 0x${c.id.toString(16)} at ${c.offset}`, c.offset);
    }
  }
  return pass;
}

function readStage(bytes: Uint8Array, chunk: ChunkView, ctx: ReadCtx): W3dStage {
  const dv = dataView(bytes);
  const stage: W3dStage = { textureIds: new Uint32Array(0) };
  for (const c of walkChunks(bytes, chunk.start, chunk.end, ctx)) {
    const len = c.end - c.start;
    if (c.id === W3D_CHUNK.TEXTURE_IDS) {
      stage.textureIds = readU32s(dv, c.start, len >> 2);
    } else if (c.id === W3D_CHUNK.STAGE_TEXCOORDS) {
      stage.texcoords = readF32s(dv, c.start, (len >> 3) * 2);
    } else {
      diag(ctx, 'warning', 'unsupported-chunk', `texture stage sub-chunk 0x${c.id.toString(16)} at ${c.offset}`, c.offset);
    }
  }
  return stage;
}

/**
 * Parse one MESH wrapper chunk. Returns undefined when the mesh header is missing or unusable.
 * `isSkin` comes from the 4.1+ geometry-type bits of the mesh attributes.
 */
export function readMesh(bytes: Uint8Array, chunk: ChunkView, ctx: ReadCtx): W3dMesh | undefined {
  const dv = dataView(bytes);
  const children = walkChunks(bytes, chunk.start, chunk.end, ctx);
  const header = children.find((c) => c.id === W3D_CHUNK.MESH_HEADER3);
  if (!header || header.end - header.start < MESH_HEADER3_SIZE) {
    diag(ctx, 'error', 'missing-mesh-header', `mesh at ${chunk.offset} has no usable header`, chunk.offset);
    return undefined;
  }
  const h = header.start;
  const attributes = dv.getUint32(h + 4, true);
  const name = readCString(bytes, h + 8, 16);
  const container = readCString(bytes, h + 24, 16);
  const numTris = dv.getUint32(h + 40, true);
  const numVertices = dv.getUint32(h + 44, true);
  const sortLevel = dv.getInt32(h + 56, true);
  const geometryType = (attributes & W3D_MESH_FLAG.GEOMETRY_TYPE_MASK) >>> 16;

  const mesh: W3dMesh = {
    name,
    container,
    fullName: container ? `${container}.${name}` : name,
    attributes,
    geometryType,
    isSkin: (attributes & W3D_MESH_FLAG.GEOMETRY_TYPE_MASK) === W3D_MESH_FLAG.GEOMETRY_TYPE_SKIN,
    isHidden: (attributes & W3D_MESH_FLAG.HIDDEN) !== 0,
    isTwoSided: (attributes & W3D_MESH_FLAG.TWO_SIDED) !== 0,
    sortLevel,
    positions: new Float32Array(0),
    normals: new Float32Array(0),
    indices: new Uint32Array(0),
    triangleNormals: new Float32Array(0),
    vertexMaterials: [],
    shaders: [],
    textures: [],
    passes: [],
    boundsMin: [dv.getFloat32(h + 76, true), dv.getFloat32(h + 80, true), dv.getFloat32(h + 84, true)],
    boundsMax: [dv.getFloat32(h + 88, true), dv.getFloat32(h + 92, true), dv.getFloat32(h + 96, true)],
  };

  let vertexCount = numVertices;
  // Vertices first: the pass reader needs the vertex count.
  for (const c of children) {
    if (c.id === W3D_CHUNK.VERTICES) {
      const n = Math.floor((c.end - c.start) / 12);
      mesh.positions = readF32s(dv, c.start, n * 3);
      vertexCount = n;
      if (n !== numVertices) diag(ctx, 'warning', 'vertex-count-mismatch', `${mesh.fullName}: header says ${numVertices} vertices, chunk holds ${n}`, c.offset);
    }
  }

  for (const c of children) {
    const len = c.end - c.start;
    switch (c.id) {
      case W3D_CHUNK.MESH_HEADER3:
      case W3D_CHUNK.VERTICES:
        break;
      case W3D_CHUNK.VERTEX_NORMALS:
        mesh.normals = readF32s(dv, c.start, Math.floor(len / 12) * 3);
        break;
      case W3D_CHUNK.VERTEX_INFLUENCES: {
        const n = Math.floor(len / INFLUENCE_SIZE);
        const bones = new Uint16Array(n);
        for (let i = 0; i < n; i++) bones[i] = dv.getUint16(c.start + i * INFLUENCE_SIZE, true);
        mesh.vertexBones = bones;
        break;
      }
      case W3D_CHUNK.TRIANGLES: {
        const n = Math.floor(len / TRIANGLE_SIZE);
        const indices = new Uint32Array(n * 3);
        const normals = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const o = c.start + i * TRIANGLE_SIZE;
          indices[i * 3] = dv.getUint32(o, true);
          indices[i * 3 + 1] = dv.getUint32(o + 4, true);
          indices[i * 3 + 2] = dv.getUint32(o + 8, true);
          normals[i * 3] = dv.getFloat32(o + 16, true);
          normals[i * 3 + 1] = dv.getFloat32(o + 20, true);
          normals[i * 3 + 2] = dv.getFloat32(o + 24, true);
        }
        mesh.indices = indices;
        mesh.triangleNormals = normals;
        if (n !== numTris) diag(ctx, 'warning', 'triangle-count-mismatch', `${mesh.fullName}: header says ${numTris} triangles, chunk holds ${n}`, c.offset);
        break;
      }
      case W3D_CHUNK.SHADERS: {
        const n = Math.floor(len / SHADER_SIZE);
        const shaders: W3dShader[] = [];
        for (let i = 0; i < n; i++) {
          const o = c.start + i * SHADER_SIZE;
          shaders.push({
            depthCompare: bytes[o] as number,
            depthMask: bytes[o + 1] as number,
            destBlend: bytes[o + 3] as number,
            priGradient: bytes[o + 5] as number,
            secGradient: bytes[o + 6] as number,
            srcBlend: bytes[o + 7] as number,
            texturing: bytes[o + 8] as number,
            detailColorFunc: bytes[o + 9] as number,
            detailAlphaFunc: bytes[o + 10] as number,
            alphaTest: bytes[o + 12] as number,
            postDetailColorFunc: bytes[o + 13] as number,
            postDetailAlphaFunc: bytes[o + 14] as number,
          });
        }
        mesh.shaders = shaders;
        break;
      }
      case W3D_CHUNK.VERTEX_MATERIALS:
        for (const vc of walkChunks(bytes, c.start, c.end, ctx)) {
          if (vc.id === W3D_CHUNK.VERTEX_MATERIAL) mesh.vertexMaterials.push(readVertexMaterial(bytes, vc, ctx));
          else diag(ctx, 'warning', 'unsupported-chunk', `vertex materials sub-chunk 0x${vc.id.toString(16)} at ${vc.offset}`, vc.offset);
        }
        break;
      case W3D_CHUNK.TEXTURES:
        for (const tc of walkChunks(bytes, c.start, c.end, ctx)) {
          if (tc.id === W3D_CHUNK.TEXTURE) mesh.textures.push(readTexture(bytes, tc, ctx));
          else diag(ctx, 'warning', 'unsupported-chunk', `textures sub-chunk 0x${tc.id.toString(16)} at ${tc.offset}`, tc.offset);
        }
        break;
      case W3D_CHUNK.MATERIAL_PASS:
        mesh.passes.push(readPass(bytes, c, vertexCount, ctx));
        break;
      default:
        if (!IGNORED_MESH_CHUNKS.has(c.id)) {
          diag(ctx, 'warning', 'unsupported-chunk', `mesh ${mesh.fullName}: chunk 0x${c.id.toString(16)} at ${c.offset}`, c.offset);
        }
    }
  }

  if (mesh.isSkin && !mesh.vertexBones) {
    diag(ctx, 'warning', 'skin-without-influences', `${mesh.fullName} is flagged as a skin but has no vertex influences`, chunk.offset);
  }
  if (mesh.vertexBones && mesh.vertexBones.length !== vertexCount) {
    diag(ctx, 'warning', 'influence-count-mismatch', `${mesh.fullName}: ${mesh.vertexBones.length} influences for ${vertexCount} vertices`, chunk.offset);
  }
  return mesh;
}
