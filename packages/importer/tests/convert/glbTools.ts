/** Test-side glb inspection: node worlds, accessor reads and a tiny reader for names. */
import { mat4FromTRS, mat4Identity, mat4Multiply, parseGlb, quatNormalize } from '@threat-command/formats';

export type Json = Record<string, any>;

export interface LoadedGlb {
  json: Json;
  bin: Uint8Array;
}

export function loadGlb(glb: Uint8Array): LoadedGlb {
  const { json, bin } = parseGlb(glb);
  return { json: json as Json, bin: bin ?? new Uint8Array(0) };
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** All values of an accessor, flattened (normalized integers are left as stored). */
export function readAccessor(g: LoadedGlb, index: number): number[] {
  const acc = g.json.accessors[index];
  const view = g.json.bufferViews[acc.bufferView];
  const dv = new DataView(g.bin.buffer, g.bin.byteOffset, g.bin.byteLength);
  const n = acc.count * COMPONENTS[acc.type]!;
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    switch (acc.componentType) {
      case 5126:
        out.push(dv.getFloat32(base + i * 4, true));
        break;
      case 5125:
        out.push(dv.getUint32(base + i * 4, true));
        break;
      case 5123:
        out.push(dv.getUint16(base + i * 2, true));
        break;
      case 5121:
        out.push(dv.getUint8(base + i));
        break;
      default:
        throw new Error(`componentType ${acc.componentType}`);
    }
  }
  return out;
}

export function nodeIndex(g: LoadedGlb, name: string): number {
  const i = (g.json.nodes as Json[]).findIndex((n) => n.name === name);
  if (i < 0) throw new Error(`no node named ${name}; have ${(g.json.nodes as Json[]).map((n) => n.name).join(', ')}`);
  return i;
}

export function hasNode(g: LoadedGlb, name: string): boolean {
  return (g.json.nodes as Json[]).some((n) => n.name === name);
}

export function parentOf(g: LoadedGlb): Map<number, number> {
  const parents = new Map<number, number>();
  (g.json.nodes as Json[]).forEach((n, i) => {
    for (const c of (n.children ?? []) as number[]) parents.set(c, i);
  });
  return parents;
}

/** Local TRS matrix of a node as stored in the glb. */
export function localMatrix(node: Json): Float64Array {
  if (node.matrix) return Float64Array.from(node.matrix as number[]);
  return mat4FromTRS(node.translation ?? [0, 0, 0], quatNormalize(node.rotation ?? [0, 0, 0, 1]), node.scale ?? [1, 1, 1]);
}

/** World matrix of every node (parents resolved through `children`). */
export function worldMatrices(g: LoadedGlb): Float64Array[] {
  const nodes = g.json.nodes as Json[];
  const parents = parentOf(g);
  const cache: (Float64Array | undefined)[] = new Array(nodes.length).fill(undefined);
  const world = (i: number): Float64Array => {
    const c = cache[i];
    if (c) return c;
    const p = parents.get(i);
    const m = p === undefined ? localMatrix(nodes[i]!) : mat4Multiply(world(p), localMatrix(nodes[i]!));
    cache[i] = m;
    return m;
  };
  return nodes.map((_, i) => world(i));
}

/** Names of the node's ancestors from the root down, then the node itself. */
export function pathOf(g: LoadedGlb, i: number): string[] {
  const parents = parentOf(g);
  const names: string[] = [];
  for (let cur: number | undefined = i; cur !== undefined; cur = parents.get(cur)) names.unshift((g.json.nodes[cur] as Json).name);
  return names;
}

export { mat4Identity };
