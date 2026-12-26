// Owner: 2050 (FI-6a-10, docs/components/line-run.md). `lineRun`: the Comet's line run. The power's target is a drawn line, `pos` (A) to `to` (B), at most the button's `needTargetLine:<max>` long.
//
//   press       the aircraft takes no orders from now until the run ends (status `lineRun`: `World.applyCommand` refuses them `busy`). It flies to `leadIn` short of A on the line (an order of
//               the jet controller, so a parked Comet takes off first).
//   run         within `arriveWithin` of that lead-in point it holds its attack locomotor set (`supersonic`, the controller's `holdAttackLoco`) and flies straight at B. The run has no damage
//               rule of its own: the Comet's sortie rule (`dropCover`, docs/components/drop-cover.md) covers it until its first bomb leaves and not after. The `bombs` rounds of the weapon in `slot` fall evenly from A to B, bomb i at A + i/(bombs-1) of the line, each the
//               moment the aircraft's progress along the line reaches its point; the blast is centred on that point whatever the aircraft's own track, so the impacts do not depend on the flying.
//   end         with the last bomb (at B) the status and the hold end and the aircraft is sent home (a stop order: the controller returns an airborne jet to its airfield, which reloads it).
//
// The power is refused (`targetVerdict`, asked by the control bar, the sim and the AI alike) unless the aircraft is free (not dead, not in a container, no run under way, not landing or reloading)
// and holds at least `bombs` rounds in `slot`. A run that has not reached its line within `APPROACH_MAX_TICKS`, or has not finished within `RUN_MAX_TICKS`, is abandoned and the aircraft goes home.
// No random draw; square roots and comparisons only. State (saved, hashed only while a run is under way): the phase, the line, the next bomb and the start tick.

import type { LineRunConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, HashWriter, PowerSlot, PowerTarget, SimObject, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { jetControlOf } from '../ai/jet';
import { hasStatus, setStatus } from '../core/status';
import { groundHeight } from '../ocl/runtime';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey, weaponsOf } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;

const IDLE = 0;
const APPROACH = 1;
const RUN = 2;
/** The longest the aircraft may take to reach its line (60 s), and the longest the run itself may last (20 s). */
const APPROACH_MAX_TICKS = 1800;
const RUN_MAX_TICKS = 600;
/** While the bombs are not loaded the component looks at the aircraft this often. */
const REFILL_POLL_TICKS = 10;

export class LineRun implements Component, SpecialPowerUpdate {
  readonly type = 'lineRun';
  private phase = IDLE;
  // the line, as the press set it: its start, its unit direction and its length
  private ax = 0;
  private ay = 0;
  private ux = 0;
  private uy = 0;
  private len = 0;
  /** The next bomb to drop (0-based), and the tick the phase began. */
  private next = 0;
  private since = 0;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: LineRunConfig, private readonly world: World) {}

  /** A checkpoint load runs this on the rebuilt object: a run under way is polled again. */
  onCreate(_ctx: Ctx): void {
    if (this.phase !== IDLE || this.needsRounds()) this.world.wake(this.obj, this);
  }

  /** True while the bomb slot is short of rounds: the weapon never reloads by itself (`autoReload: no`, so the jet controller does not count it when it decides to go home), this component refills it on the ground. */
  private needsRounds(): boolean {
    const a = weaponsOf(this.obj)?.ammoOf(this.cfg.slot);
    return a !== undefined && a.clipSize > 0 && a.remaining < a.clipSize;
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** True from the press until the run ends. */
  running(): boolean {
    return this.phase !== IDLE;
  }

  /** True while the aircraft flies the line itself. */
  onTheLine(): boolean {
    return this.phase === RUN;
  }

  private rounds(): number {
    return weaponsOf(this.obj)?.ammoOf(this.cfg.slot).remaining ?? 0;
  }

  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { obj } = this;
    if (this.phase !== IDLE || gone(obj) || obj.containedBy !== null) return 'invalidTarget';
    const control = jetControlOf(obj);
    if (control === undefined || control.landingInProgress || control.isReturning()) return 'invalidTarget';
    if (this.rounds() < this.cfg.bombs) return 'invalidTarget';
    const a = target.pos;
    const b = target.to;
    if (a === undefined || b === undefined) return 'invalidTarget';
    if (typeof a.x !== 'number' || typeof a.y !== 'number' || typeof b.x !== 'number' || typeof b.y !== 'number' || !Number.isFinite(a.x + a.y + b.x + b.y)) return 'invalidTarget';
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return dx * dx + dy * dy > 0 ? null : 'invalidTarget';
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { obj, world } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const a: Vec2 = { x: Number((target.pos as Vec2).x), y: Number((target.pos as Vec2).y) };
    const b: Vec2 = { x: Number((target.to as Vec2).x), y: Number((target.to as Vec2).y) };
    const len = Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y));
    this.ax = a.x;
    this.ay = a.y;
    this.ux = (b.x - a.x) / len;
    this.uy = (b.y - a.y) / len;
    this.len = len;
    this.next = 0;
    this.since = world.tick;
    this.phase = APPROACH;
    setStatus(obj.status, 'lineRun', true);
    obj.slots.ai?.moveTo(this.leadPoint());
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    world.wake(obj, this);
    return true;
  }

  /** The point `leadIn` short of A on the line, where the run begins. */
  private leadPoint(): Vec2 {
    return { x: this.ax - this.ux * this.cfg.leadIn, y: this.ay - this.uy * this.cfg.leadIn };
  }

  private endPoint(): Vec2 {
    return { x: this.ax + this.ux * this.len, y: this.ay + this.uy * this.len };
  }

  update(ctx: UpdateContext): Sleep {
    const { obj } = this;
    if (this.phase === IDLE) {
      // the run is over: once the aircraft stands on the ground again the bombs are loaded (the reload at the airfield)
      if (gone(obj) || !this.needsRounds()) return SLEEP_FOREVER;
      const control = jetControlOf(obj);
      if (obj.layer === 'ground' && control !== undefined && !control.landingInProgress) weaponsOf(obj)?.setClipPercentFull(this.cfg.slot, 1, false);
      return this.needsRounds() ? REFILL_POLL_TICKS : SLEEP_FOREVER;
    }
    if (gone(obj)) { this.stop(false); return SLEEP_FOREVER; }
    const control = jetControlOf(obj);
    if (control === undefined) { this.stop(false); return SLEEP_FOREVER; }
    const now = ctx.tick;
    if (this.phase === APPROACH) {
      const lead = this.leadPoint();
      const dx = lead.x - obj.pos.x;
      const dy = lead.y - obj.pos.y;
      if (dx * dx + dy * dy <= this.cfg.arriveWithin * this.cfg.arriveWithin) {
        this.phase = RUN;
        this.since = now;
        control.holdAttackLoco(true);
        obj.slots.ai?.moveTo(this.endPoint());
        return 1;
      }
      if (now - this.since > APPROACH_MAX_TICKS) { this.stop(true); return REFILL_POLL_TICKS; }
      if (obj.slots.ai?.isIdle() === true) obj.slots.ai.moveTo(lead); // the order was lost (an arrival that circled past): ask again
      return 1;
    }
    // RUN: the aircraft's progress along the line decides which bombs have fallen
    const t = (obj.pos.x - this.ax) * this.ux + (obj.pos.y - this.ay) * this.uy;
    const weapons = weaponsOf(obj);
    while (weapons !== undefined && this.next < this.cfg.bombs && t >= (this.next * this.len) / (this.cfg.bombs - 1)) {
      const s = (this.next * this.len) / (this.cfg.bombs - 1);
      const x = this.ax + this.ux * s;
      const y = this.ay + this.uy * s;
      if (!weapons.forceFire(this.cfg.slot, { x, y, z: groundHeight(this.world, x, y) })) break; // not ready this tick: the same bomb is tried again
      this.next++;
    }
    if (this.next >= this.cfg.bombs || now - this.since > RUN_MAX_TICKS) { this.stop(true); return REFILL_POLL_TICKS; }
    if (obj.slots.ai?.isIdle() === true) obj.slots.ai.moveTo(this.endPoint());
    return 1;
  }

  /** Ends the run: the status and the hold go, and (when the aircraft is alive) it is sent home. */
  private stop(home: boolean): void {
    const { obj } = this;
    this.phase = IDLE;
    setStatus(obj.status, 'lineRun', false);
    jetControlOf(obj)?.holdAttackLoco(false);
    if (home) obj.slots.ai?.stop();
  }

  onDie(): void {
    this.phase = IDLE;
    setStatus(this.obj.status, 'lineRun', false);
  }

  writeHash(h: HashWriter): void {
    if (this.phase === IDLE) return;
    h.u8(this.phase);
    h.f64(this.ax);
    h.f64(this.ay);
    h.f64(this.ux);
    h.f64(this.uy);
    h.f64(this.len);
    h.u32(this.next);
    h.f64(this.since);
  }
}

export const lineRunFactory: ComponentFactory = {
  type: 'lineRun',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const run = new LineRun(moduleKey(obj, ctx, 'lineRun'), obj, config as LineRunConfig, ctx.world);
    addSpecialPowerUpdate(obj, run);
    return run;
  },
};

export const lineRunFactories: readonly ComponentFactory[] = [lineRunFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The phase, the line and the next bomb are its own state; the aircraft's hold and the status are saved with their owners.
persistClasses(LineRun);
