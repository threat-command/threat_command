// Map-level commands (docs/plans/maps-2050.md 5.2: texture list, Resize and crop, Symmetry assist). These rebuild or remap whole rasters, so their patches are the whole folder
// (resize, symmetry) or every paint tile (the texture list): rare gestures, bounded by the map size.

import type { MapSrcBridgeV0, MapSrcDecalV0, MapSrcObjectV0, MapSrcRoadV0, MapSrcV0, MapSrcWaterV0 } from '@threat-command/packs';
import { NO_PAINT } from '../source/folder';
import type { MapSrcFolder } from '../source/folder';
import { CELL } from './brush';
import { allUids, extentOf, nextUidIn } from './entities';
import { clamp, dist, round3 } from './geom';
import type { Recorder } from './patch';
import { EditError } from './types';
import type { Anchor, EditCommand, Pt, SymmetryMode, SymmetryPart } from './types';

type Args<O extends EditCommand['op']> = Extract<EditCommand, { op: O }>['args'];

// ── the texture list

export function textureAdd(rec: Recorder, a: Args<'texture.add'>): void {
  const op = 'texture.add';
  const t = rec.doc.textures;
  if (typeof a.type !== 'string' || a.type === '') throw new EditError(op, 'needs a terrain type');
  if (!Number.isInteger(a.tilesAcross) || a.tilesAcross < 1) throw new EditError(op, 'tilesAcross must be a whole number >= 1');
  if (t.length >= 254) throw new EditError(op, 'a map has at most 254 textures');
  if (t.some((x) => x.type === a.type)) throw new EditError(op, `"${a.type}" is already in the list`);
  rec.key('textures');
  t.push({ type: a.type, tilesAcross: a.tilesAcross });
}

function remapPaint(rec: Recorder, map: (old: number) => number): void {
  const g = rec.doc.grid;
  for (let j = 0; j < g.samplesY; j++) for (let i = 0; i < g.samplesX; i++) {
    const v = rec.folder.paint[j * g.samplesX + i] as number;
    if (v === NO_PAINT) continue;
    rec.setPaint(i, j, map(v));
  }
}

export function textureRemove(rec: Recorder, a: Args<'texture.remove'>): void {
  const op = 'texture.remove';
  const t = rec.doc.textures;
  if (!Number.isInteger(a.index) || a.index < 0 || a.index >= t.length) throw new EditError(op, `there is no texture ${a.index}`);
  if (t.length <= 1) throw new EditError(op, 'a map keeps at least 1 texture');
  let used = 0;
  for (const v of rec.folder.paint) if (v === a.index) used++;
  if (used > 0) throw new EditError(op, `texture ${a.index} (${(t[a.index] as { type: string }).type}) is painted on ${used} samples: replace it first`);
  rec.key('textures');
  t.splice(a.index, 1);
  remapPaint(rec, (v) => (v > a.index ? v - 1 : v));
}

export function textureReorder(rec: Recorder, a: Args<'texture.reorder'>): void {
  const op = 'texture.reorder';
  const t = rec.doc.textures;
  const ok = Array.isArray(a.order) && a.order.length === t.length && [...a.order].sort((x, y) => x - y).every((v, i) => v === i);
  if (!ok) throw new EditError(op, `order must be a permutation of 0..${t.length - 1}`);
  rec.key('textures');
  const next = a.order.map((old) => t[old] as { type: string; tilesAcross: number });
  const newIndexOf = new Map(a.order.map((old, k) => [old, k] as const));
  t.splice(0, t.length, ...next);
  remapPaint(rec, (v) => newIndexOf.get(v) ?? v);
}

// ── resize and crop

const ANCHOR: Record<Anchor, [number, number]> = { nw: [0, 1], n: [0.5, 1], ne: [1, 1], w: [0, 0.5], c: [0.5, 0.5], e: [1, 0.5], sw: [0, 0], s: [0.5, 0], se: [1, 0] };
const PRESETS: [number, 'S' | 'M' | 'L' | 'XL'][] = [[200, 'S'], [280, 'M'], [360, 'L'], [480, 'XL']];

export function mapResize(rec: Recorder, a: Args<'map.resize'>): void {
  const op = 'map.resize';
  const old = rec.folder;
  const g = old.doc.grid;
  const b = g.border;
  const oldCx = g.samplesX - 1 - 2 * b;
  const oldCy = g.samplesY - 1 - 2 * b;
  const okDim = (n: number): boolean => Number.isInteger(n) && n % 8 === 0 && n >= 64 && n <= 960;
  if (!okDim(a.cellsX) || !okDim(a.cellsY)) throw new EditError(op, 'the size must be multiples of 8 cells between 64 and 960');
  const [ax, ay] = ANCHOR[a.anchor ?? 'c'];
  const dx = Math.floor((a.cellsX - oldCx) * ax);
  const dy = Math.floor((a.cellsY - oldCy) * ay);
  const sx = a.cellsX + 1 + 2 * b;
  const sy = a.cellsY + 1 + 2 * b;
  const doc = structuredClone(old.doc) as MapSrcV0;
  doc.grid = { samplesX: sx, samplesY: sy, border: b };
  const height = new Uint16Array(sx * sy);
  const paint = new Uint8Array(sx * sy);
  for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) {
    const oi = clamp(i - dx, 0, g.samplesX - 1);
    const oj = clamp(j - dy, 0, g.samplesY - 1);
    height[j * sx + i] = old.height[oj * g.samplesX + oi] as number;
    paint[j * sx + i] = old.paint[oj * g.samplesX + oi] as number;
  }
  const passability = new Uint8Array((sx - 1) * (sy - 1));
  for (let j = 0; j < sy - 1; j++) for (let i = 0; i < sx - 1; i++) {
    const oi = i - dx;
    const oj = j - dy;
    if (oi >= 0 && oj >= 0 && oi < g.samplesX - 1 && oj < g.samplesY - 1) passability[j * (sx - 1) + i] = old.passability[oj * (g.samplesX - 1) + oi] as number;
  }
  const W = a.cellsX * CELL;
  const H = a.cellsY * CELL;
  const shift = (p: Pt): Pt => [round3(p[0] + dx * CELL), round3(p[1] + dy * CELL)];
  const clampP = (p: Pt): Pt => [round3(clamp(p[0], 0, W)), round3(clamp(p[1], 0, H))];
  const inside = (p: Pt): boolean => p[0] >= 0 && p[1] >= 0 && p[0] <= W && p[1] <= H;
  doc.players = doc.players.map((p) => ({ ...p, start: clampP(shift(p.start)) }));
  doc.objects = doc.objects.map((o) => ({ ...o, pos: shift(o.pos) })).filter((o) => o.pos[0] >= -b * CELL && o.pos[1] >= -b * CELL && o.pos[0] <= W + b * CELL && o.pos[1] <= H + b * CELL);
  doc.roads = doc.roads.map((r) => ({ ...r, points: r.points.map((p) => clampP(shift(p))) })).filter((r) => r.points.some((p, i) => i > 0 && dist(p, r.points[i - 1] as Pt) > 0));
  doc.bridges = doc.bridges.map((br) => ({ ...br, from: shift(br.from), to: shift(br.to) })).filter((br) => inside(br.from) && inside(br.to));
  doc.water = doc.water.map((w) => ({ ...w, points: w.points.map(shift) })).filter((w) => w.points.every(inside));
  doc.ai.lanes = doc.ai.lanes.map((l) => ({ ...l, points: l.points.map((p) => clampP(shift(p))) }));
  doc.ai.paths = doc.ai.paths.map((p) => ({ ...p, points: p.points.map((q) => clampP(shift(q))) }));
  doc.ai.areas = doc.ai.areas.map((r) => ({ ...r, points: r.points.map(shift) })).filter((r) => r.points.every(inside));
  // authored ground decals move with the ground; one whose anchor falls off the new map goes (a strip goes when any point does, so a ribbon is never cut short)
  if (doc.decals !== undefined) {
    doc.decals = doc.decals.flatMap((d): MapSrcDecalV0[] => {
      if ('points' in d) { const pts = d.points.map(shift); return pts.every(inside) ? [{ ...d, points: pts }] : []; }
      const pos = shift(d.pos);
      return inside(pos) ? [{ ...d, pos }] : [];
    });
  }
  // authored scenery moves with the ground too; a piece that falls off the new map goes
  if (doc.decor !== undefined) doc.decor = doc.decor.map((d) => ({ ...d, pos: shift(d.pos) })).filter((d) => inside(d.pos));
  doc.meta.sizeClass = a.cellsX === a.cellsY ? (PRESETS.find(([n]) => n === a.cellsX)?.[1] ?? 'custom') : 'custom';
  rec.replaceAll({ doc, height, paint, passability });
}

// ── symmetry assist

interface Mirror { mx: boolean; my: boolean }
const MODES: Record<SymmetryMode, Mirror> = { 'mirror-x': { mx: true, my: false }, 'mirror-y': { mx: false, my: true }, 'rotate-180': { mx: true, my: true } };

/** The sample or cell partner of index (i, j) in a grid of w x h, and whether (i, j) is in the half that is copied from (the other half is written). */
function partner(m: Mirror, i: number, j: number, w: number, h: number): { pi: number; pj: number; source: boolean; axis: boolean } {
  const pi = m.mx ? w - 1 - i : i;
  const pj = m.my ? h - 1 - j : j;
  const a = j * w + i;
  const b = pj * w + pi;
  return { pi, pj, source: a < b, axis: a === b };
}

export function mapSymmetry(rec: Recorder, a: Args<'map.symmetry'>): void {
  const op = 'map.symmetry';
  const m = MODES[a.mode];
  if (m === undefined) throw new EditError(op, `unknown mode "${String(a.mode)}"`);
  const parts = new Set<SymmetryPart>(a.parts ?? ['height', 'paint', 'passability', 'objects', 'roads', 'water', 'bridges']);
  const doc = structuredClone(rec.folder.doc) as MapSrcV0;
  const g = doc.grid;
  const f: MapSrcFolder = { doc, height: rec.folder.height.slice(), paint: rec.folder.paint.slice(), passability: rec.folder.passability.slice() };
  const sx = g.samplesX;
  const sy = g.samplesY;
  if (parts.has('height') || parts.has('paint')) {
    for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) {
      const p = partner(m, i, j, sx, sy);
      if (!p.source) continue;
      if (parts.has('height')) f.height[p.pj * sx + p.pi] = rec.folder.height[j * sx + i] as number;
      if (parts.has('paint')) f.paint[p.pj * sx + p.pi] = rec.folder.paint[j * sx + i] as number;
    }
  }
  if (parts.has('passability')) {
    const cx = sx - 1;
    const cy = sy - 1;
    for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) {
      const p = partner(m, i, j, cx, cy);
      if (p.source) f.passability[p.pj * cx + p.pi] = rec.folder.passability[j * cx + i] as number;
    }
  }
  const e = extentOf(doc);
  const img = (p: Pt): Pt => [round3(m.mx ? e.w - p[0] : p[0]), round3(m.my ? e.h - p[1] : p[1])];
  // "source" half of a world point: the side that stays; the points on the axis stay put
  const isSource = (p: Pt): boolean => {
    const q = img(p);
    return p[1] * 1e6 + p[0] < q[1] * 1e6 + q[0];
  };
  const onAxis = (p: Pt): boolean => { const q = img(p); return q[0] === p[0] && q[1] === p[1]; };
  const ownerImage = (owner: string): string => {
    const k = /^player(\d+)$/.exec(owner);
    if (k === null) return owner;
    const s = doc.players[Number(k[1]) - 1];
    if (s === undefined) return owner;
    const target = img(s.start);
    let best = -1;
    let bestD = Infinity;
    doc.players.forEach((q, i) => { const d = dist(q.start, target); if (d < bestD) { bestD = d; best = i; } });
    return best >= 0 && bestD < 100 ? `player${best + 1}` : owner;
  };
  const angleImage = (ang: number): number => round3(m.mx && m.my ? ang + Math.PI : m.mx ? Math.PI - ang : -ang);
  const used = new Set<string>(allUids(doc));
  const fresh = (list: 'objects' | 'roads' | 'bridges' | 'water'): string => {
    const u = nextUidIn(used, list);
    used.add(u);
    return u;
  };
  if (parts.has('objects')) {
    const keep = doc.objects.filter((o) => onAxis(o.pos) || isSource(o.pos));
    const copies: MapSrcObjectV0[] = keep.filter((o) => !onAxis(o.pos)).map((o) => ({ ...o, uid: '', pos: img(o.pos), angle: angleImage(o.angle), owner: ownerImage(o.owner) as MapSrcObjectV0['owner'] }));
    doc.objects = keep;
    for (const c of copies) doc.objects.push({ ...c, uid: fresh('objects') });
  }
  const mirrorLine = <T extends { uid: string; points: Pt[] }>(list: T[], key: 'roads' | 'water'): T[] => {
    const centroid = (pts: Pt[]): Pt => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    const keep = list.filter((x) => onAxis(centroid(x.points)) || isSource(centroid(x.points)));
    const copies = keep.filter((x) => !onAxis(centroid(x.points))).map((x) => ({ ...x, uid: fresh(key), points: x.points.map(img) }));
    return [...keep, ...copies];
  };
  if (parts.has('roads')) doc.roads = mirrorLine<MapSrcRoadV0>(doc.roads, 'roads');
  if (parts.has('water')) doc.water = mirrorLine<MapSrcWaterV0>(doc.water, 'water');
  if (parts.has('bridges')) {
    const mid = (b: MapSrcBridgeV0): Pt => [(b.from[0] + b.to[0]) / 2, (b.from[1] + b.to[1]) / 2];
    const keep = doc.bridges.filter((b) => onAxis(mid(b)) || isSource(mid(b)));
    doc.bridges = [...keep, ...keep.filter((b) => !onAxis(mid(b))).map((b) => ({ ...b, uid: fresh('bridges'), from: img(b.from), to: img(b.to) }))];
  }
  rec.replaceAll(f);
}
