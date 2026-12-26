// Owner: 2050 (FI-6c-10, docs/components/resurrect.md). Resurrect: the Fray Nomad rebuilds a vehicle wreck of any faction as a Fray vehicle. The `resurrect` component is an object power served by
// `specialPower` with a channel:
//
//   - the verdict (`targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI alike) takes a visible wreck within `range` of the caster whose `deadTemplate` is a
//     ground vehicle (a `vehicle` kind, none of `refuseKinds`: a structure, a hero, an aircraft) and that no Tinker has hitched. A caster that is dead, disabled, inside a container or already
//     channelling is refused.
//   - `initiate` starts the channel: the wreck, the end tick and where the caster stands are the component's state (saved and hashed while a channel runs). Each tick the channel is checked, and
//     it is broken, with nothing spent and the reload not started, by a move (the caster's position or a move goal), a disable, the caster's death, or the wreck going or being hitched.
//   - at the end tick the wreck is destroyed and the vehicle it was is made in its place, owned by the caster's owner, at `healthFraction` of its health, with the `junk` status and the `junk`
//     weapon-bonus condition (a row of the game's weapon-bonus table: 80% damage). The power fires (`specialPowerFired`) and its reload starts at that moment.
//
// The new vehicle is an ordinary object of its template, so upkeep, victory and the Mesh see it as its owner's from the tick it exists (upkeep follows the owner's faction since FI-6c-3). No
// random draw: the only scan is the wreck's own lookup by id.

import type { ResurrectConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PowerSlot, PowerTarget, SimObject, Sleep, TemplateDef, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus, setStatus } from '../core/status';
import { weaponsOf, moduleKey } from '../combat/slots';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { wreckOf } from './index';

/** The weapon-bonus condition (and the object status) a rebuilt vehicle carries: 80% weapon damage. */
export const JUNK = 'junk';

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

/** A wreck remembers the vehicle template, not the structure a packed Caravan was carrying. */
export function canResurrectTemplate(template: TemplateDef, config: ResurrectConfig): boolean {
  return template.kinds.includes('vehicle') && !config.refuseKinds.some((k) => template.kinds.includes(k)) &&
    !(template.kinds.includes('caravan') && template.components.some((c) => c.type === 'unpack' && (c.config as { into?: string | null }).into === null));
}

function anyDisabled(o: SimObject): boolean {
  for (let i = 0; i < o.disabled.length; i++) if ((o.disabled[i] ?? 0) !== 0) return true;
  return false;
}

export class ResurrectBody implements Component, SpecialPowerUpdate {
  readonly type = 'resurrect';
  /** The wreck being rebuilt, or 0 when no channel runs. */
  target: ObjectId = 0;
  /** The tick the channel completes. */
  endTick = 0;
  /** Where the caster stood when the channel began. */
  startX = 0;
  startY = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: ResurrectConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** Whether `wreck` holds a vehicle this power may rebuild: a wreck with a recorded template of a ground vehicle, not hitched. */
  private rebuildable(wreck: SimObject): boolean {
    const body = wreckOf(wreck);
    if (body === undefined || dead(wreck) || body.towedBy !== 0 || body.deadTemplate === null) return false;
    const t = this.world.content.template(body.deadTemplate);
    return t !== undefined && canResurrectTemplate(t, this.cfg);
  }

  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const { world, obj, cfg } = this;
    if (obj.containedBy !== null || dead(obj) || hasStatus(obj.status, 'underConstruction') || anyDisabled(obj) || this.target !== 0 || target.obj === undefined) return 'invalidTarget';
    const w = world.get(target.obj);
    if (w === undefined || !this.rebuildable(w)) return 'invalidTarget';
    const dx = obj.pos.x - w.pos.x;
    const dy = obj.pos.y - w.pos.y;
    if (dx * dx + dy * dy > cfg.range * cfg.range) return 'invalidTarget';
    if (!world.vision.isVisible(obj.owner, w)) return 'invalidTarget';
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    const { obj, world, cfg } = this;
    this.target = target.obj as ObjectId;
    this.endTick = world.tick + Math.max(1, Math.round(cfg.channelSeconds * TICKS_PER_SECOND));
    this.startX = obj.pos.x;
    this.startY = obj.pos.y;
    world.wake(obj, this);
    return true;
  }

  private broken(): boolean {
    const { obj, world, cfg } = this;
    if (dead(obj) || obj.containedBy !== null || anyDisabled(obj)) return true;
    if (obj.pos.x !== this.startX || obj.pos.y !== this.startY) return true;
    if (obj.slots.ai?.goal().kind === 'move') return true;
    const w = world.get(this.target);
    if (w === undefined || !this.rebuildable(w)) return true;
    const dx = obj.pos.x - w.pos.x;
    const dy = obj.pos.y - w.pos.y;
    return dx * dx + dy * dy > cfg.range * cfg.range;
  }

  private finish(): void {
    const { obj, world, cfg } = this;
    const wreck = world.get(this.target) as SimObject;
    const template = (wreckOf(wreck) as NonNullable<ReturnType<typeof wreckOf>>).deadTemplate as string;
    const pos = { x: wreck.pos.x, y: wreck.pos.y, z: wreck.pos.z };
    const yaw = wreck.yaw;
    world.destroy(wreck.id);
    const made = world.create(template, obj.owner, pos, yaw);
    const body = made.slots.body;
    if (body !== undefined) body.health = Math.max(1, body.maxHealth * cfg.healthFraction);
    setStatus(made.status, JUNK, true);
    weaponsOf(made)?.setBonusCondition(JUNK, true);
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === this.cfg.specialPower)?.markTriggered({ x: pos.x, y: pos.y }, wreck.id);
  }

  update(_ctx: UpdateContext): Sleep {
    if (this.target === 0) return SLEEP_FOREVER;
    if (this.broken()) {
      this.target = 0;
      return SLEEP_FOREVER;
    }
    if (this.world.tick >= this.endTick) {
      this.finish();
      this.target = 0;
      return SLEEP_FOREVER;
    }
    return 1;
  }

  onDie(_ctx: Ctx, _info: DeathInfo): void { this.target = 0; }

  writeHash(h: HashWriter): void {
    if (this.target === 0) return;
    h.u32(this.target);
    h.f64(this.endTick);
    h.f64(this.startX);
    h.f64(this.startY);
  }
}

export const resurrectFactory: ComponentFactory = {
  type: 'resurrect',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new ResurrectBody(moduleKey(obj, ctx, 'resurrect'), obj, config as ResurrectConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const resurrectFactories: readonly ComponentFactory[] = [resurrectFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The channel (wreck, end tick, start position) is the component's own state and is saved.
persistClasses(ResurrectBody);
