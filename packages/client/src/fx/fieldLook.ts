// Owner: WP-A (Particles and FX). Ground fields (docs/plans/2050-projectiles.md decision 3.6): burning ground, a heat zone, a corrosive pool, a fire wall. Pure: no Babylon, so what is drawn,
// and when, is tested on numbers; `apps/game/src/render/fx/fieldRenderer.ts` draws it.
//
// A field is a helper object the ruleset gives no model (`noModel`): it lives for its lifetime and burns or poisons the ground around it. The skin's `fx/fields.json` (`gen.field-looks/0`, written
// by `tools/world/make-generic-look.ts` for the engine-generic pack) says which templates are fields, which look each has, its radius and its lifetime. A field is drawn while, and only while, its
// object is in the snapshot and not a ghost or masked: the snapshot leaves out what the viewer cannot see, so a field under the shroud is not drawn, and one whose lifetime ran out (the object
// is gone) is not drawn either. Nothing is left behind: every sprite is a function of the field and the clock (no particle outlives the field), and the ground patch goes with the object.
// A skin with no such document (the Zero Hour import) has no field looks at all.
//
// Within its life a field ignites (fire catches, a pool splashes out), holds, and in its last second dies down; it is still drawn, lower, at its last tick. A field first seen part way through its
// life (it was made out of sight) has no known age, and is drawn at full strength until it goes.
//
// FI-7 slice E (docs/plans/2050-fi7-powers.md): the helper objects of the 2050 powers are fields too, each in its faction's look. Argent's Nanite Cloud (`cloud`, a swarm that moves, over a
// ring the size of its damage; its thousands of motes are `swarmLook.ts`, only the glow of its bites is here) and Blind (`blind`, a dome of jamming light over the blinded area); Kiln's Smoke Line (`smoke`, a low wall of billowing smoke, one field per segment) and
// Deep Bore (`bore`, a hazard lane from where the charge drills in to where the line ends, a molten seam behind the charge); Fray's Contagion (`contagion`, a spore stain where it was cast;
// the soldiers it infects and the jumps between them come from its damage events). A power look may have no lifetime of its own (`lifetimeTicks` 0: the object lives as long as the
// sim keeps it). Only the engine-generic skin, which only a 2050 game uses, names these templates: the Zero Hour import has no field looks at all.
import type { LookEvent, LookPose } from '../look/contracts';
import { SWARM_SLOTS, SwarmBites } from './swarmLook';
import { PARTICLE_STRIDE } from './types';
import type { ParticleBucket } from './types';

export type FieldLookKind = 'fire' | 'heat' | 'corrosive' | 'wall' | 'cloud' | 'blind' | 'smoke' | 'contagion' | 'bore';
export const FIELD_LOOK_KINDS: readonly FieldLookKind[] = ['fire', 'heat', 'corrosive', 'wall', 'cloud', 'blind', 'smoke', 'contagion', 'bore'];
/** The looks of the 2050 powers (FI-7 slice E). */
export const POWER_LOOK_KINDS: readonly FieldLookKind[] = ['cloud', 'blind', 'smoke', 'contagion', 'bore'];
/** Looks whose object has no lifetime (the sim ends it): a contagion seed lives while an infection does, a bore trail until the charge reaches the line's end. */
const OPEN_LOOKS: readonly FieldLookKind[] = ['contagion', 'bore'];

export interface FieldLookRow {
  look: FieldLookKind; radius: number; lifetimeTicks: number;
  /** Ticks the field dies down over at the end of its life, instead of its look's own. */
  fadeTicks?: number;
  /** The field's reach is drawn as a line on the ground, which stays readable while the fill dies down. */
  edge?: boolean;
  /** contagion: how far one infected soldier passes it on (the jump arcs are drawn from an infected soldier within it, else from the seed). */
  spread?: number;
  /** bore: ticks the charge drills in at A before it moves. */
  drillTicks?: number;
}
export interface FieldSprites { flame: string; smoke: string; spark: string; glint: string; mote: string }
export interface FieldLooks {
  /** By lower-case template id. */
  readonly rows: ReadonlyMap<string, FieldLookRow>;
  /** Pack paths of the sprite textures. */
  readonly sprites: FieldSprites;
}

/** The field looks a `fx/fields.json` document says, or null when it is absent or not one. A row with a bad look, radius or lifetime is left out. */
export function parseFieldLooks(doc: unknown): FieldLooks | null {
  if (typeof doc !== 'object' || doc === null || (doc as { schema?: unknown }).schema !== 'gen.field-looks/0') return null;
  const d = doc as { sprites?: unknown; fields?: unknown };
  const sp = (typeof d.sprites === 'object' && d.sprites !== null ? d.sprites : {}) as Record<string, unknown>;
  const path = (v: unknown, dflt: string): string => (typeof v === 'string' && v.length > 0 ? v : dflt);
  const sprites: FieldSprites = {
    flame: path(sp.flame, 'textures/generic-fire.png'), smoke: path(sp.smoke, 'textures/generic-puff.png'), spark: path(sp.spark, 'textures/generic-spark.png'),
    glint: path(sp.glint, 'textures/generic-flash.png'), mote: path(sp.mote, 'textures/generic-debris.png'),
  };
  const rows = new Map<string, FieldLookRow>();
  for (const r of Array.isArray(d.fields) ? d.fields : []) {
    if (typeof r !== 'object' || r === null) continue;
    const { object, look, radius, lifetimeTicks, fadeTicks, edge, spread, drillTicks } = r as Record<string, unknown>;
    if (typeof object !== 'string' || !FIELD_LOOK_KINDS.includes(look as FieldLookKind)) continue;
    const open = OPEN_LOOKS.includes(look as FieldLookKind);
    if (typeof radius !== 'number' || !(radius > 0) || typeof lifetimeTicks !== 'number' || !(open ? lifetimeTicks >= 0 : lifetimeTicks > 0)) continue;
    const row: FieldLookRow = { look: look as FieldLookKind, radius, lifetimeTicks };
    if (typeof fadeTicks === 'number' && fadeTicks > 0) row.fadeTicks = fadeTicks;
    if (edge === true) row.edge = true;
    if (typeof spread === 'number' && spread > 0) row.spread = spread;
    if (typeof drillTicks === 'number' && drillTicks >= 0) row.drillTicks = drillTicks;
    rows.set(object.toLowerCase(), row);
  }
  return { rows, sprites };
}

/** A field drawn this frame. */
export interface LiveField {
  id: number;
  look: FieldLookKind;
  radius: number;
  lifetime: number;
  x: number; y: number;
  /** Logic tick it was made on; null when the client did not see it made (it came into sight later). */
  born: number | null;
  /** 0..1, from the id: what makes two fields of a kind differ. */
  seed: number;
  /** Height of the object (a nanite cloud flies) and its facing (a bore trail faces along its line). */
  z: number;
  yaw: number;
  /** The row's `fadeTicks` and `edge`. */
  fade?: number;
  edge?: boolean;
  /** bore: ticks the charge drills at A (0 for every other look). */
  drill: number;
  /** contagion: how far a jump reaches (0 for every other look). */
  spread: number;
  /** bore: its line, A to B, and how far along it the charge is; null for every other look. */
  line: BoreLine | null;
  /** The player whose field it is. */
  owner: number;
  /** cloud: its speed, world units a tick, and what it is feeding on; 0, 0 and null for every other look. */
  vx: number; vy: number;
  bites: SwarmBites | null;
}

/** A Deep Bore's line. `known`: B came with the launch (`specialPowerFired.to`); otherwise the line runs from where the trail was first seen to where it is, and nothing ahead is drawn. */
export interface BoreLine { ax: number; ay: number; bx: number; by: number; ux: number; uy: number; len: number; head: number; known: boolean }

/** A soldier the contagion has: since when, its last hit, where it stands. */
export interface Infection { since: number; last: number; x: number; y: number; z: number }
/** A jump of the contagion from one soldier (or the seed) to the next, drawn as a streak of spores. */
export interface ContagionArc { fx: number; fy: number; fz: number; to: number; tx: number; ty: number; tz: number; tick: number }
/** A building the bore brought down: a plume of dust and earth where it stood. */
export interface BoreBurst { x: number; y: number; z: number; tick: number }

/** An infection is over this many ticks after its last hit (the contagion hits every second while it lasts). */
export const INFECT_HOLD = 45;
/** Ticks a jump streak takes to land. */
export const ARC_TICKS = 12;
/** Ticks a collapse plume lasts. */
export const BURST_TICKS = 75;
const MAX_INFECTED = 48;
const MAX_ARCS = 32;
const MAX_BURSTS = 16;
const MAX_LAUNCHES = 8;
/** A launch is matched to a trail whose head lies within this distance of its line. */
const LINE_SNAP = 16;

const seedOf = (id: number): number => { let h = Math.imul(id ^ 0x5bd1e995, 0x27d4eb2d); h ^= h >>> 15; h = Math.imul(h, 0x165667b1); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };

interface Launch { ax: number; ay: number; bx: number; by: number; tick: number }
export interface FieldSyncOptions {
  /** The snapshot before `cur` and where the frame falls between them (0..1): a moving field (the nanite cloud, a bore's charge) is drawn between its two places. */
  prev?: ReadonlyMap<number, LookPose>;
  alpha?: number;
  /** The kinds of a template (`LookSnapshot.kindsOf`): how big a thing a cloud is biting is drawn. */
  kindsOf?: (template: string) => readonly string[];
}
const NO_KINDS = (): readonly string[] => [];

/** Which fields are drawn, frame by frame. */
export class FieldTracker {
  private readonly births = new Map<number, number>();
  private readonly live: LiveField[] = [];
  /** Where each bore trail was first seen (A, when it was seen made). */
  private readonly origins = new Map<number, { x: number; y: number }>();
  /** Line launches lately seen (`specialPowerFired` with `pos` and `to`): the Deep Bore's A and B. */
  private readonly launches: Launch[] = [];
  /** Contagion seeds known, by id, and where they lie. */
  private readonly seeds = new Map<number, { x: number; y: number; z: number }>();
  /** Soldiers the contagion has, by id. */
  readonly infected = new Map<number, Infection>();
  readonly arcs: ContagionArc[] = [];
  readonly bursts: BoreBurst[] = [];
  private readonly burstAt = new Map<number, number>();
  /** What each nanite cloud is feeding on, by the cloud's id. */
  private readonly bites = new Map<number, SwarmBites>();
  /** The latest tick the tracker has seen an event of. */
  private now = 0;
  constructor(readonly looks: FieldLooks) {}

  /** One frame: the births and ends in its events, then every field of the current snapshot that is drawn. */
  sync(cur: ReadonlyMap<number, LookPose>, events: readonly LookEvent[], opts: FieldSyncOptions = {}): readonly LiveField[] {
    for (const p of cur.values()) {
      const row = this.looks.rows.get(p.template.toLowerCase());
      if (row !== undefined && row.look === 'contagion') this.seeds.set(p.id, { x: p.x, y: p.y, z: p.z });
    }
    for (const e of events) {
      this.now = Math.max(this.now, e.tick);
      if (e.type === 'objectCreated') {
        const row = this.looks.rows.get(e.template.toLowerCase());
        if (row !== undefined) this.births.set(e.id, e.tick);
      } else if (e.type === 'objectDestroyed') {
        this.births.delete(e.id);
        this.origins.delete(e.id);
      } else if (e.type === 'specialPowerFired' && e.pos !== undefined && e.to !== undefined) {
        this.launches.push({ ax: e.pos.x, ay: e.pos.y, bx: e.to.x, by: e.to.y, tick: e.tick });
        if (this.launches.length > MAX_LAUNCHES) this.launches.shift();
      } else if (e.type === 'damaged') this.hit(e, cur, opts.kindsOf ?? NO_KINDS);
    }
    const prev = opts.prev;
    const alpha = Math.min(1, Math.max(0, opts.alpha ?? 1));
    this.live.length = 0;
    for (const p of cur.values()) {
      const row = this.looks.rows.get(p.template.toLowerCase());
      if (row === undefined || p.ghost || p.masked || p.contained) continue;
      const q = prev?.get(p.id);
      const x = q === undefined ? p.x : q.x + (p.x - q.x) * alpha;
      const y = q === undefined ? p.y : q.y + (p.y - q.y) * alpha;
      const z = q === undefined ? p.z : q.z + (p.z - q.z) * alpha;
      const bites = row.look === 'cloud' ? this.bitesOf(p.id) : null;
      this.live.push({
        id: p.id, look: row.look, radius: row.radius, lifetime: row.lifetimeTicks, fade: row.fadeTicks, edge: row.edge, x, y, born: this.births.get(p.id) ?? null, seed: seedOf(p.id), z, yaw: p.yaw,
        drill: row.drillTicks ?? 0, spread: row.spread ?? 0, line: row.look === 'bore' ? this.lineOf(p.id, x, y, p.yaw) : null,
        owner: p.owner, vx: bites === null || q === undefined ? 0 : p.x - q.x, vy: bites === null || q === undefined ? 0 : p.y - q.y, bites,
      });
    }
    // infections end with their soldier, or a while after the last hit; streaks and plumes once drawn out
    for (const [id, inf] of this.infected) {
      const p = cur.get(id);
      if (p === undefined || p.dead || this.now - inf.last > INFECT_HOLD) { this.infected.delete(id); continue; }
      const q = prev?.get(id);
      inf.x = q === undefined ? p.x : q.x + (p.x - q.x) * alpha;
      inf.y = q === undefined ? p.y : q.y + (p.y - q.y) * alpha;
      inf.z = p.z;
    }
    while (this.arcs.length > 0 && this.now - (this.arcs[0] as ContagionArc).tick > ARC_TICKS * 2) this.arcs.shift();
    while (this.bursts.length > 0 && this.now - (this.bursts[0] as BoreBurst).tick > BURST_TICKS) this.bursts.shift();
    // births of fields that left sight for good are not kept forever
    if (this.births.size > 1024) for (const id of [...this.births.keys()]) if (!cur.has(id)) this.births.delete(id);
    if (this.seeds.size > 64) for (const id of [...this.seeds.keys()]) if (!cur.has(id)) this.seeds.delete(id);
    if (this.origins.size > 64) for (const id of [...this.origins.keys()]) if (!cur.has(id)) this.origins.delete(id);
    if (this.burstAt.size > 256) this.burstAt.clear();
    for (const id of this.bites.keys()) if (!cur.has(id)) this.bites.delete(id);
    return this.live;
  }

  private bitesOf(cloud: number): SwarmBites {
    let b = this.bites.get(cloud);
    if (b === undefined) { b = new SwarmBites(); this.bites.set(cloud, b); }
    return b;
  }

  /** A hit the viewer saw: a nanite cloud's, a contagion seed's (a soldier infected, or hit again), or a building's collapse over a bore's line. */
  private hit(e: Extract<LookEvent, { type: 'damaged' }>, cur: ReadonlyMap<number, LookPose>, kindsOf: (template: string) => readonly string[]): void {
    const v = cur.get(e.victim);
    if (v === undefined) return;
    if (e.source !== null && this.rowOf(cur.get(e.source)?.template)?.look === 'cloud') { this.bitesOf(e.source).hit(v, e.tick, kindsOf(v.template)); return; }
    const seed = e.source === null ? undefined : this.seeds.get(e.source);
    if (seed !== undefined) {
      const inf = this.infected.get(e.victim);
      if (inf !== undefined && e.tick - inf.last <= INFECT_HOLD) { inf.last = e.tick; return; }
      // a new infection: it jumped from the nearest soldier infected before it, within a jump's reach, or else it came from the seed
      const reach = (this.rowOf(cur.get(e.source as number)?.template)?.spread ?? 60) * 1.35;
      let from: { x: number; y: number; z: number } = seed;
      let best = reach * reach;
      for (const [id, o] of this.infected) {
        if (id === e.victim || o.since >= e.tick) continue;
        const d2 = (o.x - v.x) ** 2 + (o.y - v.y) ** 2;
        if (d2 < best) { best = d2; from = o; }
      }
      this.arcs.push({ fx: from.x, fy: from.y, fz: from.z, to: e.victim, tx: v.x, ty: v.y, tz: v.z, tick: e.tick });
      if (this.arcs.length > MAX_ARCS) this.arcs.shift();
      if (this.infected.size < MAX_INFECTED) this.infected.set(e.victim, { since: e.tick, last: e.tick, x: v.x, y: v.y, z: v.z });
      return;
    }
    // the bore's collapse is one unresistable hit on a building near the charge: a plume where it stood, once per building
    if (e.damageType !== 'unresistable') return;
    let near = false;
    for (const p of cur.values()) {
      const row = this.looks.rows.get(p.template.toLowerCase());
      if (row === undefined || row.look !== 'bore') continue;
      if ((p.x - v.x) ** 2 + (p.y - v.y) ** 2 <= (row.radius + 110) ** 2) { near = true; break; }
    }
    if (!near || e.tick - (this.burstAt.get(e.victim) ?? -1e9) < 90) return;
    this.burstAt.set(e.victim, e.tick);
    this.bursts.push({ x: v.x, y: v.y, z: v.z, tick: e.tick });
    if (this.bursts.length > MAX_BURSTS) this.bursts.shift();
  }

  private rowOf(template: string | undefined): FieldLookRow | undefined { return template === undefined ? undefined : this.looks.rows.get(template.toLowerCase()); }

  /** A bore trail's line: its launch's A and B when one was seen whose line the trail is on, else from where it was first seen to where it is. */
  private lineOf(id: number, x: number, y: number, yaw: number): BoreLine {
    if (!this.origins.has(id)) this.origins.set(id, { x, y });
    for (let i = this.launches.length - 1; i >= 0; i--) {
      const l = this.launches[i] as Launch;
      const dx = l.bx - l.ax; const dy = l.by - l.ay;
      const len = Math.hypot(dx, dy);
      if (!(len > 0)) continue;
      const ux = dx / len; const uy = dy / len;
      const s = (x - l.ax) * ux + (y - l.ay) * uy;
      const off = Math.abs((x - l.ax) * -uy + (y - l.ay) * ux);
      if (off <= LINE_SNAP && s >= -LINE_SNAP && s <= len + LINE_SNAP) return { ax: l.ax, ay: l.ay, bx: l.bx, by: l.by, ux, uy, len, head: Math.min(len, Math.max(0, s)), known: true };
    }
    const o = this.origins.get(id) as { x: number; y: number };
    const len = Math.hypot(x - o.x, y - o.y);
    const ux = len > 1e-3 ? (x - o.x) / len : Math.cos(yaw);
    const uy = len > 1e-3 ? (y - o.y) / len : Math.sin(yaw);
    return { ax: o.x, ay: o.y, bx: x, by: y, ux, uy, len, head: len, known: false };
  }

  clear(): void {
    this.births.clear(); this.live.length = 0; this.origins.clear(); this.launches.length = 0; this.seeds.clear(); this.infected.clear(); this.arcs.length = 0; this.bursts.length = 0; this.burstAt.clear(); this.bites.clear();
    this.now = 0;
  }
}

// ---- the envelope: how strong a field is through its life ------------------------------------------------------------------------------------------------------

const smooth = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Ticks a field takes to catch (fire), warm up (heat) or splash out (a pool); a power's to spread to its full reach (the cloud's ring, the dome, the smoke billowing out, the cast ring). */
export const IGNITE_TICKS: Readonly<Record<FieldLookKind, number>> = { fire: 6, wall: 6, heat: 12, corrosive: 14, cloud: 24, blind: 9, smoke: 30, contagion: 20, bore: 10 };
/** At most this many ticks at the end of its life a field dies down over (a quarter of a short field's life). */
export const DIE_TICKS = 30;
/** The looks that die down slower: a smoke line thins over its last two seconds, a cloud over a second and a half. */
const DIE_OF: Partial<Record<FieldLookKind, number>> = { smoke: 60, cloud: 45 };
const easeOut = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
/** How strong a field still is at its last tick: it is drawn to the end, then goes with its object. */
export const LAST_STRENGTH = 0.15;

export interface FieldEnvelope {
  /** 0..1: how hot the fire, how bright the glow, how thick the pool. */
  strength: number;
  /** 0..1: how far out from its centre the field reaches, as a share of its radius (a pool spreads as it splashes). */
  spread: number;
}

/** The envelope `age` ticks into a life of `lifetime` ticks (age null: not known, full strength). */
export function fieldEnvelope(look: FieldLookKind, age: number | null, lifetime: number, fade?: number): FieldEnvelope {
  if (age === null) return { strength: 1, spread: 1 };
  const rise = smooth(age / IGNITE_TICKS[look]);
  const open = lifetime <= 0;
  const die = Math.max(1, fade ?? Math.min(DIE_OF[look] ?? DIE_TICKS, lifetime * 0.25));
  const fall = open ? 1 : smooth((lifetime - age) / die);
  const end = lerp(LAST_STRENGTH, 1, fall);
  const out = easeOut(age / IGNITE_TICKS[look]);
  switch (look) {
    case 'cloud': return { strength: rise * end, spread: lerp(0.35, 1, out) };
    case 'blind': return { strength: rise * end, spread: lerp(0.7, 1, out) };
    case 'smoke': return { strength: lerp(0.25, 1, rise) * end, spread: lerp(0.45, 1, out) };
    case 'contagion': return { strength: lerp(0.4, 1, rise), spread: out };
    case 'bore': return { strength: rise, spread: 1 };
    case 'fire':
    case 'wall': return { strength: lerp(0.3, 1, rise) * end, spread: lerp(0.7, 1, rise) };
    case 'heat': return { strength: lerp(0.15, 1, rise) * end, spread: lerp(0.6, 1, rise) };
    case 'corrosive': {
      const out = 1 - Math.pow(1 - Math.min(1, Math.max(0, age / IGNITE_TICKS.corrosive)), 3);
      return { strength: lerp(0.5, 1, rise) * end, spread: lerp(0.3, 1, out) * lerp(0.85, 1, fall) };
    }
  }
}

// ---- the sprites: flames, embers, smoke, haze and vapour -------------------------------------------------------------------------------------------------------
// Each sprite runs a loop of its own period: it is born at a point of the field picked for that turn of the loop, rises, grows and fades, and is born again elsewhere. Its state is a function of
// the clock alone, so a field shows the same at any frame rate, and the moment the field is not drawn its sprites are not either.

const hash = (a: number, b: number, c: number): number => {
  let h = Math.imul((a * 4096) | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

type Rgb = readonly [number, number, number];
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
/** The colour of a flame tongue `u` through its life: white-yellow, orange, then a dark red as it burns out at the top. */
export function flameTongueColor(u: number): Rgb {
  return u < 0.3 ? mixRgb([1, 0.9, 0.62], [1, 0.56, 0.17], u / 0.3) : mixRgb([1, 0.56, 0.17], [0.62, 0.15, 0.04], Math.min(1, (u - 0.3) / 0.7));
}

/**
 * The sprite layers: additive flames, additive embers, additive heat haze, alpha-blended smoke and vapour; for the powers, additive glints (a nanite cloud's bites, the dome's strobes,
 * spores) and alpha-blended motes (earth thrown up by the bore).
 */
export type FieldSpriteLayer = 'flame' | 'spark' | 'haze' | 'smoke' | 'glint' | 'mote';
export const FIELD_SPRITE_LAYERS: readonly FieldSpriteLayer[] = ['mote', 'smoke', 'flame', 'spark', 'haze', 'glint'];

export interface FieldSink { push(layer: FieldSpriteLayer, x: number, y: number, z: number, size: number, angle: number, r: number, g: number, b: number, a: number): void }
type Sink = FieldSink;

/** How many of each sprite a field of a look and radius has (the munition looks; a power's counts are in its own drawing, scaled by the quality's density). */
export function spriteCounts(look: FieldLookKind, radius: number): Record<FieldSpriteLayer, number> {
  const area = radius * radius;
  const clampN = (v: number, lo: number, hi: number): number => Math.round(Math.min(hi, Math.max(lo, v)));
  const none = { flame: 0, spark: 0, haze: 0, smoke: 0, glint: 0, mote: 0 };
  switch (look) {
    case 'fire': { const t = clampN(area / 42, 6, 24); return { ...none, flame: t, spark: clampN(t * 0.6, 3, 14), smoke: clampN(t / 4, 2, 6) }; }
    case 'wall': { const t = clampN(area / 26, 10, 28); return { ...none, flame: t, spark: clampN(t * 0.6, 4, 16), smoke: clampN(t / 4, 3, 7) }; }
    case 'heat': { const t = clampN(area / 110, 6, 20); return { ...none, spark: clampN(t * 0.5, 3, 10), haze: t }; }
    case 'corrosive': return { ...none, smoke: clampN(area / 80, 3, 24) };
    default: return none;
  }
}

/** One turn of a sprite's loop at `time`: its turn number and how far through it is (0..1). */
function loop(time: number, period: number, phase: number): { turn: number; u: number } {
  const c = time / period + phase;
  const turn = Math.floor(c);
  return { turn, u: c - turn };
}

/** A point of the field for sprite `i` on turn `turn`, within `reach` of its radius (spread applied), uniform over the disc. */
function spot(f: LiveField, i: number, turn: number, salt: number, reach: number): [number, number, number] {
  const ang = 2 * Math.PI * hash(f.seed, i * 131 + salt, turn * 7 + 1);
  const rr = reach * Math.sqrt(hash(f.seed, i * 131 + salt, turn * 7 + 2));
  return [f.x + Math.cos(ang) * rr, f.y + Math.sin(ang) * rr, rr];
}

/** The sprites of one field at `time` (ticks, with the frame's fraction), standing on the ground `ground` gives. `density` (0..1, the quality's particle share) thins a power's sprites. */
export function fieldSprites(f: LiveField, time: number, ground: (x: number, y: number) => number, sink: Sink, density = 1): void {
  if (POWER_LOOK_KINDS.includes(f.look)) { powerSprites(f, time, ground, sink, density); return; }
  const env = fieldEnvelope(f.look, f.born === null ? null : time - f.born, f.lifetime);
  const s = env.strength;
  const R = f.radius;
  const reach = R * env.spread;
  const n = spriteCounts(f.look, R);
  const wall = f.look === 'wall';
  // flames: tongues that lick up, brighter and bigger at the middle of the field
  if (n.flame > 0) {
    const H = wall ? 20 + R * 0.35 : 9 + R * 0.22;
    const size0 = wall ? 10 + R * 0.25 : 6.5 + R * 0.2;
    for (let i = 0; i < n.flame; i++) {
      const { turn, u } = loop(time, 14 + 10 * hash(f.seed, i, 101), hash(f.seed, i, 102));
      const [x, y, rr] = spot(f, i, turn, 1, reach * (wall ? 0.75 : 0.82));
      const edge = 1 - 0.45 * (rr / Math.max(1, R));
      const up = u * H * (0.6 + 0.4 * hash(f.seed, i, turn * 7 + 3)) * (0.55 + 0.45 * s);
      const size = size0 * (0.7 + 0.6 * hash(f.seed, i, turn * 7 + 4)) * (0.45 + 0.75 * Math.sin(Math.PI * Math.min(1, u * 1.15))) * (0.5 + 0.5 * s) * edge;
      const a = Math.pow(Math.sin(Math.PI * u), 0.8) * s * 0.85;
      const c = flameTongueColor(u);
      sink.push('flame', x, y, ground(x, y) + 1.5 + size * 0.35 + up, size, (hash(f.seed, i, turn * 7 + 5) - 0.5) * 0.6, c[0] * a, c[1] * a, c[2] * a, 1);
    }
  }
  // embers: sparks that rise fast and drift (fire, wall, the heat zone's few)
  if (n.spark > 0) {
    const H = wall ? 46 : f.look === 'heat' ? 22 : 30;
    for (let i = 0; i < n.spark; i++) {
      const { turn, u } = loop(time, 22 + 18 * hash(f.seed, i, 201), hash(f.seed, i, 202));
      const [x0, y0] = spot(f, i, turn, 2, reach * 0.7);
      const drift = (hash(f.seed, i, turn * 7 + 3) - 0.5) * 10 * u;
      const x = x0 + drift; const y = y0 + drift * 0.6;
      const a = Math.pow(1 - u, 1.5) * s * (f.look === 'heat' ? 0.6 : 1);
      sink.push('spark', x, y, ground(x0, y0) + 2 + u * H * (0.6 + 0.4 * hash(f.seed, i, turn * 7 + 4)), 0.9 + 0.7 * hash(f.seed, i, turn * 7 + 5), 0, 1 * a, 0.62 * a, 0.24 * a, 1);
    }
  }
  // heat haze: dim warm wisps that rise and sway over superheated ground
  if (n.haze > 0) {
    for (let i = 0; i < n.haze; i++) {
      const { turn, u } = loop(time, 40 + 20 * hash(f.seed, i, 301), hash(f.seed, i, 302));
      const [x0, y0] = spot(f, i, turn, 3, reach * 0.85);
      const sway = Math.sin(time * 0.15 + i * 1.7) * 2.5 * u;
      const x = x0 + sway; const y = y0;
      const a = Math.sin(Math.PI * u) * 0.24 * s;
      const size = (10 + R * 0.15) * (0.7 + 0.6 * u);
      sink.push('haze', x, y, ground(x0, y0) + 3 + u * 24, size, time * 0.01 + i, 0.6 * a, 0.22 * a, 0.06 * a, 1);
    }
  }
  // smoke over a fire, a low acid vapour over a pool
  if (n.smoke > 0) {
    const pool = f.look === 'corrosive';
    for (let i = 0; i < n.smoke; i++) {
      const { turn, u } = loop(time, (pool ? 60 : 50) + (pool ? 40 : 30) * hash(f.seed, i, 401), hash(f.seed, i, 402));
      const [x0, y0] = spot(f, i, turn, 4, reach * (pool ? 0.85 : 0.6));
      if (pool) {
        const x = x0 + u * 4; const y = y0 + u * 2;
        const a = Math.pow(Math.sin(Math.PI * u), 1.3) * 0.3 * s;
        const c = mixRgb([0.62, 0.78, 0.3], [0.78, 0.86, 0.55], u);
        sink.push('smoke', x, y, ground(x0, y0) + 1 + u * 10, (7 + R * 0.12) * (0.6 + u), hash(f.seed, i, turn) * 6.28, c[0], c[1], c[2], a);
      } else {
        const H = wall ? 22 + R * 0.3 : 10 + R * 0.14;
        const x = x0 + u * 9; const y = y0 + u * 5;
        const a = Math.pow(Math.sin(Math.PI * u), 1.2) * 0.38 * s;
        const g = lerp(0.14, 0.3, u);
        sink.push('smoke', x, y, ground(x0, y0) + H * 0.8 + u * (H * 2.2 + 18), (8 + R * 0.25) * (0.6 + 1.2 * u), hash(f.seed, i, turn) * 6.28, g, g * 0.96, g * 0.92, a);
      }
    }
  }
}

/** Every field's sprites at `time`, as particle buckets (sim space, `PARTICLE_STRIDE` floats each) in the layer order, one per layer that has any. Additive colours are already scaled by alpha. */
export function fieldSpriteBuckets(
  fields: readonly LiveField[], time: number, ground: (x: number, y: number) => number, sprites: FieldSprites, reuse?: Map<FieldSpriteLayer, ParticleBucket>,
  opts: { density?: number; extra?: (sink: FieldSink) => void } = {},
): ParticleBucket[] {
  const buckets = reuse ?? new Map<FieldSpriteLayer, ParticleBucket>();
  // the haze is additive, so its sprite must fade out in colour, not only in alpha: the flame's soft teardrop, dim and warm (the puff is white to its corners and drew squares)
  const texture: Record<FieldSpriteLayer, string> = { flame: sprites.flame, spark: sprites.spark, haze: sprites.flame, smoke: sprites.smoke, glint: sprites.glint, mote: sprites.mote };
  for (const layer of FIELD_SPRITE_LAYERS) {
    let b = buckets.get(layer);
    if (b === undefined) { b = { texture: texture[layer], blend: layer === 'smoke' || layer === 'mote' ? 'alpha' : 'additive', kind: 'particle', groundAligned: false, count: 0, data: new Float32Array(64 * PARTICLE_STRIDE) }; buckets.set(layer, b); }
    b.texture = texture[layer];
    b.count = 0;
  }
  const sink: Sink = {
    push(layer, x, y, z, size, angle, r, g, bl, a) {
      const b = buckets.get(layer) as ParticleBucket;
      if ((b.count + 1) * PARTICLE_STRIDE > b.data.length) { const d = new Float32Array(b.data.length * 2); d.set(b.data); b.data = d; }
      const o = b.count * PARTICLE_STRIDE;
      b.data[o] = x; b.data[o + 1] = y; b.data[o + 2] = z; b.data[o + 3] = size; b.data[o + 4] = angle;
      b.data[o + 5] = r; b.data[o + 6] = g; b.data[o + 7] = bl; b.data[o + 8] = a;
      b.count++;
    },
  };
  const density = Math.min(1, Math.max(0.2, opts.density ?? 1));
  for (const f of fields) fieldSprites(f, time, ground, sink, density);
  opts.extra?.(sink);
  return FIELD_SPRITE_LAYERS.map((l) => buckets.get(l) as ParticleBucket).filter((b) => b.count > 0);
}

// ---- the powers' sprites (FI-7 slice E) -----------------------------------------------------------------------------------------------------------------------------

/** The Blind dome's height as a share of its radius: low and wide, so it reads as an area on the ground, not a ball. */
export const DOME_HEIGHT = 0.42;
/** Metal being cut: where a nanite cloud bites. */
const EMBER: Rgb = [1, 0.6, 0.24];
/** Faction colour (theme2050): Kiln amber. */
const AMBER: Rgb = [0.95, 0.77, 0.26];

function powerSprites(f: LiveField, time: number, ground: (x: number, y: number) => number, sink: Sink, density: number): void {
  const age = f.born === null ? null : time - f.born;
  const env = fieldEnvelope(f.look, age, f.lifetime, f.fade);
  switch (f.look) {
    case 'cloud': cloudSprites(f, time, age, ground, sink, env); return;
    case 'blind': blindSprites(f, time, age, ground, sink, env, density); return;
    case 'smoke': smokeSprites(f, time, ground, sink, env, density); return;
    case 'contagion': return; // drawn whole by strikeLook.ts
    case 'bore': boreSprites(f, time, age, ground, sink, density); return;
    default:
  }
}

/**
 * The Nanite Cloud, all but its motes (swarmLook.ts): the flash where the swarm comes down, and a hot flicker on each thing it is biting. The motes are drawn on the GPU; these are the few
 * soft lights among them, one a target. There is no solid sprite and no smoke in the look: the swarm's body is the crowding of its motes.
 */
function cloudSprites(f: LiveField, time: number, age: number | null, ground: (x: number, y: number) => number, sink: Sink, env: FieldEnvelope): void {
  if (age !== null && age >= 6 && age < 26) {
    const k = (age - 6) / 20;
    const a = (1 - k) * (1 - k) * smooth((age - 6) / 2);
    sink.push('glint', f.x, f.y, ground(f.x, f.y) + 16, f.radius * (0.5 + 0.7 * easeOut(k)), 0, 0.85 * a, 0.95 * a, a, 1);
  }
  if (f.bites === null) return;
  const { at, size } = f.bites;
  for (let i = 0; i < SWARM_SLOTS; i++) {
    const s = (at[i * 4 + 3] as number) * env.strength;
    if (s <= 0) continue;
    const x = f.x + (at[i * 4] as number) * f.radius; const y = f.y + (at[i * 4 + 1] as number) * f.radius; const z = at[i * 4 + 2] as number;
    const r = (size[i * 4] as number) * f.radius; const h = size[i * 4 + 1] as number;
    // the bite wanders over the face of the target and never burns steadily
    const wander = time * 0.11 + i * 2.4;
    const flick = 0.55 + 0.45 * Math.sin(time * (0.9 + 0.13 * (i % 5)) + i * 1.7) * Math.sin(time * 0.37 + i);
    sink.push('glint', x + Math.cos(wander) * r * 0.45, y + Math.sin(wander * 1.3) * r * 0.45, z + h * (0.45 + 0.3 * Math.sin(wander * 0.7)), 10 + r * 0.9, 0, EMBER[0] * flick * s, EMBER[1] * flick * s, EMBER[2] * flick * s, 1);
  }
}

/** Blind: strobes that flash on the dome and go, and the white flash of the cast filling it. */
function blindSprites(f: LiveField, time: number, age: number | null, ground: (x: number, y: number) => number, sink: Sink, env: FieldEnvelope, density: number): void {
  const R = f.radius * env.spread;
  const H = f.radius * DOME_HEIGHT * env.spread;
  const g0 = ground(f.x, f.y);
  const n = Math.max(6, Math.round(20 * density));
  for (let i = 0; i < n; i++) {
    const { turn, u } = loop(time, 36 + 30 * hash(f.seed, i, 701), hash(f.seed, i, 702));
    if (u > 0.2) continue;
    const az = 2 * Math.PI * hash(f.seed, i, turn * 7 + 1);
    const el = 0.12 + 0.8 * hash(f.seed, i, turn * 7 + 2);
    const rr = R * Math.cos((el * Math.PI) / 2);
    const a = Math.sin((Math.PI * u) / 0.2) * env.strength;
    sink.push('glint', f.x + Math.cos(az) * rr, f.y + Math.sin(az) * rr, g0 + H * Math.sin((el * Math.PI) / 2), 16 + 12 * hash(f.seed, i, turn * 7 + 3), 0, 0.85 * a, 0.95 * a, a, 1);
  }
  if (age !== null && age < 14) {
    const a = 1 - age / 14;
    sink.push('glint', f.x, f.y, g0 + H * 0.4, f.radius * 1.1, 0, 0.9 * a, 0.97 * a, a, 1);
  }
}

/** Smoke Line: a low wall of thick, warm grey smoke that churns in three tiers, embers glowing at its foot (Kiln: industrial heat). */
function smokeSprites(f: LiveField, time: number, ground: (x: number, y: number) => number, sink: Sink, env: FieldEnvelope, density: number): void {
  const s = env.strength;
  const R = f.radius;
  const n = Math.max(8, Math.round(16 * density));
  const base = [2, 18, 40] as const;
  const size = [1.5, 1.55, 1.35] as const;
  const thick = [0.95, 0.85, 0.6] as const;
  for (let i = 0; i < n; i++) {
    const tier = i % 3;
    const { turn, u } = loop(time, 120 + 70 * hash(f.seed, i, 601), hash(f.seed, i, 602));
    const [x0, y0] = spot(f, i, turn, 6, R * 0.75 * env.spread);
    const x = x0 + u * 7; const y = y0 + u * 4;
    // thick for most of its turn, so the wall never thins where one puff is born and another goes
    const a = smooth(u / 0.18) * (1 - smooth((u - 0.7) / 0.3)) * (thick[tier] ?? 0.6) * s;
    const g = lerp(0.3, 0.56, tier / 2 + u * 0.2);
    sink.push('smoke', x, y, ground(x0, y0) + (base[tier] ?? 0) + u * 18, R * (size[tier] ?? 1) * (0.8 + 0.45 * u) * lerp(0.6, 1, env.spread), hash(f.seed, i, turn) * 6.28, g * 1.05, g, g * 0.86, a);
  }
  for (let i = 0; i < 4; i++) {
    const { turn, u } = loop(time, 26 + 14 * hash(f.seed, i, 611), hash(f.seed, i, 612));
    const [x, y] = spot(f, i, turn, 7, R * 0.7);
    const a = Math.pow(1 - u, 1.4) * s;
    sink.push('spark', x, y, ground(x, y) + 1.5 + u * 14, 3.6, 0, a, 0.58 * a, 0.18 * a, 1);
  }
}

/** Deep Bore: the charge drilling in at A (a molten crater, sparks, dust), then the head running underground (earth heaving, clods thrown up, sparks off the cutter), embers along the fresh seam. */
/**
 * The arrows down a bore's lane: one every `every` units, running toward B at `speed` lanes' spacings a tick. `trail` is how far each arm falls behind the tip per unit out from the middle of the
 * lane: above 0 the tip leads and the arrow points at B, below 0 it points back at A. The shader (fieldRenderer.ts) is written from these.
 */
export const BORE_CHEVRON = { every: 36, speed: 0.04, trail: 0.55 } as const;
/** How far through an arrow's spacing a point is: the arrow is where this is near 0. `along` from A, `across` from the middle of the lane, in world units. */
export const boreChevronPhase = (along: number, across: number, time: number): number => { const p = (along + BORE_CHEVRON.trail * Math.abs(across)) / BORE_CHEVRON.every - time * BORE_CHEVRON.speed; return p - Math.floor(p); };

function boreSprites(f: LiveField, time: number, age: number | null, ground: (x: number, y: number) => number, sink: Sink, density: number): void {
  const L = f.line;
  if (L === null) return;
  const drilling = age !== null && age < f.drill;
  const hx = L.ax + L.ux * L.head; const hy = L.ay + L.uy * L.head;
  const px = -L.uy; const py = L.ux;
  if (drilling) {
    const k = (age as number) / Math.max(1, f.drill);
    for (let i = 0; i < 9; i++) {
      const { turn, u } = loop(time, 12 + 8 * hash(f.seed, i, 901), hash(f.seed, i, 902));
      const ang = 2 * Math.PI * hash(f.seed, i, turn * 7 + 1); const rr = 9 * Math.sqrt(hash(f.seed, i, turn * 7 + 2));
      const x = L.ax + Math.cos(ang) * rr; const y = L.ay + Math.sin(ang) * rr;
      const a = Math.pow(Math.sin(Math.PI * u), 0.8) * (0.45 + 0.55 * k);
      const c = flameTongueColor(u);
      sink.push('flame', x, y, ground(x, y) + 3 + u * (8 + 12 * k), 8 + 5 * hash(f.seed, i, turn * 7 + 3), 0, c[0] * a, c[1] * a, c[2] * a, 1);
    }
    for (let i = 0; i < 12; i++) {
      const { turn, u } = loop(time, 16 + 10 * hash(f.seed, i, 911), hash(f.seed, i, 912));
      const ang = 2 * Math.PI * hash(f.seed, i, turn * 7 + 1);
      const out = u * (10 + 18 * hash(f.seed, i, turn * 7 + 2));
      const x = L.ax + Math.cos(ang) * out; const y = L.ay + Math.sin(ang) * out;
      const a = Math.pow(1 - u, 1.3) * (0.5 + 0.5 * k);
      sink.push('spark', x, y, ground(L.ax, L.ay) + 2 + 34 * u * (1 - u) * 2, 1.6, 0, a, 0.66 * a, 0.25 * a, 1);
    }
  } else if (L.head < L.len || !L.known) {
    const motes = Math.max(5, Math.round(26 * density)); // the earth it throws up as it goes: the head of a superweapon has to be found at a glance, zoomed out
    for (let i = 0; i < motes; i++) {
      const { turn, u } = loop(time, 18 + 8 * hash(f.seed, i, 921), hash(f.seed, i, 922));
      const side = (hash(f.seed, i, turn * 7 + 1) - 0.5) * 2;
      const back = hash(f.seed, i, turn * 7 + 2) * 10;
      const x = hx - L.ux * back + px * side * (6 + 34 * u); const y = hy - L.uy * back + py * side * (6 + 34 * u);
      const a = u < 0.85 ? 1 : (1 - u) / 0.15;
      sink.push('mote', x, y, ground(x, y) + 1 + 150 * u * (1 - u) * (0.5 + 0.9 * hash(f.seed, i, turn * 7 + 3)), 4.5 + 4.5 * hash(f.seed, i, turn * 7 + 4), u * 6, 0.62, 0.5, 0.38, a);
    }
    for (let i = 0; i < 6; i++) {
      const { turn, u } = loop(time, 40 + 20 * hash(f.seed, i, 931), hash(f.seed, i, 932));
      const back = 2 + u * 40;
      const side = (hash(f.seed, i, turn * 7 + 1) - 0.5) * 16;
      const x = hx - L.ux * back + px * side; const y = hy - L.uy * back + py * side;
      const a = Math.sin(Math.PI * u) * 0.55;
      sink.push('smoke', x, y, ground(x, y) + 8 + u * 34, 26 + 36 * u, hash(f.seed, i, turn) * 6.28, 0.5, 0.42, 0.33, a);
    }
    for (let i = 0; i < 6; i++) {
      const { turn, u } = loop(time, 14 + 8 * hash(f.seed, i, 941), hash(f.seed, i, 942));
      const side = (hash(f.seed, i, turn * 7 + 1) - 0.5) * 10;
      const a = Math.pow(1 - u, 1.4);
      sink.push('spark', hx + px * side, hy + py * side, ground(hx, hy) + 2 + u * 20, 1.8, 0, a, 0.62 * a, 0.2 * a, 1);
    }
    const glow = 0.7 + 0.3 * Math.sin(time * 0.7);
    sink.push('flame', hx, hy, ground(hx, hy) + 5, 34, 0, 1 * glow, 0.5 * glow, 0.12 * glow, 1);
  }
  // embers along the fresh seam behind the head
  const seam = Math.min(L.head, 160);
  if (seam > 4) {
    for (let i = 0; i < 6; i++) {
      const { turn, u } = loop(time, 30 + 14 * hash(f.seed, i, 951), hash(f.seed, i, 952));
      const sAlong = L.head - seam * hash(f.seed, i, turn * 7 + 1);
      const x = L.ax + L.ux * sAlong; const y = L.ay + L.uy * sAlong;
      const a = Math.pow(1 - u, 1.5) * (1 - (L.head - sAlong) / (seam + 40));
      sink.push('spark', x, y, ground(x, y) + 1 + u * 7, 1.6, 0, a, 0.55 * a, 0.16 * a, 1);
    }
  }
}

/** A building brought down over the bore's line: a plume of dust and earth heaved up where it stood, clods falling back. */
export function burstSprites(bursts: readonly BoreBurst[], time: number, ground: (x: number, y: number) => number, sink: FieldSink): void {
  for (const b of bursts) {
    const k = (time - b.tick) / BURST_TICKS;
    if (k < 0 || k > 1) continue;
    const g = ground(b.x, b.y);
    const e = easeOut(k * 1.6);
    const salt = (b.tick % 997) + b.x * 0.01;
    for (let j = 0; j < 14; j++) {
      const ang = 2 * Math.PI * hash(salt, j, 1);
      const out = (10 + 46 * hash(salt, j, 2)) * e;
      const a = Math.pow(1 - k, 1.2) * 0.8;
      const c = lerp(0.42, 0.56, hash(salt, j, 3));
      sink.push('smoke', b.x + Math.cos(ang) * out, b.y + Math.sin(ang) * out, g + 6 + (18 + 46 * hash(salt, j, 4)) * e, 26 + 46 * k, hash(salt, j, 5) * 6.28, c * 1.06, c * 0.94, c * 0.78, a);
    }
    for (let j = 0; j < 12; j++) {
      const ang = 2 * Math.PI * hash(salt, j, 11);
      const out = (8 + 50 * hash(salt, j, 12)) * Math.min(1, k * 1.8);
      const up = (30 + 50 * hash(salt, j, 13)) * 4 * Math.min(1, k * 1.4) * (1 - Math.min(1, k * 1.4));
      const a = k < 0.7 ? 1 : (1 - k) / 0.3;
      sink.push('mote', b.x + Math.cos(ang) * out, b.y + Math.sin(ang) * out, g + 2 + up, 4 + 4 * hash(salt, j, 14), k * 9, 0.6, 0.48, 0.36, a);
    }
    if (k < 0.2) {
      const a = 1 - k / 0.2;
      sink.push('flame', b.x, b.y, g + 10, 40, 0, AMBER[0] * a, AMBER[1] * 0.7 * a, AMBER[2] * 0.4 * a, 1);
    }
  }
}

// ---- the ground patch ---------------------------------------------------------------------------------------------------------------------------------------------

/** How far past its radius a field's ground patch reaches (the ragged edge of burning ground and the lobes of a pool go a little past it). */
export const PATCH_REACH = 1.15;
/** Spacing of the patch's vertices: half a terrain cell, so the patch follows the ground closely. */
export const PATCH_STEP = 5;
/** Height of the patch over the terrain. */
export const PATCH_LIFT = 0.2;

/** A terrain-hugging square patch under a field: sim positions, the field-local coordinates of each vertex (its centre is 0, its radius 1) and triangles. */
export interface FieldPatch { positions: number[]; local: number[]; indices: number[]; count: number }

/**
 * `snap` (the default) puts the vertices on the terrain's grid, for a field that stays put. A field that moves (the nanite cloud) is not snapped: its grid is the same size and keeps each
 * vertex's place in the field wherever it is, so only the heights change as it goes.
 */
export function fieldPatch(f: Pick<LiveField, 'x' | 'y' | 'radius'>, ground: (x: number, y: number) => number, step = PATCH_STEP, snap = true): FieldPatch {
  const reach = f.radius * PATCH_REACH;
  const x0 = snap ? Math.floor((f.x - reach) / step) * step : f.x - reach;
  const y0 = snap ? Math.floor((f.y - reach) / step) * step : f.y - reach;
  const nx = snap ? Math.ceil((f.x + reach - x0) / step) + 1 : Math.ceil((2 * reach) / step) + 1;
  const ny = snap ? Math.ceil((f.y + reach - y0) / step) + 1 : Math.ceil((2 * reach) / step) + 1;
  const out: FieldPatch = { positions: [], local: [], indices: [], count: nx * ny };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * step;
      const y = y0 + j * step;
      out.positions.push(x, y, ground(x, y) + PATCH_LIFT);
      out.local.push((x - f.x) / f.radius, (y - f.y) / f.radius);
    }
  }
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      out.indices.push(a, a + 1 + nx, a + nx, a, a + 1, a + 1 + nx);
    }
  }
  return out;
}

/** How far past its ends and edges a bore's lane patch reaches, as a share of the lane's half width. */
export const LANE_PAD = 0.6;
export const LANE_EDGE = 1.15;

/**
 * The ground patch of a bore's lane: a terrain-hugging strip from a little before A to a little past B, as wide as the collapse reaches either side. Each vertex's `local` is its distance
 * along the line from A in world units and its offset across it as a share of the half width (the lane's edges are -1 and 1).
 */
export function lanePatch(line: Pick<BoreLine, 'ax' | 'ay' | 'ux' | 'uy' | 'len'>, half: number, ground: (x: number, y: number) => number, step = PATCH_STEP * 2): FieldPatch {
  const s0 = -half * LANE_PAD;
  const s1 = line.len + half * LANE_PAD;
  const ns = Math.max(2, Math.ceil((s1 - s0) / step) + 1);
  const nv = Math.max(2, Math.ceil((2 * LANE_EDGE * half) / step) + 1);
  const px = -line.uy; const py = line.ux;
  const out: FieldPatch = { positions: [], local: [], indices: [], count: ns * nv };
  for (let j = 0; j < nv; j++) {
    const v = -LANE_EDGE + (2 * LANE_EDGE * j) / (nv - 1);
    for (let i = 0; i < ns; i++) {
      const s = s0 + ((s1 - s0) * i) / (ns - 1);
      const x = line.ax + line.ux * s + px * v * half;
      const y = line.ay + line.uy * s + py * v * half;
      out.positions.push(x, y, ground(x, y) + PATCH_LIFT);
      out.local.push(s, v);
    }
  }
  for (let j = 0; j < nv - 1; j++) {
    for (let i = 0; i < ns - 1; i++) {
      const a = j * ns + i;
      out.indices.push(a, a + 1 + ns, a + ns, a, a + 1, a + 1 + ns);
    }
  }
  return out;
}
