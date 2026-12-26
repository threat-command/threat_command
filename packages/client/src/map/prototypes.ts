// Builds one map-object prototype: the visible meshes of the object's chosen state(s), flattened into ONE static mesh per material
// in object space (Z up, root rotation dropped, because the map's `mapRoot` already converts Z-up to the scene's Y-up), with the house
// colour baked into the cloned materials. Every placement of the prototype is then a thin instance of these meshes.
import {
  AbstractMesh, Color3, Matrix, Mesh, MeshBuilder, Quaternion, StandardMaterial, VertexBuffer, VertexData, Vector3,
  type Material, type Scene, type TransformNode,
} from '@babylonjs/core';
import type { VisualPartV1, VisualStatesV1 } from '@threat-command/packs';
import type { HouseColorizer } from '../render/houseColorApply';
import type { HouseColor } from '../render/houseColor';
import { applyGenFlags } from '../render/materials';
import type { ModelLoader } from '../render/modelLoader';
import { findAttachTarget, findNodeName, resolveHidden, withPrimitiveParents } from '../render/stateLogic';
import { colorlessKeyString, keyString, type PrototypeKey } from './prototypePlan';
import { bestStateIndex } from './stateForMap';

/** 'meshes': drawn. 'placeholder': the build failed and the magenta stand-in is drawn (the viewer's QA mode). 'failed': the build failed and nothing is drawn (the game: EA draws nothing for an
 * object it cannot draw). 'nothing': nothing to draw by design (a `None` draw module, no model for the state, every sub-object hidden). */
export type PrototypeKind = 'meshes' | 'placeholder' | 'failed' | 'nothing';

export interface Prototype {
  key: PrototypeKey;
  keyString: string;
  /** Set when no part of the object takes a house colour: the prototype is then shared by every colour. */
  colorlessKey: string | null;
  kind: PrototypeKind;
  meshes: Mesh[];
  triangles: number;
  /** Why nothing is drawn ('none-renderer', 'unsupported-renderer', 'no-model') or what went wrong. */
  notes: string[];
  /** The object is drawn by a tree renderer (`W3DTreeDraw`): the look pass sways its instances (WP-B, `render/sway.ts`). */
  tree?: boolean;
}

const S = Math.SQRT1_2;
/** The rotation every glb root carries (W3D Z-up to glTF Y-up). Its inverse takes a mesh back to object space. */
const Z_UP_TO_Y_UP = new Quaternion(-S, 0, 0, S).toRotationMatrix(new Matrix());
const Y_UP_TO_Z_UP = Z_UP_TO_Y_UP.clone().invert();

export interface BuilderDeps {
  scene: Scene;
  loader: ModelLoader;
  colorizer: HouseColorizer;
  /** The object's visual states (from the skin pack), or null when the pack has none for it. */
  visualStates(objectId: string): Promise<VisualStatesV1 | null>;
  /** Draw the magenta wireframe stand-in for an object whose build fails (the viewer, for QA). The game leaves it off: the failure is counted in the diagnostics and nothing is drawn. */
  drawStandIns?: boolean;
}

interface PartInstance { def: VisualPartV1; root: TransformNode; modelRoot: TransformNode | null; nodes: Map<string, TransformNode>; dispose(): void }

export async function buildPrototype(deps: BuilderDeps, key: PrototypeKey, activeConditions: ReadonlySet<string>): Promise<Prototype> {
  const result: Prototype = { key, keyString: keyString(key), colorlessKey: null, kind: 'nothing', meshes: [], triangles: 0, notes: [] };
  let states: VisualStatesV1 | null;
  try { states = await deps.visualStates(key.objectId); } catch (e) {
    return placeholder(deps, result, `visual states: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!states) return placeholder(deps, result, 'no visual states in the pack');

  const instances: PartInstance[] = [];
  const materials = new Map<Material, { mat: Material; usesColor: boolean }>();
  let sawRenderable = false;
  let colorSensitive = false;
  try {
    // 1. instantiate each part's chosen state
    for (const def of states.parts) {
      if (def.renderer === 'none') { result.notes.push(`${def.key}: none-renderer`); continue; }
      if (def.renderer !== 'model' && def.renderer !== 'tree') { result.notes.push(`${def.key}: ${def.renderer === 'unsupported' ? 'unsupported-renderer' : `${def.renderer}-renderer`}`); continue; }
      const index = bestStateIndex(def, activeConditions);
      const state = index < 0 ? undefined : def.states[index];
      if (!state || state.model === null) { result.notes.push(`${def.key}: no-model`); continue; }
      sawRenderable = true;
      if (def.renderer === 'tree') result.tree = true;
      if (!(await deps.loader.has(state.model))) throw new Error(`model not in pack: ${state.model}`);
      const container = await deps.loader.container(state.model);
      const inst = container.instantiateModelsToScene((n) => n, true);
      const root = inst.rootNodes[0] as TransformNode;
      root.setEnabled(true);
      const nodes = new Map<string, TransformNode>();
      const subObjects: string[] = [];
      const flags = deps.loader.flags(container);
      for (const n of root.getDescendants(false)) {
        const tn = n as TransformNode;
        if (!nodes.has(tn.name)) nodes.set(tn.name, tn);
        if (n instanceof AbstractMesh && n.getTotalVertices() > 0) {
          subObjects.push(n.name);
          const mat = n.material;
          if (mat && !materials.has(mat)) {
            const f = flags.get(mat.name);
            const takesColor = !!f?.teamColor && def.teamColor;
            materials.set(mat, { mat, usesColor: takesColor });
            if (f) applyGenFlags(mat, f, []); // blend / depth-write; UV scrolling is not animated on static map objects
            if (takesColor) {
              colorSensitive = true;
              if (key.color !== null) await deps.colorizer.apply(mat, f.teamColor as 'mesh' | 'texture', key.color, def.teamColor);
            }
          }
        }
      }
      const { hide } = resolveHidden(withPrimitiveParents(subObjects), state.hiddenNodes);
      for (const name of hide) nodes.get(name)?.setEnabled(false);
      instances.push({ def, root, modelRoot: (root.getChildren(undefined, true)[0] as TransformNode | undefined) ?? null, nodes, dispose: () => inst.dispose() });
    }

    // 2. attach parts to bones of other parts (a flag on a pole, a turret on a hull)
    for (const p of instances) {
      if (!p.def.attachTo) continue;
      const target = findAttachTarget(
        instances.map((x) => x.def), p.def.key,
        (partKey, bone) => { const t = instances.find((x) => x.def.key === partKey); return t ? findNodeName(t.nodes.keys(), bone) : undefined; },
      );
      if (!target || !target.ok) { result.notes.push(`${p.def.key}: ${target && !target.ok ? target.reason : 'attach failed'}`); continue; }
      const bone = instances.find((x) => x.def.key === target.targetPart)?.nodes.get(target.bone);
      if (!bone) continue;
      p.root.parent = bone;
      p.root.position.setAll(0);
      if (p.modelRoot) { p.modelRoot.rotationQuaternion = null; p.modelRoot.rotation.setAll(0); }
    }

    // 3. flatten everything visible into one mesh per material
    const groups = new Map<Material, Group>();
    for (const p of instances) {
      for (const n of p.root.getDescendants(false)) {
        if (!(n instanceof AbstractMesh) || n.getTotalVertices() === 0 || !n.isEnabled(true) || !n.material) continue;
        let g = groups.get(n.material);
        if (!g) { g = { positions: [], normals: [], uvs: [], indices: [], vertexCount: 0 }; groups.set(n.material, g); }
        appendMesh(g, n as Mesh);
      }
    }
    result.colorlessKey = colorSensitive ? null : colorlessKeyString(key);
    for (const [material, g] of groups) {
      if (g.indices.length === 0) continue;
      const vd = new VertexData();
      vd.positions = Float32Array.from(g.positions);
      vd.normals = Float32Array.from(g.normals);
      if (g.uvs.length === g.vertexCount * 2) vd.uvs = Float32Array.from(g.uvs);
      vd.indices = Uint32Array.from(g.indices);
      const mesh = new Mesh(`proto:${result.keyString}:${material.name}`, deps.scene);
      vd.applyToMesh(mesh);
      mesh.material = material;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = false;
      result.meshes.push(mesh);
      result.triangles += g.indices.length / 3;
    }
    for (const p of instances) p.dispose();
    instances.length = 0;
  } catch (e) {
    for (const p of instances) { try { p.dispose(); } catch { /* already gone */ } }
    return placeholder(deps, result, e instanceof Error ? e.message : String(e));
  }

  if (result.meshes.length > 0) result.kind = 'meshes';
  else if (!sawRenderable) result.kind = 'nothing';
  else if (deps.drawStandIns === true) return placeholder(deps, result, 'every mesh of the chosen states is hidden or empty');
  else { result.kind = 'nothing'; result.notes.push('states: all-hidden'); } // a state that hides every sub-object draws nothing, as in EA
  return result;
}

export interface Group { positions: number[]; normals: number[]; uvs: number[]; indices: number[]; vertexCount: number }

/** Appends one mesh to a group in object space (Z up), applying the mesh's world transform, skinning at the rest pose, and winding fix-up. */
export function appendMesh(g: Group, mesh: Mesh): void {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const nor = mesh.getVerticesData(VertexBuffer.NormalKind);
  const uv = mesh.getVerticesData(VertexBuffer.UVKind);
  const idx = mesh.getIndices();
  if (!pos || !idx) return;
  const n = pos.length / 3;
  const skinned = skinAtRest(mesh, pos, nor);
  const world = mesh.computeWorldMatrix(true);
  const m = world.multiply(Y_UP_TO_Z_UP);
  const flip = m.determinant() < 0;
  const base = g.vertexCount;
  const v = new Vector3();
  for (let i = 0; i < n; i++) {
    Vector3.TransformCoordinatesFromFloatsToRef(skinned.pos[i * 3] as number, skinned.pos[i * 3 + 1] as number, skinned.pos[i * 3 + 2] as number, m, v);
    g.positions.push(v.x, v.y, v.z);
    if (skinned.nor) {
      Vector3.TransformNormalFromFloatsToRef(skinned.nor[i * 3] as number, skinned.nor[i * 3 + 1] as number, skinned.nor[i * 3 + 2] as number, m, v);
      v.normalize();
      g.normals.push(v.x, v.y, v.z);
    } else g.normals.push(0, 0, 1);
    if (uv) g.uvs.push(uv[i * 2] as number, uv[i * 2 + 1] as number);
    else g.uvs.push(0, 0);
  }
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const a = (idx[i] as number) + base, b = (idx[i + 1] as number) + base, c = (idx[i + 2] as number) + base;
    if (flip) g.indices.push(a, c, b); else g.indices.push(a, b, c);
  }
  g.vertexCount += n;
}

/** Positions and normals after the mesh's skeleton at its current (rest) pose; unchanged for a rigid mesh. */
function skinAtRest(mesh: Mesh, pos: ArrayLike<number>, nor: ArrayLike<number> | null): { pos: ArrayLike<number>; nor: ArrayLike<number> | null } {
  const sk = mesh.skeleton;
  const ji = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
  const jw = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind);
  if (!sk || !ji || !jw) return { pos, nor };
  sk.prepare(true);
  const b = sk.getTransformMatrices(mesh);
  const n = pos.length / 3;
  const outP = new Float32Array(pos.length);
  const outN = nor ? new Float32Array(nor.length) : null;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3] as number, y = pos[i * 3 + 1] as number, z = pos[i * 3 + 2] as number;
    const nx = nor ? (nor[i * 3] as number) : 0, ny = nor ? (nor[i * 3 + 1] as number) : 0, nz = nor ? (nor[i * 3 + 2] as number) : 0;
    let wsum = 0;
    let px = 0, py = 0, pz = 0, qx = 0, qy = 0, qz = 0;
    for (let k = 0; k < 4; k++) {
      const w = jw[i * 4 + k] as number;
      if (w === 0) continue;
      wsum += w;
      const o = (ji[i * 4 + k] as number) * 16;
      px += w * (x * (b[o] as number) + y * (b[o + 4] as number) + z * (b[o + 8] as number) + (b[o + 12] as number));
      py += w * (x * (b[o + 1] as number) + y * (b[o + 5] as number) + z * (b[o + 9] as number) + (b[o + 13] as number));
      pz += w * (x * (b[o + 2] as number) + y * (b[o + 6] as number) + z * (b[o + 10] as number) + (b[o + 14] as number));
      qx += w * (nx * (b[o] as number) + ny * (b[o + 4] as number) + nz * (b[o + 8] as number));
      qy += w * (nx * (b[o + 1] as number) + ny * (b[o + 5] as number) + nz * (b[o + 9] as number));
      qz += w * (nx * (b[o + 2] as number) + ny * (b[o + 6] as number) + nz * (b[o + 10] as number));
    }
    if (wsum === 0) { px = x; py = y; pz = z; qx = nx; qy = ny; qz = nz; }
    outP[i * 3] = px; outP[i * 3 + 1] = py; outP[i * 3 + 2] = pz;
    if (outN) { outN[i * 3] = qx; outN[i * 3 + 1] = qy; outN[i * 3 + 2] = qz; }
  }
  return { pos: outP, nor: outN };
}

/** The M1 magenta stand-in, as a mesh that can be thin-instanced: a wireframe cube 8 units on a side standing on the ground (Z up). */
function placeholder(deps: BuilderDeps, base: Prototype, note: string): Prototype {
  const scene = deps.scene;
  if (deps.drawStandIns !== true) return { ...base, kind: 'failed', colorlessKey: colorlessKeyString(base.key), notes: [...base.notes, note] };
  const box = MeshBuilder.CreateBox(`proto:${base.keyString}:placeholder`, { size: 8 }, scene);
  box.bakeTransformIntoVertices(Matrix.Translation(0, 0, 4));
  const mat = new StandardMaterial(`proto:${base.keyString}:placeholderMat`, scene);
  mat.wireframe = true;
  mat.emissiveColor = new Color3(1, 0, 1);
  mat.disableLighting = true;
  box.material = mat;
  box.isPickable = false;
  return { ...base, kind: 'placeholder', meshes: [box], triangles: 12, colorlessKey: colorlessKeyString(base.key), notes: [...base.notes, note] };
}
