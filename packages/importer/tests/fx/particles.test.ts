// ParticleSystem.ini against the field table of ParticleSystemTemplate (ParticleSys.cpp:2606) and the defaults of ParticleSystemInfo (:728). Fixtures are written here.
import { describe, expect, it } from 'vitest';
import { validateParticles } from '@threat-command/packs';
import { FxIssues } from '../../src/skin/fx/iniFx';
import { parseParticleSystems, particleTextureNames } from '../../src/skin/fx/particles';
import { ini } from '../helpers/ini';

const tex = (n: string): string | null => (n.startsWith('Missing') ? null : `textures/${n.replace(/\.tga$/i, '').toLowerCase()}.png`);
function parse(text: string): { doc: ReturnType<typeof parseParticleSystems>; issues: FxIssues } {
  const issues = new FxIssues();
  return { doc: parseParticleSystems([ini(text)], tex, issues), issues };
}

const SMOKE = `
ParticleSystem Smoke
  Priority = WEAPON_EXPLOSION
  IsOneShot = No
  Shader = ALPHA
  Type = PARTICLE
  ParticleName = EXSmokNew1.tga
  AngleZ = 0.00 0.25
  AngularRateZ = -0.01 0.01
  AngularDamping = 0.99 0.99
  VelocityDamping = 0.99 0.98
  Gravity = 0.01
  Lifetime = 60.00 60.00
  SystemLifetime = 0
  Size = 5.00 5.00
  SizeRate = 3.00 3.00
  SizeRateDamping = 0.95 0.95
  Alpha1 = 0.00 0.00 0
  Alpha2 = 1.00 1.00 5
  Alpha3 = 0.00 0.00 60
  Alpha4 = 0.00 0.00 0
  Color1 = R:255 G:128 B:0 0
  Color2 = R:0 G:0 B:0 30
  Color3 = R:0 G:0 B:0 0
  ColorScale = -1.00 2.00
  BurstDelay = 40.00 40.00
  BurstCount = 0.00 2.00
  InitialDelay = 20.00 20.00
  DriftVelocity = X:0.10 Y:-0.20 Z:0.30
  VelocityType = OUTWARD
  VelOutward = 1.00 2.00
  VelOutwardOther = 3.00 4.00
  VolumeType = SPHERE
  VolSphereRadius = 4.00
  IsHollow = Yes
  WindMotion = PingPong
  WindAngleChangeMin = 0.1
End
`;

describe('ParticleSystem.ini', () => {
  it('reads every field of a system, converting nothing but the names', () => {
    const { doc, issues } = parse(SMOKE);
    expect(issues.list).toEqual([]);
    const s = doc.systems[0]!;
    expect(s).toMatchObject({
      id: 'Smoke', priority: 'weaponExplosion', oneShot: false, blend: 'alpha', kind: 'particle', particleName: 'EXSmokNew1.tga', texture: 'textures/exsmoknew1.png',
      angleZ: [0, 0.25], velocityDamping: [0.99, 0.98], gravity: 0.01, lifetime: [60, 60], systemLifetime: 0, size: [5, 5], sizeRate: [3, 3], colorScale: [-1, 2],
      burstDelay: [40, 40], burstCount: [0, 2], initialDelay: [20, 20], drift: [0.1, -0.2, 0.3], hollow: true,
      velocity: { kind: 'outward', speed: [1, 2], otherSpeed: [3, 4] }, volume: { kind: 'sphere', radius: 4 },
    });
    expect(s.wind.motion).toBe('pingPong');
    expect(s.wind.angleChange).toEqual([0.1, 0.45]);
    expect(validateParticles(doc).ok).toBe(true);
  });

  it('keeps the keyframes up to the first key after the first whose frame is 0, which ends the animation', () => {
    const { doc } = parse(SMOKE);
    const s = doc.systems[0]!;
    expect(s.alphaKeys.map((k) => [k.range, k.frame])).toEqual([[[0, 0], 0], [[1, 1], 5], [[0, 0], 60]]);
    expect(s.colorKeys.map((k) => [k.rgb, k.frame])).toEqual([[[255, 128, 0], 0], [[0, 0, 0], 30]]);
  });

  it('a system with nothing set has EA\'s defaults: lowest priority, no shader, wind not used, the wind ranges of the constructor', () => {
    const { doc } = parse('ParticleSystem Empty\nEnd\n');
    const s = doc.systems[0]!;
    expect(s.priority).toBe('weaponExplosion');
    expect(s.blend).toBe('none');
    expect(s.kind).toBe('none');
    expect(s.wind.motion).toBe('unused');
    expect(s.wind.angleChange).toEqual([0.15, 0.45]);
    expect(s.wind.pingPongStart).toEqual([0, Math.PI / 4]);
    expect(s.wind.pingPongEnd[0]).toBeCloseTo(2 * Math.PI - Math.PI / 4, 12);
    expect(s.alphaKeys).toEqual([]);
    expect(s.velocity).toEqual({ kind: 'none' });
  });

  it('the velocity fields share storage as in the union: VelOutward is VelOrthoX, VelHemispherical is VelSpherical', () => {
    const a = parse('ParticleSystem A\n  VelocityType = HEMISPHERICAL\n  VelSpherical = 2 3\nEnd\n').doc.systems[0]!;
    expect(a.velocity).toEqual({ kind: 'hemispherical', speed: [2, 3] });
    // an ORTHO system that wrote its X as VelOutward still reads it as X
    const b = parse('ParticleSystem B\n  VelocityType = ORTHO\n  VelOutward = 5 5\n  VelOrthoY = 1 2\nEnd\n').doc.systems[0]!;
    expect(b.velocity).toEqual({ kind: 'ortho', x: [5, 5], y: [1, 2], z: [0, 0] });
  });

  it('the volume fields share storage too: a cylinder has radius then length, a line its start then end, a box its half size', () => {
    const c = parse('ParticleSystem C\n  VolumeType = CYLINDER\n  VolCylinderRadius = 6\n  VolCylinderLength = 9\nEnd\n').doc.systems[0]!;
    expect(c.volume).toEqual({ kind: 'cylinder', radius: 6, length: 9 });
    const l = parse('ParticleSystem L\n  VolumeType = LINE\n  VolLineStart = X:1 Y:2 Z:3\n  VolLineEnd = X:4 Y:5 Z:6\nEnd\n').doc.systems[0]!;
    expect(l.volume).toEqual({ kind: 'line', start: [1, 2, 3], end: [4, 5, 6] });
    const b = parse('ParticleSystem B\n  VolumeType = BOX\n  VolBoxHalfSize = X:1 Y:2 Z:3\nEnd\n').doc.systems[0]!;
    expect(b.volume).toEqual({ kind: 'box', halfSize: [1, 2, 3] });
  });

  it('a texture the install lacks is null with a warning; a drawable has no texture; slave and attached names must be systems of the file', () => {
    const { doc, issues } = parse(`
ParticleSystem Lost
  Type = PARTICLE
  Shader = ADDITIVE
  ParticleName = MissingThing.tga
End
ParticleSystem Glass
  Type = DRAWABLE
  ParticleName = GlassShard01
End
ParticleSystem Master
  Type = PARTICLE
  Shader = ALPHA
  ParticleName = A.tga
  SlaveSystem = Lost
  PerParticleAttachedSystem = Nowhere
End
`);
    expect(doc.systems.find((s) => s.id === 'Lost')!.texture).toBeNull();
    expect(doc.systems.find((s) => s.id === 'Glass')!.texture).toBeNull();
    const m = doc.systems.find((s) => s.id === 'Master')!;
    expect(m.slaveSystem).toBe('Lost');
    expect(m.attachedSystem).toBeNull();
    expect(issues.list.map((i) => i.code).sort()).toEqual(['missing-particle-texture', 'unknown-particle-ref']);
    expect(particleTextureNames(doc)).toEqual(['A.tga']);
  });

  it('sorts by lowercase id, lets a later definition of a name overlay the earlier one, and refuses an unknown enum', () => {
    const { doc } = parse('ParticleSystem b\n  Gravity = 1\nEnd\nParticleSystem A\n  Gravity = 2\nEnd\nParticleSystem B\n  Lifetime = 9 9\nEnd\n');
    expect(doc.systems.map((s) => s.id)).toEqual(['A', 'b']);
    expect(doc.systems[1]).toMatchObject({ gravity: 1, lifetime: [9, 9] });
    const bad = parse('ParticleSystem X\n  Priority = SUPER\n  Shader = WEIRD\nEnd\n');
    expect(bad.issues.errors.map((i) => i.code)).toEqual(['bad-enum', 'bad-enum']);
  });

  it('a random distribution other than uniform is refused, CONSTANT is its low value', () => {
    expect(parse('ParticleSystem X\n  Size = 1 3 CONSTANT\nEnd\n').doc.systems[0]!.size).toEqual([1, 1]);
    expect(parse('ParticleSystem X\n  Size = 1 3 GAUSSIAN\nEnd\n').issues.errors.map((i) => i.code)).toEqual(['unsupported-distribution']);
  });
});
