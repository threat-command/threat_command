// Owner: fx. The looks of the 2050 powers aimed at a place (docs/client/fx.md "The strike powers"): what each one draws, as a function of what the client is told. No Babylon: this file says which
// bolts, rings, sprites and ground patches there are at a moment, and `apps/game/src/render/fx/strikeRenderer.ts` puts them on screen.
//
// Every look is a function of the clock and of facts that do not change after they happen (the cast, a wreck blown, a vehicle turned), so a paused frame, a replay and a second viewer show the same
// picture, and nothing is stepped. What is told: the cast (public), the objects and events in the viewer's own sight. Nothing here looks at an object the viewer's snapshot does not hold.
import type { LookEvent, LookPose } from '../look/contracts';
import type { ContagionArc, FieldSink, Infection } from './fieldLook';

export type Rgb3 = readonly [number, number, number];
type Ground = (x: number, y: number) => number;

/** How a bolt is drawn: lightning (jagged, white core, coloured halo, both ends pinned), a streak (dim at A, bright at B), or a flat square of light (a pixel, a plate). */
export const BOLT = 0;
export const STREAK = 1;
export const SQUARE = 2;
/** A tongue of flame standing from A up to B. */
export const FLAME = 3;

/** The ground patches: a shader of their own each, laid on the terrain. */
export type StrikePatchKind = 'contagion' | 'frost' | 'stoke' | 'sweep';

export interface StrikeSink extends FieldSink {
  /** A line of light from A to B. `width` is the whole halo's; `jag` how far lightning strays from the straight line. */
  bolt(mode: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, r: number, g: number, b: number, jag?: number, seed?: number): void;
  /** A flat ring of light at a height: outer `radius`, `inner` its hole as a share of the radius (below 0: a soft disc). */
  ring(x: number, y: number, z: number, radius: number, inner: number, r: number, g: number, b: number): void;
  /** A ground patch, kept while it is asked for every frame. `t` is its age in ticks, `strength` 0..1. */
  patch(key: string, kind: StrikePatchKind, x: number, y: number, radius: number, t: number, strength: number): void;
}

/** What the drawing needs besides the facts. `density`: the quality governor's particle share, 0.2..1. */
export interface StrikeView {
  time: number; cur: ReadonlyMap<number, LookPose>; prev: ReadonlyMap<number, LookPose> | undefined; alpha: number; ground: Ground; density: number;
  kindsOf: (template: string) => readonly string[]; side: (owner: number) => Rgb3;
}

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const easeOut = (u: number): number => 1 - (1 - clamp01(u)) ** 3;
const hump = (u: number): number => (u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u));
/** 0..1 from three numbers, the same every time. */
export function hash3(a: number, b: number, c: number): number { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); }

/** Where an object is drawn this frame. */
function at(v: StrikeView, id: number): { x: number; y: number; z: number; p: LookPose } | null {
  const p = v.cur.get(id);
  if (p === undefined || p.ghost || p.masked || p.contained) return null;
  const q = v.prev?.get(id);
  if (q === undefined || v.alpha >= 1) return { x: p.x, y: p.y, z: p.z, p };
  return { x: lerp(q.x, p.x, v.alpha), y: lerp(q.y, p.y, v.alpha), z: lerp(q.z, p.z, v.alpha), p };
}
/** How big a body is, by what kind of thing it is (the client's look layer is not told sizes): half its width, and its height. */
export function bodySize(kinds: readonly string[]): { r: number; h: number } {
  if (kinds.includes('structure')) return { r: 38, h: 46 };
  if (kinds.includes('infantry')) return { r: 7, h: 13 };
  if (kinds.includes('aircraft')) return { r: 18, h: 14 };
  return { r: 17, h: 16 };
}

// ---- Contagion ----------------------------------------------------------------------------------------------------------------------------------------------------------------------

export const CONTAGION_RGB: Rgb3 = [0.42, 1, 0.08];
/** Ticks the wave takes to reach the edge of what it infects. */
export const CONTAGION_WAVE = 20;
/** Ticks the ground keeps showing the outbreak after the seed is seen made. */
export const CONTAGION_GROUND = 420;
/** An infected thing's cage is redrawn this often (ticks): lightning that jumps, not lightning that glides. */
const CAGE_STEP = 3;
/** Ticks after the last hit that something still shows infected: the hits come once a second, so a little over one of them. */
export const CONTAGION_HOLD = 40;

/** One jump of the infection that is still being drawn: from an object (or, when who gave it is not known, from a place) to its victim. */
export interface ContagionLink { from: number | null; x: number; y: number; to: number; tick: number }
/** What the field tracker knows of the outbreaks in sight. */
export interface Outbreaks { seeds: readonly { id: number; x: number; y: number; radius: number; age: number | null }[]; infected: ReadonlyMap<number, Infection>; arcs: readonly ContagionArc[] }

/** Keeps the web of who gave it to whom: the field tracker's arcs last a moment, the link stands for as long as its victim is infected. */
export class ContagionWeb {
  readonly links = new Map<number, ContagionLink>();
  sync(o: Outbreaks, time: number): void {
    for (const a of o.arcs) {
      const have = this.links.get(a.to);
      if (have !== undefined && have.tick === a.tick) continue;
      let from: number | null = null; let best = 6;
      for (const [id, inf] of o.infected) {
        if (id === a.to) continue;
        const d = Math.hypot(inf.x - a.fx, inf.y - a.fy);
        if (d < best) { best = d; from = id; }
      }
      this.links.set(a.to, { from, x: a.fx, y: a.fy, to: a.to, tick: a.tick });
    }
    for (const [to, l] of this.links) { const inf = o.infected.get(to); if ((inf === undefined && time - l.tick > 20) || (inf !== undefined && time - inf.last > CONTAGION_HOLD) || time < l.tick - 1) this.links.delete(to); }
  }
}

/** The outbreak: a digital wave out of the seed, a cage of lightning on everything it has, and a live bolt from each infector to each victim. */
export function contagionLook(o: Outbreaks, web: ContagionWeb, v: StrikeView, sink: StrikeSink): void {
  const [R, G, B] = CONTAGION_RGB;
  const t = v.time;
  for (const s of o.seeds) {
    const age = s.age ?? 60;
    if (age < 0 || age > CONTAGION_GROUND) continue;
    const z = v.ground(s.x, s.y);
    const fade = 1 - clamp01((age - 240) / (CONTAGION_GROUND - 240));
    sink.patch(`contagion:${s.id}`, 'contagion', s.x, s.y, s.radius, age, fade);
    if (age < 14) { // it comes down as a strike of its own colour
      const k = 1 - age / 14;
      for (let i = 0; i < 3; i++) sink.bolt(BOLT, s.x + (i - 1) * 30, s.y + 60, z + 520, s.x, s.y, z + 4, 26 * k + 6, R * k, G * k, B * k, 26, i + s.id);
      sink.push('glint', s.x, s.y, z + 12, 210 * k, 0, 0.6 * k, 1 * k, 0.3 * k, 1);
    }
    const w = age / CONTAGION_WAVE;
    if (w < 1.35) {
      const k = 1 - clamp01((w - 0.75) / 0.6);
      sink.ring(s.x, s.y, z + 3, s.radius * easeOut(w), 0.86, R * k * 1.3, G * k * 1.3, B * k * 1.3);
    }
    // pixels thrown up by the wave
    const n = Math.round(90 * v.density);
    for (let i = 0; i < n; i++) {
      const a = hash3(i, s.id, 1) * Math.PI * 2; const d = Math.sqrt(hash3(i, s.id, 2)) * s.radius;
      const u = (age - (d / s.radius) * CONTAGION_WAVE * 0.7) / (18 + 26 * hash3(i, s.id, 3));
      if (u <= 0 || u >= 1) continue;
      const x = s.x + Math.cos(a) * d * (1 + 0.15 * u); const y = s.y + Math.sin(a) * d * (1 + 0.15 * u);
      const pz = v.ground(x, y) + 4 + 58 * hash3(i, s.id, 4) * Math.sin(Math.PI * Math.min(1, u * 0.8 + 0.1));
      const k = (1 - u) * (hash3(i, Math.floor(t / 2), 5) > 0.25 ? 1 : 0.25);
      const q = 2.4 + 3.4 * hash3(i, s.id, 6);
      sink.bolt(SQUARE, x - q, y, pz, x + q, y, pz, q * 2, R * k, G * k, B * k);
    }
  }
  for (const [id, inf] of o.infected) {
    const age = t - inf.since; const idle = t - inf.last;
    if (age < 0 || idle > CONTAGION_HOLD) continue;
    const here = at(v, id);
    const x = here?.x ?? inf.x; const y = here?.y ?? inf.y; const z = Math.max(here?.z ?? inf.z, v.ground(x, y));
    const { r, h } = bodySize(here === null ? ['infantry'] : v.kindsOf(here.p.template));
    const out = 1 - clamp01((idle - 30) / 10);
    const shock = 1 - clamp01(age / 12);
    const beat = 0.65 + 0.35 * Math.max(0, 1 - idle / 12); // it bites once a second, and the cage flares with it
    const k = out * (beat + shock);
    sink.ring(x, y, z + 2, r * (1.45 + 1.6 * shock), 0.8, R * k, G * k, B * k);
    sink.push('glint', x, y, z + h * 0.6, r * (3 + 2.5 * shock), 0, 0.3 * k, 0.62 * k, 0.07 * k, 1);
    const frame = Math.floor(t / CAGE_STEP);
    const bolts = Math.max(2, Math.round((r > 25 ? 7 : r < 10 ? 2 : 4) * v.density));
    for (let i = 0; i < bolts; i++) {
      const a0 = hash3(id, frame, i) * 6.283; const a1 = a0 + 1.3 + 2 * hash3(id, frame, i + 20);
      const z0 = z + h * hash3(id, frame, i + 40); const z1 = z + h * (0.2 + hash3(id, frame, i + 60));
      sink.bolt(BOLT, x + Math.cos(a0) * r, y + Math.sin(a0) * r, z0, x + Math.cos(a1) * r, y + Math.sin(a1) * r, z1, 4 + r * 0.14, R * k, G * k, B * k, r * 0.35, i + id);
    }
    const bits = Math.max(1, Math.round((r > 25 ? 9 : r < 10 ? 2 : 5) * v.density));
    for (let i = 0; i < bits; i++) { // pixels coming off it
      const u = (t / 32 + hash3(id, i, 7)) % 1;
      const a = hash3(id, i, 8) * 6.283; const q = 1.2 + r * 0.055;
      const px = x + Math.cos(a) * r * 0.9; const py = y + Math.sin(a) * r * 0.9; const pz = z + 4 + u * (h + 26);
      const b = hump(u) * out;
      sink.bolt(SQUARE, px - q, py, pz, px + q, py, pz, q * 2, R * b, G * b, B * b);
    }
  }
  for (const l of web.links.values()) {
    const to = at(v, l.to); const inf = o.infected.get(l.to);
    const src = l.from === null ? null : at(v, l.from);
    const bx = to?.x ?? inf?.x; const by = to?.y ?? inf?.y;
    if (bx === undefined || by === undefined) continue;
    const ax = src?.x ?? l.x; const ay = src?.y ?? l.y;
    const age = t - l.tick;
    const reach = clamp01((age + 3) / 5); // it leaps across in a sixth of a second
    const idle = inf === undefined ? 0 : t - inf.last;
    const k = (0.75 + 0.9 * (1 - clamp01(age / 14))) * (1 - clamp01((idle - 30) / 10)) * (0.7 + 0.3 * hash3(l.to, Math.floor(t / 2), 9));
    const az = Math.max(src?.z ?? 0, v.ground(ax, ay)) + 12; const bz = Math.max(to?.z ?? inf?.z ?? 0, v.ground(bx, by)) + 12;
    const len = Math.hypot(bx - ax, by - ay);
    sink.bolt(BOLT, ax, ay, az, lerp(ax, bx, reach), lerp(ay, by, reach), lerp(az, bz, reach), 9 + 7 * (1 - clamp01(age / 14)), R * k, G * k, B * k, 3 + len * 0.09, l.to);
    // a packet runs down the line every second
    const u = (t / 30 + hash3(l.to, 1, 1)) % 1; const u0 = Math.max(0, u - 0.16);
    sink.bolt(STREAK, lerp(ax, bx, u0), lerp(ay, by, u0), lerp(az, bz, u0), lerp(ax, bx, u), lerp(ay, by, u), lerp(az, bz, u), 9, 0.7 * k, G * k, 0.4 * k);
  }
}

// ---- Scrap Detonation ---------------------------------------------------------------------------------------------------------------------------------------------------------------

/** The weapon id the sim gives the blast of each wreck. */
export const SCRAP_WEAPON = 'scrapDetonation';
/** How far the power reaches, and the ticks its fuse takes to run that far: the wrecks go off outward from the middle. The sim blows them all on the press; a third of a second of fuse is picture. */
export const SCRAP_RADIUS = 250;
export const SCRAP_FUSE = 10;
/** Ticks a wreck's blast is drawn for. */
export const SCRAP_LIFE = 80;
/** One wreck blown: where, when it was, and where the power was aimed (the fuse runs from there). */
export interface WreckBlast { x: number; y: number; tick: number; cx: number; cy: number; seed: number }
/** The tick a wreck is seen to go off. */
export const wreckFuse = (w: WreckBlast): number => w.tick + (Math.min(SCRAP_RADIUS, Math.hypot(w.x - w.cx, w.y - w.cy)) / SCRAP_RADIUS) * SCRAP_FUSE;

/** The fuse sweeping out from the middle, and each wreck going up as it is reached: flash, fireball, shock ring, hot plates thrown out, black smoke. */
export function scrapLook(blasts: readonly WreckBlast[], v: StrikeView, sink: StrikeSink): void {
  const t = v.time;
  const centres = new Set<number>();
  for (const w of blasts) {
    if (!centres.has(w.tick)) { // one sweep for the whole cast
      centres.add(w.tick);
      const u = (t - w.tick) / (SCRAP_FUSE * 1.5);
      if (u >= 0 && u < 1) sink.ring(w.cx, w.cy, v.ground(w.cx, w.cy) + 3, SCRAP_RADIUS * Math.min(1, u * 1.5), 0.93, 1.3 * (1 - u), 0.6 * (1 - u), 0.12 * (1 - u));
    }
    const fuse = wreckFuse(w); const age = t - fuse;
    const z = v.ground(w.x, w.y);
    if (age < 0) { // a spark runs to it along the ground
      const u = clamp01((t - w.tick + 1) / Math.max(1, fuse - w.tick + 1)); const u0 = Math.max(0, u - 0.35);
      sink.bolt(STREAK, lerp(w.cx, w.x, u0), lerp(w.cy, w.y, u0), z + 5, lerp(w.cx, w.x, u), lerp(w.cy, w.y, u), z + 5, 12, 1.5, 0.75, 0.2);
      continue;
    }
    if (age > SCRAP_LIFE) continue;
    if (age < 5) { const k = 1 - age / 5; sink.push('glint', w.x, w.y, z + 14, 150 * (0.6 + 0.4 * k), 0, 1.3 * k, 1.05 * k, 0.7 * k, 1); sink.ring(w.x, w.y, z + 4, 95, -1, 1.2 * k, 0.6 * k, 0.15 * k); }
    if (age < 13) { const u = age / 13; const k = (1 - u) ** 1.6 * 1.3; sink.ring(w.x, w.y, z + 3, 12 + 62 * easeOut(u), 0.76, k, 0.52 * k, 0.16 * k); }
    // the fireball: tongues thrown out and up from the wreck, white-hot to dull red
    const n = Math.round(16 * v.density) + 2;
    for (let i = 0; i < n; i++) {
      const life = 15 + 13 * hash3(w.seed, i, 1); const u = age / life;
      if (u >= 1) continue;
      const a = hash3(w.seed, i, 2) * 6.283; const d = (8 + 34 * hash3(w.seed, i, 3)) * easeOut(u);
      const up = (10 + 46 * hash3(w.seed, i, 4)) * easeOut(u);
      const k = (1 - u) ** 1.1;
      sink.push('flame', w.x + Math.cos(a) * d, w.y + Math.sin(a) * d, z + 8 + up, (22 + 24 * hash3(w.seed, i, 5)) * (0.55 + 0.75 * u), a, 1.05 * k, (0.36 - 0.27 * u) * k, (0.09 - 0.08 * u) * k, 1);
    }
    // plates and bolts on ballistic paths, each a streak of hot metal
    const m = Math.round(12 * v.density) + 2;
    for (let i = 0; i < m; i++) {
      const life = 16 + 16 * hash3(w.seed, i, 11); const u = age / life;
      if (u >= 1) continue;
      const a = hash3(w.seed, i, 12) * 6.283; const reach = 45 + 75 * hash3(w.seed, i, 13); const top = 26 + 60 * hash3(w.seed, i, 14);
      const p = (q: number): [number, number, number] => [w.x + Math.cos(a) * reach * q, w.y + Math.sin(a) * reach * q, z + 6 + 4 * top * q * (1 - q)];
      const [ax, ay, az] = p(Math.max(0, u - 0.13)); const [bx, by, bz] = p(u);
      const k = 1.5 * (1 - u * 0.6);
      sink.bolt(STREAK, ax, ay, az, bx, by, bz, 5.5, k, (0.75 - 0.4 * u) * k, 0.16 * k);
    }
    const s = Math.round(7 * v.density) + 1;
    for (let i = 0; i < s; i++) {
      const u = (age - 3 - 5 * hash3(w.seed, i, 21)) / (SCRAP_LIFE - 12);
      if (u <= 0 || u >= 1) continue;
      const a = hash3(w.seed, i, 22) * 6.283; const d = 6 + 20 * hash3(w.seed, i, 23);
      const g = 0.1 + 0.12 * u;
      sink.push('smoke', w.x + Math.cos(a) * d + u * 12, w.y + Math.sin(a) * d + u * 7, z + 14 + 70 * easeOut(u) * (0.6 + 0.4 * hash3(w.seed, i, 24)), 24 + 40 * easeOut(u), a + u, g, g * 0.95, g * 0.9, 0.62 * (1 - u) ** 1.3 * clamp01((age - 9) / 9));
    }
  }
}

// ---- Turncoat -----------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Ticks before a turned vehicle is shown to have turned: the beam reaches it, the old colour breaks off, the new one snaps on. */
export const TURN_REACH = 7;
/** The power's reach (`radiusCursorRadius`). */
export const TURN_RADIUS = 200;
/** Ticks the new owner's ring goes on beating at its feet: three and a half seconds, so both players find what changed hands. */
export const TURN_HOLD = 105;
/** One vehicle turned: whose it was, whose it is now, when, and where the power was aimed. */
export interface Turned { id: number; from: number; to: number; tick: number; cx: number; cy: number; radius: number }

/** Beams in the caster's colour reach out to each vehicle; its old owner's colour breaks off it in pixels and the new owner's snaps on in a ring that keeps beating for three seconds. */
export function turncoatLook(turned: readonly Turned[], v: StrikeView, sink: StrikeSink): void {
  const casts = new Set<number>();
  for (const f of turned) {
    const age = v.time - f.tick;
    if (age < 0 || age > TURN_HOLD) continue;
    const N = v.side(f.to); const O = v.side(f.from);
    const cz = v.ground(f.cx, f.cy);
    if (!casts.has(f.tick)) {
      casts.add(f.tick);
      if (age < 20) { const u = age / 20; const k = 1.5 * (1 - u); sink.ring(f.cx, f.cy, cz + 3, f.radius * easeOut(u * 1.4), 0.95, (0.4 + N[0]) * k, (0.4 + N[1]) * k, (0.4 + N[2]) * k); sink.push('glint', f.cx, f.cy, cz + 20, 120 * (1 - u), 0, (0.4 + N[0]) * k, (0.4 + N[1]) * k, (0.4 + N[2]) * k, 1); }
    }
    const here = at(v, f.id);
    if (here === null) continue;
    const { r, h } = bodySize(v.kindsOf(here.p.template));
    const { x, y } = here; const z = Math.max(here.z, v.ground(x, y));
    const beam = age < TURN_REACH ? clamp01((age + 1) / TURN_REACH) : 1;
    if (age < 26) {
      const k = 1.5 * (1 - clamp01((age - 14) / 12));
      sink.bolt(BOLT, f.cx, f.cy, cz + 26, lerp(f.cx, x, beam), lerp(f.cy, y, beam), lerp(cz + 26, z + h * 0.7, beam), 15, (0.25 + N[0]) * k, (0.25 + N[1]) * k, (0.25 + N[2]) * k, 6, f.id);
    }
    const s = age - TURN_REACH;
    if (s < 0) continue;
    if (s < 6) { const k = 1 - s / 6; sink.push('glint', x, y, z + h * 0.6, 100 * (0.5 + 0.5 * k), 0, 1.2 * k, 1.2 * k, 1.2 * k, 1); }
    const bits = Math.round(22 * v.density) + 4;
    for (let i = 0; i < bits; i++) { // what it was
      const u = s / (22 + 16 * hash3(f.id, i, 1));
      if (u >= 1) break;
      const a = hash3(f.id, i, 2) * 6.283; const d = r * 0.8 + (30 + 38 * hash3(f.id, i, 3)) * easeOut(u); const q = 2 + 2.6 * hash3(f.id, i, 4);
      const px = x + Math.cos(a) * d; const py = y + Math.sin(a) * d; const pz = z + h * hash3(f.id, i, 5) + 34 * u * (1 - u) * 2;
      const k = 1.3 * (1 - u);
      sink.bolt(SQUARE, px - q, py, pz, px + q, py, pz, q * 2, (0.12 + O[0]) * k, (0.12 + O[1]) * k, (0.12 + O[2]) * k);
    }
    // what it is: a ring drops in from outside and closes on the vehicle, then beats
    const snap = easeOut(s / 9);
    const out = 1 - clamp01((age - (TURN_HOLD - 20)) / 20);
    const beat = s < 9 ? 1.5 : 0.75 + 0.75 * Math.max(0, 1 - ((s - 9) % 24) / 16);
    const k = beat * out;
    sink.ring(x, y, z + 2, r * lerp(4.2, 1.75, snap), 0.78, (0.15 + N[0]) * k, (0.15 + N[1]) * k, (0.15 + N[2]) * k);
    if (s >= 9) { const u = ((s - 9) % 24) / 24; const kk = (1 - u) * out; sink.ring(x, y, z + 2, r * (1.75 + 1.7 * u), 0.9, N[0] * kk, N[1] * kk, N[2] * kk); }
    sink.ring(x, y, z + 1.5, r * 1.75, -1, N[0] * 0.55 * k, N[1] * 0.55 * k, N[2] * 0.55 * k);
    if (s < 40) { // a column marks it over the fight
      const c = (1 - s / 40) * 1.2;
      sink.bolt(STREAK, x, y, z + 190 * snap, x, y, z + 4, 22, (0.15 + N[0]) * c, (0.15 + N[1]) * c, (0.15 + N[2]) * c);
    }
  }
}

// ---- Locust Run ---------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** The aircraft of the run and their gun. */
export const LOCUST_GNAT = 'u2050.LocustGnat';
export const LOCUST_GUN = 'u2050.Weapon_LocustRunGun';
/** Ticks one burst is drawn for: the shots, then the dust they raise. */
export const LOCUST_BURST = 52;
/** One burst of the run's guns: which Gnat, where it was, where it hit. */
export interface GnatBurst { x: number; y: number; z: number; tx: number; ty: number; tick: number; seed: number }

/** Green trails behind the Gnats as they come, yellow-green tracers raking the lane, and the strip of dirt and sparks their fire walks along it. */
export function locustLook(bursts: readonly GnatBurst[], v: StrikeView, sink: StrikeSink): void {
  for (const p of v.cur.values()) {
    if (p.template !== LOCUST_GNAT) continue;
    const g = at(v, p.id);
    if (g === null) continue;
    const dx = Math.cos(p.yaw), dy = Math.sin(p.yaw);
    for (const side of [-1, 1]) { // a wingtip each
      const x = g.x - dy * 9 * side - dx * 6, y = g.y + dx * 9 * side - dy * 6;
      sink.bolt(STREAK, x - dx * 105, y - dy * 105, g.z + 6, x, y, g.z + 5, 6.5, 0.45, 0.95, 0.12);
    }
    sink.push('glint', g.x + dx * 8, g.y + dy * 8, g.z + 4, 20 + 5 * Math.sin(v.time * 1.7 + p.id), 0, 0.4, 0.75, 0.12, 1);
  }
  for (const b of bursts) {
    const age = v.time - b.tick;
    if (age < 0 || age > LOCUST_BURST) continue;
    const gz = v.ground(b.tx, b.ty);
    if (age < 9) {
      for (let i = 0; i < 5; i++) { // five rounds, one after another
        const u = (age - i * 1.1) / 2.6;
        if (u < 0 || u > 1.2) continue;
        const hx = b.tx + (hash3(b.seed, i, 1) - 0.5) * 34, hy = b.ty + (hash3(b.seed, i, 2) - 0.5) * 34;
        const u1 = clamp01(u); const u0 = Math.max(0, u1 - 0.5);
        sink.bolt(STREAK, lerp(b.x, hx, u0), lerp(b.y, hy, u0), lerp(b.z, gz + 2, u0), lerp(b.x, hx, u1), lerp(b.y, hy, u1), lerp(b.z, gz + 2, u1), 11, 1.4, 1.45, 0.35);
      }
      const k = 1 - age / 9;
      sink.push('glint', b.x, b.y, b.z, 30 * (0.6 + 0.4 * hash3(b.seed, Math.floor(age), 3)), 0, 1.1 * k, 1.2 * k, 0.4 * k, 1); // the muzzle
    }
    for (let i = 0; i < 5; i++) { // where they land: a flash, sparks, a kick of dirt
      const s = age - 2.4 - i * 1.1;
      if (s < 0) continue;
      const x = b.tx + (hash3(b.seed, i, 1) - 0.5) * 34, y = b.ty + (hash3(b.seed, i, 2) - 0.5) * 34;
      if (s < 5) { const k = 1 - s / 5; sink.push('glint', x, y, gz + 7, 58 * k + 14, 0, 1.4 * k, 1.05 * k, 0.4 * k, 1); }
      if (s < 11 && v.density > 0.3) {
        const u = s / 11;
        for (let j = 0; j < 3; j++) { const a = hash3(b.seed + i, j, 4) * 6.283; const d = 34 * hash3(b.seed + i, j, 5) + 12; const u0 = Math.max(0, u - 0.25); sink.bolt(STREAK, x + Math.cos(a) * d * u0, y + Math.sin(a) * d * u0, gz + 3 + 110 * u0 * (1 - u0), x + Math.cos(a) * d * u, y + Math.sin(a) * d * u, gz + 3 + 110 * u * (1 - u), 5, 1.3 * (1 - u), 0.8 * (1 - u), 0.2 * (1 - u)); }
      }
      const u = s / 44;
      if (u < 1) sink.push('smoke', x + u * 8, y + u * 5, gz + 9 + 34 * easeOut(u), 22 + 34 * easeOut(u), i + u, 0.55, 0.42, 0.3, 0.72 * (1 - u) ** 1.2 * clamp01(u * 10));
    }
  }
}

// ---- Coolant Burst and Stoke --------------------------------------------------------------------------------------------------------------------------------------------------------

/** The reach of both (`radiusCursorRadius`). */
export const HEAT_RADIUS = 150;
/** Ticks the coolant front takes to run out from the middle, and the ticks Stoke's takes to close on it: one bursts, the other draws in. */
export const COOLANT_FRONT = 16;
export const STOKE_FRONT = 14;
export const HEAT_HOLD = 135;
/** One cast on the caster's own hot machines: which of them were in reach and in the viewer's sight at the press. */
export interface HeatCast { cold: boolean; x: number; y: number; tick: number; members: readonly number[] }

/** Coolant: a white burst of vapour outward, frost on the ground, steam pouring off each machine. All cold colours, all going up and out. */
export function coolantLook(c: HeatCast, v: StrikeView, sink: StrikeSink): void {
  const age = v.time - c.tick; const z = v.ground(c.x, c.y); const R = HEAT_RADIUS;
  sink.patch(`frost:${c.tick}:${c.x}`, 'frost', c.x, c.y, R, age, 1 - clamp01((age - 70) / 60));
  const w = age / COOLANT_FRONT;
  if (w < 1.5) { const k = 1 - clamp01((w - 0.8) / 0.7); sink.ring(c.x, c.y, z + 4, R * easeOut(w), 0.84, 0.7 * k, 1.05 * k, 1.25 * k); }
  if (age < 6) { const k = 1 - age / 6; sink.push('glint', c.x, c.y, z + 14, 190 * k, 0, 0.9 * k, 1.1 * k, 1.3 * k, 1); }
  // the vapour bank: puffs rolling out with the front, thinning where they stop
  const n = Math.round(46 * v.density) + 6;
  for (let i = 0; i < n; i++) {
    const far = 0.3 + 0.7 * Math.sqrt(hash3(i, c.tick, 1)); const life = 34 + 40 * hash3(i, c.tick, 2); const u = age / life;
    if (u >= 1) continue;
    const a = (i / n) * 6.283 + hash3(i, c.tick, 3) * 0.6; const d = R * far * easeOut(age / (COOLANT_FRONT * 1.4));
    const x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d;
    sink.push('smoke', x, y, v.ground(x, y) + 7 + 14 * u, 30 + 38 * easeOut(u), a + u, 0.86, 0.95, 1, 0.42 * (1 - u) ** 1.3 * clamp01(age / 3));
  }
  for (const id of c.members) {
    const g = at(v, id);
    if (g === null) continue;
    const { r, h } = bodySize(v.kindsOf(g.p.template)); const b = Math.max(g.z, v.ground(g.x, g.y));
    const s = age - (Math.hypot(g.x - c.x, g.y - c.y) / R) * COOLANT_FRONT;
    if (s < 0) continue;
    const out = 1 - clamp01((s - 70) / 45);
    if (out <= 0) continue;
    sink.ring(g.x, g.y, b + 2, r * 1.7, 0.86, 0.35 * out, 0.85 * out, 1.1 * out);
    if (s < 7) { const k = 1 - s / 7; sink.push('glint', g.x, g.y, b + h * 0.6, 74 * k, 0, 0.8 * k, 1 * k, 1.2 * k, 1); }
    const m = Math.round(8 * v.density) + 2;
    for (let i = 0; i < m; i++) { // a plume of steam, white, straight up and spreading
      const u = (s / 34 + hash3(id, i, 11)) % 1;
      if (s < u * 34) continue;
      const a = hash3(id, i, 12) * 6.283;
      sink.push('smoke', g.x + Math.cos(a) * r * 0.5 + u * 10, g.y + Math.sin(a) * r * 0.5 + u * 6, b + h * 0.7 + 62 * u, 11 + 26 * u, a + u * 2, 0.93, 0.98, 1, 0.55 * hump(Math.min(1, u * 0.9 + 0.08)) * out);
    }
    for (let i = 0; i < 4; i++) { // ice crystals catching the light
      const k = hash3(id * 3 + i, Math.floor(v.time / 5), 13);
      if (k < 0.55) continue;
      const a = hash3(id, i, 14) * 6.283;
      sink.push('glint', g.x + Math.cos(a) * r, g.y + Math.sin(a) * r, b + 4 + h * hash3(id, i, 15), 11, 0, 0.55 * out, 0.95 * out, 1.2 * out, 1);
    }
  }
}

/** Stoke: a ring of heat closes in, the ground cracks and glows, and fire stands off each machine that was stoked. All hot colours, all drawing in. */
export function stokeLook(c: HeatCast, v: StrikeView, sink: StrikeSink): void {
  const age = v.time - c.tick; const z = v.ground(c.x, c.y); const R = HEAT_RADIUS;
  sink.patch(`stoke:${c.tick}:${c.x}`, 'stoke', c.x, c.y, R, age, 1 - clamp01((age - 80) / 55));
  if (age < STOKE_FRONT) {
    const u = age / STOKE_FRONT;
    for (const lag of [0, 0.22]) { const q = clamp01(u - lag); const k = (0.6 + 0.9 * u) * (lag > 0 ? 0.55 : 1); sink.ring(c.x, c.y, z + 4, R * (1 - q * q) + 6, 0.86, 1.3 * k, 0.5 * k, 0.08 * k); }
  } else if (age < STOKE_FRONT + 9) { const k = 1 - (age - STOKE_FRONT) / 9; sink.push('glint', c.x, c.y, z + 14, 170 * k, 0, 1.4 * k, 0.75 * k, 0.2 * k, 1); }
  for (const id of c.members) {
    const g = at(v, id);
    if (g === null) continue;
    const { r, h } = bodySize(v.kindsOf(g.p.template)); const b = Math.max(g.z, v.ground(g.x, g.y));
    const s = age - (1 - Math.hypot(g.x - c.x, g.y - c.y) / R) * STOKE_FRONT;
    if (s < 0) continue;
    const out = 1 - clamp01((s - 85) / 40);
    if (out <= 0) continue;
    const beat = 0.75 + 0.25 * Math.sin(v.time * 0.45 + id);
    const k = out * beat * (1 + 1.2 * (1 - clamp01(s / 12)));
    sink.ring(g.x, g.y, b + 2, r * 1.7, 0.8, 1.25 * k, 0.42 * k, 0.05 * k);
    sink.ring(g.x, g.y, b + 1.5, r * 2.2, -1, 0.75 * k, 0.24 * k, 0.03 * k);
    const m = Math.round(14 * v.density) + 3;
    for (let i = 0; i < m; i++) { // flame off the hull
      const life = 15 + 9 * hash3(id, i, 21); const u = (v.time / life + hash3(id, i, 22)) % 1;
      if (s < u * life) continue;
      const a = hash3(id, i, 23) * 6.283; const q = r * 0.75 * Math.sqrt(hash3(id, i, 24));
      const f = (1 - u) * out;
      sink.push('flame', g.x + Math.cos(a) * q, g.y + Math.sin(a) * q, b + h * 0.45 + (22 + 26 * hash3(id, i, 25)) * u, (17 + 9 * hash3(id, i, 26)) * (1 - 0.55 * u), 0, 1.15 * f, (0.68 - 0.42 * u) * f, (0.22 - 0.2 * u) * f, 1);
    }
    for (let i = 0; i < Math.round(6 * v.density) + 1; i++) { // embers, higher
      const u = (v.time / 40 + hash3(id, i, 31)) % 1;
      const a = hash3(id, i, 32) * 6.283 + u * 2; const f = hump(u) * out;
      const x = g.x + Math.cos(a) * r * (0.5 + 0.5 * u), y = g.y + Math.sin(a) * r * (0.5 + 0.5 * u), pz = b + h + 58 * u;
      sink.bolt(SQUARE, x - 1.1, y, pz, x + 1.1, y, pz, 2.2, 1.3 * f, 0.6 * f, 0.1 * f);
    }
  }
}

// ---- Bolt-on ------------------------------------------------------------------------------------------------------------------------------------------------------------------------

export const BOLTON_RADIUS = 150;
/** The longest the repair runs (`power.scrapRepair`, 5 s), in ticks. */
export const BOLTON_TICKS = 150;
/** Ticks after its health last went up that a machine is still being welded: the scrap running out, or full health, puts the torches out. */
export const WELD_HOLD = 8;
/** One cast over the caster's own vehicles; `rose` is when each hurt one's health was last seen to go up. */
export interface WeldCast { x: number; y: number; tick: number; members: readonly number[]; rose: Map<number, { health: number; tick: number }> }

/** Follows the health of the machines of a cast: the client is not told when the repair of one stops. */
export function weldWatch(c: WeldCast, v: StrikeView): void {
  for (const id of c.members) {
    const p = v.cur.get(id);
    if (p === undefined) continue;
    const have = c.rose.get(id);
    if (have === undefined) c.rose.set(id, { health: p.health, tick: c.tick });
    else if (p.health > have.health) { have.health = p.health; have.tick = v.time; } else if (p.health < have.health) have.health = p.health;
  }
}

/** Plates of scrap fly in and slam on, and welding torches strobe blue-white over every hurt vehicle in a rain of orange sparks, for as long as it is being mended. */
export function boltOnLook(c: WeldCast, v: StrikeView, sink: StrikeSink): void {
  const age = v.time - c.tick; const t = v.time;
  if (age < 22) { const u = age / 22; const k = 1.3 * (1 - u); sink.ring(c.x, c.y, v.ground(c.x, c.y) + 3, BOLTON_RADIUS * easeOut(u * 1.3), 0.92, 1 * k, 0.72 * k, 0.18 * k); }
  for (const id of c.members) {
    const g = at(v, id); const rose = c.rose.get(id);
    if (g === null) continue;
    const { r, h } = bodySize(v.kindsOf(g.p.template)); const b = Math.max(g.z, v.ground(g.x, g.y));
    const plates = Math.round(11 * v.density) + 3;
    for (let i = 0; i < plates; i++) { // scrap thrown at it from all round, one bang each
      const s = (age - 3 - 34 * (i / plates)) / 10;
      if (s < 0 || s > 1.7) continue;
      const a = hash3(id, i, 41) * 6.283; const u = clamp01(s); const d = lerp(78, r * 0.6, u * u);
      const x = g.x + Math.cos(a) * d, y = g.y + Math.sin(a) * d, z = b + h * 0.5 + 90 * u * (1 - u);
      const q = 2.2 + 2.4 * hash3(id, i, 42); const steel = 0.5 + 0.35 * hash3(id, i, 44);
      if (s < 1) { const spin = age * 0.5 + i, sx = Math.cos(spin) * q, sz = Math.sin(spin) * q; sink.bolt(STREAK, g.x + Math.cos(a) * (d + 30), g.y + Math.sin(a) * (d + 30), z + 4, x, y, z, 7, 0.95, 0.5, 0.12); sink.bolt(SQUARE, x - sx, y, z - sz, x + sx, y, z + sz, q * 1.6, steel, steel * 0.93, steel * 0.82); }
      else { const k = 1 - (s - 1) / 0.7; sink.push('glint', x, y, z, 30 * k, 0, 1.3 * k, 0.9 * k, 0.4 * k, 1); }
    }
    if (rose === undefined || t - rose.tick > WELD_HOLD || age < 2) continue;
    const spots = r > 14 ? 3 : 2;
    for (let i = 0; i < spots; i++) {
      const turn = Math.floor((t + i * 5) / 14); const local = (t + i * 5) % 14; // each torch works a seam, then moves
      const a = hash3(id, turn, 43 + i) * 6.283; const d = r * 0.85 * Math.sqrt(hash3(id, turn, 46 + i));
      const x = g.x + Math.cos(a) * d + local * 0.5, y = g.y + Math.sin(a) * d, z = b + h * (0.55 + 0.5 * hash3(id, turn, 49 + i));
      const arc = local < 11 ? 0.55 + 0.75 * hash3(id + i, Math.floor(t / 1.5), 52) : 0;
      if (arc > 0) {
        sink.push('glint', x, y, z + 4, 70 * arc, turn, 0.6 * arc, 0.95 * arc, 1.5 * arc, 1);
        sink.push('glint', x, y, z + 4, 30, 0, 1.5 * arc, 1.5 * arc, 1.6 * arc, 1);
      }
      const n = Math.round(9 * v.density) + 2;
      for (let j = 0; j < n; j++) { // sparks: thrown out, falling, bouncing off nothing
        const u = ((t + j * 2.7) % 13) / 13; if (local < u * 13 && turn > 0 && local < 2) continue;
        const sa = hash3(id + i, j + Math.floor((t + j * 2.7) / 13) * 7, 53) * 6.283; const reach = 22 + 34 * hash3(id + i, j, 54); const up = 14 + 20 * hash3(id, j, 55);
        const pt = (q: number): [number, number, number] => [x + Math.cos(sa) * reach * q, y + Math.sin(sa) * reach * q, Math.max(b + 1, z + up * 4 * q * (1 - q) * 0.8 - (z - b) * q * q)];
        const [ax, ay, az] = pt(Math.max(0, u - 0.2)); const [bx, by, bz] = pt(u); const k = 1.35 * (1 - u * 0.75);
        sink.bolt(STREAK, ax, ay, az, bx, by, bz, 4.6, k, 0.6 * k, 0.14 * k);
      }
    }
    sink.ring(g.x, g.y, b + 1.5, r * 2.6, -1, 0.2, 0.4, 0.7); // the light of it on the ground
  }
}

// ---- things that drop in: Sensor Stake, Relay Drop ----------------------------------------------------------------------------------------------------------------------------------

export const STAKE = 'u2050.SensorStakeStake';
export const STAKE_RADIUS = 150;
/** How long the stake stands, in ticks. */
export const STAKE_TICKS = 600;
export const RELAY = 'u2050.RelayPylon';
/** How far a relay carries the Mesh. */
export const RELAY_RADIUS = 250;
/** Ticks something dropped takes to come down. The sim puts it there on the press, so this is only as long as an eye needs to see it fall. */
export const DROP_FALL = 5;
/** Ticks the landing is drawn for. */
export const DROP_LIFE = 70;
/** One thing dropped from the sky. `size` 1 for a pylon. */
export interface Dropped { id: number; kind: 'stake' | 'relay' | 'cargo'; x: number; y: number; tick: number; owner: number }

const CYAN: Rgb3 = [0.3, 0.92, 1.1];

/** The fall and the landing: a burning streak down the sky that hangs a moment, a flash, a shock ring and the dust it kicks up. */
export function dropLook(d: Dropped, v: StrikeView, sink: StrikeSink): void {
  const age = v.time - d.tick; const z = v.ground(d.x, d.y);
  if (age < 0 || age > DROP_LIFE) return;
  const big = d.kind === 'relay' ? 1 : d.kind === 'stake' ? 0.7 : 0.45;
  if (age < DROP_FALL + 16) {
    const u = clamp01((age + 1) / DROP_FALL); const top = 620; const low = lerp(top, 3, u * u);
    const k = 1.4 * (1 - clamp01((age - DROP_FALL) / 16));
    sink.bolt(STREAK, d.x - 60, d.y + 40, z + top + 60, d.x - 60 * (low / top), d.y + 40 * (low / top), z + low, 15 * big, 0.6 * k, 0.8 * k, 1 * k);
    sink.bolt(STREAK, d.x - 60 * 0.6, d.y + 40 * 0.6, z + top * 0.6 + low * 0.4, d.x - 60 * (low / top), d.y + 40 * (low / top), z + low, 30 * big, 1 * k, 0.4 * k, 0.1 * k);
  }
  const s = age - DROP_FALL + 1;
  if (s < 0) return;
  if (s < 7) { const k = 1 - s / 7; sink.push('glint', d.x, d.y, z + 16 * big, 210 * big * (0.5 + 0.5 * k), 0, 1.2 * k, 1.15 * k, 1 * k, 1); }
  if (s < 16) { const u = s / 16; const k = 1.5 * (1 - u); sink.ring(d.x, d.y, z + 3, (18 + 105 * easeOut(u)) * big, 0.8, 0.95 * k, 0.85 * k, 0.65 * k); }
  const n = Math.round(22 * big * v.density) + 4;
  for (let i = 0; i < n; i++) { // the ring of dust
    const life = 30 + 26 * hash3(d.id, i, 61); const u = s / life;
    if (u >= 1) continue;
    const a = (i / n) * 6.283 + hash3(d.id, i, 62) * 0.5; const q = (14 + 78 * hash3(d.id, i, 63) * easeOut(u) + 26 * easeOut(u)) * big;
    sink.push('smoke', d.x + Math.cos(a) * q, d.y + Math.sin(a) * q, z + 5 + 16 * u, (16 + 30 * easeOut(u)) * (0.5 + 0.5 * big), a + u, 0.62, 0.5, 0.38, 0.55 * (1 - u) ** 1.3);
  }
  for (let i = 0; i < Math.round(12 * big * v.density) + 2; i++) {
    const u = s / (13 + 9 * hash3(d.id, i, 64));
    if (u >= 1) continue;
    const a = hash3(d.id, i, 65) * 6.283; const reach = (34 + 60 * hash3(d.id, i, 66)) * big; const u0 = Math.max(0, u - 0.16); const top = 30 * big;
    const k = 1.4 * (1 - u);
    sink.bolt(STREAK, d.x + Math.cos(a) * reach * u0, d.y + Math.sin(a) * reach * u0, z + 4 + 4 * top * u0 * (1 - u0), d.x + Math.cos(a) * reach * u, d.y + Math.sin(a) * reach * u, z + 4 + 4 * top * u * (1 - u), 4.5, k, 0.72 * k, 0.3 * k);
  }
  if (d.kind !== 'relay') return;
  // the pylon comes up: its Mesh runs out to its reach, twice, in cyan with the owner's edge
  const O = v.side(d.owner);
  for (const lag of [8, 24]) {
    const u = (s - lag) / 30;
    if (u <= 0 || u >= 1) continue;
    const k = 1.2 * (1 - u);
    sink.ring(d.x, d.y, z + 3, RELAY_RADIUS * easeOut(u), 0.955, (CYAN[0] * 0.6 + O[0] * 0.4) * k, (CYAN[1] * 0.6 + O[1] * 0.4) * k, (CYAN[2] * 0.6 + O[2] * 0.4) * k);
  }
  if (s > 6 && s < 50) { const k = hump((s - 6) / 44); sink.bolt(STREAK, d.x, d.y, z + 150, d.x, d.y, z + 34, 15, CYAN[0] * k, CYAN[1] * k, CYAN[2] * k); }
}

/** The stake at work: a radar sweep over the ground it feeds, its reach ringed in the owner's colour, and a beacon that blinks each time the sweep comes round. */
export function stakeLook(d: Dropped, v: StrikeView, sink: StrikeSink): void {
  const g = at(v, d.id);
  const age = v.time - d.tick - DROP_FALL;
  if (g === null || age < 0) return;
  const z = v.ground(d.x, d.y); const O = v.side(d.owner);
  const on = clamp01(age / 14) * (1 - clamp01((age - (STAKE_TICKS - 40)) / 30));
  sink.patch(`sweep:${d.id}`, 'sweep', d.x, d.y, STAKE_RADIUS, age, on);
  sink.ring(d.x, d.y, z + 3, STAKE_RADIUS * easeOut(age / 14), 0.965, (0.12 + O[0] * 0.75) * on, (0.12 + O[1] * 0.75) * on, (0.12 + O[2] * 0.75) * on);
  const u = (age % 45) / 45; const k = (1 - u) * on;
  sink.ring(d.x, d.y, z + 3, 10 + 70 * easeOut(u), 0.88, CYAN[0] * k * 0.8, CYAN[1] * k * 0.8, CYAN[2] * k * 0.8);
  sink.push('glint', d.x, d.y, z + 30, 16 + 34 * Math.max(0, 1 - u * 3), 0, CYAN[0] * on, CYAN[1] * on, CYAN[2] * on, 1);
  sink.bolt(STREAK, d.x, d.y, z + 92, d.x, d.y, z + 20, 9, CYAN[0] * 0.8 * on, CYAN[1] * 0.8 * on, CYAN[2] * 0.8 * on);
}

// ---- Firebreak: a wall of fire ---------------------------------------------------------------------------------------------------------------------------------------------------------

/** What Firebreak leaves along its line: one of these every 40, each burning 900 ticks. */
export const FIREBREAK = 'u2050.FirebreakSegment';
export const FIREBREAK_TICKS = 900;
/** Half the distance between two of them: what each has to fill so that the wall has no gap. */
export const FIREBREAK_HALF = 20;
/** Ticks a piece of it takes to stand up, and to die down at the end. */
const FIREBREAK_RISE = 12, FIREBREAK_END = 60;

/** One curtain from end to end: two rows of tall tongues closer together than they are wide, a lit bed, embers over it and a bank of smoke along the top. `born` is the tick each piece was made on, when the viewer saw it made. */
export function firebreakLook(born: ReadonlyMap<number, number>, v: StrikeView, sink: StrikeSink): void {
  const t = v.time;
  for (const p of v.cur.values()) {
    if (p.template !== FIREBREAK) continue;
    const made = born.get(p.id); const age = made === undefined ? FIREBREAK_TICKS / 2 : t - made;
    const up = easeOut(age / FIREBREAK_RISE) * clamp01((FIREBREAK_TICKS - age) / FIREBREAK_END) ** 0.6;
    if (up <= 0.02) continue;
    const ux = Math.cos(p.yaw), uy = Math.sin(p.yaw); const z = v.ground(p.x, p.y);
    const n = v.density < 0.5 ? 4 : 6; const step = (2 * FIREBREAK_HALF) / n;
    for (let row = 0; row < 2; row++) for (let i = 0; i < n; i++) {
      const s = -FIREBREAK_HALF + step * (i + 0.5 * row + 0.25); const off = row === 0 ? 7 : -7;
      const beat = 0.8 + 0.2 * Math.sin(t * (0.21 + 0.1 * hash3(p.id, i, 71)) + hash3(p.id, i, 72 + row) * 6.283);
      const tall = (44 + 30 * hash3(p.id, i, 74 + row)) * beat * up * (1 + 0.5 * hump(clamp01(age / 20)));
      const x = p.x + ux * s - uy * off, y = p.y + uy * s + ux * off; const k = 0.62 + 0.38 * up;
      sink.bolt(FLAME, x, y, z - 2, x + 5 * Math.sin(t * 0.07 + s), y, z + tall, step * 3.1, k, 0.5 * k, 0.14 * k, 0, p.id * 7 + i * 13 + row * 5);
    }
    sink.ring(p.x, p.y, z + 2, 58, -1, 0.5 * up, 0.17 * up, 0.03 * up);
    for (let i = 0; i < Math.round(4 * v.density) + 1; i++) { // embers
      const life = 30 + 22 * hash3(p.id, i, 77); const c = t + hash3(p.id, i, 78) * life; const u = (c % life) / life; const turn = Math.floor(c / life);
      const s = (hash3(p.id + turn, i, 79) - 0.5) * 2 * FIREBREAK_HALF; const h = 26 + 84 * u; const k = 1.3 * (1 - u) * up;
      const x = p.x + ux * s + 14 * u * Math.sin(u * 6 + i), y = p.y + uy * s;
      sink.bolt(STREAK, x, y, z + h - 5, x + 1, y, z + h, 3.6, k, 0.55 * k, 0.12 * k);
    }
    for (let i = 0; i < Math.round(2 * v.density) + 1; i++) { // the smoke off the top
      const life = 60 + 30 * hash3(p.id, i, 81); const c = t + hash3(p.id, i, 82) * life; const u = (c % life) / life; const turn = Math.floor(c / life);
      if (age < u * life) continue;
      const s = (hash3(p.id + turn, i, 83) - 0.5) * 2 * FIREBREAK_HALF;
      sink.push('smoke', p.x + ux * s + 26 * u, p.y + uy * s + 14 * u, z + 56 + 78 * u, 26 + 44 * u, turn + u, 0.13, 0.11, 0.1, 0.5 * hump(u) * up);
    }
  }
}

// ---- the tracker --------------------------------------------------------------------------------------------------------------------------------------------------------------------

/** Ticks a cast is remembered. */
const CAST_MEMORY = 400;
/** Drops from `list` what is over, in place. */
const keep = <T>(list: T[], alive: (x: T) => boolean): void => { let n = 0; for (const x of list) if (alive(x)) list[n++] = x; list.length = n; };

/** Remembers what happened (casts, wrecks, vehicles turned) for as long as its picture lasts, and draws all of it. */
export class StrikeTracker {
  readonly web = new ContagionWeb();
  /** Casts lately heard of (public): what each later event is read against. */
  private readonly casts: { power: string; player: number; x: number; y: number; tick: number }[] = [];
  readonly wrecks: WreckBlast[] = [];
  readonly turned: Turned[] = [];
  readonly bursts: GnatBurst[] = [];
  readonly heats: HeatCast[] = [];
  readonly welds: WeldCast[] = [];
  readonly drops: Dropped[] = [];
  /** Pieces of a Firebreak the viewer saw made, and when. */
  readonly walls = new Map<number, number>();

  /** One render frame: the events of the ticks since the last one, then every look that is running. */
  frame(events: readonly LookEvent[], outbreaks: Outbreaks, v: StrikeView, sink: StrikeSink): void {
    // the casts first: what one did is told in the same tick, some of it before the cast itself
    for (const e of events) if (e.type === 'specialPowerFired' && e.pos !== undefined) this.press({ power: e.power, player: e.player, x: e.pos.x, y: e.pos.y, tick: e.tick }, v);
    for (const e of events) this.note(e, v);
    keep(this.casts, (c) => v.time - c.tick < CAST_MEMORY);
    keep(this.wrecks, (w) => v.time - w.tick < SCRAP_LIFE + SCRAP_FUSE);
    keep(this.turned, (f) => v.time - f.tick < TURN_HOLD);
    keep(this.bursts, (b) => v.time - b.tick < LOCUST_BURST);
    keep(this.heats, (c) => v.time - c.tick < HEAT_HOLD);
    keep(this.welds, (c) => v.time - c.tick < BOLTON_TICKS);
    keep(this.drops, (d) => (d.kind === 'stake' ? v.cur.has(d.id) || v.time - d.tick < 3 : v.time - d.tick < DROP_LIFE));
    this.web.sync(outbreaks, v.time);
    contagionLook(outbreaks, this.web, v, sink);
    if (this.wrecks.length > 0) scrapLook(this.wrecks, v, sink);
    if (this.turned.length > 0) turncoatLook(this.turned, v, sink);
    for (const [id, tick] of this.walls) if (v.time - tick > FIREBREAK_TICKS + 5) this.walls.delete(id);
    locustLook(this.bursts, v, sink);
    firebreakLook(this.walls, v, sink);
    for (const c of this.heats) (c.cold ? coolantLook : stokeLook)(c, v, sink);
    for (const c of this.welds) { weldWatch(c, v); boltOnLook(c, v, sink); }
    for (const d of this.drops) { dropLook(d, v, sink); if (d.kind === 'stake') stakeLook(d, v, sink); }
  }

  private press(c: { power: string; player: number; x: number; y: number; tick: number }, v: StrikeView): void {
    this.casts.push(c);
    if (c.power === 'u2050.Power_CoolantBurst' || c.power === 'u2050.Power_Stoke') this.heats.push({ cold: c.power === 'u2050.Power_CoolantBurst', x: c.x, y: c.y, tick: c.tick, members: this.own(c, HEAT_RADIUS, v, (p) => (p as { heat?: unknown }).heat !== undefined) });
    if (c.power === 'u2050.Power_BoltOn') this.welds.push({ x: c.x, y: c.y, tick: c.tick, rose: new Map(), members: this.own(c, BOLTON_RADIUS, v, (p) => p.health < 0.995 && v.kindsOf(p.template).includes('vehicle')) });
  }

  /** The caster's own things in reach of a cast that the viewer sees at the press. */
  private own(c: { player: number; x: number; y: number }, radius: number, v: StrikeView, want: (p: LookPose) => boolean): number[] {
    const out: number[] = [];
    for (const p of v.cur.values()) if (p.owner === c.player && !p.ghost && !p.masked && !p.contained && !p.dead && Math.hypot(p.x - c.x, p.y - c.y) <= radius && want(p)) out.push(p.id);
    return out;
  }

  private cast(power: string, tick: number): { player: number; x: number; y: number } | undefined { return this.casts.find((c) => c.power === power && Math.abs(c.tick - tick) <= 1); }

  private note(e: LookEvent, v: StrikeView): void {
    if (e.type === 'weaponDetonated' && e.weapon === SCRAP_WEAPON) this.blowWreck(e.pos, e.tick);
    if (e.type === 'ownerChanged' && e.reason === 'capture') this.turnVehicle(e.id, e.from, e.to, e.tick);
    if (e.type === 'weaponFired' && e.weapon === LOCUST_GUN) this.gnatFires(e.source, e.target.kind === 'position' ? e.target.pos : v.cur.get(e.target.id), e.tick, v);
    if (e.type === 'objectCreated' && e.template === FIREBREAK) this.walls.set(e.id, e.tick);
    else if (e.type === 'objectCreated') this.dropIn(e.id, e.template, e.owner, e.tick, v);
  }

  private blowWreck(pos: { x: number; y: number }, tick: number): void {
    const c = this.cast('u2050.Power_ScrapDetonation', tick) ?? pos;
    this.wrecks.push({ x: pos.x, y: pos.y, tick, cx: c.x, cy: c.y, seed: Math.floor(pos.x * 7 + pos.y * 13) % 9973 });
  }

  /** A capture by hand changes owners the same way: only one in the tick of a Turncoat is this power's. */
  private turnVehicle(id: number, from: number, to: number, tick: number): void {
    const c = this.cast('u2050.Power_Turncoat', tick);
    if (c !== undefined) this.turned.push({ id, from, to, tick, cx: c.x, cy: c.y, radius: TURN_RADIUS });
  }

  private gnatFires(id: number, target: { x: number; y: number } | undefined, tick: number, v: StrikeView): void {
    const p = v.cur.get(id) ?? v.prev?.get(id);
    if (p !== undefined && target !== undefined) this.bursts.push({ x: p.x, y: p.y, z: p.z, tx: target.x, ty: target.y, tick, seed: (id * 31 + tick) % 9973 });
  }

  /** The stake, the pylon, and what comes down beside a pylon in the same tick. */
  private dropIn(id: number, template: string, owner: number, tick: number, v: StrikeView): void {
    const p = v.cur.get(id);
    if (p === undefined) return;
    if (template === STAKE) this.drops.push({ id, kind: 'stake', x: p.x, y: p.y, tick, owner });
    const relay = template === STAKE ? undefined : this.cast('u2050.Power_RelayDrop', tick);
    if (relay !== undefined && relay.player === owner && Math.hypot(p.x - relay.x, p.y - relay.y) < 90 && (template === RELAY || v.kindsOf(template).some((k) => k === 'vehicle' || k === 'infantry' || k === 'aircraft'))) this.drops.push({ id, kind: template === RELAY ? 'relay' : 'cargo', x: p.x, y: p.y, tick, owner });
  }

  clear(): void {
    this.web.links.clear(); this.casts.length = 0;
    this.wrecks.length = 0;
    this.turned.length = 0;
    this.bursts.length = 0;
    this.heats.length = 0;
    this.welds.length = 0;
    this.drops.length = 0;
    this.walls.clear();
  }
}
