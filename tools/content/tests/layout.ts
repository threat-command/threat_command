// The AI's base placement against the committed 2050 ruleset, with the sim's own rules: the build list turned about its command centre (`buildListAngle`, `placeBuildList`) and each entry
// tried with `isLegalToBuild` (the flags the AI uses, `terrain` and `noOverlap`, which include the factory exit lanes) before the next is put down, on flat ground.
import { buildListAngle, flat, isLegalToBuild, placeBuildList } from '@threat-command/sim';
import type { Geometry, LegalBuildCode, SimContent, Vec2 } from '@threat-command/sim';
import { u2050Host } from '../../../packages/mapkit/cli/u2050Host';

export interface EntryResult {
  template: string; pos: Vec2; yaw: number; code: LegalBuildCode;
  /** The footprint's four corners in world units. */
  corners: Vec2[];
  /** Distance from the command centre to the footprint's farthest corner. */
  reach: number;
}
export interface PlanResult { faction: string; angle: number; entries: EntryResult[]; fits: boolean; widest: number; /** The least gap between any two footprints of the list, world units. */ narrowest: number }

const GROUND = 4000;

/** The four corners of a box footprint at `pos` turned by `yaw`. */
export function corners(g: Pick<Geometry, 'majorRadius' | 'minorRadius'>, pos: Vec2, yaw: number): Vec2[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).map(([a, b]) => ({ x: pos.x + a * g.majorRadius * c - b * g.minorRadius * s, y: pos.y + a * g.majorRadius * s + b * g.minorRadius * c }));
}

const distToSegment = (p: Vec2, a: Vec2, b: Vec2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/** The gap between two convex quadrilaterals that do not overlap: the least vertex-to-edge distance either way. */
export function gapBetween(p: readonly Vec2[], q: readonly Vec2[]): number {
  let best = Infinity;
  for (const [a, b] of [[p, q], [q, p]] as const) for (const v of a) for (let i = 0; i < b.length; i++) best = Math.min(best, distToSegment(v, b[i] as Vec2, b[(i + 1) % b.length] as Vec2));
  return best;
}

/** A fresh world on flat ground, the committed ruleset's templates, the sim's real parts. */
export const flatWorld = () => u2050Host().world(flat(GROUND / 10, GROUND / 10, 0));

/** Every plan of the ruleset laid out at `start` turned by `angle` (default the AI's own), each on a fresh world. */
export function layOut(content: SimContent, start: Vec2 = { x: GROUND / 2, y: GROUND / 2 }, angle?: number): PlanResult[] {
  const out: PlanResult[] = [];
  for (const plan of content.skirmishAi.values()) {
    const world = flatWorld();
    const anchor = plan.buildList.find((b) => world.content.template(b.template)?.kinds.includes('commandCenter'));
    if (anchor === undefined) continue;
    const a = angle ?? buildListAngle(start, world.map.fullExtent, world.content.gameData.ai.rotateBases);
    const placed = placeBuildList(plan.buildList.map((b) => b.pos), anchor.pos, start, a);
    const entries: EntryResult[] = [];
    plan.buildList.forEach((b, k) => {
      const pos = placed[k] as Vec2;
      const yaw = (b.angleDeg * Math.PI) / 180 + a;
      const code = isLegalToBuild(world, null, b.template, pos, yaw, ['terrain', 'noOverlap']);
      const g = world.content.template(b.template)!.geometry;
      const cs = corners(g, pos, yaw);
      entries.push({ template: b.template, pos, yaw, code, corners: cs, reach: Math.max(...cs.map((c) => Math.hypot(c.x - start.x, c.y - start.y))) });
      if (code === 'ok' || b === anchor) world.buildComplete(world.create(b.template, 1, { x: pos.x, y: pos.y, z: 0 }, yaw));
    });
    let narrowest = Infinity;
    for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) narrowest = Math.min(narrowest, gapBetween((entries[i] as EntryResult).corners, (entries[j] as EntryResult).corners));
    out.push({ faction: plan.faction, angle: a, entries, fits: entries.every((e, k) => e.code === 'ok' || plan.buildList[k] === anchor), widest: Math.max(...entries.map((e) => e.reach)), narrowest });
  }
  return out;
}
