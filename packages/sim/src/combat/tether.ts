// Owner: 2050 (FI-6b-3, docs/components/tether.md). `tether`: a link from a source object to an enemy target for a while, the Breaker's harpoon and (6b-4) the Vesper's Yank. Two parts:
//
//   - the ledger (`TetherLedger`, one per game, held on the combat runtime so it outlives its caster's component): `{ source, target, mode, until, leash, grounded, pull }` for each link that is
//     up now. `startTether` records one; the combat step (scheduler step 6) keeps each one and ends it when the source is gone, dead, disabled or no longer the target's enemy, when the target is
//     gone, dead or inside a container, when the target is farther than `leash` from the source, or at `until`. The ledger is saved with the runtime and is hashed only while it holds a link, so a
//     world that never tethers hashes as before.
//   - the `tether` component (the power): an object power served by `specialPower`. Its verdict (`targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI alike)
//     takes a visible enemy of the right kinds within `range`. Mode `pin` links a ground object as `pin` and a helicopter as `dragDown`; mode `pull` links an infantry unit as `pull`.
//
// What a link does to its target, each tick: `pin` caps the speed of every locomotor at 0 (the object cannot move; its weapons are untouched and no `held` disable is used, so it still fires);
// `dragDown` holds the helicopter down (the jet controller drops every order, `holdDown`) and lands it with the controller's `landAt` (forced: a helicopter whose config does not name
// `fieldLanding` comes down too), and it takes off again when the link ends if the link landed it; `pull` moves the target toward the source by `pull` units a tick (no faster than it is far),
// capped like a pin, until it stands against the source or the next step is a point it cannot stand on.
//
// `auto` (6c-11, the Fray's Snare Post): a tether with no power slot. Every `auto` ticks, when its reload is over and the object is finished and not disabled, the component links the nearest visible enemy ground
// object that carries one of `anyKinds` within `range` (an aircraft is never taken: a post cannot drag one down), and then waits `reloadSeconds` before it may link again. The nearest is by squared distance, ties to the
// lower id. A post with nothing to link changes nothing, so the logic RNG stream stays where it was.
//
// No random draw: links are kept in the order they were made, every scan runs in the world's ascending id order and distances are compared squared (the one square root is the length of a pull step).

import type { TetherConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PowerSlot, PowerTarget, SimObject, Sleep, Vec2, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { jetControlOf, legalLandingSpot } from '../ai/jet';
import type { LocomotionImpl } from '../move/locomotion';
import { groundHeight, placeObject } from '../ocl/runtime';
import { pathfinderOf } from '../construction/queries';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { boundingCircleRadius } from '../spatial/geometry';
import { legalSpot } from '../spatial/teleport';
import { moduleKey } from './slots';

export type TetherMode = 'pin' | 'dragDown' | 'pull';
const MODE_BYTE: Record<TetherMode, number> = { pin: 0, dragDown: 1, pull: 2 };

/** How far from a dragged helicopter the landing spot is searched. */
const DRAG_SEARCH = 60;
/** The gap a pulled unit stops short of its source's edge. */
const PULL_GAP = 4;

interface Link {
  source: ObjectId;
  target: ObjectId;
  mode: TetherMode;
  until: number;
  leash: number;
  /** `dragDown`: this link's own `landAt` put the helicopter down (a helicopter that was already down is not lifted when the link ends). */
  grounded: boolean;
  /** `pull`: units a tick. */
  pull: number;
}

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

function anyDisabled(o: SimObject): boolean {
  for (let i = 0; i < o.disabled.length; i++) if ((o.disabled[i] ?? 0) !== 0) return true;
  return false;
}

function sq2(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function pin(obj: SimObject, on: boolean): void {
  const loco = obj.slots.locomotion as LocomotionImpl | undefined;
  if (loco === undefined) return;
  for (const l of loco.set.locomotors) l.pinSpeed(on);
}

export class TetherLedger {
  /** In the order the links were made. */
  private links: Link[] = [];

  get size(): number {
    return this.links.length;
  }

  /** Whether `target` is tethered now. */
  has(target: ObjectId): boolean {
    return this.links.some((l) => l.target === target);
  }

  /** The link on `target`, if there is one. */
  of(target: ObjectId): { readonly source: ObjectId; readonly mode: TetherMode; readonly until: number; readonly leash: number } | undefined {
    return this.links.find((l) => l.target === target);
  }

  /** The number of links `source` holds. */
  heldBy(source: ObjectId): number {
    let n = 0;
    for (const l of this.links) if (l.source === source) n++;
    return n;
  }

  add(link: Link): void {
    this.links.push(link);
  }

  /** Keeps every link, ends the ones whose time or reach is over, and applies the rest (the combat step, scheduler step 6). */
  step(world: World): void {
    for (const l of [...this.links]) {
      if (!this.links.includes(l)) continue;
      if (!keep(world, l)) this.finish(world, l);
    }
  }

  /** Ends every link `source` holds (it died). */
  endBySource(world: World, source: ObjectId): void {
    for (const l of [...this.links]) if (l.source === source) this.finish(world, l);
  }

  private finish(world: World, l: Link): void {
    this.links = this.links.filter((x) => x !== l);
    release(world, l);
  }

  writeHash(h: HashWriter): void {
    if (this.links.length === 0) return;
    h.u32(this.links.length);
    for (const l of this.links) {
      h.u32(l.source);
      h.u32(l.target);
      h.u8(MODE_BYTE[l.mode]);
      h.u32(l.until);
      h.f64(l.leash);
      h.bool(l.grounded);
      h.f64(l.pull);
    }
  }
}

/** The ledger of the world's combat service, or undefined when the world has a stand-in combat service without one. */
export function tethersOf(world: World): TetherLedger | undefined {
  return (world.services.combat as { runtime?: { tethers?: TetherLedger } }).runtime?.tethers;
}

/** Whether the link still stands this tick; when it does, applies its effect to the target. */
function keep(world: World, l: Link): boolean {
  const src = world.get(l.source);
  const tgt = world.get(l.target);
  if (src === undefined || tgt === undefined || dead(src) || dead(tgt)) return false;
  if (anyDisabled(src) || src.containedBy !== null || tgt.containedBy !== null) return false;
  if (world.relationship(src.owner, tgt.owner) !== 'enemies') return false;
  if (world.tick >= l.until) return false;
  if (sq2(src.pos, tgt.pos) > l.leash * l.leash) return false;
  switch (l.mode) {
    case 'pin':
      pin(tgt, true);
      return true;
    case 'dragDown':
      return dragDown(world, l, tgt);
    case 'pull':
      pin(tgt, true);
      return pull(world, l, src, tgt);
  }
}

function dragDown(world: World, l: Link, tgt: SimObject): boolean {
  const control = jetControlOf(tgt);
  if (control === undefined) return false;
  control.holdDown(true);
  if (!control.isFieldLanded() && !control.isFieldLanding() && control.canFieldLand(true)) {
    const spot = legalLandingSpot(world, tgt, tgt.pos, DRAG_SEARCH);
    if (spot !== null && control.landAt(spot, true)) l.grounded = true;
  }
  return true;
}

/** One step of the pull. False when the target stands against the source or the next point is one it cannot stand on. */
function pull(world: World, l: Link, src: SimObject, tgt: SimObject): boolean {
  const stop = boundingCircleRadius(src.geometry) + boundingCircleRadius(tgt.geometry) + PULL_GAP;
  const dx = src.pos.x - tgt.pos.x;
  const dy = src.pos.y - tgt.pos.y;
  const d2 = dx * dx + dy * dy;
  if (d2 <= stop * stop) return false;
  const dist = Math.sqrt(d2);
  const step = Math.min(l.pull, dist - stop);
  const to = { x: tgt.pos.x + (dx / dist) * step, y: tgt.pos.y + (dy / dist) * step };
  if (legalSpot(world, tgt, to) === null) return false; // the first blocked point: it stays where it is
  tgt.slots.ai?.clearQueue?.();
  tgt.slots.ai?.stop();
  tgt.slots.locomotion?.clearGoal();
  pathfinderOf(world)?.releaseGoal(tgt);
  tgt.slots.physics?.scrub();
  placeObject(world, tgt, to.x, to.y, tgt.layer === 'ground' ? groundHeight(world, to.x, to.y) : tgt.pos.z);
  return true;
}

/** What ends with a link: the speed cap goes, the hold goes, and a helicopter the link brought down lifts again. */
function release(world: World, l: Link): void {
  const tgt = world.get(l.target);
  if (tgt === undefined || dead(tgt)) return;
  if (l.mode === 'dragDown') {
    const control = jetControlOf(tgt);
    if (control === undefined) return;
    control.holdDown(false);
    if (l.grounded && control.isFieldLanded()) control.takeOff();
    return;
  }
  pin(tgt, false);
}

/**
 * Links `source` to `target` for `ticks` ticks. False when it cannot be done: either is gone or dead, the target is already tethered, or a `dragDown` target is not a helicopter. The caller has
 * judged the target (the component's verdict); this only records the link and applies its first tick.
 */
export function startTether(world: World, source: SimObject, target: SimObject, mode: TetherMode, ticks: number, leash: number, pullPerTick = 0): boolean {
  const ledger = tethersOf(world);
  if (ledger === undefined || dead(source) || dead(target) || source.id === target.id || ledger.has(target.id)) return false;
  if (mode === 'dragDown' && jetControlOf(target) === undefined) return false;
  const link: Link = { source: source.id, target: target.id, mode, until: world.tick + Math.max(1, ticks), leash, grounded: false, pull: pullPerTick };
  ledger.add(link);
  keep(world, link); // the first tick of the effect: a pin holds at once, a drag begins to land
  return true;
}

/** The tether component of an object, or undefined. */
export function tetherOf(o: SimObject): TetherBody | undefined {
  return o.components.find((c): c is TetherBody => c.type === 'tether');
}

export class TetherBody implements Component, SpecialPowerUpdate {
  readonly type = 'tether';
  /** `auto`: the tick before which the post may not link again (0 until it first links; hashed only for an `auto` tether). */
  private readyAt = 0;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: TetherConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** Whether the caster may press at all now: alive, free, finished and not disabled. */
  private ready(): boolean {
    const o = this.obj;
    return o.containedBy === null && !dead(o) && !hasStatus(o.status, 'underConstruction') && !anyDisabled(o);
  }

  /** The mode a link on `t` would have, or null when `t` is not a legal target of this power's mode. */
  private modeFor(t: SimObject): TetherMode | null {
    if (this.cfg.mode === 'pull') return 'pull';
    if (t.layer !== 'air') return 'pin';
    const control = jetControlOf(t);
    if (control === undefined || control.cfg.needsRunway) return null; // an aircraft that needs a runway cannot be brought down
    if (!control.isFieldLanded() && legalLandingSpot(this.world, t, t.pos, DRAG_SEARCH) === null) return null;
    return 'dragDown';
  }

  /** The verdict the sim, the control bar and the AI share for this power's object target: null when `target` may be tethered now. */
  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { world, obj, cfg } = this;
    if (!this.ready() || target.obj === undefined) return 'invalidTarget';
    const t = world.get(target.obj);
    if (t === undefined || dead(t) || t.id === obj.id || t.containedBy !== null) return 'invalidTarget';
    if (hasStatus(t.status, 'underConstruction') || t.constructionPercent !== -1) return 'invalidTarget';
    if (t.owner === 0 || world.relationship(obj.owner, t.owner) !== 'enemies') return 'invalidTarget';
    const kinds = t.template.kinds;
    if (cfg.anyKinds.length > 0 && !cfg.anyKinds.some((k) => kinds.includes(k))) return 'invalidTarget';
    for (const k of cfg.excludeKinds) if (kinds.includes(k)) return 'invalidTarget';
    if (sq2(obj.pos, t.pos) > cfg.range * cfg.range) return 'invalidTarget';
    if (!world.vision.isVisible(obj.owner, t)) return 'invalidTarget';
    if (tethersOf(world)?.has(t.id) !== false) return 'invalidTarget';
    return this.modeFor(t) === null ? 'invalidTarget' : null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj, cfg } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const t = world.get(target.obj as ObjectId) as SimObject;
    const mode = this.modeFor(t) as TetherMode;
    if (!startTether(world, obj, t, mode, Math.round(cfg.seconds * TICKS_PER_SECOND), cfg.leash, cfg.pullSpeed / TICKS_PER_SECOND)) return false;
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  update(): Sleep {
    const { world, obj, cfg } = this;
    const period = cfg.auto ?? 0;
    if (period <= 0) return SLEEP_FOREVER;
    if (world.tick < this.readyAt || dead(obj)) return period;
    if (!this.ready()) return period;
    const spot = { x: obj.pos.x, y: obj.pos.y, z: 0 };
    const near = world.services.partition
      .inRange(spot, cfg.range, 'center2d', (t: SimObject) => t.layer !== 'air' && this.targetVerdict('', { obj: t.id }) === null)
      .sort((a, b) => sq2(obj.pos, a.pos) - sq2(obj.pos, b.pos) || a.id - b.id);
    const t = near[0];
    if (t === undefined) return period;
    if (startTether(world, obj, t, 'pin', Math.round(cfg.seconds * TICKS_PER_SECOND), cfg.leash, 0)) this.readyAt = world.tick + Math.round((cfg.reloadSeconds ?? 0) * TICKS_PER_SECOND);
    return period;
  }

  /** Its caster's death frees every link it holds, in the tick it dies. */
  onDie(_ctx: Ctx, _info: DeathInfo): void {
    tethersOf(this.world)?.endBySource(this.world, this.obj.id);
  }

  writeHash(h: HashWriter): void {
    if ((this.cfg.auto ?? 0) > 0 && this.readyAt !== 0) h.u32(this.readyAt); // the ledger is the combat runtime's; only an auto tether's reload is the component's own
  }
}

export const tetherFactory: ComponentFactory = {
  type: 'tether',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new TetherBody(moduleKey(obj, ctx, 'tether'), obj, config as TetherConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const tetherFactories: readonly ComponentFactory[] = [tetherFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The ledger's links are its own state and are saved; the component holds none.
persistClasses(TetherLedger, TetherBody);
