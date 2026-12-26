// Owner: 2050 (docs/plans/2050-generals-fray-build.md section 1.4, slice F6). The Fray Mirage: units look like wrecks, nothing is hidden.
//
// `wreckGuise` sits on a Fray ground unit and fills `slots.disguise` with `{ template: <the wreck>, player: 0, guise: 'wreck' }` while the unit is covered. The existing snapshot path then shows an
// enemy a neutral scrap heap and the owner and allies the unit. The `guise` mark is what the two enemy-side hooks read: `combat/targeting.ts` (auto-acquire skips the unit) and the computer player's
// `perceives` (doctrine/threat.ts). An explicit attack order still lands, as on any wreck, and nothing here touches stealth, so a detector reveals nothing. The Bomb Truck's disguise carries no mark.
//
// `mirage` is the projector on the Mirage truck. Every `scanTicks` it covers each of its owner's `wreckGuise` units within `radius` x the owner's named factor (read once per scan) that has not
// fired or acted against an enemy for `quietSeconds` and moves at no more than `maxSpeedPercent` of its top speed (assumption A2). A cover lasts to the next scan and a little over; a shot after the scan breaks it at once
// (the slot reads the last shot tick), and so does any other hostile act (`noteHostileAct`: Override, a capture), a unit that moves or leaves the radius is not renewed. State (saved, hashed): the tick each unit's cover runs to and the tick it was last renewed.
// Only 2050 content configures either component (parts/u2050.ts), so no Zero Hour world is touched.

import type { MirageConfig, WreckGuiseConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus } from '../core/status';
import { playerFactor } from '../player/factors';
import { persistClasses } from '../persist/registry';
import { moduleKey, weaponsOf } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || (o.slots.body?.health ?? 0) <= 0;

export class WreckGuise implements Component {
  readonly type = 'wreckGuise';
  /** The tick the cover runs to (exclusive); a tick at or past it is uncovered. */
  private until = -1;
  /** The tick a Mirage last renewed the cover: a shot after it ends the cover. */
  private renewed = -1;
  /** The tick of the unit's last hostile act that is not a shot (Override, capture): like a shot, it ends the cover and keeps the Mirage from renewing it for `quietSeconds`. */
  private hostile = -1;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: WreckGuiseConfig, private readonly world: World) {
    obj.slots.disguise = {
      disguised: () => {
        if (this.world.tick >= this.until || (weaponsOf(this.obj)?.lastShotTick() ?? -1) > this.renewed || this.hostile >= this.renewed) return null;
        const template = this.world.content.template(this.cfg.template);
        return template === undefined ? null : { template, player: 0, guise: 'wreck' };
      },
    };
  }

  /** The Mirage covers the unit from `now` to `until`. */
  cover(now: number, until: number): void {
    this.renewed = now;
    this.until = until;
  }

  /** The unit did something hostile at `now` (assumption A2 read as "any hostile act"): the cover ends and is not renewed until it has been still and quiet for `quietSeconds`. */
  noteHostile(now: number): void {
    this.hostile = now;
  }

  /** The later of the unit's last shot and its last other hostile act, -1 for none. */
  lastHostile(): number {
    return Math.max(weaponsOf(this.obj)?.lastShotTick() ?? -1, this.hostile);
  }

  update(_ctx: UpdateContext): Sleep {
    return SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.f64(this.until);
    h.f64(this.renewed);
    if (this.hostile >= 0) h.f64(this.hostile); // written only once there is one, so a world with no such act hashes as before
  }
}

const guiseOf = (o: SimObject): WreckGuise | undefined => o.components.find((c) => c.type === 'wreckGuise') as WreckGuise | undefined;

/** A hostile act that is not a weapon shot (Override, a capture): the unit's cover, if it has one, ends as it does on a shot. No effect on a unit without `wreckGuise`. */
export function noteHostileAct(o: SimObject, now: number): void {
  guiseOf(o)?.noteHostile(now);
}

/** The config as the sim reads it: a key ending in `Percent` is converted to a multiplier on load (`maxSpeedPercent` 40 arrives as `maxSpeedFraction` 0.4). */
type MirageRuntime = Omit<MirageConfig, 'maxSpeedPercent'> & { maxSpeedFraction: number };

export class Mirage implements Component {
  readonly type = 'mirage';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: MirageRuntime, private readonly world: World) {}

  update(ctx: UpdateContext): Sleep {
    const { obj, world, cfg } = this;
    if (gone(obj)) return SLEEP_FOREVER;
    if (hasStatus(obj.status, 'underConstruction')) return cfg.scanTicks;
    const factor = cfg.radiusFactor === undefined ? 1 : playerFactor(world, obj.owner, cfg.radiusFactor); // once per scan, never per unit
    const radius = cfg.radius * factor;
    const quiet = Math.round(cfg.quietSeconds * TICKS_PER_SECOND);
    const now = ctx.tick;
    const until = now + cfg.scanTicks + 1;
    const near = world.services.partition.inRange({ x: obj.pos.x, y: obj.pos.y, z: 0 }, radius, 'center2d', (o) => o.owner === obj.owner && o.id !== obj.id);
    for (const o of near) {
      const guise = guiseOf(o as SimObject);
      if (guise === undefined || gone(o as SimObject) || (o as SimObject).containedBy !== null) continue;
      const last = guise.lastHostile();
      if (last >= 0 && now - last < quiet) continue;
      const v = o.slots.physics?.velocity;
      const speed = v === undefined ? 0 : Math.sqrt(v.x * v.x + v.y * v.y);
      const top = o.slots.locomotion?.maxSpeed?.() ?? 0;
      if (speed > top * cfg.maxSpeedFraction) continue;
      guise.cover(now, until);
    }
    return cfg.scanTicks;
  }

  writeHash(_h: HashWriter): void {}
}

export const wreckGuiseFactory: ComponentFactory = {
  type: 'wreckGuise',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new WreckGuise(moduleKey(obj, ctx, 'wreckGuise'), obj, config as WreckGuiseConfig, ctx.world),
};

export const mirageFactory: ComponentFactory = {
  type: 'mirage',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx): Component => new Mirage(moduleKey(obj, ctx, 'mirage'), obj, config as unknown as MirageRuntime, ctx.world),
};

export const wreckGuiseFactories: readonly ComponentFactory[] = [wreckGuiseFactory, mirageFactory];

persistClasses(WreckGuise, Mirage);
