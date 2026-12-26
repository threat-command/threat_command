// The 2050 Canopy's hard-light dome as the person sees it (docs/components/dome-shield.md R6, R7). Pure: the worker's dome list and the three dome events in, the per-dome numbers the
// renderer's instance buffers hold out (apps/game/src/render/domeLayer.ts draws them).
//
// Why it looks as it does. The base shield is a wide energy haze laid on the ground that greys and softens what is under it, so you can tell something is there but not what. The Canopy's
// dome is the opposite on purpose: a small, crisp geodesic shell that moves with its vehicle, made of flat triangular panels with lit seams, clear inside. It never greys, blurs or tints
// the units under it; they read exactly as they would without it. What it tells at a glance is how much charge is left: a whole, bright shell is full, a shell missing panels and
// flickering is nearly empty, a dashed ring on the ground is a dome that is down and recharging.

import type { DomeView, SimEvent } from '@threat-command/sim';

/** The dome's look, in one place. Times in seconds. */
export const DOME_LOOK = {
  /** The shell's height over its radius: a low canopy, not a full hemisphere, so it stays a frame round the units rather than a bubble over them. */
  heightRatio: 0.6,
  /** Icosphere subdivisions: 2 gives 160 panels on the half shell, each about 30 world units across at the Canopy's radius (a tank is about 30 long). */
  subdivisions: 2,
  /** A soaked hit: the panels round the point flash and a ripple runs out over the shell for this long. */
  hitSeconds: 0.6,
  /** The panels fly apart over this long when the dome breaks (or its carrier is lost). */
  shatterSeconds: 0.8,
  /** The shell builds back up from the ground over this long when it is restored. */
  restoreSeconds: 0.55,
  /** How fast the drawn charge follows the told one (per second): a tick's step reads as a slide, not a jump. */
  chargeEase: 7,
  /** The height (radians above the ground) a hit is drawn at on the side facing the shooter: the sim names the direction, not a height (its point is at the carrier's height). High on the shell, because only the half of the shell facing the camera is drawn: at 0.5 a hit from the far side of the camera lit panels nobody could see (2026-12-13). */
  hitElevation: 0.95,
  /** At most this many domes are drawn at once (a large fight has a handful). */
  maxDomes: 48,
} as const;

/** A time that has not happened (a dome that never broke, was never raised, is not lost). */
const NONE = Number.NEGATIVE_INFINITY;

/** Floats per dome in each instance buffer (one vec4 each). */
export const DOME_VEC4 = 4;

/** The half shell as flat panels: three vertices per panel, no sharing, so every panel has its own flat normal and its own seams. */
export interface DomeGeometry {
  /** xyz per vertex on the unit sphere, y up, y >= 0 (the renderer squashes y by `heightRatio`). */
  readonly positions: Float32Array;
  /** Barycentric corner per vertex ((1,0,0), (0,1,0), (0,0,1)): the distance to the panel's seams in the fragment shader. */
  readonly bary: Float32Array;
  /** Per vertex: the panel's centre on the unit sphere (xyz) and a stable 0..1 number for the panel (w), the same for its three vertices. */
  readonly facet: Float32Array;
  /** Panels. */
  readonly panels: number;
}

type V3 = [number, number, number];
const norm = (v: V3): V3 => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };

/** A stable 0..1 number for an integer (panel or dome seeds; not random, the same on every machine). */
export function seedOf(n: number): number {
  let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * The geodesic half shell: an icosahedron turned so a vertex points straight up, subdivided `subdivisions` times onto the sphere, and the panels above the equator kept. With a vertex at
 * the top the equator runs along panel edges from the first subdivision on, so the shell's foot is a clean circle of edges at y = 0 and no panel is cut.
 */
export function domeGeometry(subdivisions: number = DOME_LOOK.subdivisions): DomeGeometry {
  const p = (1 + Math.sqrt(5)) / 2;
  const raw: V3[] = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]];
  // turn about z so that vertex 1 (1, p, 0) points up: then the icosahedron's rings lie flat
  const a = Math.atan2(1, p);
  const ca = Math.cos(a), sa = Math.sin(a);
  let verts: V3[] = raw.map((v) => norm([v[0] * ca - v[1] * sa, v[0] * sa + v[1] * ca, v[2]]));
  let faces: [number, number, number][] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let s = 0; s < subdivisions; s++) {
    const mid = new Map<string, number>();
    const next: [number, number, number][] = [];
    const m = (i: number, j: number): number => {
      const k = i < j ? `${i}_${j}` : `${j}_${i}`;
      const have = mid.get(k);
      if (have !== undefined) return have;
      const vi = verts[i] as V3, vj = verts[j] as V3;
      verts.push(norm([(vi[0] + vj[0]) / 2, (vi[1] + vj[1]) / 2, (vi[2] + vj[2]) / 2]));
      mid.set(k, verts.length - 1);
      return verts.length - 1;
    };
    for (const [i, j, k] of faces) {
      const ij = m(i, j), jk = m(j, k), ki = m(k, i);
      next.push([i, ij, ki], [j, jk, ij], [k, ki, jk], [ij, jk, ki]);
    }
    faces = next;
  }
  verts = verts.map((v) => [v[0], Math.abs(v[1]) < 1e-9 ? 0 : v[1], v[2]]);
  const kept = faces.filter(([i, j, k]) => ((verts[i] as V3)[1] + (verts[j] as V3)[1] + (verts[k] as V3)[1]) / 3 > 1e-6);
  const n = kept.length;
  const positions = new Float32Array(n * 9);
  const bary = new Float32Array(n * 9);
  const facet = new Float32Array(n * 12);
  kept.forEach((f, fi) => {
    const c = norm([0, 1, 2].reduce<V3>((acc, q) => { const v = verts[f[q] as number] as V3; return [acc[0] + v[0], acc[1] + v[1], acc[2] + v[2]]; }, [0, 0, 0]));
    const seed = seedOf(fi * 7 + 3);
    for (let q = 0; q < 3; q++) {
      const v = verts[f[q] as number] as V3;
      const o = fi * 3 + q;
      positions.set(v, o * 3);
      bary[o * 3 + q] = 1;
      facet.set([c[0], c[1], c[2], seed], o * 4);
    }
  });
  return { positions, bary, facet, panels: n };
}

/** `#rrggbb` (or `#rgb`) as 0..1 channels into `out`; a light grey for anything unreadable. */
export function hexInto(hex: string | null | undefined, out: Float32Array, at: number): void {
  const h = (hex ?? '').charCodeAt(0) === 35 ? (hex as string).slice(1) : (hex ?? '');
  const full = h.length === 3 ? `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) { out[at] = 0.75; out[at + 1] = 0.75; out[at + 2] = 0.75; return; }
  out[at] = parseInt(full.slice(0, 2), 16) / 255;
  out[at + 1] = parseInt(full.slice(2, 4), 16) / 255;
  out[at + 2] = parseInt(full.slice(4, 6), 16) / 255;
}

/** How bright a soaked hit's flash is, 0.45..1: gentle in the amount (a square root), so a rifle's 20 points still shows and a tank shell's 300 is not a white-out. */
export function hitStrength(amount: number): number {
  const a = Math.max(0, amount);
  return Math.min(1, 0.45 + 0.55 * Math.sqrt(a / 160));
}

/** What the tracker needs of the frame to place a dome: where its carrier is drawn now (between the last two ticks), and the ground. Writes into `out` and says whether it found it. */
export interface DomePlace {
  carrierAt(id: number, out: { x: number; y: number }): boolean;
  heightAt(x: number, y: number): number;
  colorOf(owner: number): string | null | undefined;
}

/** The instance buffers one frame fills: six vec4 per dome, in the order of the arrays. */
export interface DomeInstances {
  /** Babylon centre on the ground (x, height of the ground plane under it, -y) and the radius. */
  readonly centre: Float32Array;
  /** The owner's colour (rgb) and the drawn charge (a, 0..1). */
  readonly tint: Float32Array;
  /** Two hit slots: the direction on the unit shell (Babylon axes, xyz) and the age in seconds (w; -1 none). */
  readonly hitA: Float32Array;
  readonly hitB: Float32Array;
  /** x seconds since it broke or was lost (-1 standing), y seconds since it was restored or raised (-1 none), z and w the two hits' strengths. */
  readonly state: Float32Array;
  /** x the dome's own 0..1 number (its flicker is not in step with its neighbours'), y 1 while the carrier is gone (no ring left behind) or 2 while the dome is doubled, zw the ground's slope along Babylon x and z. */
  readonly misc: Float32Array;
}

export function domeInstances(max: number = DOME_LOOK.maxDomes): DomeInstances {
  const f = (): Float32Array => new Float32Array(max * DOME_VEC4);
  return { centre: f(), tint: f(), hitA: f(), hitB: f(), state: f(), misc: f() };
}

interface Tracked {
  id: number; owner: number; radius: number;
  /** The charge the last tick told, and the drawn one easing after it. */
  told: number; shown: number;
  /** True while the dome is over its usual size of pool (the Hardlight capstone's doubling: the worker names a `capacity` only then). */
  boosted: boolean;
  /** Where it was last drawn (a lost dome shatters there). */
  x: number; y: number;
  hex: string | null | undefined;
  rgb: Float32Array;
  /** Two hit slots, ring buffer: direction (Babylon xyz on the unit shell), time (s, -1 none), strength. */
  hits: Float32Array; hitAt: Float64Array; hitPow: Float32Array; nextHit: number;
  brokeAt: number; raisedAt: number; goneAt: number;
  seen: boolean; seed: number;
}

/**
 * Follows the domes from frame to frame: their charge eased, their hits, breaks and restorations as times, a lost one kept long enough to shatter. Allocates only when a dome first
 * appears; a frame with the same domes allocates nothing.
 */
export class DomeTracker {
  private readonly domes = new Map<number, Tracked>();
  private readonly at = { x: 0, y: 0 };
  private lastNow = -1;
  private lastTick = -1;
  /** Domes written by the last `write` (QA). */
  count = 0;

  /** The latest tick's dome list (`SimClient.domes`), at `now` seconds; `tick` is the store's (a tick that goes back, a new game or a load, forgets every dome). */
  sync(list: readonly DomeView[], now: number, tick: number): void {
    if (tick < this.lastTick) this.domes.clear();
    this.lastTick = tick;
    const dt = this.lastNow < 0 ? 0 : Math.min(0.25, Math.max(0, now - this.lastNow));
    this.lastNow = now;
    for (const d of this.domes.values()) d.seen = false;
    for (const v of list) {
      let d = this.domes.get(v.id);
      if (d === undefined || d.goneAt !== NONE) {
        // a dome raised (its Canopy finished, back from an EMP) builds up from the ground; one told at 0 is down already, with no shatter to play
        d = {
          id: v.id, owner: v.owner, radius: v.radius, told: v.charge, shown: v.charge, x: v.x, y: v.y, hex: undefined, rgb: new Float32Array(3),
          hits: new Float32Array(6), hitAt: new Float64Array([-1, -1]), hitPow: new Float32Array(2), nextHit: 0,
          brokeAt: v.charge <= 0 ? now - DOME_LOOK.shatterSeconds : NONE, raisedAt: v.charge > 0 ? now : NONE, goneAt: NONE, seen: true, seed: seedOf(v.id), boosted: false,
        };
        this.domes.set(v.id, d);
      }
      d.seen = true;
      // newer sims add `capacity` to a dome only while it is doubled (Stand Fast); this base's DomeView does not have the field, so it is read defensively
      d.boosted = typeof (v as DomeView & { capacity?: number }).capacity === 'number';
      d.x = v.x; // the tick's exact place; `write` moves it to where the carrier is drawn this frame
      d.y = v.y;
      d.radius = v.radius;
      d.owner = v.owner;
      if (v.charge <= 0 && d.told > 0 && d.brokeAt === NONE) d.brokeAt = now; // the break without its event (it is told in the same tick; this only covers a missed one)
      if (v.charge > 0 && d.brokeAt !== NONE) { d.brokeAt = NONE; d.raisedAt = now; }
      d.told = v.charge;
      d.shown += (d.told - d.shown) * (1 - Math.exp(-dt * DOME_LOOK.chargeEase));
      if (d.shown < 0.002 && d.told <= 0) d.shown = 0;
    }
    for (const [id, d] of this.domes) {
      if (d.seen || d.goneAt !== NONE) {
        if (d.goneAt !== NONE && now - d.goneAt > DOME_LOOK.shatterSeconds) this.domes.delete(id);
        continue;
      }
      // the carrier died, went offline or out of sight: a standing dome shatters where it was; one already down just goes
      if (d.brokeAt !== NONE) { this.domes.delete(id); continue; }
      d.goneAt = now;
    }
  }

  /** One sim event at `now` seconds; anything but the three dome events is ignored. */
  event(e: SimEvent, now: number): void {
    if (e.type !== 'domeSoaked' && e.type !== 'domeBroken' && e.type !== 'domeRestored') return;
    const d = this.domes.get(e.dome);
    if (d === undefined || d.goneAt !== NONE) return;
    if (e.type === 'domeBroken') { if (d.brokeAt === NONE || now - d.brokeAt > DOME_LOOK.shatterSeconds) d.brokeAt = now; d.raisedAt = NONE; return; }
    if (e.type === 'domeRestored') { d.brokeAt = NONE; if (d.raisedAt === NONE || now - d.raisedAt > DOME_LOOK.restoreSeconds) d.raisedAt = now; return; }
    // a soaked hit: drawn on the side facing the shooter, at a height on the shell (the sim's point is at the carrier's height); a hit with no shooter named lights the crown
    let hx = 0, hz = 0, hy = 1;
    if (e.pos !== undefined) {
      const dx = e.pos.x - d.x, dy = e.pos.y - d.y;
      const l = Math.hypot(dx, dy);
      if (l > 1e-6) {
        const el = DOME_LOOK.hitElevation;
        hx = (dx / l) * Math.cos(el); hz = (-dy / l) * Math.cos(el); hy = Math.sin(el);
      }
    }
    const s = d.nextHit;
    d.hits[s * 3] = hx; d.hits[s * 3 + 1] = hy; d.hits[s * 3 + 2] = hz;
    d.hitAt[s] = now;
    d.hitPow[s] = hitStrength(e.amount);
    d.nextHit = 1 - s;
  }

  /** Fills `out` for this frame and returns how many domes it holds (in carrier id order of first sight; the shader needs no order). */
  write(out: DomeInstances, now: number, place: DomePlace, max: number = DOME_LOOK.maxDomes): number {
    let n = 0;
    for (const d of this.domes.values()) {
      if (n >= max) break;
      if (d.goneAt === NONE && place.carrierAt(d.id, this.at)) { d.x = this.at.x; d.y = this.at.y; }
      const hex = place.colorOf(d.owner);
      if (hex !== d.hex) { d.hex = hex; hexInto(hex, d.rgb, 0); }
      const o = n * DOME_VEC4;
      // the ground under the dome as a plane through five samples (the centre and four points near the rim): the shell's foot follows a slope instead of sinking into the uphill side
      // and floating over the downhill one
      const r = d.radius * 0.9;
      const hc = place.heightAt(d.x, d.y), he = place.heightAt(d.x + r, d.y), hw = place.heightAt(d.x - r, d.y), hn = place.heightAt(d.x, d.y + r), hs = place.heightAt(d.x, d.y - r);
      out.centre[o] = d.x; out.centre[o + 1] = (hc + he + hw + hn + hs) / 5; out.centre[o + 2] = -d.y; out.centre[o + 3] = d.radius;
      out.tint[o] = d.rgb[0] as number; out.tint[o + 1] = d.rgb[1] as number; out.tint[o + 2] = d.rgb[2] as number; out.tint[o + 3] = d.goneAt !== NONE ? Math.max(d.shown, 0.5) : d.shown;
      for (let s = 0; s < 2; s++) {
        const buf = s === 0 ? out.hitA : out.hitB;
        const age = (d.hitAt[s] as number) < 0 ? -1 : now - (d.hitAt[s] as number);
        buf[o] = d.hits[s * 3] as number; buf[o + 1] = d.hits[s * 3 + 1] as number; buf[o + 2] = d.hits[s * 3 + 2] as number;
        buf[o + 3] = age >= 0 && age <= DOME_LOOK.hitSeconds ? age : -1;
      }
      const broke = d.goneAt !== NONE ? d.goneAt : d.brokeAt;
      out.state[o] = broke === NONE ? -1 : now - broke;
      const raised = d.raisedAt === NONE ? -1 : now - d.raisedAt;
      out.state[o + 1] = raised >= 0 && raised <= DOME_LOOK.restoreSeconds + 0.3 ? raised : -1;
      out.state[o + 2] = d.hitPow[0] as number; out.state[o + 3] = d.hitPow[1] as number;
      // the slope per world unit along Babylon x and z (sim north is Babylon -z)
      out.misc[o] = d.seed; out.misc[o + 1] = d.goneAt !== NONE ? 1 : d.boosted ? 2 : 0; out.misc[o + 2] = (he - hw) / (2 * r); out.misc[o + 3] = -(hn - hs) / (2 * r);
      n++;
    }
    this.count = n;
    return n;
  }

  /** Domes followed now, lost ones still shattering included (QA and tests). */
  get size(): number { return this.domes.size; }

  clear(): void { this.domes.clear(); this.lastNow = -1; this.lastTick = -1; this.count = 0; }
}
