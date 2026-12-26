// Owner: 2050 generals track, slice L4 (docs/components/strike-corridor.md). `power.strikeCorridor` and `strikeRun`: the Skyward capstone Strike Corridor (solar.io, 2026-12-12: "three Comets bomb along a
// line you draw"). The power's target is the line the `specialPower` command already carries, `pos` (A) to `to` (B); the button takes it as `needTargetLine:<max>`.
//
//   press     the host (a structure) makes `count` aircraft of `template` for the caster's owner on the line's own track behind A, where the straight line back from A leaves the map, one every
//             `stepTicks`, each turned along the line (`StrikeRun.begin` gives it the line and its place in the flight). They come in off the edge the line points away from and fly it straight, so
//             there is no turn to fly and the player can read the approach off the line it drew. The aircraft are not the player's: no command set, not selectable, and the `lineRun` status
//             refuses orders (`World.applyCommand`).
//   bombs     the points lie every `spacing` along the line from A (A, A + spacing, ... up to B). Aircraft k takes points k, k + count, k + 2 count, ... so three aircraft in trail strew one strip. A
//             bomb falls the moment the aircraft's progress along the line reaches its point, and the blast is centred on that point whatever the aircraft's own track (the Comet's line run rule).
//   cover     the aircraft carry `dropCover` (docs/components/drop-cover.md): from their first tick until their first bomb leaves they cannot be targeted or damaged, then they are ordinary targets until
//             they leave or die. There is no other damage refusal: the Comet's own line run uses the same rule (`lineRun.ts`).
//   leave     the aircraft flies on along the line to where it leaves the map, and is removed there (`World.destroy`), or after `RUN_MAX_TICKS` wherever it is.
//   verdict   (`powerTargetVerdict`: the control bar, the sim and the AI alike) the host alive, finished, not disabled, not in a container; the template exists; no object target; both ends finite
//             numbers on the map; the line at least `minLength` and at most `maxLength` long. A longer line is REFUSED, not clipped (the client clamps its preview to the maximum). A refused press starts
//             nothing and spends nothing. Sight is not needed: a line may be drawn over ground the player has not seen.
//   end       the host's death cancels the aircraft not yet made; those made fly on. Presses are kept as a list, so nothing depends on the reload keeping two apart.
//   restore   a checkpoint's runs are checked as the load writes them in (`checkRuns`): a run whose count or index does not fit, or whose fields are not finite, refuses the checkpoint.
//
// No random draw; square roots, comparisons and `dmath.atan2` only. State (saved, hashed only while a press or an aircraft's run is under way): the host's presses, and each aircraft's line,
// place in the flight, next bomb and exit point.

import type { StrikeCorridorConfig, StrikeRunConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, HashWriter, PowerSource, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus, setStatus } from '../core/status';
import { atan2 } from '../math/dmath';
import { groundHeight } from '../ocl/runtime';
import { PersistError } from '../persist/codec';
import { persistClasses, persistTransient } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey, weaponsOf } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;
const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
const finite = (...v: unknown[]): boolean => v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** The longest an aircraft may fly (40 s): one that has not left the map by then is removed where it is. */
const RUN_MAX_TICKS = 1200;
/** Within this of its exit point an aircraft is gone. */
const EXIT_WITHIN = 60;
/** How high above the ground the aircraft enter (the locomotor's own height, so they do not climb or sink). */
const ENTRY_HEIGHT = 100;

/** The line an aircraft is given: its start, unit direction and length, the distance between bomb points, and the aircraft's place (`index` of `of`) in the flight. */
export interface StrikeLine { ax: number; ay: number; ux: number; uy: number; len: number; spacing: number; index: number; of: number }

// persist: shell - filled by the component's constructor, so a load's rebuilt object registers its own
const runs = new WeakMap<SimObject, StrikeRun>();

/** The `strikeRun` component of an object, or undefined. */
export function strikeRunOf(obj: SimObject): StrikeRun | undefined {
  return runs.get(obj);
}

/** How many bomb points a line of `len` has at `spacing`: A, then one every `spacing`, the last at or before B. */
export function strikePoints(len: number, spacing: number): number {
  return Math.floor(len / spacing + 1e-9) + 1;
}

/** Where the ray from (px, py) along the unit direction (ux, uy) leaves the map extent. */
function edgeAlong(world: World, px: number, py: number, ux: number, uy: number): { x: number; y: number } {
  const { lo, hi } = world.map.extent;
  let t = Number.POSITIVE_INFINITY;
  if (ux > 0) t = Math.min(t, (hi.x - px) / ux);
  else if (ux < 0) t = Math.min(t, (lo.x - px) / ux);
  if (uy > 0) t = Math.min(t, (hi.y - py) / uy);
  else if (uy < 0) t = Math.min(t, (lo.y - py) / uy);
  t = Number.isFinite(t) ? Math.max(0, t) : 0;
  return { x: px + ux * t, y: py + uy * t };
}

/** One of the Strike Corridor's aircraft: flies the line it was given, bombs along it, and leaves. */
export class StrikeRun implements Component {
  readonly type = 'strikeRun';
  private active = false;
  private ax = 0;
  private ay = 0;
  private ux = 0;
  private uy = 0;
  private len = 0;
  private spacing = 0;
  private index = 0;
  private of = 1;
  /** The next bomb of this aircraft (0-based), the tick the run began, and where it leaves the map. */
  private next = 0;
  private since = 0;
  private exitX = 0;
  private exitY = 0;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: StrikeRunConfig, private readonly world: World) {
    runs.set(obj, this);
  }

  /** A checkpoint load runs this on the rebuilt object: a run under way is polled again. */
  onCreate(_ctx: Ctx): void {
    if (this.active) this.world.wake(this.obj, this);
  }

  /** True from `begin` until the aircraft is gone. */
  running(): boolean {
    return this.active;
  }

  /** The distance along the line of this aircraft's bomb `j`, or null when it has no such bomb. */
  private pointOf(j: number): number | null {
    const i = this.index + j * this.of;
    return i < strikePoints(this.len, this.spacing) ? i * this.spacing : null;
  }

  /** The power gives the aircraft its line: it refuses orders and flies it, on to where the line leaves the map. */
  begin(line: StrikeLine): void {
    const { obj, world } = this;
    this.ax = line.ax; this.ay = line.ay; this.ux = line.ux; this.uy = line.uy; this.len = line.len;
    this.spacing = line.spacing; this.index = line.index; this.of = line.of;
    this.next = 0;
    this.since = world.tick;
    const exit = edgeAlong(world, line.ax, line.ay, line.ux, line.uy);
    this.exitX = exit.x;
    this.exitY = exit.y;
    this.active = true;
    setStatus(obj.status, 'lineRun', true);
    obj.slots.ai?.moveTo(exit);
    world.wake(obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    const { obj, world } = this;
    if (!this.active) return SLEEP_FOREVER;
    if (gone(obj)) { this.stop(); return SLEEP_FOREVER; }
    // the aircraft's progress along the line decides which of its bombs have fallen
    const t = (obj.pos.x - this.ax) * this.ux + (obj.pos.y - this.ay) * this.uy;
    const weapons = weaponsOf(obj);
    for (let s = this.pointOf(this.next); weapons !== undefined && s !== null && t >= s; s = this.pointOf(this.next)) {
      const x = this.ax + this.ux * s;
      const y = this.ay + this.uy * s;
      if (!weapons.forceFire(this.cfg.slot, { x, y, z: groundHeight(world, x, y) })) break; // not ready this tick: the same bomb is tried again
      this.next++;
    }
    const dx = this.exitX - obj.pos.x;
    const dy = this.exitY - obj.pos.y;
    if (dx * dx + dy * dy <= EXIT_WITHIN * EXIT_WITHIN || ctx.tick - this.since > RUN_MAX_TICKS) {
      this.stop();
      world.destroy(obj.id);
      return SLEEP_FOREVER;
    }
    if (obj.slots.ai?.isIdle() === true) obj.slots.ai.moveTo({ x: this.exitX, y: this.exitY }); // the order was lost: ask again
    return 1;
  }

  private stop(): void {
    this.active = false;
    setStatus(this.obj.status, 'lineRun', false);
  }

  onDie(): void {
    this.stop();
  }

  writeHash(h: HashWriter): void {
    if (!this.active) return;
    h.f64(this.ax); h.f64(this.ay); h.f64(this.ux); h.f64(this.uy); h.f64(this.len); h.f64(this.spacing);
    h.u32(this.index); h.u32(this.of); h.u32(this.next);
    h.f64(this.since); h.f64(this.exitX); h.f64(this.exitY);
  }
}

export const strikeRunFactory: ComponentFactory = {
  type: 'strikeRun',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new StrikeRun(moduleKey(obj, ctx, 'strikeRun'), obj, config as StrikeRunConfig, ctx.world);
  },
};

/** One press under way: the line, where the aircraft appear and how they are turned, the press tick and the next aircraft to make. */
interface Press { ax: number; ay: number; ux: number; uy: number; len: number; ex: number; ey: number; ez: number; yaw: number; start: number; next: number }

/** A checkpoint's presses, checked as the load writes them in: one the sim could not have made refuses the checkpoint. */
export function checkRuns(list: unknown): void {
  if (!Array.isArray(list)) throw new PersistError('the strike corridor presses are not a list', 'runs');
  for (const r of list as Partial<Press>[]) {
    const next = r.next ?? Number.NaN;
    if (!finite(r.ax, r.ay, r.ux, r.uy, r.len, r.ex, r.ey, r.ez, r.yaw, r.start) || !Number.isInteger(next) || next < 0 || next > 8) throw new PersistError('a strike corridor press does not fit', 'runs');
  }
}

/** The host: registers the power, checks the line, and makes the aircraft. */
export class StrikeCorridor implements Component, SpecialPowerUpdate {
  readonly type = 'power.strikeCorridor';
  private presses: Press[] = [];

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: StrikeCorridorConfig, private readonly world: World) {}

  /** A checkpoint load runs this on the rebuilt object: the power is registered again, and a press under way is polled again. */
  onCreate(_ctx: Ctx): void {
    if (this.cfg.specialPower !== null) {
      const power = this.cfg.specialPower;
      this.world.powers.register(this.obj, power, { initiate: (t: PowerTarget, _s: PowerSource) => this.initiate(power, t) }, {
        startsAttack: false, startsPaused: this.cfg.startsPaused, scriptOnly: this.cfg.scriptedSpecialPowerOnly, locked: false,
      });
    }
    if (this.presses.length > 0) this.world.wake(this.obj, this);
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { obj, world, cfg } = this;
    if (gone(obj) || isDisabled(obj) || obj.containedBy !== null || world.content.template(cfg.template) === undefined) return 'invalidTarget';
    const a = target.pos;
    const b = target.to;
    if (a === undefined || b === undefined || target.obj !== undefined) return 'invalidTarget';
    if (!finite(a.x, a.y, b.x, b.y)) return 'invalidTarget';
    const { lo, hi } = world.map.extent;
    for (const p of [a, b]) if (p.x < lo.x || p.x > hi.x || p.y < lo.y || p.y > hi.y) return 'invalidTarget';
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d2 = dx * dx + dy * dy;
    return Number.isFinite(d2) && d2 >= cfg.minLength * cfg.minLength && d2 <= cfg.maxLength * cfg.maxLength ? null : 'invalidTarget';
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    const a = target.pos as { x: number; y: number };
    const b = target.to as { x: number; y: number };
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const ux = dx / len;
    const uy = dy / len;
    const entry = edgeAlong(this.world, a.x, a.y, -ux, -uy); // where the straight line back from A leaves the map
    this.presses.push({
      ax: a.x, ay: a.y, ux, uy, len, ex: entry.x, ey: entry.y, ez: groundHeight(this.world, entry.x, entry.y) + ENTRY_HEIGHT,
      yaw: atan2(dy, dx), start: this.world.tick, next: 0,
    });
    this.advance(this.world.tick);
    if (this.presses.length > 0) this.world.wake(this.obj, this);
    return true;
  }

  /** Makes every aircraft due on `tick` or earlier, drops the finished presses, and returns the ticks to the next one (SLEEP_FOREVER when none). */
  private advance(tick: number): Sleep {
    const { world, obj, cfg } = this;
    let wait: Sleep = SLEEP_FOREVER;
    for (const p of this.presses) {
      const end = Math.min(cfg.count, cfg.maxCount ?? 8);
      while (p.next < end && tick >= p.start + p.next * cfg.stepTicks) {
        const made = world.create(cfg.template, obj.owner, { x: p.ex, y: p.ey, z: p.ez }, p.yaw);
        world.buildComplete(made);
        made.producer = obj.id;
        strikeRunOf(made)?.begin({ ax: p.ax, ay: p.ay, ux: p.ux, uy: p.uy, len: p.len, spacing: cfg.spacing, index: p.next, of: cfg.count });
        p.next++;
      }
      if (p.next < end) wait = Math.min(wait, Math.max(1, p.start + p.next * cfg.stepTicks - tick));
    }
    this.presses = this.presses.filter((p) => p.next < Math.min(cfg.count, cfg.maxCount ?? 8));
    return wait;
  }

  update(ctx: UpdateContext): Sleep {
    if (this.presses.length === 0) return SLEEP_FOREVER;
    if (gone(this.obj)) { this.presses = []; return SLEEP_FOREVER; }
    return this.advance(ctx.tick);
  }

  onDie(): void {
    this.presses = [];
  }

  /** True while a press has aircraft still to make. */
  running(): boolean {
    return this.presses.length > 0;
  }

  writeHash(h: HashWriter): void {
    if (this.presses.length === 0) return;
    h.u32(this.presses.length);
    for (const p of this.presses) {
      h.f64(p.ax); h.f64(p.ay); h.f64(p.ux); h.f64(p.uy); h.f64(p.len); h.f64(p.ex); h.f64(p.ey); h.f64(p.ez); h.f64(p.yaw);
      h.f64(p.start); h.u32(p.next);
    }
  }
}

export const strikeCorridorFactory: ComponentFactory = {
  type: 'power.strikeCorridor',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = new StrikeCorridor(moduleKey(obj, ctx, 'power.strikeCorridor'), obj, config as StrikeCorridorConfig, ctx.world);
    addSpecialPowerUpdate(obj, c);
    return c;
  },
};

export const strikeCorridorFactories: readonly ComponentFactory[] = [strikeCorridorFactory, strikeRunFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The presses and each aircraft's run are their own state; the power is registered again by onCreate.
persistClasses(StrikeCorridor, StrikeRun);
// The saved presses are checked as the load writes them in (`checkRuns`). An empty field list: nothing is left out of the save; the reset runs on every restored instance, after its fields.
persistTransient(StrikeCorridor, [], (c) => checkRuns(c['presses']));
