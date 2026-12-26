// Owner: 2050 Null Directive N4 (docs/plans/2050-generals-null-build.md, 1.6). `finalNotice`: the marker on the Decree that Final Notice can cover, and `power.finalNotice`, the capstone
// that covers one. While a notice runs (`until` is the first tick it is over) the object
//   - cannot be chosen as a target (`WeaponSet.chooseFor` asks `noticeRuns`, beside the Comet's `dropCovered`);
//   - takes no weapon or field damage, splash included (`Body.attemptDamage` asks `noticeBlocks`; healing and unresistable damage pass);
//   - walks through units: it is not held by one, not pushed by one, and units are not held or pushed by it (`move/locomotion.ts`, `path/queue.ts` ask `noticeRuns`).
// Buildings, walls and cliffs still stand in its way (open question 2 of the plan, default). Launching again while it runs keeps the later end. A launch on an object that is not the caster's
// own, or has no marker, is refused and spends nothing.
//
// State (saved, hashed only while set): the tick the notice is over. The marker's config is empty. Only 2050 content configures these types (parts/u2050.ts), so no Zero Hour world is touched.

import type { PowerFinalNoticeConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, DamageInfo, HashWriter, PowerSlot, PowerSource, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { powerComponent } from '../power/modules';
import { DAMAGE_HEALING } from './damage';
import { moduleKey } from './slots';

// persist: shell - filled by the component's constructor, so a load's rebuilt object registers its own
const marks = new WeakMap<SimObject, FinalNotice>();

/** True while `obj`'s notice runs. */
export function noticeRuns(obj: SimObject): boolean {
  const m = marks.get(obj);
  return m !== undefined && m.runs();
}

/** The first tick the notice on `obj` is over (0: none is running, or it has ended). Read only: for the snapshot's running powers (`PlayerBlock.runs`). */
export function noticeEnds(obj: SimObject): number {
  return marks.get(obj)?.endTick() ?? 0;
}

/** True when `info` must do nothing to `victim`: its notice runs and the hit is a weapon's or a field's, of any damage type but healing (an unresistable weapon such as the Thermite Charge is refused too; weaponless unresistable damage such as a script kill is not). */
export function noticeBlocks(victim: SimObject, info: DamageInfo): boolean {
  if (info.damageType === DAMAGE_HEALING) return false;
  if (info.weapon === null && info.laidBy === undefined) return false;
  return noticeRuns(victim);
}

class FinalNotice implements Component {
  readonly type = 'finalNotice';
  /** The first tick the notice is over (0 none). */
  private until = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly world: World) {
    marks.set(obj, this);
  }

  runs(): boolean {
    return this.until !== 0 && this.world.tick < this.until;
  }

  endTick(): number {
    return this.until !== 0 && this.world.tick < this.until ? this.until : 0;
  }

  /** Covers the object until `until`; a cover that runs longer is kept. */
  start(until: number): void {
    this.until = Math.max(this.until, until);
    this.world.wake(this.obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    if (this.until === 0) return SLEEP_FOREVER;
    if (ctx.tick >= this.until) { this.until = 0; return SLEEP_FOREVER; }
    return this.until - ctx.tick;
  }

  writeHash(h: HashWriter): void {
    if (this.until !== 0) h.u32(this.until);
  }
}

const markFactory: ComponentFactory = {
  type: 'finalNotice',
  phase: 'normal',
  status: 'ported',
  create(obj, _config, ctx): Component {
    return new FinalNotice(moduleKey(obj, ctx, 'finalNotice'), obj, ctx.world);
  },
};

const powerFactory: ComponentFactory = {
  type: 'power.finalNotice',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as unknown as PowerFinalNoticeConfig;
    const world = ctx.world;
    return powerComponent('power.finalNotice', obj, world, moduleKey(obj, ctx, 'power.finalNotice'), { ...cfg, locked: false }, false, (_slot: () => PowerSlot, target: PowerTarget, _source: PowerSource) => {
      if ((obj.disabled[0] ?? 0) !== 0) return false;
      const victim = target.obj === undefined ? undefined : world.get(target.obj);
      if (victim === undefined || victim.owner !== obj.owner || hasStatus(victim.status, 'destroyed') || hasStatus(victim.status, 'dying')) return false;
      const mark = marks.get(victim);
      if (mark === undefined) return false;
      mark.start(world.tick + Math.max(1, Math.round(cfg.seconds * TICKS_PER_SECOND)));
      return true;
    });
  },
};

export const finalNoticeFactories: readonly ComponentFactory[] = [markFactory, powerFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The end tick is its own state and is saved.
persistClasses(FinalNotice);
