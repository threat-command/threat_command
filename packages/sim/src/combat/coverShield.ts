// Owner: 2050 (Null Directive, docs/plans/null-directive-completion.md WP3). `coverShield`: the Phalanx's shield. Spec: docs/components/cover-shield.md.
//
// A direct-fire shot aimed at a friendly unit is taken by a Phalanx instead when the friend stands within `radius` of the Phalanx, the shooter is inside the Phalanx's front arc (`arcDegrees`) and
// the Phalanx is nearer the shooter than the friend is. The Phalanx takes the hit through its own armour. Area damage (a weapon with any radius, flame, poison, radiation), subdual and status damage and
// healing are not covered. Several Phalanxes: the one nearest the friend takes it, ties by object id. A dead, unfinished or disabled Phalanx covers nothing.
// The seam is `dealWeaponDamage` (combat/radiusDamage.ts), which asks `coverFor` only in a world where some object carries the component (`coverShieldActive`): content that does not configure
// the type registers no factory (parts/u2050.ts), so no other world pays for the check or changes.

import type { CoverShieldConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, WeaponDef, World } from '../contracts';
import { hasStatus } from '../core/status';
import { cos, sin, PI } from '../math/dmath';
import { persistClasses } from '../persist/registry';
import { DAMAGE_HEALING, isNonHealthDamage } from './damage';
import type { WeaponBonus } from './data';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');
const offline = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
/** Damage types that are area or over-time by nature: the shield does not stop them even when a weapon gives them no radius. */
const AREA_TYPES: readonly string[] = ['flame', 'poison', 'radiation'];

// persist: derived - the worlds that hold a shield, marked by each component's `onCreate` (a load runs it again on every rebuilt object)
const active = new WeakSet<World>();

class CoverShield implements Component {
  readonly type = 'coverShield';
  /** Cosine of half the front arc, from the deterministic maths module. */
  readonly cosHalfArc: number;

  constructor(readonly key: string, readonly obj: SimObject, readonly cfg: CoverShieldConfig, private readonly world: World) {
    this.cosHalfArc = cos((cfg.arcDegrees / 2) * (PI / 180));
  }

  onCreate(_ctx: Ctx): void { active.add(this.world); }

  /** This shield is up: the Phalanx stands finished and online. */
  up(): boolean { return !gone(this.obj) && !offline(this.obj) && (this.obj.slots.body?.health ?? 0) > 0; }

  writeHash(_h: HashWriter): void { /* stateless: positions, facing and the weapon are read from the world on each shot */ }
}

export const coverShieldFactory: ComponentFactory = {
  type: 'coverShield',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new CoverShield(moduleKey(obj, ctx, 'coverShield'), obj, config as CoverShieldConfig, ctx.world);
  },
};

export const coverShieldFactories: readonly ComponentFactory[] = [coverShieldFactory];

/** True when some object of this world carries the component. */
export function coverShieldActive(world: World): boolean {
  return active.has(world);
}

/** A shot that no area covers: a weapon with no radius that hurts health and is not flame, poison or radiation. What `coverShield` and `brace` (combat/brace.ts) stop. */
export function isDirectHealthShot(weapon: WeaponDef, bonus: WeaponBonus): boolean {
  if (weapon.primaryRadius * bonus.radius > 0 || weapon.secondaryRadius * bonus.radius > 0) return false;
  return !(isNonHealthDamage(weapon.damageType) || weapon.damageType === DAMAGE_HEALING || AREA_TYPES.includes(weapon.damageType));
}

/** Whether the point `(vx, vy)` away from `o` (squared length `lenSqr`) lies inside the front arc of `o`'s facing; `cosHalfArc` is the cosine of half the arc (math/dmath). A point on `o` itself counts. */
export function inFrontArc(o: { readonly yaw: number }, vx: number, vy: number, lenSqr: number, cosHalfArc: number): boolean {
  return !(lenSqr > 0 && vx * cos(o.yaw) + vy * sin(o.yaw) < cosHalfArc * Math.sqrt(lenSqr));
}

/**
 * The Phalanx that takes a direct shot at `victim` instead, or null. `shooter` is the firing object (null: a launcher that is gone covers nothing, as the shot has no line).
 * Pure reads of the world; the caller redirects the damage.
 */
export function coverFor(world: World, weapon: WeaponDef, bonus: WeaponBonus, shooter: SimObject | undefined, victim: SimObject): SimObject | null {
  if (shooter === undefined) return null;
  if (!isDirectHealthShot(weapon, bonus)) return null;
  if (victim.template.kinds.includes('structure') || victim.layer === 'air' || hasStatus(victim.status, 'airborneTarget')) return null;
  if (world.relationship(victim.owner, shooter.owner) !== 'enemies') return null;
  const sx = shooter.pos.x;
  const sy = shooter.pos.y;
  const shooterToVictim = sqr(victim.pos.x - sx) + sqr(victim.pos.y - sy);
  let best: SimObject | null = null;
  let bestDist = 0;
  for (const o of world.objects()) {
    if (o === victim) continue;
    const c = o.components.find((x): x is CoverShield => x instanceof CoverShield);
    if (c === undefined || !c.up()) continue;
    if (o.owner !== victim.owner && world.relationship(o.owner, victim.owner) !== 'allies') continue;
    const toVictim = sqr(victim.pos.x - o.pos.x) + sqr(victim.pos.y - o.pos.y);
    if (toVictim > c.cfg.radius * c.cfg.radius) continue;
    const vx = sx - o.pos.x;
    const vy = sy - o.pos.y;
    const toShooter = vx * vx + vy * vy;
    if (toShooter >= shooterToVictim) continue; // the Phalanx must stand nearer the shooter than the friend does
    if (!inFrontArc(o, vx, vy, toShooter, c.cosHalfArc)) continue; // outside the front arc
    if (best === null || toVictim < bestDist || (toVictim === bestDist && o.id < best.id)) { best = o; bestDist = toVictim; }
  }
  return best;
}

function sqr(x: number): number {
  return x * x;
}

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The component has no state of its own; a load runs `onCreate` again, which marks the rebuilt world.
persistClasses(CoverShield);
