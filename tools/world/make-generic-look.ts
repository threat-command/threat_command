// Writes the engine's own generic look documents and textures into `content/packs/engine-generic` (docs/plans/two-paths.md TP4 WP-4D):
//   environment.json (sky, clouds, light map, water textures, snow defaults), water.json, models/generic-sky.glb,
//   fx/{particles,fxlists,damage,objects}.json (muzzle flash, impact, explosions small/medium/large, smoke, unit death, building fire and damage, tracer, projectile trail),
//   fx/fields.json (the looks of the munitions' ground fields),
//   textures/generic-*.png (particle sprites, cloud and light maps, water textures) and textures/exscorch01.png (the scorch sheet the terrain decals read), terrain/macro.png.
// Everything is ours: procedural images from value noise and radial falloffs, and documents written from the tables below. No outside source, nothing from any game; deterministic.
// Run: `npx tsx tools/world/make-generic-look.ts`. A test (`tests/engine/genericLook.test.ts`) re-runs `buildGenericLook` and checks the committed files equal its output.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { encodePngRaw } from '@threat-command/formats';
import { MAP_DECAL_ATLAS, MAP_DECAL_KINDS, decalKindsDocument } from '@threat-command/packs';
import { fieldIdOf } from '../content/build-munitions';
import { SIEGE_SHELL, SIEGE_WEAPONS } from '@threat-command/client/fx/siegeShell';
import type {
  DamageFxV0, EnvironmentV0, FxListsV0, FxNuggetV0, FxObjectBindingV0, FxTracerLookV0, FxWeaponBindingV0, ObjectFxV0, ParticleSystemV0, ParticlesV0, WaterSettingsV0,
} from '@threat-command/packs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const OUT = join(ROOT, 'content/packs/engine-generic');

// ---- images ---------------------------------------------------------------------------------------------------------------------------------------------------

/** A deterministic hash noise in 0..1. */
const hash = (x: number, y: number, s: number): number => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const smooth = (t: number): number => t * t * (3 - 2 * t);
/** Value noise in 0..1 that repeats every `period` lattice cells, sampled at (u, v) in lattice units. */
function tileNoise(seed: number, u: number, v: number, period: number): number {
  const x0 = Math.floor(u); const y0 = Math.floor(v);
  const fx = smooth(u - x0); const fy = smooth(v - y0);
  const at = (x: number, y: number): number => hash(((x % period) + period) % period, ((y % period) + period) % period, seed);
  const a = at(x0, y0); const b = at(x0 + 1, y0); const c = at(x0, y0 + 1); const d = at(x0 + 1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
/** Fractal tileable noise in 0..1: `cells` lattice cells across the image at the first octave. */
function fbm(seed: number, x: number, y: number, size: number, cells: number, octaves: number): number {
  let sum = 0; let amp = 1; let norm = 0; let c = cells;
  for (let o = 0; o < octaves; o++) { sum += amp * tileNoise(seed + o * 101, (x / size) * c, (y / size) * c, c); norm += amp; amp *= 0.5; c *= 2; }
  return sum / norm;
}
const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
const sstep = (a: number, b: number, x: number): number => smooth(Math.max(0, Math.min(1, (x - a) / (b - a))));

type Px = [number, number, number, number];
/** `stored`: no compression (the formats default), so the bytes are the same on every OS; zlib's level-9 output differs between builds. */
function png(w: number, h: number, channels: 3 | 4, f: (x: number, y: number) => Px, stored = false): Uint8Array {
  const data = new Uint8Array(w * h * channels);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = f(x, y);
    for (let c = 0; c < channels; c++) data[(y * w + x) * channels + c] = clamp(p[c] as number);
  }
  return encodePngRaw({ width: w, height: h, channels, bitDepth: 8, data }, stored ? undefined : { deflate: (b) => new Uint8Array(deflateSync(b, { level: 9 })) });
}

const S = 128;
/** Radial distance from the centre in 0..1 (1 at the edge of the inscribed circle). */
const rad = (x: number, y: number, size = S): number => Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;

const SPRITES: Record<string, () => Uint8Array> = {
  // soft smoke puff: a round blob with a ragged edge; grey, alpha carries the shape
  'generic-puff': () => png(S, S, 4, (x, y) => {
    const r = rad(x, y);
    const n = fbm(5, x, y, S, 4, 3);
    const a = sstep(1, 0.15, r + (n - 0.5) * 0.55);
    return [236, 236, 236, a * 255];
  }),
  // muzzle and explosion flash: a hot core with four soft spikes; for additive blends (colour is the light)
  'generic-flash': () => png(S, S, 4, (x, y) => {
    const dx = (x + 0.5) / S - 0.5; const dy = (y + 0.5) / S - 0.5;
    const r = Math.hypot(dx, dy) * 2;
    const core = Math.exp(-r * r * 9);
    const spike = Math.exp(-Math.abs(dx) * 22) * Math.exp(-Math.abs(dy) * 7) + Math.exp(-Math.abs(dy) * 22) * Math.exp(-Math.abs(dx) * 7);
    const v = Math.min(1, core + spike * 0.28) * sstep(1, 0.7, r);
    return [255 * v, 244 * v, 220 * v, v * 255];
  }),
  // a spark: a small hot dot with a short tail
  'generic-spark': () => png(S, S, 4, (x, y) => {
    const r = rad(x, y);
    const v = Math.exp(-r * r * 14) * sstep(1, 0.6, r);
    return [255 * v, 230 * v, 160 * v, v * 255];
  }),
  // flame: a teardrop of noise, hot yellow centre to orange edge; for additive blends
  'generic-fire': () => png(S, S, 4, (x, y) => {
    const dx = (x + 0.5) / S - 0.5; const dy = (y + 0.5) / S - 0.5;
    const r = Math.hypot(dx, dy * 0.85) * 2;
    const n = fbm(9, x, y, S, 4, 3);
    const v = sstep(1, 0.1, r + (n - 0.5) * 0.7);
    return [255 * v, (150 + 90 * v * v) * v, (40 + 120 * v * v * v) * v, v * 255];
  }),
  // a shock ring: a thin bright annulus; for additive blends
  'generic-ring': () => png(S, S, 4, (x, y) => {
    const r = rad(x, y);
    const v = Math.exp(-((r - 0.8) * (r - 0.8)) * 120) * sstep(1, 0.92, r);
    return [255 * v, 235 * v, 200 * v, v * 255];
  }),
  // a chunk of debris: a dark irregular fleck
  'generic-debris': () => png(S, S, 4, (x, y) => {
    const r = rad(x, y);
    const n = fbm(13, x, y, S, 3, 3);
    const a = sstep(0.75, 0.55, r + (n - 0.5) * 0.7);
    const shade = 55 + n * 70;
    return [shade, shade * 0.95, shade * 0.9, a * 255];
  }),
};

/**
 * The sheet of nine scorch marks the terrain decals read (`textures/exscorch01.png`): 256 px, marks 64 px wide at 96 px spacing. Soft ash, not black: a warm grey-brown whose alpha falls off
 * over a wide ragged edge, denser in the middle. The scorch layer MULTIPLIES it into the ground (`scorch.json`, blend multiply), so at the core the terrain keeps about 55-65% of its own
 * colour and tints the mark; nothing is painted over it. (2050 audit #1: the old sheet was RGB about 9 at 85% alpha, alpha blended: a black hole.)
 */
function scorchSheet(): Uint8Array {
  return png(256, 256, 4, (x, y) => {
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
      const cx = col * 96 + 32; const cy = row * 96 + 32;
      const dx = x - cx; const dy = y - cy;
      if (Math.abs(dx) > 32 || Math.abs(dy) > 32) continue;
      const r = Math.hypot(dx, dy) / 32;
      const n = fbm(21 + row * 3 + col, x, y, 256, 16, 3);
      const edge = sstep(1, 0.05, r + (n - 0.5) * 0.9);
      const a = edge * (0.55 + 0.17 * sstep(0.7, 0, r) + 0.1 * (n - 0.5));
      const ash = 0.88 + 0.24 * n;
      return [118 * ash, 100 * ash, 86 * ash, Math.max(0, a) * 255];
    }
    return [0, 0, 0, 0];
  });
}

/** How the scorch layer draws this pack's marks (`gen.scorch/0`, packages/client/src/map/scorchGeometry.ts): multiplied into the ground, held 40 s, faded over 60 s, at most 60 at once. */
const SCORCH_STYLE = { schema: 'gen.scorch/0', blend: 'multiply', holdSeconds: 40, fadeSeconds: 60, maxMarks: 60 };

/**
 * The atlas of the map-placed ground decals (`textures/map-decals.png`, the kinds of `MAP_DECAL_KINDS` in packages/packs/src/mapDecals.ts, each in its own rectangle with a 4 px transparent
 * gutter). Drawn by code from value noise, like the scorch sheet: nothing outside, nothing from any game. The layer MULTIPLIES it into the ground, so a colour here is what the ground keeps
 * at full strength (dark = a deep mark) and alpha is how much of the mark shows; the strips are periodic along their length so repeats join.
 */
const GUTTER: Px = [96, 80, 64, 0];
type DecalPainter = (u: number, v: number, x: number, y: number, w: number, h: number) => Px;
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Noise of a rectangle's pixel (x, y), `cells` lattice cells across `size` pixels (periodic every `size`). */
const nz = (seed: number, x: number, y: number, size: number, cells: number, oct = 3): number => fbm(seed, x, y, size, cells, oct);

const DECAL_PAINTERS: Record<string, DecalPainter> = {
  // a bowl with a lighter raised rim, ragged edge and a few rays of thrown earth
  'crater-s': (u, v, x, y, w) => craterPixel(u, v, x, y, w, 41, 0.62),
  'crater-m': (u, v, x, y, w) => craterPixel(u, v, x, y, w, 43, 0.6),
  'crater-l': (u, v, x, y, w) => craterPixel(u, v, x, y, w, 47, 0.56),
  // soot: a dark ring that thins to the middle and the outside, flecked
  'scorch-ring': (u, v, x, y, w) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = nz(51, x, y, w, 8, 4);
    const rr = r + (n - 0.5) * 0.5;
    const ring = sstep(0.25, 0.55, rr) * sstep(1, 0.7, rr);
    const core = 0.28 * sstep(0.45, 0.1, rr);
    const a = Math.min(1, (ring * 0.75 + core) * (0.7 + 0.5 * nz(52, x, y, w, 24, 2)));
    return [44 + 20 * n, 40 + 16 * n, 38 + 14 * n, a * 255];
  },
  // churned wet earth: a blob with darker pockets that never quite closes
  'mud-apron': (u, v, x, y, w) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = nz(61, x, y, w, 5, 4);
    const shape = sstep(1, 0.35, r + (n - 0.5) * 0.9);
    const wet = sstep(0.5, 0.75, nz(62, x, y, w, 9, 3));
    const c = mix3([112, 84, 56], [62, 44, 28], wet);
    return [c[0], c[1], c[2], shape * (0.5 + 0.3 * wet) * 255];
  },
  // a pale dust spill with dark chips of stone and brick thrown about
  'rubble-spill': (u, v, x, y, w) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = nz(71, x, y, w, 5, 3);
    const spill = sstep(1, 0.3, r + (n - 0.5) * 0.8);
    const cell = 9;
    const gx = Math.floor(x / cell); const gy = Math.floor(y / cell);
    let chip = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const cx = (gx + ox + hash(gx + ox, gy + oy, 73)) * cell; const cy = (gy + oy + hash(gx + ox, gy + oy, 79)) * cell;
      const rad2 = 1.2 + 2.6 * hash(gx + ox, gy + oy, 83);
      if (hash(gx + ox, gy + oy, 89) < 0.62) chip = Math.max(chip, sstep(rad2, rad2 - 1.1, Math.hypot(x - cx, y - cy)));
    }
    const dust = spill * 0.3;
    const a = Math.max(dust, chip * spill * 0.9);
    const shade = 62 + 48 * hash(gx, gy, 97);
    const c = chip * spill > dust ? [shade, shade * 0.95, shade * 0.9] : [128, 118, 106];
    return [c[0] as number, c[1] as number, c[2] as number, a * 255];
  },
  // an oil or fuel stain: near black, soft, never a perfect circle
  'oil-stain': (u, v, x, y, w) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = nz(101, x, y, w, 4, 4);
    const a = sstep(1, 0.45, r + (n - 0.5) * 0.95) * 0.78;
    return [34 + 14 * n, 32 + 12 * n, 36 + 16 * n, a * 255];
  },
  // ground worn bare by foot traffic: a wide faint patch with scuffs along no one direction
  'worn-patch': (u, v, x, y, w) => {
    const r = Math.hypot(u - 0.5, v - 0.5) * 2;
    const n = nz(111, x, y, w, 4, 4);
    const scuff = nz(112, x, y * 2.2, w, 10, 3);
    const a = sstep(1, 0.2, r + (n - 0.5) * 0.9) * (0.2 + 0.25 * scuff);
    return [128, 108, 84, a * 255];
  },
  // two treads of tyre chevrons side by side, broken up by noise; periodic along y (the repeat)
  'tyre-track': (u, _v, x, y, w, h) => {
    const n = nz(121, x, y, h, 6, 3);
    let a = 0;
    for (const cu of [0.27, 0.73]) {
      const d = Math.abs(u - cu);
      const band = sstep(0.14, 0.09, d);
      const chev = 0.55 + 0.45 * Math.sin((y / h) * Math.PI * 2 * 5 + (u - cu) * 18 * (cu < 0.5 ? 1 : -1));
      a = Math.max(a, band * (0.45 + 0.4 * chev) * sstep(0.28, 0.5, n + 0.18));
    }
    return [58 + 14 * n, 46 + 12 * n, 36 + 10 * n, a * 255];
  },
  // a tracked vehicle's ruts: two grooves, dark in the trough and thrown up at the shoulders
  'tread-rut': (u, _v, x, y, w, h) => {
    const n = nz(131, x, y, h, 6, 3);
    let a = 0;
    for (const cu of [0.28, 0.72]) {
      const d = Math.abs(u - cu);
      const trough = sstep(0.11, 0.03, d) * 0.8;
      const shoulder = sstep(0.2, 0.12, d) * sstep(0.08, 0.13, d) * 0.28;
      a = Math.max(a, (trough + shoulder) * (0.75 + 0.25 * Math.sin((y / h) * Math.PI * 2 * 9)) * sstep(0.2, 0.4, n + 0.2));
    }
    return [54 + 12 * n, 42 + 10 * n, 32 + 8 * n, a * 255];
  },
  // a cable lying on the ground: one thin dark line with a gentle wander
  'ground-cable': (u, _v, x, y, w, h) => {
    const wander = (nz(141, x, y, h, 3, 2) - 0.5) * 0.18;
    const d = Math.abs(u - 0.5 - wander);
    const a = sstep(0.09, 0.03, d) * 0.85;
    return [30, 30, 33, a * 255];
  },
};

/** The crater picture shared by the three sizes: dark bowl, lighter rim, rays of thrown earth; `bowl` is the bowl's share of the radius. */
function craterPixel(u: number, v: number, x: number, y: number, size: number, seed: number, bowl: number): Px {
  const dx = u - 0.5; const dy = v - 0.5;
  const r = Math.hypot(dx, dy) * 2;
  const n = nz(seed, x, y, size, 6, 4);
  const rr = r + (n - 0.5) * 0.28;
  const inside = sstep(bowl + 0.06, bowl - 0.06, rr);
  const rim = sstep(bowl - 0.02, bowl + 0.1, rr) * sstep(bowl + 0.3, bowl + 0.12, rr);
  const ang = Math.atan2(dy, dx);
  const ray = Math.max(0, Math.sin(ang * 11 + n * 9)) * sstep(1, bowl + 0.2, rr) * sstep(bowl + 0.05, bowl + 0.25, rr) * 0.22;
  const bowlCol = mix3([48, 38, 30], [92, 74, 58], sstep(0.1, bowl, rr));
  const rimCol: [number, number, number] = [138, 118, 96];
  const a = Math.min(1, inside * 0.88 + rim * 0.5 + ray);
  const c = inside > 0.5 ? bowlCol : mix3(rimCol, [74, 60, 48], ray * 3);
  return [c[0], c[1], c[2], a * 255];
}

function mapDecalAtlas(): Uint8Array {
  const [aw, ah] = MAP_DECAL_ATLAS.size;
  return png(aw, ah, 4, (x, y) => {
    for (const k of MAP_DECAL_KINDS) {
      const [rx, ry, rw, rh] = k.rect;
      if (x < rx || y < ry || x >= rx + rw || y >= ry + rh) continue;
      const paint = DECAL_PAINTERS[k.id];
      if (paint === undefined) throw new Error(`make-generic-look: no painter for the decal kind "${k.id}"`);
      const lx = x - rx; const ly = y - ry;
      // v runs up the picture: the atlas row is the top of the image
      const u = (lx + 0.5) / rw; const v = 1 - (ly + 0.5) / rh;
      const px = paint(u, v, lx, ly, Math.max(rw, rh), rh);
      // every mark fades to nothing at the rectangle's sides (a strip only at its two long sides: its repeat must join): a noisy edge would otherwise show as a faint box in the ground
      const edge = sstep(0, 0.07, Math.min(u, 1 - u, k.shape === 'stamp' ? Math.min(v, 1 - v) : 1));
      return [px[0], px[1], px[2], px[3] * edge];
    }
    return GUTTER;
  });
}

const tileTextures: Record<string, () => Uint8Array> = {
  // cloud shadow map: soft blotches; white is open sky (the terrain is multiplied by it)
  'textures/generic-clouds.png': () => png(256, 256, 3, (x, y) => { const n = fbm(31, x, y, 256, 4, 4); const v = 255 - sstep(0.45, 0.8, n) * 70; return [v, v, v, 255]; }),
  // light map: faint large-scale unevenness that breaks up tiling; near white
  'textures/generic-lightmap.png': () => png(256, 256, 3, (x, y) => { const n = fbm(37, x, y, 256, 3, 4); const v = 232 + n * 23; return [v, v, v, 255]; }),
  // water: a light ripple pattern, tileable; the sparkle layer and the noise (bump) layer
  'textures/generic-water.png': () => png(128, 128, 3, (x, y) => { const n = fbm(41, x, y, 128, 6, 3); return [70 + n * 60, 118 + n * 70, 150 + n * 70, 255]; }),
  'textures/generic-water-bubbles.png': () => png(128, 128, 4, (x, y) => { const n = fbm(43, x, y, 128, 10, 2); const v = sstep(0.62, 0.8, n); return [255, 255, 255, v * 110]; }),
  'textures/generic-water-noise.png': () => png(128, 128, 3, (x, y) => { const n = fbm(47, x, y, 128, 8, 3); const v = n * 255; return [v, v, v, 255]; }),
  // the shore fade: opaque in the middle to clear at the edges
  'textures/generic-water-edge.png': () => png(64, 64, 4, (x, y) => { const v = sstep(0, 0.5, Math.min(x, 63 - x, y, 63 - y) / 63); return [255, 255, 255, v * 255]; }),
  // terrain macro: a faint darkening in broad patches, near white (the terrain is multiplied by it)
  'terrain/macro.png': () => png(128, 128, 3, (x, y) => { const n = fbm(53, x, y, 128, 4, 3); const v = 214 + n * 41; return [v, v, v * 0.985, 255]; }),
};

/** The sky: a +-750 box of four faces (north, south, east, west; no lid) as a glb with one embedded gradient image; the sky subsystem draws it unlit around the camera. */
function skyGlb(): Uint8Array {
  const H = 750;
  // image: 4 x 256, row 0 = zenith blue down to a pale haze at the middle row and a green-grey ground fog below
  const img = png(4, 256, 3, (_x, y) => {
    const t = y / 255;
    const stops: [number, [number, number, number]][] = [[0, [58, 108, 188]], [0.3, [112, 160, 214]], [0.46, [196, 216, 232]], [0.5, [214, 222, 224]], [0.56, [170, 188, 178]], [1, [96, 118, 98]]];
    let i = 0;
    while (i < stops.length - 2 && t > (stops[i + 1] as (typeof stops)[number])[0]) i++;
    const [t0, c0] = stops[i] as (typeof stops)[number];
    const [t1, c1] = stops[i + 1] as (typeof stops)[number];
    const k = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
    return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k, 255];
  }, true); // stored: the glb's lengths depend on the image size, so a compressed image would move the whole file between OSes
  const pos: number[] = []; const uv: number[] = []; const idx: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], uvs: number[]): void => {
    const base = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d);
    uv.push(...uvs);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  // sides: v 0 at the top edge (zenith colour at the top of the box, the middle row at the equator), 1 at the bottom
  const side = (a: [number, number], b: [number, number]): void => quad([a[0], H, a[1]], [b[0], H, b[1]], [b[0], -H, b[1]], [a[0], -H, a[1]], [0, 0, 1, 0, 1, 1, 0, 1]);
  side([-H, -H], [H, -H]); side([H, -H], [H, H]); side([H, H], [-H, H]); side([-H, H], [-H, -H]);
  // no top face: a camera looking down from above the box (the QA overview presets) would see it as a solid lid, and the game's camera never looks above the sides' top edge
  const posBytes = new Uint8Array(new Float32Array(pos).buffer);
  const uvBytes = new Uint8Array(new Float32Array(uv).buffer);
  const idxBytes = new Uint8Array(new Uint16Array(idx).buffer);
  const pad = (n: number): number => (4 - (n % 4)) % 4;
  const parts = [posBytes, uvBytes, idxBytes, img];
  const offsets: number[] = [];
  let total = 0;
  for (const p of parts) { offsets.push(total); total += p.length + pad(p.length); }
  const bin = new Uint8Array(total);
  parts.forEach((p, i) => bin.set(p, offsets[i] as number));
  const min = [-H, -H, -H]; const max = [H, H, H];
  const json = {
    asset: { version: '2.0', generator: 'tools/world/make-generic-look.ts' },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: 'generic_sky' }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] }],
    materials: [{ name: 'generic_sky', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 }, doubleSided: true }],
    textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9729, minFilter: 9729, wrapS: 33071, wrapT: 33071 }],
    images: [{ bufferView: 3, mimeType: 'image/png' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: uv.length / 2, type: 'VEC2' },
      { bufferView: 2, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
    bufferViews: parts.map((p, i) => ({ buffer: 0, byteOffset: offsets[i], byteLength: p.length })),
    buffers: [{ byteLength: total }],
  };
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jp = pad(jsonBytes.length);
  if (jp > 0) { const padded = new Uint8Array(jsonBytes.length + jp).fill(0x20); padded.set(jsonBytes); jsonBytes = padded; }
  const out = new Uint8Array(12 + 8 + jsonBytes.length + 8 + bin.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jsonBytes.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(jsonBytes, 20);
  const o2 = 20 + jsonBytes.length;
  dv.setUint32(o2, bin.length, true); dv.setUint32(o2 + 4, 0x004e4942, true); out.set(bin, o2 + 8);
  return out;
}

// ---- particle systems ---------------------------------------------------------------------------------------------------------------------------------------------

type R2 = [number, number];
const R = (a: number, b = a): R2 => [a, b];
/** A system with every field set: a one-shot-style burst system with nothing moving; each system below names what differs. Ticks are 1/30 s, sizes world units (a cell is 10). */
function sys(id: string, o: Partial<ParticleSystemV0>): ParticleSystemV0 {
  return {
    id, priority: 'weaponExplosion', oneShot: false, blend: 'alpha', kind: 'particle', particleName: '', texture: null,
    angleZ: R(0, 6.28), angularRateZ: R(0), angularDamping: R(1), velocityDamping: R(1), lifetime: R(20), systemLifetime: 1,
    size: R(10), startSizeRate: R(0), sizeRate: R(0), sizeRateDamping: R(1), colorScale: R(0),
    burstDelay: R(1), burstCount: R(1), initialDelay: R(0), gravity: 0, drift: [0, 0, 0], alphaKeys: [], colorKeys: [],
    velocity: { kind: 'none' }, volume: { kind: 'point' }, hollow: false, groundAligned: false, emitAboveGroundOnly: false, particleUpTowardsEmitter: false,
    slaveSystem: null, slaveOffset: [0, 0, 0], attachedSystem: null,
    wind: { motion: 'unused', angleChange: R(0), pingPongStart: R(0), pingPongEnd: R(0) },
    ...o,
  };
}
const tex = (name: string): { particleName: string; texture: string } => ({ particleName: `${name}.png`, texture: `textures/${name}.png` });
const a = (alpha: number, frame: number): { range: R2; frame: number } => ({ range: R(alpha), frame });
const c = (r: number, g: number, b: number, frame: number): { rgb: [number, number, number]; frame: number } => ({ rgb: [r, g, b], frame });

function systems(): ParticleSystemV0[] {
  const out: ParticleSystemV0[] = [
    // muzzle: a flash star and a few sparks, one burst
    sys('gen.MuzzleFlash', { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(4), size: R(15, 19), sizeRate: R(0.5), alphaKeys: [a(0, 0), a(1, 1), a(0, 4)], colorKeys: [c(255, 240, 200, 0), c(255, 170, 70, 4)] }),
    sys('gen.MuzzleSpark', { ...tex('generic-spark'), blend: 'additive', oneShot: true, lifetime: R(6, 10), size: R(3, 5), burstCount: R(4, 6), velocity: { kind: 'hemispherical', speed: R(1.4, 2.6) }, velocityDamping: R(0.9), gravity: -0.05, alphaKeys: [a(1, 0), a(0, 10)], colorKeys: [c(255, 230, 160, 0), c(255, 120, 40, 10)] }),
    sys('gen.MuzzleSmoke', { ...tex('generic-puff'), oneShot: true, lifetime: R(18, 26), size: R(4, 6), sizeRate: R(0.35), sizeRateDamping: R(0.96), burstCount: R(2, 3), velocity: { kind: 'hemispherical', speed: R(0.2, 0.5) }, gravity: 0.01, alphaKeys: [a(0, 0), a(0.28, 3), a(0, 22)], colorKeys: [c(200, 200, 200, 0), c(120, 120, 120, 22)] }),
    // a shell or bullet landing: dust and sparks
    sys('gen.ImpactDust', { ...tex('generic-puff'), oneShot: true, priority: 'dustTrail', lifetime: R(20, 32), size: R(7, 10), sizeRate: R(0.5), sizeRateDamping: R(0.95), burstCount: R(4, 6), velocity: { kind: 'hemispherical', speed: R(0.4, 1.1) }, gravity: 0.008, alphaKeys: [a(0, 0), a(0.42, 3), a(0, 30)], colorKeys: [c(176, 160, 134, 0), c(120, 108, 92, 30)] }),
    sys('gen.ImpactSpark', { ...tex('generic-spark'), blend: 'additive', oneShot: true, lifetime: R(8, 14), size: R(3, 5), burstCount: R(6, 9), velocity: { kind: 'hemispherical', speed: R(1.5, 3.2) }, velocityDamping: R(0.92), gravity: -0.13, alphaKeys: [a(1, 0), a(0, 14)], colorKeys: [c(255, 236, 170, 0), c(255, 110, 30, 14)] }),
    sys('gen.ImpactFlash', { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(5), size: R(12, 16), sizeRate: R(0.6), alphaKeys: [a(0, 0), a(0.9, 1), a(0, 5)], colorKeys: [c(255, 240, 200, 0), c(255, 160, 60, 5)] }),
    // an object trail: smoke from a flying shell, made all the time while it flies
    sys('gen.SmokeTrail', { ...tex('generic-puff'), priority: 'weaponTrail', systemLifetime: 0, lifetime: R(22, 30), size: R(3, 4), sizeRate: R(0.25), sizeRateDamping: R(0.97), burstDelay: R(1), burstCount: R(1), alphaKeys: [a(0, 0), a(0.5, 2), a(0, 28)], colorKeys: [c(230, 230, 230, 0), c(140, 140, 140, 28)] }),
    // a standing fire and standing smoke (a damaged structure)
    sys('gen.FireLoop', { ...tex('generic-fire'), blend: 'additive', priority: 'unitDamageFx', systemLifetime: 0, lifetime: R(18, 30), size: R(9, 14), sizeRate: R(-0.2, -0.1), burstDelay: R(2, 3), burstCount: R(1), volume: { kind: 'cylinder', radius: 10, length: 2 }, velocity: { kind: 'ortho', x: R(-0.05, 0.05), y: R(-0.05, 0.05), z: R(0.4, 0.8) }, alphaKeys: [a(0, 0), a(0.85, 5), a(0, 30)], colorKeys: [c(255, 220, 130, 0), c(255, 110, 30, 14), c(110, 40, 16, 30)] }),
    sys('gen.DamageSmoke', { ...tex('generic-puff'), priority: 'unitDamageFx', systemLifetime: 0, lifetime: R(50, 80), size: R(8, 12), sizeRate: R(0.18), sizeRateDamping: R(0.99), burstDelay: R(4, 6), burstCount: R(1), volume: { kind: 'cylinder', radius: 12, length: 2 }, velocity: { kind: 'ortho', x: R(-0.04, 0.04), y: R(-0.04, 0.04), z: R(0.35, 0.6) }, drift: [0.03, 0, 0], alphaKeys: [a(0, 0), a(0.5, 12), a(0, 78)], colorKeys: [c(150, 148, 146, 0), c(120, 120, 120, 40), c(170, 170, 170, 78)] }),
  ];
  // ---- weapon looks (docs/client/look-generic.md "Weapon looks"): muzzle flashes and impacts sized to the weapon, trails of flying shells, flak, flame, energy ----
  out.push(
    sys('gen.MuzzleFlashS', { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(3), size: R(7, 9), sizeRate: R(0.3), alphaKeys: [a(0, 0), a(1, 1), a(0, 3)], colorKeys: [c(255, 244, 210, 0), c(255, 180, 80, 3)] }),
    sys('gen.MuzzleFlashL', { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(6), size: R(30, 36), sizeRate: R(1.1), sizeRateDamping: R(0.92), alphaKeys: [a(0, 0), a(1, 1), a(0, 6)], colorKeys: [c(255, 244, 210, 0), c(255, 160, 60, 6)] }),
    sys('gen.MuzzleGlowBlue', { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(5), size: R(10, 13), sizeRate: R(0.4), alphaKeys: [a(0, 0), a(1, 1), a(0, 5)], colorKeys: [c(225, 240, 255, 0), c(70, 140, 255, 5)] }),
    sys('gen.MuzzleSmokeL', { ...tex('generic-puff'), oneShot: true, lifetime: R(24, 34), size: R(8, 11), sizeRate: R(0.5), sizeRateDamping: R(0.96), burstCount: R(3, 4), velocity: { kind: 'hemispherical', speed: R(0.3, 0.8) }, gravity: 0.012, alphaKeys: [a(0, 0), a(0.4, 3), a(0, 32)], colorKeys: [c(210, 205, 195, 0), c(120, 118, 114, 32)] }),
    // the capturable cannon's muzzle (gen.fx.Fire.Siege): a thick bank of smoke rolling out of the barrel, thrown forward and spreading, that hangs for about two seconds
    sys('gen.SiegeMuzzleSmoke', { ...tex('generic-puff'), oneShot: true, lifetime: R(50, 70), size: R(12, 16), sizeRate: R(0.55), sizeRateDamping: R(0.965), burstCount: R(6, 8), volume: { kind: 'sphere', radius: 3 }, velocity: { kind: 'ortho', x: R(0.6, 1.6), y: R(-0.35, 0.35), z: R(0.05, 0.4) }, velocityDamping: R(0.93), gravity: 0.006, alphaKeys: [a(0, 0), a(0.62, 3), a(0.3, 30), a(0, 68)], colorKeys: [c(226, 220, 208, 0), c(150, 146, 140, 30), c(128, 126, 124, 68)] }),
    // a rocket's back-blast: smoke and flame thrown out behind the tube (x is the heading)
    sys('gen.BackBlast', { ...tex('generic-puff'), oneShot: true, lifetime: R(18, 26), size: R(5, 7), sizeRate: R(0.4), sizeRateDamping: R(0.95), burstCount: R(4, 6), velocity: { kind: 'ortho', x: R(-1.8, -0.6), y: R(-0.25, 0.25), z: R(0, 0.25) }, velocityDamping: R(0.93), alphaKeys: [a(0, 0), a(0.5, 2), a(0, 24)], colorKeys: [c(235, 232, 226, 0), c(140, 138, 134, 24)] }),
    sys('gen.BackFlame', { ...tex('generic-fire'), blend: 'additive', oneShot: true, lifetime: R(5, 7), size: R(6, 9), sizeRate: R(0.3), burstCount: R(2, 3), velocity: { kind: 'ortho', x: R(-1.6, -0.7), y: R(-0.15, 0.15), z: R(0, 0.1) }, alphaKeys: [a(1, 0), a(0, 7)], colorKeys: [c(255, 240, 180, 0), c(255, 110, 30, 7)] }),
    // left at the head of a flying rocket, shell or missile every tick (the tracer's `trail`)
    sys('gen.TrailPuff', { ...tex('generic-puff'), oneShot: true, priority: 'weaponTrail', lifetime: R(26, 34), size: R(3, 4.5), sizeRate: R(0.22), sizeRateDamping: R(0.97), alphaKeys: [a(0, 0), a(0.5, 2), a(0, 32)], colorKeys: [c(245, 243, 238, 0), c(150, 148, 144, 32)] }),
    // the smoke an artillery shell draws across its lob: fatter, darker and longer-lived than a rocket's puff, so the arc reads as a line of smoke
    sys('gen.TrailShell', { ...tex('generic-puff'), oneShot: true, priority: 'weaponTrail', lifetime: R(40, 50), size: R(14, 18), sizeRate: R(0.16), sizeRateDamping: R(0.97), alphaKeys: [a(0, 0), a(0.55, 3), a(0, 46)], colorKeys: [c(235, 225, 212, 0), c(118, 114, 110, 50)] }),
    sys('gen.TrailPuffThin', { ...tex('generic-puff'), oneShot: true, priority: 'weaponTrail', lifetime: R(20, 28), size: R(2, 3), sizeRate: R(0.16), sizeRateDamping: R(0.97), alphaKeys: [a(0, 0), a(0.38, 2), a(0, 26)], colorKeys: [c(225, 235, 245, 0), c(150, 160, 172, 26)] }),
    // impacts at small scale (bullets) and as energy (blue)
    sys('gen.ImpactDustS', { ...tex('generic-puff'), oneShot: true, priority: 'dustTrail', lifetime: R(14, 22), size: R(3.5, 5), sizeRate: R(0.3), sizeRateDamping: R(0.95), burstCount: R(2, 3), velocity: { kind: 'hemispherical', speed: R(0.25, 0.7) }, gravity: 0.006, alphaKeys: [a(0, 0), a(0.38, 2), a(0, 20)], colorKeys: [c(176, 160, 134, 0), c(120, 108, 92, 20)] }),
    sys('gen.ImpactSparkS', { ...tex('generic-spark'), blend: 'additive', oneShot: true, lifetime: R(6, 10), size: R(2, 3), burstCount: R(3, 5), velocity: { kind: 'hemispherical', speed: R(1, 2.2) }, velocityDamping: R(0.92), gravity: -0.1, alphaKeys: [a(1, 0), a(0, 10)], colorKeys: [c(255, 236, 170, 0), c(255, 110, 30, 10)] }),
    sys('gen.ImpactFlashBlue', { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(6), size: R(14, 18), sizeRate: R(0.7), alphaKeys: [a(0, 0), a(0.95, 1), a(0, 6)], colorKeys: [c(235, 245, 255, 0), c(60, 130, 255, 6)] }),
    sys('gen.ImpactSparkBlue', { ...tex('generic-spark'), blend: 'additive', oneShot: true, lifetime: R(8, 14), size: R(2.5, 4), burstCount: R(6, 9), velocity: { kind: 'hemispherical', speed: R(1.4, 3) }, velocityDamping: R(0.92), gravity: -0.1, alphaKeys: [a(1, 0), a(0, 14)], colorKeys: [c(210, 235, 255, 0), c(50, 110, 255, 14)] }),
    // flak: a bright burst and a dark ball of smoke that hangs
    sys('gen.FlakFlash', { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(6), size: R(24, 30), sizeRate: R(0.9), sizeRateDamping: R(0.92), alphaKeys: [a(0, 0), a(1, 1), a(0, 6)], colorKeys: [c(255, 246, 200, 0), c(255, 140, 50, 6)] }),
    sys('gen.FlakSmoke', { ...tex('generic-puff'), oneShot: true, initialDelay: R(2), lifetime: R(40, 60), size: R(10, 14), sizeRate: R(0.3), sizeRateDamping: R(0.97), burstCount: R(3, 4), volume: { kind: 'sphere', radius: 4 }, velocity: { kind: 'spherical', speed: R(0.1, 0.4) }, velocityDamping: R(0.94), alphaKeys: [a(0, 0), a(0.62, 4), a(0, 58)], colorKeys: [c(54, 52, 50, 0), c(112, 110, 108, 58)] }),
    sys('gen.FlakSpark', { ...tex('generic-spark'), blend: 'additive', oneShot: true, lifetime: R(10, 16), size: R(3, 4.5), burstCount: R(9, 12), velocity: { kind: 'spherical', speed: R(1.2, 3.4) }, velocityDamping: R(0.9), gravity: -0.06, alphaKeys: [a(1, 0), a(0, 16)], colorKeys: [c(255, 240, 180, 0), c(255, 100, 24, 16)] }),
    // a flame jet thrown ahead of the nozzle, and the fire it leaves where it lands
    sys('gen.FlameJet', { ...tex('generic-fire'), blend: 'additive', oneShot: true, lifetime: R(10, 16), size: R(5, 8), sizeRate: R(0.18), sizeRateDamping: R(0.96), burstCount: R(7, 9), velocity: { kind: 'ortho', x: R(1.8, 3.2), y: R(-0.3, 0.3), z: R(0.05, 0.3) }, velocityDamping: R(0.96), alphaKeys: [a(0, 0), a(0.9, 2), a(0, 16)], colorKeys: [c(255, 236, 160, 0), c(255, 110, 30, 8), c(70, 30, 16, 16)] }),
    sys('gen.FlameSmoke', { ...tex('generic-puff'), oneShot: true, initialDelay: R(3), lifetime: R(22, 32), size: R(4, 6), sizeRate: R(0.3), burstCount: R(2, 3), velocity: { kind: 'ortho', x: R(0.8, 1.6), y: R(-0.2, 0.2), z: R(0.1, 0.35) }, velocityDamping: R(0.95), alphaKeys: [a(0, 0), a(0.3, 3), a(0, 30)], colorKeys: [c(70, 66, 62, 0), c(130, 128, 126, 30)] }),
    // artillery: a column of dust and smoke that rises where the shell lands
    sys('gen.ShellPlume', { ...tex('generic-puff'), oneShot: true, priority: 'dustTrail', lifetime: R(34, 52), size: R(7, 10), sizeRate: R(0.4), sizeRateDamping: R(0.97), burstCount: R(7, 9), volume: { kind: 'cylinder', radius: 4, length: 2 }, velocity: { kind: 'ortho', x: R(-0.1, 0.1), y: R(-0.1, 0.1), z: R(0.55, 1.3) }, velocityDamping: R(0.95), gravity: 0.004, alphaKeys: [a(0, 0), a(0.55, 5), a(0, 50)], colorKeys: [c(168, 150, 124, 0), c(132, 124, 114, 24), c(150, 148, 146, 50)] }),
    // microwave and EMP: a glow at the emitter, a ring spreading on the ground at the target, a flash
    sys('gen.MuzzleGlowPulse', { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(6), size: R(12, 15), sizeRate: R(0.5), alphaKeys: [a(0, 0), a(0.9, 1), a(0, 6)], colorKeys: [c(225, 255, 240, 0), c(90, 255, 180, 6)] }),
    sys('gen.ImpactPulse', { ...tex('generic-ring'), blend: 'additive', oneShot: true, groundAligned: true, lifetime: R(22), size: R(4), sizeRate: R(1.4), sizeRateDamping: R(0.95), alphaKeys: [a(0.75, 0), a(0, 22)], colorKeys: [c(210, 255, 235, 0), c(80, 255, 170, 22)] }),
    sys('gen.ImpactFlashPulse', { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(8), size: R(14, 18), sizeRate: R(0.7), alphaKeys: [a(0, 0), a(0.8, 1), a(0, 8)], colorKeys: [c(225, 255, 240, 0), c(90, 255, 180, 8)] }),
    sys('gen.ImpactFire', { ...tex('generic-fire'), blend: 'additive', oneShot: true, lifetime: R(14, 22), size: R(7, 11), sizeRate: R(0.2), burstCount: R(3, 5), volume: { kind: 'sphere', radius: 3 }, velocity: { kind: 'ortho', x: R(-0.15, 0.15), y: R(-0.15, 0.15), z: R(0.3, 0.7) }, alphaKeys: [a(0, 0), a(0.9, 3), a(0, 22)], colorKeys: [c(255, 226, 150, 0), c(255, 100, 24, 10), c(80, 34, 18, 22)] }),
  );
  // explosions at three scales: flash, fireball, smoke, debris, and (medium and up) a ground shock ring
  const sizes: [string, number][] = [['Small', 1], ['Medium', 2], ['Large', 4]];
  for (const [name, k] of sizes) {
    out.push(
      sys(`gen.Explosion${name}Flash`, { ...tex('generic-flash'), blend: 'additive', oneShot: true, lifetime: R(7 + k), size: R(34 * k, 40 * k), sizeRate: R(1.2 * k), sizeRateDamping: R(0.9), alphaKeys: [a(0, 0), a(1, 1), a(0, 7 + k)], colorKeys: [c(255, 250, 220, 0), c(255, 170, 70, 7 + k)] }),
      sys(`gen.Explosion${name}Fire`, { ...tex('generic-fire'), blend: 'additive', oneShot: true, lifetime: R(16, 28), size: R(12 * k, 20 * k), sizeRate: R(0.25 * k), sizeRateDamping: R(0.95), burstCount: R(5 + 3 * k, 8 + 4 * k), volume: { kind: 'sphere', radius: 5 * k }, velocity: { kind: 'spherical', speed: R(0.25 * k, 1.1 * k) }, velocityDamping: R(0.93), gravity: 0.012, alphaKeys: [a(0, 0), a(1, 3), a(0, 28)], colorKeys: [c(255, 236, 160, 0), c(255, 120, 34, 10), c(70, 30, 18, 28)] }),
      sys(`gen.Explosion${name}Smoke`, { ...tex('generic-puff'), oneShot: true, priority: 'deathExplosion', initialDelay: R(4), lifetime: R(46, 76), size: R(11 * k, 17 * k), sizeRate: R(0.14 * k), sizeRateDamping: R(0.985), burstCount: R(4 + 2 * k, 6 + 3 * k), volume: { kind: 'sphere', radius: 4 * k }, velocity: { kind: 'hemispherical', speed: R(0.2 * k, 0.55 * k) }, velocityDamping: R(0.96), gravity: 0.012, alphaKeys: [a(0, 0), a(0.55, 8), a(0, 74)], colorKeys: [c(138, 130, 120, 0), c(150, 148, 146, 30), c(176, 176, 176, 74)] }),
      sys(`gen.Explosion${name}Debris`, { ...tex('generic-debris'), oneShot: true, priority: 'debrisTrail', lifetime: R(30, 52), size: R(2.4 * Math.sqrt(k), 4 * Math.sqrt(k)), burstCount: R(4 + 3 * k, 7 + 4 * k), velocity: { kind: 'spherical', speed: R(0.9 * Math.sqrt(k), 2.6 * Math.sqrt(k)) }, gravity: -0.11, angularRateZ: R(-0.25, 0.25), alphaKeys: [a(1, 0), a(1, 24), a(0, 52)], colorKeys: [c(255, 226, 190, 0), c(230, 226, 220, 20)] }), // a system with no colour keys is tinted black whatever its texture
    );
    if (k >= 2) out.push(sys(`gen.Explosion${name}Ring`, { ...tex('generic-ring'), blend: 'additive', oneShot: true, groundAligned: true, lifetime: R(14), size: R(3 * k), sizeRate: R(1.3 * k), sizeRateDamping: R(0.93), alphaKeys: [a(0.8, 0), a(0, 14)], colorKeys: [c(255, 230, 190, 0), c(255, 150, 70, 14)] }));
  }
  return out.sort((x, y) => (x.id.toLowerCase() < y.id.toLowerCase() ? -1 : 1));
}

// ---- FX lists -------------------------------------------------------------------------------------------------------------------------------------------------

const particle = (system: string, o: Partial<Extract<FxNuggetV0, { type: 'particles' }>> = {}): FxNuggetV0 => ({
  type: 'particles', system, count: 1, offset: [0, 0, 0], radius: R(0), height: R(0), delay: R(-1), rotate: [0, 0, 0],
  orientToObject: false, ricochet: false, attachToObject: false, createAtGroundHeight: false, useCallersRadius: false, ...o,
});
const pulse = (color: [number, number, number], radius: number, inc: number, dec: number): FxNuggetV0 => ({ type: 'lightPulse', color, radius, radiusAsPercentOfObjectSize: 0, increaseTicks: inc, decreaseTicks: dec });
const explosion = (name: string, k: number, shake = true): FxNuggetV0[] => [
  particle(`gen.Explosion${name}Flash`, { offset: [0, 0, 13 * k] }),
  particle(`gen.Explosion${name}Fire`, { offset: [0, 0, 8 * k] }),
  particle(`gen.Explosion${name}Smoke`, { offset: [0, 0, 10 * k] }),
  particle(`gen.Explosion${name}Debris`, { offset: [0, 0, 5 * k] }),
  ...(k >= 2 ? [particle(`gen.Explosion${name}Ring`, { offset: [0, 0, 2 * k] })] : []),
  pulse([255, 190, 110], 36 * k, 2, 12 + 3 * k),
  { type: 'terrainScorch', scorch: 'random', radius: 7 * k },
  ...(k >= 2 && shake ? [{ type: 'viewShake', shake: k >= 4 ? 'normal' : 'subtle' } as FxNuggetV0] : []),
];

// ---- weapon looks ----------------------------------------------------------------------------------------------------------------------------------------------
// One fire list (`gen.fx.Fire.<Kind>`) and one impact list (`gen.fx.Hit.<Kind>`) per weapon kind. `content/packs/engine-generic/weapon-kinds.json` says which kind each 2050 weapon is. The sim flies no
// projectile for most of these weapons, so the shot itself is the tracer nugget: its speed, length, width, colour, arc (lobbed shells) and trail (smoke behind rockets) are the look of the kind.
// A weapon that launches a projectile object (a munition of `tools/content/archetypes/munitions.json`, docs/plans/2050-projectiles.md decision 3.6) is drawn with the same nugget, at the flying
// object instead of as a tracer of its own (`packages/client/src/fx/munitions.ts`): one look per kind serves both, and only a nugget with a `look` is ever drawn that way.

/** `reserved` are kinds the vocabulary has a look for that no weapon of the ruleset uses yet (the pulse weapons of the briefs): they get their lists, no weapon row. */
interface WeaponKinds { schema: string; kinds: string[]; reserved?: string[]; weapons: Record<string, string> }
const WEAPON_KINDS: WeaponKinds = JSON.parse(readFileSync(join(OUT, 'weapon-kinds.json'), 'utf8')) as WeaponKinds;

const at0 = (system: string, offset: [number, number, number] = [1, 0, 0]): FxNuggetV0 => particle(system, { offset, orientToObject: true });
const shot = (o: { speed: number; length: number; width: number; color: [number, number, number]; decayAt?: number; probability?: number; arc?: number; trail?: string; look?: FxTracerLookV0; curve?: number }): FxNuggetV0 => ({
  type: 'tracer', tracer: 'gen.Tracer', bone: null, speed: o.speed, decayAt: o.decayAt ?? 1, length: o.length, width: o.width, color: o.color, probability: o.probability ?? 1,
  ...(o.arc !== undefined ? { arc: o.arc } : {}), ...(o.trail !== undefined ? { trail: o.trail } : {}), ...(o.look !== undefined ? { look: o.look } : {}), ...(o.curve !== undefined ? { curve: o.curve } : {}),
});

/** The fire list and the impact list of each weapon kind. */
const KIND_FX: Record<string, { fire: FxNuggetV0[]; hit: FxNuggetV0[] }> = {
  // bullets: thin fast streaks (look `bolt`), brightest at the head
  rifle: {
    fire: [at0('gen.MuzzleFlashS'), at0('gen.MuzzleSpark'), pulse([255, 210, 140], 14, 1, 3), shot({ speed: 24, length: 16, width: 0.9, color: [255, 238, 176], look: 'bolt' })],
    hit: [particle('gen.ImpactDustS', { createAtGroundHeight: true }), particle('gen.ImpactSparkS', { offset: [0, 0, 2] }), pulse([255, 200, 130], 10, 1, 3)],
  },
  machinegun: {
    fire: [at0('gen.MuzzleFlashS'), pulse([255, 200, 120], 16, 1, 3), shot({ speed: 22, length: 12, width: 0.8, color: [255, 206, 110], look: 'bolt' }), shot({ speed: 29, length: 20, width: 0.6, color: [255, 240, 200], probability: 0.6, look: 'bolt' })],
    hit: [particle('gen.ImpactDustS', { createAtGroundHeight: true }), particle('gen.ImpactSparkS', { offset: [0, 0, 2] }), pulse([255, 190, 110], 9, 1, 3)],
  },
  // a cannon shell: a fat glowing round
  cannon: {
    fire: [at0('gen.MuzzleFlash', [2, 0, 0]), at0('gen.MuzzleSpark', [2, 0, 0]), at0('gen.MuzzleSmokeL', [2, 0, 0]), pulse([255, 190, 110], 34, 1, 6), shot({ speed: 14, length: 12, width: 2.8, color: [255, 205, 120], look: 'shell' })],
    hit: [particle('gen.ImpactFlash', { offset: [0, 0, 3] }), particle('gen.ImpactDust', { createAtGroundHeight: true }), particle('gen.ImpactSpark', { offset: [0, 0, 2] }), pulse([255, 190, 110], 26, 1, 6), { type: 'terrainScorch', scorch: 'random', radius: 4 }],
  },
  // a rocket: a body with a flame behind it and a smoke trail, nearly straight; a missile: the same, but it leaves the rail to one side and swings onto its target
  rocket: {
    fire: [at0('gen.BackBlast'), at0('gen.BackFlame'), pulse([255, 180, 90], 28, 1, 6), shot({ speed: 9, length: 15, width: 3.2, color: [236, 232, 224], trail: 'gen.TrailPuff', look: 'missile', curve: 0.03 })],
    hit: explosion('Small', 1),
  },
  missile: {
    fire: [at0('gen.BackBlast'), pulse([200, 220, 255], 24, 1, 5), shot({ speed: 11, length: 15, width: 2.8, color: [214, 226, 245], trail: 'gen.TrailPuffThin', look: 'missile', curve: 0.08 })],
    hit: explosion('Medium', 2, false),
  },
  // artillery: a heavy shell that lobs high on its way, leaving a smoke arc; it lands in a blast and a rising plume
  artillery: {
    fire: [at0('gen.MuzzleFlashL', [3, 0, 0]), at0('gen.MuzzleSmokeL', [3, 0, 0]), at0('gen.MuzzleSpark', [3, 0, 0]), pulse([255, 180, 100], 60, 2, 10), shot({ speed: 7, length: 28, width: 8.5, color: [255, 205, 150], arc: 0.28, trail: 'gen.TrailShell', look: 'shell' })],
    hit: [...explosion('Medium', 2), particle('gen.ShellPlume', { createAtGroundHeight: true })],
  },
  // a laser: a beam from the muzzle to the target that holds at full strength for most of its life and then snaps off (a pulse every 0.3 s reads as one steady beam), a hot spot at each end,
  // an impact flash and sparks
  laser: {
    fire: [at0('gen.MuzzleGlowBlue'), pulse([90, 170, 255], 28, 1, 5), shot({ speed: 400, length: 400, width: 3.4, color: [40, 110, 255], decayAt: 8, look: 'beam' }), shot({ speed: 400, length: 400, width: 1.3, color: [225, 240, 255], decayAt: 7, look: 'beam' })],
    hit: [particle('gen.ImpactFlashBlue', { offset: [0, 0, 3] }), particle('gen.ImpactSparkBlue', { offset: [0, 0, 2] }), pulse([100, 170, 255], 24, 1, 6)],
  },
  // a railgun: a slug too fast to follow (100 units a tick, a long white-blue streak with no arc) and the line of ionised air it leaves, which fades over a quarter of a second; a hard muzzle
  // flash, and a flash, sparks, dust and a scorch where it lands. The sim's projectile speed for these weapons is 3000 a second (`tools/content/archetypes/weapons.json`), the same 100 a tick, so
  // the hit lands as the slug does
  rail: {
    fire: [at0('gen.MuzzleGlowBlue', [2, 0, 0]), at0('gen.MuzzleSpark', [2, 0, 0]), pulse([150, 200, 255], 46, 1, 5),
      shot({ speed: 100, length: 70, width: 2, color: [205, 230, 255], look: 'bolt' }), shot({ speed: 400, length: 400, width: 1.6, color: [70, 140, 255], decayAt: 7, look: 'beam' })],
    hit: [particle('gen.ImpactFlashBlue', { offset: [0, 0, 3] }), particle('gen.ImpactSparkBlue', { offset: [0, 0, 2] }), particle('gen.ImpactDust', { createAtGroundHeight: true }), pulse([170, 210, 255], 34, 1, 6), { type: 'terrainScorch', scorch: 'random', radius: 4 }],
  },
  flak: {
    fire: [at0('gen.MuzzleFlashS'), at0('gen.MuzzleSpark'), pulse([255, 190, 110], 18, 1, 3), shot({ speed: 20, length: 14, width: 1.3, color: [255, 170, 80], look: 'bolt' })],
    hit: [particle('gen.FlakFlash', { offset: [0, 0, 0] }), particle('gen.FlakSmoke', { offset: [0, 0, 0] }), particle('gen.FlakSpark', { offset: [0, 0, 0] }), pulse([255, 200, 120], 40, 1, 7)],
  },
  sniper: {
    fire: [at0('gen.MuzzleFlashS'), at0('gen.MuzzleSmoke'), pulse([220, 235, 255], 18, 1, 3), shot({ speed: 46, length: 34, width: 0.7, color: [235, 245, 255], look: 'bolt' })],
    hit: [particle('gen.ImpactDustS', { createAtGroundHeight: true }), particle('gen.ImpactSpark', { offset: [0, 0, 2] }), pulse([255, 210, 150], 12, 1, 3)],
  },
  // a flamer: a stream from the nozzle that widens and cools as it goes, over the burst of flame at the muzzle
  flame: {
    fire: [at0('gen.FlameJet', [2, 0, 0]), at0('gen.FlameSmoke', [2, 0, 0]), pulse([255, 140, 50], 26, 1, 5), shot({ speed: 6, length: 40, width: 4.2, color: [255, 230, 170], look: 'flame' })],
    hit: [particle('gen.ImpactFire', { offset: [0, 0, 2] }), particle('gen.ImpactDustS', { createAtGroundHeight: true }), pulse([255, 130, 40], 22, 1, 6), { type: 'terrainScorch', scorch: 'random', radius: 4 }],
  },
  bomb: {
    fire: [at0('gen.MuzzleSmoke', [0, 0, 0]), shot({ speed: 5, length: 7, width: 2.6, color: [170, 160, 140], look: 'shell' })],
    hit: explosion('Large', 4),
  },
  // a microwave or EMP emitter: bands of distortion that spread and thin on their way to the target, and a ring on the ground where they land. No 2050 weapon uses this kind yet
  // (`weapon-kinds.json` "reserved": the pulse and disabling weapons of the briefs are bullets in the ruleset, a content gap); it is here so the look exists when the ruleset says which weapon is one.
  pulse: {
    fire: [at0('gen.MuzzleGlowPulse'), pulse([150, 255, 200], 26, 1, 5), shot({ speed: 9, length: 60, width: 5, color: [170, 255, 215], look: 'pulse' })],
    hit: [particle('gen.ImpactPulse', { createAtGroundHeight: true }), particle('gen.ImpactFlashPulse', { offset: [0, 0, 3] }), pulse([150, 255, 200], 24, 1, 8)],
  },
};
const kindId = (kind: string): string => kind.charAt(0).toUpperCase() + kind.slice(1);

// Sounds of the generic look: engine-neutral event ids (`gen.sound.*`) that a game's audio pack answers. The 2050 pack (content/packs/u2050-audio,
// docs/skins/2050/sfx.json `genericEvents`) maps them to its death and impact sounds; a game whose pack has none plays nothing, as before. Without them a
// 2050 game's deaths and hits were silent: with the FX system live, deaths are sounded by their FX lists, not by the death cue (packages/client/src/audio/cues.ts).
const sound = (event: string): FxNuggetV0 => ({ type: 'sound', event });


function fxLists(): FxListsV0 {
  const lists: { id: string; nuggets: FxNuggetV0[] }[] = [
    { id: 'gen.fx.MuzzleFlash', nuggets: [particle('gen.MuzzleFlash', { offset: [14, 0, 8], orientToObject: true }), particle('gen.MuzzleSpark', { offset: [14, 0, 8], orientToObject: true }), particle('gen.MuzzleSmoke', { offset: [14, 0, 8], orientToObject: true }), pulse([255, 200, 120], 30, 1, 5)] },
    { id: 'gen.fx.Tracer', nuggets: [{ type: 'tracer', tracer: 'gen.Tracer', bone: null, speed: 16, decayAt: 1, length: 18, width: 1.4, color: [255, 232, 168], probability: 1 }] },
    { id: 'gen.fx.Fire', nuggets: [particle('gen.MuzzleFlash', { offset: [14, 0, 8], orientToObject: true }), particle('gen.MuzzleSpark', { offset: [14, 0, 8], orientToObject: true }), particle('gen.MuzzleSmoke', { offset: [14, 0, 8], orientToObject: true }), pulse([255, 200, 120], 30, 1, 5),
      { type: 'tracer', tracer: 'gen.Tracer', bone: null, speed: 16, decayAt: 1, length: 18, width: 1.4, color: [255, 232, 168], probability: 1 }] },
    { id: 'gen.fx.Impact', nuggets: [particle('gen.ImpactFlash', { offset: [0, 0, 3] }), particle('gen.ImpactDust', { createAtGroundHeight: true }), particle('gen.ImpactSpark', { offset: [0, 0, 2] }), pulse([255, 190, 110], 26, 1, 6)] },
    { id: 'gen.fx.DamageBurst', nuggets: [particle('gen.ImpactFlash', { offset: [0, 0, 10] }), particle('gen.ImpactSpark', { offset: [0, 0, 10] })] },
    { id: 'gen.fx.DeathInfantry', nuggets: [particle('gen.ImpactDust', { offset: [0, 0, 2] }), particle('gen.ImpactSpark', { offset: [0, 0, 4] }), sound('gen.sound.Die.Infantry')] },
    { id: 'gen.fx.DeathVehicle', nuggets: [...explosion('Medium', 2), sound('gen.sound.Die.Vehicle')] },
    { id: 'gen.fx.DeathAircraft', nuggets: [...explosion('Medium', 2), sound('gen.sound.Die.Aircraft')] },
    { id: 'gen.fx.DeathUnit', nuggets: [...explosion('Medium', 2), sound('gen.sound.Die.Unit')] },
    { id: 'gen.fx.ExplosionSmall', nuggets: explosion('Small', 1) },
    { id: 'gen.fx.ExplosionMedium', nuggets: explosion('Medium', 2) },
    { id: 'gen.fx.ExplosionLarge', nuggets: explosion('Large', 4) },
    // a structure's collapse: a blast, a second blast at the middle, the final big one
    { id: 'gen.fx.CollapseInitial', nuggets: explosion('Medium', 2) },
    { id: 'gen.fx.CollapseMiddle', nuggets: [particle('gen.ExplosionMediumFire', { offset: [0, 0, 12], radius: R(0, 14) }), particle('gen.ExplosionMediumSmoke', { offset: [0, 0, 12], radius: R(0, 14) }), pulse([255, 170, 90], 60, 2, 14)] },
    { id: 'gen.fx.CollapseFinal', nuggets: [...explosion('Large', 4), sound('gen.sound.Die.Structure')] },
  ];
  for (const kind of [...WEAPON_KINDS.kinds, ...(WEAPON_KINDS.reserved ?? [])]) {
    const k = KIND_FX[kind];
    if (k === undefined) throw new Error(`weapon-kinds.json names the kind "${kind}" and make-generic-look.ts has no look for it`);
    lists.push({ id: `gen.fx.Fire.${kindId(kind)}`, nuggets: k.fire }, { id: `gen.fx.Hit.${kindId(kind)}`, nuggets: [...k.hit, sound(`gen.sound.Hit.${kindId(kind)}`)] });
  }
  // the capturable cannon (u2050.obj.MisfireCannon, docs/client/fx.md "Objective structures"): a landmark gun, so a bigger shot than any unit's. Two flashes along the barrel, a bank of smoke,
  // sparks and a wide light; a fat shell (`SIEGE_SHELL`, which the client times its blast by) lobbed high on a thick smoke trail; it lands in a large blast with dust, a scorch and a subtle shake.
  lists.push(
    { id: 'gen.fx.Fire.Siege', nuggets: [at0('gen.MuzzleFlashL', [4, 0, 0]), at0('gen.MuzzleFlashL', [10, 0, 0]), at0('gen.SiegeMuzzleSmoke', [5, 0, 0]), at0('gen.MuzzleSpark', [4, 0, 0]), pulse([255, 180, 100], 110, 2, 14), shot({ ...SIEGE_SHELL, color: [255, 214, 160], trail: 'gen.TrailShell', look: 'shell' })] },
    { id: 'gen.fx.Hit.Siege', nuggets: [...explosion('Large', 3), particle('gen.ShellPlume', { createAtGroundHeight: true }), particle('gen.ShellPlume', { createAtGroundHeight: true, offset: [6, 0, 0] }), sound('gen.sound.Hit.Artillery')] },
  );
  return { schema: 'gen.fx/0', lists: lists.sort((x, y) => (x.id.toLowerCase() < y.id.toLowerCase() ? -1 : 1)) };
}

// ---- damage and object bindings ------------------------------------------------------------------------------------------------------------------------------

function damageFx(): DamageFxV0 {
  return { schema: 'gen.damage-fx/0', templates: [{ id: 'gen.damage.Structure', rows: [{ veterancy: 'all', damageType: 'default', amountForMajor: 40, majorFx: 'gen.fx.DamageBurst', minorFx: null, throttleTicks: 18 }] }] };
}

const vet = (name: string | null): { regular: string | null; veteran: string | null; elite: string | null; heroic: string | null } => ({ regular: name, veteran: name, elite: name, heroic: name });
const mask = { all: true, include: [] as string[], exclude: [] as string[] };

/** The 2050 models name the muzzle of each barrel `MUZZLE01`, `MUZZLE02`, ...; every slot fires from them (the dispatcher takes `MUZZLE` as the first and numbers the rest). */
const FIRE_BONES: FxObjectBindingV0['fireBones'] = [{ slot: 'primary', bone: 'MUZZLE' }, { slot: 'secondary', bone: 'MUZZLE' }, { slot: 'tertiary', bone: 'MUZZLE' }];

/** An object binding with nothing set but what the caller overrides. */
function binding(object: string, o: Partial<FxObjectBindingV0>): FxObjectBindingV0 {
  return { object, die: [], transitions: [], bones: [], fireBones: FIRE_BONES, particleDraws: [], slowDeath: [], damageFx: [], animatedParticleBones: false, sway: false, laser: null, ...o };
}
const die = (fx: string): FxObjectBindingV0['die'][number] => ({ key: 'generic', fx, deathTypes: [], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [], orientToObject: false });
const transition = (): FxObjectBindingV0['transitions'][number] => ({
  key: 'generic', damageFxTypes: mask, damageParticleTypes: mask,
  effects: [
    { state: 'damaged', kind: 'particles', index: 0, name: 'gen.DamageSmoke', at: { bone: null, randomBone: false, loc: [0, 0, 12] } },
    { state: 'reallyDamaged', kind: 'particles', index: 0, name: 'gen.DamageSmoke', at: { bone: null, randomBone: false, loc: [0, 0, 12] } },
    { state: 'reallyDamaged', kind: 'particles', index: 1, name: 'gen.FireLoop', at: { bone: null, randomBone: false, loc: [0, 0, 6] } },
    { state: 'reallyDamaged', kind: 'fx', index: 0, name: 'gen.fx.DamageBurst', at: { bone: null, randomBone: false, loc: [0, 0, 10] } },
  ],
});

/**
 * `objects` rows keyed `kind:<kind>` apply to every template of that kind that has no row of its own (engine-generic only: the dispatcher reads the kind list of the snapshot), and `*`
 * to everything else. The same goes for the weapon `*`. This keeps the set free of any ruleset's ids, so a 2050 game shows effects before its own FX set exists.
 */
function objectFx(): ObjectFxV0 {
  const weapon: FxWeaponBindingV0 = { weapon: '*', fireFx: vet('gen.fx.Fire'), projectileDetonationFx: vet('gen.fx.Impact'), projectile: true, weaponSpeed: 0, damageRadius: 0, projectileExhaust: vet('gen.SmokeTrail') };
  const objects: FxObjectBindingV0[] = [
    binding('*', { die: [die('gen.fx.DeathUnit')], transitions: [transition()] }),
    binding('kind:infantry', { die: [die('gen.fx.DeathInfantry')] }),
    binding('kind:vehicle', { die: [die('gen.fx.DeathVehicle')], transitions: [transition()] }),
    binding('kind:aircraft', { die: [die('gen.fx.DeathAircraft')], transitions: [transition()] }),
    binding('kind:projectile', {}),
    ...fieldRows().map((f) => binding(f.object, {})),
    ...[...powerRows().map((f) => f.object), ...POWER_SILENT].map((id) => binding(id, {})),
    binding('kind:structure', {
      transitions: [transition()], damageFx: [{ conditions: [], template: 'gen.damage.Structure' }],
      slowDeath: [{
        key: 'generic', type: 'GenericCollapse', deathTypes: [], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [], probability: 1, overkillBonusPerPercent: 0,
        destructionDelayTicks: 45, destructionDelayVarianceTicks: 15, initial: ['gen.fx.CollapseInitial'], midpoint: ['gen.fx.CollapseMiddle'], final: ['gen.fx.CollapseFinal'],
      }],
    }),
  ];
  objects.sort((x, y) => (x.object < y.object ? -1 : 1));
  const kindWeapons: FxWeaponBindingV0[] = Object.entries(WEAPON_KINDS.weapons).map(([id, kind]) => ({
    // the capturable cannon's shells keep their kind (artillery: the shot's sound) and play the cannon's own lists
    weapon: id, fireFx: vet(`gen.fx.Fire.${SIEGE_WEAPONS.has(id) ? 'Siege' : kindId(kind)}`), projectileDetonationFx: vet(`gen.fx.Hit.${SIEGE_WEAPONS.has(id) ? 'Siege' : kindId(kind)}`), projectile: true, weaponSpeed: 0, damageRadius: 0, projectileExhaust: vet(null),
  }));
  const weapons = [weapon, ...kindWeapons].sort((x, y) => (x.weapon.toLowerCase() < y.weapon.toLowerCase() ? -1 : 1));
  return { schema: 'gen.object-fx/0', weapons, objects, debris: [] };
}

// ---- fields ------------------------------------------------------------------------------------------------------------------------------------------------------
// The ground fields of the munitions (burning ground, a heat zone, a corrosive pool, a fire wall: `tools/content/archetypes/munitions.json`, role `field`) are helper objects with no model. The
// client draws each while its object is in sight (`packages/client/src/fx/fieldLook.ts`) from `fx/fields.json`: its look, the radius its weapon burns, and its lifetime. Each also gets an object
// row of its own with no death effect: a field that burns out is killed by its lifetime, and under the `*` row that played a unit's death explosion where the fire went out.

type FieldLookKind = 'fire' | 'heat' | 'corrosive' | 'wall';
const ARCHETYPES = join(ROOT, 'tools/content/archetypes');
interface FieldEntry { role: string; weapon: string; lifetimeMs: number }
/** The look of each field: by munition key, else by its weapon's damage (a poison field is a pool, any other a fire). */
const FIELD_LOOK: Record<string, FieldLookKind> = { slag: 'heat', fireWallSegment: 'wall' };
/**
 * Fields only one general's units make, so they live the munition's lifetime times that general's `fire.duration` (the sim's `kilnFire`): Kiln burning ground comes only from Firestorm's
 * Brand, Ember and Cinder. They also get a marked edge and a long fade over their last seconds, so the player can read where the fire burns and how long it has left. A further factor picked
 * in a match (the Scorched Earth card) is not known to the client: such a field stands past its fade, dimmed with its edge, until its object goes.
 */
const GENERAL_FIELDS: Record<string, { upgrade: string; fadeTicks: number }> = { kilnBurnField: { upgrade: 'u2050.Upgrade_GeneralFirestorm', fadeTicks: 150 } };
function fireDurationOf(upgrade: string): number {
  const entries = (JSON.parse(readFileSync(join(ROOT, 'content/packs/u2050-rules/rules/upgrades.json'), 'utf8')) as { entries: { id: string; playerEffects?: { factors?: Record<string, number> } }[] }).entries;
  const f = entries.find((u) => u.id === upgrade)?.playerEffects?.factors?.['fire.duration'];
  if (f === undefined || !(f > 0)) throw new Error(`${upgrade} names no fire.duration`);
  return f;
}
/** The `gen.field-looks/0` rows: object id, look, radius (the field weapon's), lifetime in ticks (`ceil(ms * 3 / 100)`, as the sim). Sorted by object id. */
function fieldRows(): { object: string; look: FieldLookKind; radius: number; lifetimeTicks: number; fadeTicks?: number; edge?: true }[] {
  const munitions = (JSON.parse(readFileSync(join(ARCHETYPES, 'munitions.json'), 'utf8')) as { entries: Record<string, { role?: string }> }).entries;
  const weapons = (JSON.parse(readFileSync(join(ARCHETYPES, 'weapons.json'), 'utf8')) as { entries: Record<string, { type?: string; radius?: number }> }).entries;
  const rows: ReturnType<typeof fieldRows> = [];
  for (const [key, entry] of Object.entries(munitions)) {
    if (entry.role !== 'field') continue;
    const m = entry as FieldEntry;
    const w = weapons[m.weapon];
    if (w === undefined || typeof w.radius !== 'number') throw new Error(`field ${key}: weapon ${m.weapon} has no radius`);
    rows.push({ object: fieldIdOf(key), look: FIELD_LOOK[key] ?? (w.type === 'poison' ? 'corrosive' : 'fire'), radius: w.radius, lifetimeTicks: Math.ceil((m.lifetimeMs * 3) / 100) });
    const general = GENERAL_FIELDS[key];
    if (general !== undefined) {
      const row = rows[rows.length - 1]!;
      Object.assign(row, { lifetimeTicks: Math.round(row.lifetimeTicks * fireDurationOf(general.upgrade)), fadeTicks: general.fadeTicks, edge: true });
    }
  }
  return rows.sort((x, y) => (x.object < y.object ? -1 : 1));
}
// The 2050 powers' helper objects (FI-7 slice E, docs/plans/2050-fi7-powers.md) are fields too, each with its faction's look. Their sizes come from the 2050 ruleset itself, so a change to a
// power's reach there shows here (the generated-file test fails until this is re-run): the Nanite Cloud's weapon radius and Blind's aura radius, the Smoke Line's vision band, the Contagion's radius
// and jump range, the Deep Bore's reach and drill time. Their objects get a row with no death effect too: under the kind rows a cloud that ends played an aircraft's explosion.
// `u2050.BlindRange` (Blind's condition aura) stands where `u2050.BlindSight` does and is drawn by it, so it has the row and no look.
const U2050_OBJECTS = join(ROOT, 'content/packs/u2050-rules/rules/objects.json');
interface RuleObject { id: string; components?: { type: string; config?: Record<string, unknown> }[] }
type PowerRow = { object: string; look: 'cloud' | 'blind' | 'smoke' | 'contagion' | 'bore' | 'wall'; radius: number; lifetimeTicks: number; spread?: number; drillTicks?: number };
const POWER_SILENT = ['u2050.BlindRange'];
function powerRows(): PowerRow[] {
  const objects = (JSON.parse(readFileSync(U2050_OBJECTS, 'utf8')) as { entries: RuleObject[] }).entries;
  const byId = new Map(objects.map((o) => [o.id, o]));
  const cfg = (id: string, type: string): Record<string, unknown> => {
    const c = byId.get(id)?.components?.find((m) => m.type === type)?.config;
    if (c === undefined) throw new Error(`${id} has no ${type} component`);
    return c;
  };
  const num = (c: Record<string, unknown>, key: string, id: string): number => {
    const v = c[key];
    if (typeof v !== 'number' || !(v > 0)) throw new Error(`${id}: ${key} is not a positive number`);
    return v;
  };
  const life = (id: string): number => Math.ceil((num(cfg(id, 'lifetime'), 'maxLifetimeMs', id) * 3) / 100);
  const bore = objects.map((o) => o.components?.find((m) => m.type === 'bore')?.config).find((c) => c !== undefined && c.template === 'u2050.DeepBoreTrail');
  if (bore === undefined) throw new Error('no bore component makes u2050.DeepBoreTrail');
  // the Nanite Cloud's reach is its periodic weapon's radius (the cloud has no aura since it does damage)
  const nanites = String(cfg('u2050.DroneCloudSwarm', 'fireWeapon.periodic')['weapon']);
  const naniteDef = (JSON.parse(readFileSync(join(ROOT, 'content/packs/u2050-rules/rules/weapons.json'), 'utf8')) as { entries: { id: string; damage: { primaryRadius: number } }[] }).entries.find((w) => w.id === nanites);
  if (naniteDef === undefined) throw new Error(`the Nanite Cloud's weapon ${nanites} is not in the rules`);
  const cloudRadius = num({ radius: naniteDef.damage.primaryRadius }, 'radius', 'u2050.DroneCloudSwarm');
  const contagion = cfg('u2050.ContagionSeed', 'contagion');
  // the Firebreak's segments (Kiln capstone, K11) wear the fire wall's look; their reach is the burn weapon's radius
  const firebreak = String(cfg('u2050.FirebreakSegment', 'fireWeapon.periodic')['weapon']);
  const firebreakDef = (JSON.parse(readFileSync(join(ROOT, 'content/packs/u2050-rules/rules/weapons.json'), 'utf8')) as { entries: { id: string; damage: { primaryRadius: number } }[] }).entries.find((w) => w.id === firebreak);
  if (firebreakDef === undefined) throw new Error(`the Firebreak's weapon ${firebreak} is not in the rules`);
  const rows: PowerRow[] = [
    { object: 'u2050.DroneCloudSwarm', look: 'cloud', radius: cloudRadius, lifetimeTicks: life('u2050.DroneCloudSwarm') },
    { object: 'u2050.BlindSight', look: 'blind', radius: num(cfg('u2050.BlindSight', 'aura'), 'radius', 'u2050.BlindSight'), lifetimeTicks: life('u2050.BlindSight') },
    { object: 'u2050.SmokeLineSegment', look: 'smoke', radius: num(cfg('u2050.SmokeLineSegment', 'visionHook'), 'band', 'u2050.SmokeLineSegment'), lifetimeTicks: life('u2050.SmokeLineSegment') },
    { object: 'u2050.FirebreakSegment', look: 'wall', radius: num({ radius: firebreakDef.damage.primaryRadius }, 'radius', 'u2050.FirebreakSegment'), lifetimeTicks: life('u2050.FirebreakSegment') },
    { object: 'u2050.ContagionSeed', look: 'contagion', radius: num(contagion, 'radius', 'u2050.ContagionSeed'), lifetimeTicks: 0, spread: num(contagion, 'spreadRange', 'u2050.ContagionSeed') },
    { object: 'u2050.DeepBoreTrail', look: 'bore', radius: num(bore, 'reach', 'bore'), lifetimeTicks: 0, drillTicks: Math.round(num(bore, 'drillSeconds', 'bore') * 30) },
  ];
  return rows.sort((x, y) => (x.object < y.object ? -1 : 1));
}
function fieldLooks(): unknown {
  return {
    schema: 'gen.field-looks/0',
    sprites: { flame: 'textures/generic-fire.png', smoke: 'textures/generic-puff.png', spark: 'textures/generic-spark.png', glint: 'textures/generic-flash.png', mote: 'textures/generic-debris.png' },
    fields: [...fieldRows(), ...powerRows()],
  };
}

// ---- environment and water ----------------------------------------------------------------------------------------------------------------------------------

function environment(): EnvironmentV0 {
  return {
    schema: 'gen.environment/0',
    // studio: the 2050 art is PBR and needs the image-based environment and tone mapping (the map's three object lights left it flat and grey; solar.io, 2026-10-21)
    lighting: 'studio',
    infantryLightScale: { morning: 1, afternoon: 1, evening: 1, night: 1 },
    skyBox: { enabled: true, model: 'models/generic-sky.glb', positionZ: 0, scale: 5, textureOverrides: { north: null, east: null, south: null, west: null, up: null, down: null } },
    clouds: { texture: 'textures/generic-clouds.png', scrollPerSecond: [-0.012, -0.018], offAtNight: true },
    lightMap: { texture: 'textures/generic-lightmap.png' },
    water: { bubbles: 'textures/generic-water-bubbles.png', noise: 'textures/generic-water-noise.png', alphaEdge: 'textures/generic-water-edge.png', moon: null, caustics: [] },
    snow: { enabled: false, texture: null, boxDimensions: 200, boxDensity: 1, frequencyScaleX: 0.0533, frequencyScaleY: 0.0275, amplitude: 5, velocity: 4, pointSize: 1, maxPointSize: 64, minPointSize: 0, pointSprites: true, quadSize: 0.5 },
  };
}

function water(): WaterSettingsV0 {
  const set = (diffuse: [number, number, number, number], trans: [number, number, number, number]): WaterSettingsV0['sets']['morning'] => ({
    skyTexture: null, waterTexture: 'textures/generic-water.png', diffuse, transparentDiffuse: trans, vertexColors: [diffuse, diffuse, diffuse, diffuse], scrollPerMs: [0.00002, 0.00001], skyTexelsPerUnit: 1, repeatCount: 4,
  });
  return {
    schema: 'gen.water/0',
    sets: {
      morning: set([0.42, 0.6, 0.72, 1], [0.3, 0.5, 0.55, 0.7]), afternoon: set([0.36, 0.56, 0.7, 1], [0.26, 0.48, 0.54, 0.7]),
      evening: set([0.5, 0.5, 0.58, 1], [0.34, 0.42, 0.46, 0.7]), night: set([0.1, 0.16, 0.26, 1], [0.08, 0.14, 0.2, 0.7]),
    },
    transparency: { minOpacity: 0.5, transparentDepth: 3, standingColor: [0.45, 0.62, 0.7], standingTexture: null, additive: false, radarColor: [0.3, 0.5, 0.7] },
  };
}

// ---- the files --------------------------------------------------------------------------------------------------------------------------------------------------

/** Every generated file of the pack by pack-relative path. */
export function buildGenericLook(): Record<string, Uint8Array | string> {
  const files: Record<string, Uint8Array | string> = {};
  const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;
  const particles: ParticlesV0 = { schema: 'gen.particles/0', systems: systems() };
  files['fx/particles.json'] = json(particles);
  files['fx/fxlists.json'] = json(fxLists());
  files['fx/damage.json'] = json(damageFx());
  files['fx/objects.json'] = json(objectFx());
  files['fx/fields.json'] = json(fieldLooks());
  files['environment.json'] = json(environment());
  files['water.json'] = json(water());
  files['models/generic-sky.glb'] = skyGlb();
  for (const [name, make] of Object.entries(SPRITES)) files[`textures/${name}.png`] = make();
  files['textures/exscorch01.png'] = scorchSheet();
  files['scorch.json'] = json(SCORCH_STYLE);
  files[MAP_DECAL_ATLAS.texture] = mapDecalAtlas();
  files['decals.json'] = json(decalKindsDocument());
  for (const [path, make] of Object.entries(tileTextures)) files[path] = make();
  return files;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const files = buildGenericLook();
  let bytes = 0;
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(OUT, path)), { recursive: true });
    writeFileSync(join(OUT, path), data);
    bytes += typeof data === 'string' ? data.length : data.length;
  }
  console.log(`wrote ${Object.keys(files).length} files (${(bytes / 1024).toFixed(0)} KiB) to ${OUT}`);
}
