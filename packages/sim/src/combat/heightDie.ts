// Owner: WP-C. heightDie: kills the object when it falls to a height above the terrain (EA HeightDieUpdate.cpp:107-215).
// Spec: docs/components/height-die.md

import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import { boundingCircleRadius, groundHeight } from './geom';
import { killObject } from './lifetime';
import type { CombatRuntime } from './runtime';
import { moduleKey } from './slots';
import { persistClasses } from '../persist/registry';

export interface HeightDieConfig {
  /** Height above the terrain at which the object dies. */
  targetHeight: number;
  /** Count structures under the object as ground (the tallest one within its bounding circle). */
  targetHeightIncludesStructures?: boolean;
  /** Only die while descending. */
  onlyWhenMovingDown?: boolean;
  /** Put the object on the ground when it dies. */
  snapToGroundOnDeath?: boolean;
  /** Does nothing for this long after creation. */
  initialDelayTicks?: number;
}

class HeightDie implements Component {
  readonly type = 'heightDie';
  private hasDied = false;
  private last: Vec3 = { x: -1, y: -1, z: -1 };
  private earliestDeath = -1;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: HeightDieConfig, private readonly world: World) {}

  update(ctx: UpdateContext): Sleep {
    const cfg = this.cfg;
    if (this.earliestDeath < 0) this.earliestDeath = ctx.tick + (cfg.initialDelayTicks ?? 0);
    if (this.earliestDeath > ctx.tick) return 1;
    const pos = this.obj.pos;
    if (!this.hasDied) {
      const movingDown = pos.z < this.last.z;
      const directionOk = cfg.onlyWhenMovingDown === true ? movingDown : true;
      const terrain = groundHeight(this.world, pos.x, pos.y, 0);
      let target = terrain + cfg.targetHeight;
      if (cfg.targetHeightIncludesStructures === true) {
        let tallest = 0;
        const r = boundingCircleRadius(this.obj.geometry);
        for (const o of this.world.services.partition.inRange(pos, r, 'boundingSphere3d', (c) => c !== this.obj && c.template.kinds.includes('structure'))) {
          const h = o.geometry.shape === 'sphere' ? o.geometry.majorRadius : o.geometry.height;
          if (h > tallest) tallest = h;
        }
        if (tallest > cfg.targetHeight) target = tallest + terrain;
      }
      if (pos.z < target && directionOk) {
        if (cfg.snapToGroundOnDeath === true || pos.z < terrain) pos.z = terrain;
        killObject(this.world, this.obj);
        this.hasDied = true;
      }
    }
    this.last = { x: pos.x, y: pos.y, z: pos.z };
    return this.hasDied || hasStatus(this.obj.status, 'destroyed') ? SLEEP_FOREVER : 1;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.hasDied);
    h.f64(this.last.x);
    h.f64(this.last.y);
    h.f64(this.last.z);
    h.f64(this.earliestDeath);
  }
}

// persist: derived - the combat runtime, reachable as services.combat.runtime
export function heightDieFactory(rt: CombatRuntime): ComponentFactory {
  return {
    type: 'heightDie',
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      rt.bind(ctx.world);
      return new HeightDie(moduleKey(obj, ctx, 'heightDie'), obj, config as HeightDieConfig, ctx.world);
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(HeightDie);
