// Owner: WP-A (Milestone 6b). `smartBombTargetHoming` and `bunkerBuster`: the two update modules a dropped bomb can carry (docs/components/deliver-payload.md).
//
//  - `smartBombTargetHoming` (EA `SmartBombTargetHomingUpdate.cpp`, the MOAB): once `DeliverPayload` has told it where the aircraft was sent (`setTargetPosition`), a bomb that is
//    significantly above the ground slides its x and y toward that spot every tick, by `1 - CourseCorrectionScalar`, keeping its height. The scalar is clamped to [0, 1].
//  - `bunkerBuster` (EA `BunkerBusterBehavior.cpp`): when the bomb dies, if the player owns the required upgrade, it kills (or, with an occupant-damage weapon, harms and forces out) the
//    occupants of the garrisoned building it was aimed at, then fires its shockwave weapon at that building. The seismic effect and the FX are presentation.

import type { Component, ComponentFactory, ObjectId, SimObject, Vec3, World } from '../contracts';
import { neutralBonus } from '../combat/bonuses';
import { dealWeaponDamage } from '../combat/radiusDamage';
import { makeDamageInfo } from '../combat/damage';
import { bodyOf, moduleKey, projectileOf } from '../combat/slots';
import { placeObject, isSignificantlyAboveTerrain } from '../ocl/runtime';
import { withState } from '../persist/registry';

interface SmartBombRuntime { courseCorrectionScalar: number }
interface BunkerBusterRuntime {
  upgradeRequired: string | null;
  seismicEffectRadius: number;
  seismicEffectMagnitude: number;
  shockwaveWeapon: string | null;
  occupantDamageWeapon: string | null;
}

export const smartBombTargetHomingFactory: ComponentFactory = {
  type: 'smartBombTargetHoming',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as SmartBombRuntime;
    const world = ctx.world;
    const st = {
      received: false,
      target: { x: 0, y: 0, z: 0 } as Vec3,
    };
    const c: Component & { setTargetPosition(p: Vec3): void } = withState({
      type: 'smartBombTargetHoming',
      key: moduleKey(obj, ctx, 'smartBombTargetHoming'),
      // "DEBUG_ASSERTCRASH( target.length() > 0 )": a zero coord is ignored
      setTargetPosition(p) {
        if (!(p.x * p.x + p.y * p.y + p.z * p.z > 0)) return;
        st.target = { x: p.x, y: p.y, z: p.z };
        st.received = true;
        world.wake(obj, c);
      },
      update() {
        if (!st.received) return 1;
        if (!isSignificantlyAboveTerrain(world, obj)) return 1;
        const status = Math.max(0, Math.min(1, cfg.courseCorrectionScalar));
        const toward = 1 - status;
        placeObject(world, obj, st.target.x * toward + obj.pos.x * status, st.target.y * toward + obj.pos.y * status, obj.pos.z);
        return 1;
      },
      writeHash(h) {
        h.bool(st.received);
        h.f64(st.target.x);
        h.f64(st.target.y);
        h.f64(st.target.z);
      },
    }, st);
    return c;
  },
};

/** The object a bomb was aimed at: the garrisoned or bustable building at its aim point, else undefined. */
function victimAt(world: World, obj: SimObject): SimObject | undefined {
  const aim = projectileOf(obj)?.aimPoint ?? null;
  if (aim === null) return undefined;
  return world.services.partition.inRange(aim, 20, 'center2d', (o) => o !== obj && (o.slots.garrison !== undefined || o.slots.contain !== undefined))[0];
}

export const bunkerBusterFactory: ComponentFactory = {
  type: 'bunkerBuster',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as BunkerBusterRuntime;
    const world = ctx.world;
    return {
      type: 'bunkerBuster',
      key: moduleKey(obj, ctx, 'bunkerBuster'),
      onDie() {
        if (cfg.upgradeRequired !== null && !world.players[obj.owner]?.upgrades.has(cfg.upgradeRequired)) return; // "if ( ! weaponUpgraded ) return"
        const target = victimAt(world, obj);
        const where: Vec3 = target === undefined ? { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z } : { x: target.pos.x, y: target.pos.y, z: target.pos.z };
        const bustable = target?.slots.garrison;
        if (target !== undefined && bustable !== undefined) {
          const harm = cfg.occupantDamageWeapon === null ? undefined : world.content.weapons?.get(cfg.occupantDamageWeapon);
          const ids: ObjectId[] = [...bustable.passengers()];
          for (const id of ids) {
            const p = world.get(id);
            if (p === undefined) continue;
            if (harm !== undefined) {
              bustable.remove(p); // `harmAndForceExitAllContained`: out, and 100 of the weapon's damage
              bodyOf(p)?.attemptDamage(makeDamageInfo({ source: obj.id, sourcePlayer: obj.owner, damageType: harm.damageType, deathType: harm.deathType, amount: 100 }));
            } else {
              bodyOf(p)?.kill(obj.id); // `killAllContained`
            }
          }
        }
        const shock = cfg.shockwaveWeapon === null ? undefined : world.content.weapons?.get(cfg.shockwaveWeapon);
        if (shock !== undefined) {
          dealWeaponDamage(world, { weapon: shock, bonus: neutralBonus(), sourceId: obj.id, sourcePlayer: obj.owner, victimId: null, pos: where, selfIds: [obj.id] });
        }
      },
      writeHash() {},
    };
  },
};
