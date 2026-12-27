// The entity commands (docs/plans/maps-2050.md 5.2): objects, roads and bridges, water, players, the AI's lanes, paths and areas, and the map's properties. Each takes the
// recorder, changes the document through it, and throws an `EditError` (with the document untouched by the caller's rollback) when its arguments do not make sense.

import { MAP_SEASONS } from '@threat-command/packs';
import type { MapSrcAiAreaV0, MapSrcAiPathV0, MapSrcBridgeV0, MapSrcObjectV0, MapSrcRoadV0, MapSrcV0, MapSrcWaterV0 } from '@threat-command/packs';
import { CELL, checkPoints } from './brush';
import { dist, round3 } from './geom';
import { floodOutline } from './flood';
import type { Recorder } from './patch';
import { EditError } from './types';
import type { EditCommand, EntityList, Pt } from './types';

type Args<O extends EditCommand['op']> = Extract<EditCommand, { op: O }>['args'];

/** World extent of the playable area. */
export function extentOf(doc: MapSrcV0): { w: number; h: number } {
  const g = doc.grid;
  return { w: (g.samplesX - 1 - 2 * g.border) * CELL, h: (g.samplesY - 1 - 2 * g.border) * CELL };
}

const PREFIX: Record<EntityList, { p: string; pad: number }> = { objects: { p: 'o', pad: 4 }, roads: { p: 'r', pad: 2 }, bridges: { p: 'b', pad: 2 }, water: { p: 'w', pad: 2 } };

/** The next free uid of a list among the uids in use: the prefix of the list and one more than the largest number. */
export function nextUidIn(used: Iterable<string>, list: EntityList): string {
  const { p, pad } = PREFIX[list];
  const re = new RegExp(`^${p}(\\d+)$`);
  let max = 0;
  for (const u of used) {
    const m = re.exec(u);
    if (m !== null) max = Math.max(max, Number(m[1]));
  }
  return `${p}${String(max + 1).padStart(pad, '0')}`;
}

export function allUids(doc: MapSrcV0): string[] {
  return (['objects', 'roads', 'bridges', 'water'] as const).flatMap((l) => (doc[l] as { uid: string }[]).map((e) => e.uid));
}

export function nextUid(doc: MapSrcV0, list: EntityList): string {
  return nextUidIn(allUids(doc), list);
}

export function indexOfUid(doc: MapSrcV0, list: EntityList, uid: string, op: string): number {
  const i = (doc[list] as { uid: string }[]).findIndex((e) => e.uid === uid);
  if (i < 0) throw new EditError(op, `there is no ${list.replace(/s$/, '')} "${uid}"`);
  return i;
}

function freeUid(doc: MapSrcV0, list: EntityList, wanted: string | undefined, op: string): string {
  if (wanted === undefined) return nextUid(doc, list);
  for (const l of ['objects', 'roads', 'bridges', 'water'] as const) if ((doc[l] as { uid: string }[]).some((e) => e.uid === wanted)) throw new EditError(op, `uid "${wanted}" is already in use`);
  return wanted;
}

function inBounds(doc: MapSrcV0, p: Pt, onBorder: boolean): boolean {
  const e = extentOf(doc);
  const m = onBorder ? doc.grid.border * CELL : 0;
  return p[0] >= -m && p[1] >= -m && p[0] <= e.w + m && p[1] <= e.h + m;
}

function checkIn(doc: MapSrcV0, op: string, what: string, pts: readonly Pt[], onBorder = false): void {
  checkPoints(op, pts);
  for (const p of pts) if (!inBounds(doc, p, onBorder)) throw new EditError(op, `${what} (${p[0]}, ${p[1]}) is outside the map`);
}

function ownerOk(doc: MapSrcV0, op: string, owner: string): void {
  const m = /^player(\d+)$/.exec(owner);
  if (owner !== 'neutral' && owner !== 'civilian' && (m === null || Number(m[1]) < 1 || Number(m[1]) > doc.players.length)) throw new EditError(op, `owner "${owner}" is not neutral, civilian or an existing player`);
}

// ── objects

export function objectPlace(rec: Recorder, a: Args<'object.place'>): string {
  const op = 'object.place';
  const doc = rec.doc;
  if (typeof a.template !== 'string' || a.template === '') throw new EditError(op, 'needs a template');
  checkIn(doc, op, 'position', [a.pos], true);
  const owner = a.owner ?? 'neutral';
  ownerOk(doc, op, owner);
  const uid = freeUid(doc, 'objects', a.uid, op);
  const o: MapSrcObjectV0 = { uid, template: a.template, pos: [round3(a.pos[0]), round3(a.pos[1])], z: a.z ?? 0, angle: a.angle ?? 0, owner: owner as MapSrcObjectV0['owner'], name: a.name ?? null };
  rec.insert('objects', doc.objects.length, o);
  return uid;
}

export function objectRemove(rec: Recorder, a: Args<'object.remove'>): void {
  rec.remove('objects', indexOfUid(rec.doc, 'objects', a.uid, 'object.remove'));
}

export function objectMove(rec: Recorder, a: Args<'object.move'>): void {
  const op = 'object.move';
  const i = indexOfUid(rec.doc, 'objects', a.uid, op);
  checkIn(rec.doc, op, 'position', [a.pos], true);
  rec.replace('objects', i, { ...rec.doc.objects[i], pos: [round3(a.pos[0]), round3(a.pos[1])] });
}

export function objectRotate(rec: Recorder, a: Args<'object.rotate'>): void {
  const op = 'object.rotate';
  const i = indexOfUid(rec.doc, 'objects', a.uid, op);
  if (!Number.isFinite(a.angle)) throw new EditError(op, 'angle is not a number');
  rec.replace('objects', i, { ...rec.doc.objects[i], angle: round3(a.angle) });
}

export function objectSet(rec: Recorder, a: Args<'object.set'>): void {
  const op = 'object.set';
  const i = indexOfUid(rec.doc, 'objects', a.uid, op);
  const cur = rec.doc.objects[i] as MapSrcObjectV0;
  if (a.owner !== undefined) ownerOk(rec.doc, op, a.owner);
  rec.replace('objects', i, { ...cur, ...(a.owner === undefined ? {} : { owner: a.owner }), ...(a.name === undefined ? {} : { name: a.name }), ...(a.template === undefined ? {} : { template: a.template }) });
}

export function objectDuplicate(rec: Recorder, a: Args<'object.duplicate'>): string {
  const op = 'object.duplicate';
  const cur = rec.doc.objects[indexOfUid(rec.doc, 'objects', a.uid, op)] as MapSrcObjectV0;
  checkPoints(op, [a.offset]);
  return objectPlace(rec, { template: cur.template, pos: [cur.pos[0] + a.offset[0], cur.pos[1] + a.offset[1]], z: cur.z, angle: cur.angle, owner: cur.owner, name: null });
}

/** A pseudo-random number in [0, 1) from a seed and a counter: an integer hash, the same everywhere. */
export function rand01(seed: number, k: number): number {
  let t = (Math.imul(k | 0, 0x9e3779b1) ^ Math.imul(seed | 0, 0x85ebca77)) | 0;
  t = Math.imul(t ^ (t >>> 16), 0x85ebca6b);
  t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35);
  t ^= t >>> 16;
  return (t >>> 0) / 4294967296;
}

/** A Poisson-disc brush: up to `count` objects inside a disc, no two nearer than `minDistance` (to each other or to what is there), the same for the same seed. Returns the uids. */
export function objectScatter(rec: Recorder, a: Args<'object.scatter'>): string[] {
  const op = 'object.scatter';
  const doc = rec.doc;
  checkIn(doc, op, 'centre', [a.center]);
  if (!(a.radius > 0) || !(a.minDistance > 0) || !Number.isInteger(a.count) || a.count < 1 || a.count > 500) throw new EditError(op, 'needs radius > 0, minDistance > 0 and 1..500 objects');
  if (!Array.isArray(a.templates) || a.templates.length === 0) throw new EditError(op, 'needs at least one template');
  const owner = a.owner ?? 'neutral';
  ownerOk(doc, op, owner);
  const placed: Pt[] = doc.objects.map((o) => o.pos);
  const ids: string[] = [];
  const e = extentOf(doc);
  for (let k = 0; k < a.count * 40 && ids.length < a.count; k++) {
    const x = a.center[0] + (rand01(a.seed, k * 3) * 2 - 1) * a.radius;
    const y = a.center[1] + (rand01(a.seed, k * 3 + 1) * 2 - 1) * a.radius;
    if (dist([x, y], a.center) > a.radius || x < 0 || y < 0 || x > e.w || y > e.h) continue;
    const p: Pt = [round3(x), round3(y)];
    if (placed.some((q) => dist(p, q) < a.minDistance)) continue;
    const template = a.templates[Math.min(a.templates.length - 1, Math.floor(rand01(a.seed, k * 3 + 2) * a.templates.length))] as string;
    ids.push(objectPlace(rec, { template, pos: p, angle: round3(rand01(a.seed, k * 3 + 2 + 7919) * 6.283185307179586), owner }));
    placed.push(p);
  }
  return ids;
}

export function objectErase(rec: Recorder, a: Args<'object.erase'>): number {
  const op = 'object.erase';
  checkPoints(op, [a.center]);
  if (!(a.radius > 0)) throw new EditError(op, 'radius must be > 0');
  let n = 0;
  for (let i = rec.doc.objects.length - 1; i >= 0; i--) {
    const o = rec.doc.objects[i] as MapSrcObjectV0;
    if (dist(o.pos, a.center) > a.radius) continue;
    if (a.templates !== undefined && !a.templates.includes(o.template)) continue;
    rec.remove('objects', i);
    n++;
  }
  return n;
}

// ── roads and bridges

export function roadAdd(rec: Recorder, a: Args<'road.add'>): string {
  const op = 'road.add';
  checkIn(rec.doc, op, 'point', a.points);
  if (a.points.length < 2) throw new EditError(op, 'a road needs at least 2 points');
  if (typeof a.type !== 'string' || a.type === '') throw new EditError(op, 'needs a road type');
  const uid = freeUid(rec.doc, 'roads', a.uid, op);
  const r: MapSrcRoadV0 = { uid, type: a.type, points: a.points.map((p) => [round3(p[0]), round3(p[1])] as Pt), tight: a.tight ?? false };
  rec.insert('roads', rec.doc.roads.length, r);
  return uid;
}

export function roadSet(rec: Recorder, a: Args<'road.set'>): void {
  const op = 'road.set';
  const i = indexOfUid(rec.doc, 'roads', a.uid, op);
  if (a.points !== undefined) { checkIn(rec.doc, op, 'point', a.points); if (a.points.length < 2) throw new EditError(op, 'a road needs at least 2 points'); }
  const cur = rec.doc.roads[i] as MapSrcRoadV0;
  rec.replace('roads', i, { ...cur, ...(a.points === undefined ? {} : { points: a.points.map((p) => [round3(p[0]), round3(p[1])] as Pt) }), ...(a.type === undefined ? {} : { type: a.type }), ...(a.tight === undefined ? {} : { tight: a.tight }) });
}

export function roadRemove(rec: Recorder, a: Args<'road.remove'>): void {
  rec.remove('roads', indexOfUid(rec.doc, 'roads', a.uid, 'road.remove'));
}

export function bridgeAdd(rec: Recorder, a: Args<'bridge.add'>): string {
  const op = 'bridge.add';
  checkIn(rec.doc, op, 'end', [a.from, a.to]);
  if (dist(a.from, a.to) === 0) throw new EditError(op, 'a bridge needs two different ends');
  const uid = freeUid(rec.doc, 'bridges', a.uid, op);
  const b: MapSrcBridgeV0 = { uid, template: a.template, from: [round3(a.from[0]), round3(a.from[1])], to: [round3(a.to[0]), round3(a.to[1])], name: a.name ?? null };
  rec.insert('bridges', rec.doc.bridges.length, b);
  return uid;
}

export function bridgeRemove(rec: Recorder, a: Args<'bridge.remove'>): void {
  rec.remove('bridges', indexOfUid(rec.doc, 'bridges', a.uid, 'bridge.remove'));
}

// ── water

export function waterAdd(rec: Recorder, a: Args<'water.add'>): string {
  const op = 'water.add';
  checkIn(rec.doc, op, 'point', a.points);
  if (a.points.length < 3) throw new EditError(op, 'water needs at least 3 points');
  if (!Number.isFinite(a.height)) throw new EditError(op, 'height is not a number');
  const uid = freeUid(rec.doc, 'water', a.uid, op);
  const w: MapSrcWaterV0 = { uid, kind: a.kind, height: a.height, points: a.points.map((p) => [round3(p[0]), round3(p[1])] as Pt), ...(a.kind === 'river' ? { riverStart: a.riverStart ?? 0 } : {}) };
  rec.insert('water', rec.doc.water.length, w);
  return uid;
}

export function waterSet(rec: Recorder, a: Args<'water.set'>): void {
  const op = 'water.set';
  const i = indexOfUid(rec.doc, 'water', a.uid, op);
  if (a.points !== undefined) { checkIn(rec.doc, op, 'point', a.points); if (a.points.length < 3) throw new EditError(op, 'water needs at least 3 points'); }
  if (a.height !== undefined && !Number.isFinite(a.height)) throw new EditError(op, 'height is not a number');
  const cur = rec.doc.water[i] as MapSrcWaterV0;
  rec.replace('water', i, { ...cur, ...(a.points === undefined ? {} : { points: a.points.map((p) => [round3(p[0]), round3(p[1])] as Pt) }), ...(a.height === undefined ? {} : { height: a.height }) });
}

export function waterRemove(rec: Recorder, a: Args<'water.remove'>): void {
  rec.remove('water', indexOfUid(rec.doc, 'water', a.uid, 'water.remove'));
}

export function waterFlood(rec: Recorder, a: Args<'water.flood'>): string {
  checkPoints('water.flood', [a.at]);
  if (!Number.isFinite(a.height)) throw new EditError('water.flood', 'height is not a number');
  const points = floodOutline(rec.folder, a.at, a.height);
  return waterAdd(rec, { kind: 'standing', height: a.height, points, ...(a.uid === undefined ? {} : { uid: a.uid }) });
}

// ── players

/** Lane control points for a start that has none: the centre, and a node to each side of the line between them. */
function defaultLanes(doc: MapSrcV0, start: Pt, target: number): { role: string; target: number; points: Pt[] }[] {
  const e = extentOf(doc);
  const c: Pt = [e.w / 2, e.h / 2];
  const dx = start[0] - c[0];
  const dy = start[1] - c[1];
  const exit: Pt = [round3(c[0] + dx * 0.78), round3(c[1] + dy * 0.78)];
  const side = (s: number): Pt => [round3(Math.min(e.w, Math.max(0, c[0] + dx * 0.5 - dy * 0.35 * s))), round3(Math.min(e.h, Math.max(0, c[1] + dy * 0.5 + dx * 0.35 * s)))];
  return [
    { role: 'center', target, points: [[round3(c[0]), round3(c[1])], exit] },
    { role: 'flank', target, points: [side(1), exit] },
    { role: 'backdoor', target, points: [side(-1), exit] },
  ];
}

export function playerAdd(rec: Recorder, a: Args<'player.add'>): number {
  const op = 'player.add';
  const doc = rec.doc;
  if (doc.players.length >= 8) throw new EditError(op, 'a map has at most 8 starts');
  checkIn(doc, op, 'start', [a.start]);
  rec.key('players');
  rec.key('ai');
  doc.players.push({ start: [round3(a.start[0]), round3(a.start[1])], team: a.team ?? null });
  const target = doc.players.length;
  for (const l of defaultLanes(doc, a.start, target)) doc.ai.lanes.push(l);
  return target;
}

function checkPlayer(doc: MapSrcV0, op: string, index: number): void {
  if (!Number.isInteger(index) || index < 1 || index > doc.players.length) throw new EditError(op, `there is no start ${index} (the map has ${doc.players.length})`);
}

export function playerRemove(rec: Recorder, a: Args<'player.remove'>): void {
  const op = 'player.remove';
  const doc = rec.doc;
  checkPlayer(doc, op, a.index);
  if (doc.players.length <= 1) throw new EditError(op, 'a map keeps at least 1 start');
  rec.key('players');
  rec.key('ai');
  doc.players.splice(a.index - 1, 1);
  const remap = (t: number): number => (t > a.index ? t - 1 : t);
  doc.ai.lanes = doc.ai.lanes.filter((l) => l.target !== a.index).map((l) => ({ ...l, target: remap(l.target) }));
  doc.ai.paths = doc.ai.paths.filter((p) => p.target !== a.index).map((p) => ({ ...p, target: remap(p.target) }));
  // perimeters of a removed start go; the others are renumbered
  const num = /^(Inner|Outer)Perimeter(\d+)$/;
  doc.ai.areas = doc.ai.areas.flatMap((ar) => {
    const m = num.exec(ar.name);
    if (m === null) return [ar];
    const n = Number(m[2]);
    return n === a.index ? [] : [{ ...ar, name: `${m[1]}Perimeter${remap(n)}` }];
  });
  // objects of the removed player become neutral, the later players move down one
  doc.objects.forEach((o, i) => {
    const m = /^player(\d+)$/.exec(o.owner);
    if (m === null) return;
    const n = Number(m[1]);
    const owner = n === a.index ? 'neutral' : n > a.index ? `player${n - 1}` : o.owner;
    if (owner !== o.owner) rec.replace('objects', i, { ...o, owner });
  });
}

export function playerMove(rec: Recorder, a: Args<'player.move'>): void {
  const op = 'player.move';
  checkPlayer(rec.doc, op, a.index);
  checkIn(rec.doc, op, 'position', [a.pos]);
  rec.key('players');
  (rec.doc.players[a.index - 1] as { start: Pt }).start = [round3(a.pos[0]), round3(a.pos[1])];
}

export function playerTeam(rec: Recorder, a: Args<'player.team'>): void {
  checkPlayer(rec.doc, 'player.team', a.index);
  if (a.team !== null && !Number.isInteger(a.team)) throw new EditError('player.team', 'team is not a whole number or null');
  rec.key('players');
  (rec.doc.players[a.index - 1] as { team: number | null }).team = a.team;
}

// ── AI

function checkTarget(doc: MapSrcV0, op: string, target: number): void {
  if (!Number.isInteger(target) || target < 1 || target > doc.players.length) throw new EditError(op, `target ${target} is not the number of an existing start`);
}

export function aiRegenerate(rec: Recorder): void {
  rec.key('ai');
  rec.doc.ai.auto = true;
  rec.doc.ai.paths = [];
  rec.doc.ai.areas = [];
}

export function aiLaneSet(rec: Recorder, a: Args<'ai.lane.set'>): void {
  const op = 'ai.lane.set';
  checkTarget(rec.doc, op, a.target);
  checkIn(rec.doc, op, 'point', a.points);
  if (a.points.length < 2) throw new EditError(op, 'a lane needs at least 2 points');
  rec.key('ai');
  const pts = a.points.map((p) => [round3(p[0]), round3(p[1])] as Pt);
  const l = rec.doc.ai.lanes.find((x) => x.role === a.role && x.target === a.target);
  if (l === undefined) rec.doc.ai.lanes.push({ role: a.role, target: a.target, points: pts }); else l.points = pts;
}

function pathEntry(rec: Recorder, op: string, label: string, target: number, base: Pt[] | undefined, create: boolean): MapSrcAiPathV0 {
  checkTarget(rec.doc, op, target);
  let p = rec.doc.ai.paths.find((x) => x.label === label && x.target === target);
  if (p === undefined) {
    if (!create) throw new EditError(op, `there is no hand-made path ${label} for start ${target}`);
    if (base === undefined || base.length < 2) throw new EditError(op, `${label}${target} is derived: give its current points as "base" to edit them by hand`);
    p = { label, target, points: base.map((q) => [round3(q[0]), round3(q[1])] as Pt), locked: true };
    rec.doc.ai.paths.push(p);
  }
  p.locked = true;
  return p;
}

export function aiPathSet(rec: Recorder, a: Args<'ai.path.set'>): void {
  const op = 'ai.path.set';
  checkTarget(rec.doc, op, a.target);
  checkIn(rec.doc, op, 'point', a.points);
  if (a.points.length < 2) throw new EditError(op, 'a path needs at least 2 points');
  rec.key('ai');
  const pts = a.points.map((p) => [round3(p[0]), round3(p[1])] as Pt);
  const cur = rec.doc.ai.paths.find((x) => x.label === a.label && x.target === a.target);
  if (cur === undefined) rec.doc.ai.paths.push({ label: a.label, target: a.target, points: pts, locked: true });
  else { cur.points = pts; cur.locked = true; }
}

export function aiPathUnlock(rec: Recorder, a: Args<'ai.path.unlock'>): void {
  const op = 'ai.path.unlock';
  checkTarget(rec.doc, op, a.target);
  rec.key('ai');
  const i = rec.doc.ai.paths.findIndex((x) => x.label === a.label && x.target === a.target);
  if (i < 0) throw new EditError(op, `${a.label} for start ${a.target} is not locked`);
  rec.doc.ai.paths.splice(i, 1);
}

export function aiWaypointAdd(rec: Recorder, a: Args<'ai.waypoint.add'>): void {
  const op = 'ai.waypoint.add';
  checkIn(rec.doc, op, 'point', [a.point]);
  rec.key('ai');
  const p = pathEntry(rec, op, a.label, a.target, a.base, true);
  if (!Number.isInteger(a.index) || a.index < 0 || a.index > p.points.length) throw new EditError(op, `index ${a.index} is outside 0..${p.points.length}`);
  p.points.splice(a.index, 0, [round3(a.point[0]), round3(a.point[1])]);
}

export function aiWaypointMove(rec: Recorder, a: Args<'ai.waypoint.move'>): void {
  const op = 'ai.waypoint.move';
  checkIn(rec.doc, op, 'point', [a.point]);
  rec.key('ai');
  const p = pathEntry(rec, op, a.label, a.target, undefined, false);
  if (!Number.isInteger(a.index) || a.index < 0 || a.index >= p.points.length) throw new EditError(op, `index ${a.index} is outside 0..${p.points.length - 1}`);
  p.points[a.index] = [round3(a.point[0]), round3(a.point[1])];
}

export function aiWaypointRemove(rec: Recorder, a: Args<'ai.waypoint.remove'>): void {
  const op = 'ai.waypoint.remove';
  rec.key('ai');
  const p = pathEntry(rec, op, a.label, a.target, undefined, false);
  if (!Number.isInteger(a.index) || a.index < 0 || a.index >= p.points.length) throw new EditError(op, `index ${a.index} is outside 0..${p.points.length - 1}`);
  if (p.points.length <= 2) throw new EditError(op, 'a path keeps at least 2 points');
  p.points.splice(a.index, 1);
}

export function aiAreaSet(rec: Recorder, a: Args<'ai.area.set'>): void {
  const op = 'ai.area.set';
  checkIn(rec.doc, op, 'point', a.points);
  if (a.points.length < 3) throw new EditError(op, 'an area needs at least 3 points');
  if (typeof a.name !== 'string' || a.name === '') throw new EditError(op, 'needs a name');
  rec.key('ai');
  const pts = a.points.map((p) => [round3(p[0]), round3(p[1])] as Pt);
  const cur = rec.doc.ai.areas.find((x) => x.name === a.name);
  if (cur === undefined) rec.doc.ai.areas.push({ name: a.name, points: pts, locked: true } satisfies MapSrcAiAreaV0);
  else { cur.points = pts; cur.locked = true; }
}

export function aiAreaUnlock(rec: Recorder, a: Args<'ai.area.unlock'>): void {
  rec.key('ai');
  const i = rec.doc.ai.areas.findIndex((x) => x.name === a.name);
  if (i < 0) throw new EditError('ai.area.unlock', `area "${a.name}" is not locked`);
  rec.doc.ai.areas.splice(i, 1);
}

// ── properties

export function metaSet(rec: Recorder, a: Args<'meta.set'>): void {
  const op = 'meta.set';
  const m = rec.doc.meta;
  if (a.title !== undefined && (typeof a.title !== 'string' || a.title.trim() === '')) throw new EditError(op, 'the title cannot be empty');
  if (a.timeOfDay !== undefined && !['morning', 'afternoon', 'evening', 'night'].includes(a.timeOfDay)) throw new EditError(op, `"${a.timeOfDay}" is not a time of day`);
  if (a.weather !== undefined && !['normal', 'snowy'].includes(a.weather)) throw new EditError(op, `"${a.weather}" is not a weather`);
  if (a.season !== undefined && !MAP_SEASONS.includes(a.season)) throw new EditError(op, `"${a.season as string}" is not a season`);
  rec.key('meta');
  for (const k of ['title', 'author', 'description', 'biome', 'timeOfDay', 'weather'] as const) {
    const v = a[k];
    if (v !== undefined) (m as unknown as Record<string, unknown>)[k] = v;
  }
  // summer is written as no season, so a map that goes back to it is the map it was
  if (a.season === 'summer') delete m.season;
  else if (a.season !== undefined) m.season = a.season;
}
