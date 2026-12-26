// Owner: 2050 (Fray scrap refit, the Magpie's Plow; docs/skins/2050/fray.json, tools/content/assignments.json "Plow"). `plow`: an object upgrade that cuts the damage a shooter in its
// front arc does to it. While the object holds the upgrade (`cfg.upgrade`, read from `obj.upgrades`), damage from an enemy inside the front arc (`arcDegrees`, centred on its facing) is
// `damagePercent` of what it would be. The sides and the rear are unchanged, and so is any damage with no shooter (fire, poison, a wreck).
//
// The seam is `dealWeaponDamage` (combat/radiusDamage.ts): it asks `plowScale` for each object it damages, only in a world where some object carries the component (`plowActive`). A content
// set with no Plow registers no factory (parts/u2050.ts), so no other world pays for the check or changes its hash. The pierce and chain hits (lineHit.ts) do not ask it.
//
// State: none beyond the component's config; the upgrade is read from the object each time. Arithmetic is + - * / and the deterministic cos from math/dmath.

import type { PlowConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, World } from '../contracts';
import { cos, PI } from '../math/dmath';
import { persistClasses } from '../persist/registry';
import { inFrontArc } from './coverShield';
import { moduleKey } from './slots';

/** The config after the unit conversion: the percent is read as a fraction (`damageFraction`). */
type PlowRuntimeConfig = Omit<PlowConfig, 'damagePercent'> & { damageFraction: number };

// persist: derived - the worlds that hold a Plow, marked by each component's `onCreate` (a load runs it again on every rebuilt object)
const active = new WeakSet<World>();

export class Plow implements Component {
  readonly type = 'plow';
  /** Cosine of half the front arc, from the deterministic maths module. */
  private readonly cosHalfArc: number;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: PlowRuntimeConfig, private readonly world: World) {
    this.cosHalfArc = cos((cfg.arcDegrees / 2) * (PI / 180));
  }

  onCreate(_ctx: Ctx): void { active.add(this.world); }

  /** True while the object holds the upgrade that fits the Plow. */
  fitted(): boolean {
    return this.cfg.upgrade !== null && this.obj.upgrades.has(this.cfg.upgrade);
  }

  /** The cosine of half the front arc (read by `plowScale`). */
  cosHalf(): number { return this.cosHalfArc; }

  /** The share of the damage that gets through from the front. */
  share(): number { return this.cfg.damageFraction; }

  writeHash(_h: HashWriter): void {}
}

export const plowFactory: ComponentFactory = {
  type: 'plow',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new Plow(moduleKey(obj, ctx, 'plow'), obj, config as unknown as PlowRuntimeConfig, ctx.world);
  },
};

export const plowFactories: readonly ComponentFactory[] = [plowFactory];

/** True when some object of this world carries `plow`. */
export function plowActive(world: World): boolean {
  return active.has(world);
}

/**
 * The factor on the damage `shooter` does to `victim`: `damagePercent` as a fraction when the victim holds a fitted Plow, the shooter is an enemy and stands inside the victim's front arc;
 * 1 otherwise (no shooter, no Plow, a friend, or a shot from the side or rear). Pure reads of the world.
 */
export function plowScale(world: World, shooter: SimObject | undefined, victim: SimObject): number {
  if (shooter === undefined) return 1;
  const plow = victim.components.find((c): c is Plow => c instanceof Plow);
  if (plow === undefined || !plow.fitted()) return 1;
  if (world.relationship(victim.owner, shooter.owner) !== 'enemies') return 1;
  const vx = shooter.pos.x - victim.pos.x;
  const vy = shooter.pos.y - victim.pos.y;
  return inFrontArc(victim, vx, vy, vx * vx + vy * vy, plow.cosHalf()) ? plow.share() : 1;
}

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). It holds no state of its own, so a load only runs `onCreate` again, which marks the rebuilt world.
persistClasses(Plow);
