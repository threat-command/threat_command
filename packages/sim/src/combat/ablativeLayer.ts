// Owner: 2050 generals track, slice C1 (docs/components/ablative-layer.md). `upgrade.ablativeLayer`: Ablative Airframes. An aircraft that holds the triggering upgrade carries a layer worth `layerPercent`
// percent of its maximum health. The layer soaks that many points of damage that reaches the aircraft (after its armour), then is gone. It is renewed each time the aircraft rearms at its airfield
// (the jet controller's reload state, `ai/jet/control.ts`), so it rewards cycling aircraft through the Flight Deck and does nothing for one that stays out.
//
// Seam: `Body.attemptDamage` passes the health damage it is about to apply through `ablativeSoak`, after the armour and the other scalars. Healing and unresistable damage never reach it (healing returns
// earlier; unresistable is skipped), and damage that is not health damage (subdual, status, kill pilot) has returned before the line. Only 2050 content configures the type, so no other world is touched.
//
// State: `layer`, the points left; -1 until it is first needed, when it is filled (so an aircraft built or upgraded later starts with a full layer).

import type { AblativeLayerConfig as AblativeLayerData } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, UpgradeModuleHandle } from '../contracts';
import { persistClasses } from '../persist/registry';
import { moduleKey } from './slots';

/** The config the component gets: the data's `layerPercent` is converted to a fraction on load (a key ending in `Percent`, content/units.ts). */
type AblativeLayerConfig = Omit<AblativeLayerData, 'layerPercent'> & { layerFraction: number };

/** The mux handle: the upgrade switches the layer on (`executed`); nothing to apply. */
class AblativeUpgrade implements UpgradeModuleHandle {
  executed = false;
  readonly conflictsWith: readonly string[];
  readonly requiresAll: boolean;
  readonly removes: readonly string[];
  constructor(readonly triggeredBy: readonly string[], cfg: AblativeLayerConfig) {
    this.conflictsWith = cfg.conflictsWith ?? [];
    this.requiresAll = cfg.requiresAllTriggers === true;
    this.removes = cfg.removesUpgrades ?? [];
  }
  apply(_ctx: Ctx): void {}
}

// persist: shell - filled by the component's constructor, so a load's rebuilt object registers its own
const layers = new WeakMap<SimObject, AblativeLayer>();

/** What is left of `amount` after the object's layer has soaked what it can; `amount` itself for an object with no layer or without the upgrade. */
export function ablativeSoak(obj: SimObject, amount: number): number {
  return layers.get(obj)?.soak(amount) ?? amount;
}

/** The aircraft has rearmed at its airfield: its layer is whole again. */
export function ablativeRenew(obj: SimObject): void {
  layers.get(obj)?.renew();
}

class AblativeLayer implements Component {
  readonly type = 'upgrade.ablativeLayer';
  readonly upgrade: AblativeUpgrade;
  /** Points left in the layer; -1 = not filled yet. */
  private layer = -1;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: AblativeLayerConfig) {
    this.upgrade = new AblativeUpgrade(cfg.triggeredBy, cfg);
    layers.set(obj, this);
  }

  private capacity(): number {
    return (this.obj.slots.body?.maxHealth ?? 0) * this.cfg.layerFraction;
  }

  soak(amount: number): number {
    if (!this.upgrade.executed) return amount;
    if (this.layer < 0) this.layer = this.capacity();
    const taken = Math.min(this.layer, amount);
    this.layer -= taken;
    return amount - taken;
  }

  renew(): void {
    if (this.upgrade.executed) this.layer = this.capacity();
  }

  writeHash(h: HashWriter): void {
    h.bool(this.upgrade.executed);
    h.f64(this.layer);
  }
}

export const ablativeLayerFactories: readonly ComponentFactory[] = [
  {
    type: 'upgrade.ablativeLayer',
    phase: 'normal',
    status: 'ported',
    create: (obj, config, ctx): Component => new AblativeLayer(moduleKey(obj, ctx, 'upgrade.ablativeLayer'), obj, config as AblativeLayerConfig),
  },
];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The layer is its own state and is saved.
persistClasses(AblativeUpgrade, AblativeLayer);
