import { field, readW3d } from '@threat-command/formats';
import type { IniBlock, IniDocument, Vfs, W3dFile, W3dMesh } from '@threat-command/formats';
import type { BridgeTemplateV0, RoadTypesV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { diagWarning } from '../diagnostics';
import { fromIniDiagnostic, readIni } from '../ini/iniFiles';
import { resolveModel, resolveTexture } from '../source/assetPaths';
import { textureKey } from '../convert/textures';
import { f32 } from './floats';
import { parseColor } from './water';

/*
 * Roads.ini -> zh-maps/roads.json (Milestone 3b; EA `TerrainRoadCollection`, INITerrainRoad.cpp, INITerrainBridge.cpp).
 *
 * `Road <name>` and `Bridge <name>` find the template of that name (exact, case-sensitive in EA) or create one that starts as a copy of
 * `DefaultRoad` / `DefaultBridge`; a repeated block overlays the earlier one field by field. Stock has neither default.
 * Road and bridge ids are `zh.<Name>`. A map object whose name is not a template is not a road or a bridge (EA ignores it).
 *
 * A bridge's width comes from its model, not the INI (`W3DBridge::load`): the y extent of the `BRIDGE_LEFT` mesh in model space
 * (the mesh's vertices through its pivot's world transform), times `BridgeScale`. It is written as `minY` / `maxY` so the sim
 * needs no model.
 */

export const ROADS_FILE = 'zh-maps/roads.json';
const ROAD_FILES = ['data/ini/default/roads.ini', 'data/ini/roads.ini'];

export async function loadRoadDocs(vfs: Vfs): Promise<IniDocument[]> {
  const docs: IniDocument[] = [];
  for (const path of ROAD_FILES) {
    const doc = await readIni(vfs, path);
    if (doc) docs.push(doc);
  }
  return docs;
}

const num = (b: IniBlock, key: string): number | undefined => {
  const v = field(b, key)?.values[0];
  if (v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const text = (b: IniBlock, key: string): string | undefined => {
  const v = field(b, key)?.values[0];
  return v === undefined || v === '' ? undefined : v;
};

interface RoadDef { name: string; texture?: string; width?: number; widthInTexture?: number }
interface BridgeDef {
  name: string; scale?: number; radarColor?: [number, number, number];
  model?: string; modelDamaged?: string; modelReallyDamaged?: string; modelBroken?: string;
  tower?: [string?, string?, string?, string?]; scaffold?: string; scaffoldSupport?: string; effectsHeight?: number; numFx?: number;
}

export interface RoadDefs { roads: RoadDef[]; bridges: BridgeDef[]; diagnostics: Diagnostic[] }

export function parseRoadDocs(docs: readonly IniDocument[]): RoadDefs {
  const diagnostics: Diagnostic[] = [];
  const roads = new Map<string, RoadDef>();
  const bridges = new Map<string, BridgeDef>();
  for (const doc of docs) {
    for (const d of doc.diagnostics) diagnostics.push(fromIniDiagnostic(d));
    for (const block of doc.blocks) {
      const type = block.type.toLowerCase();
      if (type !== 'road' && type !== 'bridge') continue;
      const name = block.args[0];
      if (name === undefined) {
        diagnostics.push(diagWarning('road-without-name', `${block.type} block has no name`, { file: doc.file, line: block.line }));
        continue;
      }
      if (type === 'road') {
        const def = roads.get(name) ?? { ...(roads.get('DefaultRoad') ?? {}), name };
        roads.set(name, def);
        const tex = text(block, 'Texture'); if (tex !== undefined) def.texture = tex;
        const w = num(block, 'RoadWidth'); if (w !== undefined) def.width = w;
        const wt = num(block, 'RoadWidthInTexture'); if (wt !== undefined) def.widthInTexture = wt;
      } else {
        const def = bridges.get(name) ?? { ...(bridges.get('DefaultBridge') ?? {}), name };
        bridges.set(name, def);
        const s = num(block, 'BridgeScale'); if (s !== undefined) def.scale = s;
        const rc = field(block, 'RadarColor'); if (rc) { const c = parseColor(rc.values, false); if (c) def.radarColor = c; }
        const m = text(block, 'BridgeModelName'); if (m !== undefined) def.model = m;
        const md = text(block, 'BridgeModelNameDamaged'); if (md !== undefined) def.modelDamaged = md;
        const mr = text(block, 'BridgeModelNameReallyDamaged'); if (mr !== undefined) def.modelReallyDamaged = mr;
        const mb = text(block, 'BridgeModelNameBroken'); if (mb !== undefined) def.modelBroken = mb;
        const tw = (def.tower ?? []).slice() as NonNullable<BridgeDef['tower']>;
        const keys = ['TowerObjectNameFromLeft', 'TowerObjectNameFromRight', 'TowerObjectNameToLeft', 'TowerObjectNameToRight'];
        keys.forEach((k, i) => { const v = text(block, k); if (v !== undefined) tw[i] = v; });
        def.tower = tw;
        const sc = text(block, 'ScaffoldObjectName'); if (sc !== undefined) def.scaffold = sc;
        const ss = text(block, 'ScaffoldSupportObjectName'); if (ss !== undefined) def.scaffoldSupport = ss;
        const eh = num(block, 'TransitionEffectsHeight'); if (eh !== undefined) def.effectsHeight = eh;
        const nf = num(block, 'NumFXPerType'); if (nf !== undefined) def.numFx = nf;
      }
    }
  }
  return { roads: [...roads.values()], bridges: [...bridges.values()], diagnostics };
}

/** Exact name first, then case-insensitive (EA compares exactly; map files agree with the INI in stock). */
export function findByName<T extends { name: string }>(defs: readonly T[], name: string): T | undefined {
  return defs.find((d) => d.name === name) ?? defs.find((d) => d.name.toLowerCase() === name.toLowerCase());
}

// ── bridge model extents ──────────────────────────────────────────────────────────────────────

/** World transform of a pivot: rotation (x, y, z, w) and translation composed up the parent chain. */
function pivotWorld(file: W3dFile, hierarchyName: string, index: number): { r: [number, number, number, number]; t: [number, number, number] } {
  const h = file.hierarchies.find((x) => x.name.toLowerCase() === hierarchyName.toLowerCase()) ?? file.hierarchies[0];
  const chain: number[] = [];
  for (let i = index; i >= 0 && h !== undefined;) { chain.push(i); i = h.pivots[i]!.parent; }
  let r: [number, number, number, number] = [0, 0, 0, 1];
  let t: [number, number, number] = [0, 0, 0];
  for (const i of chain.reverse()) {
    const p = h!.pivots[i]!;
    const q = p.rotation as unknown as [number, number, number, number];
    // t' = t + R * p.t ; r' = r * q
    const pt = rotate(r, p.translation as unknown as [number, number, number]);
    t = [t[0] + pt[0], t[1] + pt[1], t[2] + pt[2]];
    r = qmul(r, q);
  }
  return { r, t };
}
function qmul(a: [number, number, number, number], b: [number, number, number, number]): [number, number, number, number] {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
function rotate(q: [number, number, number, number], v: [number, number, number]): [number, number, number] {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}

/** `W3DBridge::load`: the y extent of the `<model>.BRIDGE_LEFT` mesh through its pivot, in model units; null when the model has no such mesh. */
export function bridgeYExtent(bytes: Uint8Array, modelName: string): { minY: number; maxY: number } | null {
  const file = readW3d(bytes, modelName);
  const wanted = `${modelName}.bridge_left`.toLowerCase();
  const mesh: W3dMesh | undefined = file.meshes.find((m) => m.fullName.toLowerCase().startsWith(wanted));
  if (mesh === undefined) return null;
  let pivot = -1;
  const hlod = file.hlods[0];
  if (hlod !== undefined) {
    for (const lod of hlod.lods) for (const s of lod.subObjects) if (s.name.toLowerCase().startsWith(wanted)) pivot = s.boneIndex;
  }
  const hierarchyName = hlod?.hierarchyName ?? '';
  const world = pivot >= 0 ? pivotWorld(file, hierarchyName, pivot) : { r: [0, 0, 0, 1] as [number, number, number, number], t: [0, 0, 0] as [number, number, number] };
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const v = rotate(world.r, [mesh.positions[i]!, mesh.positions[i + 1]!, mesh.positions[i + 2]!]);
    const y = v[1] + world.t[1];
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return Number.isFinite(minY) ? { minY, maxY } : null;
}

// ── the document ──────────────────────────────────────────────────────────────────────────────

const modelPath = (vfs: Vfs, language: string, name: string | undefined): string | null => {
  if (name === undefined || resolveModel(vfs, name, language) === undefined) return null;
  return `models/${name.replace(/\.w3d$/i, '').toLowerCase()}.glb`;
};

export interface RoadsBuild {
  file: RoadTypesV0;
  /** texture names (as the INI writes them) the roads use that resolve, in first-use order */
  textureNames: string[];
  diagnostics: Diagnostic[];
}

export async function buildRoadTypes(defs: RoadDefs, vfs: Vfs, language: string, readModel: (vfs: Vfs, name: string) => Promise<Uint8Array | null>): Promise<RoadsBuild> {
  const diagnostics: Diagnostic[] = [...defs.diagnostics];
  const textureNames: string[] = [];
  const roads: RoadTypesV0['roads'] = [];
  for (const r of defs.roads) {
    if (r.name === 'DefaultRoad') continue;
    let texture: string | null = null;
    if (r.texture !== undefined) {
      if (resolveTexture(vfs, r.texture, language) === undefined) {
        diagnostics.push(diagWarning('missing-road-texture', `Road ${r.name}: texture ${r.texture} is not in the game data`));
      } else {
        if (!textureNames.some((n) => textureKey(n) === textureKey(r.texture!))) textureNames.push(r.texture);
        texture = `textures/${textureKey(r.texture)}.png`;
      }
    }
    roads.push({ id: `zh.${r.name}`, texture, width: f32(r.width ?? 0), widthInTexture: f32(r.widthInTexture ?? 0) });
  }
  const bridges: BridgeTemplateV0[] = [];
  for (const b of defs.bridges) {
    if (b.name === 'DefaultBridge') continue;
    const models = {
      pristine: modelPath(vfs, language, b.model),
      damaged: modelPath(vfs, language, b.modelDamaged),
      reallyDamaged: modelPath(vfs, language, b.modelReallyDamaged),
      broken: modelPath(vfs, language, b.modelBroken),
    };
    let ext: { minY: number; maxY: number } | null = null;
    if (b.model !== undefined) {
      const bytes = await readModel(vfs, b.model);
      if (bytes !== null) ext = bridgeYExtent(bytes, b.model);
      if (ext === null) diagnostics.push(diagWarning('bridge-model-unreadable', `Bridge ${b.name}: model ${b.model} has no BRIDGE_LEFT mesh; its width is unknown`));
    }
    const t = b.tower ?? [];
    bridges.push({
      id: `zh.${b.name}`,
      scale: f32(b.scale ?? 1),
      radarColor: b.radarColor ?? [0, 0, 0],
      models,
      minY: ext === null ? null : f32(ext.minY),
      maxY: ext === null ? null : f32(ext.maxY),
      towers: { fromLeft: t[0] ? `zh.${t[0]}` : null, fromRight: t[1] ? `zh.${t[1]}` : null, toLeft: t[2] ? `zh.${t[2]}` : null, toRight: t[3] ? `zh.${t[3]}` : null },
      scaffold: b.scaffold ? `zh.${b.scaffold}` : null,
      scaffoldSupport: b.scaffoldSupport ? `zh.${b.scaffoldSupport}` : null,
      transitionEffectsHeight: f32(b.effectsHeight ?? 0),
      numFxPerType: b.numFx ?? 0,
    });
  }
  roads.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  bridges.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { file: { schema: 'gen.roads/0', roads, bridges }, textureNames, diagnostics };
}

/** The model bytes of a name, from the VFS. */
export async function readModelBytes(vfs: Vfs, language: string, name: string): Promise<Uint8Array | null> {
  const found = resolveModel(vfs, name, language);
  return found === undefined ? null : vfs.read(found.vfsPath);
}
