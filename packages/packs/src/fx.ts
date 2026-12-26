// Skin pack FX documents (Look milestone, docs/formats/fx.md, plan docs/plans/milestone-look.md 5.1 and 6). Types only; the validators are in validateFx.ts.
// Owner of the importer side: WP-A (`packages/importer/src/skin/fx/`). Reader: `@threat-command/client/fx`. Four documents:
//   zh-skin/fx/particles.json   gen.particles/0   every `ParticleSystem` of ParticleSystem.ini
//   zh-skin/fx/fxlists.json     gen.fx/0          every `FXList` of FXList.ini
//   zh-skin/fx/damage.json      gen.damage-fx/0   every `DamageFX` of DamageFX.ini
//   zh-skin/fx/objects.json     gen.object-fx/0   what each ruleset object, weapon and object creation list binds to those (the per-object FX bindings)
// Names are engine names: ids are the template names as the INI writes them (lookups are case-insensitive), ruleset ids keep their `zh.` prefix.
// Ticks stay ticks (30 per second), as EA steps once per logic frame; durations that the INI gives in milliseconds are converted to ticks at import.

/** A random range `[min, max]`, uniform: EA's `GameClientRandomVariable` (the stock INI writes no other distribution; the importer rejects one). */
export type FxRangeV0 = [number, number];
export type FxVec3V0 = [number, number, number];
export type FxRgbV0 = [number, number, number];

/** In EA's index order: the particle cap removes lower indexes first (ParticleSys.cpp:1715). */
export type ParticlePriorityV0 =
  | 'none' | 'weaponExplosion' | 'scorchmark' | 'dustTrail' | 'buildup' | 'debrisTrail' | 'unitDamageFx' | 'deathExplosion' | 'semiConstant' | 'constant'
  | 'weaponTrail' | 'areaEffect' | 'critical' | 'alwaysRender';
/** In EA's index order. */
export type ParticleBlendV0 = 'none' | 'additive' | 'alpha' | 'alphaTest' | 'multiply';
export type ParticleKindV0 = 'none' | 'particle' | 'drawable' | 'streak' | 'volumeParticle' | 'smudge';
export type ParticleWindMotionV0 = 'none' | 'unused' | 'pingPong' | 'circular';

export type ParticleVelocityV0 =
  | { kind: 'none' }
  | { kind: 'ortho'; x: FxRangeV0; y: FxRangeV0; z: FxRangeV0 }
  | { kind: 'spherical'; speed: FxRangeV0 }
  | { kind: 'hemispherical'; speed: FxRangeV0 }
  | { kind: 'cylindrical'; radial: FxRangeV0; normal: FxRangeV0 }
  | { kind: 'outward'; speed: FxRangeV0; otherSpeed: FxRangeV0 };

export type ParticleVolumeV0 =
  | { kind: 'none' }
  | { kind: 'point' }
  | { kind: 'line'; start: FxVec3V0; end: FxVec3V0 }
  | { kind: 'box'; halfSize: FxVec3V0 }
  | { kind: 'sphere'; radius: number }
  | { kind: 'cylinder'; radius: number; length: number };

/** `AlphaN = low high frame`: the alpha (0..1) a particle has at `frame` ticks of age. At most 8 keys, in file order (`MAX_KEYFRAMES`, ParticleSys.h:71). */
export interface ParticleAlphaKeyV0 { range: FxRangeV0; frame: number }
/** `ColorN = R:r G:g B:b frame`: the colour (0..255) a particle has at `frame` ticks of age. At most 8 keys, in file order. */
export interface ParticleColorKeyV0 { rgb: FxRgbV0; frame: number }

export interface ParticleSystemV0 {
  /** The template name as written; lookups are case-insensitive. */
  id: string;
  priority: ParticlePriorityV0;
  oneShot: boolean;
  blend: ParticleBlendV0;
  kind: ParticleKindV0;
  /** `ParticleName` as written (a `.tga` for a particle, a drawable template for `drawable`). */
  particleName: string;
  /** The converted texture, a pack path under `textures/`; null when the name is not a texture (`drawable`) or the install lacks it. */
  texture: string | null;
  angleZ: FxRangeV0; angularRateZ: FxRangeV0; angularDamping: FxRangeV0; velocityDamping: FxRangeV0;
  /** Ticks. */
  lifetime: FxRangeV0;
  /** Ticks the system lives; 0 = until stopped. */
  systemLifetime: number;
  size: FxRangeV0; startSizeRate: FxRangeV0; sizeRate: FxRangeV0; sizeRateDamping: FxRangeV0;
  colorScale: FxRangeV0;
  /** Ticks between bursts, and particles per burst, and ticks before the first burst. */
  burstDelay: FxRangeV0; burstCount: FxRangeV0; initialDelay: FxRangeV0;
  gravity: number;
  drift: FxVec3V0;
  alphaKeys: ParticleAlphaKeyV0[];
  colorKeys: ParticleColorKeyV0[];
  velocity: ParticleVelocityV0;
  volume: ParticleVolumeV0;
  hollow: boolean; groundAligned: boolean; emitAboveGroundOnly: boolean; particleUpTowardsEmitter: boolean;
  /** `SlaveSystem` and `SlavePosOffset`; `PerParticleAttachedSystem`. */
  slaveSystem: string | null; slaveOffset: FxVec3V0; attachedSystem: string | null;
  wind: { motion: ParticleWindMotionV0; angleChange: FxRangeV0; pingPongStart: FxRangeV0; pingPongEnd: FxRangeV0 };
}

/** `zh-skin/fx/particles.json`. Sorted by lowercase id, unique. */
export interface ParticlesV0 { schema: 'gen.particles/0'; systems: ParticleSystemV0[] }

// ---- gen.fx/0 ----

export type FxViewShakeV0 = 'subtle' | 'normal' | 'strong' | 'severe' | 'cineExtreme' | 'cineInsane';
/** How a tracer is drawn (engine-generic weapon looks): `bolt` a bullet's streak, `shell` a fat glowing round, `missile` a body with a flame behind it, `beam` a glowing beam that fades, `flame` a widening stream, `pulse` an expanding distortion band. */
export type FxTracerLookV0 = 'bolt' | 'shell' | 'missile' | 'beam' | 'flame' | 'pulse';
export type FxScorchV0 = 'scorch1' | 'scorch2' | 'scorch3' | 'scorch4' | 'shadowScorch' | 'random';

/** One step of an FX list. The discriminant is `type`; the importer rejects an unknown nugget type (FXList.cpp:772). */
export type FxNuggetV0 =
  | {
    type: 'particles'; system: string; count: number; offset: FxVec3V0; radius: FxRangeV0; height: FxRangeV0;
    /** Ticks before the system starts. */
    delay: FxRangeV0;
    /** Radians about x, y, z. */
    rotate: FxVec3V0;
    orientToObject: boolean; ricochet: boolean; attachToObject: boolean; createAtGroundHeight: boolean; useCallersRadius: boolean;
  }
  | { type: 'sound'; event: string }
  | { type: 'viewShake'; shake: FxViewShakeV0 }
  | { type: 'lightPulse'; color: FxRgbV0; radius: number; radiusAsPercentOfObjectSize: number; increaseTicks: number; decreaseTicks: number }
  | { type: 'terrainScorch'; scorch: FxScorchV0; radius: number }
  | { type: 'tracer'; tracer: string; bone: string | null; speed: number; decayAt: number; length: number; width: number; color: FxRgbV0; probability: number;
      /** Apex height of the flight as a fraction of the distance (an artillery shell lobs; absent or 0 flies straight). */
      arc?: number;
      /** A one-shot particle system left at the tracer's head every tick it flies (a rocket's smoke); absent or null for none. */
      trail?: string | null;
      /** How the tracer is drawn; absent is `bolt`, the flat streak every stock list uses. */
      look?: FxTracerLookV0;
      /** How far the flight bends sideways, as a fraction of the distance (a missile curves; absent or 0 flies straight). The side is picked per shot. */
      curve?: number }
  | { type: 'rayEffect'; name: string; primaryOffset: FxVec3V0; secondaryOffset: FxVec3V0 }
  | { type: 'fxAtBone'; fx: string; bone: string; orientToBone: boolean };

export interface FxListV0 { id: string; nuggets: FxNuggetV0[] }
/** `zh-skin/fx/fxlists.json`. Sorted by lowercase id, unique. */
export interface FxListsV0 { schema: 'gen.fx/0'; lists: FxListV0[] }

// ---- gen.damage-fx/0 ----

export type FxVeterancyV0 = 'regular' | 'veteran' | 'elite' | 'heroic';
/** One row of a DamageFX template: for a veterancy level (`all` = the non-veterancy keys) and a damage type (`default` = the template's default row). */
export interface DamageFxRowV0 {
  veterancy: FxVeterancyV0 | 'all';
  damageType: string;
  /** `AmountForMajorFX`: damage at or above this plays the major FX. Null when the row does not set it. */
  amountForMajor: number | null;
  majorFx: string | null; minorFx: string | null;
  /** `ThrottleTime` in ticks. */
  throttleTicks: number | null;
}
export interface DamageFxV0Template { id: string; rows: DamageFxRowV0[] }
/** `zh-skin/fx/damage.json`. Sorted by lowercase id, unique. */
export interface DamageFxV0 { schema: 'gen.damage-fx/0'; templates: DamageFxV0Template[] }

// ---- gen.object-fx/0 ----

/** A name per veterancy level: `FireFX` and `VeterancyFireFX` merged (`regular` is the plain key). */
export interface FxByVeterancyV0 { regular: string | null; veteran: string | null; elite: string | null; heroic: string | null }
export interface FxWeaponBindingV0 {
  /** Ruleset weapon id (`zh.CrusaderTankGun`). */
  weapon: string;
  /** FX list ids. */
  fireFx: FxByVeterancyV0; projectileDetonationFx: FxByVeterancyV0;
  /** `ProjectileObject` is named: only then does EA play the detonation FX (it plays it from the projectile's detonation, not for an instant hit). */
  projectile: boolean;
  /** `WeaponSpeed` in units per tick (tracers use it when they name no speed), and `PrimaryDamageRadius` (an FX nugget with `useCallersRadius` takes it). */
  weaponSpeed: number; damageRadius: number;
  /** Particle system ids (`ProjectileExhaust`, `VeterancyProjectileExhaust`). */
  projectileExhaust: FxByVeterancyV0;
}

/** `Bone:Name RandomBone:Yes` or `Loc: X:0 Y:0 Z:0`, as the INI places an effect. */
export interface FxLocationV0 { bone: string | null; randomBone: boolean; loc: FxVec3V0 | null }
/** `DamageFXTypes = ALL -WATER`: all damage types minus the excluded, or just the included. */
export interface DamageTypeMaskV0 { all: boolean; include: string[]; exclude: string[] }
export type FxDamageStateV0 = 'pristine' | 'damaged' | 'reallyDamaged' | 'rubble';
export type FxEffectKindV0 = 'particles' | 'fx' | 'ocl';

/** `FXListDie` module (1,146 in stock): `DeathFX`, `DeathTypes`, `VeterancyLevels`, `ExemptStatus`, `RequiredStatus`, `OrientToObject`. */
export interface FxDieModuleV0 {
  /** The module tag, for provenance. */
  key: string;
  fx: string;
  /** Empty = all death types. */
  deathTypes: string[]; veterancyLevels: FxVeterancyV0[]; exemptStatus: string[]; requiredStatus: string[]; orientToObject: boolean;
}
/** `TransitionDamageFX` module (710 in stock): the effects played when the object enters a damage state. */
export interface FxTransitionModuleV0 {
  key: string;
  damageFxTypes: DamageTypeMaskV0; damageParticleTypes: DamageTypeMaskV0;
  effects: { state: FxDamageStateV0; kind: FxEffectKindV0; index: number; name: string; at: FxLocationV0 }[];
}
/** `BoneFXUpdate` (continuous) and `BoneFXDamage` (on damage) modules (10 each in stock). */
export interface FxBoneModuleV0 {
  key: string;
  type: 'update' | 'damage';
  damageFxTypes: DamageTypeMaskV0; damageParticleTypes: DamageTypeMaskV0;
  effects: { state: FxDamageStateV0; kind: FxEffectKindV0; index: number; name: string; bone: string; onlyOnce: boolean; delayTicks: FxRangeV0 }[];
}
/** `ParticleSysBone = Bone System`: a particle system attached to a bone while the condition state holds. */
export interface FxParticleBoneV0 { bone: string; system: string }
/** One condition state of a model draw module. `bones` are the effective ones: the DefaultConditionState's, then the state's own (W3DModelDraw copies the default state into every other state). */
export interface FxParticleStateV0 { conditions: string[][]; bones: FxParticleBoneV0[] }
/** The condition states of one model draw module that has at least one `ParticleSysBone` (21,393 states of 2,317 modules in stock; transition states are not carried). The state shown is chosen as EA's SparseMatchFinder does. */
export interface FxParticleDrawV0 {
  /** The module tag, for provenance. */
  module: string;
  /** `IgnoreConditionStates`: engine condition names cleared from the object's bits before matching. */
  ignoreConditions: string[];
  /** Index of the state shown when no alternative matches. */
  defaultState: number;
  states: FxParticleStateV0[];
}
/** `WeaponFireFXBone = SLOT Bone` of a model draw module (the first state, in file order, that names the slot): where the weapon's FireFX plays. */
export interface FxFireBoneV0 { slot: 'primary' | 'secondary' | 'tertiary'; bone: string }
/**
 * A death module with FX: `SlowDeathBehavior` (1,400 modules with FX lines in stock; `FX = INITIAL|MIDPOINT|FINAL name`), `InstantDeathBehavior` (`FX = name`, taken as the initial phase),
 * `JetSlowDeathBehavior` and `HelicopterSlowDeathBehavior` (`FXInitialDeath`; `FXHitGround` and `FXSecondary` as the midpoint; `FXFinalBlowUp`), `BattleBusSlowDeathBehavior` and
 * `NeutronMissileSlowDeathBehavior` (`FXList`, the nuke blast, as the initial phase). The sim draws which module runs and when (SlowDeathBehavior.cpp); it does not say which FX list of a phase
 * was picked, so the client weighs the applicable modules by `probability` itself. Times are ticks.
 */
export interface FxSlowDeathV0 {
  key: string;
  /** The EA module name, for provenance. */
  type: string;
  deathTypes: string[]; veterancyLevels: FxVeterancyV0[]; exemptStatus: string[]; requiredStatus: string[];
  probability: number; overkillBonusPerPercent: number;
  destructionDelayTicks: number; destructionDelayVarianceTicks: number;
  initial: string[]; midpoint: string[]; final: string[];
}

export interface FxObjectBindingV0 {
  /** Ruleset object id. */
  object: string;
  /** `Shadow*` is B's; this is the FX half only. */
  die: FxDieModuleV0[]; transitions: FxTransitionModuleV0[]; bones: FxBoneModuleV0[];
  fireBones: FxFireBoneV0[]; particleDraws: FxParticleDrawV0[]; slowDeath: FxSlowDeathV0[];
  /** `ArmorSet` `DamageFX` by armour set conditions (2,151 lines): the DamageFX template id per set. */
  damageFx: { conditions: string[]; template: string }[];
  /** `AnimatedParticleSysBoneClientUpdate` present (32 in stock). */
  animatedParticleBones: boolean;
  /** `SwayClientUpdate` present (10 in stock). */
  sway: boolean;
  /** `LaserUpdate` (24 in stock). */
  laser: { muzzleSystem: string | null; targetSystem: string | null; punchThroughScalar: number } | null;
}

export type DebrisDispositionV0 = 'likeExisting' | 'onGroundAligned' | 'sendItFlying' | 'sendItUp' | 'sendItOut' | 'randomForce' | 'floating' | 'inheritVelocity' | 'whirling';
/** One `CreateDebris` nugget of an object creation list (473 in stock). Angles are radians, rates radians per tick, times ticks. */
export interface FxDebrisNuggetV0 {
  /** Model keys (`models/<key>.glb`), as the skin names them. */
  models: string[];
  count: number; mass: number;
  disposition: DebrisDispositionV0[]; dispositionIntensity: number;
  offset: FxVec3V0;
  minForceMagnitude: number; maxForceMagnitude: number; minForcePitch: number; maxForcePitch: number;
  spinRate: number; yawRate: number; rollRate: number; pitchRate: number;
  /** Ticks. */
  minLifetime: number; maxLifetime: number;
  fadeIn: boolean; fadeOut: boolean; fadeTicks: number;
  bounciness: number; friction: number;
  particleSystem: string | null; finalFx: string | null; bounceSound: string | null;
  shadow: string | null;
}
export interface FxDebrisOclV0 { ocl: string; nuggets: FxDebrisNuggetV0[] }

/** `zh-skin/fx/objects.json`: sorted by lowercase key in each list, unique. */
export interface ObjectFxV0 {
  schema: 'gen.object-fx/0';
  weapons: FxWeaponBindingV0[];
  objects: FxObjectBindingV0[];
  debris: FxDebrisOclV0[];
}
