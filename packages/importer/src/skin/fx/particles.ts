// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0: returns a valid, empty document until WP-A fills it (docs/plans/milestone-look.md WP-A, docs/formats/fx.md).
// Filled by WP-A: `zh-skin/fx/particles.json` (gen.particles/0): every `ParticleSystem` of ParticleSystem.ini (1,087 in stock), read with the field table of
// `ParticleSystemTemplate::m_fieldParseTable` (ParticleSys.cpp:2606) and the defaults of `ParticleSystemInfo::ParticleSystemInfo` (ParticleSys.cpp:728). The 80 textures they name are
// converted by the pack writer (`particleTextureNames`) and served on request by the skin file resolver (`textures/<key>.png`).
import type { IniBlock, IniDocument, Vfs } from '@threat-command/formats';
import type {
  FxRangeV0, FxVec3V0, ParticleAlphaKeyV0, ParticleBlendV0, ParticleColorKeyV0, ParticleKindV0, ParticlePriorityV0, ParticleSystemV0, ParticleVelocityV0, ParticleVolumeV0,
  ParticleWindMotionV0, ParticlesV0,
} from '@threat-command/packs';
import { PARTICLE_BLENDS, PARTICLE_KINDS, PARTICLE_PRIORITIES, PARTICLE_WIND_MOTIONS } from '@threat-command/packs';
import { readIni } from '../../ini/iniFiles';
import { resolveTexture } from '../../source/assetPaths';
import { textureKey } from '../../convert/textures';
import type { ConversionSession } from '../../pipeline/session';
import type { SkinBuildContext } from '../docs';
import { FxIssues, bool, coord3, indexOfName, isNone, randomRange, real, rgb } from './iniFx';

/** `ParticlePriorityNames`, `ParticleShaderTypeNames`, ... (ParticleSys.h:250): the INI spellings in index order, the engine names of the pack beside them. */
const PRIORITY_INI = ['NONE', 'WEAPON_EXPLOSION', 'SCORCHMARK', 'DUST_TRAIL', 'BUILDUP', 'DEBRIS_TRAIL', 'UNIT_DAMAGE_FX', 'DEATH_EXPLOSION', 'SEMI_CONSTANT', 'CONSTANT', 'WEAPON_TRAIL', 'AREA_EFFECT', 'CRITICAL', 'ALWAYS_RENDER'];
const SHADER_INI = ['NONE', 'ADDITIVE', 'ALPHA', 'ALPHA_TEST', 'MULTIPLY'];
const TYPE_INI = ['NONE', 'PARTICLE', 'DRAWABLE', 'STREAK', 'VOLUME_PARTICLE', 'SMUDGE'];
const VELOCITY_INI = ['NONE', 'ORTHO', 'SPHERICAL', 'HEMISPHERICAL', 'CYLINDRICAL', 'OUTWARD'];
const VOLUME_INI = ['NONE', 'POINT', 'LINE', 'BOX', 'SPHERE', 'CYLINDER'];
const WIND_INI = ['NONE', 'Unused', 'PingPong', 'Circular'];
const KEYS = 8;

/** The velocity union of ParticleSystemInfo (ParticleSys.h:375): `ortho {x y z}`, `spherical` and `hemispherical {speed}`, `cylindrical {radial normal}` and `outward {speed otherSpeed}` share the same storage. */
const VELOCITY_SLOT: Readonly<Record<string, number>> = {
  velorthox: 0, velorthoy: 1, velorthoz: 2, velspherical: 0, velhemispherical: 0, velcylindricalradial: 0, velcylindricalnormal: 1, veloutward: 0, veloutwardother: 1,
};
/** The volume union (ParticleSys.h:416) as six reals: `line {start end}`, `box {halfSize}`, `sphere {radius}`, `cylinder {radius length}` overlap from the first. */
const VOLUME_SLOT: Readonly<Record<string, { at: number; n: 1 | 3 }>> = {
  vollinestart: { at: 0, n: 3 }, vollineend: { at: 3, n: 3 }, volboxhalfsize: { at: 0, n: 3 }, volsphereradius: { at: 0, n: 1 }, volcylinderradius: { at: 0, n: 1 }, volcylinderlength: { at: 1, n: 1 },
};

const ZERO: FxRangeV0 = [0, 0];
interface Work {
  id: string;
  priority: number; oneShot: boolean; shader: number; type: number; particleName: string;
  ranges: Record<'angleZ' | 'angularRateZ' | 'angularDamping' | 'velocityDamping' | 'lifetime' | 'size' | 'startSizeRate' | 'sizeRate' | 'sizeRateDamping' | 'colorScale' | 'burstDelay' | 'burstCount' | 'initialDelay', FxRangeV0>;
  systemLifetime: number; gravity: number; drift: FxVec3V0;
  alpha: (({ range: FxRangeV0; frame: number }) | null)[]; color: (({ rgb: [number, number, number]; frame: number }) | null)[];
  velocityType: number; velocitySlots: FxRangeV0[];
  volumeType: number; volumeSlots: number[];
  hollow: boolean; groundAligned: boolean; emitAboveGroundOnly: boolean; upTowardsEmitter: boolean;
  slave: string | null; slaveOffset: FxVec3V0; attached: string | null;
  windMotion: number; windChange: FxRangeV0; windStart: FxRangeV0; windEnd: FxRangeV0;
}

const RANGE_KEYS: Readonly<Record<string, keyof Work['ranges']>> = {
  anglez: 'angleZ', angularratez: 'angularRateZ', angulardamping: 'angularDamping', velocitydamping: 'velocityDamping', lifetime: 'lifetime', size: 'size', startsizerate: 'startSizeRate',
  sizerate: 'sizeRate', sizeratedamping: 'sizeRateDamping', colorscale: 'colorScale', burstdelay: 'burstDelay', burstcount: 'burstCount', initialdelay: 'initialDelay',
};

function fresh(id: string): Work {
  const ranges = {} as Work['ranges'];
  for (const k of Object.values(RANGE_KEYS)) ranges[k] = [...ZERO];
  return {
    id, priority: 1, oneShot: false, shader: 0, type: 0, particleName: '', ranges, systemLifetime: 0, gravity: 0, drift: [0, 0, 0],
    alpha: Array.from({ length: KEYS }, () => null), color: Array.from({ length: KEYS }, () => null),
    velocityType: 0, velocitySlots: [[...ZERO], [...ZERO], [...ZERO]], volumeType: 0, volumeSlots: [0, 0, 0, 0, 0, 0],
    hollow: false, groundAligned: false, emitAboveGroundOnly: false, upTowardsEmitter: false, slave: null, slaveOffset: [0, 0, 0], attached: null,
    // ParticleSystemInfo(): WIND_MOTION_NOT_USED, the change range 0.15..0.45 and the ping-pong spans 0..PI/4 and 2PI-PI/4..2PI
    windMotion: 1, windChange: [0.15, 0.45], windStart: [0, Math.PI / 4], windEnd: [2 * Math.PI - Math.PI / 4, 2 * Math.PI],
  };
}

/** Parses ParticleSystem.ini documents into the pack document. A name defined twice overlays its fields (`INI::parseParticleSystemDefinition` finds the existing template). */
export function parseParticleSystems(docs: readonly IniDocument[], textureOf: (particleName: string) => string | null, issues: FxIssues): ParticlesV0 {
  const byName = new Map<string, Work>();
  const order: string[] = [];
  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (block.type.toLowerCase() !== 'particlesystem') continue;
      const name = block.args[0];
      if (name === undefined) { issues.error('particle-without-name', 'ParticleSystem has no name', doc.file, block.line); continue; }
      const key = name.toLowerCase();
      let w = byName.get(key);
      if (w === undefined) { w = fresh(name); byName.set(key, w); order.push(key); }
      readFields(w, block, doc.file, issues);
    }
  }
  const systems: ParticleSystemV0[] = [];
  const known = new Set(order);
  for (const key of order) {
    const w = byName.get(key) as Work;
    systems.push(finish(w, known, textureOf, issues));
  }
  systems.sort((a, b) => (a.id.toLowerCase() < b.id.toLowerCase() ? -1 : a.id.toLowerCase() > b.id.toLowerCase() ? 1 : 0));
  return { schema: 'gen.particles/0', systems };
}

function readFields(w: Work, block: IniBlock, file: string, issues: FxIssues): void {
  for (const e of block.entries) {
    if (e.kind === 'block') { issues.warning('particle-nested-block', `unexpected block ${e.type} in ParticleSystem ${w.id}`, file, e.line); continue; }
    const key = e.key.toLowerCase();
    const v = e.values;
    const bad = (code: string, message: string): void => issues.error(code, `${w.id}.${e.key}: ${message}`, file, e.line);
    const enumIndex = (list: readonly string[], what: string): number => {
      const i = indexOfName(list, v[0]);
      if (i < 0) bad('bad-enum', `${what} "${v[0] ?? ''}" is not one of ${list.join(', ')}`);
      return Math.max(0, i);
    };
    const range = RANGE_KEYS[key];
    if (range !== undefined) { w.ranges[range] = randomRange(v, bad); continue; }
    let m: RegExpExecArray | null;
    if ((m = /^alpha([1-8])$/.exec(key)) !== null) {
      const lo = real(v[0]); const hi = real(v[1]); const frame = real(v[2]);
      if (Number.isNaN(lo) || Number.isNaN(hi) || Number.isNaN(frame)) bad('bad-keyframe', `expected "low high frame", got "${v.join(' ')}"`);
      else w.alpha[Number(m[1]) - 1] = { range: [lo, hi], frame: Math.max(0, Math.trunc(frame)) };
      continue;
    }
    if ((m = /^color([1-8])$/.exec(key)) !== null) {
      const frame = real(v[3]);
      const c = rgb(v.slice(0, 3), bad);
      if (Number.isNaN(frame)) bad('bad-keyframe', `expected "R:r G:g B:b frame", got "${v.join(' ')}"`);
      else w.color[Number(m[1]) - 1] = { rgb: c, frame: Math.max(0, Math.trunc(frame)) };
      continue;
    }
    if (key in VELOCITY_SLOT) { w.velocitySlots[VELOCITY_SLOT[key] as number] = randomRange(v, bad); continue; }
    if (key in VOLUME_SLOT) {
      const s = VOLUME_SLOT[key] as { at: number; n: 1 | 3 };
      if (s.n === 3) { const c = coord3(v, bad); for (let i = 0; i < 3; i++) w.volumeSlots[s.at + i] = c[i] as number; }
      else { const n = real(v[0]); if (Number.isNaN(n)) bad('bad-number', `expected a number, got "${v[0] ?? ''}"`); else w.volumeSlots[s.at] = n; }
      continue;
    }
    switch (key) {
      case 'priority': w.priority = enumIndex(PRIORITY_INI, 'priority'); break;
      case 'isoneshot': w.oneShot = bool(v[0]) ?? false; break;
      case 'shader': w.shader = enumIndex(SHADER_INI, 'shader'); break;
      case 'type': w.type = enumIndex(TYPE_INI, 'type'); break;
      case 'particlename': w.particleName = v[0] ?? ''; break;
      case 'gravity': { const n = real(v[0]); if (Number.isNaN(n)) bad('bad-number', `not a number: "${v[0] ?? ''}"`); else w.gravity = n; break; }
      case 'slavesystem': w.slave = isNone(v[0]) ? null : (v[0] as string); break;
      case 'slaveposoffset': w.slaveOffset = coord3(v, bad); break;
      case 'perparticleattachedsystem': w.attached = isNone(v[0]) ? null : (v[0] as string); break;
      case 'systemlifetime': { const n = real(v[0]); if (Number.isNaN(n)) bad('bad-number', `not a number: "${v[0] ?? ''}"`); else w.systemLifetime = Math.max(0, Math.trunc(n)); break; }
      case 'driftvelocity': w.drift = coord3(v, bad); break;
      case 'velocitytype': w.velocityType = enumIndex(VELOCITY_INI, 'velocity type'); break;
      case 'volumetype': w.volumeType = enumIndex(VOLUME_INI, 'volume type'); break;
      case 'ishollow': w.hollow = bool(v[0]) ?? false; break;
      case 'isgroundaligned': w.groundAligned = bool(v[0]) ?? false; break;
      case 'isemitabovegroundonly': w.emitAboveGroundOnly = bool(v[0]) ?? false; break;
      case 'isparticleuptowardsemitter': w.upTowardsEmitter = bool(v[0]) ?? false; break;
      case 'windmotion': w.windMotion = enumIndex(WIND_INI, 'wind motion'); break;
      case 'windanglechangemin': { const n = real(v[0]); if (Number.isNaN(n)) bad('bad-number', 'not a number'); else w.windChange = [n, w.windChange[1]]; break; }
      case 'windanglechangemax': { const n = real(v[0]); if (Number.isNaN(n)) bad('bad-number', 'not a number'); else w.windChange = [w.windChange[0], n]; break; }
      case 'windpingpongstartanglemin': { const n = real(v[0]); if (Number.isNaN(n)) bad('bad-number', 'not a number'); else w.windStart = [n, w.windStart[1]]; break; }
      case 'windpingpongstartanglemax': { const n = real(v[0]); if (Number.isNaN(n)) bad('bad-number', 'not a number'); else w.windStart = [w.windStart[0], n]; break; }
      case 'windpingpongendanglemin': { const n = real(v[0]); if (Number.isNaN(n)) bad('bad-number', 'not a number'); else w.windEnd = [n, w.windEnd[1]]; break; }
      case 'windpingpongendanglemax': { const n = real(v[0]); if (Number.isNaN(n)) bad('bad-number', 'not a number'); else w.windEnd = [w.windEnd[0], n]; break; }
      default: issues.warning('unknown-particle-key', `ParticleSystem ${w.id}: unknown key ${e.key}`, file, e.line);
    }
  }
}

const num = (n: number): number => (Object.is(n, -0) ? 0 : n);

function velocityOf(w: Work): ParticleVelocityV0 {
  const s = w.velocitySlots;
  switch (VELOCITY_INI[w.velocityType]) {
    case 'ORTHO': return { kind: 'ortho', x: s[0] as FxRangeV0, y: s[1] as FxRangeV0, z: s[2] as FxRangeV0 };
    case 'SPHERICAL': return { kind: 'spherical', speed: s[0] as FxRangeV0 };
    case 'HEMISPHERICAL': return { kind: 'hemispherical', speed: s[0] as FxRangeV0 };
    case 'CYLINDRICAL': return { kind: 'cylindrical', radial: s[0] as FxRangeV0, normal: s[1] as FxRangeV0 };
    case 'OUTWARD': return { kind: 'outward', speed: s[0] as FxRangeV0, otherSpeed: s[1] as FxRangeV0 };
    default: return { kind: 'none' };
  }
}

function volumeOf(w: Work): ParticleVolumeV0 {
  const s = w.volumeSlots;
  switch (VOLUME_INI[w.volumeType]) {
    case 'POINT': return { kind: 'point' };
    case 'LINE': return { kind: 'line', start: [s[0] as number, s[1] as number, s[2] as number], end: [s[3] as number, s[4] as number, s[5] as number] };
    case 'BOX': return { kind: 'box', halfSize: [s[0] as number, s[1] as number, s[2] as number] };
    case 'SPHERE': return { kind: 'sphere', radius: s[0] as number };
    case 'CYLINDER': return { kind: 'cylinder', radius: s[0] as number, length: s[1] as number };
    default: return { kind: 'none' };
  }
}

/** Keys up to (not including) the first key after the first with frame 0: that key ends the animation (Particle::update: `m_alphaKey[target].frame` is 0). */
function trimKeys<T extends { frame: number }>(keys: readonly (T | null)[], zero: T): T[] {
  const out: T[] = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i] ?? zero;
    if (i > 0 && k.frame === 0) break;
    out.push(k);
  }
  // nothing set at all: the particle is as EA's zeroed key array (value 0)
  return keys.every((k) => k === null) ? [] : out;
}

function finish(w: Work, known: ReadonlySet<string>, textureOf: (particleName: string) => string | null, issues: FxIssues): ParticleSystemV0 {
  const kind = PARTICLE_KINDS[w.type] as ParticleKindV0;
  let texture: string | null = null;
  if (kind === 'particle' || kind === 'streak' || kind === 'volumeParticle' || kind === 'smudge') {
    texture = w.particleName === '' ? null : textureOf(w.particleName);
    if (texture === null && w.particleName !== '') issues.warning('missing-particle-texture', `ParticleSystem ${w.id}: texture ${w.particleName} is not in the install`, '', 0);
  }
  const ref = (name: string | null, what: string): string | null => {
    if (name === null) return null;
    if (!known.has(name.toLowerCase())) { issues.warning('unknown-particle-ref', `ParticleSystem ${w.id}: ${what} ${name} is not a particle system`, '', 0); return null; }
    return name;
  };
  const r = w.ranges;
  return {
    id: w.id,
    priority: PARTICLE_PRIORITIES[w.priority] as ParticlePriorityV0,
    oneShot: w.oneShot,
    blend: PARTICLE_BLENDS[w.shader] as ParticleBlendV0,
    kind,
    particleName: w.particleName,
    texture,
    angleZ: r.angleZ, angularRateZ: r.angularRateZ, angularDamping: r.angularDamping, velocityDamping: r.velocityDamping,
    lifetime: r.lifetime, systemLifetime: w.systemLifetime,
    size: r.size, startSizeRate: r.startSizeRate, sizeRate: r.sizeRate, sizeRateDamping: r.sizeRateDamping, colorScale: r.colorScale,
    burstDelay: r.burstDelay, burstCount: r.burstCount, initialDelay: r.initialDelay,
    gravity: num(w.gravity), drift: w.drift,
    alphaKeys: trimKeys<ParticleAlphaKeyV0>(w.alpha, { range: [0, 0], frame: 0 }),
    colorKeys: trimKeys<ParticleColorKeyV0>(w.color, { rgb: [0, 0, 0], frame: 0 }),
    velocity: velocityOf(w),
    volume: volumeOf(w),
    hollow: w.hollow, groundAligned: w.groundAligned, emitAboveGroundOnly: w.emitAboveGroundOnly, particleUpTowardsEmitter: w.upTowardsEmitter,
    slaveSystem: ref(w.slave, 'SlaveSystem'), slaveOffset: w.slaveOffset, attachedSystem: ref(w.attached, 'PerParticleAttachedSystem'),
    wind: { motion: PARTICLE_WIND_MOTIONS[w.windMotion] as ParticleWindMotionV0, angleChange: w.windChange, pingPongStart: w.windStart, pingPongEnd: w.windEnd },
  };
}

/** The texture of a `ParticleName` as the pack path, or null when the install has none. */
export function particleTexturePath(vfs: Vfs, language: string, particleName: string): string | null {
  return resolveTexture(vfs, particleName, language) === undefined ? null : `textures/${textureKey(particleName)}.png`;
}

/** Every distinct texture file name the particle systems draw with (the pack writer converts exactly these). */
export function particleTextureNames(doc: ParticlesV0): string[] {
  const seen = new Map<string, string>();
  for (const s of doc.systems) if (s.texture !== null && !seen.has(s.texture)) seen.set(s.texture, s.particleName);
  return [...seen.values()].sort();
}

export async function parseParticleIni(ctx: SkinBuildContext, issues: FxIssues): Promise<ParticlesV0> {
  const doc = await readIni(ctx.data.vfs, 'data/ini/particlesystem.ini');
  if (doc === undefined) return { schema: 'gen.particles/0', systems: [] };
  for (const d of doc.diagnostics) if (d.severity === 'error') issues.error(d.code, d.message, d.file, d.line);
  return parseParticleSystems([doc], (name) => particleTexturePath(ctx.data.vfs, ctx.data.language, name), issues);
}

export async function buildParticles(ctx: SkinBuildContext): Promise<ParticlesV0> {
  const issues = new FxIssues();
  const doc = await parseParticleIni(ctx, issues);
  issues.throwIfErrors('ParticleSystem.ini');
  return doc;
}

/**
 * Converts every particle texture the document names that the pack does not hold yet (the 80 `ParticleName` textures, 74 of them in the install) and hands each PNG to `write` under its
 * pack path (`textures/<key>.png`). The browser does not need this: the skin file resolver converts a texture on request.
 */
export async function writeParticleTextures(
  doc: ParticlesV0, session: ConversionSession, written: Set<string>, write: (asset: string, png: Uint8Array) => Promise<void>,
): Promise<{ written: number; missing: number }> {
  let wrote = 0;
  let missing = 0;
  for (const name of particleTextureNames(doc)) {
    const t = await session.texture(name, written);
    if (t.meta.status === 'missing') { missing++; continue; }
    if (written.has(t.meta.asset) || t.png === undefined) continue;
    written.add(t.meta.asset);
    await write(t.meta.asset, t.png);
    wrote++;
  }
  return { written: wrote, missing };
}
