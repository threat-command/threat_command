// Owner: WP-A (Particles and FX). The marks round what a power touches (docs/client/power-looks.md): beams, rings, seals, sirens, links, sparks, the signs over hacked buildings. Pure: this file
// says which marks there are at a moment, where, how big and how strong; `apps/game/src/render/fx/powerMarkRenderer.ts` draws them all in one call. Nothing is allocated per frame: the marks are
// written into one fixed buffer.
import { FACTION_LIGHT, HACK_SIGNS, HACK_STYLES, NIGHT_MAX, RECALL_TICKS, buffStrength, powerShown, seedOf, sirenAngle, strikeAt } from './powerLook';
import type { PowerPose, PowerRun, PowerRuns, PowerWorld, Rgb } from './powerLook';

/** The shapes of a mark, as the shader numbers them. */
export const MARK = { glow: 0, ring: 1, beam: 2, siren: 3, seal: 4, tape: 5, frame: 6, sign: 7, sparks: 8, link: 9, clock: 10, arc: 11, pane: 12 } as const;
export const MARK_FLOATS = 16;
export const MARK_MAX = 1024;
/** The links of a Total Network: no unit further than this from its neighbour, and at most this many in all at full quality. */
export const LINK_REACH = 150;
export const LINK_MAX = 240;
const LINK_EVERY = 10;

export class MarkBuffer {
  readonly data = new Float32Array(MARK_MAX * MARK_FLOATS);
  count = 0;
  begin(): void { this.count = 0; }
  /** Sim coordinates in; the buffer holds Babylon's (x, z, -y). `w` is the shape's own third number (for a link: its width). */
  push(kind: number, x: number, y: number, z: number, sx: number, sy: number, yaw: number, w: number, rgb: Rgb, alpha: number, age: number, seed: number, u = 0, v = 0): void {
    if (this.count >= MARK_MAX || alpha <= 0.004) return;
    const d = this.data; const o = this.count * MARK_FLOATS;
    d[o] = x; d[o + 1] = z; d[o + 2] = -y; d[o + 3] = kind;
    d[o + 4] = sx; d[o + 5] = sy; d[o + 6] = yaw; d[o + 7] = w;
    d[o + 8] = rgb[0]; d[o + 9] = rgb[1]; d[o + 10] = rgb[2]; d[o + 11] = alpha;
    d[o + 12] = age; d[o + 13] = seed; d[o + 14] = u; d[o + 15] = v;
    this.count++;
  }
  /** A line from one point to another. */
  line(kind: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, rgb: Rgb, alpha: number, age: number, seed: number, u = 0, v = 0): void {
    this.push(kind, ax, ay, az, bx - ax, bz - az, -(by - ay), width, rgb, alpha, age, seed, u, v);
  }
  /** A field of a mark (tests and QA). */
  at(i: number): { kind: number; x: number; y: number; z: number; sx: number; sy: number; alpha: number; u: number; v: number } {
    const d = this.data; const o = i * MARK_FLOATS;
    return { kind: d[o + 3] as number, x: d[o] as number, y: -(d[o + 2] as number), z: d[o + 1] as number, sx: d[o + 4] as number, sy: d[o + 5] as number, alpha: d[o + 11] as number, u: d[o + 14] as number, v: d[o + 15] as number };
  }
  countOf(kind: number): number { let n = 0; for (let i = 0; i < this.count; i++) if (this.data[i * MARK_FLOATS + 3] === kind) n++; return n; }
}

export interface MarkContext {
  time: number;
  cur: ReadonlyMap<number, PowerPose>; prev: ReadonlyMap<number, PowerPose>; alpha: number;
  world: PowerWorld;
  /** Reach and height of a template's body. */
  size(template: string): { readonly r: number; readonly h: number };
  ground(x: number, y: number): number;
  /** The quality's particle share, 0..1. */
  density: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const WHITE: Rgb = [1, 1, 1];
const ELECTRIC: Rgb = [0.62, 0.80, 1.0];
const HOT: Rgb = [1.0, 0.74, 0.40];

/** Writes the marks of every power that runs. Holds the links of the networks between frames (they are worked out a few times a second, not sixty). */
export class PowerMarks {
  private readonly links = new Map<number, { at: number; n: number; a: Int32Array; b: Int32Array }>();
  private readonly near = { ids: new Int32Array(512), x: new Float32Array(512), y: new Float32Array(512), n: 0 };
  private readonly spot = { x: 0, y: 0, z: 0 };

  clear(): void { this.links.clear(); }

  /** Where an object is drawn now: between its last two places. */
  private place(p: PowerPose, c: MarkContext): { x: number; y: number; z: number } {
    const q = c.prev.get(p.id); const s = this.spot; const a = c.alpha;
    if (q === undefined) { s.x = p.x; s.y = p.y; s.z = p.z; } else { s.x = q.x + (p.x - q.x) * a; s.y = q.y + (p.y - q.y) * a; s.z = q.z + (p.z - q.z) * a; }
    return s;
  }

  write(runs: PowerRuns, c: MarkContext, out: MarkBuffer): void {
    out.begin();
    for (const j of runs.jumps) { this.jump(j.from, true, c.time - j.tick, j.id, out); this.jump(j.to, false, c.time - j.tick - 5, j.id, out); }
    if (runs.raised.size > 0) for (const [id, up] of runs.raised) { const p = c.cur.get(id); const age = c.time - up; if (p !== undefined && age < 26 && age >= 0) this.raise(p, age, c, out); }
    if (runs.runs.length === 0) return;
    const tick = Math.floor(c.time);
    for (const r of runs.runs) {
      if (c.time < r.from || !powerShown(r.kind, r.by, c.world.viewer, c.world.allies(r.by, c.world.viewer))) continue;
      if (r.kind === 'blackout') { this.blackout(runs, r, c, out); continue; }
      if (r.kind === 'network') { this.network(runs, r, c, out); continue; }
      if (r.kind === 'lean') continue; // its look is the skins alone
      for (const p of c.cur.values()) if (runs.touches(r, p, tick, c.world)) this.round(runs, r, p, c, out);
    }
  }

  /** One end of a Recall: a column of light that closes on the unit (leaving: drawn up; landing: driven down), a ring, a burst of sparks. */
  private jump(at: { x: number; y: number; z: number } | null, leaving: boolean, age: number, id: number, out: MarkBuffer): void {
    if (at === null || age < 0 || age > RECALL_TICKS) return;
    const k = clamp01(1 - age / RECALL_TICKS); const s = seedOf(id); const cyan = FACTION_LIGHT.argent;
    const thin = clamp01(1 - age / (leaving ? 20 : 26));
    out.push(MARK.beam, at.x, at.y, at.z + 1, 10 + 30 * thin * thin, leaving ? 90 + age * 14 : 420, 0, 0, cyan, Math.min(1, 1.25 * thin), age, s, leaving ? 1 : 0, thin);
    out.push(MARK.ring, at.x, at.y, at.z + 2, 150, 150, 0, 0, cyan, k, age, s, clamp01(age / 22), 0.10);
    out.push(MARK.glow, at.x, at.y, at.z + 2, 130, 130, 0, 0, cyan, 0.85 * k * k, age, s);
    out.push(MARK.sparks, at.x, at.y, at.z + 14, 90, 90, 0, 0, WHITE, k, age, s, clamp01(age / 24));
  }

  /** A Hardline segment going up: a white-hot edge that runs along it and a flash on the ground. */
  private raise(p: PowerPose, age: number, c: MarkContext, out: MarkBuffer): void {
    const { r, h } = c.size(p.template); const k = clamp01(1 - age / 26); const cyan = FACTION_LIGHT.argent; const s = seedOf(p.id);
    const g = clamp01(age / 7) * r * 1.05; const cx = Math.cos(p.yaw) * g; const cy = Math.sin(p.yaw) * g;
    out.line(MARK.link, p.x - cx, p.y - cy, p.z + h + 1, p.x + cx, p.y + cy, p.z + h + 1, 5, WHITE, k, age, s, 0, 1);
    out.push(MARK.glow, p.x, p.y, p.z + 2, r * 3.4, r * 3.4, 0, 0, cyan, 0.8 * k * k, age, s);
    out.push(MARK.beam, p.x, p.y, p.z, 26 * k, h + 90 * k, 0, 0, cyan, 0.8 * k * k, age, s, 0, k);
  }

  private round(runs: PowerRuns, r: PowerRun, p: PowerPose, c: MarkContext, out: MarkBuffer): void {
    const g = c.size(p.template); const at = this.place(p, c); const s = seedOf(p.id);
    const age = c.time - r.from; const left = r.until - c.time;
    const { x, y } = at; const z = at.z;
    const hit = clamp01(1 - (c.time - (runs.struck.get(p.id) ?? -1000)) / 12);
    switch (r.kind) {
      case 'unbroken': {
        const on = buffStrength(age - 7 * s, left, 0.72);
        out.push(MARK.glow, x, y, z + 1.5, g.r * 4.2, g.r * 4.2, 0, 0, FACTION_LIGHT.kiln, 0.42 * on, age, s);
        // held at its last point of health and hit: the plating throws the shot off
        if (hit > 0 && p.health < 0.03) out.push(MARK.sparks, x, y, z + g.h * 0.7, 74, 74, 0, 0, HOT, 1, age, s + Math.floor(runs.struck.get(p.id) ?? 0) * 0.137, 1 - hit);
        return;
      }
      case 'notice': {
        const on = buffStrength(age, left, 0.9); const red = FACTION_LIGHT.null;
        out.push(MARK.glow, x, y, z + 1.5, g.r * 8.5, g.r * 8.5, 0, 0, red, 0.7 * on, age, s);
        out.push(MARK.clock, x, y, z + 2.5, g.r * 6.8, g.r * 6.8, 0, 0, red, on, age, s, clamp01(left / Math.max(1, r.until - r.from)), 15);
        if (age < 30) { out.push(MARK.beam, x, y, z, 60 * clamp01(1 - age / 30), 520, 0, 0, red, clamp01(1 - age / 30), age, s, 0, 1); out.push(MARK.ring, x, y, z + 2, 260, 260, 0, 0, red, clamp01(1 - age / 26), age, s, clamp01(age / 22), 0.12); }
        return;
      }
      case 'foreclosure': {
        const on = buffStrength(age, left, 0.85); const red = FACTION_LIGHT.null; const strike = strikeAt(r, c.time); const w = g.r * 2 + 20;
        const wipe = clamp01(age / 9);
        out.push(MARK.seal, x, y, z + 2, w * (1.35 - 0.35 * wipe), w * (1.35 - 0.35 * wipe), p.yaw, 0, red, on, age, s, strike);
        out.push(MARK.tape, x, y, z + g.h * 0.62 + 6, g.r * 2.5, g.r * 2.5, p.yaw, 0, red, on, age, s, wipe, strike);
        if (strike > 0 && age > 4) out.push(MARK.sparks, x, y, z + g.h * 0.7, 84, 84, 0, 0, HOT, 0.9, age, s + Math.floor((r.until - c.time) / 30) * 0.31, 1 - strike);
        return;
      }
      case 'surge': {
        const on = buffStrength(age, left, 0.85); const red = FACTION_LIGHT.null;
        out.push(MARK.glow, x, y, z + 1.5, g.r * 4, g.r * 4, 0, 0, red, 0.5 * on, age, s);
        // four frames climb out of the roof, one after another, each layer drawn in light and gone
        for (let i = 0; i < 4; i++) {
          const u = (c.time / 52 + i / 4 + s) % 1; const f = Math.min(1, u * 6) * (1 - u) * (1 - u);
          const side = g.r * 2.4 + 4;
          out.push(MARK.frame, x, y, z + g.h * 0.3 + u * (g.h * 1.2 + 62), side, side, p.yaw, 0, red, on * Math.min(1, 2.6 * f), age, s, u);
        }
        return;
      }
      case 'mobilise': case 'conscription': {
        const quick = r.kind === 'conscription';
        const on = quick ? clamp01(left / 30) : buffStrength(age, left, 0.7); const amber = FACTION_LIGHT.kiln; const arm = g.r * 2 + (quick ? 210 : 200);
        out.push(MARK.siren, x, y, z + 2, arm, arm, sirenAngle(quick ? c.time * 2 : c.time, p.id), 0, amber, on, age, s);
        out.push(MARK.glow, x, y, z + 1.5, g.r * 3.6, g.r * 3.6, 0, 0, amber, 0.35 * on, age, s);
        if (age < 40) out.push(MARK.beam, x, y, z + g.h * 0.5, 34 * clamp01(1 - age / 40), 360, 0, 0, amber, clamp01(1 - age / 40), age, s, 0, 1);
        if (quick) for (let i = 0; i < 3; i++) { const u = clamp01((age - i * 10) / 26); if (u > 0 && u < 1) out.push(MARK.ring, x, y, z + 2, arm * 1.25, arm * 1.25, 0, 0, amber, 1 - u, age, s, u, 0.09); }
        else { const m = c.time - (runs.made.get(p.id) ?? -1000); if (m >= 0 && m < 20) out.push(MARK.ring, x, y, z + 2, arm * 1.1, arm * 1.1, 0, 0, amber, 1 - m / 20, m, s, m / 20, 0.12); }
        return;
      }
      case 'overclock': {
        if (left <= 0) { // the plants are off: a last arc now and then
          const k = ((c.time / 46 + s) % 1) * 46; if (k < 10) out.push(MARK.sparks, x, y, z + g.h * 0.8, 56, 56, 0, 0, ELECTRIC, 0.8, age, s + Math.floor(c.time / 46), k / 10);
          return;
        }
        const run = clamp01(age / Math.max(1, r.until - r.from)); const on = clamp01(age / 10); const red = FACTION_LIGHT.null;
        const beat = 0.82 + 0.18 * Math.sin(c.time * (0.18 + 0.22 * run) + s * 6);
        out.push(MARK.glow, x, y, z + 1.5, g.r * (4.4 + 1.6 * run), g.r * (4.4 + 1.6 * run), 0, 0, red, (0.55 + 0.4 * run) * on * beat, age, s);
        out.push(MARK.beam, x, y, z + g.h * 0.7, g.r * 1.1, 90 + 70 * run, 0, 0, HOT, (0.34 + 0.3 * run) * on * beat, age, s, 1, 0.5);
        return;
      }
      case 'standFast': {
        const on = buffStrength(age, left, 0.9); const cyan = FACTION_LIGHT.argent; const dome = runs.book.domes.get(p.template);
        if (dome !== undefined) { // the dome takes the hard light at its foot, whatever colour its owner's shell is: one ring that stands, and one that runs out to it at the start
          const d = dome * 2;
          out.push(MARK.glow, x, y, z + 1.5, g.r * 4, g.r * 4, 0, 0, cyan, 0.5 * on, age, s);
          if (runs.bare.has(p.id)) return; // shot out: nothing stands there to mark
          out.push(MARK.ring, x, y, z + 2, d * 1.06, d * 1.06, 0, 0, cyan, 0.8 * on, age, s, 0.97, 0.035);
          if (age < 24) out.push(MARK.ring, x, y, z + 3, d * 1.06, d * 1.06, 0, 0, cyan, 1 - age / 24, age, s, clamp01(age / 14), 0.1);
          return;
        }
        const cx = Math.cos(p.yaw) * g.r; const cy = Math.sin(p.yaw) * g.r;
        out.line(MARK.link, x - cx, y - cy, z + g.h + 1, x + cx, y + cy, z + g.h + 1, 4.5, cyan, on, age, s, 0, 1);
        out.line(MARK.link, x - cx, y - cy, z + 2, x + cx, y + cy, z + 2, 6, cyan, 0.9 * on, age, s, 0, 1);
        out.push(MARK.glow, x, y, z + 1.5, g.r * 3.4, g.r * 3.4, 0, 0, cyan, 0.45 * on, age, s);
        if (age < 24) out.line(MARK.pane, x - cx, y - cy, z, x + cx, y + cy, z, g.h + 70 * clamp01(age / 6), cyan, clamp01(1 - age / 24), age, s, 1, 0); // hard light runs up the wall as it locks
        return;
      }
      case 'hack': {
        const on = clamp01(age / 3) * clamp01(left / 9); const rgb = FACTION_LIGHT[r.style]; const sign = Math.max(0, HACK_SIGNS.indexOf(r.category)); const cash = r.category === 'cash';
        const pop = 1 + 0.5 * clamp01(1 - age / 8);
        out.push(MARK.sign, x, y, z + g.h + 27, 46 * pop, 46 * pop, 0, 0, rgb, on, age, s, sign, HACK_STYLES.indexOf(r.style));
        out.push(MARK.glow, x, y, z + 1.5, g.r * 3.8, g.r * 3.8, 0, 0, rgb, 0.55 * on, age, s);
        if (age < 22) out.push(MARK.ring, x, y, z + 2, g.r * 5, g.r * 5, 0, 0, rgb, 1 - age / 22, age, s, 1 - age / 22, 0.10); // it closes in: something got in
        if (cash) out.push(MARK.beam, x, y, z + g.h + 48, 44, 330, 0, 0, rgb, 0.9 * on, age, s, 1, 2); // the money goes up a line and away
        return;
      }
      default: return;
    }
  }

  private blackout(runs: PowerRuns, r: PowerRun, c: MarkContext, out: MarkBuffer): void {
    const age = c.time - r.from; const red = FACTION_LIGHT.null;
    // the launch, on the building that did it, for whoever sees that building
    if (age < 46) for (const p of c.cur.values()) {
      if (p.owner !== r.by || p.dead || p.ghost || p.obscured === true || !runs.isLauncher(p.template)) continue;
      const k = clamp01(1 - age / 46); const { r: rad, h } = c.size(p.template);
      out.push(MARK.beam, p.x, p.y, p.z + h * 0.5, 70 * k, 640, 0, 0, red, Math.min(1, 1.4 * k), age, 0.3, 0, 1);
      out.push(MARK.glow, p.x, p.y, p.z + 2, rad * 9, rad * 9, 0, 0, red, k, age, 0.3);
      for (let i = 0; i < 2; i++) { const u = clamp01((age - i * 9) / 30); if (u > 0 && u < 1) out.push(MARK.ring, p.x, p.y, p.z + 2, 520, 520, 0, 0, red, 1 - u, age, 0.3, u, 0.07); }
    }
    const plans = runs.nights.get(r);
    if (plans === undefined || c.time >= r.until) return;
    for (const [, plan] of plans) for (const [id, at] of plan.delay) {
      const p = c.cur.get(id);
      if (p === undefined || p.dead || p.ghost || p.obscured === true) continue;
      const since = age - at; const g = c.size(p.template); const s = seedOf(id); const from = plan.feed.get(id);
      if (from === undefined) {
        // a plant: it arcs, bursts and dies; then a stray spark every few seconds for as long as the cut lasts
        if (since > -3 && since < 16) {
          const k = clamp01(1 - since / 16);
          out.push(MARK.glow, p.x, p.y, p.z + 2, g.r * 7, g.r * 7, 0, 0, ELECTRIC, k * k, since, s);
          out.push(MARK.sparks, p.x, p.y, p.z + g.h * 0.8, 150, 150, 0, 0, WHITE, 1, since, s, clamp01(since / 16));
          out.push(MARK.ring, p.x, p.y, p.z + 2, 190, 190, 0, 0, ELECTRIC, k, since, s, clamp01(since / 14), 0.12);
        } else if (since >= 16) {
          const every = 64; const k = ((c.time / every + s) % 1) * every;
          if (k < 11) out.push(MARK.sparks, p.x, p.y, p.z + g.h * 0.85, 64, 64, 0, 0, ELECTRIC, 0.85, since, s + Math.floor(c.time / every + s) * 0.37, k / 11);
        }
        continue;
      }
      // the line that fed this building burns out from the plant to it as the dark arrives
      const src = c.cur.get(from); if (src === undefined || since < -9 || since > 7) continue;
      const run = clamp01((since + 9) / 9); const fade = clamp01(1 - since / 7); const sh = c.size(src.template).h * 0.7;
      out.line(MARK.arc, src.x, src.y, src.z + sh, p.x, p.y, p.z + g.h * 0.6, 26, ELECTRIC, fade, c.time, s, run);
      if (since > -1) out.push(MARK.glow, p.x, p.y, p.z + 2, g.r * 5, g.r * 5, 0, 0, ELECTRIC, 0.8 * fade, since, s);
    }
  }

  private network(runs: PowerRuns, r: PowerRun, c: MarkContext, out: MarkBuffer): void {
    const age = c.time - r.from; const left = r.until - c.time; const cyan = FACTION_LIGHT.argent; const on = buffStrength(age, left, 0.6);
    if (on <= 0) return;
    const tick = Math.floor(c.time);
    for (const p of c.cur.values()) if (runs.touches(r, p, tick, c.world)) { const at = this.place(p, c); const w = c.size(p.template).r * 4.4; out.push(MARK.glow, at.x, at.y, at.z + 1.5, w, w, 0, 0, cyan, 0.5 * on, age, seedOf(p.id)); }
    let l = this.links.get(r.by);
    if (l === undefined) { l = { at: -1, n: 0, a: new Int32Array(LINK_MAX), b: new Int32Array(LINK_MAX) }; this.links.set(r.by, l); }
    if (l.at < 0 || tick - l.at >= LINK_EVERY || tick < l.at) { l.at = tick; this.relink(runs, r, tick, c, l, Math.max(60, Math.round(LINK_MAX * clamp01(c.density)))); }
    for (let i = 0; i < l.n; i++) {
      const p = c.cur.get(l.a[i] as number); const q = c.cur.get(l.b[i] as number);
      if (p === undefined || q === undefined || p.dead || q.dead || p.contained || q.contained) continue;
      const at = this.place(p, c); const ax = at.x, ay = at.y, az = at.z + c.size(p.template).h * 0.8;
      const bt = this.place(q, c); const s = seedOf(p.id * 31 + q.id);
      const grow = clamp01((age - 6 - 10 * s) / 8);
      out.line(MARK.link, ax, ay, az, bt.x, bt.y, bt.z + c.size(q.template).h * 0.8, 6, cyan, on * grow, c.time, s, 1, 0);
    }
  }

  /** Each unit to its two nearest neighbours, no pair twice. Only units the viewer sees are in `cur`, so a link never runs to a hidden one. */
  private relink(runs: PowerRuns, r: PowerRun, tick: number, c: MarkContext, l: { n: number; a: Int32Array; b: Int32Array }, max: number): void {
    const near = this.near; near.n = 0; l.n = 0;
    for (const p of c.cur.values()) if (near.n < near.ids.length && runs.touches(r, p, tick, c.world)) { near.ids[near.n] = p.id; near.x[near.n] = p.x; near.y[near.n] = p.y; near.n++; }
    for (let i = 0; i < near.n && l.n < max; i++) {
      const x = near.x[i] as number, y = near.y[i] as number;
      let b0 = -1, b1 = -1, d0 = LINK_REACH * LINK_REACH, d1 = d0;
      for (let j = 0; j < near.n; j++) {
        if (j === i) continue;
        const dx = (near.x[j] as number) - x, dy = (near.y[j] as number) - y; const d = dx * dx + dy * dy;
        if (d < d0) { d1 = d0; b1 = b0; d0 = d; b0 = j; } else if (d < d1) { d1 = d; b1 = j; }
      }
      for (let k = 0; k < 2; k++) {
        const j = k === 0 ? b0 : b1;
        if (j < 0 || l.n >= max) continue;
        const a = near.ids[i] as number, b = near.ids[j] as number;
        let had = false;
        for (let m = 0; m < l.n && !had; m++) had = (l.a[m] === a && l.b[m] === b) || (l.a[m] === b && l.b[m] === a);
        if (!had) { l.a[l.n] = a; l.b[l.n] = b; l.n++; }
      }
    }
  }
}

/** Where a Blackout's night is at `time`: how far its front has run, and how dark it lies (it lifts in the second after the power is back). */
export function nightFront(r: Pick<PowerRun, 'from' | 'until'>, plan: { reach: number; start: number; speed: number }, time: number): { front: number; dark: number } {
  const age = time - r.from;
  const run = clamp01((age - plan.start) * plan.speed / plan.reach);
  return { front: run * Math.min(NIGHT_MAX, plan.reach), dark: clamp01((age - plan.start) / 6) * clamp01(1 - (time - r.until) / 24) };
}
