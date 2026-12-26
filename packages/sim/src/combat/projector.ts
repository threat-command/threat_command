// Owner: 2050 (FI-6a-8, docs/components/recall-projector.md). `projector`: the Vigil's power. A special power with no target: a wall object (`wall`, a template whose own `lifetime` ends it) of
// the caster's owner is made `forward` ahead of the caster, its long side across the caster's heading, so it stands between the caster and what is in front of it.
//
// The wall is an ordinary structure object: the build assistant's sweep gives it a footprint in the pathfinder (so units go round it), and a projectile that touches it detonates on it
// (the default collide mask hits enemy structures). Nothing else is added: no weapon is stopped that was not a projectile, no ability is blocked.
//
// The verdict is `targetVerdict` (control bar, sim and AI alike): the caster is free, and the ground is clear for the wall, as `scrap/tow.ts` asks for a wreck set down: the terrain is open
// there and no object stands in the footprint but the caster. Otherwise `illegalLocation`. A refused press does not start the reload (the kernel starts it on `markTriggered`).
// The component keeps no state; the wall's own life is its lifetime. No random draw (the wall's lifetime is a single value).

import type { ProjectorConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, PowerSlot, PowerTarget, SimObject, Sleep, Vec2, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { isLegalToBuild, potentialCollisions } from '../construction/placement';
import { hasStatus } from '../core/status';
import { cos, HALF_PI, sin } from '../math/dmath';
import { groundHeight } from '../ocl/runtime';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { moduleKey } from './slots';

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

export class ProjectorBody implements Component, SpecialPowerUpdate {
  readonly type = 'projector';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: ProjectorConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** Where the wall stands and which way its long side runs: `forward` ahead of the caster, across its heading. */
  site(): { at: Vec2; yaw: number } {
    const { obj, cfg } = this;
    return { at: { x: obj.pos.x + cos(obj.yaw) * cfg.forward, y: obj.pos.y + sin(obj.yaw) * cfg.forward }, yaw: obj.yaw + HALF_PI };
  }

  /** The ground is open for the wall and nothing but the caster stands in its footprint. */
  private clear(at: Vec2, yaw: number): boolean {
    const { world, obj, cfg } = this;
    const template = world.content.template(cfg.wall);
    if (template === undefined) return false;
    if (isLegalToBuild(world, null, cfg.wall, at, yaw, ['terrain']) !== 'ok') return false;
    for (const o of potentialCollisions(world, template.geometry, at.x, at.y, yaw)) {
      if (o.id === obj.id || hasStatus(o.status, 'noCollisions') || o.containedBy !== null || o.slots.physics?.isAirborne() === true) continue;
      return false;
    }
    return true;
  }

  /** Whether the caster may project a wall now (the shared verdict). */
  targetVerdict(_power: string, _target: PowerTarget): CommandRejectReason | null {
    const { obj } = this;
    if (obj.containedBy !== null || dead(obj) || hasStatus(obj.status, 'underConstruction')) return 'invalidTarget';
    const { at, yaw } = this.site();
    return this.clear(at, yaw) ? null : 'illegalLocation';
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj, cfg } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    const { at, yaw } = this.site();
    const wall = world.create(cfg.wall, obj.owner, { x: at.x, y: at.y, z: groundHeight(world, at.x, at.y) }, yaw, { producer: obj.id });
    world.buildComplete(wall);
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* the wall outlives its caster: its own lifetime ends it */ }

  writeHash(_h: HashWriter): void { /* stateless */ }
}

export const projectorFactory: ComponentFactory = {
  type: 'projector',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new ProjectorBody(moduleKey(obj, ctx, 'projector'), obj, config as ProjectorConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const projectorFactories: readonly ComponentFactory[] = [projectorFactory];

persistClasses(ProjectorBody);
