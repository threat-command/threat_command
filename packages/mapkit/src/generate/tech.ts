// Stage 10, tech and civilian (docs/plans/maps-2050.md 4.3): the palette's tech buildings at contested places on the lanes, owned by the civilian player. `some` is one orbit
// (the left of the first arc), `many` adds the centre lane and the outer arc. With no tech role in the palette nothing is placed.

import type { MapPaletteV0, PtV0 } from '@threat-command/packs';
import { lengthOf } from './lanes';
import type { LaneGraph } from './lanes';
import type { ObjectSink } from './objects';
import { beside, slideReservedSite, SITE_OFFSET } from './resources';
import type { ResolvedSettings } from './frame';
import type { SymGroup } from './symmetry';
import type { ArmedReservation } from './armedSites';
import type { RiverPlan } from './river';

/** True when `p` is the image of a spot already chosen (so its orbit would be placed twice). */
function placedOrbit(g: SymGroup, p: PtV0, spots: readonly PtV0[]): boolean {
  for (let k = 1; k < g.order; k++) {
    const q = g.apply(k, p);
    if (spots.some((s) => Math.abs(s[0] - q[0]) <= 4 && Math.abs(s[1] - q[1]) <= 4)) return true;
  }
  return false;
}

export function placeTech(g: SymGroup, palette: MapPaletteV0, lg: LaneGraph, s: ResolvedSettings, sink: ObjectSink, reserve: readonly ArmedReservation[] = [], river: RiverPlan | null = null): PtV0[] {
  const out: PtV0[] = [];
  if (s.tech === 'none' || palette.tech.length === 0 || lg.arcs.length === 0) return out;
  const spots: PtV0[] = [];
  const laneSites: { poly: readonly PtV0[]; side: number }[] = [];
  const add = (p: PtV0, poly: readonly PtV0[], side: number): void => { spots.push(p); laneSites.push({ poly, side }); };
  for (const a of lg.arcs) {
    const p = beside(a.inner, lengthOf(a.inner) / 2, -SITE_OFFSET);
    if (!spots.some((q) => Math.abs(q[0] - p[0]) <= 4 && Math.abs(q[1] - p[1]) <= 4) && !placedOrbit(g, p, spots)) add(p, a.inner, -SITE_OFFSET);
  }
  if (s.tech === 'many') {
    const cr = lg.centerRoutes[0] as PtV0[];
    add(beside(cr, lengthOf(cr) * 0.72, SITE_OFFSET), cr, SITE_OFFSET);
    const a0 = lg.arcs[0];
    if (a0?.outer) add(beside(a0.outer, lengthOf(a0.outer) / 2, -SITE_OFFSET), a0.outer, -SITE_OFFSET);
  }
  const originals = reserve.length === 0 ? [] : spots.map((p) => sink.orbitPositions(p));
  spots.forEach((p, i) => {
    const role = palette.tech[i % palette.tech.length] as { role: string; template: string };
    const { poly, side } = laneSites[i]!;
    const dry = ([x, y]: PtV0): boolean => river === null || river.dist(x, y) >= river.width * 0.5 + 70;
    const occupied = reserve.length === 0 ? [] : [...sink.list.map(({ pos }) => pos), ...originals.slice(i + 1).flat()];
    out.push(...sink.addOrbit(role.template, slideReservedSite(p, poly, side, sink, reserve, dry, { occupied }), 'civilian'));
  });
  return out;
}
