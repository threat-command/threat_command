// Locomotor mapper (plan section 6.3, "locomotor" row). Constructor defaults (Locomotor.cpp) and the fix-ups of
// LocomotorTemplate::validate(): a negative *Damaged value takes the undamaged one, WINGS locomotors with a
// non-positive MinSpeed / MinTurnSpeed get 0.01, THRUST locomotors with a non-positive Speed / SpeedDamaged /
// MinSpeed get 0.01. Speeds are distance/s, accelerations distance/s^2, turn rates degrees/s, all as written
// (the velocity parsers' per-frame conversion is the sim's job).
import type { LocomotorEntryV0 } from '@threat-command/packs';
import type { BlockCursor, EntryCursor, Mapped, MapContext } from '../contracts';
import { restDomain } from './domains';
import { LOCOMOTOR_APPEARANCES, LOCOMOTOR_PRIORITIES, LOCOMOTOR_SURFACES, LOCOMOTOR_Z_BEHAVIORS } from './names';
import { Reader, flagNames, report } from './reader';
import type { Where } from './reader';

/** Locomotor.cpp BIGNUM: the default of Braking and MinTurnSpeed. */
const BIGNUM = 99999;
/** What validate() puts in a speed that must be positive. */
const HEALED = 0.01;

const INT_MAX = 2147483647;

type LocomotorExtras = Omit<LocomotorEntryV0,
  'id' | 'surfaces' | 'speed' | 'speedDamaged' | 'minSpeed' | 'minTurnSpeed' | 'acceleration' | 'accelerationDamaged' | 'braking' | 'lift'
  | 'liftDamaged' | 'turnRateDegPerSec' | 'turnRateDamagedDegPerSec' | 'preferredHeight' | 'appearance' | 'zAxis' | 'unmapped'>;

/**
 * The gen.rules/1 natives of a locomotor (LocomotorTemplate constructor values when absent). Takes its keys from any
 * block cursor, so `migrate-rules` can run it over a v0 entry's `unmapped` lines. Speeds are distance/s and angles
 * degrees as written; tilt, bounce and suspension factors go to `presentation` (decision D10).
 */
export function mapLocomotorExtras(cur: BlockCursor, ctx: MapContext, w: Where): LocomotorExtras {
  const r = new Reader(cur, ctx, w);
  return {
    preferredHeightDamping: r.real('PreferredHeightDamping', 1),
    circlingRadius: r.real('CirclingRadius', 0),
    extra2DFrictionPerSec: r.real('Extra2DFriction', 0),
    speedLimitZ: r.real('SpeedLimitZ', 999999),
    maxThrustAngleDeg: r.real('MaxThrustAngle', 0),
    groupMovementPriority: r.name('GroupMovementPriority', LOCOMOTOR_PRIORITIES, 'middle') as LocomotorExtras['groupMovementPriority'],
    allowAirborneMotiveForce: r.bool('AllowAirborneMotiveForce', false),
    apply2DFrictionWhenAirborne: r.bool('Apply2DFrictionWhenAirborne', false),
    airborneTargetingHeight: r.int('AirborneTargetingHeight', INT_MAX),
    worksWhenDead: r.bool('LocomotorWorksWhenDead', false),
    stickToGround: r.bool('StickToGround', false),
    canMoveBackwards: r.bool('CanMoveBackwards', false),
    downhillOnly: r.bool('DownhillOnly', false),
    turnPivotOffset: r.real('TurnPivotOffset', 0),
    closeEnoughDist: r.real('CloseEnoughDist', 1),
    closeEnoughDist3D: r.bool('CloseEnoughDist3D', false),
    slideIntoPlaceTimeMs: r.real('SlideIntoPlaceTime', 0),
    wanderWidthFactor: r.real('WanderWidthFactor', 0),
    wanderLengthFactor: r.real('WanderLengthFactor', 1),
    wanderAboutPointRadius: r.real('WanderAboutPointRadius', 0),
    rudderCorrectionDeg: r.real('RudderCorrectionDegree', 0),
    rudderCorrectionRate: r.real('RudderCorrectionRate', 0),
    elevatorCorrectionDeg: r.real('ElevatorCorrectionDegree', 0),
    elevatorCorrectionRate: r.real('ElevatorCorrectionRate', 0),
    presentation: {
      accelerationPitchLimitDeg: r.real('AccelerationPitchLimit', 0),
      decelerationPitchLimitDeg: r.real('DecelerationPitchLimit', 0),
      bounceAmountDegPerSec: r.real('BounceAmount', 0),
      pitchStiffness: r.real('PitchStiffness', 0.1),
      rollStiffness: r.real('RollStiffness', 0.1),
      pitchDamping: r.real('PitchDamping', 0.9),
      rollDamping: r.real('RollDamping', 0.9),
      thrustRoll: r.real('ThrustRoll', 0),
      thrustWobbleRate: r.real('ThrustWobbleRate', 0),
      thrustMinWobble: r.real('ThrustMinWobble', 0),
      thrustMaxWobble: r.real('ThrustMaxWobble', 0),
      pitchInDirectionOfZVelFactor: r.real('PitchInDirectionOfZVelFactor', 0),
      forwardVelocityPitchFactor: r.real('ForwardVelocityPitchFactor', 0),
      lateralVelocityRollFactor: r.real('LateralVelocityRollFactor', 0),
      forwardAccelerationPitchFactor: r.real('ForwardAccelerationPitchFactor', 0),
      lateralAccelerationRollFactor: r.real('LateralAccelerationRollFactor', 0),
      uniformAxialDamping: r.real('UniformAxialDamping', 1),
      hasSuspension: r.bool('HasSuspension', false),
      frontWheelTurnAngleDeg: r.real('FrontWheelTurnAngle', 0),
      maximumWheelExtension: r.real('MaximumWheelExtension', 0),
      maximumWheelCompression: r.real('MaximumWheelCompression', 0),
    },
  };
}

export function mapLocomotor(cur: EntryCursor, ctx: MapContext): Mapped {
  const w: Where = { kind: 'locomotor', name: cur.entry.name, file: cur.entry.source.file };
  const r = new Reader(cur, ctx, w);

  const surfaces = flagNames(LOCOMOTOR_SURFACES, cur.takeAll('Surfaces'), [], ctx, w, 'Surfaces');
  const appearance = r.name('Appearance', LOCOMOTOR_APPEARANCES, 'other');
  const zAxis = r.name('ZAxisBehavior', LOCOMOTOR_Z_BEHAVIORS, 'noZMotiveForce');

  let speed = r.real('Speed', 0);
  let speedDamaged = r.real('SpeedDamaged', -1);
  const turnRate = r.real('TurnRate', 0);
  let turnRateDamaged = r.real('TurnRateDamaged', -1);
  const acceleration = r.real('Acceleration', 0);
  let accelerationDamaged = r.real('AccelerationDamaged', -1);
  const lift = r.real('Lift', 0);
  let liftDamaged = r.real('LiftDamaged', -1);
  const braking = r.real('Braking', BIGNUM);
  let minSpeed = r.real('MinSpeed', 0);
  let minTurnSpeed = r.real('MinTurnSpeed', BIGNUM);
  const preferredHeight = r.real('PreferredHeight', 0);

  // validate(): omitted "damaged" values mean "same as undamaged".
  if (speedDamaged < 0) speedDamaged = speed;
  if (turnRateDamaged < 0) turnRateDamaged = turnRate;
  if (accelerationDamaged < 0) accelerationDamaged = acceleration;
  if (liftDamaged < 0) liftDamaged = lift;

  if (appearance === 'wings') {
    if (minSpeed <= 0) minSpeed = HEALED;
    if (minTurnSpeed <= 0) minTurnSpeed = HEALED;
  }
  if (appearance === 'thrust') {
    if (zAxis !== 'noZMotiveForce' || lift !== 0 || liftDamaged !== 0) {
      report(ctx, w, 'error', 'bad-value', 'THRUST locomotors may not use ZAxisBehavior or Lift (EA rejects the definition)');
    }
    if (speed <= 0) speed = HEALED;
    if (speedDamaged <= 0) speedDamaged = HEALED;
    if (minSpeed <= 0) minSpeed = HEALED;
  }

  const entry: LocomotorEntryV0 = {
    id: `zh.${cur.entry.name}`,
    surfaces,
    speed, speedDamaged, minSpeed, minTurnSpeed,
    acceleration, accelerationDamaged, braking,
    lift, liftDamaged,
    turnRateDegPerSec: turnRate, turnRateDamagedDegPerSec: turnRateDamaged,
    preferredHeight, appearance, zAxis,
    ...(ctx.rulesSchema === 0 ? {} : mapLocomotorExtras(cur, ctx, w)),
    unmapped: [],
  } as LocomotorEntryV0;
  const rest = cur.rest(restDomain('locomotor'));
  entry.unmapped = rest.rules;
  return { entry, skin: rest.skin };
}
