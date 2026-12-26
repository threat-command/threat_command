// Erosion (docs/plans/maps-2050.md 4.1 and 4.3 stage 4e): thermal talus relaxation and a CPU droplet model of hydraulic erosion (Beneš and Forsbach 2002, Mei et al. 2007; the
// droplet form is the one in common use for heightfields). A fixed droplet count, sequential, and only `+ - * /` and `sqrt`, so the result is bit-identical across engines (the
// shallow-water GPU method is rejected: its float order and precision differ between devices). Every droplet's changes are applied to its images under the symmetry group too, so
// the field stays symmetric while it is eroded (a droplet starts in the fundamental domain and flows wherever the terrain takes it).

import type { Rng } from '@threat-command/sim';
import { CELL } from './frame';
import type { SymGroup } from './symmetry';
import type { PtV0 } from '@threat-command/packs';

export interface ErosionInput {
  /** Heights in world units, south-first, `sx * sy`; changed in place. */
  h: Float64Array;
  sx: number; sy: number; border: number;
  g: SymGroup;
  rng: Rng;
  /** 0..1 per sample; 1 = never touched (pads, lane floors, cliff rims). */
  protect: Float64Array;
  /** Droplets in total (the group's replication is accounted for inside). */
  droplets: number;
}

const INERTIA = 0.28;
const CAPACITY = 5;
const MIN_SLOPE = 0.02;
const ERODE = 0.32;
const DEPOSIT = 0.32;
const EVAPORATE = 0.025;
const GRAVITY = 4;
const MAX_STEPS = 30;
/** Talus: the largest height difference between neighbouring samples that stays put, world units (a 0.38 slope). */
const TALUS = 3.8;

/** Thermal relaxation: material slides from a sample to a lower neighbour wherever the drop exceeds the talus. Jacobi: reads the old field, so the order cannot matter. */
export function thermal(h: Float64Array, sx: number, sy: number, protect: Float64Array, iterations: number): void {
  const d = new Float64Array(h.length);
  for (let it = 0; it < iterations; it++) {
    d.fill(0);
    for (let j = 1; j < sy - 1; j++) {
      for (let i = 1; i < sx - 1; i++) {
        const k = j * sx + i;
        const a = h[k] as number;
        for (const nb of [k - 1, k + 1, k - sx, k + sx]) {
          const diff = a - (h[nb] as number);
          if (diff > TALUS) {
            const move = (diff - TALUS) * 0.25;
            d[k] = (d[k] as number) - move;
            d[nb] = (d[nb] as number) + move;
          }
        }
      }
    }
    for (let k = 0; k < h.length; k++) h[k] = (h[k] as number) + (d[k] as number) * (1 - (protect[k] as number));
  }
}

export function erode(inp: ErosionInput): void {
  const { h, sx, sy, border, g, rng, protect } = inp;
  thermal(h, sx, sy, protect, 5);
  if (inp.droplets > 0) {
    const n = Math.max(1, Math.round(inp.droplets / g.order));
    const maxX = sx - 2;
    const maxY = sy - 2;
    // the sample coordinates of a world point
    const toS = (p: PtV0): PtV0 => [p[0] / CELL + border, p[1] / CELL + border];
    const toW = (x: number, y: number): PtV0 => [(x - border) * CELL, (y - border) * CELL];
    const sample = (x: number, y: number): { height: number; gx: number; gy: number } => {
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const tx = x - x0;
      const ty = y - y0;
      const k = y0 * sx + x0;
      const a = h[k] as number;
      const b = h[k + 1] as number;
      const c = h[k + sx] as number;
      const e = h[k + sx + 1] as number;
      return { height: a * (1 - tx) * (1 - ty) + b * tx * (1 - ty) + c * (1 - tx) * ty + e * tx * ty, gx: (b - a) * (1 - ty) + (e - c) * ty, gy: (c - a) * (1 - tx) + (e - b) * tx };
    };
    const apply = (x: number, y: number, amount: number): void => {
      // the change goes to the sample's images under G as well (the field stays symmetric)
      const w = toW(x, y);
      for (let q = 0; q < g.order; q++) {
        const s = q === 0 ? [x, y] : toS(g.apply(q, w));
        const ix = Math.floor(s[0] as number);
        const iy = Math.floor(s[1] as number);
        if (ix < 0 || iy < 0 || ix > maxX || iy > maxY) continue;
        const tx = (s[0] as number) - ix;
        const ty = (s[1] as number) - iy;
        const k = iy * sx + ix;
        const put = (idx: number, wt: number): void => { h[idx] = (h[idx] as number) + amount * wt * (1 - (protect[idx] as number)); };
        put(k, (1 - tx) * (1 - ty));
        put(k + 1, tx * (1 - ty));
        put(k + sx, (1 - tx) * ty);
        put(k + sx + 1, tx * ty);
      }
    };
    for (let dr = 0; dr < n; dr++) {
      const start = g.canon([rng.real(0, (sx - 1 - 2 * border) * CELL), rng.real(0, (sy - 1 - 2 * border) * CELL)]);
      const sp = toS(start);
      let x = sp[0];
      let y = sp[1];
      let dx = 0;
      let dy = 0;
      let speed = 1;
      let water = 1;
      let sediment = 0;
      for (let step = 0; step < MAX_STEPS; step++) {
        if (x < 1 || y < 1 || x > maxX - 1 || y > maxY - 1) break;
        const s0 = sample(x, y);
        dx = dx * INERTIA - s0.gx * (1 - INERTIA);
        dy = dy * INERTIA - s0.gy * (1 - INERTIA);
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len < 1e-9) break;
        dx /= len;
        dy /= len;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 1 || ny < 1 || nx > maxX - 1 || ny > maxY - 1) break;
        const s1 = sample(nx, ny);
        const dh = s1.height - s0.height;
        const cap = Math.max(-dh, MIN_SLOPE) * speed * water * CAPACITY;
        if (sediment > cap || dh > 0) {
          const dep = dh > 0 ? Math.min(dh, sediment) : (sediment - cap) * DEPOSIT;
          sediment -= dep;
          apply(x, y, dep);
        } else {
          const take = Math.min((cap - sediment) * ERODE, -dh);
          sediment += take;
          apply(x, y, -take);
        }
        speed = Math.sqrt(Math.max(0, speed * speed + dh * GRAVITY * -1));
        water *= 1 - EVAPORATE;
        x = nx;
        y = ny;
      }
    }
  }
  thermal(h, sx, sy, protect, 2);
}
