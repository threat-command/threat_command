// Stage 11, props (docs/plans/maps-2050.md 4.3): neutral scenery from the palette, by Poisson-disk dart throwing in the fundamental domain (seeded, fixed candidate order), copied
// through the symmetry group so the props are symmetric too. Excluded from pads, lane cores, the approach to a supply site, water, steep ground and cliff massifs. A blocking
// class (forests, ruins) keeps further off the lanes than a non-blocking one. `density` (0..100) sets the spacing.

import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import { dmath } from '@threat-command/sim';
import type { Rng } from '@threat-command/sim';
import { CELL } from './frame';
import type { Frame, ResolvedSettings } from './frame';
import { LANE_HALF } from './lanes';
import type { ObjectSink } from './objects';
import { orbitOf, snapFor } from './symmetry';
import type { SymGroup } from './symmetry';
import type { Terrain } from './height';
import type { WaterResult } from './water';
import { SETTLE_CLASSES } from './footprint';

/** Props are capped well under the analyser's soft object budget (2,000) so supplies and tech never push a map over it. */
export const PROP_CAP = 1200;

export function placeProps(g: SymGroup, f: Frame, palette: MapPaletteV0, biome: string, s: ResolvedSettings, t: Terrain, w: WaterResult, padRadius: number, avoid: readonly PtV0[], rng: Rng, sink: ObjectSink): number {
  // the classes of the 1.6.0 settlement buildings are placed by their own rules (props12.ts), never by this dart throwing
  const classes = (palette.props[biome] ?? []).filter((c) => !(SETTLE_CLASSES as readonly string[]).includes(c.class));
  if (classes.length === 0 || s.density <= 0) return 0;
  const { sx, border } = f;
  const snap = snapFor(g);
  const spacing = 160 - 100 * (s.density / 100); // 160 at density 0 down to 60 at 100
  const placed: PtV0[] = [];
  const grid = new Map<number, PtV0[]>();
  const cellOfKey = (x: number, y: number): number => Math.floor(x / spacing) * 100003 + Math.floor(y / spacing);
  const near = (p: PtV0, d: number): boolean => {
    const gx = Math.floor(p[0] / spacing);
    const gy = Math.floor(p[1] / spacing);
    const reach = Math.ceil(d / spacing);
    for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) {
      const bucket = grid.get((gx + i) * 100003 + (gy + j));
      if (bucket === undefined) continue;
      for (const q of bucket) if ((q[0] - p[0]) * (q[0] - p[0]) + (q[1] - p[1]) * (q[1] - p[1]) < d * d) return true;
    }
    return false;
  };
  const target = Math.min(PROP_CAP, Math.round((f.w * f.h) / (spacing * spacing * 1.6)));
  let count = 0;
  const attempts = target * 12;
  for (let a = 0; a < attempts && count < target; a++) {
    const cls = classes[a % classes.length] as MapPaletteV0['props'][string][number];
    const p0 = g.canon([rng.real(20, f.w - 20), rng.real(20, f.h - 20)]);
    const tpl = cls.templates[rng.int(0, cls.templates.length - 1)];
    const ang = rng.real(0, dmath.TWO_PI);
    if (tpl === undefined) continue;
    const orb = orbitOf(g, p0, snap);
    const d = cls.blocking ? spacing * 1.4 : spacing;
    let ok = true;
    for (const o of orb) {
      const k = (Math.round(o.p[1] / CELL) + border) * sx + Math.round(o.p[0] / CELL) + border;
      if (o.p[0] < 20 || o.p[0] > f.w - 20 || o.p[1] < 20 || o.p[1] > f.h - 20) { ok = false; break; }
      if ((t.padDist[k] as number) < padRadius + 40 || (t.laneDist[k] as number) < LANE_HALF + (cls.blocking ? 60 : 10)) { ok = false; break; }
      if (w.wet[k] === 1 || (t.massif[k] as number) > 0.05 || (t.protect[k] as number) > 0.5) { ok = false; break; }
      if (near(o.p, d)) { ok = false; break; }
      if (avoid.some((q) => (q[0] - o.p[0]) * (q[0] - o.p[0]) + (q[1] - o.p[1]) * (q[1] - o.p[1]) < 80 * 80)) { ok = false; break; }
    }
    if (!ok) continue;
    // the images must also keep their distance from one another
    for (let i = 0; i < orb.length && ok; i++) for (let j = i + 1; j < orb.length; j++) {
      const A = orb[i]!.p; const B = orb[j]!.p;
      if ((A[0] - B[0]) * (A[0] - B[0]) + (A[1] - B[1]) * (A[1] - B[1]) < d * d) { ok = false; break; }
    }
    if (!ok) continue;
    for (const q of sink.addOrbit(tpl, p0, 'neutral', ang)) {
      const key = cellOfKey(q[0], q[1]);
      const b = grid.get(key);
      if (b === undefined) grid.set(key, [q]); else b.push(q);
      placed.push(q);
      count++;
    }
  }
  return count;
}
