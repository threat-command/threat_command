// Owner: 2050 (FI-6a-7, docs/components/blink-override.md). `blink`: the Wraith's jump. A special power with a position target: the object is placed at the point (`teleportTo`, spatial/teleport.ts), over
// whatever lies between, when the point is
//
//   - within `range` of it (centre to centre, 2D),
//   - on a cell its owner sees now (clear: not fogged, not shrouded), and
//   - a spot a unit of its own shape can stand on (`legalSpot`: on the map, no cliff, no impassable cell, no water, nothing in the way).
//
// The verdict is `targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI alike, so a point the AI picks is a point the sim accepts. A refusal does not start the
// reload (the kernel starts it only on `markTriggered`). The component keeps no state; the reload is the power slot's. No random draw.

import type { BlinkConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, PowerSlot, PowerTarget, SimObject, Sleep, Vec2, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { legalSpot, teleportTo } from '../spatial/teleport';
import { moduleKey } from './slots';

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

/** The point a power target names: its position, or the position of the object it names. */
function pointOf(world: World, target: PowerTarget): Vec2 | undefined {
  if (target.pos !== undefined) return { x: target.pos.x, y: target.pos.y };
  const t = target.obj === undefined ? undefined : world.get(target.obj);
  return t === undefined ? undefined : { x: t.pos.x, y: t.pos.y };
}

export class BlinkBody implements Component, SpecialPowerUpdate {
  readonly type = 'blink';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: BlinkConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** Whether the caster may blink to `at` now (the shared verdict). */
  targetVerdict(_power: string, target: PowerTarget): 'invalidTarget' | null {
    const { world, obj, cfg } = this;
    if (obj.containedBy !== null || dead(obj) || hasStatus(obj.status, 'underConstruction')) return 'invalidTarget';
    const at = pointOf(world, target);
    if (at === undefined) return 'invalidTarget';
    const dx = at.x - obj.pos.x;
    const dy = at.y - obj.pos.y;
    if (dx * dx + dy * dy > cfg.range * cfg.range) return 'invalidTarget';
    const size = world.vision.cellSize;
    const lo = world.map.extent.lo;
    if (world.vision.cell(obj.owner, Math.floor((at.x - lo.x) / size), Math.floor((at.y - lo.y) / size)) !== 'clear') return 'invalidTarget';
    return legalSpot(world, obj, at) === null ? 'invalidTarget' : null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    teleportTo(world, obj, pointOf(world, target) as Vec2);
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* nothing to undo */ }

  writeHash(_h: HashWriter): void { /* stateless */ }
}

export const blinkFactory: ComponentFactory = {
  type: 'blink',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new BlinkBody(moduleKey(obj, ctx, 'blink'), obj, config as BlinkConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const blinkFactories: readonly ComponentFactory[] = [blinkFactory];

persistClasses(BlinkBody);
