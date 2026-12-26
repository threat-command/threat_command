// Validators and JSON Schemas of the FX documents (fx.ts, docs/formats/fx.md): gen.particles/0, gen.fx/0, gen.damage-fx/0, gen.object-fx/0.
// Described once as tables in mapSchema.ts' vocabulary; tests/lookSchemas.test.ts keeps the files on disk equal to the rendering.
import { arr, bool, check, int, lit, nstr, num, obj, oneOf, path, render, str, tuple, vec, nullable } from './mapSchema';
import type { T } from './mapSchema';
import type { DamageFxV0, FxListsV0, ObjectFxV0, ParticlesV0 } from './fx';
import type { ValidationIssue, ValidationResult } from './validate';

export const PARTICLE_PRIORITIES = [
  'none', 'weaponExplosion', 'scorchmark', 'dustTrail', 'buildup', 'debrisTrail', 'unitDamageFx', 'deathExplosion', 'semiConstant', 'constant', 'weaponTrail', 'areaEffect', 'critical', 'alwaysRender',
] as const;
export const PARTICLE_BLENDS = ['none', 'additive', 'alpha', 'alphaTest', 'multiply'] as const;
export const PARTICLE_KINDS = ['none', 'particle', 'drawable', 'streak', 'volumeParticle', 'smudge'] as const;
export const PARTICLE_WIND_MOTIONS = ['none', 'unused', 'pingPong', 'circular'] as const;
export const PARTICLE_VELOCITY_KINDS = ['none', 'ortho', 'spherical', 'hemispherical', 'cylindrical', 'outward'] as const;
export const PARTICLE_VOLUME_KINDS = ['none', 'point', 'line', 'box', 'sphere', 'cylinder'] as const;
/** `MAX_KEYFRAMES` (ParticleSys.h:71). */
export const PARTICLE_MAX_KEYFRAMES = 8;
export const FX_NUGGET_TYPES = ['particles', 'sound', 'viewShake', 'lightPulse', 'terrainScorch', 'tracer', 'rayEffect', 'fxAtBone'] as const;
export const FX_VIEW_SHAKES = ['subtle', 'normal', 'strong', 'severe', 'cineExtreme', 'cineInsane'] as const;
export const FX_TRACER_LOOKS = ['bolt', 'shell', 'missile', 'beam', 'flame', 'pulse'] as const;
export const FX_SCORCHES = ['scorch1', 'scorch2', 'scorch3', 'scorch4', 'shadowScorch', 'random'] as const;
export const FX_VETERANCY = ['regular', 'veteran', 'elite', 'heroic'] as const;
export const FX_DAMAGE_STATES = ['pristine', 'damaged', 'reallyDamaged', 'rubble'] as const;
export const FX_EFFECT_KINDS = ['particles', 'fx', 'ocl'] as const;
export const DEBRIS_DISPOSITIONS = ['likeExisting', 'onGroundAligned', 'sendItFlying', 'sendItUp', 'sendItOut', 'randomForce', 'floating', 'inheritVelocity', 'whirling'] as const;

const nonEmpty: T = { k: 'str', nonEmpty: true };
const range: T = tuple(num, num);
const rgb: T = tuple(int(0, 255), int(0, 255), int(0, 255));
const variant = (...alts: T[]): T => ({ k: 'or', of: alts });

const velocity: T = variant(
  obj({ kind: lit('none') }),
  obj({ kind: lit('ortho'), x: range, y: range, z: range }),
  obj({ kind: lit('spherical'), speed: range }),
  obj({ kind: lit('hemispherical'), speed: range }),
  obj({ kind: lit('cylindrical'), radial: range, normal: range }),
  obj({ kind: lit('outward'), speed: range, otherSpeed: range }),
);
const volume: T = variant(
  obj({ kind: lit('none') }),
  obj({ kind: lit('point') }),
  obj({ kind: lit('line'), start: vec(3), end: vec(3) }),
  obj({ kind: lit('box'), halfSize: vec(3) }),
  obj({ kind: lit('sphere'), radius: num }),
  obj({ kind: lit('cylinder'), radius: num, length: num }),
);

export const PARTICLES_TYPE: T = obj({
  schema: lit('gen.particles/0'),
  systems: arr(obj({
    id: nonEmpty, priority: oneOf(...PARTICLE_PRIORITIES), oneShot: bool, blend: oneOf(...PARTICLE_BLENDS), kind: oneOf(...PARTICLE_KINDS),
    particleName: str, texture: nullable(path),
    angleZ: range, angularRateZ: range, angularDamping: range, velocityDamping: range,
    lifetime: range, systemLifetime: int(0),
    size: range, startSizeRate: range, sizeRate: range, sizeRateDamping: range, colorScale: range,
    burstDelay: range, burstCount: range, initialDelay: range,
    gravity: num, drift: vec(3),
    alphaKeys: arr(obj({ range, frame: int(0) }), 0, PARTICLE_MAX_KEYFRAMES),
    colorKeys: arr(obj({ rgb, frame: int(0) }), 0, PARTICLE_MAX_KEYFRAMES),
    velocity, volume,
    hollow: bool, groundAligned: bool, emitAboveGroundOnly: bool, particleUpTowardsEmitter: bool,
    slaveSystem: nstr, slaveOffset: vec(3), attachedSystem: nstr,
    wind: obj({ motion: oneOf(...PARTICLE_WIND_MOTIONS), angleChange: range, pingPongStart: range, pingPongEnd: range }),
  })),
});

export const FX_LISTS_TYPE: T = obj({
  schema: lit('gen.fx/0'),
  lists: arr(obj({
    id: nonEmpty,
    nuggets: arr(variant(
      obj({
        type: lit('particles'), system: nonEmpty, count: int(0), offset: vec(3), radius: range, height: range, delay: range, rotate: vec(3),
        orientToObject: bool, ricochet: bool, attachToObject: bool, createAtGroundHeight: bool, useCallersRadius: bool,
      }),
      obj({ type: lit('sound'), event: nonEmpty }),
      obj({ type: lit('viewShake'), shake: oneOf(...FX_VIEW_SHAKES) }),
      obj({ type: lit('lightPulse'), color: rgb, radius: num, radiusAsPercentOfObjectSize: num, increaseTicks: int(0), decreaseTicks: int(0) }),
      obj({ type: lit('terrainScorch'), scorch: oneOf(...FX_SCORCHES), radius: num }),
      { ...obj({ type: lit('tracer'), tracer: nonEmpty, bone: nstr, speed: num, decayAt: num, length: num, width: num, color: rgb, probability: num, arc: num, trail: nstr, look: oneOf(...FX_TRACER_LOOKS), curve: num }) as T & { k: 'obj' }, optional: ['arc', 'trail', 'look', 'curve'] },
      obj({ type: lit('rayEffect'), name: nonEmpty, primaryOffset: vec(3), secondaryOffset: vec(3) }),
      obj({ type: lit('fxAtBone'), fx: nonEmpty, bone: nonEmpty, orientToBone: bool }),
    )),
  })),
});

export const DAMAGE_FX_TYPE: T = obj({
  schema: lit('gen.damage-fx/0'),
  templates: arr(obj({
    id: nonEmpty,
    rows: arr(obj({
      veterancy: oneOf('all', ...FX_VETERANCY), damageType: nonEmpty, amountForMajor: nullable(num), majorFx: nstr, minorFx: nstr, throttleTicks: nullable(int(0)),
    })),
  })),
});

const byVeterancy: T = obj({ regular: nstr, veteran: nstr, elite: nstr, heroic: nstr });
const location: T = obj({ bone: nstr, randomBone: bool, loc: nullable(vec(3)) });
const damageMask: T = obj({ all: bool, include: arr(nonEmpty), exclude: arr(nonEmpty) });

export const OBJECT_FX_TYPE: T = obj({
  schema: lit('gen.object-fx/0'),
  weapons: arr(obj({ weapon: nonEmpty, fireFx: byVeterancy, projectileDetonationFx: byVeterancy, projectileExhaust: byVeterancy, projectile: bool, weaponSpeed: num, damageRadius: num })),
  objects: arr(obj({
    object: nonEmpty,
    die: arr(obj({
      key: nonEmpty, fx: nonEmpty, deathTypes: arr(nonEmpty), veterancyLevels: arr(oneOf(...FX_VETERANCY)), exemptStatus: arr(nonEmpty), requiredStatus: arr(nonEmpty), orientToObject: bool,
    })),
    transitions: arr(obj({
      key: nonEmpty, damageFxTypes: damageMask, damageParticleTypes: damageMask,
      effects: arr(obj({ state: oneOf(...FX_DAMAGE_STATES), kind: oneOf(...FX_EFFECT_KINDS), index: int(0), name: nonEmpty, at: location })),
    })),
    bones: arr(obj({
      key: nonEmpty, type: oneOf('update', 'damage'), damageFxTypes: damageMask, damageParticleTypes: damageMask,
      effects: arr(obj({ state: oneOf(...FX_DAMAGE_STATES), kind: oneOf(...FX_EFFECT_KINDS), index: int(0), name: nonEmpty, bone: nonEmpty, onlyOnce: bool, delayTicks: range })),
    })),
    fireBones: arr(obj({ slot: oneOf('primary', 'secondary', 'tertiary'), bone: nonEmpty })),
    particleDraws: arr(obj({
      module: nonEmpty, ignoreConditions: arr(nonEmpty), defaultState: int(0),
      states: arr(obj({ conditions: arr(arr(nonEmpty)), bones: arr(obj({ bone: nonEmpty, system: nonEmpty })) })),
    })),
    slowDeath: arr(obj({
      key: nonEmpty, type: nonEmpty, deathTypes: arr(nonEmpty), veterancyLevels: arr(oneOf(...FX_VETERANCY)), exemptStatus: arr(nonEmpty), requiredStatus: arr(nonEmpty),
      probability: int(1), overkillBonusPerPercent: num, destructionDelayTicks: int(0), destructionDelayVarianceTicks: int(0), initial: arr(nonEmpty), midpoint: arr(nonEmpty), final: arr(nonEmpty),
    })),
    damageFx: arr(obj({ conditions: arr(nonEmpty), template: nonEmpty })),
    animatedParticleBones: bool,
    sway: bool,
    laser: nullable(obj({ muzzleSystem: nstr, targetSystem: nstr, punchThroughScalar: num })),
  })),
  debris: arr(obj({
    ocl: nonEmpty,
    nuggets: arr(obj({
      models: arr(nonEmpty), count: int(0), mass: num, disposition: arr(oneOf(...DEBRIS_DISPOSITIONS)), dispositionIntensity: num, offset: vec(3),
      minForceMagnitude: num, maxForceMagnitude: num, minForcePitch: num, maxForcePitch: num, spinRate: num, yawRate: num, rollRate: num, pitchRate: num,
      minLifetime: int(0), maxLifetime: int(0), fadeIn: bool, fadeOut: bool, fadeTicks: int(0), bounciness: num, friction: num,
      particleSystem: nstr, finalFx: nstr, bounceSound: nstr, shadow: nstr,
    })),
  })),
});

/** Schema file name to the type it renders. */
export const FX_SCHEMA_FILES: Readonly<Record<string, { title: string; type: T }>> = {
  'particles.schema.json': { title: 'gen.particles/0: particle systems of the skin pack', type: PARTICLES_TYPE },
  'fx.schema.json': { title: 'gen.fx/0: FX lists of the skin pack', type: FX_LISTS_TYPE },
  'damage-fx.schema.json': { title: 'gen.damage-fx/0: damage FX templates of the skin pack', type: DAMAGE_FX_TYPE },
  'object-fx.schema.json': { title: 'gen.object-fx/0: the FX bindings of objects, weapons and object creation lists', type: OBJECT_FX_TYPE },
};

export function renderFxSchema(file: string): string {
  const entry = FX_SCHEMA_FILES[file];
  if (!entry) throw new Error(`no FX schema named ${file}`);
  return `${JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: entry.title, ...render(entry.type) }, null, 2)}\n`;
}

function run<V>(type: T, v: unknown, extra: (doc: any, out: ValidationIssue[]) => void): ValidationResult<V> {
  const errors: ValidationIssue[] = [];
  if (check(v, type, '$', errors)) extra(v, errors);
  return errors.length === 0 ? { ok: true, errors: [], value: v as V } : { ok: false, errors };
}

/** Ids sorted by lowercase and unique (case-insensitive), the order every skin list uses. */
export function checkSortedUnique(at: string, ids: readonly string[], out: ValidationIssue[]): void {
  const seen = new Set<string>();
  ids.forEach((id, i) => {
    const key = id.toLowerCase();
    if (seen.has(key)) out.push({ path: `${at}[${i}]`, message: `duplicate "${id}" (ids are case-insensitive)` });
    else if (i > 0 && key < ids[i - 1]!.toLowerCase()) out.push({ path: `${at}[${i}]`, message: `must be sorted by lowercase id; "${id}" is out of order` });
    seen.add(key);
  });
}

export function validateParticles(v: unknown): ValidationResult<ParticlesV0> {
  return run<ParticlesV0>(PARTICLES_TYPE, v, (d: ParticlesV0, out) => {
    checkSortedUnique('$.systems', d.systems.map((s) => s.id), out);
    const known = new Set(d.systems.map((s) => s.id.toLowerCase()));
    d.systems.forEach((s, i) => {
      for (const key of ['slaveSystem', 'attachedSystem'] as const) {
        const ref = s[key];
        if (ref !== null && !known.has(ref.toLowerCase())) out.push({ path: `$.systems[${i}].${key}`, message: `"${ref}" is not a system of this document` });
      }
    });
  });
}

export function validateFxLists(v: unknown): ValidationResult<FxListsV0> {
  return run<FxListsV0>(FX_LISTS_TYPE, v, (d: FxListsV0, out) => {
    checkSortedUnique('$.lists', d.lists.map((l) => l.id), out);
  });
}

export function validateDamageFx(v: unknown): ValidationResult<DamageFxV0> {
  // rows are NOT unique per (veterancy, damage type): EA applies the INI lines one after another, so the rows are replayed in order (damageFx.ts)
  return run<DamageFxV0>(DAMAGE_FX_TYPE, v, (d: DamageFxV0, out) => {
    checkSortedUnique('$.templates', d.templates.map((t) => t.id), out);
  });
}

export function validateObjectFx(v: unknown): ValidationResult<ObjectFxV0> {
  return run<ObjectFxV0>(OBJECT_FX_TYPE, v, (d: ObjectFxV0, out) => {
    checkSortedUnique('$.weapons', d.weapons.map((w) => w.weapon), out);
    checkSortedUnique('$.objects', d.objects.map((o) => o.object), out);
    checkSortedUnique('$.debris', d.debris.map((o) => o.ocl), out);
  });
}
