// Owner: 2050 (Fray generals, slice F5; docs/plans/2050-generals-fray-build.md section 1.4). `campSnare`: when a Camp finishes (an unpack counts), and the owner holds `requiresUpgrade`, it makes one
// `template` (the free Snare Post) `offset` beside it while the owner's free Posts number fewer than its Camps. Count-based: no hashed state, an Ark packing and unpacking makes none while both Posts
// stand, and a lost Post comes back with the next Camp.

import type { CampSnareConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';
import { moduleKey } from '../combat/slots';
import { groundHeight } from '../ocl/runtime';
import { persistClasses } from '../persist/registry';

const alive = (o: SimObject): boolean => !hasStatus(o.status, 'destroyed') && !hasStatus(o.status, 'dying');

export class CampSnare implements Component {
  readonly type = 'campSnare';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: CampSnareConfig, private readonly world: World) {}

  onBuildComplete(_ctx: Ctx): void {
    const { world, obj, cfg } = this;
    if (world.players[obj.owner]?.upgrades.has(cfg.requiresUpgrade) !== true) return;
    let camps = 0;
    let posts = 0;
    for (const o of world.objects()) {
      if (o.owner !== obj.owner || !alive(o)) continue;
      if (o.id === obj.id || o.components.some((c) => c.type === 'campSnare')) camps++;
      if (o.template.id === cfg.template) posts++;
    }
    if (posts >= camps) return;
    const x = obj.pos.x + cfg.offset;
    const y = obj.pos.y;
    const made = world.create(cfg.template, obj.owner, { x, y, z: groundHeight(world, x, y) }, obj.yaw);
    world.buildComplete(made);
    made.producer = obj.id;
  }

  writeHash(_h: HashWriter): void {}
}

export const campSnareFactory: ComponentFactory = {
  type: 'campSnare',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new CampSnare(moduleKey(obj, ctx, 'campSnare'), obj, config as CampSnareConfig, ctx.world),
};

export const campSnareFactories: readonly ComponentFactory[] = [campSnareFactory];

persistClasses(CampSnare);
