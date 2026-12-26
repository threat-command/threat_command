// Owner: 2050 (Kiln's Defensive mode, "Cool defences"; it replaced the Fusion Furnace's Smog). `scorchField`: a Kiln defence's scorch. Spec: docs/components/scorch.md.
//
// While the owner holds `requiresUpgrade` (the Defensive grant) and the defence is finished and online, it fires `weapon` at its own position every time the weapon is ready: the Zero Hour
// field machinery (`fireWeapon.periodic`, fire/periodic.ts, the same class a poison pool runs) wrapped in a gate. The weapon is a small, quick radius weapon that hurts enemies only (flame
// damage, which every infantry, machine, vehicle and structure armour takes), so whatever stands beside the defence is scorched. It has no lifetime and slows nothing. Without the grant
// (Aggressive, no mode) or while the defence is offline the component only waits. The other half of Cool defences (no heat self-burn) is the heat component's `coolUpgrade` (combat/heat.ts).
//
// Only 2050 content configures `scorchField` (parts/u2050.ts), so no Zero Hour object is touched; the periodic class is the Zero Hour one, unedited.

import type { ScorchFieldConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import { FireWeaponPeriodic } from '../fire/periodic';
import { persistClasses } from '../persist/registry';
import { moduleKey } from './slots';

/** Ticks between looks at the grant and the defence's state while the field is down. */
export const SCORCH_WAIT_TICKS = 15;

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');
const offline = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

export class ScorchField implements Component {
  readonly type = 'scorchField';
  private readonly field: FireWeaponPeriodic;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: ScorchFieldConfig, private readonly world: World) {
    this.field = new FireWeaponPeriodic(`${key}.fire`, obj, { weapon: cfg.weapon, initialDelayTicks: 0, exclusiveWeaponDelayTicks: 0, triggeredBy: [], conflictsWith: [], removesUpgrades: [], requiresAllTriggers: false }, world);
  }

  /** The field is up: the owner holds the grant and the defence stands finished and online. */
  private up(): boolean {
    return !hasStatus(this.obj.status, 'underConstruction') && !offline(this.obj) && !hasStatus(this.obj.status, 'silenced') && this.world.players[this.obj.owner]?.upgrades.has(this.cfg.requiresUpgrade) === true;
  }

  update(ctx: UpdateContext): Sleep {
    if (dead(this.obj)) return SLEEP_FOREVER;
    if (!this.up()) return SCORCH_WAIT_TICKS;
    return this.field.update(ctx);
  }

  writeHash(h: HashWriter): void {
    this.field.writeHash(h);
  }
}

export const scorchFieldFactory: ComponentFactory = {
  type: 'scorchField',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new ScorchField(moduleKey(obj, ctx, 'scorchField'), obj, config as ScorchFieldConfig, ctx.world);
  },
};

export const scorchFieldFactories: readonly ComponentFactory[] = [scorchFieldFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts); the wrapped periodic field is its own registered class.
persistClasses(ScorchField);
