// Stage 9, resources (docs/plans/maps-2050.md 4.3): supply sites by palette role, most important first. Two main sites just outside each base's build-list footprint,
// `expansions` sites per start along its half of the centre lane, and a contested pair at the centre. The second half is the rotation of the first, so every start has the
// same supply path distances by construction (the analyser measures it anyway).

import type { MapPaletteV0, MapSrcObjectV0, PtV0 } from '@threat-command/packs';
import { rot } from './frame';
import type { Frame } from './frame';
import type { LaneGraph } from './lanes';

const COS40 = 0.766044443118978;
const SIN40 = 0.642787609686539;
const r1 = (n: number): number => Math.round(n);

/** The point `dist` along a polyline from its first point, and the unit normal there. */
function along(poly: readonly PtV0[], dist: number): { p: PtV0; n: PtV0 } {
  let left = dist;
  for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i] as PtV0;
    const b = poly[i + 1] as PtV0;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.sqrt(dx * dx + dy * dy);
    if (left <= l || i + 2 === poly.length) {
      const t = Math.min(1, left / l);
      return { p: [a[0] + dx * t, a[1] + dy * t], n: [-dy / l, dx / l] };
    }
    left -= l;
  }
  return { p: poly[0] as PtV0, n: [0, 1] };
}

export function placeResources(f: Frame, palette: MapPaletteV0, starts: readonly PtV0[], g: LaneGraph, padRadius: number, expansions: number): MapSrcObjectV0[] {
  const sites: { template: string; pos: PtV0 }[] = [];
  const s1 = starts[0] as PtV0;
  const c = g.centre;
  const dx = c[0] - s1[0];
  const dy = c[1] - s1[1];
  const l = Math.sqrt(dx * dx + dy * dy);
  const ux = dx / l;
  const uy = dy / l;
  const reach = padRadius - 60 + 20; // buildListRadius + 20: just outside the footprint
  for (const sgn of [1, -1]) {
    const vx = ux * COS40 - sgn * uy * SIN40;
    const vy = uy * COS40 + sgn * ux * SIN40;
    sites.push({ template: palette.supply.main, pos: [r1(s1[0] + vx * reach), r1(s1[1] + vy * reach)] });
  }
  // the first half of the centre route, exit to centre, and its length
  const route = [g.exits[0] as PtV0, g.lanes.find((x) => x.role === 'center' && x.target === 1)!.points[1] as PtV0, c];
  let total = 0;
  for (let i = 0; i + 1 < route.length; i++) total += Math.sqrt((route[i + 1]![0] - route[i]![0]) * (route[i + 1]![0] - route[i]![0]) + (route[i + 1]![1] - route[i]![1]) * (route[i + 1]![1] - route[i]![1]));
  for (let k = 1; k <= expansions; k++) {
    const { p, n } = along(route, (total * 0.7 * k) / (expansions + 1));
    const side = k % 2 === 1 ? 40 : -40;
    sites.push({ template: palette.supply.expansion, pos: [r1(p[0] + n[0] * side), r1(p[1] + n[1] * side)] });
  }
  // contested: a rotation-symmetric pair on either side of the centre
  const cn: PtV0 = [-uy, ux];
  const contested: PtV0[] = [[r1(c[0] + cn[0] * 120), r1(c[1] + cn[1] * 120)], [r1(c[0] - cn[0] * 120), r1(c[1] - cn[1] * 120)]];
  const out: MapSrcObjectV0[] = [];
  let n = 1;
  const push = (template: string, pos: PtV0): void => void out.push({ uid: `o${String(n++).padStart(4, '0')}`, template, pos, z: 0, angle: 0, owner: 'neutral', name: null });
  for (const s of sites) push(s.template, s.pos);
  for (const s of sites) push(s.template, rot(f, s.pos).map(r1) as PtV0);
  for (const p of contested) push(palette.supply.expansion, p);
  return out;
}
