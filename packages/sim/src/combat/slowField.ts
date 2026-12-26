// Owner: 2050 (Kiln Pyre Slag, docs/components/slow-field.md). `slowField`: the helper of a molten patch that slows the enemy ground vehicles standing in it.
//
// Every `scanTicks` (the config's `scanMs`) the field takes the objects within `radius` of it, centre to centre, that are ground vehicles (kind `vehicle`, not an aircraft, on the ground layer, standing in the
// open) and enemies of the field's owner, and caps each one's locomotors at `speedPercent` of their top speed (`Locomotor.capSpeedPercent`). A vehicle that is no longer in range, or that has died, is freed at the
// next scan; when the field itself ends (its lifetime, damage) every vehicle it holds is freed at once. Infantry, aircraft, structures, allies and the owner's own vehicles are never touched.
//
// Two fields over one vehicle set the same cap, so the first to lose it frees the vehicle until the other's next scan (at most `scanTicks`). The cap is the locomotor's own per-instance override, the one the
// Fray's wreck tow also uses: a vehicle that is both towing and in Slag takes whichever wrote last. No random draw; objects are visited in ascending id order. State: the held ids (hashed and saved).

import type { SlowFieldConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import type { LocomotionImpl } from '../move/locomotion';
import { persistClasses } from '../persist/registry';
import { moduleKey } from './slots';

/** The config after `convertUnits`: `scanMs` is ticks and `speedPercent` a fraction. */
export type SlowFieldRuntimeConfig = Omit<SlowFieldConfig, 'scanMs' | 'speedPercent'> & { scanTicks: number; speedFraction: number };

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || (o.slots.body?.health ?? 0) <= 0;

/** A ground vehicle: kind `vehicle`, never an aircraft, on the ground. Soldiers and structures are not. */
export const isSlowable = (o: SimObject): boolean => o.template.kinds.includes('vehicle') && !o.template.kinds.includes('aircraft') && o.layer === 'ground';

function setCap(o: SimObject, percent: number | null): void {
  const loco = o.slots.locomotion as LocomotionImpl | undefined;
  if (loco === undefined) return;
  for (const l of loco.set.locomotors) l.capSpeedPercent(percent);
}

export class SlowField implements Component {
  readonly type = 'slowField';
  private held: ObjectId[] = [];

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: SlowFieldRuntimeConfig, private readonly world: World) {}

  private release(id: ObjectId): void {
    const o = this.world.get(id);
    if (o !== undefined && !gone(o)) setCap(o, null);
  }

  update(_ctx: UpdateContext): Sleep {
    const { world, obj, cfg } = this;
    if (gone(obj)) { this.onDie(); return SLEEP_FOREVER; }
    const inside = world.services.partition
      .inRange(obj.pos, cfg.radius, 'center2d', (o) => o !== obj && !gone(o) && o.containedBy === null && isSlowable(o) && world.relationship(obj.owner, o.owner) === 'enemies')
      .map((o) => o.id)
      .sort((a, b) => a - b);
    for (const id of this.held) if (!inside.includes(id)) this.release(id);
    for (const id of inside) setCap(world.get(id)!, cfg.speedFraction * 100);
    this.held = inside;
    return cfg.scanTicks;
  }

  /** A field that dies (its lifetime ends it through a kill) frees every vehicle it holds. */
  onDie(): void {
    for (const id of this.held) this.release(id);
    this.held = [];
  }

  /** `world.destroy` passes through `onDestroy`, not `onDie`: a patch removed outright frees its vehicles too. */
  onDestroy(): void {
    this.onDie();
  }

  writeHash(h: HashWriter): void {
    h.u32(this.held.length);
    for (const id of this.held) h.u32(id);
  }
}

export const slowFieldFactory: ComponentFactory = {
  type: 'slowField',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new SlowField(moduleKey(obj, ctx, 'slowField'), obj, config as SlowFieldRuntimeConfig, ctx.world);
  },
};

export const slowFieldFactories: readonly ComponentFactory[] = [slowFieldFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The held ids are its state; the cap itself is the locomotor's saved override.
persistClasses(SlowField);
