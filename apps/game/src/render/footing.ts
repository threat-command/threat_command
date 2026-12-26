// What a 2050 model stands on, measured once per unit from the art itself: the place and width of its belts or tyres, or the stride and the prints of its feet. The marks on the ground (`groundMarks.ts`)
// are made from it, so a rebuilt model leaves its own marks with nothing to keep in step. World units throughout, sideways from the centre line.
import { AbstractMesh, Matrix, Vector3, VertexBuffer, type TransformNode } from '@babylonjs/core';
import { isFootNode } from '@threat-command/client/render/stateLogic';

/** Bands that follow the unit's line: a belt or a line of tyres, `half` its half width. */
export interface BandFooting { kind: 'belt' | 'tyre'; lanes: readonly { offset: number; half: number }[] }
/** Prints: `every` units from one print of a side to the next (the sides take turns), `offset` from the centre line, and the half width and half length of one print. */
export interface StepFooting { kind: 'step'; every: number; offset: number; half: number; long: number }
export type Footing = BandFooting | StepFooting;

export interface FootingPart {
  nodes: ReadonlyMap<string, TransformNode>;
  walk: { gait: { native: number; reach: number }; modelScale: number; base: number; loopSeconds: number } | null;
}

interface Extent { lo: number; hi: number }
const widen = (e: Extent, v: number): void => { if (v < e.lo) e.lo = v; if (v > e.hi) e.hi = v; };

/** How far a node's meshes reach sideways, in the frame of the unit. */
function sideways(node: TransformNode, toUnit: Matrix): Extent | null {
  const e: Extent = { lo: Infinity, hi: -Infinity };
  const at = new Vector3();
  for (const m of [node, ...node.getChildMeshes(false)]) {
    if (!(m instanceof AbstractMesh) || m.getTotalVertices() === 0) continue;
    m.computeWorldMatrix(true);
    const box = m.getBoundingInfo().boundingBox;
    const w = m.getWorldMatrix().multiply(toUnit);
    for (const x of [box.minimum.x, box.maximum.x]) for (const y of [box.minimum.y, box.maximum.y]) for (const z of [box.minimum.z, box.maximum.z]) {
      Vector3.TransformCoordinatesFromFloatsToRef(x, y, z, w, at);
      widen(e, at.z);
    }
  }
  return e.hi > e.lo ? e : null;
}

/** The part of a leg that touches the ground: the middle and size of its lowest twentieth. Null for a bone with no mesh of its own. */
function sole(node: TransformNode, toUnit: Matrix): { offset: number; half: number; long: number } | null {
  const pts: number[] = [];
  const at = new Vector3();
  let low = Infinity, high = -Infinity;
  for (const m of [node, ...node.getChildMeshes(false)]) {
    if (!(m instanceof AbstractMesh)) continue;
    const pos = m.getVerticesData(VertexBuffer.PositionKind);
    if (pos === null || pos === undefined) continue;
    m.computeWorldMatrix(true);
    const w = m.getWorldMatrix().multiply(toUnit);
    for (let i = 0; i + 2 < pos.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(pos[i] as number, pos[i + 1] as number, pos[i + 2] as number, w, at);
      pts.push(at.x, at.y, at.z);
      if (at.y < low) low = at.y;
      if (at.y > high) high = at.y;
    }
  }
  if (pts.length === 0) return null;
  const x: Extent = { lo: Infinity, hi: -Infinity }, z: Extent = { lo: Infinity, hi: -Infinity };
  const cut = low + (high - low) * 0.05 + 1e-3;
  for (let i = 0; i < pts.length; i += 3) if ((pts[i + 1] as number) <= cut) { widen(x, pts[i] as number); widen(z, pts[i + 2] as number); }
  return { offset: Math.abs(z.lo + z.hi) / 2, half: (z.hi - z.lo) / 2, long: (x.hi - x.lo) / 2 };
}

const mean = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
const between = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Bands from the sideways reach of each belt or tyre: one a side, or one in the middle for a bike. A steered tyre reads wide, so the narrowest of a side says how wide they are. */
function bandsOf(kind: 'belt' | 'tyre', parts: readonly Extent[], minHalf: number, maxHalf: number): BandFooting | null {
  if (parts.length === 0) return null;
  const half = between(Math.min(...parts.map((e) => (e.hi - e.lo) / 2)), minHalf, maxHalf);
  const mids = parts.map((e) => (e.lo + e.hi) / 2);
  const out = mean(mids.map(Math.abs));
  if (out < half) return { kind, lanes: [{ offset: 0, half }] };
  return { kind, lanes: [{ offset: out, half }, { offset: -out, half }] };
}

/**
 * What the model stands on. `unit` is the node the model hangs under, standing at the unit's place and heading at true scale. Null while the art cannot say (a walker's stride is known from its first
 * walking frame on), and for art with nothing that touches the ground (a hover hull).
 */
export function footingOf(unit: TransformNode, parts: readonly FootingPart[], infantry: boolean): Footing | null {
  unit.computeWorldMatrix(true);
  const toUnit = Matrix.Invert(unit.getWorldMatrix());
  const belts: Extent[] = [], tyres: Extent[] = [];
  for (const p of parts) for (const [name, node] of p.nodes) {
    const list = /^TREADS[LR]\d*$/i.test(name) ? belts : /^TIRE_[A-Z]+\d*$/i.test(name) ? tyres : null;
    if (list === null) continue;
    const e = sideways(node, toUnit);
    if (e !== null) list.push(e);
  }
  const bands = bandsOf('belt', belts, 1.2, 5) ?? bandsOf('tyre', tyres, 0.75, 1.9);
  if (bands !== null) return bands;
  for (const p of parts) {
    if (p.walk === null) continue;
    const { gait, modelScale, base, loopSeconds } = p.walk;
    const cycle = (gait.native * modelScale * loopSeconds) / (base > 0 ? base : 1);
    if (!(cycle > 0)) continue;
    const legs = [...p.nodes].filter(([name]) => isFootNode(name) && /^LEG/i.test(name));
    const reach = gait.reach * modelScale;
    // a soldier's print is drawn a little over his boot's size: at the height the game is played from, true size is a speck
    // a rigged body (L_Foot, R_Foot): the feet stand about two thirds of their mean distance off the middle, the rest is the stride's
    if (legs.length === 0) {
      const long = infantry ? between(reach * 0.75, 1.9, 4) : between(reach * 0.27, 2.2, 6);
      return { kind: 'step', every: Math.max(cycle, long * 3), offset: Math.max(reach * 0.6, long * 0.55), half: long * 0.48, long };
    }
    const soles = legs.map(([, node]) => sole(node, toUnit)).filter((s) => s !== null);
    const offset = soles.length > 0 ? mean(soles.map((s) => s.offset)) : reach * 0.7;
    const half = between(soles.length > 0 ? mean(soles.map((s) => s.half)) : 1, 0.8, 4.5);
    const long = between(soles.length > 0 ? mean(soles.map((s) => s.long)) : 1, 0.8, 4.5);
    // each side plants half the legs in a cycle; closer than this the prints run together into a line
    return { kind: 'step', every: Math.max(cycle / Math.max(1, legs.length / 2), long * 3.2, 5), offset: Math.max(offset, half), half, long };
  }
  return null;
}
