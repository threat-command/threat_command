// Owner: WP-A (Milestone 6b). `particleUplinkCannon`: EA `ParticleUplinkCannonUpdate.cpp` (the USA Particle Cannon; the Laser General's and the Superweapon General's copies are the same
// type with other data). The building charges while its power recharges (CHARGING, PREPARING, ALMOST_READY, READY_TO_FIRE by the power's ready tick), and when fired a beam from orbit
// reaches the target `BeamTravelTime` later, widens over `WidthGrowTime`, burns for `TotalFiringTime`, and narrows again. While it lasts, `TotalDamagePulses` pulses go off, evenly over
// the beam's life; each damages every living thing within `beamWidth x scalar x DamageRadiusScalar` of the beam's ground point. Docs: docs/components/superweapons.md.
//
// A human's beam stays where it was aimed unless driven (`setOverridableDestination`, EA `setSpecialPowerOverridableDestination`: the beam then walks toward that point at
// `ManualDrivingSpeed`, twice that after a double click); the AI's and a script's beam follows EA's "S" curve (a sine swath `SwathOfDeathDistance` long and `SwathOfDeathAmplitude` high
// across the target, with EA's own rotation, which is not the rotation of the building-to-target direction, kept as written).
// Differences from EA, in the spec: the beam, the flares and the scorch marks are presentation (the width scalar of the beam is computed from the ticks, as the client's `LaserUpdate`
// does, one source of truth); `RevealRange` and the waypoint-driven script mode are not ported; the manual-drive order has no command yet (the method is the seam).

import { disabledMask } from '@threat-command/packs/sim';
import { UPLINK_STATUSES } from '../contracts';
import type { UplinkStatus, Component, ComponentFactory, ObjectId, PowerSlot, SimObject, Vec2, Vec3, World, HashWriter, UpdateContext } from '../contracts';
import { makeDamageInfo } from '../combat/damage';
import { bodyOf, moduleKey } from '../combat/slots';
import { hasStatus, setCondition } from '../core/status';
import { effectivelyDead } from '../heal/wake';
import { acos, cos, hypot, sin, PI, TWO_PI } from '../math/dmath';
import { groundHeight } from '../ocl/runtime';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import { withState } from '../persist/registry';

interface PuRuntime {
  specialPower: string | null;
  beginChargeTicks: number;
  raiseAntennaTicks: number;
  readyDelayTicks: number;
  totalFiringTicks: number;
  damagePerSecond: number;
  totalDamagePulses: number;
  widthGrowTicks: number;
  beamTravelTicks: number;
  damageType: string;
  damageRadiusScalar: number;
  revealRange: number;
  swathOfDeathDistance: number;
  swathOfDeathAmplitude: number;
  manualDrivingSpeedPerTick?: number;
  manualDrivingSpeed: number;
  manualFastDrivingSpeed: number;
  doubleClickToFastDriveDelayTicks: number;
  damagePulseRemnantObjectName: string | null;
  beamWidth: number;
}

/** EA `PUCStatus`, in the order of its enum. */
export type PuStatus = UplinkStatus;
const STATUSES: readonly PuStatus[] = UPLINK_STATUSES;
type LaserStatus = 'none' | 'born' | 'decaying' | 'dead';
const LASER: readonly LaserStatus[] = ['none', 'born', 'decaying', 'dead'];

/** The surface tests, the client and the AI use. */
export interface ParticleUplinkHandle {
  status(): PuStatus;
  /** The beam's ground point now (its start point before it is born). */
  target(): Vec2;
  /** Whether the beam is down now: born and not yet gone (it is born `BeamTravelTime` after the fire, and is gone when its narrowing ends). */
  beaming(): boolean;
  /** The beam's current damage radius (0 before it is born): `beamWidth x scalar x DamageRadiusScalar`. */
  damageRadius(): number;
  /** Pulses made so far in this firing. */
  pulses(): number;
  /** The ground the owner may see through an enemy base shield (docs/plans/base-shield.md "Superweapons"): the beam's point and the larger of `RevealRange` and the full beam's damage radius, from the aim (`prefire`) to the end of the firing; null otherwise. */
  sight(): { x: number; y: number; r: number } | null;
  /** `setSpecialPowerOverridableDestination`: steer the beam (only while it is firing; ignored while the building is disabled). */
  setOverridableDestination(pos: Vec2): void;
}

// persist: shell - filled by the factory, so a load's rebuilt object registers its own handle
const handles = new WeakMap<SimObject, ParticleUplinkHandle>();
export const particleUplinkOf = (obj: SimObject): ParticleUplinkHandle | undefined => handles.get(obj);

const ABORT_MASK = disabledMask(['underpowered', 'emp', 'subdued', 'hacked']);

export const particleUplinkCannonFactory: ComponentFactory = {
  type: 'particleUplinkCannon',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const cfg = config as PuRuntime;
    const world = ctx.world;
    const st = {
      slot: null as PowerSlot | null,
      status: 'idle' as PuStatus,
      laser: 'none' as LaserStatus,
      startAttack: 0,
      startDecay: 0,
      manual: false,
      initial: { x: 0, y: 0, z: 0 } as Vec3,
      current: { x: 0, y: 0, z: 0 } as Vec3,
      override: { x: 0, y: 0, z: 0 } as Vec3,
      pulsesMade: 0,
      nextPulse: 0,
      lastClick: 0,
      secondLastClick: 0,
      // the tick the beam was born, and the tick its narrowing began: the width scalar is a function of them (EA LaserUpdate)
      widenStart: 0,
      decayStart: 0,
      wasDecaying: false,
    };


    const power = (): PowerSlot | null => {
      if (st.slot === null && cfg.specialPower !== null) st.slot = world.powers.slotsOf(obj).find((s) => s.def.id === cfg.specialPower) ?? null;
      return st.slot;
    };

    /** EA `LaserUpdate::m_currentWidthScalar` as the logic frame `now` reads it. */
    const widthScalar = (now: number): number => {
      if (st.laser === 'born' || st.laser === 'decaying') {
        if (st.wasDecaying) {
          const v = 1 - (now - st.decayStart) / cfg.widthGrowTicks;
          return v < 0 ? 0 : v;
        }
        if (cfg.widthGrowTicks <= 0) return 1;
        const v = (now - st.widenStart) / cfg.widthGrowTicks;
        return v > 1 ? 1 : v;
      }
      return 0;
    };
    const damageRadius = (now: number): number => cfg.beamWidth * widthScalar(now) * cfg.damageRadiusScalar;

    const setConditions = (packing: boolean, unpacking: boolean, deployed: boolean): void => {
      setCondition(obj.conditions, 'packing', packing);
      setCondition(obj.conditions, 'unpacking', unpacking);
      setCondition(obj.conditions, 'deployed', deployed);
    };

    /** EA `setLogicalStatus`: the model conditions of the new status, then the status (the client effects are presentation). */
    const setStatus = (next: PuStatus): void => {
      if (st.status === next) return;
      switch (next) {
        case 'idle':
          setConditions(false, false, false);
          break;
        case 'charging':
          st.laser = 'none';
          break;
        case 'preparing':
          setConditions(false, true, false);
          st.laser = 'none';
          break;
        case 'almostReady':
          setConditions(false, false, true);
          st.laser = 'none';
          break;
        case 'readyToFire':
          setConditions(false, false, true);
          st.laser = 'none';
          break;
        case 'firing':
          setConditions(false, false, true);
          break;
        case 'packing':
          setConditions(true, false, false);
          break;
        default:
          break;
      }
      st.status = next;
    };

    /** The beam's ground point on EA's "S" curve (ParticleUplinkCannonUpdate.cpp:506-553). */
    const swath = (now: number, birth: number, death: number): void => {
      const factor = (now - birth) / (death - birth);
      const radians = factor * TWO_PI - PI;
      const cx = factor * cfg.swathOfDeathDistance - cfg.swathOfDeathDistance * 0.5;
      const cxHeight = sin(radians) * cfg.swathOfDeathAmplitude;
      const bx = st.initial.x - obj.pos.x;
      const by = st.initial.y - obj.pos.y;
      const targetDistance0 = hypot(bx, by);
      const px = cx + targetDistance0;
      const py = cxHeight;
      const td = hypot(px, py);
      const bl = hypot(bx, by);
      const b2tx = bl > 0 ? bx / bl : 0;
      const b2ty = bl > 0 ? by / bl : 0;
      const cl = hypot(px, py);
      const cax = cl > 0 ? px / cl : 0;
      const cay = cl > 0 ? py / cl : 0;
      let dot = b2tx * cax + b2ty * cay;
      dot = Math.min(0.99999, Math.max(-0.99999, dot)); // "account for numerical errors"
      let angle = acos(dot);
      if (b2ty >= 0) angle = -angle;
      // `mtx.Scale(td); mtx.Rotate_Z(-angle)`; its X vector
      st.current = { x: obj.pos.x + td * cos(-angle), y: obj.pos.y + td * sin(-angle), z: 0 };
    };

    /** EA `update`'s manual branch: the beam walks toward the override point. */
    const drive = (now: number): void => {
      let speed = cfg.manualDrivingSpeed;
      if (st.lastClick - st.secondLastClick < cfg.doubleClickToFastDriveDelayTicks) speed = cfg.manualFastDrivingSpeed; // "Because we double clicked, use the faster driving speed"
      speed /= 30;
      void now;
      const vx = st.override.x - st.current.x;
      const vy = st.override.y - st.current.y;
      const distance = hypot(vx, vy);
      if (distance < speed) speed = distance;
      if (distance > 0) {
        st.current = { x: st.current.x + (vx / distance) * speed, y: st.current.y + (vy / distance) * speed, z: st.current.z };
      }
    };

    const pulse = (now: number, birth: number, death: number): void => {
      st.pulsesMade++;
      // `Real totalFiringSeconds = data->m_totalFiringFrames / LOGICFRAMES_PER_SECOND;` is an integer division
      const totalFiringSeconds = Math.trunc(cfg.totalFiringTicks / 30);
      const damagePerPulse = (totalFiringSeconds * cfg.damagePerSecond) / cfg.totalDamagePulses;
      const radius = damageRadius(now);
      const hit = world.services.partition.inRange(st.current, radius, 'center2d', (o) => !effectivelyDead(o));
      for (const o of hit) {
        bodyOf(o)?.attemptDamage(makeDamageInfo({ source: obj.id, sourcePlayer: obj.owner, damageType: cfg.damageType, deathType: 'lasered', amount: damagePerPulse }));
      }
      const remnant = cfg.damagePulseRemnantObjectName;
      if (remnant !== null && world.content.template(remnant) !== undefined) {
        const r = world.create(remnant, obj.owner, { x: st.current.x, y: st.current.y, z: st.current.z }, 0); // "fire and forget"
        world.buildComplete(r);
      }
      // EA does this in float32: `Real nextFactor = (Real)made / (Real)total; next = birth + nextFactor * (death - birth)` truncated; 7 / 40 x 360 is 62.99999892 in a double, 63.0 in a float
      const nextFactor = Math.fround(st.pulsesMade / cfg.totalDamagePulses);
      st.nextPulse = Math.trunc(Math.fround(birth + Math.fround(nextFactor * (death - birth))));
    };

    const intent = (power0: string, target: { obj?: ObjectId; pos?: Vec2; source?: string }): boolean => {
      const sp = power();
      if (sp === null || sp.def.id !== power0) return false;
      const now = world.tick;
      const targetObj = target.obj === undefined ? undefined : world.get(target.obj);
      const where: Vec2 | undefined = target.pos ?? (targetObj === undefined ? undefined : { x: targetObj.pos.x, y: targetObj.pos.y });
      if (where === undefined) return false;
      const z = groundHeight(world, where.x, where.y);
      if (target.source === 'player') {
        // "All human players have manual control and must 'drive' the beam around!"
        st.startAttack = now;
        st.laser = 'none';
        st.manual = true;
        st.initial = { x: where.x, y: where.y, z };
        st.override = { ...st.initial };
        st.current = { ...st.initial };
      } else {
        // "All computer controlled players have automatic control -- the 'S' curve."
        st.initial = { x: where.x, y: where.y, z };
        st.current = { ...st.initial };
        st.startAttack = Math.max(now, 1);
        st.laser = 'none';
        st.manual = false;
        setStatus('readyToFire');
        sp.setReadyTick(now);
      }
      st.startDecay = st.startAttack + cfg.totalFiringTicks;
      sp.markTriggered({ x: st.initial.x, y: st.initial.y }, targetObj?.id);
      return true;
    };

    const handle: ParticleUplinkHandle = {
      status: () => st.status,
      target: () => ({ x: st.current.x, y: st.current.y }),
      beaming: () => st.laser === 'born' || st.laser === 'decaying',
      damageRadius: () => damageRadius(world.tick),
      pulses: () => st.pulsesMade,
      sight: () => (st.status === 'prefire' || st.status === 'firing' || st.status === 'postfire' ? { x: st.current.x, y: st.current.y, r: Math.max(cfg.revealRange, cfg.beamWidth * cfg.damageRadiusScalar) } : null),
      setOverridableDestination(pos) {
        if ((obj.disabled[0] ?? 0) !== 0) return;
        st.override = { x: pos.x, y: pos.y, z: groundHeight(world, pos.x, pos.y) };
        st.manual = true;
        st.secondLastClick = st.lastClick;
        st.lastClick = world.tick;
      },
    };
    handles.set(obj, handle);

    const c: Component = withState({
      type: 'particleUplinkCannon',
      key: moduleKey(obj, ctx, 'particleUplinkCannon'),
      onCreate() {
        if (cfg.specialPower === null) return;
        addSpecialPowerUpdate(obj, {
          serves: (p) => p === cfg.specialPower,
          initiate: (p, t) => intent(p, t),
        });
      },
      update(u: UpdateContext) {
        const sp = power();
        if (sp === null) return 1;
        const now = u.tick;
        // "must test SOLD before the others"
        if (hasStatus(obj.status, 'sold')) {
          if (st.status !== 'idle') {
            setStatus('idle');
            st.laser = 'none';
          }
          return 1;
        }
        if (hasStatus(obj.status, 'underConstruction') || hasStatus(obj.status, 'dying') || hasStatus(obj.status, 'destroyed')) return 1;

        const readyToFire = sp.isReady() ? now : sp.readyTick();
        const almostReady = readyToFire - cfg.readyDelayTicks;
        const raiseAntenna = almostReady - cfg.raiseAntennaTicks;
        const beginCharge = raiseAntenna - cfg.beginChargeTicks;

        if (st.startAttack !== 0 && st.startAttack <= now) {
          if (st.startDecay > now && ((obj.disabled[0] ?? 0) & ABORT_MASK) !== 0) st.startDecay = now; // "We must end the special power early! ABORT! ABORT!"
          const endDecay = st.startDecay + cfg.widthGrowTicks;
          const orbitalBirth = st.startAttack + cfg.beamTravelTicks;
          const orbitalDecayStart = st.startDecay + cfg.beamTravelTicks;
          const orbitalDeath = orbitalDecayStart + cfg.widthGrowTicks;
          switch (st.laser) {
            case 'none':
              if (orbitalBirth <= now) {
                st.laser = 'born';
                st.widenStart = now;
                st.wasDecaying = false;
                st.pulsesMade = 0;
                st.nextPulse = now;
              }
              break;
            case 'born':
              if (orbitalDecayStart <= now) {
                st.decayStart = now;
                st.wasDecaying = true;
                st.laser = 'decaying';
              }
              break;
            case 'decaying':
              if (orbitalDeath <= now) {
                st.laser = 'dead';
                st.startAttack = 0;
                setStatus('idle');
              }
              break;
            default:
              break;
          }
          const beam = st.laser === 'born' || st.laser === 'decaying';
          if (beam && orbitalBirth <= now && now <= orbitalDeath) {
            if (!st.manual) swath(now, orbitalBirth, orbitalDeath);
            else drive(now);
            st.current = { x: st.current.x, y: st.current.y, z: groundHeight(world, st.current.x, st.current.y) };
            if (st.nextPulse <= now) pulse(now, orbitalBirth, orbitalDeath);
          }
          if (endDecay <= now) setStatus('packing');
          else if (st.startDecay <= now) setStatus('postfire');
          else setStatus('firing');
        } else if (readyToFire <= now) {
          setStatus('readyToFire');
        } else if (almostReady <= now) {
          setStatus('almostReady');
        } else if (raiseAntenna <= now) {
          setStatus('preparing');
        } else if (beginCharge <= now) {
          setStatus('charging');
        } else if (st.status === 'almostReady') {
          // nothing
        } else if (st.status === 'readyToFire') {
          // "The particle cannon timer has been reset (sabotaged?). If so, when ready, pack it up again."
          setStatus('packing');
        }
        return 1;
      },
      writeHash(h: HashWriter) {
        h.u8(STATUSES.indexOf(st.status));
        h.u8(LASER.indexOf(st.laser));
        h.f64(st.startAttack);
        h.f64(st.startDecay);
        h.bool(st.manual);
        for (const v of [st.initial, st.current, st.override]) {
          h.f64(v.x);
          h.f64(v.y);
        }
        h.u32(st.pulsesMade);
        h.f64(st.nextPulse);
        h.f64(st.lastClick);
        h.f64(st.secondLastClick);
        h.f64(st.widenStart);
        h.f64(st.decayStart);
        h.bool(st.wasDecaying);
      },
    }, st);
    return c;
  },
};

export type { World };
