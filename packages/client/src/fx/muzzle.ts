// Where a shot leaves a model that has no MUZZLE bone (2050 audit #12: fire started 5 u ahead of and 6 u above the model centre, up to 68 u from the barrel). Pure: no Babylon, so the rule is tested
// on plain boxes. The unit layer collects the corners of the model's meshes in sim space (x, y ground, z up) and `deriveMuzzle` picks the point.
//
// The order is the order of how much the model says about its gun:
//   barrel  meshes named like a barrel (BARREL, GUN, CANNON, LAUNCHER, TUBE; the mesh's own name or its parent's): the far end of those along the aim
//   turret  the meshes under the model's turret node(s): the far end of the turret along the aim, at the turret's own height
//   hull    the model's whole body without wheels, treads, rotors and exhausts: the forward-most point along the aim, at turret height (a fixed share of the body's height)
// A model with a real MUZZLE bone never comes here; the models that do are the content gap (`docs/qa/2050-audit-2026-10-22.md`, rank 12): they should get a MUZZLE bone per barrel.

export type MuzzleCorner = readonly [number, number, number];
/** The corners of one mesh's world-space box (eight of them), sim space. */
export interface MuzzleMesh { corners: readonly MuzzleCorner[] }
export interface MuzzleCandidates {
  /** Meshes whose own name or an ancestor's names a barrel. */
  barrel: readonly MuzzleMesh[];
  /** Meshes under a turret node. */
  turret: readonly MuzzleMesh[];
  /** Every body mesh: no wheels, treads, rotors, exhausts, smoke or flash sub-objects. */
  body: readonly MuzzleMesh[];
}
export type MuzzleSource = 'barrel' | 'turret' | 'hull';
export interface DerivedMuzzle { x: number; y: number; z: number; source: MuzzleSource }

/** Names that are not a gun: they are never the far end of the model (a rotor tip, a wheel, a flame or smoke node). Tested on the mesh's own name and its parent's, never the model's root (LIGHTWALL, RAIL-BATTERY). */
export const NOT_A_GUN = /rotor|prop|blade|tire|wheel|tread|exhaust|smoke|fire\d|flash|shadow|wake|dust|glow|light/i;
/** Names of a barrel. */
export const BARREL_NAME = /barrel|cannon|gun|launcher|tube|muzzle|emitter|lance/i;
/** Where on the body's height the hull fallback aims from: a gun sits well above the tracks and below the roof. */
export const TURRET_HEIGHT_SHARE = 0.6;
/** The corners within this share of the set's forward span of the far end count as "the far end". */
const TIP_SHARE = 0.12;

const cornersOf = (meshes: readonly MuzzleMesh[]): MuzzleCorner[] => meshes.flatMap((m) => [...m.corners]);

/** The point a shot leaves, or null when the model has no geometry (it is not loaded yet). `aimYaw` is the way the weapon points (the bearing to its target, else the model's heading). */
export function deriveMuzzle(c: MuzzleCandidates, aimYaw: number): DerivedMuzzle | null {
  const source: MuzzleSource | null = c.barrel.length > 0 ? 'barrel' : c.turret.length > 0 ? 'turret' : c.body.length > 0 ? 'hull' : null;
  if (source === null) return null;
  const chosen = cornersOf(source === 'barrel' ? c.barrel : source === 'turret' ? c.turret : c.body);
  if (chosen.length === 0) return null;
  const fx = Math.cos(aimYaw); const fy = Math.sin(aimYaw);
  const lx = -fy; const ly = fx;
  let fwd = -Infinity; let back = Infinity;
  for (const p of chosen) { const d = p[0] * fx + p[1] * fy; if (d > fwd) fwd = d; if (d < back) back = d; }
  const near = fwd - Math.max(0.5, (fwd - back) * TIP_SHARE);
  let lat = 0; let z = 0; let n = 0;
  for (const p of chosen) {
    if (p[0] * fx + p[1] * fy < near) continue;
    lat += p[0] * lx + p[1] * ly; z += p[2]; n++;
  }
  lat /= n; z /= n;
  if (source === 'hull') {
    let lo = Infinity; let hi = -Infinity;
    for (const p of chosen) { if (p[2] < lo) lo = p[2]; if (p[2] > hi) hi = p[2]; }
    z = lo + (hi - lo) * TURRET_HEIGHT_SHARE;
  }
  return { x: fwd * fx + lat * lx, y: fwd * fy + lat * ly, z, source };
}

// ── muzzle data (2050 look pass 2026-10-23) ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// A 2050 model's muzzle points are DATA (`unit-bindings.json` `muzzle`, made by `npm run content -- muzzles` from the model's own geometry, hand-placed where that is wrong): one point per
// barrel, kept in the rest frame of the node that carries it (a turret's pitch or yaw node, a soldier's hand bone, the model's root node), so a point turns and pitches with its barrel.

export type ShotPointSource = 'bone' | 'barrel' | 'turret' | 'weapon' | 'hull' | 'authored';
export interface ShotPoint {
  /** Model frame at rest (x forward, y up, z to the side), model units: what the tests and the report read. */
  at: readonly [number, number, number];
  /** The node that carries the point, by the model's own spelling. */
  follow: string;
  /** The point in `follow`'s own rest frame, model units: what the unit layer transforms by the node's world matrix. */
  local: readonly [number, number, number];
  source: ShotPointSource;
  /** `source: 'bone'`: the model's own MUZZLEnn node. */
  bone?: string;
  /** The model's own bone is in the wrong place: this point wins over it. */
  override?: boolean;
}
export interface ShotPoints {
  bounds: { min: readonly [number, number, number]; max: readonly [number, number, number] };
  points: readonly ShotPoint[];
  /** A soldier: the span of his firing clip to hold while he shoots (seconds into the clip), see `render/fireClip.ts`. */
  fire?: { clip: string; from: number; to: number };
}

/** Where a supply source's crate pile stands on its deck (`unit-bindings.json` `pile`): `local` is in the rest frame of the node `follow`, model units. */
export interface PilePlace { at: readonly [number, number, number]; follow: string; local: readonly [number, number, number] }

/** The barrel a muzzle name asks for: `MUZZLE` and `MUZZLE01` are the first, `MUZZLE02` the second; `fx:primary:1` is the second. null for a name that is no muzzle. */
export function barrelOfName(name: string): number | null {
  const fx = /^(?:fx|launch|flash|recoil):(?:primary|secondary|tertiary):(\d+)$/.exec(name);
  if (fx !== null) return Number(fx[1]);
  const m = /^muzzle(\d*)$/i.exec(name);
  if (m === null) return null;
  return m[1] === '' ? 0 : Math.max(0, Number(m[1]) - 1);
}

/** The point of barrel `barrel`: a model with fewer points than the sim has barrels fires from its first. */
export function pointOfBarrel(p: ShotPoints, barrel: number): ShotPoint {
  return p.points[barrel < 0 || barrel >= p.points.length ? 0 : barrel] as ShotPoint;
}

/** Whether a point is a place a shot can leave: inside the model's box (a hair of slack for a barrel tip). The test of `unit-bindings.json`. */
export function pointInsideBounds(at: readonly [number, number, number], b: ShotPoints['bounds'], slack = 0.02): boolean {
  for (let k = 0; k < 3; k++) {
    const span = (b.max[k] as number) - (b.min[k] as number);
    const v = at[k] as number;
    if (v < (b.min[k] as number) - span * slack || v > (b.max[k] as number) + span * slack) return false;
  }
  return true;
}

/**
 * Which barrel each shot leaves from. The sim numbers a weapon's barrels from its config (`WeaponsConfig.barrels`), which no 2050 object sets, so every `weaponFired` says barrel 0 and a twin-barrel
 * gun fired from its first barrel only (2050 report 2026-10-24: "there are two barrels so it should be coming from both"). The client counts the shots instead: one counter per shooter and
 * weapon slot, handing out 0, 1, ..., count-1, 0 ... for a model with `count` muzzle points. A model with one point (or none) keeps the sim's number. Should a sim ever number the barrels itself
 * (a non-zero barrel arrives for a shooter and slot), that numbering is taken as it comes and the counter leaves the pair alone. Pure; the look host owns one.
 */
export class BarrelCycle {
  private readonly next = new Map<number, number>();
  private readonly simDriven = new Set<number>();

  /** The barrel of this shot. `simBarrel` is what the event carried. */
  take(source: number, slot: string, count: number, simBarrel: number): number {
    if (count <= 1) return simBarrel;
    const key = source * 4 + Math.max(0, ['primary', 'secondary', 'tertiary'].indexOf(slot));
    if (simBarrel !== 0) this.simDriven.add(key);
    if (this.simDriven.has(key)) return simBarrel % count;
    const n = this.next.get(key) ?? 0;
    this.next.set(key, (n + 1) % count);
    return n;
  }

  clear(): void { this.next.clear(); this.simDriven.clear(); }
}
