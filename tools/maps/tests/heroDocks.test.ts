// Every hero map (docs/plans/hero-maps.md section 1): each start's defensible pocket holds exactly two supply docks, on open ground the harvesters can walk to from the start,
// off the roads and out of the mouths, and the docks of a pocket and its image are a 180-degree pair. Before this rule Hollow Pines had none inside either pocket (its nearest dock was
// 793 units from a start) and Calder Ford had two.
import { describe, expect, it } from 'vitest';
import { PASS_BLOCK } from '../../../packages/mapkit/src';
import { boxRoadGap, roadLines, type Pt } from '../hero/kit';
import { buildCalderFord, mouthGates as calderGates } from '../hero/calder-ford';
import { buildHollowPines, mouthGates as hollowGates } from '../hero/hollow-pines';
import { buildSaltreach, mouthGates as saltGates, rotK as saltRot } from '../hero/saltreach';
import { buildMarrowdyke, mouthGates as marrowGates, rotK as marrowRot } from '../hero/marrowdyke';
import { buildAshgrove, mouthGates as ashGates, rotK as ashRot } from '../hero/ashgrove';
import { buildBrightmesa, mouthGates as brightGates, rotK as brightRot } from '../hero/brightmesa';
import { buildRedcut, mouthGates as redGates, rotK as redRot } from '../hero/redcut';
import { buildColdwater, mouthGates as coldGates, rotK as coldRot } from '../hero/coldwater';
import { buildHollowmere, mouthGates as hollowmereGates, rotK as hollowmereRot } from '../hero/hollowmere';
import { buildIronvale, mouthGates as ironGates, rotK as ironRot } from '../hero/ironvale';

/** The pocket's reach round the start: inside the ring of its bluff or wall (the nearest ring is 575 out on Calder Ford, 600 on Hollow Pines). */
const POCKET_R = 560;
const BORDER = 30;

/** The k-th symmetry image of a point: the half turn on the two-player maps, the quarter turn on the four-player ones. */
const half = (size: number) => (p: Pt, k: number): Pt => (k % 2 === 0 ? p : [size - p[0], size - p[1]]);

const MAPS = [
  { name: 'Calder Ford', build: buildCalderFord, gates: calderGates, players: 2, images: [0, 1], image: half(3200) },
  { name: 'Hollow Pines', build: buildHollowPines, gates: hollowGates, players: 2, images: [0, 1], image: half(3200) },
  { name: 'Saltreach', build: buildSaltreach, gates: saltGates, players: 4, images: [0, 1, 2, 3], image: saltRot },
  { name: 'Marrowdyke', build: buildMarrowdyke, gates: marrowGates, players: 4, images: [0, 1, 2, 3], image: marrowRot },
  { name: 'Ashgrove', build: buildAshgrove, gates: ashGates, players: 4, images: [0, 1, 2, 3], image: ashRot },
  { name: 'Brightmesa', build: buildBrightmesa, gates: brightGates, players: 6, images: [0, 1, 2, 3, 4, 5], image: brightRot },
  { name: 'Redcut', build: buildRedcut, gates: redGates, players: 4, images: [0, 1, 2, 3], image: redRot },
  { name: 'Coldwater Basin', build: buildColdwater, gates: coldGates, players: 6, images: [0, 1, 2, 3, 4, 5], image: coldRot },
  { name: 'Hollowmere', build: buildHollowmere, gates: hollowmereGates, players: 6, images: [0, 1, 2, 3, 4, 5], image: hollowmereRot },
  { name: 'Ironvale', build: buildIronvale, gates: ironGates, players: 6, images: [0, 1, 2, 3, 4, 5], image: ironRot },
] as const;

describe.each(MAPS)('$name supply docks', ({ build, gates, players, images, image }) => {
  const m = build();
  const folder = m.toFolder({ sizeClass: 'custom', timeOfDay: 'afternoon' });
  const doc = folder.doc;
  const cx = m.sx - 1;
  const docks = doc.objects.filter((o) => o.template === 'u2050.SupplyDock');
  const starts = doc.players.map((p) => p.start as Pt);
  const lines = roadLines(doc.roads, doc.bridges ?? []);
  const at = (p: readonly number[]): number => (Math.floor((p[1] as number) / 10) + BORDER) * cx + Math.floor((p[0] as number) / 10) + BORDER;
  const open = (i: number): boolean => folder.passability[i] !== PASS_BLOCK;

  /** Cells a ground unit reaches from the start, 4-connected over cells that are not forced shut. */
  const reach = (s: Pt): Uint8Array => {
    const seen = new Uint8Array(cx * cx); const stack = [at(s)]; seen[at(s)] = 1;
    while (stack.length > 0) {
      const c = stack.pop() as number; const x = c % cx; const y = Math.floor(c / cx);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx; const ny = y + dy; if (nx < 0 || ny < 0 || nx >= cx || ny >= cx) continue;
        const n = ny * cx + nx; if (seen[n] === 0 && open(n)) { seen[n] = 1; stack.push(n); }
      }
    }
    return seen;
  };

  it('has exactly two supply docks inside each start pocket', () => {
    expect(starts.length).toBe(players);
    for (const s of starts) expect(docks.filter((d) => Math.hypot(d.pos[0] - s[0], d.pos[1] - s[1]) < POCKET_R).length).toBe(2);
  });

  it('puts them on ground the start can walk to, off every road and out of every mouth, owned the normal way (neutral)', () => {
    const g = gates();
    const mouths = images.flatMap((k) => g.map((x) => image(x.centre, k)));
    for (const s of starts) {
      const seen = reach(s);
      for (const d of docks.filter((o) => Math.hypot(o.pos[0] - s[0], o.pos[1] - s[1]) < POCKET_R)) {
        expect(seen[at(d.pos)], `${d.uid} reachable`).toBe(1);
        expect(boxRoadGap(d.pos as Pt, 0, [6, 6], lines).gap, `${d.uid} road`).toBeGreaterThanOrEqual(0);
        expect(mouths.every((c) => Math.hypot(c[0] - d.pos[0], c[1] - d.pos[1]) > 90), `${d.uid} mouth`).toBe(true);
        expect(d.owner).toBe('neutral');
      }
    }
  });

  it('keeps every pocket a symmetry image of the first (a half turn for two starts, quarter turns for four)', () => {
    const near = (s: Pt): Pt[] => docks.filter((d) => Math.hypot(d.pos[0] - s[0], d.pos[1] - s[1]) < POCKET_R).map((d) => d.pos as Pt);
    const fmt = (ps: Pt[]): string[] => ps.map((p) => `${Math.round(p[0] * 10) / 10},${Math.round(p[1] * 10) / 10}`).sort();
    const mine = fmt(near(starts[0] as Pt));
    // the half and quarter turns are exact; a sixth turn is not (the positions are rounded to a tenth after turning), so six-fold maps match to within half a unit
    const sixFold = images.length === 6;
    for (const k of images.slice(1)) {
      const theirs = near(starts[k] as Pt).map((p) => image(p, -k));
      if (!sixFold) { expect(fmt(theirs), `start ${k + 1}`).toEqual(mine); continue; }
      const first = near(starts[0] as Pt);
      expect(theirs.length, `start ${k + 1}`).toBe(first.length);
      for (const t of theirs) expect(first.some((f) => Math.hypot(f[0] - t[0], f[1] - t[1]) < 0.5), `start ${k + 1} dock ${t}`).toBe(true);
    }
  });
});
