// The marks 2050 units leave on the ground: cleated bands behind belts, thin lines behind tyres, prints behind walkers and soldiers. This file holds the rules and the numbers (pure, tested without
// a GPU): who leaves marks, what each kind looks like and how long it lasts, what each ground takes, how worn ground takes less, and the fixed pool the marks live in. `apps/game/src/render/groundMarks.ts`
// feeds it from the drawn units and draws the pool. Zero Hour's tread marks are another thing (`trackMarks.ts`, EA's own) and are untouched.
//
// Only a picture: the marks are made from what the viewer's screen already shows, and nothing reads them back.

/** What touches the ground. The numbers are the shader's pattern ids. */
export const MARK = { belt: 0, tyre: 1, foot: 2, pad: 3 } as const;
export type MarkKind = keyof typeof MARK;

/**
 * How long a mark lasts (seconds of game time) and how dark it starts. A mark holds for the first part of its life and then breaks up. The heavier the thing, the longer: a tank's trail still shows
 * where a push came from, a squad's prints only where it is heading. Longer lives than these covered the map in lines when an army moved.
 */
export const MARK_STYLE: Readonly<Record<MarkKind, { life: number; strength: number }>> = {
  belt: { life: 24, strength: 0.66 },
  tyre: { life: 17, strength: 0.72 },
  pad: { life: 20, strength: 0.8 },
  foot: { life: 12, strength: 0.88 },
};

/** The ground under a point, as far as marks go. */
export type Surface = 'sand' | 'dirt' | 'grass' | 'snow' | 'firm' | 'paved' | 'none';

/**
 * What a mark does to each ground: `take`, how much of it shows, and the colour of the pressed ground (lit by the caller). Sand goes darker, grass is torn down to warm soil (a dark tint read as a shadow on dark grass) and takes a little more, since blades stand over the mark, gravel and rock take less.
 * `paved` (asphalt, cobbles, paving slabs) takes a tank's cleats as a faint scuff and nothing else: hard ground does not print, and a clean road stays easy to read. `none` is water, a bridge
 * deck and off the map.
 */
export const SURFACE: Readonly<Record<Surface, { take: number; tint: readonly [number, number, number] }>> = {
  sand: { take: 1, tint: [0.25, 0.165, 0.095] },
  dirt: { take: 1, tint: [0.16, 0.113, 0.075] },
  grass: { take: 1.12, tint: [0.31, 0.205, 0.115] },
  snow: { take: 1, tint: [0.42, 0.48, 0.58] },
  firm: { take: 0.7, tint: [0.2, 0.175, 0.14] },
  paved: { take: 0.3, tint: [0.09, 0.085, 0.08] },
  none: { take: 0, tint: [0, 0, 0] },
};

/** The surface of a painted terrain type (`u2050.terrain.DesertSand`); an unknown type counts as dirt, null (off the map) as none. */
export function surfaceOfType(type: string | null): Surface {
  if (type === null) return 'none';
  const name = type.slice(type.lastIndexOf('.') + 1).toLowerCase();
  if (/cobble|paving|pavement|asphalt|concrete/.test(name)) return 'paved';
  if (/rock|gravel|cliff|ice/.test(name)) return 'firm';
  if (/snow/.test(name)) return 'snow';
  if (/sand/.test(name)) return 'sand';
  if (/grass|meadow|croprows/.test(name)) return 'grass';
  return 'dirt';
}

/** How much of a mark of this kind the surface takes, 0..1. */
export function takeOf(kind: MarkKind, surface: Surface): number {
  return surface === 'paved' && kind !== 'belt' ? 0 : SURFACE[surface].take;
}

/** How much larger than the sole a print is drawn: a walker's weight pushes ground out round the pad, and a boot treads the grass flat round it (a bare sole on grass is lost from the top of the zoom range). */
export function printScale(kind: 'foot' | 'pad', surface: Surface): number {
  return kind === 'pad' ? 1.3 : surface === 'grass' ? 1.6 : 1;
}

export interface SurfaceRoad { from: readonly [number, number]; to: readonly [number, number]; half: number; surface: Surface }
export interface SurfaceWorld {
  width: number; height: number;
  typeAt(x: number, y: number): string | null;
  inWater(x: number, y: number): boolean;
  /** Roads and bridges; where two meet, the later one wins (put the bridges last). */
  roads: readonly SurfaceRoad[];
}

const CELL = 4;
const SURFACES: readonly Surface[] = ['sand', 'dirt', 'grass', 'snow', 'firm', 'paved', 'none'];

/** The surface of every spot of a map, in 4-unit cells worked out the first time a unit passes (a river polygon has hundreds of points). */
export class SurfaceMap {
  private readonly cols: number;
  private readonly rows: number;
  private readonly known: Uint8Array;
  constructor(private readonly world: SurfaceWorld) {
    this.cols = Math.max(1, Math.ceil(world.width / CELL));
    this.rows = Math.max(1, Math.ceil(world.height / CELL));
    this.known = new Uint8Array(this.cols * this.rows);
  }

  at(x: number, y: number): Surface {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    if (cx < 0 || cy < 0 || cx >= this.cols || cy >= this.rows) return 'none';
    const i = cy * this.cols + cx;
    const have = this.known[i] as number;
    if (have !== 0) return SURFACES[have - 1] as Surface;
    const s = this.work((cx + 0.5) * CELL, (cy + 0.5) * CELL);
    this.known[i] = SURFACES.indexOf(s) + 1;
    return s;
  }

  private work(x: number, y: number): Surface {
    let on: Surface | null = null;
    for (const r of this.world.roads) {
      const dx = r.to[0] - r.from[0], dy = r.to[1] - r.from[1], l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - r.from[0]) * dx + (y - r.from[1]) * dy) / l2));
      if (Math.hypot(x - r.from[0] - t * dx, y - r.from[1] - t * dy) < r.half) on = r.surface;
    }
    if (on === 'none') return on;
    if (this.world.inWater(x, y)) return 'none';
    return on ?? surfaceOfType(this.world.typeAt(x, y));
  }
}

/** What the drawn object says about itself (`Pose`). */
export interface MarkPose {
  airborne: boolean; contained: boolean; dead: boolean; ghost: boolean; masked: boolean; detected: boolean; stealthOpacity: number;
  obscured?: boolean; deadTemplate?: string | null;
}

/**
 * Whether an object leaves marks now. Not in the air, not carried, not a wreck in tow, not a remembered picture, not a shape under an enemy's shield. A stealthed unit leaves none, on its owner's
 * screen too: a trail there would look like one the enemy can follow. A decoy or a disguised unit is not named here, because its marks must be those of what it is drawn as: no marks behind a decoy
 * tank would tell it from a real one.
 */
export function leavesMarks(p: MarkPose): boolean {
  return !p.airborne && !p.contained && !p.dead && !p.ghost && !p.masked && !p.detected && !(p.stealthOpacity > 0) && p.obscured !== true && (p.deadTemplate ?? null) === null;
}

const WEAR_CELL = 8;
const WEAR_SIDE = 256;
/** The share of the ground marks may cover where everybody drives. */
export const WEAR_FULL = 0.62;
/** Seconds in which worn ground recovers to about a third. */
const WEAR_FADE = 12;

/**
 * How worn each spot is, so that an army on one path leaves a worn path and not a black one: each further mark on the same 8 units of ground starts fainter. A fixed grid that wraps every 2048 units.
 */
export class Wear {
  private readonly level = new Float32Array(WEAR_SIDE * WEAR_SIDE);
  private readonly at = new Float32Array(WEAR_SIDE * WEAR_SIDE);

  /** The strength a mark wanting `strength` gets here, and notes it. */
  take(x: number, y: number, strength: number, now: number): number {
    const i = (Math.floor(y / WEAR_CELL) & (WEAR_SIDE - 1)) * WEAR_SIDE + (Math.floor(x / WEAR_CELL) & (WEAR_SIDE - 1));
    const worn = (this.level[i] as number) * Math.exp(-Math.max(0, now - (this.at[i] as number)) / WEAR_FADE);
    const got = strength * Math.max(0.1, 1 - worn / WEAR_FULL);
    this.level[i] = worn + got * (1 - worn) * 0.5;
    this.at[i] = now;
    return got;
  }

  clear(): void { this.level.fill(0); this.at.fill(0); }
}

/** One mark: four corners on the ground (scene space: left and right of the start, left and right of the end), its pattern coordinate at both ends, and where it lies on the map. */
export interface Mark {
  kind: MarkKind;
  corners: ArrayLike<number>;
  v0: number; v1: number;
  strength: number;
  tint: readonly [number, number, number];
  /** Map points the mark reaches: an enemy's mark shows only while the viewer sees both. */
  ax: number; ay: number; bx: number; by: number;
  /** Not the viewer's nor an ally's. */
  foreign: boolean;
}

/** Floats per vertex: position, (u, v, kind, life), (tint, birth). */
export const MARK_STRIDE = 11;
/** Most marks alive at once; past it the oldest go first, faded out by the shader over the last tenth of the ring, so on a crowded map the trails get shorter, never dearer. */
export const MARK_CAP = 24000;

export type Seen = (x: number, y: number) => boolean;

/** The fixed ring of marks: a mark is written once and never again (its age is the shader's work), except that the fog closing over an enemy's hides it. */
export class MarkPool {
  readonly verts: Float32Array;
  /** One strength per vertex, in a buffer of its own: what the fog changes. */
  readonly show: Float32Array;
  private readonly ends: Float32Array;
  private readonly spots: Float32Array;
  private readonly strength: Float32Array;
  private readonly foreign: Uint8Array;
  /** Marks written since the start; the slot of mark `n` is `n % cap`. */
  head = 0;
  private flushed = 0;
  private foreignUntil = -Infinity;

  constructor(readonly cap: number = MARK_CAP) {
    this.verts = new Float32Array(cap * 4 * MARK_STRIDE);
    this.show = new Float32Array(cap * 4);
    this.ends = new Float32Array(cap).fill(-Infinity);
    this.spots = new Float32Array(cap * 4);
    this.strength = new Float32Array(cap);
    this.foreign = new Uint8Array(cap);
  }

  add(m: Mark, now: number, seen: Seen): void {
    const s = this.head % this.cap;
    this.head++;
    const life = MARK_STYLE[m.kind].life;
    const o = s * 4 * MARK_STRIDE;
    for (let c = 0; c < 4; c++) {
      const k = o + c * MARK_STRIDE;
      this.verts[k] = m.corners[c * 3] as number; this.verts[k + 1] = m.corners[c * 3 + 1] as number; this.verts[k + 2] = m.corners[c * 3 + 2] as number;
      this.verts[k + 3] = c % 2 === 0 ? -1 : 1; this.verts[k + 4] = c < 2 ? m.v0 : m.v1; this.verts[k + 5] = MARK[m.kind]; this.verts[k + 6] = life;
      this.verts[k + 7] = m.tint[0]; this.verts[k + 8] = m.tint[1]; this.verts[k + 9] = m.tint[2]; this.verts[k + 10] = now;
    }
    this.spots[s * 4] = m.ax; this.spots[s * 4 + 1] = m.ay; this.spots[s * 4 + 2] = m.bx; this.spots[s * 4 + 3] = m.by;
    this.ends[s] = now + life;
    this.strength[s] = m.strength;
    this.foreign[s] = m.foreign ? 1 : 0;
    if (m.foreign) this.foreignUntil = Math.max(this.foreignUntil, now + life);
    this.show.fill(!m.foreign || (seen(m.ax, m.ay) && seen(m.bx, m.by)) ? m.strength : 0, s * 4, s * 4 + 4);
  }

  /** The viewer's sight changed: an enemy's marks on ground no longer seen go dark, and those seen again come back for what is left of their life. True when a strength changed. */
  look(now: number, seen: Seen): boolean {
    if (now >= this.foreignUntil) return false;
    let changed = false;
    for (let s = 0; s < Math.min(this.head, this.cap); s++) {
      if (this.foreign[s] === 0 || (this.ends[s] as number) <= now) continue;
      const k = s * 4;
      const want = seen(this.spots[k] as number, this.spots[k + 1] as number) && seen(this.spots[k + 2] as number, this.spots[k + 3] as number) ? (this.strength[s] as number) : 0;
      if (this.show[k] === want) continue;
      this.show.fill(want, k, k + 4);
      changed = true;
    }
    return changed;
  }

  /** The runs of slots written since the last call, as [first, count] (two when the ring wrapped). */
  takeWritten(): [number, number][] {
    const n = Math.min(this.cap, this.head - this.flushed);
    this.flushed = this.head;
    if (n === 0) return [];
    const from = (this.head - n) % this.cap;
    const first = Math.min(n, this.cap - from);
    return first === n ? [[from, n]] : [[from, first], [0, n - first]];
  }

  /** The slots to draw as [first, count]: from the oldest live mark to the newest, or the whole ring once that wraps round its end; null with none alive. */
  span(now: number): [number, number] | null {
    const n = Math.min(this.head, this.cap);
    while (this.tail < this.head - n) this.tail++;
    while (this.tail < this.head && (this.ends[this.tail % this.cap] as number) <= now) this.tail++;
    if (this.tail >= this.head) return null;
    const from = this.tail % this.cap, count = this.head - this.tail;
    return from + count <= this.cap ? [from, count] : [0, this.cap];
  }
  private tail = 0;

  /** Marks alive, and of those the ones shown (tests and QA). */
  count(now: number): { alive: number; shown: number } {
    let alive = 0, shown = 0;
    for (let s = 0; s < Math.min(this.head, this.cap); s++) if ((this.ends[s] as number) > now) { alive++; if ((this.show[s * 4] as number) > 0) shown++; }
    return { alive, shown };
  }

  clear(): void {
    this.ends.fill(-Infinity);
    this.show.fill(0);
    this.head = this.flushed = this.tail = 0;
    this.foreignUntil = -Infinity;
  }
}
