// Picking and selection (docs/plans/maps-2050.md 5.2): what is under a world point, nearest first, and the set the editor holds selected. Pure data, no DOM.

import type { MapSrcV0 } from '@threat-command/packs';
import { dist, distToPath, distToSegment, pointInPolygon } from './geom';
import type { Pt } from './types';

export type EntityRef =
  | { kind: 'object'; uid: string }
  | { kind: 'road'; uid: string }
  | { kind: 'bridge'; uid: string }
  | { kind: 'water'; uid: string }
  | { kind: 'start'; index: number }
  | { kind: 'aiPath'; label: string; target: number; index: number }
  | { kind: 'aiArea'; name: string };

export type EntityKind = EntityRef['kind'];

export const refKey = (r: EntityRef): string => {
  switch (r.kind) {
    case 'start': return `start:${r.index}`;
    case 'aiPath': return `aiPath:${r.label}:${r.target}:${r.index}`;
    case 'aiArea': return `aiArea:${r.name}`;
    default: return `${r.kind}:${r.uid}`;
  }
};

export interface Hit { ref: EntityRef; distance: number }

export interface PickOptions {
  kinds?: readonly EntityKind[];
  /** Waypoints of the paths that are derived (not stored in the source), so they can be picked too: from the last compile. */
  derivedPaths?: readonly { label: string; target: number; points: readonly Pt[] }[];
}

/** Everything within `radius` of `p`, nearest first. Areas and water count when `p` is inside them (distance 0 plus a small bias so a point on top wins). */
export function pickAll(doc: MapSrcV0, p: Pt, radius: number, opts: PickOptions = {}): Hit[] {
  const want = (k: EntityKind): boolean => opts.kinds === undefined || opts.kinds.includes(k);
  const hits: Hit[] = [];
  const add = (ref: EntityRef, distance: number): void => { if (distance <= radius) hits.push({ ref, distance }); };
  if (want('start')) doc.players.forEach((s, i) => add({ kind: 'start', index: i + 1 }, dist(p, s.start)));
  if (want('object')) for (const o of doc.objects) add({ kind: 'object', uid: o.uid }, dist(p, o.pos));
  if (want('aiPath')) {
    const seen = new Set<string>();
    for (const path of doc.ai.paths) {
      seen.add(`${path.label}:${path.target}`);
      path.points.forEach((q, index) => add({ kind: 'aiPath', label: path.label, target: path.target, index }, dist(p, q)));
    }
    for (const path of opts.derivedPaths ?? []) {
      if (seen.has(`${path.label}:${path.target}`)) continue;
      path.points.forEach((q, index) => add({ kind: 'aiPath', label: path.label, target: path.target, index }, dist(p, q)));
    }
  }
  if (want('bridge')) for (const b of doc.bridges) add({ kind: 'bridge', uid: b.uid }, distToSegment(p, b.from, b.to));
  if (want('road')) for (const r of doc.roads) add({ kind: 'road', uid: r.uid }, distToPath(p, r.points, false));
  if (want('water')) for (const w of doc.water) add({ kind: 'water', uid: w.uid }, pointInPolygon(p, w.points) ? 0.5 : distToPath(p, w.points, true));
  if (want('aiArea')) for (const a of doc.ai.areas) add({ kind: 'aiArea', name: a.name }, pointInPolygon(p, a.points) ? 0.75 : distToPath(p, a.points, true));
  return hits.sort((a, b) => a.distance - b.distance);
}

export function pick(doc: MapSrcV0, p: Pt, radius: number, opts: PickOptions = {}): EntityRef | null {
  return pickAll(doc, p, radius, opts)[0]?.ref ?? null;
}

/** Objects, starts and waypoints inside a rectangle. */
export function pickInRect(doc: MapSrcV0, a: Pt, b: Pt): EntityRef[] {
  const x0 = Math.min(a[0], b[0]);
  const x1 = Math.max(a[0], b[0]);
  const y0 = Math.min(a[1], b[1]);
  const y1 = Math.max(a[1], b[1]);
  const inside = (q: Pt): boolean => q[0] >= x0 && q[0] <= x1 && q[1] >= y0 && q[1] <= y1;
  const out: EntityRef[] = [];
  doc.players.forEach((s, i) => { if (inside(s.start)) out.push({ kind: 'start', index: i + 1 }); });
  for (const o of doc.objects) if (inside(o.pos)) out.push({ kind: 'object', uid: o.uid });
  for (const path of doc.ai.paths) path.points.forEach((q, index) => { if (inside(q)) out.push({ kind: 'aiPath', label: path.label, target: path.target, index }); });
  return out;
}

/** The set of selected things. Listeners hear every change. */
export class Selection {
  private items = new Map<string, EntityRef>();
  private readonly listeners = new Set<() => void>();

  get refs(): EntityRef[] { return [...this.items.values()]; }
  get size(): number { return this.items.size; }
  has(r: EntityRef): boolean { return this.items.has(refKey(r)); }
  set(refs: readonly EntityRef[]): void { this.items = new Map(refs.map((r) => [refKey(r), r])); this.fire(); }
  add(r: EntityRef): void { this.items.set(refKey(r), r); this.fire(); }
  toggle(r: EntityRef): void { const k = refKey(r); if (this.items.has(k)) this.items.delete(k); else this.items.set(k, r); this.fire(); }
  clear(): void { if (this.items.size === 0) return; this.items.clear(); this.fire(); }
  onChange(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  private fire(): void { for (const fn of [...this.listeners]) fn(); }

  /** Drops references to things that no longer exist (after an undo or a delete). */
  prune(doc: MapSrcV0): void {
    const keep = this.refs.filter((r) => {
      switch (r.kind) {
        case 'object': return doc.objects.some((o) => o.uid === r.uid);
        case 'road': return doc.roads.some((o) => o.uid === r.uid);
        case 'bridge': return doc.bridges.some((o) => o.uid === r.uid);
        case 'water': return doc.water.some((o) => o.uid === r.uid);
        case 'start': return r.index >= 1 && r.index <= doc.players.length;
        case 'aiPath': return doc.ai.paths.some((p) => p.label === r.label && p.target === r.target && r.index < p.points.length);
        case 'aiArea': return doc.ai.areas.some((a) => a.name === r.name);
      }
    });
    if (keep.length !== this.items.size) this.set(keep);
  }
}
