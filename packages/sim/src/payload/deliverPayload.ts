// Owner: WP-A (Milestone 6b). `ai.deliverPayload`: EA `DeliverPayloadAIUpdate.cpp` (the A-10, the cargo planes, the B-52 and B-3, the Daisy Cutter and napalm aircraft). An aircraft made
// by a `DeliverPayload` creation list flies at the target, drops what it carries once within `DeliveryDistance`, tries again when it misses, and leaves the map. Docs:
// docs/components/deliver-payload.md.
//
// The AI is the ordinary heli-mode machine (`ai/basic.ts`, orders are direct air moves) plus EA's own state machine (APPROACH, DELIVERING, CONSIDER_NEW_APPROACH, RECOVER_FROM_OFF_MAP,
// HEAD_OFF_MAP, CLEAN_UP) and the dive/strafe logic that runs whatever the state. Differences from EA, listed in the spec: the door animation is a model condition only; RECOVER_FROM_OFF_MAP
// does not hide the aircraft (the sim has no hidden-but-alive object); `Turning != 0` in HEAD_OFF_MAP is approximated by the heading having turned away.

import type { ComponentFactory, Locomotion, ObjectId, OclDeliverPayloadStep, SimObject, Vec3, WeaponSlot, World, HashWriter, UpdateContext, Component } from '../contracts';
import { bodyOf, projectileOf, weaponsOf } from '../combat/slots';
import type { CombatWeaponsSlot } from '../combat/slots';
import { hasStatus, setCondition } from '../core/status';
import { atan2, cos, sin } from '../math/dmath';
import type { LocomotionImpl } from '../move/locomotion';
import { buildAi } from '../ai/basic';
import { groundHeight, placeObject } from '../ocl/runtime';
import { findClosestEdgePoint, isInsideFullExtent } from '../power/edge';
import { withState } from '../persist/registry';

/** The delivery data of one run (EA `DeliverPayloadData`), sim units. The OCL step is a superset of it. */
export type DeliveryData = Pick<OclDeliverPayloadStep,
  'deliveryDistance' | 'preOpenDistance' | 'maxAttempts' | 'dropDelayTicks' | 'dropOffset' | 'dropVariance' | 'inheritTransportVelocity' | 'exitPitchRatePerTick' | 'parachuteDirectly'
  | 'visibleItemsDroppedPerInterval' | 'visibleNumBones' | 'visiblePayloadTemplateName' | 'visiblePayloadWeaponTemplate' | 'selfDestructObject' | 'fireWeapon' | 'diveStartDistance'
  | 'diveEndDistance' | 'strafingWeaponSlot' | 'strafeLength' | 'putInContainer'>;

/** EA `DeliverPayloadAIUpdateModuleData`, after `convertUnits` (ms to ticks); the fields beyond `AiCommonConfig` are the module-level delivery data and the door delay. */
interface AiDeliverPayloadRuntime extends Partial<Omit<DeliveryData, 'dropDelayTicks'>> {
  doorDelayTicks?: number;
  dropDelayTicks?: number;
  exitPitchRateRadPerTick?: number;
}

/** What the OCL step and a scripted reinforcement call. */
export interface DeliverPayloadHandle {
  /** EA `deliverPayload(moveToPos, targetPos, data)`: starts the delivery. `delayTicks` is the `DelayDeliveryMax` draw (the aircraft stays disabled until then). */
  deliverPayload(moveTo: Vec3, target: Vec3, data: DeliveryData, delayTicks?: number): void;
  /** True once the aircraft has started to leave: it ignores orders from then on (EA `m_acceptingCommands`). */
  readonly leaving: boolean;
}

/** What tests and the client read of a delivery in progress. */
export type DeliveryView = DeliverPayloadHandle & {
  /** `approach`, `delivering`, `consider`, `recover`, `headOff`, `cleanUp` or `none`. */
  state(): string;
  /** Items dropped so far. */
  delivered(): number;
  /** Where the aircraft was told to fly (EA `getMoveToPos`) and where its payload is aimed (`getTargetPos`). */
  moveTo(): Vec3;
  target(): Vec3;
};
// persist: shell - filled by the factory, so a load's rebuilt object registers its own handle
const handles = new WeakMap<SimObject, DeliveryView>();

/** The `ai.deliverPayload` of an object, or undefined. */
export function deliverPayloadOf(obj: SimObject): DeliveryView | undefined {
  return handles.get(obj);
}

type St = 'none' | 'approach' | 'delivering' | 'consider' | 'recover' | 'headOff' | 'cleanUp';
const ST: readonly St[] = ['none', 'approach', 'delivering', 'consider', 'recover', 'headOff', 'cleanUp'];
type Ret = 'continue' | 'success' | 'failure';
type Dive = 'pre' | 'diving' | 'post';
const DIVE: readonly Dive[] = ['pre', 'diving', 'post'];

/** Where each state goes on success and failure (EA `defineState`). */
const NEXT: Record<St, { success: St; failure: St }> = {
  none: { success: 'none', failure: 'none' },
  approach: { success: 'delivering', failure: 'consider' },
  delivering: { success: 'headOff', failure: 'consider' },
  consider: { success: 'approach', failure: 'headOff' },
  recover: { success: 'approach', failure: 'approach' },
  headOff: { success: 'cleanUp', failure: 'cleanUp' },
  cleanUp: { success: 'none', failure: 'none' },
};

/** EA `DIST_FUDGE` of ConsiderNewApproachState: the turn needs at least 2.2 radii of room. */
const DIST_FUDGE = 2.2;
const HEAD_OFF_FUDGE = 1.2;

const WEAPON_SLOTS: readonly WeaponSlot[] = ['primary', 'secondary', 'tertiary'];

export const aiDeliverPayloadFactory: ComponentFactory = {
  type: 'ai.deliverPayload',
  phase: 'normal',
  status: 'ported',
  // a delayed aircraft (DelayDeliveryMax) is disabled until its tick, and still runs its own update to find out when
  disabledTypesToProcess: ['held', 'default'],
  create(obj, config, ctx) {
    const world = ctx.world;
    const cfg = config as AiDeliverPayloadRuntime;
    const built = buildAi('ai.deliverPayload', obj, config, world, true, 'ai.deliverPayload', true);
    const baseSlot = obj.slots.ai as NonNullable<typeof obj.slots.ai>;
    const base = built.component;

    const st = {
      // ---- state ----
      state: 'none' as St,
      moveTo: { x: 0, y: 0, z: 0 } as Vec3,
      target: { x: 0, y: 0, z: 0 } as Vec3,
      data: defaultData() as DeliveryData,
      dive: 'post' as Dive,
      visibleDelivered: 0,
      freeToExit: false,
      accepting: true,
      previousDistSqr: 0,
      // DeliveringState
      dropDelayLeft: 0,
      didOpen: false,
      // ConsiderNewApproachState
      entries: 0,
      // RecoverFromOffMapState
      reEntryTick: 0,
      // HeadOffMapState
      facingYaw: 0,
      // DelayDeliveryMax
      wakeAt: 0,
      delivered: 0,
    };

    const dead = (): boolean => baseSlot.stateName() === 'dead' || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed');
    const locoImpl = (): LocomotionImpl | undefined => obj.slots.locomotion as LocomotionImpl | undefined;
    const maxSpeed = (): number => locoImpl()?.locomotor.maxSpeed(bodyOf(obj)?.damageState() ?? 'pristine') ?? 0;
    const maxTurn = (): number => locoImpl()?.locomotor.maxTurnRate(bodyOf(obj)?.damageState() ?? 'pristine') ?? 0;
    const dist2 = (p: Vec3): number => Math.sqrt((obj.pos.x - p.x) * (obj.pos.x - p.x) + (obj.pos.y - p.y) * (obj.pos.y - p.y));

    /** EA `isCloseEnoughToTarget`: the allowed distance is wider (by `PreOpenDistance`) while the aircraft is closing in. */
    const closeEnough = (): boolean => {
      let allowed = st.data.deliveryDistance;
      const dx0 = obj.pos.x - st.target.x;
      const dy0 = obj.pos.y - st.target.y;
      const d2 = dx0 * dx0 + dy0 * dy0;
      const inbound = st.previousDistSqr > d2;
      st.previousDistSqr = d2;
      if (inbound) allowed += st.data.preOpenDistance;
      return allowed * allowed > d2;
    };
    const isOffMap = (): boolean => !isInsideFullExtent(world, obj.pos);
    const issueMove = (to: { x: number; y: number }): void => baseSlot.moveTo({ x: to.x, y: to.y });
    const minTurnRadius = (): number => (maxTurn() > 0 ? maxSpeed() / maxTurn() : 999999);
    const dir2 = (): { x: number; y: number } => ({ x: cos(obj.yaw), y: sin(obj.yaw) });

    // ---- the items ----
    const items = (): SimObject[] => {
      const c = obj.slots.contain;
      if (c === undefined) return [];
      const out: SimObject[] = [];
      for (const id of c.passengers()) {
        const o = world.get(id);
        if (o !== undefined) out.push(o);
      }
      return out;
    };

    const dropContained = (item: SimObject): void => {
      const contain = obj.slots.contain;
      if (st.data.fireWeapon) {
        const pos = { x: st.target.x + st.data.dropOffset.x, y: st.target.y + st.data.dropOffset.y, z: st.target.z + st.data.dropOffset.z };
        weaponsOf(obj)?.forceFire('primary', pos);
        contain?.remove(item);
        world.destroy(item.id);
        return;
      }
      contain?.remove(item); // `itemAI->aiExit`: the item is out (at the aircraft)
      const pos = { x: item.pos.x, y: item.pos.y, z: item.pos.z };
      const v = st.data.dropVariance;
      if (v.x > 0) pos.x += world.rng.real(-v.x, v.x);
      if (v.y > 0) pos.y += world.rng.real(-v.y, v.y);
      if (v.z > 0) pos.z += world.rng.real(-v.z, v.z);
      pos.x += st.data.dropOffset.x;
      pos.y += st.data.dropOffset.y;
      pos.z += st.data.dropOffset.z;
      placeObject(world, item, pos.x, pos.y, pos.z);
      const itemContain = item.slots.contain as ({ setOverrideDestination?(p: Vec3): void } | undefined);
      if (st.data.parachuteDirectly && itemContain !== undefined) itemContain.setOverrideDestination?.({ ...st.target }); // "go for the direct hit"
      else if (item.slots.ai !== undefined) item.slots.ai.moveTo({ x: st.moveTo.x, y: st.moveTo.y });
      // the cluster-mine bomb and the MOAB are told where the aircraft was sent
      for (const c of item.components) {
        const k = c as unknown as { setMinefieldTarget?(p: Vec3): void; setTargetPosition?(p: Vec3): void };
        if (c.type === 'generateMinefield') k.setMinefieldTarget?.({ ...st.moveTo });
        if (c.type === 'smartBombTargetHoming') k.setTargetPosition?.({ ...st.moveTo });
      }
      const v2 = st.data.inheritTransportVelocity ? obj.slots.physics?.velocity : undefined;
      // a held object's physics keeps integrating gravity while the container carries it about, so it leaves with no velocity of its own (EA's held physics does not), then a zero
      // force wakes it ("force its physics to wake up") so it falls
      item.slots.physics?.scrub();
      item.slots.physics?.applyForce(v2 === undefined ? { x: 0, y: 0, z: 0 } : { x: v2.x, y: v2.y, z: v2.z });
    };

    /** The visible payload: objects created as they are dropped (the Daisy Cutter's bomb). */
    const dropVisible = (): void => {
      let attempts = st.data.visibleItemsDroppedPerInterval;
      while (attempts > 0 && st.visibleDelivered < st.data.visibleNumBones) {
        const tpl = st.data.visiblePayloadTemplateName;
        if (tpl !== null && world.content.template(tpl) !== undefined) {
          const payload = world.create(tpl, obj.owner, { x: obj.pos.x, y: obj.pos.y, z: obj.pos.z }, obj.yaw);
          world.buildComplete(payload);
          payload.producer = obj.id;
          if (st.data.inheritTransportVelocity) {
            const vel = obj.slots.physics?.velocity ?? { x: 0, y: 0, z: 0 };
            payload.slots.physics?.applyForce({ x: vel.x, y: vel.y, z: vel.z });
            placeObject(world, payload, payload.pos.x - vel.x, payload.pos.y - vel.y, payload.pos.z - vel.z); // "backPosition"
          }
          const proj = projectileOf(payload);
          const weaponId = st.data.visiblePayloadWeaponTemplate;
          const weaponDef = weaponId === null ? undefined : world.content.weapons?.get(weaponId);
          if (proj !== undefined && weaponDef !== undefined) {
            proj.launch({ launcher: obj.id, victim: null, destination: { ...st.target }, weapon: weaponDef, bonusConditions: [] });
          } else if (payload.slots.ai !== undefined) {
            payload.slots.ai.moveTo({ x: st.moveTo.x, y: st.moveTo.y });
          }
        }
        attempts--;
        st.visibleDelivered++;
      }
    };

    // ---- the states ----
    const enter = (s: St): Ret => {
      switch (s) {
        case 'approach':
          if (dead()) return 'failure';
          issueMove(st.moveTo);
          return 'continue';
        case 'delivering':
          setCondition(obj.conditions, 'door1Closing', false);
          setCondition(obj.conditions, 'door1Opening');
          st.dropDelayLeft = cfg.doorDelayTicks ?? 0;
          st.didOpen = false;
          return 'continue';
        case 'consider': {
          st.entries++;
          if (st.entries > st.data.maxAttempts) return 'failure';
          // "the pathfinder is pretty dumb about things with big turning radii": move off far enough to turn, then head back
          const far = minTurnRadius() * DIST_FUDGE;
          const d = dir2();
          issueMove({ x: obj.pos.x + d.x * far, y: obj.pos.y + d.y * far });
          return 'continue';
        }
        case 'recover': {
          issueMove(obj.pos); // hold in place
          const turn = maxTurn();
          const speed = maxSpeed();
          const timeToTravel = speed > 0 && turn > 0 ? minTurnRadius() / speed : 0;
          st.reEntryTick = world.tick + Math.ceil(timeToTravel);
          obj.slots.physics?.scrub();
          return 'continue';
        }
        case 'headOff': {
          st.data = { ...st.data }; // the decal dies here in EA; nothing to do for us
          world.emit({ type: 'payloadDelivered', aircraft: obj.id, power: completionPower(obj) });
          if (st.data.selfDestructObject) {
            world.destroy(obj.id);
            return 'continue';
          }
          // "just keep moving straight ahead till we exit the map"
          const ext = world.map.extent;
          const huge = HEAD_OFF_FUDGE * Math.sqrt((ext.hi.x - ext.lo.x) * (ext.hi.x - ext.lo.x) + (ext.hi.y - ext.lo.y) * (ext.hi.y - ext.lo.y));
          const d = dir2();
          issueMove({ x: obj.pos.x + d.x * huge, y: obj.pos.y + d.y * huge });
          st.accepting = false;
          st.facingYaw = obj.yaw;
          return 'continue';
        }
        case 'cleanUp':
          world.destroy(obj.id);
          return 'continue';
        default:
          return 'continue';
      }
    };

    const update = (s: St): Ret => {
      switch (s) {
        case 'approach': {
          if (dead()) return 'failure';
          if (closeEnough()) return 'success';
          const name = baseSlot.stateName();
          if (name !== 'moveTo') {
            if (name === 'idle') return 'failure'; // something outside told us to idle: try the approach again
            issueMove(st.moveTo);
          }
          return 'continue';
        }
        case 'delivering': {
          if (st.dropDelayLeft > 0) {
            st.dropDelayLeft--;
            return 'continue';
          }
          st.freeToExit = true;
          st.didOpen = true;
          st.dropDelayLeft = st.data.dropDelayTicks;
          if (!closeEnough()) return 'failure';
          const held = items();
          if (held.length === 0 && st.visibleDelivered === st.data.visibleNumBones) return 'success'; // out of payload, and the visible one too
          const item = held[0];
          if (item !== undefined) {
            dropContained(item);
            st.delivered++;
          }
          if (st.visibleDelivered < st.data.visibleNumBones) dropVisible();
          return 'continue';
        }
        case 'consider':
          // stay until the move ends; "success if we should try again"
          return baseSlot.stateName() !== 'moveTo' ? 'success' : 'continue';
        case 'recover': {
          if (world.tick < st.reEntryTick) return 'continue';
          const edge = findClosestEdgePoint(world, obj.pos);
          const z = obj.pos.z;
          placeObject(world, obj, edge.x, edge.y, z);
          obj.yaw = atan2(st.moveTo.y - edge.y, st.moveTo.x - edge.x);
          obj.slots.physics?.scrub();
          return 'success';
        }
        case 'headOff': {
          if (isOffMap()) return 'success';
          // "if terrain or objects have turned me away from the map-edge I first headed for, I blow up rather than face eternally spinning"
          const dot = cos(obj.yaw - st.facingYaw);
          if (dot < 0.3) bodyOf(obj)?.kill();
          return 'continue';
        }
        default:
          return 'continue';
      }
    };

    const exit = (s: St): void => {
      if (s === 'delivering') {
        st.freeToExit = false;
        setCondition(obj.conditions, 'door1Opening', false);
        setCondition(obj.conditions, 'door1Closing');
      }
    };

    const setState = (to: St): void => {
      let next = to;
      for (let guard = 0; guard < 16; guard++) {
        if (st.state !== 'none') exit(st.state);
        st.state = next;
        if (next === 'none') return;
        const r = enter(next);
        if (r === 'continue') return;
        next = r === 'success' ? NEXT[next].success : NEXT[next].failure;
      }
    };

    const runMachine = (): void => {
      if (st.state === 'none') return;
      const was = st.state;
      const r = update(was);
      if (r === 'continue') {
        // the transition conditions of the state, checked while it continues
        if (was === 'consider' && isOffMap()) setState('recover');
        return;
      }
      setState(r === 'success' ? NEXT[was].success : NEXT[was].failure);
    };

    const runDive = (): void => {
      if (st.dive === 'post') return;
      const loco = locoImpl()?.locomotor;
      if (st.dive === 'pre') {
        if (dist2(st.target) <= st.data.diveStartDistance) {
          st.dive = 'diving';
          if (loco !== undefined) loco.preciseZ = true;
        }
        return;
      }
      const ex = obj.pos.x - st.target.x;
      const ey = obj.pos.y - st.target.y;
      const ez = obj.pos.z - st.target.z;
      const d3 = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (d3 <= st.data.diveEndDistance) {
        st.dive = 'post';
        if (loco !== undefined) loco.preciseZ = false;
      }
      if (st.data.strafingWeaponSlot !== null) {
        const vel = obj.slots.physics?.velocity ?? { x: 0, y: 0, z: 0 };
        if (vel.z < 5) {
          const start = st.data.diveStartDistance;
          const end = st.data.diveEndDistance;
          const ratio = start === end ? 1 : (start - d3) / (start - end);
          const len = Math.sqrt(vel.x * vel.x + vel.y * vel.y);
          const nx = len > 0 ? vel.x / len : 0;
          const ny = len > 0 ? vel.y / len : 0;
          const px = st.target.x - nx * ratio * 100 * 0.33 + nx * ratio * 100;
          const py = st.target.y - ny * ratio * 100 * 0.33 + ny * ratio * 100;
          const w = weaponsOf(obj) as CombatWeaponsSlot | undefined;
          if (w !== undefined) {
            w.lockWeapon(st.data.strafingWeaponSlot, 'temporary'); // "lock it just till the weapon is empty or the attack is done"
            w.forceFire(st.data.strafingWeaponSlot, { x: px, y: py, z: groundHeight(world, px, py) });
          }
        }
      }
    };

    const handle: DeliveryView = {
      get leaving() {
        return !st.accepting;
      },
      state: () => st.state,
      delivered: () => st.delivered,
      moveTo: () => ({ ...st.moveTo }),
      target: () => ({ ...st.target }),
      deliverPayload(moveToPos, targetPos, d, delayTicks = 0) {
        st.moveTo = { ...moveToPos };
        st.target = { ...targetPos };
        st.data = { ...d };
        st.dive = d.diveStartDistance <= 0 ? 'post' : 'pre'; // "we can't dive, so setting it to post-dive will prevent dive logic from being processed"
        st.visibleDelivered = 0;
        st.entries = 0;
        st.accepting = true;
        st.previousDistSqr = 0;
        if (delayTicks > 0) {
          st.wakeAt = world.tick + delayTicks;
          world.setDisabled(obj, 'default', true);
        }
        // "must make the state machine AFTER initing the other stuff"
        setState('approach');
        world.wake(obj, component);
      },
    };
    handles.set(obj, handle);

    // the slot as others see it: orders are ignored once the aircraft is leaving
    const guarded = { ...baseSlot } as typeof baseSlot;
    for (const k of ['moveTo', 'attackMove', 'attackObject', 'attackPosition', 'guardPosition', 'guardZone', 'guardObject', 'stop', 'moveOutOfTheWay', 'run', 'followPath', 'dock', 'enter'] as const) {
      const original = baseSlot[k] as (...a: unknown[]) => void;
      (guarded as unknown as Record<string, unknown>)[k] = (...a: unknown[]): void => {
        if (st.accepting) original(...a);
      };
    }
    obj.slots.ai = guarded;

    const component: Component = withState({
      ...base,
      update(c: UpdateContext) {
        if (st.wakeAt !== 0 && world.tick >= st.wakeAt) {
          st.wakeAt = 0;
          world.setDisabled(obj, 'default', false);
        }
        if (st.wakeAt === 0) {
          if (!dead()) runMachine();
          runDive();
          base.update?.(c);
        }
        return 1; // "ignore our parent, and never sleep"
      },
      onCreate: () => {
        obj.layer = 'air';
        obj.slots.locomotion?.setGoal({ pos: { x: obj.pos.x, y: obj.pos.y }, mode: 'direct', arriveWithin: 1 } as Parameters<Locomotion['setGoal']>[0]);
      },
      writeHash(h: HashWriter) {
        base.writeHash(h);
        h.u8(ST.indexOf(st.state));
        h.u8(DIVE.indexOf(st.dive));
        for (const v of [st.moveTo, st.target]) {
          h.f64(v.x);
          h.f64(v.y);
          h.f64(v.z);
        }
        h.u32(st.visibleDelivered);
        h.bool(st.freeToExit);
        h.bool(st.accepting);
        h.f64(st.previousDistSqr);
        h.u32(st.dropDelayLeft);
        h.bool(st.didOpen);
        h.u32(st.entries);
        h.f64(st.reEntryTick);
        h.f64(st.facingYaw);
        h.f64(st.wakeAt);
      },
    }, st);
    return component;
  },
};

function defaultData(): DeliveryData {
  return {
    deliveryDistance: 0, preOpenDistance: 0, maxAttempts: 1, dropDelayTicks: 0, dropOffset: { x: 0, y: 0, z: 0 }, dropVariance: { x: 0, y: 0, z: 0 }, inheritTransportVelocity: false,
    exitPitchRatePerTick: 0, parachuteDirectly: false, visibleItemsDroppedPerInterval: 0, visibleNumBones: 0, visiblePayloadTemplateName: null, visiblePayloadWeaponTemplate: null,
    selfDestructObject: false, fireWeapon: false, diveStartDistance: 0, diveEndDistance: 0, strafingWeaponSlot: null, strafeLength: 0, putInContainer: null,
  };
}

/** The special power a payload aircraft completes (its `death.powerCompletion`), or null. */
function completionPower(obj: SimObject): string | null {
  const c = obj.components.find((x) => x.type === 'death.powerCompletion') as (Component & { power?(): string | null }) | undefined;
  return c?.power?.() ?? null;
}

export const SLOT_NAMES = WEAPON_SLOTS;
export type { ObjectId };
