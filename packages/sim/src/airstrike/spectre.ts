// Owner: WP-A (A2) (Milestone 6b). The Spectre Gunship: EA `SpectreGunshipDeploymentUpdate.cpp` (on the command centre) and `SpectreGunshipUpdate.cpp` (on the gunship). Docs:
// docs/components/spectre.md.
//
//   spectreGunshipDeployment  taken as the power's update module (one per Spectre level, each behind its own `RequiredScience`; the first that passes takes the power, so a multi-level
//                             Spectre makes one gunship): it makes a gunship `GunshipTemplateName` at the map edge farthest from the target (its orbit radius there is the default 0: the module
//                             data has no key for it), pointed at the target, gives the gunship the power at the target (the gunship's own `power.ability` forwards it to its
//                             `spectreGunship`) and starts the command centre's recharge.
//   spectreGunship            INSERTING: the gunship flies at a point on a circle of GunshipOrbitRadius round the target, recomputed every tick as EA does it (the perigee/apogee mix at
//                             OrbitInsertionSlope, kept between 0.5 and 0.8); within the radius it is ORBITING for OrbitTime, its gattling gunner free. Every HowitzerFiringRate ticks it picks a
//                             target (an enemy in the reticle, at least 0.75 of the orbit radius away; a computer player also anywhere in the attack area) and the gunner fires at it while
//                             the aim walks toward it StrafingIncrement per tick; after HowitzerFollowLag ticks of the aim sitting on the spot it fires the howitzer at it, with a random offset.
//                             Then DEPARTING straight ahead, and the gunship is deleted when it is off the map.
// `gattlingWeapon` of the descriptor names the gunner OBJECT (EA `GattlingTemplateName`), despite its name.
// Differences from EA, in the spec: the afterburner, the decals, the strafe smoke and the sounds are presentation; the player's reticle is moved with `setOverridableDestination` (no
// command type for it yet); `AllowInvalidPosition` has no counterpart (the sim's locomotion does not clamp an air goal to the map); the gunner "attacking" is AI orders as EA gives them.

import type { Component, ComponentFactory, HashWriter, ObjectId, PowerSlot, SimObject, UpdateContext, Vec2, Vec3, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { neutralBonus } from '../combat/bonuses';
import { dealWeaponDamage } from '../combat/radiusDamage';
import { moduleKey } from '../combat/slots';
import { hasCondition, hasStatus, setCondition } from '../core/status';
import { effectivelyDead } from '../heal/wake';
import type { LocomotionImpl } from '../move/locomotion';
import { atan2, cos, hypot, sin } from '../math/dmath';
import { groundHeight, placeObject } from '../ocl/runtime';
import { findClosestEdgePoint, findFarthestEdgePoint, isInsideFullExtent } from '../power/edge';
import { finishTrackedByPower, tagTrackedByPower } from '../power/creator';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import { withState } from '../persist/registry';

const ORBIT_INSERTION_SLOPE_MAX = 0.8;
const ORBIT_INSERTION_SLOPE_MIN = 0.5;

interface SpectreRuntime {
  specialPower: string | null;
  howitzerWeapon: string | null;
  gattlingWeapon: string | null;
  randomOffsetForHowitzer: number;
  targetingReticleRadius: number;
  orbitInsertionSlope: number;
  gunshipOrbitRadius: number;
  howitzerFiringRateTicks: number;
  howitzerFollowLagTicks: number;
  strafingIncrement: number;
  attackAreaRadius: number;
  orbitTimeTicks: number;
}

export type GunshipStatus = 'idle' | 'inserting' | 'orbiting' | 'departing';
const GSTATUS: readonly GunshipStatus[] = ['idle', 'inserting', 'orbiting', 'departing'];

export interface SpectreHandle {
  status(): GunshipStatus;
  /** The point it is flying at now (the "satellite" on the orbit circle). */
  satellite(): Vec2;
  /** Where the gunner is aiming and where the howitzer would fall (before the random offset). */
  gattlingTarget(): Vec2;
  gunner(): ObjectId | null;
  /** `setSpecialPowerOverridableDestination`: move the reticle (kept inside the attack area). */
  setOverridableDestination(pos: Vec2): void;
}
// persist: shell - filled by the factory, so a load's rebuilt object registers its own handle
const handles = new WeakMap<SimObject, SpectreHandle>();
export const spectreOf = (obj: SimObject): SpectreHandle | undefined => handles.get(obj);

const dist2 = (a: Vec2, b: Vec2): number => hypot(a.x - b.x, a.y - b.y);

export const spectreGunshipFactory: ComponentFactory = {
  type: 'spectreGunship',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as SpectreRuntime;
    const world = ctx.world;
    const st = {
      status: 'idle' as GunshipStatus,
      initial: { x: 0, y: 0, z: 0 } as Vec3,
      override: { x: 0, y: 0, z: 0 } as Vec3,
      satellite: { x: obj.pos.x, y: obj.pos.y, z: 0 } as Vec3,
      gattlingTarget: { x: 0, y: 0, z: 0 } as Vec3,
      shootAt: { x: 0, y: 0, z: 0 } as Vec3,
      escapeTick: 0,
      okToFire: 0,
      gunner: null as ObjectId | null,
      slot: null as PowerSlot | null,
    };

    const power = (): PowerSlot | null => {
      if (st.slot === null && cfg.specialPower !== null) st.slot = world.powers.slotsOf(obj).find((s) => s.def.id === cfg.specialPower) ?? null;
      return st.slot;
    };
    const loco = (): LocomotionImpl | undefined => obj.slots.locomotion as LocomotionImpl | undefined;
    const useSet = (name: string): void => {
      obj.slots.locomotion?.useSet(name);
      const l = loco()?.locomotor;
      if (l !== undefined) l.ultraAccurate = true; // "set ultra-accurate just so AI won't try to adjust our dest"
    };
    const gunnerObj = (): SimObject | undefined => (st.gunner === null ? undefined : world.get(st.gunner));

    const cleanUp = (): void => {
      const g = gunnerObj();
      if (g !== undefined) world.destroy(g.id);
    };

    const intent = (p: string, target: { pos?: Vec2; obj?: ObjectId }): boolean => {
      const sp = power();
      if (sp === null || sp.def.id !== p) return false;
      const at = target.pos ?? (target.obj === undefined ? undefined : world.get(target.obj)?.pos);
      if (at === undefined) return false;
      st.initial = { x: at.x, y: at.y, z: groundHeight(world, at.x, at.y) };
      st.override = { ...st.initial };
      st.gattlingTarget = { ...st.initial };
      // "MAKE TWEAKS TO AI SO SHIP MOVES PRETTY": the transit locomotor; the gunner aboard holds its fire until orbit insertion
      useSet('panic');
      setCondition(obj.conditions, 'door1Closing', false);
      setCondition(obj.conditions, 'door1Opening');
      setCondition(obj.conditions, 'jetAfterburner');
      st.status = 'inserting';
      const contain = obj.slots.contain;
      if (contain !== undefined && cfg.gattlingWeapon !== null && world.content.template(cfg.gattlingWeapon) !== undefined) {
        const g = world.create(cfg.gattlingWeapon, obj.owner, { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, obj.yaw);
        world.buildComplete(g);
        if (contain.canContain(g)) contain.add(g);
        st.gunner = g.id;
        world.setDisabled(g, 'paralyzed', true);
      }
      sp.markTriggered({ x: st.initial.x, y: st.initial.y }, target.obj);
      return true;
    };

    const departing = (): void => {
      // "head off the map in the direction you are facing"
      const exit = { x: obj.pos.x + cos(obj.yaw) * 99999, y: obj.pos.y + sin(obj.yaw) * 99999 };
      obj.slots.ai?.moveTo(exit);
      const g = gunnerObj();
      if (g !== undefined) world.setDisabled(g, 'paralyzed', true);
      useSet('panic');
      setCondition(obj.conditions, 'door1Closing', false);
      setCondition(obj.conditions, 'door1Opening');
      setCondition(obj.conditions, 'jetAfterburner');
      cleanUp();
    };

    /** The nearest enemy of the ship within `radius` of `center` that is not too close to the ship (EA `PartitionFilterLiveMapEnemies` + `isFairDistanceFromShip`). */
    const findTarget = (center: Vec3, radius: number): SimObject | undefined => {
      for (const e of world.services.partition.inRange(center, radius, 'boundingCircle2d', (o) => !effectivelyDead(o) && world.relationship(obj.owner, o.owner) === 'enemies')) {
        if (hasStatus(e.status, 'stealthed') && !hasStatus(e.status, 'detected')) continue;
        if (dist2(obj.pos, e.pos) > cfg.gunshipOrbitRadius * 0.75) return e;
      }
      return undefined;
    };

    const c: Component = withState({
      type: 'spectreGunship',
      key: moduleKey(obj, ctx, 'spectreGunship'),
      onCreate() {
        if (cfg.specialPower === null) return;
        addSpecialPowerUpdate(obj, { serves: (p) => p === cfg.specialPower, initiate: (p, t) => intent(p, t) });
      },
      update(u: UpdateContext) {
        if (effectivelyDead(obj) || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed')) return SLEEP_FOREVER;
        const now = u.tick;
        if (st.status === 'inserting' || st.status === 'orbiting') {
          // the perigee is the unit vector from the target to the ship, the apogee a quarter turn from it; the aim point on the orbit is a mix of the two at the insertion slope
          let px = obj.pos.x - st.initial.x;
          let py = obj.pos.y - st.initial.y;
          const distanceToTarget = hypot(px, py);
          if (distanceToTarget > 0) {
            px /= distanceToTarget;
            py /= distanceToTarget;
          }
          const ax = -py;
          const ay = px;
          const n1 = Math.min(ORBIT_INSERTION_SLOPE_MAX, Math.max(ORBIT_INSERTION_SLOPE_MIN, cfg.orbitInsertionSlope));
          const n2 = 1 - n1;
          st.satellite = { x: st.initial.x + (px * n1 + ax * n2) * cfg.gunshipOrbitRadius, y: st.initial.y + (py * n1 + ay * n2) * cfg.gunshipOrbitRadius, z: 0 };
          obj.slots.ai?.moveTo({ x: st.satellite.x, y: st.satellite.y });
          // the reticle stays inside the attack area
          const constraint = cfg.attackAreaRadius - cfg.targetingReticleRadius;
          const dx = st.initial.x - st.override.x;
          const dy = st.initial.y - st.override.y;
          const dl = hypot(dx, dy);
          if (dl > constraint) {
            st.override = { x: st.initial.x - (dx / dl) * constraint, y: st.initial.y - (dy / dl) * constraint, z: st.override.z };
          }
          if (st.status === 'inserting' && distanceToTarget < cfg.gunshipOrbitRadius) {
            st.status = 'orbiting';
            st.escapeTick = now + cfg.orbitTimeTicks;
            const g = gunnerObj();
            if (g !== undefined) world.setDisabled(g, 'paralyzed', false);
            useSet('normal');
            setCondition(obj.conditions, 'door1Opening', false);
            setCondition(obj.conditions, 'door1Closing');
            setCondition(obj.conditions, 'jetAfterburner', false);
          }
        }
        if (st.status === 'orbiting') {
          if (now >= st.escapeTick) {
            cleanUp();
            st.status = 'departing';
            departing();
          } else {
            const g = gunnerObj();
            if (now % cfg.howitzerFiringRateTicks < 1) {
              st.shootAt = { ...st.override };
              let valid = findTarget(st.override, cfg.targetingReticleRadius);
              // computer players also get the whole attack area ("the wide-range auto-acquire is disabled for human players so that the Spectre requires babysitting")
              if (valid === undefined && world.players[obj.owner]?.type !== 'human') {
                valid = findTarget(st.initial, cfg.attackAreaRadius);
                if (valid !== undefined) st.shootAt = { x: valid.pos.x, y: valid.pos.y, z: valid.pos.z };
              }
              if (g !== undefined) {
                if (valid !== undefined) g.slots.ai?.attackObject(valid.id);
                else g.slots.ai?.attackPosition({ x: st.gattlingTarget.x, y: st.gattlingTarget.y });
              }
              // "IF THE GATTLING GUN HAS BEEN PLINKING THE TARGET LONG ENOUGH, LETS FOLLOW WITH A VOLLEY OF HOWITZER FIRE"
              if (st.okToFire > cfg.howitzerFollowLagTicks && cfg.howitzerWeapon !== null) {
                const wd = world.content.weapons?.get(cfg.howitzerWeapon);
                if (wd !== undefined) {
                  const offs = Math.trunc(cfg.randomOffsetForHowitzer);
                  const x = st.gattlingTarget.x + world.rng.int(-offs, offs);
                  const y = st.gattlingTarget.y + world.rng.int(-offs, offs);
                  dealWeaponDamage(world, { weapon: wd, bonus: neutralBonus(), sourceId: obj.id, sourcePlayer: obj.owner, victimId: null, pos: { x, y, z: st.gattlingTarget.z }, selfIds: [obj.id] });
                }
              }
            }
            // the aim walks toward the next good spot while the gunner is firing
            if (g !== undefined && (hasCondition(g.conditions, 'firingA') || hasCondition(g.conditions, 'betweenFiringShotsA'))) {
              const dx = st.shootAt.x - st.gattlingTarget.x;
              const dy = st.shootAt.y - st.gattlingTarget.y;
              const d = hypot(dx, dy);
              if (d < cfg.strafingIncrement) {
                st.gattlingTarget = { ...st.shootAt };
                st.okToFire++;
              } else {
                st.okToFire = 0;
                st.gattlingTarget = { x: st.gattlingTarget.x + (dx / d) * cfg.strafingIncrement, y: st.gattlingTarget.y + (dy / d) * cfg.strafingIncrement, z: st.gattlingTarget.z };
              }
            }
          }
        } else if (st.status === 'departing') {
          if (!isInsideFullExtent(world, obj.pos)) {
            finishTrackedByPower(obj); // it leaves the map without dying: the power is over
            world.destroy(obj.id);
            st.status = 'idle';
            cleanUp();
          }
        }
        return 1;
      },
      writeHash(h: HashWriter) {
        h.u8(GSTATUS.indexOf(st.status));
        for (const v of [st.initial, st.override, st.satellite, st.gattlingTarget, st.shootAt]) {
          h.f64(v.x);
          h.f64(v.y);
        }
        h.f64(st.escapeTick);
        h.u32(st.okToFire);
        h.u32(st.gunner ?? 0);
      },
    }, st);
    handles.set(obj, {
      status: () => st.status,
      satellite: () => ({ x: st.satellite.x, y: st.satellite.y }),
      gattlingTarget: () => ({ x: st.gattlingTarget.x, y: st.gattlingTarget.y }),
      gunner: () => st.gunner,
      setOverridableDestination(pos) {
        if ((obj.disabled[0] ?? 0) === 0) st.override = { x: pos.x, y: pos.y, z: groundHeight(world, pos.x, pos.y) };
      },
    });
    return c;
  },
};

// ---------------------------------------------------------------------------------------------------------------------------------------------------------

interface DeploymentRuntime {
  specialPower: string | null;
  requiredScience: string | null;
  gunshipTemplateName: string | null;
  attackAreaRadius: number;
  createLocation: string;
}

export const spectreGunshipDeploymentFactory: ComponentFactory = {
  type: 'spectreGunshipDeployment',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as DeploymentRuntime;
    const world = ctx.world;
    const mem = {
      gunshipId: null as ObjectId | null,
    };
    const c: Component = withState({
      type: 'spectreGunshipDeployment',
      key: moduleKey(obj, ctx, 'spectreGunshipDeployment'),
      onCreate() {
        if (cfg.specialPower === null) return;
        addSpecialPowerUpdate(obj, {
          serves: (p) => p === cfg.specialPower,
          // `doesSpecialPowerUpdatePassScienceTest`: this level's extra science
          passesScienceTest: () => cfg.requiredScience === null || (world.players[obj.owner]?.sciences.has(cfg.requiredScience) ?? false),
          initiate: (p, target) => {
            const at = target.pos ?? (target.obj === undefined ? undefined : world.get(target.obj)?.pos);
            if (at === undefined || cfg.gunshipTemplateName === null || world.content.template(cfg.gunshipTemplateName) === undefined) return false;
            const targetPos: Vec3 = { x: at.x, y: at.y, z: groundHeight(world, at.x, at.y) };
            let creation: Vec3;
            switch (cfg.createLocation) {
              case 'createAtEdgeNearSource':
                creation = findClosestEdgePoint(world, obj.pos);
                break;
              case 'createAtEdgeNearTarget':
                creation = findClosestEdgePoint(world, targetPos);
                break;
              case 'createAtEdgeFarthestFromTarget':
              default:
                creation = findFarthestEdgePoint(world, targetPos);
                break;
            }
            // `deltaToCreationPoint` normalised and scaled by (distance + the orbit radius): the orbit radius is not in the module data (0), so the ship is made at the edge point itself
            const ship = world.create(cfg.gunshipTemplateName, obj.owner, { x: creation.x, y: creation.y, z: 0 }, atan2(targetPos.y - creation.y, targetPos.x - creation.x));
            world.buildComplete(ship);
            ship.producer = obj.id;
            tagTrackedByPower(ship, obj.id); // the gunship reports the firing's end when it is gone (`completeWhenLast`; none in Zero Hour)
            ship.layer = 'air';
            const preferred = (ship.slots.locomotion as LocomotionImpl | undefined)?.locomotor.preferredHeight ?? 0;
            placeObject(world, ship, creation.x, creation.y, preferred);
            mem.gunshipId = ship.id;
            // the gunship's own module takes the power at the target (it forwards it to its `spectreGunship`), then this module's power recharges
            const shipSlot = world.powers.slotsOf(ship).find((s) => s.def.id === p);
            shipSlot?.initiate({ pos: { x: targetPos.x, y: targetPos.y }, source: target.source }, target.source ?? 'player');
            world.powers.slotsOf(obj).find((s) => s.def.id === p)?.markTriggered({ x: targetPos.x, y: targetPos.y });
            return true;
          },
        });
      },
      update(): number {
        const sold = hasStatus(obj.status, 'sold') || hasStatus(obj.status, 'underConstruction') || effectivelyDead(obj);
        return sold ? SLEEP_FOREVER : 1;
      },
      writeHash(h: HashWriter) {
        h.u32(mem.gunshipId ?? 0);
      },
    }, mem);
    return c;
  },
};

export type { World };
