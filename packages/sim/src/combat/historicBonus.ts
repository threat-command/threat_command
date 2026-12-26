// Owner: WP-C. EA's historic weapon bonus (Weapon.cpp `dealDamageInternal` 1240-1275): a weapon that lands `HistoricBonusCount` blasts within `HistoricBonusRadius` inside
// `HistoricBonusTime` fires its `HistoricBonusWeapon` at the place (the napalm missiles and the Inferno Cannon start a firestorm that way). The record is per weapon and
// shared by every firer, as EA keeps it on the template. Spec: docs/components/weapon.md (R11).

import type { HashWriter, SimObject, Vec3, WeaponDef, World } from '../contracts';
import { computeBonus, neutralBonus } from './bonuses';
import { historicBonusOf } from './data';
import { runFireOcl } from './detonation';
import type { CombatService } from './runtime';
import { dealWeaponDamage } from './radiusDamage';
import { persistClasses } from '../persist/registry';
import { atan2 } from '../math/dmath';
import { centerOf } from './geom';
import { projectileOf, weaponsOf } from './slots';

interface Hit {
  tick: number;
  x: number;
  y: number;
}

/** The blasts each historic-bonus weapon has dealt lately, oldest first, by weapon id. Only weapons that have a historic bonus are recorded. */
export class HistoricDamageLog {
  private readonly byWeapon = new Map<string, Hit[]>();

  get size(): number {
    return this.byWeapon.size;
  }

  /**
   * One blast of `def` at `pos` on `tick`. Returns true when it completes the count (EA: the earlier hits within the radius and the time, `>= count - 1`), which also clears the
   * record (EA's "E3 hack": no second firestorm from the same hits); otherwise the blast is recorded, after the check.
   */
  blast(def: WeaponDef, pos: Vec3, tick: number): boolean {
    const bonus = historicBonusOf(def);
    if (bonus === null) return false;
    let list = this.byWeapon.get(def.id);
    if (list === undefined) {
      list = [];
      this.byWeapon.set(def.id, list);
    }
    // EA trims by the game's HistoricDamageLimit (5000 ms in the stock data, never below a weapon's own window); a hit older than the window cannot count again, so it is dropped here
    const oldest = tick - bonus.timeTicks;
    while (list.length > 0 && (list[0] as Hit).tick < oldest) list.shift();
    const r2 = bonus.radius * bonus.radius;
    let count = 0;
    for (const h of list) {
      const dx = pos.x - h.x;
      const dy = pos.y - h.y;
      if (dx * dx + dy * dy <= r2) count++;
    }
    if (count >= bonus.count - 1) {
      list.length = 0;
      return true;
    }
    list.push({ tick, x: pos.x, y: pos.y });
    return false;
  }

  writeHash(h: HashWriter): void {
    const ids = [...this.byWeapon.keys()].sort();
    h.u32(ids.length);
    for (const id of ids) {
      const list = this.byWeapon.get(id) as Hit[];
      h.str(id);
      h.u32(list.length);
      for (const e of list) {
        h.u32(e.tick);
        h.f64(e.x);
        h.f64(e.y);
      }
    }
  }
}

/**
 * Called as a weapon's blast is dealt (EA `dealDamageInternal`, before the damage): records it and, when it completes the historic count, fires the bonus weapon from the
 * source at `pos` (EA `createAndFireTempWeapon`: a fresh weapon, loaded, one shot at the place, no range test).
 */
export function historicBonusBlast(world: World, def: WeaponDef, sourceId: number | null, pos: Vec3): void {
  const bonus = historicBonusOf(def);
  if (bonus === null) return;
  const rt = (world.services.combat as CombatService | undefined)?.runtime;
  if (rt === undefined || !rt.historic.blast(def, pos, world.tick)) return;
  const source = sourceId === null ? undefined : world.get(sourceId);
  const temp = rt.data.weapon(bonus.weapon);
  if (source === undefined || temp === undefined) return;
  // EA: a projectile's blast is dealt with the projectile as the source (DumbProjectileBehavior / MissileAIUpdate `handleProjectileDetonation(.., obj, ..)`), so the bonus weapon's
  // fire list is created there, at the blast; a weapon that deals its damage directly has its firer as the source.
  fireTempWeapon(world, rt.data.globalBonuses, temp, source, pos, def.projectile !== null ? pos : undefined);
}

function fireTempWeapon(world: World, globals: Parameters<typeof computeBonus>[0], def: WeaponDef, source: SimObject, pos: Vec3, listAt?: Vec3): void {
  const flags = new Set<string>(weaponsOf(source)?.bonusConditions() ?? []);
  const bonus = flags.size === 0 ? neutralBonus() : computeBonus(globals, def, flags);
  const at = { x: pos.x, y: pos.y, z: pos.z };
  if (def.projectile !== null && world.content.template(def.projectile) !== undefined) {
    const proj = world.create(def.projectile, source.owner, centerOf(source), atan2(at.y - source.pos.y, at.x - source.pos.x));
    const slotObj = projectileOf(proj);
    if (slotObj === undefined) {
      world.destroy(proj.id);
      return;
    }
    slotObj.launch({ launcher: source.id, victim: null, destination: at, weapon: def, bonusConditions: [...flags].sort() });
    world.emit({ type: 'projectileLaunched', projectile: proj.id, source: source.id, weapon: def.id });
    runFireOcl(world, def, source, listAt);
    return;
  }
  dealWeaponDamage(world, { weapon: def, bonus, sourceId: source.id, sourcePlayer: source.owner, victimId: null, pos: at, selfIds: [source.id] });
  runFireOcl(world, def, source, listAt);
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(HistoricDamageLog);
