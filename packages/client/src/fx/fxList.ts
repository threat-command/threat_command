// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1): playing an FX list: particles, sound, view shake, light pulse, terrain scorch, tracer, ray effect, FX at a bone.
// Filled by WP-A. The nugget classes of FXList.cpp (:96-762), played at a position (`doFXPos`) or for an object (`doFXObj`, the object's matrix and position). A particle nugget makes `Count`
// systems on a ring of `Radius` about the point (:594-665); sound goes to the audio seam, view shake to the camera seam, light pulses to the pool of the renderer, scorch to the terrain decal layer.
import type { FxListV0, FxNuggetV0 } from '@threat-command/packs';
import { IDENTITY, mulMat, rotX, rotY, rotZ } from './manager';
import type { FxManager } from './manager';
import { createMunitions } from './munitions';
import type { MunitionLook, MunitionPoses } from './munitions';
import { createFxRng, fxSeed } from './rng';
import { SIEGE_RETARGET_TICKS } from './siegeShell';
import type { FxContext, FxDocs, Mat3, TracerDraw, TracerLook } from './types';

/** Where and for whom an FX list plays. */
export interface FxPlayAt {
  x: number; y: number; z: number;
  /** The logic tick of the event (seeds and delays are relative to it). */
  tick: number;
  /** `doFXObj`/`doFXPos` matrix: a heading (radians about Z) or a full matrix. Neither means no matrix (`doFXPos(.., NULL)`). */
  yaw?: number;
  rotation?: Mat3;
  /** The object the list plays for (`doFXObj`): `attachToObject` and `FXListAtBonePos` need it. */
  objectId?: number;
  /** The object's bounding circle radius (the light pulse's `RadiusAsPercentOfObjectSize`). */
  objectRadius?: number;
  /** The secondary position: the target of a shot (tracers need it, `Ricochet` faces away from it). */
  secondary?: { x: number; y: number; z: number };
  /** The shooter's weapon speed in units per tick (a tracer that names no speed flies at it). */
  speed?: number;
  /** The weapon's damage radius (`UseCallersRadius`). */
  damageRadius?: number;
  /** The id of the thing that caused the play (an object id, 0 for none): part of every seed. */
  sourceId: number;
  /** Distinguishes two plays by the same source on the same tick (the dispatcher counts them). */
  ordinal: number;
  /** Persistence group of the systems made. */
  group?: number;
  /**
   * The projectile object this shot launched (`projectileLaunched` of the same shot). A tracer nugget with a `look` is then drawn at that object as it flies (`munitions.ts`), from this point
   * (the muzzle), and not as a tracer of its own.
   */
  projectile?: number;
  /**
   * A tracer that flies for a set time (the capturable cannon's shell, `siegeShell.ts`): its head reaches the end exactly `ticks` after `tick`, whatever the distance. With `follow`, the end is
   * that object as drawn (`rise` above its origin) while it is in sight, its last drawn point while it is not, and once it has died the end swings back onto `secondary` (where it stood at the
   * shot). `land` ends it early.
   */
  flight?: { ticks: number; follow: number | null; rise: number };
}

type P3 = [number, number, number];

/** A timed tracer's flight (`FxPlayAt.flight`). */
interface Flight {
  ticks: number; due: number; follow: number | null; rise: number;
  /** The end: the followed object's latest pose while it was in sight, else the shot's target point. */
  end: P3;
  /** The target point at the shot. */
  stored: P3;
  /** The followed object is in sight and alive in the latest snapshot (the end is then drawn at its interpolated pose). */
  live: boolean;
  /** It died or was destroyed: the tick, and the end then (the end swings from there onto `stored`). */
  lost: { at: number; from: P3 } | null;
}

interface Tracer {
  born: number; expire: number; from: [number, number, number]; dir: [number, number, number]; speed: number; length: number; width: number; color: [number, number, number]; total: number;
  /** Apex height of the flight as a fraction of the distance (0 flies straight), and the one-shot particle system left at the head every tick (null for none). */
  arc: number; trail: string | null; trailTick: number; sourceId: number; ordinal: number;
  look: TracerLook;
  /** Sideways bend of the flight as a fraction of the distance, already signed (the side is picked per shot), and the horizontal unit vector it bends along. */
  curve: number; side: [number, number];
  /** A timed flight (the end and the head's progress come from it, `total`/`dir`/`side` are re-aimed each frame), or null for a tracer that flies at its speed to a fixed end. */
  flight: Flight | null;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** How far along its flight a tracer's head is, `age` ticks after the shot. */
const headOf = (t: Tracer, age: number): number => (t.flight !== null ? t.total * clamp01(age / t.flight.ticks) : Math.min(t.total, t.speed * age));

/** Points a tracer from its muzzle at `end` (a timed flight whose end moved). */
function aimAt(t: Tracer, end: Readonly<P3>): void {
  const dx = end[0] - t.from[0]; const dy = end[1] - t.from[1]; const dz = end[2] - t.from[2];
  const dist = Math.hypot(dx, dy, dz);
  const flat = Math.hypot(dx, dy);
  t.total = dist;
  if (dist > 0) { t.dir[0] = dx / dist; t.dir[1] = dy / dist; t.dir[2] = dz / dist; }
  if (flat > 1e-6) { t.side[0] = -dy / flat; t.side[1] = dx / flat; }
}

/** A followed object's pose: a `LookPose` carries `dead`. */
type FollowPose = { readonly x: number; readonly y: number; readonly z: number; readonly dead?: boolean };

/** Where a timed flight's end is at `tick + alpha`, into `out`. */
function flightEnd(f: Flight, tick: number, alpha: number, poses: MunitionPoses | undefined, out: P3): P3 {
  if (f.lost !== null) {
    const k = clamp01((tick + alpha - f.lost.at) / Math.max(1, Math.min(SIEGE_RETARGET_TICKS, f.due - f.lost.at)));
    for (let i = 0; i < 3; i++) out[i] = (f.lost.from[i] as number) + ((f.stored[i] as number) - (f.lost.from[i] as number)) * k;
    return out;
  }
  const cur = f.live && f.follow !== null ? poses?.cur.get(f.follow) : undefined;
  if (cur === undefined) { out[0] = f.end[0]; out[1] = f.end[1]; out[2] = f.end[2]; return out; }
  const prev = poses?.prev.get(f.follow as number) ?? cur;
  out[0] = prev.x + (cur.x - prev.x) * alpha; out[1] = prev.y + (cur.y - prev.y) * alpha; out[2] = prev.z + (cur.z - prev.z) * alpha + f.rise;
  return out;
}

/**
 * The point `d` units along a tracer's flight: the straight line, lifted by a parabola that is zero at both ends when the tracer arcs, and pushed sideways by a half sine that is zero at both
 * ends when it curves (a missile that leaves the rail to one side and swings onto its target).
 */
function pathPoint(t: Tracer, d: number, out: [number, number, number]): [number, number, number] {
  const s = t.total > 0 ? d / t.total : 0;
  const lift = t.arc > 0 ? 4 * t.arc * t.total * s * (1 - s) : 0;
  const bend = t.curve !== 0 ? t.curve * t.total * Math.sin(Math.PI * Math.min(1, Math.max(0, s))) : 0;
  out[0] = t.from[0] + t.dir[0] * d + t.side[0] * bend; out[1] = t.from[1] + t.dir[1] * d + t.side[1] * bend; out[2] = t.from[2] + t.dir[2] * d + lift;
  return out;
}

/** Segments an arcing tracer is drawn with (a straight one is a single ribbon). */
const ARC_SEGMENTS = 6;
/** Ticks a flame jet holds at full reach before it thins out. */
const FLAME_HOLD_TICKS = 8;
/** Segments of the looks whose width or colour changes along their length. */
const LOOK_SEGMENTS: Readonly<Record<TracerLook, number>> = { bolt: 1, shell: 1, missile: 1, beam: 1, flame: 6, pulse: 4 };

export interface FxPlayer {
  /** Plays the list named `name` (case-insensitive); an unknown name is reported once and does nothing. */
  play(name: string, at: FxPlayAt): void;
  playList(list: FxListV0, at: FxPlayAt): void;
  /**
   * A projectile launched with no shot of its own to play (a power's creation list fires the weapon): the first tracer with a `look` in list `name` is drawn at the projectile, from where it is.
   * Nothing for a list with no such tracer (every Zero Hour list).
   */
  bindMunition(name: string, projectile: number, tick: number, sourceId: number): void;
  /**
   * The blast of a timed flight from `sourceId` has come (`weaponDetonated` at `tick`): the one of its flights due nearest that tick ends now. False when it has none in the air (the viewer
   * was not told the shot, or a load came in between).
   */
  land(sourceId: number, tick: number): boolean;
  /** Expires the tracers that are done; with the snapshot, also leaves the flying munitions' trails and forgets the ones that are gone. Call every frame. */
  step(tick: number, poses?: MunitionPoses): void;
  /** The tracers to draw at `tick + alpha`, and with the snapshot the flying munitions too. */
  tracers(tick: number, alpha: number, poses?: MunitionPoses): TracerDraw[];
  readonly stats: { lists: number; nuggets: number; tracers: number; munitions: number };
  clear(): void;
}

/** The look a tracer nugget gives the munition it is drawn at. */
const munitionLookOf = (n: Extract<FxNuggetV0, { type: 'tracer' }>, look: TracerLook, trail: string | null): MunitionLook => ({ look, width: n.width, length: n.length, color: n.color, trail });

export function createFxPlayer(docs: FxDocs, manager: FxManager, ctx: FxContext): FxPlayer {
  const lists = new Map<string, FxListV0>();
  for (const l of docs.fxLists?.lists ?? []) lists.set(l.id.toLowerCase(), l);
  const warned = new Set<string>();
  const tracerList: Tracer[] = [];
  const munitions = createMunitions();
  const stats = { lists: 0, nuggets: 0, tracers: 0, munitions: 0 };
  const trailPoint: [number, number, number] = [0, 0, 0];
  const endPoint: P3 = [0, 0, 0];

  /** A trail system the pack has, else null (an unknown one is reported once). */
  function knownTrail(trail: string | null): string | null {
    if (trail === null) return null;
    if (manager.templateIndex(trail) >= 0) return trail;
    if (!warned.has(`trail:${trail.toLowerCase()}`)) { warned.add(`trail:${trail.toLowerCase()}`); ctx.diag(`fx: unknown trail system "${trail}"`); }
    return null;
  }

  function matrixOf(at: FxPlayAt): Mat3 | null {
    if (at.rotation !== undefined) return at.rotation;
    if (at.yaw !== undefined) return rotZ(at.yaw);
    return null;
  }

  function particles(n: Extract<FxNuggetV0, { type: 'particles' }>, at: FxPlayAt, nuggetIndex: number, listSeed: number): void {
    const mtx = matrixOf(at);
    const idx = manager.templateIndex(n.system);
    if (idx < 0) { manager.spawnSystem(n.system, { tick: at.tick, seedParts: [at.tick, at.sourceId, 0, 0], at }); return; } // reports the unknown name once
    // the nugget's offset follows the object's orientation (adjustVector)
    let ox = n.offset[0]; let oy = n.offset[1]; let oz = n.offset[2];
    if (mtx !== null) {
      ox = (mtx[0] as number) * n.offset[0] + (mtx[1] as number) * n.offset[1] + (mtx[2] as number) * n.offset[2];
      oy = (mtx[3] as number) * n.offset[0] + (mtx[4] as number) * n.offset[1] + (mtx[5] as number) * n.offset[2];
      oz = (mtx[6] as number) * n.offset[0] + (mtx[7] as number) * n.offset[1] + (mtx[8] as number) * n.offset[2];
    }
    const attach = n.attachToObject && at.objectId !== undefined;
    for (let i = 0; i < n.count; i++) {
      const ordinal = (at.ordinal * 256 + nuggetIndex) * 64 + (i & 63);
      const rng = createFxRng(fxSeed(at.tick, at.sourceId, idx, ordinal) ^ listSeed);
      const radius = rng.real(n.radius[0], n.radius[1]);
      const angle = rng.real(0, 2 * Math.PI);
      const nx = at.x + ox + radius * Math.cos(angle);
      const ny = at.y + oy + radius * Math.sin(angle);
      const nz = n.createAtGroundHeight ? ctx.groundHeight(nx, ny) : at.z + oz + rng.real(n.height[0], n.height[1]);
      let rot: Mat3 = n.orientToObject && mtx !== null && !attach ? mtx : IDENTITY;
      if (n.rotate[0] !== 0) rot = mulMat(rot, rotX(n.rotate[0]));
      if (n.rotate[1] !== 0) rot = mulMat(rot, rotY(n.rotate[1]));
      if (n.rotate[2] !== 0) rot = mulMat(rot, rotZ(n.rotate[2]));
      let delay: number | undefined;
      if (n.delay[0] >= 0) delay = Math.ceil(rng.real(n.delay[0], n.delay[1]));
      manager.spawnSystem(n.system, {
        tick: at.tick, seedParts: [at.tick, at.sourceId, idx, ordinal], at: attach ? { x: 0, y: 0, z: 0 } : { x: nx, y: ny, z: nz }, rotation: rot,
        ...(attach ? { attach: { objectId: at.objectId as number, bone: null } } : {}),
        ...(delay !== undefined ? { initialDelay: delay } : {}),
        ...(n.useCallersRadius && at.damageRadius !== undefined && at.damageRadius > 0 ? { radiusOverride: at.damageRadius } : {}),
        ...(at.group !== undefined ? { group: at.group } : {}),
      });
    }
  }

  function playNuggets(list: FxListV0, at: FxPlayAt, depth: number): void {
    stats.lists++;
    const listSeed = fxSeed(0, 0, list.id.length, list.nuggets.length);
    list.nuggets.forEach((n, ni) => {
      stats.nuggets++;
      switch (n.type) {
        case 'particles': particles(n, at, ni, listSeed); break;
        case 'sound': ctx.audio.playEvent(n.event, { x: at.x, y: at.y, z: at.z }); break;
        case 'viewShake': ctx.camera.shake(n.shake, { x: at.x, y: at.y }); break;
        case 'lightPulse': {
          const radius = n.radiusAsPercentOfObjectSize > 0 && at.objectRadius !== undefined ? at.objectRadius * n.radiusAsPercentOfObjectSize : n.radius;
          ctx.lights.add({ x: at.x, y: at.y, z: at.z, color: [n.color[0], n.color[1], n.color[2]], radius, increaseTicks: n.increaseTicks, decreaseTicks: n.decreaseTicks, startTick: at.tick });
          break;
        }
        case 'terrainScorch': ctx.decals.addScorch(at.x, at.y, n.radius, n.scorch, at.tick, fxSeed(at.tick, at.sourceId, ni, at.ordinal)); break;
        case 'tracer': {
          // a shot that launched a projectile object: the first tracer with a look is drawn at that object as it flies, and no tracer is drawn for the shot, so it is not seen twice
          if (at.projectile !== undefined && n.look !== undefined) {
            if (!munitions.has(at.projectile)) munitions.bind(at.projectile, munitionLookOf(n, n.look, knownTrail(n.trail ?? null)), { x: at.x, y: at.y, z: at.z }, at.tick, at.sourceId, at.ordinal);
            break;
          }
          if (at.secondary === undefined) break;
          const rng = createFxRng(fxSeed(at.tick, at.sourceId, 0x7ace + ni, at.ordinal));
          if (n.probability <= rng.real(0, 1)) break;
          const dx = at.secondary.x - at.x; const dy = at.secondary.y - at.y; const dz = at.secondary.z - at.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist === 0) break;
          const speed = n.speed !== 0 ? n.speed : at.speed ?? 0;
          if (speed <= 0 && at.flight === undefined) break;
          const look: TracerLook = n.look ?? 'bolt';
          // expiry: the time to cover the distance less the tracer's length, scaled by DecayAt (FXList.cpp:213). A flame jet reaches the target and holds a few ticks, then thins out.
          // A timed flight lands on its own tick: drawn at its end through that tick, unless `land` ends it first.
          const frames = look === 'flame' ? dist / speed + FLAME_HOLD_TICKS : dist - n.length >= 0 ? (dist - n.length) / speed : 1;
          const life = at.flight !== undefined ? Math.max(1, at.flight.ticks) : Math.max(1, Math.ceil(frames * n.decayAt));
          const curve = (n.curve ?? 0) * (rng.real(0, 1) < 0.5 ? -1 : 1);
          const flat = Math.hypot(dx, dy);
          const trail = knownTrail(n.trail ?? null);
          const target: P3 = [at.secondary.x, at.secondary.y, at.secondary.z];
          tracerList.push({
            born: at.tick, expire: at.tick + life, from: [at.x, at.y, at.z], dir: [dx / dist, dy / dist, dz / dist], speed, length: n.length, width: n.width, color: n.color, total: dist,
            arc: n.arc ?? 0, trail, trailTick: at.tick - 1, sourceId: at.sourceId, ordinal: at.ordinal,
            look, curve, side: flat > 1e-6 ? [-dy / flat, dx / flat] : [0, 1],
            flight: at.flight === undefined ? null : {
              ticks: life, due: at.tick + life, follow: at.flight.follow, rise: at.flight.rise, end: [...target], stored: target, live: false, lost: null,
            },
          });
          stats.tracers++;
          break;
        }
        case 'rayEffect': break; // no stock list uses one; the beam draws are WP-B's
        case 'fxAtBone': {
          if (at.objectId === undefined || depth > 3) break;
          const sub = lists.get(n.fx.toLowerCase());
          if (sub === undefined) break;
          // FXListAtBonePos tries the unadorned bone name and then 01, 02, ...; the locator cannot say which exist, so the bone itself is the one place (documented in docs/client/fx.md)
          const pt = ctx.bones.locate(at.objectId, n.bone);
          if (pt === null) break;
          playNuggets(sub, { ...at, x: pt.x, y: pt.y, z: pt.z, ...(n.orientToBone ? { yaw: pt.yaw } : {}), ordinal: at.ordinal * 7 + ni + 1 }, depth + 1);
          break;
        }
      }
    });
  }

  return {
    stats,
    play(name, at) {
      const l = lists.get(name.toLowerCase());
      if (l === undefined) {
        if (!warned.has(name.toLowerCase())) { warned.add(name.toLowerCase()); ctx.diag(`fx: unknown FX list "${name}"`); }
        return;
      }
      playNuggets(l, at, 0);
    },
    playList: (list, at) => playNuggets(list, at, 0),
    bindMunition(name, projectile, tick, sourceId) {
      const l = lists.get(name.toLowerCase());
      if (l === undefined || munitions.has(projectile)) return;
      for (const n of l.nuggets) {
        if (n.type !== 'tracer' || n.look === undefined) continue;
        munitions.bind(projectile, munitionLookOf(n, n.look, knownTrail(n.trail ?? null)), null, tick, sourceId, projectile);
        return;
      }
    },
    land(sourceId, tick) {
      let best = -1;
      let gap = Infinity;
      tracerList.forEach((t, i) => {
        if (t.flight === null || t.sourceId !== sourceId) return;
        const g = Math.abs(t.flight.due - tick);
        if (g < gap) { gap = g; best = i; }
      });
      if (best < 0) return false;
      tracerList.splice(best, 1);
      return true;
    },
    step(tick, poses) {
      if (poses !== undefined) {
        munitions.step(tick, poses, ctx.objectState, (system, p, seedParts) => manager.spawnSystem(system, { tick, seedParts, at: p }));
        stats.munitions = munitions.size;
      }
      for (let i = tracerList.length - 1; i >= 0; i--) if ((tracerList[i] as Tracer).expire < tick) tracerList.splice(i, 1);
      // a timed flight's end follows its object: alive and in sight, where it is; out of sight, where it was last; dead or destroyed, back to the shot's target point
      for (const t of tracerList) {
        const f = t.flight;
        if (f === null || f.follow === null || f.lost !== null) continue;
        const p = poses?.cur.get(f.follow) as FollowPose | undefined;
        const state = ctx.objectState(f.follow);
        if (state === 'gone' || p?.dead === true) {
          f.lost = { at: tick, from: p !== undefined ? [p.x, p.y, p.z + f.rise] : [...f.end] };
          f.live = false;
        } else if (state === 'live' && p !== undefined) {
          f.end[0] = p.x; f.end[1] = p.y; f.end[2] = p.z + f.rise;
          f.live = true;
        } else f.live = false;
      }
      // a flying tracer with a trail leaves one puff at its head per logic tick (a rocket's smoke), until it lands
      for (const t of tracerList) {
        if (t.trail === null || t.trailTick >= tick) continue;
        t.trailTick = tick;
        if (t.flight !== null) aimAt(t, flightEnd(t.flight, tick, 0, poses, endPoint));
        const head = headOf(t, tick - t.born);
        if (head >= t.total) continue;
        const p = pathPoint(t, head, trailPoint);
        manager.spawnSystem(t.trail, { tick, seedParts: [tick, t.sourceId, t.ordinal, 0x7a11], at: { x: p[0], y: p[1], z: p[2] } });
      }
    },
    tracers(tick, alpha, poses) {
      const out: TracerDraw[] = [];
      if (poses !== undefined) munitions.draws(tick, alpha, poses, out);
      for (const t of tracerList) {
        const age = Math.max(0, tick + alpha - t.born);
        if (t.flight !== null) aimAt(t, flightEnd(t.flight, tick, alpha, poses, endPoint));
        const head = headOf(t, age);
        // a flame jet stays joined to the nozzle; everything else is a stretch of its own length that travels
        const tail = t.look === 'flame' ? 0 : Math.max(0, head - t.length);
        const segments = t.arc > 0 || t.curve !== 0 ? Math.max(ARC_SEGMENTS, LOOK_SEGMENTS[t.look]) : LOOK_SEGMENTS[t.look];
        const life = Math.min(1, Math.max(0, age / Math.max(1, t.expire - t.born)));
        let prev = pathPoint(t, tail, [0, 0, 0]);
        for (let i = 1; i <= segments; i++) {
          const next = pathPoint(t, tail + ((head - tail) * i) / segments, [0, 0, 0]);
          out.push({
            x0: prev[0], y0: prev[1], z0: prev[2], x1: next[0], y1: next[1], z1: next[2], width: t.width, r: t.color[0] / 255, g: t.color[1] / 255, b: t.color[2] / 255, a: 1,
            look: t.look, f0: (i - 1) / segments, f1: i / segments, life,
          });
          prev = next;
        }
      }
      return out;
    },
    clear() { tracerList.length = 0; munitions.clear(); stats.munitions = 0; },
  };
}

/** Kept for the barrel: the stub's single-call form. */
export function playFxList(list: FxListV0, manager: FxManager, ctx: FxContext, at: FxPlayAt): void {
  createFxPlayer({ particles: null, fxLists: { schema: 'gen.fx/0', lists: [list] }, damage: null, objects: null }, manager, ctx).playList(list, at);
}
