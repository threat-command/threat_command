// Owner: WP-A (Milestone 6b). `container.parachute`: EA `ParachuteContain.cpp` (the paradrop Rangers, tank drop, the cargo plane's crates, an ejected pilot). A parachute object holds exactly
// one rider. It falls with its rider in freefall, opens `ParachuteOpenDist` below where it started, steers to a landing spot (the one `DeliverPayload` set, else a clear one within 100) on
// its `normal` locomotor set, and on touching the ground lets the rider out and dies. Docs: docs/components/deliver-payload.md.
//
// It is the transport container (`contain/open.ts`) plus this module's own life: the base component keeps the rider list, so everything is forwarded to it. Differences from EA, in the
// spec: the sway (pitch and roll, `LowAltitudeDamping`) is presentation and not simulated, only its two construction draws are kept so the stream stays aligned; the rider hangs a fixed
// distance under the chute (its height) because the sim has no bones.

import type { Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, SimObject, UpdateContext, Vec3, World } from '../contracts';
import { containTransportFactory } from '../contain/open';
import { makeDamageInfo } from '../combat/damage';
import { bodyOf, moduleKey } from '../combat/slots';
import { hasStatus, setCondition, setStatus } from '../core/status';

const clearStatus = (words: SimObject['status'], name: string): void => setStatus(words, name, false);
import type { LocomotionImpl } from '../move/locomotion';
import { groundHeight } from '../ocl/runtime';
import { findPositionAround } from '../spatial/findPosition';
import { withState } from '../persist/registry';

/** `ParachuteContain` module data after `convertUnits` (angular rates in radians per tick); the last two have no key in the v4 descriptor and keep EA's defaults. */
interface ParachuteRuntime {
  pitchRateMaxRadPerTick: number;
  rollRateMaxRadPerTick: number;
  lowAltitudeDamping: number;
  parachuteOpenDist: number;
  freeFallDamagePercent?: number;
  killWhenLandingInWaterSlop?: number;
}

/** EA `ParachuteContainModuleData` defaults of the two keys the descriptor leaves out. */
export const FREE_FALL_DAMAGE_PERCENT = 0.5;
export const KILL_WHEN_LANDING_IN_WATER_SLOP = 10;
/** Where the module has not yet read its start height (EA `NO_START_Z`). */
const NO_START_Z = 1e9;

/** The surface other modules use: `DeliverPayload` points the chute at the spot it must land on. */
export interface ParachuteSlot { setOverrideDestination(pos: Vec3): void }

export const containParachuteFactory: ComponentFactory = {
  type: 'container.parachute',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx) {
    const cfg = config as ParachuteRuntime;
    const world = ctx.world;
    const inner = containTransportFactory.create(obj, { ...(config as object), initialPayload: null, payloadTemplateName: null }, ctx);
    const contain = obj.slots.contain as NonNullable<typeof obj.slots.contain>;
    const dmg = cfg.freeFallDamagePercent ?? FREE_FALL_DAMAGE_PERCENT;
    const waterSlop = cfg.killWhenLandingInWaterSlop ?? KILL_WHEN_LANDING_IN_WATER_SLOP;

    // EA constructor: two draws for the sway rates, and the PARACHUTING status
    world.rng.real(-cfg.pitchRateMaxRadPerTick, cfg.pitchRateMaxRadPerTick);
    world.rng.real(-cfg.rollRateMaxRadPerTick, cfg.rollRateMaxRadPerTick);
    setStatus(obj.status, 'parachuting');

    const st = {
      opened: false,
      startZ: NO_START_Z,
      landingSet: false,
      landing: { x: 0, y: 0, z: 0 } as Vec3,
      landed: false,
    };

    const rider = (): SimObject | undefined => {
      const id = contain.passengers()[0];
      return id === undefined ? undefined : world.get(id);
    };

    /** EA `positionRider`: the rider hangs under the chute (its height), never below the ground. */
    const positionRider = (r: SimObject): void => {
      const hang = r.geometry.height;
      let z = obj.pos.z - hang;
      const ground = groundHeight(world, obj.pos.x, obj.pos.y);
      if (z < ground) z = ground; // "don't let him go below ground"
      r.pos.x = obj.pos.x;
      r.pos.y = obj.pos.y;
      r.pos.z = z;
      r.yaw = obj.yaw;
    };

    /** EA `onRemoving` (after `OpenContain::onRemoving` released the rider). */
    const onRemoving = (r: SimObject): void => {
      clearStatus(r.status, 'parachuting');
      setStatus(obj.status, 'noCollisions'); // "it is just ephemeral at this point"
      positionRider(r);
      setCondition(r.conditions, 'freefall', false);
      setCondition(r.conditions, 'parachuting', false);
      // "temporarily mark the guy as being allowed to fall" (his locomotor's stick-to-ground would otherwise hold him): gravity acts on a rider with a zero force
      r.slots.physics?.scrub();
      r.slots.physics?.applyForce({ x: 0, y: 0, z: 0 });
      if (r.slots.ai !== undefined) {
        const ctrl = world.players[r.owner];
        if (ctrl !== undefined && ctrl.type === 'computer') r.slots.ai.attackMove({ x: r.pos.x, y: r.pos.y }); // "hunt, as per Dustin's request"
        else r.slots.ai.stop(); // become idle
      }
      // if we land in the water, we die; outside the map, too ("otherwise we exist outside the PartitionManager like a cheater")
      const e = world.map.fullExtent;
      const off = r.pos.x < e.lo.x || r.pos.x > e.hi.x || r.pos.y < e.lo.y || r.pos.y > e.hi.y;
      let wet = false;
      try {
        wet = r.layer === 'ground' && world.services.terrain.isUnderWater(r.pos.x, r.pos.y);
      } catch {
        wet = false;
      }
      if (wet) bodyOf(r)?.attemptDamage(makeDamageInfo({ source: null, sourcePlayer: null, damageType: 'water', deathType: 'flooded', amount: 999999 }));
      else if (off) bodyOf(r)?.kill();
    };

    const removeAllContained = (): void => {
      for (const id of [...contain.passengers()]) {
        const r = world.get(id);
        if (r === undefined) continue;
        contain.remove(r);
        onRemoving(r);
      }
    };

    const forward = (name: keyof Component): unknown => {
      const f = inner[name];
      return typeof f === 'function' ? (f as (...a: unknown[]) => unknown).bind(inner) : undefined;
    };

    // save/load stage 2: the inner transport contain (its riders) is state of this component too
    const parachute: Component & ParachuteSlot = withState(withState({
      type: 'container.parachute',
      key: moduleKey(obj, ctx, 'container.parachute'),
      onCreate: forward('onCreate') as Component['onCreate'],
      onBuildComplete: forward('onBuildComplete') as Component['onBuildComplete'],
      onSold: forward('onSold') as Component['onSold'],
      onContained: forward('onContained') as Component['onContained'],
      onDisabledEdge: forward('onDisabledEdge') as Component['onDisabledEdge'],
      onOwnerChanged: forward('onOwnerChanged') as Component['onOwnerChanged'],
      onContentChanged: forward('onContentChanged') as Component['onContentChanged'],
      setOverrideDestination(pos) {
        st.landing = { x: pos.x, y: pos.y, z: pos.z };
        st.landingSet = true;
      },
      update(c: UpdateContext) {
        inner.update?.(c);
        if (obj.containedBy !== null) return 1; // still in the aircraft (EA: held)
        const r = rider();
        const ground = groundHeight(world, obj.pos.x, obj.pos.y);
        if (st.startZ === NO_START_Z) {
          st.startZ = obj.pos.z;
          // "we ejected too close to the ground, and there isn't enough room to open the chute": fudge so the pilot does not slam into the ground
          if (st.startZ - ground < 2 * cfg.parachuteOpenDist) st.startZ = ground + 2 * cfg.parachuteOpenDist;
        }
        if (!st.opened) {
          if (Math.abs(st.startZ - obj.pos.z) >= cfg.parachuteOpenDist) {
            st.opened = true;
            setCondition(obj.conditions, 'freefall', false);
            setCondition(obj.conditions, 'parachuting');
            if (r !== undefined) {
              setCondition(r.conditions, 'freefall', false);
              setCondition(r.conditions, 'parachuting');
            }
            // "look for a good place to land": the one DeliverPayload set, else any clear place within 100
            if (obj.slots.ai !== undefined) {
              let target: Vec3 = { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z };
              if (st.landingSet) {
                target = st.landing;
                const loco = (obj.slots.locomotion as LocomotionImpl | undefined)?.locomotor;
                if (loco !== undefined) {
                  loco.ultraAccurate = true;
                  // once open, "setCloseEnoughDist( 10 ), setCloseEnoughDist3D( FALSE )": it lands within 10 of the spot, judged on the ground plane (a copy: the definition is shared)
                  loco.def = { ...loco.def, closeEnoughDist: 10, closeEnoughDist3D: false };
                }
              } else {
                const found = findPositionAround(world, target, { minRadius: 0, maxRadius: 100 });
                if (found !== null) target = found;
              }
              obj.slots.ai.moveTo({ x: target.x, y: target.y });
            }
          } else if (r !== undefined) {
            setCondition(r.conditions, 'parachuting', false);
            setCondition(r.conditions, 'freefall');
          }
        }
        // unopened, or empty, chutes don't collide with anything; opened, loaded ones do
        if (!st.opened || r === undefined) {
          setStatus(obj.status, 'noCollisions');
          if (r !== undefined) setStatus(r.status, 'noCollisions');
        } else {
          clearStatus(obj.status, 'noCollisions');
          clearStatus(r.status, 'noCollisions');
        }
        if (obj.slots.locomotion !== undefined && !hasStatus(obj.status, 'dying') && !hasStatus(obj.status, 'destroyed')) obj.slots.locomotion.useSet(st.opened ? 'normal' : 'freefall');
        if (r !== undefined) positionRider(r);
        if (!st.landed && st.opened === true && r !== undefined && obj.pos.z - ground <= 0.001) {
          // `onCollide(NULL)`: the chute reached the ground; the rider comes out and the chute dies
          st.landed = true;
          removeAllContained();
          bodyOf(obj)?.kill();
          return 1;
        }
        // "If we have lost our passenger for whatever reason, die early."
        if (r === undefined && !hasStatus(obj.status, 'dying')) bodyOf(obj)?.kill();
        // the collide system doesn't always collide us with the ground if we fall into water: force the issue
        if (!hasStatus(obj.status, 'dying') && obj.layer === 'ground') {
          let wet = false;
          try {
            wet = world.services.terrain.isUnderWater(obj.pos.x, obj.pos.y);
          } catch {
            wet = false;
          }
          // the terrain service has no water height: a chute within the slop of the ground over water is the same test
          if (wet && obj.pos.z - ground < waterSlop) bodyOf(obj)?.kill();
        }
        return 1;
      },
      onDie(c: Ctx, info: DeathInfo) {
        // "if we are airborne when killed, the guy falls screaming to his death"
        const r = rider();
        const airborne = obj.pos.z - groundHeight(world, obj.pos.x, obj.pos.y) > -9 * world.gameData.gravity;
        if (airborne && r !== undefined) {
          removeAllContained();
          if (dmg > 0) {
            const body = bodyOf(r);
            if (body !== undefined) {
              body.attemptDamage(makeDamageInfo({ source: info.damage.source, sourcePlayer: info.damage.sourcePlayer, damageType: 'falling', deathType: 'splatted', amount: body.maxHealth * dmg }));
            }
          }
          r.slots.physics?.applyForce({ x: 0, y: 0, z: 0 });
        }
        inner.onDie?.(c, info);
      },
      writeHash(h: HashWriter) {
        inner.writeHash(h);
        h.bool(st.opened);
        h.f64(st.startZ);
        h.bool(st.landingSet);
        h.f64(st.landing.x);
        h.f64(st.landing.y);
        h.f64(st.landing.z);
        h.bool(st.landed);
      },
    }, st), inner);
    // `DeliverPayload` reaches the chute through the object's contain slot (the base container): it gets the override call too
    Object.assign(contain, { setOverrideDestination: parachute.setOverrideDestination, isSpecialZeroSlotContainer: () => true });
    return parachute;
  },
};

export type { ObjectId, World };
