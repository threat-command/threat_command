// The fuzz gate's checks for what generator 1.2.0 adds (docs/plans/maps-2050.md 4.7), run on the compiled map next to the analyser: the start areas are as large as promised, no water
// reaches a base, every base can reach every other and every supply site over the ground and the bridges (the sim's own zones, in the analyser; here the bridges' ends are checked to
// stand on dry clear ground), and the props keep clear of the lane graph, the supply sites and the starts. Each is a fault string of the form `code: message`; none is a repair.
// Pure functions of the source folder and what the compiler made, so a test can break a map and watch the named check fail.

import type { MapPaletteV0, MapSrcObjectV0, MapSrcV0, PtV0 } from '@threat-command/packs';
import { createPathProbe, createTerrain, dmath, fromMapPack } from '@threat-command/sim';
import type { PathProbe } from '@threat-command/sim';
import type { CompiledMap } from '../compile';
import type { MapSrcFolder } from '../source/folder';
import { HEIGHT_UNIT } from '../source/folder';
import { START_AREA_SCALE, startAreaScaleOf, versionAtLeast } from './frame';
import { LANE_HALF } from './lanes';
import { CAR_LANE_MIN, BLOCKING_LANE_GAP } from './props12';
import { padRadiusOf } from './starts';
import { roadChecks } from './roadChecks';
import { MAIN_BACK_ENEMIES_MIN, MAIN_CLEAR_MIN, MAIN_GATE_ANGLE_MIN, MAIN_PASS_MIN, approachClearance, mainSites, reportMain } from './supplyMetrics';

const dist = (a: PtV0, b: readonly number[]): number => dmath.hypot(a[0] - (b[0] as number), a[1] - (b[1] as number));

function distToPolyline(p: readonly number[], pts: readonly PtV0[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as PtV0; const b = pts[i + 1] as PtV0;
    const vx = b[0] - a[0]; const vy = b[1] - a[1];
    const l2 = vx * vx + vy * vy;
    const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, (((p[0] as number) - a[0]) * vx + ((p[1] as number) - a[1]) * vy) / l2));
    best = Math.min(best, dmath.hypot((p[0] as number) - (a[0] + vx * t), (p[1] as number) - (a[1] + vy * t)));
  }
  return best;
}

/** The clearance radius and blocking flag of each prop template of the palette's biome (the generator's own table). */
function propTable(palette: MapPaletteV0, biome: string): Map<string, { blocking: boolean; radius: number; cls: string }> {
  const out = new Map<string, { blocking: boolean; radius: number; cls: string }>();
  for (const c of palette.props[biome] ?? []) for (const t of c.templates) out.set(t, { blocking: c.blocking, radius: c.radius ?? 12, cls: c.class });
  return out;
}

export function isModern(folder: MapSrcFolder): boolean {
  const lin = folder.doc.meta.lineage.generator;
  return lin !== null && versionAtLeast(lin.version, '1.2.0');
}

/** The faults of a 1.2.0 map; empty for a map of an earlier generator (it has no such promises). */
export function generatedMapChecks(folder: MapSrcFolder, comp: CompiledMap, palette: MapPaletteV0): string[] {
  const doc = folder.doc;
  const lin = doc.meta.lineage.generator;
  if (lin === null || !isModern(folder)) return [];
  const out: string[] = [];
  const scale = startAreaScaleOf(lin.version);
  const padR = padRadiusOf(palette, scale);
  const { samplesX: sx, border } = doc.grid;
  const hAt = (x: number, y: number): number => (folder.height[(Math.round(y / 10) + border) * sx + Math.round(x / 10) + border] as number) * HEIGHT_UNIT;
  const source = fromMapPack(comp.mapInput());
  const terrain = createTerrain(source);
  const probe = createPathProbe(source);

  // 1. the start areas: flat to the promised radius, and the pad itself is 1.5 times the earlier one
  if (scale !== START_AREA_SCALE) out.push(`start-area-scale: the start area is ${scale} times the earlier one, not ${START_AREA_SCALE}`);
  const flatTo = padR - 30;
  doc.players.forEach((p, i) => {
    const h0 = hAt(p.start[0], p.start[1]);
    for (let a = 0; a < 16; a++) for (const f of [0.5, 0.8, 1]) {
      const r = flatTo * f;
      const x = p.start[0] + r * dmath.cos((a * Math.PI) / 8); const y = p.start[1] + r * dmath.sin((a * Math.PI) / 8);
      if (Math.abs(hAt(x, y) - h0) > 0.7) { out.push(`start-area-size: the ground ${Math.round(r)} units from start ${i + 1} is not level with its pad (a start area must be flat to ${Math.round(flatTo)})`); return; }
    }
    // 2. no water in a start area
    for (let a = 0; a < 24; a++) for (const f of [0.2, 0.5, 0.8, 1]) {
      const x = p.start[0] + padR * f * dmath.cos((a * Math.PI) / 12); const y = p.start[1] + padR * f * dmath.sin((a * Math.PI) / 12);
      if (terrain.isUnderWater(x, y)) { out.push(`water-in-start: water at (${Math.round(x)}, ${Math.round(y)}), inside the start area of start ${i + 1}`); return; }
    }
  });

  // 2b. every start has its own pad: the compiled map has one start per player at the player's place, and no two start areas overlap (so the pads and the starts are one set)
  const compiledStarts = comp.map.startPositions;
  if (compiledStarts.length !== doc.players.length) out.push(`start-pads: the map has ${doc.players.length} players but ${compiledStarts.length} start positions`);
  doc.players.forEach((p, i) => {
    const c = compiledStarts[i];
    if (c === undefined || Math.abs(c[0] - p.start[0]) > 1 || Math.abs(c[1] - p.start[1]) > 1) out.push(`start-pads: start ${i + 1} is not where its player stands`);
    doc.players.forEach((q, j) => { if (j > i && dist(p.start, q.start) < 2 * flatTo) out.push(`start-pads: the start areas of ${i + 1} and ${j + 1} overlap (${Math.round(dist(p.start, q.start))} apart, needs ${Math.round(2 * flatTo)})`); });
  });

  // 2c. generator 1.4.0: each base's own supply stands behind it (docs/plans/maps-2050.md 4.9)
  if (versionAtLeast(lin.version, '1.4.0')) out.push(...backSupplyChecks(doc, palette, padR, probe));

  // 3. bridges stand on dry ground at both ends and are as long as whole kit pieces
  for (const b of doc.bridges) {
    const len = dist(b.from, b.to);
    // the ends are the outer faces of the abutments (the grid marks their ramps as bridge pieces): the ground 30 units beyond each must be dry and clear, and the end itself dry
    for (const [e, o] of [[b.from, b.to], [b.to, b.from]] as const) {
      const bx = e[0] + ((e[0] - o[0]) / len) * 30; const by = e[1] + ((e[1] - o[1]) / len) * 30;
      if (!probe.isClear(bx, by) || terrain.isUnderWater(bx, by) || terrain.isUnderWater(e[0], e[1])) out.push(`bridge-end: bridge ${b.uid} ends at (${e[0]}, ${e[1]}) and the ground beyond it is not dry clear ground`);
    }
    const k = (len - 50) / 50;
    if (Math.abs(k - Math.round(k)) > 0.03 || k < 1) out.push(`bridge-length: bridge ${b.uid} is ${len.toFixed(1)} long, not two abutments and whole segments`);
  }
  // a river that crosses a lane has a bridge there: each lane polyline's wet samples lie within a lane's width of a bridge
  for (const l of doc.ai.lanes) {
    for (let k = 0; k + 1 < l.points.length; k++) {
      const a = l.points[k] as PtV0; const c = l.points[k + 1] as PtV0;
      const n = Math.max(1, Math.ceil(dmath.hypot(c[0] - a[0], c[1] - a[1]) / 10));
      for (let q = 0; q <= n; q++) {
        const x = a[0] + ((c[0] - a[0]) * q) / n; const y = a[1] + ((c[1] - a[1]) * q) / n;
        if (!terrain.isUnderWater(x, y)) continue;
        if (!doc.bridges.some((b) => distToPolyline([x, y], [b.from, b.to]) <= LANE_HALF + 10)) { out.push(`lane-under-water: ${l.role}${l.target} is under water at (${Math.round(x)}, ${Math.round(y)}) with no bridge`); return out; }
      }
    }
  }

  // 4. the props keep clear of lanes, supply and tech sites, starts and water
  const table = propTable(palette, doc.meta.biome);
  const supplyIds = new Set([palette.supply.main, palette.supply.expansion, ...palette.tech.map((t) => t.template)]);
  const sites = doc.objects.filter((o) => supplyIds.has(o.template));
  const props: MapSrcObjectV0[] = doc.objects.filter((o) => table.has(o.template));
  let reported = 0;
  const fault = (m: string): void => { if (reported++ < 5) out.push(m); };
  for (const o of props) {
    const t = table.get(o.template) as { blocking: boolean; radius: number; cls: string };
    for (const p of doc.players) if (dist(p.start, o.pos) < padR) fault(`prop-in-start: ${o.template} at (${o.pos[0]}, ${o.pos[1]}) stands in a start area`);
    for (const s of sites) if (dist(s.pos, o.pos) < (t.blocking ? 80 : 50)) fault(`prop-on-site: ${o.template} at (${o.pos[0]}, ${o.pos[1]}) is within 50 of a supply or tech site`);
    if (terrain.isUnderWater(o.pos[0], o.pos[1])) fault(`prop-in-water: ${o.template} at (${o.pos[0]}, ${o.pos[1]})`);
    const need = t.cls === 'car' || t.cls === 'wreck' ? CAR_LANE_MIN : t.blocking ? LANE_HALF + BLOCKING_LANE_GAP : LANE_HALF + 10;
    for (const l of doc.ai.lanes) if (distToPolyline(o.pos, l.points) < need) { fault(`prop-on-lane: ${o.template} at (${o.pos[0]}, ${o.pos[1]}) is ${Math.round(distToPolyline(o.pos, l.points))} from ${l.role}${l.target} (needs ${need})`); break; }
    for (const b of doc.bridges) if (distToPolyline(o.pos, [b.from, b.to]) < 60) fault(`prop-on-bridge: ${o.template} at (${o.pos[0]}, ${o.pos[1]}) is within 60 of bridge ${b.uid}`);
  }
  // 5. generator 1.5.0: the road network meets, stays out of the start areas, off the sites and out of the water, and nothing blocking stands on it (docs/plans/maps-2050.md 4.10)
  if (versionAtLeast(lin.version, '1.5.0')) {
    out.push(...roadChecks({
      doc, padR, sites: sites.map((q) => q.pos), isUnderWater: (x, y) => terrain.isUnderWater(x, y), hAt,
      props: props.map((o) => { const t = table.get(o.template) as { blocking: boolean; radius: number; cls: string }; return { pos: o.pos, template: o.template, r: t.radius, blocking: t.blocking, cls: t.cls, angle: o.angle }; }),
    }));
  }
  return out;
}

/**
 * The faults of the main supplies of a 1.4.0 map: every base has the same number of them, on the back side (away from where its lanes leave and from the enemies), clear of every road,
 * lane and bridge, reachable over the ground from the base without a detour, and no army route between two bases (outside the start areas) comes near one.
 */
export function backSupplyChecks(doc: MapSrcV0, palette: MapPaletteV0, padR: number, probe: PathProbe): string[] {
  const out: string[] = [];
  const mains = mainSites(doc, new Set([palette.supply.main]), padR);
  const want = new Set<number>();
  doc.players.forEach((_, i) => want.add(mains.filter((m) => m.start === i).length));
  if (want.size !== 1 || want.has(0)) out.push(`main-supply-count: the bases do not all have the same number of main supply sites (${[...want].join(', ')} per base)`);
  let said = 0;
  const say = (m: string): void => { if (said++ < 6) out.push(m); };
  for (const m of mains) {
    const r = reportMain(doc, m, padR);
    const where = `(${m.pos[0]}, ${m.pos[1]}) of start ${m.start + 1}`;
    if (r.fromGates < MAIN_GATE_ANGLE_MIN) say(`main-supply-front: the main supply at ${where} is ${Math.round(r.fromGates)} degrees from a gate of its base, where the lanes and roads leave (needs ${MAIN_GATE_ANGLE_MIN} or more: on the back side)`);
    if (r.fromEnemies !== null && r.fromEnemies < MAIN_BACK_ENEMIES_MIN) say(`main-supply-front: the main supply at ${where} is ${Math.round(r.fromEnemies)} degrees from the way to the enemies (needs ${MAIN_BACK_ENEMIES_MIN} or more)`);
    const near = Math.min(r.road, r.lane, r.bridge);
    if (near < MAIN_CLEAR_MIN) say(`main-supply-road: the main supply at ${where} is ${Math.round(near)} from a road, lane or bridge (needs ${MAIN_CLEAR_MIN})`);
    // reachable over the ground from the base, straight across its own start area and clear of the lanes on the way
    const s = doc.players[m.start]?.start as PtV0;
    for (let k = 1; k <= 8; k++) {
      const q: PtV0 = [s[0] + ((m.pos[0] - s[0]) * k) / 8, s[1] + ((m.pos[1] - s[1]) * k) / 8];
      let d = Infinity;
      for (const l of doc.ai.lanes) d = Math.min(d, distToPolyline(q, l.points));
      if (d < LANE_HALF) { say(`main-supply-lane: the way from start ${m.start + 1} to its main supply at (${m.pos[0]}, ${m.pos[1]}) crosses a lane`); break; }
    }
    const path = probe.search({ x: s[0], y: s[1] }, { x: m.pos[0], y: m.pos[1] });
    if (path.status !== 'found' || path.length > 1.5 * m.r) say(`main-supply-path: the main supply at ${where} is ${path.status === 'found' ? `${Math.round(path.length)} of ground from its base for ${Math.round(m.r)} in a line` : `not reachable (${path.status})`}`);
  }
  const ap = approachClearance(doc, mains, padR, probe);
  if (ap.min < MAIN_PASS_MIN && ap.at !== null && ap.pair !== null) say(`main-supply-approach: the way from start ${ap.pair[0]} to start ${ap.pair[1]} passes ${Math.round(ap.min)} from a main supply at (${ap.at[0]}, ${ap.at[1]}) (needs ${MAIN_PASS_MIN})`);
  return out;
}
