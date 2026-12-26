// body.* and physics (ActiveBody.cpp, PhysicsUpdate.cpp). Defaults are the module-data constructors'.
import type { BodyConfig, PhysicsConfig } from '@threat-command/packs/sim';
import type { Scope } from './scope';

/** ActiveBodyModuleData: MaxHealth and InitialHealth 0, no subdual. The other body types read the same keys. */
export function mapBody(s: Scope): BodyConfig {
  const r = s.r;
  return {
    maxHealth: r.real('MaxHealth', 0),
    initialHealth: r.real('InitialHealth', 0),
    subdualDamageCap: r.real('SubdualDamageCap', 0),
    subdualHealRateMs: r.uint('SubdualDamageHealRate', 0),
    subdualHealAmount: r.real('SubdualDamageHealAmount', 0),
  };
}

/** PhysicsBehaviorModuleData: friction constants are per frame in code (0.15, 0.15, 0.8, 0) and per second in the INI. */
export function mapPhysics(s: Scope): PhysicsConfig {
  const r = s.r;
  // An absent key keeps the constructor's lookup of the stock weapon of that name (null when the data has none).
  const crash = (key: string, stock: string): string | null => {
    const f = s.cur.take(key);
    if (!f) return s.ctx.ids.has('weapon', stock) ? `zh.${stock}` : null;
    return s.weaponRef(f.values[0], key);
  };
  return {
    mass: r.real('Mass', 1),
    shockResistance: r.real('ShockResistance', 0),
    shockMaxYaw: r.real('ShockMaxYaw', 0.05),
    shockMaxPitch: r.real('ShockMaxPitch', 0.025),
    shockMaxRoll: r.real('ShockMaxRoll', 0.025),
    forwardFrictionPerSec: r.real('ForwardFriction', 4.5),
    lateralFrictionPerSec: r.real('LateralFriction', 4.5),
    zFrictionPerSec: r.real('ZFriction', 24),
    aerodynamicFrictionPerSec: r.real('AerodynamicFriction', 0),
    centerOfMassOffset: r.real('CenterOfMassOffset', 0),
    allowBouncing: r.bool('AllowBouncing', false),
    allowCollideForce: r.bool('AllowCollideForce', true),
    killWhenRestingOnGround: r.bool('KillWhenRestingOnGround', false),
    minFallHeightForDamage: r.real('MinFallHeightForDamage', 40),
    fallHeightDamageFactor: r.real('FallHeightDamageFactor', 1),
    pitchRollYawFactor: r.real('PitchRollYawFactor', 2),
    vehicleCrashesIntoBuildingWeapon: crash('VehicleCrashesIntoBuildingWeaponTemplate', 'VehicleCrashesIntoBuildingWeapon'),
    vehicleCrashesIntoNonBuildingWeapon: crash('VehicleCrashesIntoNonBuildingWeaponTemplate', 'VehicleCrashesIntoNonBuildingWeapon'),
  };
}
