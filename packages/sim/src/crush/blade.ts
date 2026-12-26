// Owner: 2050 (FI-6b-1, docs/components/crush-blade.md). `crushBlade`: the Anvil's dozer blade. Every `scanTicks` it looks for a structure of the listed `kinds` (the walls and tank traps `defensiveWall`, and the
// scrap `wreck`) that is not an ally's, whose crushable level is below the Anvil's crusher level, and that lies in front of its nose: the first `reach` of ground ahead, across the width of the hull. What it finds is
// crushed: a wall dies of `crush` damage; a wreck is removed at once, so the scrap in it is never gathered. Nothing is drawn from the logic RNG (candidates are taken in ascending id), and a blade with nothing in
// front changes nothing, so the stream stays where it was. There is no state to save: the scan is a stateless poll, as the wreck cover's is.
//
// The pathfinder is not changed: an order across a wall still plans round it. The blade flattens what the Anvil drives up to, and what lies at the end of its path, which is where a wreck wall or a tank trap line
// is met in play. Only 2050 content configures `crushBlade` (parts/u2050.ts), so no Zero Hour world is touched.

import type { CrushBladeConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { makeDamageInfo } from '../combat/damage';
import { HUGE_DAMAGE_AMOUNT } from '../combat/radiusDamage';
import { moduleKey } from '../combat/slots';
import { hasStatus } from '../core/status';
import { cos, sin } from '../math/dmath';
import { persistClasses } from '../persist/registry';
import { boundingCircleRadius } from '../spatial/geometry';
import { crusherLevelOf } from './squish';

/** Larger than any crushable structure's bounding radius: the centre search is widened by it and the edge test is exact. */
const REACH_PAD = 40;

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || (o.slots.body?.health ?? 1) <= 0;

/**
 * The scan both the blade and the Ram charge use: every object of `kinds` (and that `accept`s) that is not an ally's, has a crushable level below `level` and lies ahead of `obj`'s nose by at most `reach`, across the
 * width of its hull, is crushed, in ascending id: a wreck is removed at once, anything else dies of `crush` damage. Draws nothing from the RNG.
 */
export function crushAhead(world: World, obj: SimObject, level: number, reach: number, kinds: readonly string[], accept?: (o: SimObject) => boolean): void {
  const crushable = (o: SimObject): boolean => {
    if (o.id === obj.id || gone(o)) return false;
    if (!kinds.some((k) => o.template.kinds.includes(k))) return false;
    if (world.relationship(obj.owner, o.owner) === 'allies') return false;
    if (accept !== undefined && !accept(o)) return false;
    return level > (o.template.crush?.crushableLevel ?? 0);
  };
  const g = obj.geometry;
  const major = g.majorRadius;
  const minor = g.shape === 'box' ? g.minorRadius : g.majorRadius;
  const c = cos(obj.yaw);
  const s = sin(obj.yaw);
  const near = world.services.partition.inRange({ x: obj.pos.x, y: obj.pos.y, z: 0 }, major + reach + REACH_PAD, 'center2d', crushable).sort((a, b) => a.id - b.id);
  for (const o of near) {
    // the victim's centre in the hull's frame: ahead of the centre (lx), across the hull (ly)
    const dx = o.pos.x - obj.pos.x;
    const dy = o.pos.y - obj.pos.y;
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;
    const r = boundingCircleRadius(o.geometry);
    if (lx <= 0 || lx - major > r + reach || Math.abs(ly) > minor + r) continue;
    if (o.template.kinds.includes('wreck')) world.destroy(o.id);
    else world.damage(o.id, makeDamageInfo({ source: obj.id, sourcePlayer: obj.owner, damageType: 'crush', deathType: 'crushed', amount: HUGE_DAMAGE_AMOUNT }));
  }
}

export class CrushBlade implements Component {
  readonly type = 'crushBlade';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: CrushBladeConfig, private readonly world: World) {}

  update(_ctx: UpdateContext): Sleep {
    const { obj, world, cfg } = this;
    if (gone(obj)) return SLEEP_FOREVER;
    const level = crusherLevelOf(obj);
    if (level > 0 && (obj.disabled[0] ?? 0) === 0 && !hasStatus(obj.status, 'underConstruction')) crushAhead(world, obj, level, cfg.reach, cfg.kinds);
    return cfg.scanTicks;
  }

  writeHash(_h: HashWriter): void {}
}

export const crushBladeFactory: ComponentFactory = {
  type: 'crushBlade',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new CrushBlade(moduleKey(obj, ctx, 'crushBlade'), obj, config as CrushBladeConfig, ctx.world),
};

export const crushBladeFactories: readonly ComponentFactory[] = [crushBladeFactory];

persistClasses(CrushBlade);
