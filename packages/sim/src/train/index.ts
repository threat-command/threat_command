// Trains (Milestone 3b; docs/components/railroad.md). EA `RailroadBehavior` (RailroadGuideAIUpdate.cpp): a locomotive follows a track made of the map's waypoint chain nearest to it, its
// carriages hang behind it at a fixed distance along the same track, and anything in the way is shoved, crushed or killed.
//
//   - The track is built once by the locomotive: the waypoint nearest to it is the anchor, then each waypoint's first link in turn (`getLink(0)`) until a waypoint has none (a line)
//     or the chain comes back to the anchor (a loop). Names ending `Tunnel` keep the train at its own height, `Station` stops it, `Disembark` stops it and empties it, `PingPong`
//     stops it and reverses it (`loadTrackData`, `FindPosByPathDistance`).
//   - The conductor is a point on the track that moves `speed` a tick (accelerate, coast, brake, wait at a station). The locomotive follows it one length (`2 * radius`) behind, the
//     first carriage follows the locomotive, and so on: `getPulled` / `updatePositionTrackDistance`. A car sits at its track position plus its radius along the line to the hitch
//     point of the car in front, so it faces the car in front.
//   - Carriages come from the `carriages` list (created at the origin, off the track until the conductor has run far enough: "waiting in the wings") or are found in range behind a
//     car (the map artist put them there).
//   - A car whose puller stops pulling for more than two ticks becomes the lead of the rest and coasts to a stop on friction.
//
// Deviations (docs/components/railroad.md): (1) a train never collides with its own cars (EA's geometry would let neighbours overlap and a locomotive kill its own first car); (2) the
// physics velocity impulse, yaw rate and bounce a hit gives a victim, and the sound, FX and crash object are presentation or physics not ported; the shove (`overlap / 4`), the kill at
// `killSpeedMin` and the crush damage of `speed * 10` below it are; (3) a stopped train does not become a pathfinding wall (`makeAWallOutOfThisTrain`).

import type { Component, ComponentFactory, Ctx, CreateContext, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { makeDamageInfo } from '../combat/damage';
import { HUGE_DAMAGE_AMOUNT } from '../combat/radiusDamage';
import { moduleKey } from '../combat/slots';
import { atan2, cos, sin } from '../math/dmath';
import { persistClasses } from '../persist/registry';

/** `FRAMES_UNPULLED_LONG_ENOUGH_TO_UNHITCH`. */
const UNHITCH_TICKS = 2;

export interface RailroadRuntimeConfig {
  isLocomotive?: boolean;
  carriages?: readonly string[];
  runningGarrisonSpeedMax?: number;
  killSpeedMin?: number;
  speedMax?: number;
  acceleration?: number;
  braking?: number;
  friction?: number;
  waitAtStationTicks?: number;
}

interface TrackPoint {
  pos: Vec3;
  distanceFromFirst: number;
  handle: number;
  tunnel: boolean;
  station: boolean;
  disembark: boolean;
  pingPong: boolean;
}

/** `TrainTrack`: shared by the locomotive and every car. */
interface Track {
  points: TrackPoint[];
  length: number;
  looping: boolean;
}

interface Pull {
  direction: number;
  speed: number;
  trackDistance: number;
  hitch: Vec3;
  specialHandle: number;
}

type Conductor = 'applyBrakes' | 'waitAtStation' | 'accelerate' | 'coast';

const NO_HANDLE = -1;
const pull = (): Pull => ({ direction: 1, speed: 0, trackDistance: 0, hitch: { x: 0, y: 0, z: 0 }, specialHandle: NO_HANDLE });
const copyPull = (p: Pull): Pull => ({ direction: p.direction, speed: p.speed, trackDistance: p.trackDistance, hitch: { ...p.hitch }, specialHandle: p.specialHandle });

// persist: shell - filled by the constructor, so a load's rebuilt object registers its own behaviour
const behaviours = new WeakMap<SimObject, RailroadBehavior>();

/** The railroad module of an object (tests and the scenario checks look trains up by it). */
export function railroadOf(obj: SimObject): RailroadBehavior | undefined {
  return behaviours.get(obj);
}

class RailroadBehavior implements Component {
  readonly type = 'ai.railroad';
  track: Track | null = null;
  private trailer: ObjectId = 0;
  private trackDataLoaded = false;
  private carriagesCreated = false;
  private hasEverBeenHitched = false;
  private waitingInWings = true;
  private endOfLine = false;
  private readonly isLocomotive: boolean;
  private isLeadCarriage: boolean;
  private wantsToBeLead = 0;
  private conductor: Conductor;
  private waitTimer = 0;
  private disembarkAtStop = false;
  private inTunnel = false;
  private currentPointHandle = NO_HANDLE;
  /** What the conductor (or the car in front, once it lets go) was last doing. */
  private conductorPull: Pull = pull();
  private myPull: Pull = pull();

  constructor(readonly key: string, readonly obj: SimObject, private readonly world: World, private readonly cfg: RailroadRuntimeConfig) {
    this.isLocomotive = cfg.isLocomotive === true;
    this.isLeadCarriage = this.isLocomotive;
    this.conductor = this.isLocomotive ? 'accelerate' : 'coast';
    behaviours.set(obj, this);
  }

  /** EA `isRailroad`: only the two ends of a train are trains to a colliding object. */
  isRailroad(): boolean {
    if (this.track === null || this.waitingInWings || this.endOfLine) return false;
    return this.isLeadCarriage || this.trailer === 0;
  }

  speed(): number {
    return this.myPull.speed;
  }

  state(): { conductor: Conductor; waitingInWings: boolean; endOfLine: boolean; trackDistance: number } {
    return { conductor: this.conductor, waitingInWings: this.waitingInWings, endOfLine: this.endOfLine, trackDistance: this.myPull.trackDistance };
  }

  /** The cars behind this one, nearest first. */
  carriages(): SimObject[] {
    const out: SimObject[] = [];
    let id = this.trailer;
    for (let guard = 0; id !== 0 && guard < 64; guard++) {
      const o = this.world.get(id);
      if (o === undefined) break;
      out.push(o);
      id = behaviours.get(o)?.trailer ?? 0;
    }
    return out;
  }

  // ── building the track ──────────────────────────────────────────────────────────────────────

  private loadTrack(): void {
    if (this.track !== null) return;
    const wps = this.world.map.waypoints;
    if (wps.length === 0) return;
    const pos = this.obj.pos;
    let anchor = -1;
    let best = 99999.9;
    for (let i = 0; i < wps.length; i++) {
      const w = (wps[i] as (typeof wps)[number]).pos;
      const d = Math.sqrt((pos.x - w.x) * (pos.x - w.x) + (pos.y - w.y) * (pos.y - w.y) + (pos.z - w.z) * (pos.z - w.z));
      if (best > d) {
        best = d;
        anchor = i;
      }
    }
    if (anchor < 0) return;
    // persist: transient - a lookup built and used while the track is laid
    const byName = new Map<string, number>();
    wps.forEach((w, i) => { if (!byName.has(w.name)) byName.set(w.name, i); });
    const nameOf = (i: number): string => (wps[i] as (typeof wps)[number]).name;
    const at = (i: number): Vec3 => ({ ...(wps[i] as (typeof wps)[number]).pos });
    const linkOf = (i: number): number | undefined => {
      const first = (wps[i] as (typeof wps)[number]).links?.[0];
      return first === undefined ? undefined : byName.get(first);
    };
    const points: TrackPoint[] = [{ pos: at(anchor), distanceFromFirst: 0, handle: anchor, tunnel: nameOf(anchor).endsWith('Tunnel'), station: nameOf(anchor).endsWith('Station'), disembark: nameOf(anchor).endsWith('Disembark'), pingPong: false }];
    let length = 0;
    let looping = false;
    let scanner = anchor;
    const seen = new Set<number>([anchor]);
    for (;;) {
      const next = linkOf(scanner);
      if (next === undefined) break;
      const a = (wps[scanner] as (typeof wps)[number]).pos;
      const b = (wps[next] as (typeof wps)[number]).pos;
      length += Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z));
      // EA reads `PingPong` and `Disembark` from the waypoint the segment starts at, `Tunnel` and `Station` from the one it ends at
      points.push({ pos: at(next), distanceFromFirst: length, handle: scanner, tunnel: nameOf(next).endsWith('Tunnel'), station: nameOf(next).endsWith('Station'), disembark: nameOf(scanner).endsWith('Disembark'), pingPong: nameOf(scanner).endsWith('PingPong') });
      scanner = next;
      if (scanner === anchor) {
        looping = true;
        break;
      }
      if (seen.has(scanner)) break; // a chain that rejoins itself somewhere else: a track that never ends is no track
      seen.add(scanner);
    }
    this.track = { points, length, looping };
  }

  /** EA `createCarriages`: the first car is one the map put behind the locomotive, or the first of the list; it hitches the next. */
  private createCarriages(): void {
    const list = this.cfg.carriages ?? [];
    this.carriagesCreated = true;
    if (list.length === 0 || this.track === null) return;
    const near = this.carriageNear(this.obj);
    const first = near ?? this.spawnCarriage(list[0] as string);
    if (first === undefined) return;
    this.trailer = first.id;
    const rb = behaviours.get(first);
    if (rb === undefined) return;
    if (near !== undefined) rb.hitchByProximity(this.obj, this.track);
    else rb.hitchByTemplate(this.obj, list, 1, this.track);
  }

  private spawnCarriage(template: string): SimObject | undefined {
    if (!this.world.content.templates.some((t) => t.id === template)) return undefined;
    const c = this.world.create(template, this.obj.owner, { x: 0, y: 0, z: 0 }, 0);
    this.world.buildComplete(c);
    return c;
  }

  /** The unhitched ally railroad object nearest the point one `2 * radius` behind `from`, within that distance (`PartitionFilterIsValidCarriage`). */
  private carriageNear(from: SimObject): SimObject | undefined {
    const r = from.geometry.majorRadius * 2;
    const back = { x: from.pos.x - cos(from.yaw) * r, y: from.pos.y - sin(from.yaw) * r, z: from.pos.z };
    const found = this.world.services.partition.closest(back, r, 'center2d', (o) => {
      if (o.id === from.id || o.id === this.obj.id) return false;
      const rb = behaviours.get(o);
      return rb !== undefined && !rb.hasEverBeenHitched && this.world.relationship(this.obj.owner, o.owner) === 'allies';
    });
    return found ?? undefined;
  }

  hitchByTemplate(loco: SimObject, list: readonly string[], index: number, track: Track): void {
    if (this.isLocomotive) return;
    this.track = track;
    this.hasEverBeenHitched = true;
    const next = list[index];
    if (next === undefined) return;
    const c = this.spawnCarriage(next);
    if (c === undefined) return;
    this.trailer = c.id;
    behaviours.get(c)?.hitchByTemplate(loco, list, index + 1, track);
  }

  hitchByProximity(loco: SimObject, track: Track): void {
    if (this.isLocomotive) return;
    this.track = track;
    this.hasEverBeenHitched = true;
    const close = this.carriageNear(this.obj);
    if (close === undefined) return;
    this.trailer = close.id;
    behaviours.get(close)?.hitchByProximity(loco, track);
  }

  // ── following the track ─────────────────────────────────────────────────────────────────────

  /** EA `FindPosByPathDistance`. With `setState` the car also learns where it is (tunnel, waiting in the wings, end of the line) and a locomotive reacts to stations. */
  private findPos(dist: number, setState: boolean): Vec3 {
    const track = this.track as Track;
    this.waitingInWings = false;
    let actual = dist;
    if (track.looping) {
      if (track.length > 0) {
        while (actual < 0) actual += track.length;
        while (actual > track.length) actual -= track.length;
      }
    } else if (dist < 0) {
      this.waitingInWings = true;
      actual = 0;
    } else {
      if (dist >= track.length) this.endOfLine = true;
      actual = Math.max(Math.min(track.length, dist), 0);
    }
    let pos: Vec3 = { x: 0, y: 0, z: 0 };
    const pts = track.points;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i] as TrackPoint;
      if (!(p.distanceFromFirst < actual)) continue;
      const next = pts[i + 1];
      if (next !== undefined && next.distanceFromFirst > actual) {
        if (setState) this.senseTrack(p);
        const diff = actual - p.distanceFromFirst;
        const dx = next.pos.x - p.pos.x;
        const dy = next.pos.y - p.pos.y;
        const dz = next.pos.z - p.pos.z;
        const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const k = len > 0 ? diff / len : 0;
        return { x: p.pos.x + dx * k, y: p.pos.y + dy * k, z: p.pos.z + dz * k };
      }
      pos = { ...p.pos };
    }
    return pos;
  }

  private senseTrack(p: TrackPoint): void {
    this.inTunnel = p.tunnel;
    if (!this.isLocomotive) return;
    const edge = this.currentPointHandle !== p.handle;
    if (!edge) return;
    this.currentPointHandle = p.handle;
    if (p.station) {
      this.conductor = 'applyBrakes';
      this.disembarkAtStop = false;
    } else if (p.disembark) {
      this.conductor = 'applyBrakes';
      this.disembarkAtStop = true;
    } else if (p.pingPong && this.conductorPull.specialHandle !== p.handle) {
      this.conductorPull.specialHandle = p.handle;
      this.conductor = 'applyBrakes';
      this.disembarkAtStop = false;
      this.conductorPull.direction = -this.conductorPull.direction;
    }
  }

  /** EA `updatePositionTrackDistance`: take the puller's speed and direction, sit one car length behind it on the track, face its hitch point. */
  private follow(puller: Pull, me: Pull): void {
    const track = this.track;
    if (track === null) return;
    const obj = this.obj;
    const r = obj.geometry.majorRadius;
    me.trackDistance = puller.trackDistance - r * 2;
    me.speed = puller.speed;
    me.direction = puller.direction;
    me.hitch = this.findPos(me.trackDistance, false);
    const car = this.findPos(me.trackDistance, true);
    const dirX = cos(obj.yaw);
    const dirY = sin(obj.yaw);
    const turnX = obj.pos.x - dirX * r;
    const turnY = obj.pos.y - dirY * r;
    const desired = atan2(puller.hitch.y - turnY, puller.hitch.x - turnX);
    // the car ends up at its track position plus its radius along the line to the hitch point in front, facing that point
    obj.pos.x = car.x + cos(desired) * r;
    obj.pos.y = car.y + sin(desired) * r;
    if (!this.inTunnel) obj.pos.z = this.world.services.terrain.heightAt(turnX, turnY);
    obj.yaw = desired;
  }

  private getPulled(info: Pull): void {
    this.wantsToBeLead = 0;
    if (this.track === null) return;
    this.conductorPull = copyPull(info);
    this.follow(info, this.myPull);
    const t = this.trailer === 0 ? undefined : behaviours.get(this.world.get(this.trailer) as SimObject);
    if (t !== undefined && this.world.get(this.trailer) !== undefined) t.getPulled(this.myPull);
    else {
      this.trailer = 0;
      if (this.endOfLine) this.world.destroy(this.obj.id);
    }
  }

  private disembark(): void {
    this.obj.slots.contain?.evacuate();
    const t = this.trailer === 0 ? undefined : this.world.get(this.trailer);
    if (t !== undefined) behaviours.get(t)?.disembark();
  }

  update(_ctx: UpdateContext): Sleep {
    const cfg = this.cfg;
    if (!this.trackDataLoaded && this.isLocomotive) {
      this.loadTrack();
      if (this.track !== null) this.createCarriages();
      this.trackDataLoaded = true;
    }
    if (this.track === null) return 1;
    const c = this.conductorPull;
    if (this.isLocomotive) {
      if (this.conductor === 'applyBrakes') {
        c.speed *= cfg.braking ?? 0.97;
        if (Math.abs(c.speed) < 0.1) {
          c.speed = 0;
          this.waitTimer = cfg.waitAtStationTicks ?? 0;
          this.conductor = 'waitAtStation';
          if (this.disembarkAtStop) {
            this.disembark();
            this.disembarkAtStop = false;
          }
        }
      } else if (this.conductor === 'waitAtStation') {
        this.waitTimer--;
        if (this.waitTimer <= 0) {
          this.conductor = 'accelerate';
          c.speed = 0.05 * c.direction;
        }
      } else if (this.conductor === 'accelerate') {
        c.speed += 0.02 * c.direction;
        c.speed *= cfg.acceleration ?? 1.03;
        const max = cfg.speedMax ?? 5;
        if (c.speed > max) c.speed = max;
        else if (c.speed < -max) c.speed = -max;
      }
    }
    if (this.wantsToBeLead > UNHITCH_TICKS) this.isLeadCarriage = true;
    if (this.isLeadCarriage) {
      if (this.conductor === 'coast') c.speed *= cfg.friction ?? 0.995;
      c.trackDistance += c.speed;
      const track = this.track;
      if (track.looping && track.length > 0) {
        while (c.trackDistance > track.length) c.trackDistance -= track.length;
        while (c.trackDistance < 0) c.trackDistance += track.length;
      }
      c.hitch = this.findPos(c.trackDistance, false);
      this.follow(c, this.myPull);
      const trailer = this.trailer === 0 ? undefined : this.world.get(this.trailer);
      const t = trailer === undefined ? undefined : behaviours.get(trailer);
      if (t !== undefined) t.getPulled(this.myPull);
      else {
        this.trailer = 0;
        if (this.endOfLine) this.world.destroy(this.obj.id);
      }
    } else {
      this.wantsToBeLead++;
    }
    return 1;
  }

  // ── hitting things ──────────────────────────────────────────────────────────────────────────

  onCollide(ctx: Ctx, other: SimObject): void {
    const obj = this.obj;
    const world = this.world;
    if (this.track === null || this.waitingInWings || this.endOfLine) return;
    if (this.sameTrain(other)) return;
    const them = behaviours.get(other);
    if (them !== undefined && them.isRailroad()) {
      if (this.isLocomotive) kill(world, other, obj);
      else if (this.isLeadCarriage) {
        kill(world, other, obj);
        kill(world, obj, obj);
      }
      return;
    }
    const kinds = other.template.kinds;
    if (kinds.includes('structure')) {
      // civilian buildings (a tunnel, a station) are left alone, a faction's are flattened
      if (kinds.includes('fsPower') || kinds.includes('fsFactory') || kinds.includes('fsBaseDefense') || kinds.includes('fsTechnology') || kinds.includes('rebuildHole')) {
        kill(world, other, obj);
        return;
      }
      return; // a station, a tunnel mouth: no physics to shove, so EA leaves it alone
    }
    if (other.slots.body === undefined) return;
    const speed = this.myPull.speed;
    const cfg = this.cfg;
    if (this.conductor === 'waitAtStation' && Math.abs(speed) < (cfg.runningGarrisonSpeedMax ?? 1)) return; // those boarding pass through unhindered
    if (other.containedBy === obj.id) return;
    const dx = other.pos.x - obj.pos.x;
    const dy = other.pos.y - obj.pos.y;
    const dz = other.pos.z - obj.pos.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const overlap = (obj.geometry.majorRadius + other.geometry.majorRadius - dist + 1) / 4;
    if (!kinds.includes('infantry') && dist > 0) {
      // shove a vehicle a quarter of the overlap out of the way
      other.pos.x += (dx / dist) * overlap;
      other.pos.y += (dy / dist) * overlap;
      other.pos.z += (dz / dist) * overlap;
    }
    if (this.conductor === 'waitAtStation' || (this.conductor === 'coast' && Math.abs(speed) < (cfg.runningGarrisonSpeedMax ?? 1)) || !this.isLocomotive) return;
    if (other.slots.body.health <= 0) return; // debris is run over, not shoved
    if (Math.abs(speed) >= (cfg.killSpeedMin ?? 1)) kill(world, other, obj);
    else {
      other.slots.body.attemptDamage(makeDamageInfo({ source: obj.id, sourcePlayer: obj.owner, damageType: 'crush', deathType: 'crushed', amount: Math.abs(speed) * 10 }));
    }
    void ctx;
  }

  private sameTrain(other: SimObject): boolean {
    const them = behaviours.get(other);
    return them !== undefined && them.track !== null && them.track === this.track;
  }

  writeHash(h: HashWriter): void {
    h.str(this.conductor);
    h.bool(this.waitingInWings);
    h.bool(this.endOfLine);
    h.bool(this.isLeadCarriage);
    h.u32(this.trailer);
    h.i32(this.wantsToBeLead);
    h.i32(this.waitTimer);
    h.f64(this.myPull.trackDistance);
    h.f64(this.myPull.speed);
    h.f64(this.conductorPull.trackDistance);
    h.f64(this.conductorPull.speed);
    h.f64(this.conductorPull.direction);
    h.f64(this.obj.pos.x);
    h.f64(this.obj.pos.y);
    h.f64(this.obj.pos.z);
    h.f64(this.obj.yaw);
  }
}

/** EA `Object::kill`: unresistable damage that cannot be survived. */
function kill(world: World, victim: SimObject, by: SimObject): void {
  const body = victim.slots.body;
  if (body !== undefined) body.attemptDamage(makeDamageInfo({ source: by.id, sourcePlayer: by.owner, damageType: 'unresistable', amount: Math.max(body.health, HUGE_DAMAGE_AMOUNT) }));
  else world.kill(victim.id, { damage: makeDamageInfo({ source: by.id, sourcePlayer: by.owner, damageType: 'unresistable', amount: 0 }), killer: by.id });
}

export const railroadFactory: ComponentFactory = {
  type: 'ai.railroad',
  phase: 'normal',
  status: 'partial',
  disabledTypesToProcess: 'all',
  create(obj: SimObject, config: unknown, ctx: CreateContext): Component {
    return new RailroadBehavior(moduleKey(obj, ctx, 'ai.railroad'), obj, ctx.world, (config ?? {}) as RailroadRuntimeConfig);
  },
};

export const railroadFactories: readonly ComponentFactory[] = [railroadFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(RailroadBehavior);
