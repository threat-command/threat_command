import { GltfBuilder, mat4Invert, mat4TransformDirection, mat4TransformPoint } from '@threat-command/formats';
import type { GltfPrimitive, Mat4, W3dAnimation, W3dFile, W3dHierarchy, W3dHlod, W3dMesh } from '@threat-command/formats';
import type { ConvertOptions, ConvertedAnimation, ConvertedModel, Diagnostic, HierarchyLookup, ModelInfo, ModelSubObject } from '../contracts';
import { diagError, diagInfo, diagWarning } from '../diagnostics';
import { FLIP_V, MaterialFactory, isOpaqueShader, mappingUsesUv, stage0Mapping } from './materials';
import { MESH_GROUP_SUFFIX, ZUP_TO_YUP, addHierarchyNodes, bindWorldMatrices, effectiveParent, inverseBindMatrices } from './skinning';
import { convertAnimationGroup } from './w3dAnimation';

/*
 * Orientation decisions, settled against the data (see docs/plans/milestone-1.md sections 5.5 and 9):
 *
 * WINDING. Direct3D culls D3DCULL_CW, so front faces are counter-clockwise, like glTF. Index order is
 * therefore kept as stored. Evidence: for every mesh, cross(v1-v0, v2-v0) points WITH the triangle
 * normal stored in the file (`measureWinding`). The real-data test asserts the mismatch rate stays
 * under 5% per model and logs the measured rate over the stock corpus.
 *
 * V FLIP: REQUIRED. The file stores V pointing up (3ds Max convention) and the engine flips it on
 * load: `uvs[i].Y = 1.0f - texcoord.V` (meshmdlio.cpp, stage texcoord reader; the writer does the
 * inverse). glTF puts v = 0 at the first (top) row of the image and the PNGs are written top row
 * first (TGA bottom-left origin is normalised at decode time), so TEXCOORD_0 = (U, 1 - V)
 * (`FLIP_V` in materials.ts). Evidence from the data: over the stock meshes with a vertical extent,
 * the stored V rises with model height (correlation(Z, V) > 0 for the great majority, e.g. a wall
 * is textured with its top at V = 1), which is only upright if V is flipped. The real-data test
 * `uv orientation` asserts this on the converted reference models, and a synthetic unit test pins
 * the exact flip with an asymmetric texture coordinate.
 */

const WINDING_MISMATCH_LIMIT = 0.05;

function fileStem(fileName: string): string {
  return fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').toLowerCase();
}

function toDiagnostics(file: W3dFile): Diagnostic[] {
  return file.diagnostics.map((d) => {
    const msg = d.offset === undefined ? d.message : `${d.message} (offset ${d.offset})`;
    return { severity: d.severity, code: d.code, message: msg, file: file.fileName };
  });
}

/** Fraction of triangles whose winding disagrees with the normal stored in the file. */
export function measureWinding(mesh: W3dMesh, positions: ArrayLike<number> = mesh.positions): { total: number; mismatched: number } {
  const p = positions;
  const idx = mesh.indices;
  const tn = mesh.triangleNormals;
  const nv = Math.floor(p.length / 3);
  let total = 0;
  let mismatched = 0;
  for (let t = 0; t < idx.length / 3; t++) {
    const a = idx[t * 3] as number;
    const b = idx[t * 3 + 1] as number;
    const c = idx[t * 3 + 2] as number;
    if (a >= nv || b >= nv || c >= nv) continue;
    const nx = tn[t * 3] as number;
    const ny = tn[t * 3 + 1] as number;
    const nz = tn[t * 3 + 2] as number;
    if (nx * nx + ny * ny + nz * nz < 0.25) continue; // stored normal missing or degenerate
    const e1x = (p[b * 3] as number) - (p[a * 3] as number);
    const e1y = (p[b * 3 + 1] as number) - (p[a * 3 + 1] as number);
    const e1z = (p[b * 3 + 2] as number) - (p[a * 3 + 2] as number);
    const e2x = (p[c * 3] as number) - (p[a * 3] as number);
    const e2y = (p[c * 3 + 1] as number) - (p[a * 3 + 1] as number);
    const e2z = (p[c * 3 + 2] as number) - (p[a * 3 + 2] as number);
    const cx = e1y * e2z - e1z * e2y;
    const cy = e1z * e2x - e1x * e2z;
    const cz = e1x * e2y - e1y * e2x;
    if (cx * cx + cy * cy + cz * cz < 1e-18) continue; // zero-area triangle has no winding
    total++;
    if (cx * nx + cy * ny + cz * nz < 0) mismatched++;
  }
  return { total, mismatched };
}

interface ModelBuild {
  b: GltfBuilder;
  mats: MaterialFactory;
  diags: Diagnostic[];
  /** bind-pose world matrix per pivot; empty without a hierarchy */
  world: Mat4[];
  pivotCount: number;
  /** running totals for the model-level winding self-check */
  windingTotal: number;
  windingMismatched: number;
  /** skin, created on first use */
  skin?: number;
  skinFor: () => number;
}

function sanitize(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

/** Per-mesh accessor cache so primitives share vertex data. */
interface MeshAccessors {
  position: number;
  normal?: number;
  uv: Map<Float32Array, number>;
  color: Map<Uint8Array, number>;
  joints?: number;
  weights?: number;
}

function buildMesh(m: ModelBuild, mesh: W3dMesh, skinned: boolean): number | undefined {
  const { b, mats, diags } = m;
  const nv = Math.floor(mesh.positions.length / 3);
  const nt = Math.floor(mesh.indices.length / 3);
  if (nv === 0 || nt === 0) {
    diags.push(diagInfo('empty-mesh', `${mesh.fullName} has no geometry`));
    return undefined;
  }

  // --- vertex data (skins are stored in bone space and are moved into model space here) ---
  const pos = new Float32Array(nv * 3);
  let normals: Float32Array | undefined = mesh.normals.length === nv * 3 ? new Float32Array(nv * 3) : undefined;
  if (!normals) diags.push(diagWarning('missing-normals', `${mesh.fullName}: ${mesh.normals.length / 3} normals for ${nv} vertices; NORMAL omitted`));
  let badBones = 0;
  let nonFinite = 0;
  let zeroNormals = 0;
  const bones = skinned ? new Uint16Array(nv) : undefined;
  for (let v = 0; v < nv; v++) {
    let p: [number, number, number] = [sanitize(mesh.positions[v * 3] as number), sanitize(mesh.positions[v * 3 + 1] as number), sanitize(mesh.positions[v * 3 + 2] as number)];
    if (!Number.isFinite(mesh.positions[v * 3]) || !Number.isFinite(mesh.positions[v * 3 + 1]) || !Number.isFinite(mesh.positions[v * 3 + 2])) nonFinite++;
    let n: [number, number, number] | undefined = normals
      ? [sanitize(mesh.normals[v * 3] as number), sanitize(mesh.normals[v * 3 + 1] as number), sanitize(mesh.normals[v * 3 + 2] as number)]
      : undefined;
    if (skinned && bones) {
      let bone = (mesh.vertexBones as Uint16Array)[v] as number;
      if (bone >= m.pivotCount) {
        badBones++;
        bone = 0;
      }
      bones[v] = bone;
      const world = m.world[bone] as Mat4;
      p = mat4TransformPoint(world, p);
      if (n) n = mat4TransformDirection(world, n);
    }
    pos.set(p, v * 3);
    if (n && normals) {
      const len = Math.hypot(n[0], n[1], n[2]);
      if (len > 1e-12) normals.set([n[0] / len, n[1] / len, n[2] / len], v * 3);
      else {
        zeroNormals++;
        normals.set([0, 0, 1], v * 3);
      }
    }
  }
  if (badBones) diags.push(diagWarning('bone-out-of-range', `${mesh.fullName}: ${badBones} vertices reference a bone outside the hierarchy; bound to the root`));
  if (nonFinite) diags.push(diagWarning('non-finite-vertex', `${mesh.fullName}: ${nonFinite} vertices had NaN or infinite coordinates; set to 0`));
  if (zeroNormals) diags.push(diagInfo('degenerate-normals', `${mesh.fullName}: ${zeroNormals} zero-length normals replaced by +Z`));

  const acc: MeshAccessors = {
    position: b.accessor(pos, 'VEC3', { target: 'vertex', minMax: true }),
    uv: new Map(),
    color: new Map(),
  };
  if (normals) acc.normal = b.accessor(normals, 'VEC3', { target: 'vertex' });
  if (bones) {
    const joints = new Uint16Array(nv * 4);
    const weights = new Float32Array(nv * 4);
    for (let v = 0; v < nv; v++) {
      joints[v * 4] = bones[v] as number;
      weights[v * 4] = 1;
    }
    acc.joints = b.accessor(joints, 'VEC4', { target: 'vertex' });
    acc.weights = b.accessor(weights, 'VEC4', { target: 'vertex' });
  }

  const uvAccessor = (uv: Float32Array): number => {
    const known = acc.uv.get(uv);
    if (known !== undefined) return known;
    const data = new Float32Array(nv * 2);
    for (let v = 0; v < nv; v++) {
      data[v * 2] = sanitize(uv[v * 2] as number);
      const t = sanitize(uv[v * 2 + 1] as number);
      data[v * 2 + 1] = FLIP_V ? 1 - t : t;
    }
    const a = b.accessor(data, 'VEC2', { target: 'vertex' });
    acc.uv.set(uv, a);
    return a;
  };
  const colorAccessor = (dcg: Uint8Array): number => {
    const known = acc.color.get(dcg);
    if (known !== undefined) return known;
    const a = b.accessor(dcg, 'VEC4', { target: 'vertex', normalized: true });
    acc.color.set(dcg, a);
    return a;
  };

  // --- primitives ---
  const primitives: GltfPrimitive[] = [];
  const noteOnce = new Set<string>();
  const once = (key: string, d: Diagnostic) => {
    if (noteOnce.has(key)) return;
    noteOnce.add(key);
    diags.push(d);
  };
  const pass0 = mesh.passes[0];
  const baseUv = pass0?.stages[0]?.texcoords;
  const passList = mesh.passes.length ? mesh.passes : [undefined];
  let badIndex = 0;
  passList.forEach((pass, passIndex) => {
    const stage0 = pass?.stages[0];
    if (pass && pass.stages.length > 1) once(`stage1:${passIndex}`, diagInfo('stage1-ignored', `${mesh.fullName}: pass ${passIndex} has a second texture stage; ignored`));
    const uv = stage0?.texcoords && stage0.texcoords.length >= nv * 2 ? stage0.texcoords : baseUv && baseUv.length >= nv * 2 ? baseUv : undefined;
    const dcg = pass?.dcg && pass.dcg.length === nv * 4 ? pass.dcg : undefined;

    const groups = new Map<string, { sid: number; vmid: number; tid: number; tris: number[] }>();
    for (let t = 0; t < nt; t++) {
      const i0 = mesh.indices[t * 3] as number;
      const i1 = mesh.indices[t * 3 + 1] as number;
      const i2 = mesh.indices[t * 3 + 2] as number;
      if (i0 >= nv || i1 >= nv || i2 >= nv) {
        badIndex++;
        continue;
      }
      const sids = pass?.shaderIds;
      const sid = !sids || sids.length === 0 ? -1 : sids.length === 1 ? (sids[0] as number) : ((sids[t] as number | undefined) ?? -1);
      const vids = pass?.vertexMaterialIds;
      const vmid = !vids || vids.length === 0 ? -1 : vids.length === 1 ? (vids[0] as number) : ((vids[i0] as number | undefined) ?? -1);
      const tids = stage0?.textureIds;
      const tid = !tids || tids.length === 0 ? -1 : tids.length === 1 ? (tids[0] as number) : ((tids[t] as number | undefined) ?? -1);
      const key = `${sid},${vmid},${tid}`;
      let g = groups.get(key);
      if (!g) {
        g = { sid, vmid, tid, tris: [] };
        groups.set(key, g);
      }
      g.tris.push(i0, i1, i2);
    }
    for (const g of groups.values()) {
      const shader = g.sid >= 0 ? mesh.shaders[g.sid] : undefined;
      const vm = g.vmid >= 0 ? mesh.vertexMaterials[g.vmid] : undefined;
      const texture = g.tid >= 0 && g.tid !== 0xffffffff ? mesh.textures[g.tid] : undefined;
      if (passIndex > 0) {
        // Extra passes only matter when they add something: a non-opaque shader on UV-mapped coordinates.
        if (isOpaqueShader(shader)) {
          once(`skip-opaque:${passIndex}`, diagInfo('pass-skipped:opaque', `${mesh.fullName}: pass ${passIndex} is opaque; ignored`));
          continue;
        }
        const mapping = stage0Mapping(vm);
        if (!mappingUsesUv(mapping)) {
          once(`skip-map:${passIndex}:${mapping}`, diagInfo(`pass-skipped:0x${mapping.toString(16)}`, `${mesh.fullName}: pass ${passIndex} generates texture coordinates; ignored`));
          continue;
        }
      }
      const material = mats.get({ meshName: mesh.fullName, twoSided: mesh.isTwoSided, shader, vm, texture, hasUv: uv !== undefined, pass: passIndex });
      const indexData = nv <= 65535 ? Uint16Array.from(g.tris) : Uint32Array.from(g.tris);
      const attributes: Record<string, number> = { POSITION: acc.position };
      if (acc.normal !== undefined) attributes.NORMAL = acc.normal;
      if (uv) attributes.TEXCOORD_0 = uvAccessor(uv);
      if (dcg) attributes.COLOR_0 = colorAccessor(dcg);
      if (acc.joints !== undefined && acc.weights !== undefined) {
        attributes.JOINTS_0 = acc.joints;
        attributes.WEIGHTS_0 = acc.weights;
      }
      const prim: GltfPrimitive = { attributes, indices: b.accessor(indexData, 'SCALAR', { target: 'index' }), material };
      primitives.push(prim);
    }
  });
  if (badIndex) diags.push(diagWarning('bad-triangle-index', `${mesh.fullName}: ${badIndex} triangle(s) reference vertices past the end and were dropped`));
  if (primitives.length === 0) return undefined;

  // Skins are stored in bone space, so measure them where they end up (bind pose, model space).
  const winding = measureWinding(mesh, pos);
  m.windingTotal += winding.total;
  m.windingMismatched += winding.mismatched;
  if (winding.total > 0 && winding.mismatched / winding.total > WINDING_MISMATCH_LIMIT) {
    diags.push(diagWarning('winding-mismatch', `${mesh.fullName}: ${winding.mismatched} of ${winding.total} triangles disagree with their stored normals`));
  }
  return b.mesh({ name: mesh.fullName, primitives });
}

function uniqueName(base: string, used: Set<string>): string {
  let name = base;
  let n = 1;
  while (used.has(name)) name = `${base}#${n++}`;
  used.add(name);
  return name;
}

interface ModelSource {
  key: string;
  hlod: W3dHlod | undefined;
}

function convertModel(file: W3dFile, src: ModelSource, lookup: HierarchyLookup, opts: ConvertOptions): ConvertedModel {
  const { key, hlod } = src;
  const diags: Diagnostic[] = [];
  const failed = (info: ModelInfo): ConvertedModel => ({ info, glb: new Uint8Array(0), textureNames: [], diagnostics: diags });
  const emptyInfo: ModelInfo = { key, asset: `models/${key}.glb`, hierarchy: null, bones: [], subObjects: [] };

  // --- the top LOD names the sub-objects ---
  const topLod = hlod ? hlod.lods[hlod.lods.length - 1] : undefined;
  if (hlod && !topLod) {
    diags.push(diagError('hlod-without-lods', `${hlod.name} has no LOD arrays`));
    return failed(emptyInfo);
  }
  const meshByName = new Map<string, W3dMesh>();
  for (const m of file.meshes) {
    const k = m.fullName.toLowerCase();
    if (!meshByName.has(k)) meshByName.set(k, m);
  }
  const boxByName = new Map<string, true>();
  for (const bx of file.boxes) boxByName.set(bx.name.toLowerCase(), true);

  interface Entry {
    fullName: string;
    boneIndex: number;
    mesh?: W3dMesh;
    box: boolean;
  }
  const entries: Entry[] = [];
  if (topLod) {
    for (const s of topLod.subObjects) {
      const mesh = meshByName.get(s.name.toLowerCase());
      if (mesh) entries.push({ fullName: s.name, boneIndex: s.boneIndex, mesh, box: false });
      else if (boxByName.has(s.name.toLowerCase())) entries.push({ fullName: s.name, boneIndex: s.boneIndex, box: true });
      else diags.push(diagWarning('missing-subobject-mesh', `${key}: sub-object ${JSON.stringify(s.name)} is neither a mesh nor a box in this file`));
    }
  } else {
    diags.push(diagWarning('no-hlod', `${key}: no HLOD in the file; every mesh becomes a root-level rigid node`));
    for (const m of file.meshes) entries.push({ fullName: m.fullName, boneIndex: 0, mesh: m, box: false });
  }

  // --- hierarchy ---
  let hierarchy: W3dHierarchy | undefined;
  const hierarchyName = hlod?.hierarchyName ?? '';
  if (hlod && hierarchyName !== '') {
    hierarchy = lookup(hierarchyName);
    if (hierarchy && hierarchy.pivots.length === 0) hierarchy = undefined;
  }
  if (hlod && hierarchyName !== '' && !hierarchy) {
    if (entries.every((e) => e.boneIndex === 0)) {
      diags.push(diagWarning('missing-hierarchy', `${key}: hierarchy ${hierarchyName} not found; every sub-object is on bone 0, converted rigidly`));
    } else {
      diags.push(diagError('missing-hierarchy', `${key}: hierarchy ${hierarchyName} not found and sub-objects use other bones`));
      return failed(emptyInfo);
    }
  } else if (hlod && hierarchyName === '' && entries.some((e) => e.boneIndex !== 0)) {
    diags.push(diagError('missing-hierarchy', `${key}: HLOD names no hierarchy but sub-objects use other bones`));
    return failed(emptyInfo);
  }

  // --- glb skeleton ---
  const b = new GltfBuilder({ generator: opts.generator });
  const rootNode = b.node({ name: key, rotation: ZUP_TO_YUP });
  const mats = new MaterialFactory(b, opts, diags);
  const used = new Set<string>([key]);
  let pivotNodes: number[] = [];
  let pivotNames: string[] = [];
  let world: Mat4[] = [];
  if (hierarchy) {
    const h = addHierarchyNodes(b, hierarchy, rootNode);
    pivotNodes = h.nodes;
    pivotNames = h.names;
    for (const n of pivotNames) used.add(n);
    world = bindWorldMatrices(hierarchy, diags);
  }
  const model: ModelBuild = {
    b,
    mats,
    diags,
    world,
    windingTotal: 0,
    windingMismatched: 0,
    pivotCount: hierarchy ? hierarchy.pivots.length : 0,
    skinFor: () => {
      if (model.skin !== undefined) return model.skin;
      if (!hierarchy) throw new Error('skin needs a hierarchy');
      const ibm = b.accessor(inverseBindMatrices(world), 'MAT4');
      const rec: { joints: number[]; inverseBindMatrices: number; skeleton?: number; name?: string } = { joints: pivotNodes, inverseBindMatrices: ibm, name: key };
      // `skeleton` must be an ancestor of every joint; pivot 0 is, unless the file has several roots.
      const rooted = hierarchy.pivots.every((_, i) => {
        let cur = i;
        for (let s = 0; s <= hierarchy.pivots.length; s++) {
          if (cur === 0) return true;
          const p = effectiveParent(hierarchy, cur);
          if (p < 0) return false;
          cur = p;
        }
        return false;
      });
      if (rooted) rec.skeleton = pivotNodes[0] as number;
      model.skin = b.skin(rec);
      return model.skin;
    },
  };

  const groupNodes = new Map<number, number>();
  const groupFor = (bone: number): number => {
    let g = groupNodes.get(bone);
    if (g === undefined) {
      g = b.node({ name: uniqueName(`${pivotNames[bone] as string}${MESH_GROUP_SUFFIX}`, used) });
      b.addChild(pivotNodes[bone] as number, g);
      groupNodes.set(bone, g);
    }
    return g;
  };

  const subObjects: ModelSubObject[] = [];
  for (const e of entries) {
    const dot = e.fullName.indexOf('.');
    const name = dot >= 0 ? e.fullName.slice(dot + 1) : e.fullName;
    if (hierarchy && e.boneIndex >= hierarchy.pivots.length) {
      diags.push(diagError('bone-out-of-range', `${key}: sub-object ${e.fullName} is on bone ${e.boneIndex}, hierarchy has ${hierarchy.pivots.length}`));
      continue;
    }
    if (!hierarchy && e.boneIndex !== 0) {
      diags.push(diagError('bone-out-of-range', `${key}: sub-object ${e.fullName} is on bone ${e.boneIndex} but there is no hierarchy`));
      continue;
    }
    if (e.box || !e.mesh) {
      subObjects.push({ name, fullName: e.fullName, node: e.fullName, bone: e.boneIndex, kind: 'box', hiddenByDefault: true });
      continue;
    }
    const mesh = e.mesh;
    const skinned = mesh.isSkin && !!mesh.vertexBones && !!hierarchy;
    if (mesh.isSkin && !skinned) {
      diags.push(diagWarning('skin-as-rigid', `${key}: ${mesh.fullName} is a skin but ${mesh.vertexBones ? 'there is no hierarchy' : 'it has no influences'}; converted rigidly`));
    }
    const meshIndex = buildMesh(model, mesh, skinned);
    const nodeName = uniqueName(mesh.fullName, used);
    const nodeRec: { name: string; mesh?: number; skin?: number; extras: Record<string, unknown> } = {
      name: nodeName,
      extras: { gen: { subObject: name, bone: e.boneIndex, hiddenByDefault: mesh.isHidden } },
    };
    if (meshIndex !== undefined) nodeRec.mesh = meshIndex;
    if (meshIndex !== undefined && skinned) nodeRec.skin = model.skinFor();
    const node = b.node(nodeRec);
    if (skinned || !hierarchy) b.addChild(rootNode, node);
    else b.addChild(groupFor(e.boneIndex), node);
    subObjects.push({ name, fullName: e.fullName, node: nodeName, bone: e.boneIndex, kind: skinned ? 'skin' : 'mesh', hiddenByDefault: mesh.isHidden });
  }
  if (model.windingMismatched > 0) {
    const pct = ((100 * model.windingMismatched) / model.windingTotal).toFixed(2);
    diags.push(diagInfo('winding-check', `${key}: ${model.windingMismatched} of ${model.windingTotal} triangles (${pct}%) disagree with their stored normals`));
  }
  if (subObjects.every((s) => s.kind === 'box')) diags.push(diagWarning('empty-model', `${key}: no renderable sub-objects`));

  b.scene([rootNode], key);
  const glb = b.toGlb();
  const info: ModelInfo = {
    key,
    asset: `models/${key}.glb`,
    hierarchy: hierarchy ? hierarchy.name.toLowerCase() : null,
    bones: hierarchy
      ? hierarchy.pivots.map((p, i) => ({ name: p.name, node: pivotNames[i] as string, parent: effectiveParent(hierarchy, i) }))
      : [{ name: key, node: key, parent: -1 }],
    subObjects,
  };
  return { info, glb, textureNames: mats.textureNames, diagnostics: diags };
}

/**
 * Convert every model and animation in one W3D file.
 *
 * - One model per HLOD (a file without HLODs becomes one rigid-mesh model named after the file).
 *   `ModelInfo.key` is the lowercase FILE STEM, because that is what Object INI references, not the
 *   16-character HLOD name.
 * - One glb per hierarchy for the file's animations; every clip of a file shares the same `asset`.
 * - A model or animation that cannot be converted still appears, with an empty `glb` and an error
 *   diagnostic. Reader diagnostics for the file are in the returned `diagnostics`.
 * - `hierarchies` resolves hierarchies defined in other files; hierarchies in this file win.
 */
export function convertW3dFile(
  file: W3dFile,
  hierarchies: HierarchyLookup,
  opts: ConvertOptions,
): { models: ConvertedModel[]; animations: ConvertedAnimation[]; diagnostics: Diagnostic[] } {
  const stem = fileStem(file.fileName);
  const diagnostics = toDiagnostics(file);
  const local = new Map<string, W3dHierarchy>();
  for (const h of file.hierarchies) local.set(h.name.toLowerCase(), h);
  const lookup: HierarchyLookup = (name) => local.get(name.toLowerCase()) ?? hierarchies(name);

  const models: ConvertedModel[] = [];
  const sources: ModelSource[] = [];
  if (file.hlods.length > 0) {
    const named = file.hlods.findIndex((h) => stem.startsWith(h.name.toLowerCase()) || h.name.toLowerCase() === stem);
    file.hlods.forEach((hlod, i) => {
      const owner = file.hlods.length === 1 || i === (named >= 0 ? named : 0);
      sources.push({ key: owner ? stem : hlod.name.toLowerCase(), hlod });
    });
  } else if (file.meshes.length > 0) {
    sources.push({ key: stem, hlod: undefined });
  }
  for (const s of sources) {
    try {
      models.push(convertModel(file, s, lookup, opts));
    } catch (e) {
      diagnostics.push(diagError('model-convert-failed', `${s.key}: ${e instanceof Error ? e.message : String(e)}`, { file: file.fileName }));
      models.push({ info: { key: s.key, asset: `models/${s.key}.glb`, hierarchy: null, bones: [], subObjects: [] }, glb: new Uint8Array(0), textureNames: [], diagnostics: [] });
    }
  }

  const animations: ConvertedAnimation[] = [];
  const groups = new Map<string, W3dAnimation[]>();
  for (const a of file.animations) {
    const k = a.hierarchyName.toLowerCase();
    const g = groups.get(k);
    if (g) g.push(a);
    else groups.set(k, [a]);
  }
  let groupIndex = 0;
  for (const [, anims] of groups) {
    const first = anims[0] as W3dAnimation;
    const asset = groupIndex === 0 ? `anims/${stem}.glb` : `anims/${stem}-${groupIndex}.glb`;
    const rootName = anims.length === 1 ? first.fullName.toLowerCase() : stem;
    groupIndex++;
    animations.push(...convertAnimationGroup(anims, first.hierarchyName, lookup(first.hierarchyName), asset, rootName, opts.generator, file.truncatedAt !== undefined));
  }
  return { models, animations, diagnostics };
}
