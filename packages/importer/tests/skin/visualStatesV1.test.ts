// gen.visual-states/1 from draw modules (WP-B): the procedural motion, fire bones, particle bones, waiting for a state to finish, recoil, track marks, the object's shadow and the special draws.
import { validateVisualStatesV1 } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import type { ModelInfo } from '../../src/contracts';
import { buildVisualStatesV1 } from '../../src/skin/visualStates';
import { buildProcedural, buildRecoil, buildShadow, buildTrackMarks, fieldsOfBlock, rendererOfSpecialDraw, shadowTypeOf, specialNote } from '../../src/skin/draw';
import { drawBlock, draw } from '../helpers/ini';

const model: ModelInfo = {
  key: 'tank', asset: 'models/tank.glb', hierarchy: 'TANK_SKL',
  bones: [{ name: 'ROOT', node: 'ROOT', parent: -1 }, { name: 'TURRET', node: 'TURRET', parent: 0 }],
  subObjects: [{ name: 'BODY', fullName: 'TANK.BODY', node: 'TANK.BODY', bone: 0, kind: 'mesh', hiddenByDefault: false }],
};
const build = (modules: ReturnType<typeof draw>[], objectFields?: Map<string, string>) =>
  buildVisualStatesV1({ id: 'zh.T', modules, models: (k) => (k === 'tank' ? model : undefined), clips: () => undefined, ...(objectFields === undefined ? {} : { objectFields }) });
const fields = (text: string) => fieldsOfBlock(drawBlock(`Draw = X ModuleTag_01\n${text}\nEnd`));

describe('tank motion', () => {
  it('reads the tread constants; the rate is per logic frame (EA parseVelocityReal), the debris names default', () => {
    expect(buildProcedural('W3DTankDraw', fields('TreadAnimationRate = 0.6'))).toEqual({
      kind: 'tank', overlord: false, treadRate: 0.6 / 30, treadDriveFraction: 0.3, treadPivotFraction: 0.6, treadDebrisLeft: 'TrackDebrisDirtLeft', treadDebrisRight: 'TrackDebrisDirtRight',
    });
    const overlord = buildProcedural('W3DOverlordTankDraw', fields('TreadAnimationRate = 3\nTreadDriveSpeedFraction = 0.5\nTreadPivotSpeedFraction = 0.2\nTreadDebrisLeft = None'));
    expect(overlord).toMatchObject({ kind: 'tank', overlord: true, treadRate: 0.1, treadDriveFraction: 0.5, treadPivotFraction: 0.2, treadDebrisLeft: 'TrackDebrisDirtLeft' });
  });

  it('a module that is none of these has no procedural motion', () => {
    expect(buildProcedural('W3DModelDraw', fields(''))).toBeNull();
    expect(buildProcedural('W3DSupplyDraw', fields('SupplyBonePrefix = BOX'))).toEqual({ kind: 'supply', bonePrefix: 'BOX' });
    expect(buildProcedural('W3DPoliceCarDraw', fields(''))).toEqual({ kind: 'policeCar' });
  });
});

describe('truck motion', () => {
  it('lists the tire bones by role (lowercase), the cab and trailer, and the multipliers', () => {
    const t = buildProcedural('W3DTruckDraw', fields(`LeftFrontTireBone = TireFL\nRightFrontTireBone = TireFR\nLeftRearTireBone = TireRL\nRightRearTireBone = TireRR
TireRotationMultiplier = 0.3\nPowerslideRotationAddition = 0.1\nCabBone = Cab\nCabRotationMultiplier = 0.5\nDust = TruckDust\nRotationDamping = 0.4`));
    expect(t).toEqual({
      kind: 'truck', overlord: false,
      tires: [{ bone: 'tirefl', role: 'frontLeft' }, { bone: 'tirefr', role: 'frontRight' }, { bone: 'tirerl', role: 'rearLeft' }, { bone: 'tirerr', role: 'rearRight' }],
      rotationMultiplier: 0.3, powerslideRotationAddition: 0.1, rotationDamping: 0.4, dust: 'TruckDust', dirtSpray: null, powerslide: null,
      cab: { bone: 'cab', factor: 0.5 }, trailer: null,
    });
  });

  it('a tank-truck has both', () => {
    const t = buildProcedural('W3DTankTruckDraw', fields('LeftFrontTireBone = A\nTireRotationMultiplier = 2\nTreadAnimationRate = 30'));
    expect(t).toMatchObject({ kind: 'tankTruck', tank: { treadRate: 1 }, truck: { rotationMultiplier: 2, tires: [{ bone: 'a', role: 'frontLeft' }] } });
  });
});

describe('recoil and track marks', () => {
  it('uses EA constructor defaults when the INI says nothing', () => {
    expect(buildRecoil(fields(''))).toEqual({ initialSpeed: 2, maxDistance: 3, damping: 0.4, settleSpeed: 0.065 });
    expect(buildRecoil(fields('InitialRecoilSpeed = 60\nMaxRecoilDistance = 1.5\nRecoilDamping = 0.5\nRecoilSettleSpeed = 3'))).toEqual({ initialSpeed: 2, maxDistance: 1.5, damping: 0.5, settleSpeed: 0.1 });
  });

  it('TrackMarks names a texture; its asset is the skin path', () => {
    expect(buildTrackMarks(fields('TrackMarks = EXTnkTrck.tga'))).toEqual({ texture: 'extnktrck.tga', asset: 'textures/extnktrck.png' });
    expect(buildTrackMarks(fields(''))).toBeNull();
  });
});

describe('shadows', () => {
  it('maps the bit string to a type', () => {
    expect(shadowTypeOf('SHADOW_VOLUME')).toBe('volume');
    expect(shadowTypeOf('SHADOW_DECAL')).toBe('decal');
    expect(shadowTypeOf('SHADOW_DECAL SHADOW_DYNAMIC_PROJECTION')).toBe('dynamicDecal');
    expect(shadowTypeOf('SHADOW_DECAL SHADOW_DIRECTIONAL_PROJECTION')).toBe('projection');
    expect(shadowTypeOf('SHADOW_ALPHA_DECAL')).toBe('alphaDecal');
    expect(shadowTypeOf('SHADOW_ADDITIVE_DECAL')).toBe('additiveDecal');
    expect(shadowTypeOf(null)).toBe('none');
  });

  it('a decal takes its size, offset and texture; the default texture follows the geometry (ThingTemplate::validate)', () => {
    const f = (o: Record<string, string>) => new Map(Object.entries(o));
    expect(buildShadow(f({ shadow: 'SHADOW_DECAL', shadowsizex: '12', shadowsizey: '8', shadowoffsetx: '1', shadowoffsety: '-2', shadowtexture: 'ShadowI', geometry: 'BOX' }))).toEqual({
      type: 'decal', size: [12, 8], offset: [1, -2], texture: 'textures/shadowi.png',
    });
    expect(buildShadow(f({ shadow: 'SHADOW_DECAL', geometry: 'CYLINDER' })).texture).toBe('textures/shadow.png');
    expect(buildShadow(f({ shadow: 'SHADOW_DECAL', geometry: 'BOX' })).texture).toBe('textures/shadows.png');
    expect(buildShadow(f({ shadow: 'SHADOW_VOLUME', geometry: 'BOX' }))).toEqual({ type: 'volume', size: [0, 0], offset: [0, 0], texture: null });
    expect(buildShadow(f({}))).toEqual({ type: 'none', size: [0, 0], offset: [0, 0], texture: null });
  });
});

describe('special draws', () => {
  it('the five types have a renderer; a plain model draw has none', () => {
    expect([rendererOfSpecialDraw('W3DLaserDraw'), rendererOfSpecialDraw('W3DProjectileStreamDraw'), rendererOfSpecialDraw('W3DTracerDraw'), rendererOfSpecialDraw('W3DRopeDraw'), rendererOfSpecialDraw('W3DDebrisDraw')])
      .toEqual(['laser', 'stream', 'tracer', 'rope', 'debris']);
    expect(rendererOfSpecialDraw('W3DModelDraw')).toBeNull();
  });

  it('a laser note carries the INI look with EA defaults and the colours as 0..1', () => {
    const note = JSON.parse(specialNote('W3DLaserDraw', fields('Texture = EXLaser4.tga\nNumBeams = 5\nInnerBeamWidth = 0.005\nOuterBeamWidth = 10\nInnerColor = R:255 G:0 B:180 A:120\nTile = Yes\nScrollRate = -2500\nTilingScalar = -3\nMaxIntensityLifetime = 1000\nFadeLifetime = 500'))!);
    expect(note.v).toBe(1);
    expect(note.laser).toMatchObject({ texture: 'textures/exlaser4.png', numBeams: 5, innerWidth: 0.005, outerWidth: 10, tile: true, scrollRate: -2500, tilingScalar: -3, segments: 1, maxIntensityFrames: 30, fadeFrames: 15 });
    expect(note.laser.innerColor[0]).toBe(1);
    expect(note.laser.innerColor[3]).toBeCloseTo(120 / 255, 6);
  });

  it('a stream note carries width, tile factor, scroll rate and the segment cap', () => {
    const note = JSON.parse(specialNote('W3DProjectileStreamDraw', fields('Texture = EXToxinStreamp.tga\nWidth = 1.5\nTileFactor = 2.0\nScrollRate = 6.0\nMaxSegments = 14'))!);
    expect(note.stream).toEqual({ texture: 'textures/extoxinstreamp.png', width: 1.5, tileFactor: 2, scrollRate: 6, maxSegments: 14 });
  });
});

describe('the document', () => {
  const modelDraw = (body: string, type = 'W3DModelDraw', tag = 'ModuleTag_01') => draw(body, type, tag);

  it('keeps the v0 content and adds particles, fire bones, waiting for a state to finish, recoil, track marks and the shadow; it validates', () => {
    const m = modelDraw(`TrackMarks = EXTnkTrck.tga
InitialRecoilSpeed = 30
DefaultConditionState
  Model = Tank
  WeaponFireFXBone = PRIMARY Muzzle
  WeaponRecoilBone = PRIMARY Barrel
  WeaponMuzzleFlash = PRIMARY MuzzleFX
  WeaponLaunchBone = PRIMARY Launch
  WeaponHideShowBone = SECONDARY Missile
  ParticleSysBone = SMOKE01 TankSmoke
End
ConditionState = MOVING
  TransitionKey = Moving
  WaitForStateToFinishIfPossible = Stopped
End
TransitionState = STOPPED MOVING
  Model = Tank
End`, 'W3DTankDraw');
    const vs = build([m], new Map([['shadow', 'SHADOW_VOLUME']]));
    expect(validateVisualStatesV1(vs).errors).toEqual([]);
    expect(vs.schema).toBe('gen.visual-states/1');
    const part = vs.parts[0]!;
    expect(part.renderer).toBe('model');
    expect(part.procedural).toMatchObject({ kind: 'tank', overlord: false });
    expect(part.recoil).toMatchObject({ initialSpeed: 1, maxDistance: 3 });
    expect(part.trackMarks).toEqual({ texture: 'extnktrck.tga', asset: 'textures/extnktrck.png' });
    // ParticleSysBone and the weapon bones copy from the default state into the moving state (EA: a ConditionState starts as a copy of the default)
    expect(part.states[0]!.particles).toEqual([{ bone: 'smoke01', system: 'TankSmoke' }]);
    expect(part.states[1]!.particles).toEqual([{ bone: 'smoke01', system: 'TankSmoke' }]);
    expect(part.states[0]!.fireBones).toEqual([
      { slot: 'primary', fxBone: 'muzzle', launchBone: 'launch', muzzleFlash: 'muzzlefx', recoilBone: 'barrel', hideShowBone: null },
      { slot: 'secondary', fxBone: null, launchBone: null, muzzleFlash: null, recoilBone: null, hideShowBone: 'missile' },
    ]);
    expect(part.states[0]!.waitForFinish).toBe(false);
    expect(part.states[1]!.waitForFinish).toBe(true);
    expect(part.states[1]!.finishKey).toBe('stopped');
    expect(vs.shadow.type).toBe('volume');
  });

  it('turns the special draws from unsupported into their renderers and drops the warning', () => {
    const vs = build([modelDraw('Texture = X.tga\nWidth = 2', 'W3DProjectileStreamDraw', 'ModuleTag_02'), modelDraw('', 'W3DDebrisDraw', 'ModuleTag_03')]);
    expect(vs.parts.map((p) => p.renderer)).toEqual(['stream', 'debris']);
    expect(vs.warnings.filter((w) => w.startsWith('unsupported-draw'))).toEqual([]);
    expect(JSON.parse(vs.parts[0]!.note!).stream.width).toBe(2);
    expect(validateVisualStatesV1(vs).errors).toEqual([]);
  });

  it('puts the locomotor look and the weapon lasers on the first model part as its note', () => {
    const extras = { loco: { speed: 25 } as never, weaponLasers: { Gun: { object: 'Beam' } as never } };
    const vs = buildVisualStatesV1({ id: 'zh.T', modules: [modelDraw('DefaultConditionState\n Model = Tank\nEnd')], models: () => model, clips: () => undefined, extras });
    expect(JSON.parse(vs.parts[0]!.note!)).toEqual({ v: 1, loco: { speed: 25 }, weaponLasers: { Gun: { object: 'Beam' } } });
  });
});
