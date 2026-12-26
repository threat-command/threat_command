// Owner: WP-C. Radius damage: who a weapon's damage reaches and how much (EA Weapon.cpp:1221 `dealDamageInternal`,
// 3.5 of the plan). Spec: docs/components/armor-and-damage.md (section "Radius damage").

import type { ObjectId, PlayerIndex, SimObject, Vec3, World } from '../contracts';
import { hasStatus } from '../core/status';
import type { WeaponDef } from '../contracts';
import type { WeaponBonus } from './data';
import { makeDamageInfo } from './damage';
import { pointToSphere3d } from './geom';
import { coverFor, coverShieldActive } from './coverShield';
import { hardLightActive, hardLightFor } from './hardLight';
import { historicBonusBlast } from './historicBonus';
import { braceActive, braceBlocks } from './brace';
import { plowActive, plowScale } from './plow';
import { lineHitActive, lineHitAfter } from './lineHit';

/** EA `HUGE_DAMAGE_AMOUNT`: what a suicide weapon deals to its own source. */
export const HUGE_DAMAGE_AMOUNT = 999999;

export interface DamageEvent {
  weapon: WeaponDef;
  bonus: WeaponBonus;
  /** Whom the damage is attributed to (the launcher when a projectile detonates). */
  sourceId: ObjectId | null;
  sourcePlayer: PlayerIndex | null;
  /** The direct target; null for a projectile detonation or a ground shot. Always damaged, whatever the affects flags say. */
  victimId: ObjectId | null;
  /** Where the damage lands when there is no victim (a victim's own position overrides it). */
  pos: Vec3;
  /** Objects the blast skips unless the weapon `affects` itself: the firer and its projectile. */
  selfIds: readonly ObjectId[];
}

function airborne(o: SimObject): boolean {
  return o.layer === 'air' || hasStatus(o.status, 'airborneTarget');
}

/**
 * Deals one weapon's damage and returns the point it was centred on (the primary victim's position, else `ev.pos`), or null when nothing was dealt (the victim is gone, a brace
 * took the shot, or a suicide weapon). Rules (all from EA):
 *  - With a primary victim the blast is centred on the victim's position and the victim is always hit.
 *  - Candidates are every object whose 3D bounding sphere is within `max(primaryRadius, secondaryRadius) * radiusBonus`;
 *    with radius 0 only the primary victim is hit.
 *  - An object within the primary radius takes primary damage, any other candidate secondary damage.
 *  - A candidate that is not the primary victim is skipped when it is the firer (unless `self`), a similar ally
 *    (`notSimilar`), airborne (`notAirborne`), or of a relationship the weapon does not list (`allies`, `enemies`, `neutrals`).
 */
export function dealWeaponDamage(world: World, ev: DamageEvent): Vec3 | null {
  const { weapon, bonus } = ev;
  historicBonusBlast(world, weapon, ev.sourceId, ev.pos); // EA dealDamageInternal 1240: counted before this blast's damage
  let primaryVictim = ev.victimId === null ? undefined : world.get(ev.victimId);
  if (ev.victimId !== null && primaryVictim === undefined) return null; // the target is gone (EA damages nothing in that case)
  // 2050 (docs/components/hard-light.md): a Hardline wall across the line to the victim takes a direct shot instead. Asked only in a world that has a wall.
  if (primaryVictim !== undefined && hardLightActive(world)) {
    const wall = hardLightFor(world, weapon, bonus, ev.sourceId === null ? undefined : world.get(ev.sourceId), primaryVictim);
    if (wall !== null) primaryVictim = wall;
  }
  // 2050 (docs/components/cover-shield.md): a Phalanx standing between the shooter and a friend takes a direct shot instead. Asked only in a world that has a Phalanx.
  if (primaryVictim !== undefined && coverShieldActive(world)) {
    const cover = coverFor(world, weapon, bonus, ev.sourceId === null ? undefined : world.get(ev.sourceId), primaryVictim);
    if (cover !== null) primaryVictim = cover;
  }
  // 2050 (docs/components/brace-aegis.md): a braced victim takes nothing from a direct shot out of its front arc. Asked only in a world that has a brace.
  if (primaryVictim !== undefined && braceActive(world) && braceBlocks(world, weapon, bonus, ev.sourceId === null ? undefined : world.get(ev.sourceId), primaryVictim)) return null;
  const pos: Vec3 = primaryVictim === undefined ? ev.pos : { x: primaryVictim.pos.x, y: primaryVictim.pos.y, z: primaryVictim.pos.z };

  const primaryRadius = weapon.primaryRadius * bonus.radius;
  const secondaryRadius = weapon.secondaryRadius * bonus.radius;
  const primaryDamage = weapon.primaryDamage * bonus.damage;
  const secondaryDamage = weapon.secondaryDamage * bonus.damage;
  const radius = Math.max(primaryRadius, secondaryRadius);
  const primaryRadiusSqr = primaryRadius * primaryRadius;

  // Weapon.cpp:1285-1303: a weapon with no radius and `SUICIDE` (`TerroristSuicideNotARealWeapon`, the Demolitions button) kills its firer outright and does nothing else
  const killsSelf = weapon.radiusDamageAffects.includes('suicide');
  if (radius === 0 && killsSelf) {
    const firer = ev.sourceId === null ? undefined : world.get(ev.sourceId);
    if (firer !== undefined) {
      world.damage(firer.id, makeDamageInfo({
        source: ev.sourceId, sourcePlayer: ev.sourcePlayer, damageType: weapon.damageType, deathType: weapon.deathType, amount: HUGE_DAMAGE_AMOUNT, weapon: weapon.id,
      }));
    }
    return null;
  }

  let candidates: readonly SimObject[];
  if (radius > 0) candidates = world.services.partition.inRange(pos, radius, 'boundingSphere3d');
  else candidates = primaryVictim === undefined ? [] : [primaryVictim];

  const source = ev.sourceId === null ? undefined : world.get(ev.sourceId);
  const affectsSelf = weapon.radiusDamageAffects.includes('self');
  const suicide = weapon.radiusDamageAffects.includes('suicide');

  const plowing = plowActive(world);
  for (const cur of candidates) {
    const distSqr = radius > 0 ? sqr(pointToSphere3d(pos, cur)) : 0;
    if (radius > 0 && distSqr > radius * radius) continue;
    let killSelf = false;
    if (cur !== primaryVictim) {
      if (suicide && source !== undefined && cur === source) killSelf = true;
      else {
        if (!affectsSelf && ev.selfIds.includes(cur.id)) continue;
        if (weapon.radiusDamageAffects.includes('notSimilar') && source !== undefined && cur.template.id === source.template.id
          && world.relationship(cur.owner, source.owner) === 'allies') continue;
        if (weapon.radiusDamageAffects.includes('notAirborne') && airborne(cur)) continue;
        const rel = ev.sourcePlayer === null ? 'neutral' : world.relationship(cur.owner, ev.sourcePlayer);
        const needed = rel === 'allies' ? 'allies' : rel === 'enemies' ? 'enemies' : 'neutrals';
        if (!weapon.radiusDamageAffects.includes(needed)) continue;
      }
    }
    const base = killSelf ? HUGE_DAMAGE_AMOUNT : distSqr <= primaryRadiusSqr ? primaryDamage : secondaryDamage;
    // 2050 (combat/plow.ts): a Plow cuts what a shooter in its front arc does. Asked only in a world that has a Plow.
    const amount = killSelf || !plowing ? base : base * plowScale(world, source, cur);
    world.damage(cur.id, makeDamageInfo({
      source: ev.sourceId,
      sourcePlayer: ev.sourcePlayer,
      damageType: weapon.damageType,
      deathType: weapon.deathType,
      amount,
      weapon: weapon.id,
    }));
  }
  // 2050 (docs/components/pierce-chain.md): the shot goes on through a line or chains on. Asked only in a world that has a piercing or chaining shooter.
  if (lineHitActive(world)) lineHitAfter(world, ev, primaryVictim);
  return { x: pos.x, y: pos.y, z: pos.z };
}

function sqr(x: number): number {
  return x * x;
}
