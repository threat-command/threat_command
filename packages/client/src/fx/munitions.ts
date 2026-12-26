// Owner: WP-A (Particles and FX). Flying munitions (docs/plans/2050-projectiles.md decision 3.6). Pure: no Babylon, so the flight is tested on numbers.
//
// A shot whose weapon launches a projectile object is drawn with the look its fire list's tracer already has (missile, rocket, shell: `weaponLook.ts`), at that object, every frame, for as long as
// the object is in the snapshot, and never as a tracer of its own: one shot, one picture. The object's position is interpolated between the two latest snapshots like every other object's, so a
// shell that misses a unit that drove off lands where the sim lands it, and a missile follows its target. The sim launches from the shooter's centre; the client found the muzzle when it played the
// fire list, so the first `MUZZLE_EASE_TICKS` ease from the muzzle onto the object's own path. A smoke trail, when the tracer has one, is left once per tick where the munition was.
//
// Only a tracer nugget that names a `look` (the engine-generic weapon looks) is ever drawn this way. The Zero Hour import's tracers name none, and its projectiles keep their models and tracers.
import type { TracerDraw, TracerLook } from './types';

export interface MunitionLook {
  look: TracerLook;
  width: number;
  /** Body length in world units: the tracer's `length`. */
  length: number;
  color: readonly [number, number, number];
  /** One-shot particle system left behind once per tick (a rocket's smoke), or null. */
  trail: string | null;
}

interface V3 { x: number; y: number; z: number }
/** The two latest poses of each object (a `LookSnapshot` is one): an object that is new this tick has no `prev`. */
export interface MunitionPoses { readonly cur: ReadonlyMap<number, V3>; readonly prev: ReadonlyMap<number, V3> }

/** Ticks over which a munition eases from the muzzle the client found onto the path the sim flies from the shooter's centre. */
export const MUZZLE_EASE_TICKS = 5;
/** A munition not in a snapshot for this long is forgotten (it left sight and never came back, or its destroy event was not seen). */
const FORGET_AFTER_TICKS = 300;

interface Munition {
  id: number;
  look: MunitionLook;
  /** Logic tick of the shot. */
  born: number;
  /** Where the client drew the shot leave the gun; null when the launch had no muzzle (a power's creation list fires from the object itself). */
  muzzle: V3 | null;
  /** The muzzle less where the object was first seen: added in full at launch, eased to nothing over `MUZZLE_EASE_TICKS`. */
  offset: V3 | null;
  lastSeen: number;
  stepped: number;
  /** Unit direction of the object's last two moves (tick to tick), for a heading that turns smoothly along an arc. */
  dirPrev: V3 | null;
  dirCur: V3 | null;
  sourceId: number;
  ordinal: number;
}

export interface MunitionSet {
  /** Draws `look` at projectile `id` from now on. False when the projectile already has a look (a second tracer of the same shot is not drawn). */
  bind(id: number, look: MunitionLook, muzzle: V3 | null, tick: number, sourceId: number, ordinal: number): boolean;
  has(id: number): boolean;
  /**
   * Once per render frame, before `draws`: on a new tick, notes each munition's direction of flight and leaves its trail puff; forgets munitions whose object is gone. `state` is the dispatcher's
   * view of an object; `trail` spawns a one-shot system at a point.
   */
  step(tick: number, poses: MunitionPoses, state: (id: number) => 'live' | 'hidden' | 'gone', trail: (system: string, at: V3, seedParts: readonly [number, number, number, number]) => void): void;
  /** The tracer segments that draw every munition in the snapshot at `tick + alpha`, appended to `out`. */
  draws(tick: number, alpha: number, poses: MunitionPoses, out: TracerDraw[]): void;
  readonly size: number;
  clear(): void;
}

const smoothstep = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
/** How much of the muzzle offset is still added `age` ticks after the shot: 1 at the shot, 0 from `MUZZLE_EASE_TICKS` on. */
export const muzzleWeight = (age: number): number => 1 - smoothstep(age / MUZZLE_EASE_TICKS);

const unit = (x: number, y: number, z: number): V3 | null => { const l = Math.hypot(x, y, z); return l > 1e-6 ? { x: x / l, y: y / l, z: z / l } : null; };

export function createMunitions(): MunitionSet {
  const live = new Map<number, Munition>();

  /** The object's drawn position at `tick + alpha`: between its two poses, plus what is left of the muzzle offset. Null when it is not in the snapshot. */
  function headOf(m: Munition, tick: number, alpha: number, poses: MunitionPoses, out: V3): V3 | null {
    const cur = poses.cur.get(m.id);
    if (cur === undefined) return null;
    const prev = poses.prev.get(m.id) ?? cur;
    out.x = prev.x + (cur.x - prev.x) * alpha; out.y = prev.y + (cur.y - prev.y) * alpha; out.z = prev.z + (cur.z - prev.z) * alpha;
    if (m.muzzle !== null && m.offset === null) m.offset = { x: m.muzzle.x - cur.x, y: m.muzzle.y - cur.y, z: m.muzzle.z - cur.z };
    if (m.offset !== null) {
      const w = muzzleWeight(tick + alpha - m.born);
      out.x += m.offset.x * w; out.y += m.offset.y * w; out.z += m.offset.z * w;
    }
    return out;
  }

  const head: V3 = { x: 0, y: 0, z: 0 };
  return {
    bind(id, look, muzzle, tick, sourceId, ordinal) {
      if (live.has(id)) return false;
      live.set(id, { id, look, born: tick, muzzle: muzzle === null ? null : { ...muzzle }, offset: null, lastSeen: tick, stepped: tick - 1, dirPrev: null, dirCur: null, sourceId, ordinal });
      return true;
    },
    has: (id) => live.has(id),
    step(tick, poses, state, trail) {
      for (const [id, m] of live) {
        const cur = poses.cur.get(id);
        if (cur !== undefined) m.lastSeen = tick;
        if (state(id) === 'gone' || tick - m.lastSeen > FORGET_AFTER_TICKS) { live.delete(id); continue; }
        if (m.stepped >= tick || cur === undefined) continue;
        m.stepped = tick;
        const prev = poses.prev.get(id);
        if (prev === undefined) continue;
        const d = unit(cur.x - prev.x, cur.y - prev.y, cur.z - prev.z);
        if (d !== null) { m.dirPrev = m.dirCur ?? d; m.dirCur = d; }
        // the puff of this tick is left where the munition is drawn as the tick starts, so it trails the body rather than appearing in front of it
        if (m.look.trail !== null && headOf(m, tick, 0, poses, head) !== null) trail(m.look.trail, { x: head.x, y: head.y, z: head.z }, [tick, m.sourceId, m.ordinal, 0x7a11]);
      }
    },
    draws(tick, alpha, poses, out) {
      for (const m of live.values()) {
        if (headOf(m, tick, alpha, poses, head) === null) continue;
        const cur = poses.cur.get(m.id) as V3;
        // the heading: the object's own direction of flight, turning from the last move to this one through the tick; while it eases off the muzzle, the line from the muzzle to where it is
        let dir: V3 | null = null;
        if (m.dirCur !== null) {
          const a = m.dirPrev ?? m.dirCur;
          const mid = unit(a.x + m.dirCur.x, a.y + m.dirCur.y, a.z + m.dirCur.z) ?? m.dirCur;
          dir = unit(mid.x + (m.dirCur.x - mid.x) * alpha, mid.y + (m.dirCur.y - mid.y) * alpha, mid.z + (m.dirCur.z - mid.z) * alpha);
        }
        const fromMuzzle = m.muzzle === null ? 0 : Math.hypot(head.x - m.muzzle.x, head.y - m.muzzle.y, head.z - m.muzzle.z);
        const chord = m.muzzle === null || fromMuzzle < 1e-3 ? null : unit(head.x - m.muzzle.x, head.y - m.muzzle.y, head.z - m.muzzle.z);
        if (chord !== null) {
          const w = dir === null ? 1 : muzzleWeight(tick + alpha - m.born);
          dir = dir === null ? chord : unit(dir.x + (chord.x - dir.x) * w, dir.y + (chord.y - dir.y) * w, dir.z + (chord.z - dir.z) * w);
        }
        // a shot on its first frame with nothing to go by: the way the object is from the muzzle, else nothing to draw yet
        dir ??= m.muzzle === null ? null : unit(cur.x - m.muzzle.x, cur.y - m.muzzle.y, cur.z - m.muzzle.z);
        if (dir === null) continue;
        // the body never reaches back past the muzzle
        const len = m.muzzle === null ? m.look.length : Math.min(m.look.length, fromMuzzle);
        if (len <= 1e-3) continue;
        const c = m.look.color;
        out.push({
          x0: head.x - dir.x * len, y0: head.y - dir.y * len, z0: head.z - dir.z * len, x1: head.x, y1: head.y, z1: head.z,
          width: m.look.width, r: c[0] / 255, g: c[1] / 255, b: c[2] / 255, a: 1, look: m.look.look, f0: 0, f1: 1, life: 0,
        });
      }
    },
    get size() { return live.size; },
    clear() { live.clear(); },
  };
}
