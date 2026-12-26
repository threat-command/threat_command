// Owner: 2050 (FI-7 R1, docs/components/scrap-repair.md). `power.scrapRepair`: Bolt-on, a point-target special power that repairs the owner's vehicles near the point and is paid in scrap.
//
//   press    at a point. Refused `cannotAfford` while the owner holds less than `minScrap`; otherwise it starts a run. A press with an object or a line, or a point that is not a finite pair, is
//            `invalidTarget`. A refused press starts nothing and spends nothing.
//   run      for `durationSeconds`, every `STEP_TICKS` ticks, each of the owner's finished objects of kind `kind` (a vehicle) whose centre is within `radius` of the point and that is hurt is healed by
//            `healFractionPerSecond` of its maximum health a second (a step's share of it, capped at what it lacks), in ascending object id.
//   price    every `healthPerScrap` health restored costs 1 scrap. Scrap is bought a whole unit at a time, ahead of the healing it pays for (`credit` is health paid for and not yet given), so
//            the owner never holds less than nothing. When a step needs more than the credit and the owner has no scrap to buy it, the credit is used up and the run ends: it stops when scrap runs out.
//            Credit left when the run ends by time is given back as whole scrap, so a run restoring 120 health at 10 a scrap costs exactly 12.
//   end      the caster's death or destruction ends the run (the credit is given back).
//
// No random draw; ids are walked in ascending order; arithmetic is + - * / with floor and ceil only. State (saved with the class, hashed only while a run is under way): per run the point, the
// end tick, the next step tick and the credit.

import type { ScrapRepairConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, HashWriter, PowerSource, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { scrapOf, spendScrap } from '../player/economy';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey } from './slots';

/** Float dust: a health gap or a price smaller than this is nothing (steps of 9.6 health add up to 120.00000000000001). */
const EPSILON = 1e-6;
/** Ticks between two steps of a run (five a second). */
export const SCRAP_REPAIR_STEP_TICKS = 6;

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;
const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

/** One run under way: the point, the tick it ends, the tick of the next step and the health paid for and not yet given. */
interface Run { x: number; y: number; end: number; next: number; credit: number }

export class ScrapRepair implements Component, SpecialPowerUpdate {
  readonly type = 'power.scrapRepair';
  private runs: Run[] = [];

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: ScrapRepairConfig, private readonly world: World) {}

  /** A checkpoint load runs this on the rebuilt object: the power is registered again, and a run under way is polled again. */
  onCreate(_ctx: Ctx): void {
    if (this.cfg.specialPower !== null) {
      const power = this.cfg.specialPower;
      this.world.powers.register(this.obj, power, { initiate: (t: PowerTarget, _s: PowerSource) => this.initiate(power, t) }, {
        startsAttack: false, startsPaused: this.cfg.startsPaused, scriptOnly: this.cfg.scriptedSpecialPowerOnly, locked: false,
      });
    }
    if (this.runs.length > 0) this.world.wake(this.obj, this);
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { obj, world, cfg } = this;
    if (gone(obj) || isDisabled(obj) || obj.containedBy !== null) return 'invalidTarget';
    const p = target.pos;
    if (p === undefined || target.obj !== undefined || target.to !== undefined) return 'invalidTarget';
    if (typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x + p.y)) return 'invalidTarget';
    return scrapOf(world, obj.owner) < cfg.minScrap ? 'cannotAfford' : null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    const p = target.pos as { x: number; y: number };
    const tick = this.world.tick;
    this.runs.push({ x: p.x, y: p.y, end: tick + Math.round(this.cfg.durationSeconds * TICKS_PER_SECOND), next: tick + SCRAP_REPAIR_STEP_TICKS, credit: 0 });
    this.world.wake(this.obj, this);
    return true;
  }

  /** The hurt vehicles of the owner within the radius of the point, in ascending id, with what each lacks. */
  private hurtNear(run: Run): { body: NonNullable<SimObject['slots']['body']>; want: number }[] {
    const { world, obj, cfg } = this;
    const near = world.services.partition.inRange({ x: run.x, y: run.y, z: 0 }, cfg.radius, 'center2d', (o) => o.owner === obj.owner && !gone(o) && o.template.kinds.includes(cfg.kind));
    near.sort((a, b) => a.id - b.id);
    const out: { body: NonNullable<SimObject['slots']['body']>; want: number }[] = [];
    for (const o of near) {
      const body = o.slots.body;
      if (body === undefined || body.maxHealth - body.health <= EPSILON) continue;
      const rate = (body.maxHealth * cfg.healFractionPerSecond * SCRAP_REPAIR_STEP_TICKS) / TICKS_PER_SECOND;
      out.push({ body, want: Math.min(body.maxHealth - body.health, rate) });
    }
    return out;
  }

  /** One step of one run. Returns true when the run is over (scrap ran out). */
  private step(run: Run): boolean {
    const { world, obj, cfg } = this;
    const hurt = this.hurtNear(run);
    let need = 0;
    for (const h of hurt) need += h.want;
    let dry = false;
    if (need > run.credit) {
      let units = Math.ceil((need - run.credit) / cfg.healthPerScrap - EPSILON);
      const have = Math.floor(scrapOf(world, obj.owner));
      if (units > have) { units = have; dry = true; }
      if (units > 0 && spendScrap(world, obj.owner, units)) run.credit += units * cfg.healthPerScrap;
    }
    for (const h of hurt) {
      const give = Math.min(h.want, run.credit);
      if (give <= 0) break;
      h.body.heal(give);
      run.credit -= give;
    }
    return dry;
  }

  /** Gives back the credit a run still holds, as whole scrap. */
  private refund(run: Run): void {
    const back = Math.floor(run.credit / this.cfg.healthPerScrap);
    const player = this.world.players[this.obj.owner];
    if (back > 0 && player !== undefined) player.scrap = (player.scrap ?? 0) + back;
    run.credit = 0;
  }

  update(ctx: UpdateContext): Sleep {
    if (this.runs.length === 0) return SLEEP_FOREVER;
    if (gone(this.obj)) { this.onDie(); return SLEEP_FOREVER; }
    let wait: Sleep = SLEEP_FOREVER;
    const live: Run[] = [];
    for (const run of this.runs) {
      let over = false;
      while (!over && run.next <= ctx.tick && run.next <= run.end) {
        over = this.step(run);
        run.next += SCRAP_REPAIR_STEP_TICKS;
      }
      if (over || run.next > run.end) { this.refund(run); continue; }
      live.push(run);
      wait = Math.min(wait, Math.max(1, run.next - ctx.tick));
    }
    this.runs = live;
    return wait;
  }

  onDie(): void {
    for (const run of this.runs) this.refund(run);
    this.runs = [];
  }

  /** True while a run is under way. */
  running(): boolean {
    return this.runs.length > 0;
  }

  writeHash(h: HashWriter): void {
    if (this.runs.length === 0) return;
    h.u32(this.runs.length);
    for (const r of this.runs) { h.f64(r.x); h.f64(r.y); h.f64(r.end); h.f64(r.next); h.f64(r.credit); }
  }
}

export const scrapRepairFactory: ComponentFactory = {
  type: 'power.scrapRepair',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = new ScrapRepair(moduleKey(obj, ctx, 'power.scrapRepair'), obj, config as ScrapRepairConfig, ctx.world);
    addSpecialPowerUpdate(obj, c);
    return c;
  },
};

export const scrapRepairFactories: readonly ComponentFactory[] = [scrapRepairFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). Its runs are its own state; the power is registered again by onCreate.
persistClasses(ScrapRepair);
