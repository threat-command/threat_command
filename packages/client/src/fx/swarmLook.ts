// Owner: WP-A (Particles and FX). The Nanite Cloud's swarm (docs/client/fx.md "The Nanite Cloud", docs/components/drone-cloud.md): thousands of motes that move as one body, dive onto what the
// cloud is damaging and carry it off. Pure: no Babylon. `apps/game/src/render/fx/swarmRenderer.ts` draws it.
//
// A mote is eight random numbers and nothing else. Where it is at a moment is worked out on the GPU from those eight and the clock (`SWARM_MOTION`), so the page does no work per mote and
// a paused game holds still. `SWARM_MOTION` is written in the part of GLSL that is also JavaScript (scalars, `float` declarations, calls), so the tests run the shader's own text: that no
// mote leaves the damage radius, that they all come from the sky at the start, that none is left at the end, and that the motes of a target go to it.
import type { LookPose } from '../look/contracts';

/** Motes of one cloud at full quality; the quality governor's particle share thins it (`swarmBudget`). */
export const SWARM_MOTES = 20000;
/** The fewest motes a cloud is drawn with, however low the quality: below this it stops reading as a swarm. */
export const SWARM_MIN = 4000;
/** How many motes a cloud has at a quality's particle share (0..1). */
export const swarmBudget = (density: number): number => Math.max(SWARM_MIN, Math.round(SWARM_MOTES * Math.min(1, Math.max(0, density))));

/** Things a cloud feeds on at once that get a stream of their own (more are damaged all the same, under the body of the swarm). */
export const SWARM_SLOTS = 24;
/** The share of the motes that dive on a target when there is one (the rest of the time they fly with the body), and the share that are only sparks at a bite. */
export const DIVE_SHARE = 0.34;
export const SPARK_SHARE = 0.05;
/** Ticks the swarm takes to come down and open out, and ticks it takes to fall apart at the end of its life. */
export const ARRIVE_TICKS = 30;
export const DISSOLVE_TICKS = 50;
/** The furthest a mote gets from the cloud's centre, as a share of the damage radius. */
export const SWARM_REACH = 0.985;

/** Eight numbers in 0..1 a mote, as two runs of four (`iA`, `iB`). The same motes for every cloud and every game: the look is not random between two clients. */
export function swarmSeeds(count: number): { a: Float32Array; b: Float32Array } {
  const a = new Float32Array(count * 4);
  const b = new Float32Array(count * 4);
  let s = 0x2f6de0;
  const next = (): number => { s = (s + 0x6d2b79f5) | 0; let h = Math.imul(s ^ (s >>> 15), 1 | s); h = (h + Math.imul(h ^ (h >>> 7), 61 | h)) ^ h; return ((h ^ (h >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < count * 4; i++) { a[i] = next(); b[i] = next(); }
  return { a, b };
}

/** What `SWARM_MOTION` reads, in order: the mote's eight numbers, the clock, and its target (`g*`; `gs` 0 when it has none). Every one is a GLSL `float`. */
export const SWARM_IN = [
  'h0', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7',
  't', // ticks, for the motion
  'age', 'left', // ticks since it was made (-1: not known) and ticks to the end of its life
  'seed', 'vx', 'vy', // the cloud's own number, and its speed in radii a tick
  'gx', 'gy', 'gz', 'gr', 'gh', 'gs', // the target: place from the centre in radii, height of its foot over the swarm's ground, its radius in radii, its height, how strongly it is fed on 0..1
] as const;
/** What it says: place (x, y in radii from the centre, z in world units over the ground), how solid the mote is, how hot (0: steel, 1: carrying something burning). */
export const SWARM_OUT = ['oX', 'oY', 'oZ', 'oA', 'oHeat'] as const;

/**
 * Where a mote is. Scalar GLSL that is JavaScript too: no vectors, no ints, `float` declarations only.
 *
 * The body: the motes circle the centre, the inner ones quicker, and three long waves run through them the way they run through a flock of starlings: each pushes the motes along its own
 * direction, so they crowd into bright bands and thin out between them, and the bands travel. Two more waves lift and drop them, so the bands roll over one another. Whatever the waves do,
 * the last step brings the mote inside `SWARM_REACH` of the radius.
 */
export const SWARM_MOTION = /* glsl */ `
  float TAU = 6.2831853;
  float r0 = pow(h0, 0.62);
  float a0 = h1 * TAU + t * (h2 < 0.88 ? 1.0 : -0.7) * (0.0065 + 0.0125 * (1.0 - r0));
  float x = r0 * cos(a0);
  float y = r0 * sin(a0);
  float ph = seed * TAU;
  // the cloud flies: its motes trail behind it, some far
  float lag = 3.0 + 46.0 * h3 * h3;
  x -= vx * lag;
  y -= vy * lag;
  float w1 = 0.250 * sin(4.0 * x + 2.1 * y - 0.050 * t + ph);
  x += 0.885 * w1; y += 0.465 * w1;
  float w2 = 0.125 * sin(-3.6 * x + 6.9 * y + 0.066 * t + 1.7 * ph);
  x -= 0.463 * w2; y += 0.887 * w2;
  float w3 = 0.045 * sin(11.0 * x - 6.0 * y - 0.090 * t);
  x += 0.878 * w3; y -= 0.479 * w3;
  // each mote's own jitter
  x += 0.010 * sin(t * (0.21 + 0.17 * h5) + h6 * TAU);
  y += 0.010 * cos(t * (0.19 + 0.19 * h6) + h5 * TAU);
  float rr = min(1.0, sqrt(x * x + y * y));
  // rolling sheets, high over the middle and down to the ground at the edge
  float z = 62.0 + 27.0 * sin(2.3 * x - 2.9 * y + 0.047 * t + ph) + 12.0 * sin(5.6 * x + 4.1 * y - 0.083 * t) + 9.0 * (h7 - 0.5);
  z = mix(z, 9.0 + 12.0 * h7, rr * rr * rr * rr);
  float alpha = 1.0;
  float heat = 0.0;

  // a mote of a target's stream: down a braided funnel onto it, a moment on its skin, then up through the middle of the funnel with a glowing scrap
  if (gs > 0.0 && h4 < ${DIVE_SHARE.toFixed(2)}) {
    float u = fract(t / (44.0 + 26.0 * h5) + h6);
    float down = smoothstep(0.0, 0.46, u);
    float up = smoothstep(0.60, 1.0, u);
    float arm = (floor(h1 * 3.0) + 0.34 * h2) / 3.0 * TAU;
    float turn = arm + 0.055 * t + 5.0 * down;
    float wide = mix(0.15 + 0.04 * h3, gr * (0.55 + 0.45 * h7), down);
    float fr = mix(wide, 0.012 + 0.030 * up, smoothstep(0.58, 0.70, u));
    float bite = gz + gh * (0.12 + 0.88 * h3);
    float fz = mix(gz + 66.0 + 14.0 * h7, bite, down * down);
    fz = mix(fz, gz + 74.0 + 20.0 * h3, up);
    float ends = smoothstep(0.0, 0.07, u) * (1.0 - smoothstep(0.93, 1.0, u));
    x = mix(x, gx + fr * cos(turn), gs);
    y = mix(y, gy + fr * sin(turn), gs);
    z = mix(z, fz, gs);
    alpha = mix(1.0, ends, gs);
    heat = gs * smoothstep(0.44, 0.54, u) * (1.0 - smoothstep(0.80, 1.0, u));
  }
  // a spark: thrown off the target where the motes bite; none without a target
  if (h4 >= ${DIVE_SHARE.toFixed(2)} && h4 < ${(DIVE_SHARE + SPARK_SHARE).toFixed(2)}) {
    float c = t / (11.0 + 9.0 * h5) + h6;
    float u = fract(c);
    float k = fract(sin(floor(c) * 12.9898 + h1 * 78.233) * 43758.5453);
    float ang = k * TAU;
    float out0 = gr * (0.35 + 0.6 * h2) + 0.085 * u * (0.4 + 0.6 * h3);
    x = gx + out0 * cos(ang);
    y = gy + out0 * sin(ang);
    z = gz + gh * (0.2 + 0.8 * h7) + 34.0 * u - 52.0 * u * u;
    alpha = gs * (1.0 - u);
    heat = 1.0;
  }

  // the arrival: a rope of motes comes down out of the sky, twisting, strikes the middle and opens out
  if (age >= 0.0 && age < ${ARRIVE_TICKS.toFixed(1)}) {
    float fall = min(1.0, max(0.0, (age - 9.0 * h5) / 8.0));
    float open = min(1.0, max(0.0, (age - 8.0 - 8.0 * h5) / 14.0));
    float wide = 1.0 - (1.0 - open) * (1.0 - open) * (1.0 - open);
    // three strands of a rope: each turns with the height, so the rope is seen to twist
    float high = 1.0 - fall;
    float ca = (floor(h1 * 3.0) + 0.24 * h2) / 3.0 * TAU + 0.36 * age + 9.0 * high;
    float cr = 0.020 + 0.030 * h0 + 0.10 * high;
    x = mix(cr * cos(ca), x, wide);
    y = mix(cr * sin(ca), y, wide);
    z = mix(mix(760.0, 12.0 + 40.0 * h7, fall), z, open);
    alpha *= smoothstep(0.0, 0.12, fall);
    heat *= open;
  }

  // the end: the motes go out one by one, each flaring, letting go and dropping
  float quit = 3.0 + ${(DISSOLVE_TICKS - 18).toFixed(1)} * h2;
  float q = min(1.0, max(0.0, 1.0 - (left - quit) / 15.0));
  z = max(1.0, z - 34.0 * q * q);
  x += 0.05 * q * (h5 - 0.5);
  y += 0.05 * q * (h6 - 0.5);
  alpha *= 1.0 - q * q;

  // never past the damage radius
  float rn = sqrt(x * x + y * y);
  float hold = ${SWARM_REACH.toFixed(3)} / pow(1.0 + pow(rn, 8.0), 0.125);
  oX = x * hold;
  oY = y * hold;
  oZ = z;
  oA = alpha;
  oHeat = heat;
`;

// ---- what the cloud feeds on -------------------------------------------------------------------------------------------------------------------------------------------

/** A target's stream: opens over this many ticks from the first hit, holds this long after the last (the cloud hits every 15), then closes. */
export const BITE_OPEN = 10;
export const BITE_HOLD = 18;
export const BITE_CLOSE = 12;

interface Bite { id: number; since: number; last: number; x: number; y: number; z: number; r: number; h: number }

/** The reach and height of what is bitten, by its kinds (the look has no geometry of its own to read): a building's face, a vehicle's hull, a soldier. */
export function biteSize(kinds: readonly string[]): { r: number; h: number } {
  if (kinds.includes('structure')) return { r: 30, h: 46 };
  if (kinds.includes('infantry')) return { r: 5, h: 10 };
  return { r: 13, h: 15 };
}

/**
 * The targets of one cloud: one slot each, for as long as it is being hit, so the motes of a slot stay with their target. Fed by the sim's own `damaged` events; nothing is guessed from who
 * stands inside the ring.
 */
export class SwarmBites {
  private readonly slots: (Bite | null)[] = new Array<Bite | null>(SWARM_SLOTS).fill(null);
  /** Per slot: x, y (radii from the cloud's centre), z (of its foot, world), strength 0..1. */
  readonly at = new Float32Array(SWARM_SLOTS * 4);
  /** Per slot: its radius (radii), its height (world), and two spare. */
  readonly size = new Float32Array(SWARM_SLOTS * 4);
  /** Slots drawn this frame. */
  active = 0;

  /** The cloud hit `victim` on `tick`. */
  hit(victim: LookPose, tick: number, kinds: readonly string[]): void {
    let free = -1;
    for (let i = 0; i < SWARM_SLOTS; i++) {
      const b = this.slots[i] as Bite | null;
      if (b === null) { if (free < 0) free = i; continue; }
      if (b.id === victim.id) { b.last = Math.max(b.last, tick); return; }
    }
    if (free < 0) return;
    const { r, h } = biteSize(kinds);
    this.slots[free] = { id: victim.id, since: tick, last: tick, x: victim.x, y: victim.y, z: victim.z, r, h };
  }

  /** The slots at `time` for a cloud at (x, y) of a radius. A target that died or is out of sight keeps its last place while its stream closes. */
  frame(time: number, x: number, y: number, radius: number, cur: ReadonlyMap<number, LookPose>, prev: ReadonlyMap<number, LookPose> | undefined, alpha: number): void {
    this.active = 0;
    for (let i = 0; i < SWARM_SLOTS; i++) {
      const o = i * 4;
      const b = this.slots[i] as Bite | null;
      this.at[o + 3] = 0;
      if (b === null) continue;
      const p = cur.get(b.id);
      if (p === undefined || p.dead) b.last = Math.min(b.last, time - BITE_HOLD);
      else {
        const q = prev?.get(b.id);
        b.x = q === undefined ? p.x : q.x + (p.x - q.x) * alpha;
        b.y = q === undefined ? p.y : q.y + (p.y - q.y) * alpha;
        b.z = p.z;
      }
      const strength = Math.min(1, Math.max(0, (time - b.since) / BITE_OPEN)) * Math.min(1, Math.max(0, 1 - (time - b.last - BITE_HOLD) / BITE_CLOSE));
      if (strength <= 0 && time > b.since) { this.slots[i] = null; continue; }
      this.at[o] = (b.x - x) / radius; this.at[o + 1] = (b.y - y) / radius; this.at[o + 2] = b.z; this.at[o + 3] = strength;
      this.size[o] = b.r / radius; this.size[o + 1] = b.h;
      this.active++;
    }
  }
}
