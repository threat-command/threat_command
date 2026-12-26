// The 2050 structures' footprints, fitted to their models (solar.io, 2026-10-23: "the green/yellow/red boxes around buildings seem very large. On the current map sizes it is difficult to
// even get the initial core buildings deployed": fit the footprints to the models, keep the spacing sensible).
//
// ONE SOURCE OF TRUTH: the model, drawn at its bound scale. Zero Hour's footprint (`footprints.json`, now only a "design size") is read ONE way: `scaleOf` uses it to pick how big a model
// is drawn (the same Zero Hour class ratios as before, so the art does not change). The ruleset's footprint is then READ OFF the drawn model, here, with a small margin. The footprint
// never feeds the scale again, so the two cannot chase each other: change the art's scale and the footprint follows; change a footprint number and nothing moves.
//
// "Read off the model" means its top-down silhouette (`glbHull`, the convex hull of every vertex, committed in `art-index.json` as `hulls`), turned by the binding's `turnDeg` the way the
// client turns the art onto its heading, then the half-extents of that hull about the object's origin along the heading (`major`) and across it (`minor`). A turned model's accessor box
// (`extents`) over-states it by up to 40 percent (the Foundry), which is why the box alone is not used.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Geometry { shape: string; majorRadius: number; minorRadius: number; height: number; small?: boolean }

export interface FootprintFit {
  schema: 'gen.footprint-fit/0';
  about: string;
  /** World units added to every side of the model, so two touching footprints leave a lane the width of 2 x margin between the models. */
  margin: number;
  /** The margin is at most this fraction of the model's half-size on that side. */
  marginFraction: number;
  /** Objects that keep their design footprint. */
  keep: string[];
  /** Kinds that keep their design footprint (a wall segment fills its footprint so segments meet). */
  keepKinds: string[];
  /** The sign of the client's turn in the hull's (x, z) frame: +1 or -1, checked by the tests against every turned model. */
  turnSign: 1 | -1;
}

export const FIT_FILE = 'tools/content/footprint-fit.json';

export function readFit(repo: string): FootprintFit {
  const raw = JSON.parse(readFileSync(join(repo, FIT_FILE), 'utf8')) as FootprintFit;
  if (raw.schema !== 'gen.footprint-fit/0') throw new Error(`${FIT_FILE}: not a gen.footprint-fit/0 file`);
  return raw;
}

/** Up to the next even number: footprints sit on the pathfinder's 5-unit raster, and an even radius keeps whole-number cells. */
export const evenUp = (v: number): number => Math.ceil(v / 2 - 1e-9) * 2;

/** The half-extents of a hull (model units) about the origin after turning it by `turnDeg`: along the heading (x) and across it (z). */
export function halfExtents(hull: readonly (readonly [number, number])[], turnDeg: number, turnSign: 1 | -1 = 1): [number, number] {
  const t = (turnSign * turnDeg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  let hx = 0;
  let hz = 0;
  for (const [x, z] of hull) {
    hx = Math.max(hx, Math.abs(x * c + z * s));
    hz = Math.max(hz, Math.abs(-x * s + z * c));
  }
  return [hx, hz];
}

/** The fitted geometry of one structure: the model's half-extents at `scale` plus the margin, up to even numbers. The height stays the design's. */
export function fitGeometry(design: Geometry, hull: readonly (readonly [number, number])[], turnDeg: number, scale: number, fit: FootprintFit): Geometry {
  const [hx, hz] = halfExtents(hull, turnDeg, fit.turnSign);
  return { ...design, shape: 'box', majorRadius: evenUp(hx * scale + marginFor(hx * scale, fit)), minorRadius: evenUp(hz * scale + marginFor(hz * scale, fit)) };
}

/** The margin on one side of a model whose half-size is `half`: `margin`, but no more than `marginFraction` of the half-size (a tripwire does not grow a 4-unit apron). */
export function marginFor(half: number, fit: FootprintFit): number {
  return Math.min(fit.margin, fit.marginFraction * half);
}

/** Whether `fit` applies to an object: it has a hull, and it is neither listed nor of a kept kind. */
export function isFitted(id: string, kinds: readonly string[], fit: FootprintFit): boolean {
  return kinds.includes('structure') && !fit.keep.includes(id) && !kinds.some((k) => fit.keepKinds.includes(k));
}
