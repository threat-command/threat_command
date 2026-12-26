// Owner: 2050 (FI-7 K1, docs/components/heat-set.md). `power.heatSet`: a point special power that sets the heat of the owner's objects with `heat` (combat/heat.ts) inside a radius.
//   zero     every such object goes to no heat (Coolant Burst): it stops overheating and burning at once, and its next shot is a cold one.
//   nearCap  every such object goes to the cap less one shot's heat (Stoke): its next shot takes it to the cap, so the next shot is a hot one.
//
//   members  the caster's owner's objects that carry `heat`, finished and not destroyed, dying or under construction, within `radius` of the target point (squared distances).
//   verdict  asked by the control bar, the sim and the AI alike (`powerTargetVerdict`): the caster alive, finished, not disabled and not in a container; a finite point with no object target.
//            The verdict does not require a heat object in the radius: a press on cold ground is a legal press that changes nothing.
//   effect   immediate, on the press tick. No random draw, no trig; members are visited in the world's object order.
//
// The component holds no state of its own (the heat objects hold their heat and the kernel holds the slot), so a checkpoint needs nothing from it; onCreate registers the power again.

import type { HeatSetConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, HashWriter, PowerTarget, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { heatOf } from './heat';
import { persistClasses } from '../persist/registry';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');
const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

export class HeatSet implements Component, SpecialPowerUpdate {
  readonly type = 'power.heatSet';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: HeatSetConfig, private readonly world: World) {}

  /** A checkpoint load runs this on the rebuilt object: the power is registered again. */
  onCreate(_ctx: Ctx): void {
    if (this.cfg.specialPower !== null) {
      const power = this.cfg.specialPower;
      this.world.powers.register(this.obj, power, { initiate: (t: PowerTarget, _s) => this.initiate(power, t) }, {
        startsAttack: false, startsPaused: this.cfg.startsPaused, scriptOnly: this.cfg.scriptedSpecialPowerOnly, locked: false,
      });
    }
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { obj } = this;
    if (gone(obj) || isDisabled(obj) || obj.containedBy !== null) return 'invalidTarget';
    const a = target.pos;
    if (a === undefined || target.obj !== undefined) return 'invalidTarget';
    if (typeof a.x !== 'number' || typeof a.y !== 'number' || !Number.isFinite(a.x + a.y)) return 'invalidTarget';
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    const at = target.pos as { x: number; y: number };
    const r2 = this.cfg.radius * this.cfg.radius;
    for (const o of this.world.objects()) {
      if (o.owner !== this.obj.owner || gone(o)) continue;
      const h = heatOf(o);
      if (h === undefined) continue;
      const dx = o.pos.x - at.x;
      const dy = o.pos.y - at.y;
      if (dx * dx + dy * dy > r2) continue;
      h.setHeat(this.cfg.mode === 'zero' ? 0 : h.nearCap());
    }
    return true;
  }

  writeHash(_h: HashWriter): void {}
}

export const heatSetFactory: ComponentFactory = {
  type: 'power.heatSet',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = new HeatSet(moduleKey(obj, ctx, 'power.heatSet'), obj, config as unknown as HeatSetConfig, ctx.world);
    addSpecialPowerUpdate(obj, c);
    return c;
  },
};

export const heatSetFactories: readonly ComponentFactory[] = [heatSetFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). It has no state of its own: the power is registered again by onCreate on the rebuilt object.
persistClasses(HeatSet);
