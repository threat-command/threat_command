// 2050 locomotion audio follows the last two applied snapshots, never orders or interpolated render poses.
import type { AudioCue } from '@threat-command/client/audio/cues';
import type { LocomotorEntryV0, ObjectEntryV0 } from '@threat-command/packs';
import { TICKS_PER_SECOND } from '@threat-command/sim';
import type { RulesFiles } from '../data/gameData';
import type { Pose, SnapshotStore } from '../sim/snapshotStore';

type Profile = { event: string; cruise: number };
const START = 3; // world units/s: reject jitter and the final slow drift on stopping
const KEEP = 1.5;
const SWEEP_MS = 125;
const STALE_MS = 350; // tolerate quarter-speed snapshots (about 133 ms apart)
type MotionPose = Pick<Pose, 'id' | 'template' | 'x' | 'y' | 'z' | 'airborne' | 'construction' | 'dead' | 'ghost' | 'contained' | 'masked' | 'obscured'>;
type MotionFrame = Pick<SnapshotStore, 'cur' | 'prev' | 'tick' | 'previousTick'>;

// The ruleset gives every hovering aircraft the same `hover` appearance and Bison, Ferry, Mantis and Stratos share Loco_Hover, so
// nothing in the data says which are rotor-driven. The skin briefs do: the Bison is a twin-rotor helicopter and the Ferry a tiltrotor.
// The Mantis (ducted fans), Stratos (emitter node), Kite, SwarmDrone and DroneCloudSwarm stay on the thruster loop, MoveHover.
export const ROTORCRAFT: ReadonlySet<string> = new Set(['u2050.Bison', 'u2050.Ferry']);

export function movementProfiles(rules: RulesFiles): ReadonlyMap<string, Profile> {
  const locos = new Map((rules['locomotors']?.entries as LocomotorEntryV0[] | undefined)?.map((l) => [l.id, l]));
  const result = new Map<string, Profile>();
  for (const o of (rules['objects']?.entries ?? []) as ObjectEntryV0[]) {
    if (!o.id.startsWith('u2050.') || o.kinds.some((k) => k === 'projectile' || k === 'smallMissile' || k === 'structure')) continue;
    const ref = o.locomotorSets.find((s) => s.set === 'normal')?.refs[0];
    const loco = ref === undefined ? undefined : locos.get(ref);
    if (loco === undefined || !Number.isFinite(loco.speed) || loco.speed <= 0) continue;
    const event = loco.appearance === 'fourWheels' ? 'MoveWheeled'
      : loco.appearance === 'treads' ? 'MoveTracked'
      : loco.appearance === 'twoLegs' ? (o.kinds.includes('machine') ? 'MoveMechanicalSteps' : 'MoveInfantrySteps')
      : loco.appearance === 'wings' ? 'MoveJet'
      : loco.appearance === 'hover' ? (ROTORCRAFT.has(o.id) ? 'MoveRotor' : 'MoveHover') : null;
    if (event !== null) result.set(o.id, { event, cruise: loco.speed });
  }
  return result;
}

const visible = (o: MotionPose): boolean => o.construction === -1 && !o.dead && !o.ghost && !o.contained && !o.masked && !o.obscured;

export class MovementLoops {
  private readonly active = new Set<number>();
  private readonly moving = new Set<number>();
  private lastFrame: MotionFrame['cur'] | null = null;
  private sampled = false;
  private frameSeenAt = -Infinity;
  private lastSweep = -Infinity;
  private lastTick = -1;
  private resumeAfter: number | null = null;

  constructor(private readonly profiles: ReadonlyMap<string, Profile>) {}

  /** No repeated tick is treated as motion. Pausing, seeking or replacing a world requires a new continuous pair. */
  update(frame: MotionFrame, now: number, running: boolean): readonly AudioCue[] {
    const changed = frame.cur !== this.lastFrame;
    if (!changed && running && this.active.size === 0 && this.sampled) return [];
    const out: AudioCue[] = [];
    const stop = (id: number): void => { this.active.delete(id); out.push({ name: 'loop.stop', object: id, movement: true, priority: 0 }); };
    const step = frame.tick - frame.previousTick;
    if (!running || frame.tick < this.lastTick || step !== 1) {
      for (const id of this.active) stop(id);
      this.resumeAfter = frame.tick;
      this.lastTick = frame.tick;
      this.lastSweep = -Infinity;
      return out;
    }
    this.lastTick = frame.tick;
    if (this.resumeAfter !== null && frame.previousTick < this.resumeAfter) return out;
    this.resumeAfter = null;
    if (changed) {
      this.lastFrame = frame.cur;
      this.frameSeenAt = now;
      this.sampled = false;
      // A vanished or contained unit stops immediately, even between the throttled sweeps.
      for (const id of this.active) {
        const o = frame.cur.get(id);
        if (o === undefined || !visible(o) || frame.prev.get(id)?.template !== o.template) stop(id);
      }
    }
    if (now - this.frameSeenAt >= STALE_MS) {
      for (const id of this.active) stop(id);
      this.sampled = true;
    }
    if (this.sampled || now - this.lastSweep < SWEEP_MS) return out;
    this.lastSweep = now;
    this.sampled = true;
    this.moving.clear();
    for (const o of frame.cur.values()) {
      const profile = this.profiles.get(o.template);
      if (profile === undefined || !visible(o)) continue;
      const p = frame.prev.get(o.id);
      if (p === undefined || p.template !== o.template || !visible(p)) continue;
      // Wings/turbines may be taxiing. Infantry jumping or being flung do not make footfalls.
      if (o.airborne && (profile.event === 'MoveInfantrySteps' || profile.event === 'MoveMechanicalSteps')) continue;
      const speed = Math.hypot(o.x - p.x, o.y - p.y, o.airborne ? o.z - p.z : 0) * TICKS_PER_SECOND;
      const ongoing = this.active.has(o.id);
      if (!Number.isFinite(speed) || speed < (ongoing ? KEEP : START) || speed > Math.max(120, profile.cruise * 3)) continue; // teleport/snapshot discontinuity
      const rate = 0.75 + 0.45 * Math.min(1, speed / profile.cruise);
      this.moving.add(o.id);
      this.active.add(o.id);
      out.push({ name: ongoing ? 'loop.move' : 'loop.start', object: o.id, variant: profile.event, at: { x: o.x, y: o.y }, movement: true, rate, priority: 0 });
    }
    for (const id of this.active) if (!this.moving.has(id)) stop(id);
    return out;
  }
}
