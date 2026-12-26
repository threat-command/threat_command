// Save/load stage 2: where two checkpoints differ. The conformance check (scenario `--checkpoint`) writes the original world and the world restored from its
// checkpoint with the same codec and compares the two graphs; the first difference is reported by path, with the object's template and the component's type
// on the way (`kernel.objects[41](zh.AmericaTankCrusader).components[7](locomotion).state.speed: 3.2 vs 0`), which names what a checkpoint failed to carry.

import type { World } from '../contracts';
import { createHashWriter } from '../math/hash';
import type { DigestHashWriter } from '../math/hash';
import type { EncodedGraph } from './codec';
import type { ExternalPath } from './external';

export interface GraphDiff {
  path: string;
  a: string;
  b: string;
}

const show = (v: unknown): string => {
  const s = JSON.stringify(v);
  return s === undefined ? 'undefined' : s.length > 120 ? `${s.slice(0, 117)}...` : s;
};

/**
 * The first difference between two encoded graphs, walking both from the root in step, or null when they are the same. `externalsA` / `externalsB` resolve content tokens
 * (`['x', k]`) to paths so two checkpoints that number their content references differently still compare equal.
 */
export function diffGraphs(a: EncodedGraph, b: EncodedGraph, externalsA: readonly ExternalPath[] = [], externalsB: readonly ExternalPath[] = []): GraphDiff | null {
  const visited = new Map<number, number>();
  const path: string[] = [];
  const at = (): string => path.join('');
  let found: GraphDiff | null = null;
  const differ = (va: unknown, vb: unknown): void => { found = { path: at(), a: show(va), b: show(vb) }; };

  const value = (va: unknown, vb: unknown): boolean => {
    if (va === null || typeof va !== 'object' || vb === null || typeof vb !== 'object') {
      if (va !== vb && !(typeof va === 'number' && typeof vb === 'number' && Object.is(va, vb))) { differ(va, vb); return false; }
      return true;
    }
    const ta = va as readonly unknown[];
    const tb = vb as readonly unknown[];
    if (ta[0] !== tb[0]) { differ(ta[0] === 'r' ? `node ${a.nodes[ta[1] as number] === undefined ? '?' : (a.nodes[ta[1] as number] as unknown[])[0] as string}` : ta, tb[0] === 'r' ? `node ${(b.nodes[tb[1] as number] as unknown[] | undefined)?.[0] as string}` : tb); return false; }
    if (ta[0] === 'r') return node(ta[1] as number, tb[1] as number);
    if (ta[0] === 'x') {
      const pa = externalsA[ta[1] as number]?.join('.') ?? `#${String(ta[1])}`;
      const pb = externalsB[tb[1] as number]?.join('.') ?? `#${String(tb[1])}`;
      if (pa !== pb) { differ(pa, pb); return false; }
      return true;
    }
    if (JSON.stringify(ta) !== JSON.stringify(tb)) { differ(ta, tb); return false; }
    return true;
  };

  const node = (ia: number, ib: number): boolean => {
    const prior = visited.get(ia);
    if (prior !== undefined) {
      if (prior !== ib) { differ(`shared node ${ia}`, `node ${ib}`); return false; }
      return true;
    }
    visited.set(ia, ib);
    const na = a.nodes[ia] as readonly unknown[];
    const nb = b.nodes[ib] as readonly unknown[];
    if (na[0] !== nb[0]) { differ(na[0], nb[0]); return false; }
    switch (na[0]) {
      case 'T':
        if (na[1] !== nb[1] || na[2] !== nb[2]) { differ(`${String(na[1])} ${String(na[2]).length}b`, `${String(nb[1])} ${String(nb[2]).length}b`); return false; }
        return true;
      case 'A': case 'S': {
        if (na.length !== nb.length) { differ(`${na.length - 1} items`, `${nb.length - 1} items`); return false; }
        for (let i = 1; i < na.length; i++) {
          path.push(na[0] === 'A' ? `[${i - 1}]` : `{${i - 1}}`);
          if (!value(na[i], nb[i])) return false;
          path.pop();
        }
        return true;
      }
      case 'M': {
        if (na.length !== nb.length) { differ(`${(na.length - 1) / 2} entries`, `${(nb.length - 1) / 2} entries`); return false; }
        for (let i = 1; i < na.length; i += 2) {
          path.push(`<key ${(i - 1) / 2}>`);
          if (!value(na[i], nb[i])) return false;
          path.pop();
          const k = na[i];
          path.push(typeof k === 'string' || typeof k === 'number' ? `<${String(k)}>` : `<${(i - 1) / 2}>`);
          if (!value(na[i + 1], nb[i + 1])) return false;
          path.pop();
        }
        return true;
      }
      case 'O': {
        if (na[1] !== nb[1]) { differ(`class ${String(na[1])}`, `class ${String(nb[1])}`); return false; }
        const label = labelOf(na);
        const keysA = new Map<string, unknown>();
        const keysB = new Map<string, unknown>();
        for (let i = 2; i < na.length; i += 2) keysA.set(na[i] as string, na[i + 1]);
        for (let i = 2; i < nb.length; i += 2) keysB.set(nb[i] as string, nb[i + 1]);
        for (const [k, v] of keysA) {
          path.push(`${label === undefined ? '' : `(${label})`}.${k}`);
          if (!keysB.has(k)) { differ(v, 'missing'); return false; }
          if (!value(v, keysB.get(k))) return false;
          path.pop();
        }
        for (const k of keysB.keys()) {
          if (keysA.has(k)) continue;
          path.push(`${label === undefined ? '' : `(${label})`}.${k}`);
          differ('missing', keysB.get(k));
          return false;
        }
        return true;
      }
      default:
        if (JSON.stringify(na) !== JSON.stringify(nb)) { differ(na, nb); return false; }
        return true;
    }
  };

  path.push('root');
  value(a.root, b.root);
  return found;
}

/** A sim object's id (`#41`) or a component's type (`locomotion`), read from its saved fields. */
function labelOf(n: readonly unknown[]): string | undefined {
  const field = (name: string): unknown => {
    for (let i = 2; i < n.length; i += 2) if (n[i] === name) return n[i + 1];
    return undefined;
  };
  if (typeof field('id') === 'number' && field('nextCallTick') !== undefined) return `#${String(field('id'))}`;
  const type = field('type');
  if (typeof type === 'string' && typeof field('key') === 'string') return type;
  return undefined;
}

/**
 * The world hash in parts (each object's fields and each component's `writeHash`, the players, the rng, each service), to name what differs when two worlds' hashes
 * do while their saved graphs agree: a value the hash reads that the graph does not hold.
 */
export function hashParts(world: World): Map<string, number> {
  const out = new Map<string, number>();
  const part = (name: string, write: (h: DigestHashWriter) => void): void => {
    const h = createHashWriter();
    write(h);
    out.set(name, h.digest());
  };
  part('rng', (h) => world.rng.writeHash(h));
  for (const p of world.players) part(`player ${p.index}`, (h) => { h.f64(p.money); h.f64(p.energyProduction); h.f64(p.energyConsumption); h.u32(p.rankLevel); h.f64(p.skillPoints); p.tunnels.writeHash(h); });
  for (const o of world.objects()) {
    part(`#${o.id} ${o.template.id}`, (h) => { h.f64(o.pos.x); h.f64(o.pos.y); h.f64(o.pos.z); h.f64(o.yaw); for (const w of o.status) h.u32(w); h.u32(o.disabled[0] ?? 0); h.f64(o.constructionPercent); h.u32(o.containedBy ?? 0); });
    o.components.forEach((c, i) => part(`#${o.id} ${o.template.id} [${i}] ${c.type} (next ${o.nextCallTick[i] ?? 0})`, (h) => { h.f64(o.nextCallTick[i] ?? 0); c.writeHash(h); }));
  }
  const svc = world.services as unknown as Record<string, { writeHash?(h: DigestHashWriter): void }>;
  for (const key of ['pathfinder', 'combat', 'buildAssistant', 'resources', 'vision', 'victory', 'powers']) {
    try { const s = svc[key]; if (s?.writeHash !== undefined) part(`service ${key}`, (h) => s.writeHash?.(h)); } catch { /* not in this world */ }
  }
  return out;
}

/** The first part whose hash differs between two worlds, or null. */
export function firstHashDifference(a: World, b: World): string | null {
  const pa = hashParts(a);
  const pb = hashParts(b);
  for (const [k, v] of pa) if (pb.get(k) !== v) return pb.has(k) ? k : `${k} (missing from the second world)`;
  for (const k of pb.keys()) if (!pa.has(k)) return `${k} (missing from the first world)`;
  return null;
}
