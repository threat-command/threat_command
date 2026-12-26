// The two latest snapshots and the interpolation between them (plan 11.2). Pure: no Babylon, no DOM, no worker.
import { CONDITION_WORDS, conditionBit } from '@threat-command/packs/sim';
import {
  CONSTRUCTION_COMPLETE, SNAPSHOT_FLAG_AFLAME, SNAPSHOT_FLAG_AIRBORNE, SNAPSHOT_FLAG_CONTAINED, SNAPSHOT_FLAG_DEAD, SNAPSHOT_FLAG_DETECTED, SNAPSHOT_FLAG_SELECTABLE, SNAPSHOT_FLAG_UNDERPOWERED,
  SNAPSHOT_FLAG_MASKED, SNAPSHOT_SIGHT_GHOST, SNAPSHOT_SIGHT_OBSCURED, VETERANCY_LEVELS, unpackGather,
} from '@threat-command/sim';
import type { GatherMode, PlayerBlock, ShroudGrid, Snapshot } from '@threat-command/sim';
import { unpackHeat, type HeatState } from '@threat-command/client/ui/heatModel';

/** The `heat` field of a pose: present only for an object that carries heat (byte 0 is none). */
const heatOf = (byte: number): { heat?: HeatState } => { const h = unpackHeat(byte); return h === null ? {} : { heat: h }; };

/** One object as the last snapshot described it. `conditions` is a copy: the snapshot buffers are reused. */
export interface Pose {
  id: number;
  template: string;
  owner: number;
  x: number; y: number; z: number;
  yaw: number;
  turretYaw: [number, number];
  turretPitch: [number, number];
  conditions: Uint32Array;
  health: number;
  veterancy: string;
  dead: boolean;
  airborne: boolean;
  // Milestone 5 (snapshot v2)
  /** `CONSTRUCTION_COMPLETE` (-1) when finished, 0..100 while being built, below -1 while being sold. */
  construction: number;
  underpowered: boolean;
  contained: boolean;
  selectable: boolean;
  // Milestone 6 (snapshot v3)
  /** A last-seen picture of a structure in the fog, not the live object: drawn desaturated, not selectable, never given a health bar. */
  ghost: boolean;
  /** 0..255 opacity of the viewer's own stealthed object; 0 for everything else. */
  stealthOpacity: number;
  aflame: boolean;
  // Milestone 6b (snapshot v4)
  /** Occupants of a garrisoned building (0 for everything else). */
  garrison: number;
  /** An enemy stealthed object the viewer's detectors currently see (an undetected one is not in the snapshot at all). */
  detected: boolean;
  // GLA milestone (snapshot v5)
  /** A hole while its worker rebuilds the building (`masked`): not drawn, not selectable. Only its owner is sent it. */
  masked: boolean;
  /**
   * What a disguised object is drawn as and in whose colour: the disguise template and `disguisePlayer`. For an enemy viewer `template` and `owner` ARE the disguise already (the
   * sim never sends the true ones); for the owner and its allies they stay true and this says what to draw. Null for an object that is not disguised.
   */
  disguise: { template: string; player: number } | null;
  // Supply visuals (snapshot v6)
  /** The boxes a truck or Chinook carries, or the boxes left in a warehouse; 0 for everything else. */
  supply: number;
  /** What the object is doing at a supply dock: `gather` (a box is hoisted by the end of the interval), `deliver` (the load is lowered and released by the end), or null; and how far through the interval it is. */
  gatherMode: GatherMode | null;
  gatherProgress: number;
  // 2050 K3 (snapshot v8)
  /** One of the viewer's own units with no order in hand (`snapshot/idle.ts`); absent or false for everything else, and for every enemy. */
  idle?: boolean;
  // Wreck art (snapshot v11)
  /** For a 2050 wreck: the template that died there and its owner, so the layer draws that unit's own burnt-out art (`wreck:<template>`); absent or null for everything else and for a wreck with none recorded. */
  deadTemplate?: string | null;
  deadOwner?: number;
  // 2050 open map (docs/plans/base-shield.md)
  /** Under an enemy base shield with none of the viewer's units near (`sight` 2): drawn blurred, with no health bar, ring, tooltip or pick; the sim refuses it as a new target. Absent or false for everything else. */
  obscured?: boolean;
  // Kiln's heat (snapshot v9)
  /** An object with Kiln's `heat`: the share of its cap and whether it is overheated (`unpackHeat`); absent for everything else. */
  heat?: HeatState;
  // The Hush's silence (snapshot v12)
  /** Silenced by an Argent Hush's pulse: the whole seconds left of the silence (no unit ability, no aura until it ends); absent for an object that is not silenced. */
  silenced?: number;
}

const SOLD_BIT = conditionBit('sold');
const DAMAGED_BIT = conditionBit('damaged');
const REALLY_DAMAGED_BIT = conditionBit('reallyDamaged');
const bitSet = (w: Uint32Array, b: number): boolean => (((w[b >> 5] ?? 0) >>> (b & 31)) & 1) === 1;
const clearBitIn = (w: Uint32Array, b: number): void => { w[b >> 5] = (w[b >> 5] ?? 0) & ~(1 << (b & 31)); };

export function posesOf(s: Snapshot): Map<number, Pose> {
  const out = new Map<number, Pose>();
  for (let i = 0; i < s.count; i++) {
    const flags = s.flags[i] ?? 0;
    const conditions = new Uint32Array(CONDITION_WORDS);
    for (let w = 0; w < CONDITION_WORDS; w++) conditions[w] = s.conditions[i * CONDITION_WORDS + w] ?? 0;
    const construction = s.construction[i] ?? CONSTRUCTION_COMPLETE;
    // A structure being built shows no damage look. EA `ActiveBody::setCorrectDamageState` (`ActiveBody.cpp:1235-1245`) skips `evaluateVisualCondition` while the object is
    // under construction ("we just don't have all the art states for that during buildup"): it starts at one hit point, so without this its damaged / reallyDamaged
    // models and their fire and smoke particle systems switched on. The sim keeps the state (it is logic: garrison, repair); only what the client draws is held back.
    // (A sold structure is no longer "under construction" in EA, so it keeps its look.)
    if (construction !== CONSTRUCTION_COMPLETE && construction < 100 && !bitSet(conditions, SOLD_BIT)) {
      clearBitIn(conditions, DAMAGED_BIT);
      clearBitIn(conditions, REALLY_DAMAGED_BIT);
    }
    out.set(s.id[i] as number, {
      id: s.id[i] as number,
      template: s.templateTable[s.template[i] as number] ?? '',
      owner: s.owner[i] as number,
      x: s.pos[i * 3] as number, y: s.pos[i * 3 + 1] as number, z: s.pos[i * 3 + 2] as number,
      yaw: s.yaw[i] as number,
      turretYaw: [s.turretYaw[i * 2] as number, s.turretYaw[i * 2 + 1] as number],
      turretPitch: [s.turretPitch[i * 2] as number, s.turretPitch[i * 2 + 1] as number],
      conditions,
      health: s.health[i] as number,
      veterancy: VETERANCY_LEVELS[s.veterancy[i] as number] ?? 'regular',
      dead: (flags & SNAPSHOT_FLAG_DEAD) !== 0,
      airborne: (flags & SNAPSHOT_FLAG_AIRBORNE) !== 0,
      construction,
      underpowered: (flags & SNAPSHOT_FLAG_UNDERPOWERED) !== 0,
      contained: (flags & SNAPSHOT_FLAG_CONTAINED) !== 0,
      selectable: (flags & SNAPSHOT_FLAG_SELECTABLE) !== 0,
      // older test snapshots have no sight array: every object is then a live one
      ghost: (s.sight?.[i] ?? 0) === SNAPSHOT_SIGHT_GHOST,
      stealthOpacity: s.stealthOpacity?.[i] ?? 0,
      aflame: (flags & SNAPSHOT_FLAG_AFLAME) !== 0,
      garrison: s.garrison?.[i] ?? 0,
      detected: (flags & SNAPSHOT_FLAG_DETECTED) !== 0,
      masked: (flags & SNAPSHOT_FLAG_MASKED) !== 0,
      disguise: (s.disguiseTemplate?.[i] ?? 0) === 0 ? null : { template: s.templateTable[(s.disguiseTemplate?.[i] ?? 1) - 1] ?? '', player: s.disguisePlayer?.[i] ?? 0 },
      supply: s.supply?.[i] ?? 0,
      gatherMode: unpackGather(s.gather?.[i] ?? 0).mode,
      gatherProgress: unpackGather(s.gather?.[i] ?? 0).progress,
      idle: (s.idle?.[i] ?? 0) === 1,
      deadTemplate: (s.deadTemplate?.[i] ?? 0) === 0 ? null : s.templateTable[(s.deadTemplate?.[i] ?? 1) - 1] ?? null,
      deadOwner: s.deadOwner?.[i] ?? 0,
      ...((s.sight?.[i] ?? 0) === SNAPSHOT_SIGHT_OBSCURED ? { obscured: true } : {}),
      ...((s.silence?.[i] ?? 0) > 0 ? { silenced: s.silence?.[i] as number } : {}),
      ...heatOf(s.heat?.[i] ?? 0),
    });
  }
  return out;
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Interpolates angles the short way round. */
export function lerpAngle(a: number, b: number, t: number): number {
  const TAU = Math.PI * 2;
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return a + d * t;
}

/** The pose to draw at `alpha` (0 = previous tick, 1 = current). An object new this tick is drawn where it is. */
export function blendPose(prev: Pose | undefined, cur: Pose, alpha: number): Pose {
  if (!prev || alpha >= 1) return cur;
  const t = Math.max(0, alpha);
  return {
    ...cur,
    x: lerp(prev.x, cur.x, t), y: lerp(prev.y, cur.y, t), z: lerp(prev.z, cur.z, t),
    yaw: lerpAngle(prev.yaw, cur.yaw, t),
    turretYaw: [lerpAngle(prev.turretYaw[0], cur.turretYaw[0], t), lerpAngle(prev.turretYaw[1], cur.turretYaw[1], t)],
    turretPitch: [lerp(prev.turretPitch[0], cur.turretPitch[0], t), lerp(prev.turretPitch[1], cur.turretPitch[1], t)],
    // the gather progress is a byte per tick: eased between two ticks of the same interval (it starts over at the next one, which is drawn as it is)
    gatherProgress: cur.gatherMode !== null && cur.gatherMode === prev.gatherMode && cur.gatherProgress >= prev.gatherProgress ? lerp(prev.gatherProgress, cur.gatherProgress, t) : cur.gatherProgress,
  };
}

export class SnapshotStore {
  prev = new Map<number, Pose>();
  cur = new Map<number, Pose>();
  /** The player blocks of the latest snapshot (money, power, radar, rank), indexed by player. */
  players: readonly PlayerBlock[] = [];
  /** The viewer's latest shroud grid (the encoder sends one only when a cell changed) and a counter that moves whenever it did. */
  shroud: ShroudGrid | null = null;
  shroudRev = 0;
  tick = 0;
  previousTick = -1;
  private curTime = 0;
  private tickDuration = 1000 / 30;
  private seen = false;

  reset(): void {
    this.prev = new Map();
    this.cur = new Map();
    this.players = [];
    this.shroud = null;
    this.shroudRev++;
    this.tick = 0;
    this.curTime = 0;
    this.tickDuration = 1000 / 30;
    this.seen = false;
  }

  ingest(snapshot: Snapshot, nowMs: number): void {
    this.prev = this.cur;
    this.cur = posesOf(snapshot);
    this.players = snapshot.players;
    // the stateful decoder keeps the latest grid in `shroudGrid`; `shroud` is set only on the snapshot that carried a new one
    if (snapshot.shroud !== null && snapshot.shroud !== undefined) {
      this.shroud = { ...snapshot.shroud, cells: snapshot.shroud.cells.slice() };
      this.shroudRev++;
    }
    if (this.seen) this.tickDuration = Math.min(250, Math.max(8, nowMs - this.curTime));
    this.curTime = nowMs;
    this.previousTick = this.seen ? this.tick : -1;
    this.tick = snapshot.tick;
    this.seen = true;
  }

  alpha(nowMs: number): number {
    return Math.min(1, Math.max(0, (nowMs - this.curTime) / this.tickDuration));
  }

  /** How long a tick lasts on the wall clock: the interval between the two latest snapshots (clamped 8..250 ms), the cadence a still queue is told by. */
  get tickMs(): number { return this.tickDuration; }

  /** Every object, blended for `nowMs`, in ascending id. */
  frame(nowMs: number): Pose[] {
    const a = this.alpha(nowMs);
    return [...this.cur.values()].sort((p, q) => p.id - q.id).map((c) => blendPose(this.prev.get(c.id), c, a));
  }
}
