// Owner: 2050 (FI-7 F1, docs/components/line-spawn.md). `power.lineSpawn`: a line-target special power that makes objects of a template along a drawn line. The target is the line, `pos` (A) to
// `to` (B); the button takes it as `needTargetLine:<max>`. No content uses it yet (FI-7 F1 is the mechanism).
//
//   objects  `count` objects at i/(count-1) of the line (count 1: at A), or one every `spacing` from A (a line of 400 and a spacing of 50 gives 9, at 0, 50 ... 400). Exactly one of the two is set.
//            Each is made for the caster's owner, finished, at the ground height, turned to the line's direction (`atan2` of B - A), and is an ordinary object of its template.
//   running  object i appears on tick T + i x `stepTicks` (T = the tick of the press), so a line can run. Object 0 appears at the press. `stepTicks` 0 makes them all at once.
//   verdict  asked by the control bar, the sim and the AI alike (`powerTargetVerdict`): the caster alive, finished, not disabled, not in a container; the template exists; both ends are finite
//            numbers and differ; both ends lie on the map (`map.extent`) and on a cell the caster's owner sees now (`clear`, the rule `blink` uses for its point); at most
//            `LINE_SPAWN_MAX_OBJECTS` objects. A refused press starts nothing and spends nothing.
//   end      the caster's death or destruction cancels the objects not yet made. Runs are kept as a list, so nothing depends on the power's reload keeping two presses apart.
//   restore  a checkpoint's runs are checked as the load writes them in (`checkRuns`): a run whose count is not 1 to `LINE_SPAWN_MAX_OBJECTS`, whose next index is not 0 to count,
//            or whose fields are not finite is a corrupt save, and the load refuses the checkpoint. `advance` also never makes more than the cap, whatever count a run holds.
//
// No random draw; the line is walked in ascending index and the only trig is `dmath.atan2`. State (saved with the class, hashed only while a run is under way): per run the line, its step, the
// object count, the press tick and the next index.

import type { LineSpawnConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, HashWriter, PowerSource, PowerTarget, SimObject, Sleep, UpdateContext, Vec2, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import { atan2 } from '../math/dmath';
import { groundHeight } from '../ocl/runtime';
import { PersistError } from '../persist/codec';
import { persistClasses, persistTransient } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey } from './slots';

/** The most objects one press may make (a spacing far smaller than the line is refused, not clipped). */
export const LINE_SPAWN_MAX_OBJECTS = 64;

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction') || (o.slots.body?.health ?? 0) <= 0;
const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

/** One run under way: the line (start, unit direction), the distance between objects, how many in all, the press tick and the next index. */
interface Run { ax: number; ay: number; ux: number; uy: number; yaw: number; step: number; count: number; start: number; next: number }

/**
 * A point the owner sees now, on the map: the rule `blink` applies to its point. Off the playable extent it is never seen; on a cell the owner does not see clear, it is not.
 * The one shared verdict asks it for both ends, so the control bar, the sim and the AI agree.
 */
function seenOnMap(world: World, owner: SimObject['owner'], p: Vec2): boolean {
  const { lo, hi } = world.map.extent;
  if (p.x < lo.x || p.x > hi.x || p.y < lo.y || p.y > hi.y) return false;
  const size = world.vision.cellSize;
  return world.vision.cell(owner, Math.floor((p.x - lo.x) / size), Math.floor((p.y - lo.y) / size)) === 'clear';
}

/**
 * A checkpoint's runs, checked as the load writes them in. A run the sim could not have made is a corrupt save: the load refuses the checkpoint (PersistError, which
 * `restoreWorld` turns into a refusal) rather than running a line that makes an unbounded number of objects or never ends.
 */
export function checkRuns(runs: unknown): void {
  if (!Array.isArray(runs)) throw new PersistError('the line-spawn runs are not a list', 'runs');
  for (const r of runs as Partial<Run>[]) {
    const count = r.count ?? Number.NaN;
    const next = r.next ?? Number.NaN;
    const finite = [r.ax, r.ay, r.ux, r.uy, r.yaw, r.step, r.start].every((v) => typeof v === 'number' && Number.isFinite(v));
    const fits = Number.isInteger(count) && count >= 1 && count <= LINE_SPAWN_MAX_OBJECTS && Number.isInteger(next) && next >= 0 && next <= count;
    if (!fits || !finite) throw new PersistError(`a line-spawn run does not fit (count ${String(r.count)}, next ${String(r.next)}, or a field is not finite)`, 'runs');
  }
}

/** How many objects a line of `len` makes under `cfg`, and the distance between them. */
export function lineSpawnLayout(cfg: LineSpawnConfig, len: number): { count: number; step: number } {
  if (cfg.spacing !== undefined) return { count: Math.floor(len / cfg.spacing + 1e-9) + 1, step: cfg.spacing };
  const count = cfg.count as number;
  return { count, step: count > 1 ? len / (count - 1) : 0 };
}

export class LineSpawn implements Component, SpecialPowerUpdate {
  readonly type = 'power.lineSpawn';
  private runs: Run[] = [];

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: LineSpawnConfig, private readonly world: World) {}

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
    if (gone(obj) || isDisabled(obj) || obj.containedBy !== null || world.content.template(cfg.template) === undefined) return 'invalidTarget';
    const a = target.pos;
    const b = target.to;
    if (a === undefined || b === undefined || target.obj !== undefined) return 'invalidTarget';
    if (typeof a.x !== 'number' || typeof a.y !== 'number' || typeof b.x !== 'number' || typeof b.y !== 'number' || !Number.isFinite(a.x + a.y + b.x + b.y)) return 'invalidTarget';
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d2 = dx * dx + dy * dy;
    if (!(d2 > 0) || !Number.isFinite(d2)) return 'invalidTarget';
    if (!seenOnMap(world, obj.owner, a) || !seenOnMap(world, obj.owner, b)) return 'invalidTarget';
    return lineSpawnLayout(cfg, Math.sqrt(d2)).count > LINE_SPAWN_MAX_OBJECTS ? 'invalidTarget' : null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    const a = target.pos as { x: number; y: number };
    const b = target.to as { x: number; y: number };
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    const { count, step } = lineSpawnLayout(this.cfg, len);
    this.runs.push({ ax: a.x, ay: a.y, ux: dx / len, uy: dy / len, yaw: atan2(dy, dx), step, count, start: this.world.tick, next: 0 });
    this.advance(this.world.tick);
    if (this.runs.length > 0) this.world.wake(this.obj, this);
    return true;
  }

  /** Makes every object due on `tick` or earlier, drops the finished runs, and returns the ticks to the next due object (SLEEP_FOREVER when none). */
  private advance(tick: number): Sleep {
    const { world, obj, cfg } = this;
    let wait: Sleep = SLEEP_FOREVER;
    for (const run of this.runs) {
      // the cap is applied here as well as on the verdict and the restore: a run never makes more than LINE_SPAWN_MAX_OBJECTS, whatever count it holds
      const end = Math.min(run.count, LINE_SPAWN_MAX_OBJECTS);
      while (run.next < end && tick >= run.start + run.next * cfg.stepTicks) {
        const d = run.next * run.step;
        const x = run.ax + run.ux * d;
        const y = run.ay + run.uy * d;
        const made = world.create(cfg.template, obj.owner, { x, y, z: groundHeight(world, x, y) }, run.yaw);
        world.buildComplete(made);
        made.producer = obj.id;
        run.next++;
      }
      if (run.next < end) wait = Math.min(wait, Math.max(1, run.start + run.next * cfg.stepTicks - tick));
    }
    this.runs = this.runs.filter((r) => r.next < Math.min(r.count, LINE_SPAWN_MAX_OBJECTS));
    return wait;
  }

  update(ctx: UpdateContext): Sleep {
    if (this.runs.length === 0) return SLEEP_FOREVER;
    if (gone(this.obj)) { this.runs = []; return SLEEP_FOREVER; }
    return this.advance(ctx.tick);
  }

  onDie(): void {
    this.runs = [];
  }

  /** True while a run has objects still to make. */
  running(): boolean {
    return this.runs.length > 0;
  }

  writeHash(h: HashWriter): void {
    if (this.runs.length === 0) return;
    h.u32(this.runs.length);
    for (const r of this.runs) {
      h.f64(r.ax); h.f64(r.ay); h.f64(r.ux); h.f64(r.uy); h.f64(r.yaw); h.f64(r.step);
      h.u32(r.count); h.f64(r.start); h.u32(r.next);
    }
  }
}

export const lineSpawnFactory: ComponentFactory = {
  type: 'power.lineSpawn',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = new LineSpawn(moduleKey(obj, ctx, 'power.lineSpawn'), obj, config as LineSpawnConfig, ctx.world);
    addSpecialPowerUpdate(obj, c);
    return c;
  },
};

export const lineSpawnFactories: readonly ComponentFactory[] = [lineSpawnFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). Its runs are its own state; the power is registered again by onCreate.
persistClasses(LineSpawn);
// The saved runs are checked as the load writes them in (`checkRuns`). An empty field list: nothing is left out of the save; the reset runs on every restored instance, after its fields.
persistTransient(LineSpawn, [], (c) => checkRuns(c['runs']));
