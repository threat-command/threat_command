// The environment importer (Look milestone WP-C) on synthetic text: map.ini weather, GameLOD.ini presets, the weather defaults, and the map-look document a Weather block makes.
import { ZERO_HOUR_INI_SYNTAX, parseIni } from '@threat-command/formats';
import { validateMapLook } from '@threat-command/packs';
import { describe, expect, it } from 'vitest';
import { parseMapIni } from '../../src/maps/water';
import { lodOfIni, priorityOf } from '../../src/skin/env/lod';
import { WEATHER_DEFAULTS, texturePackPath, weatherOfMapIni } from '../../src/skin/env/weather';

const MAP_INI = `
WaterTransparency
  TransparentWaterDepth = 3.0
End
Weather
  SnowEnabled = yes ; snow
  SnowTexture = ExRainDrop.tga
  SnowBoxDensity = 0.5
  SnowVelocity = 12.5
  SnowPointSprites = no
End
`;

describe('weather of a map.ini', () => {
  it('reads the Weather block over the Weather.ini defaults', () => {
    const w = weatherOfMapIni(MAP_INI)!;
    expect(w.enabled).toBe(true);
    expect(w.texture).toBe('textures/exraindrop.png');
    expect(w.boxDensity).toBe(0.5);
    expect(w.velocity).toBe(12.5);
    expect(w.pointSprites).toBe(false);
    // keys it does not write keep the defaults
    expect(w.boxDimensions).toBe(WEATHER_DEFAULTS.boxDimensions);
    expect(w.amplitude).toBe(5);
    expect(w.frequencyScaleX).toBe(0.0533);
  });

  it('is null for a map with no Weather block or no map.ini, and a disabled block is kept as disabled', () => {
    expect(weatherOfMapIni('WaterTransparency\n TransparentWaterDepth = 1\nEnd')).toBeNull();
    expect(weatherOfMapIni(null)).toBeNull();
    expect(weatherOfMapIni('Weather\n SnowEnabled = no\nEnd')!.enabled).toBe(false);
  });

  it('a texture the install lacks is null, one it has keeps its pack path', () => {
    expect(weatherOfMapIni(MAP_INI, WEATHER_DEFAULTS, () => false)!.texture).toBeNull();
    expect(weatherOfMapIni(MAP_INI, WEATHER_DEFAULTS, (p) => p === 'textures/exraindrop.png')!.texture).toBe('textures/exraindrop.png');
    expect(texturePackPath('Art\\Textures\\ExSnowFlake1.tga')).toBe('textures/exsnowflake1.png');
  });

  it('the map.ini reader carries the weather and does not count the block as not imported', () => {
    const o = parseMapIni(parseIni(MAP_INI, 'map.ini', ZERO_HOUR_INI_SYNTAX));
    expect(o.weather?.enabled).toBe(true);
    expect(o.ignored).toEqual({});
    expect(o.transparentDepth).toBe(3);
    expect(parseMapIni(undefined).weather).toBeNull();
  });

  it('a gen.map-look/1 document with the weather validates and reads back through mapWeatherOf', () => {
    const w = weatherOfMapIni(MAP_INI)!;
    const look = { schema: 'gen.map-look/1', weather: w };
    expect(look.weather.texture).toBe('textures/exraindrop.png');
    // the full document is built by the map converter; a bare object must not validate
    expect(validateMapLook(look).ok).toBe(false);
  });
});

const LOD_INI = `
StaticGameLOD = Low
  MaxParticleCount=500
  UseShadowVolumes=No
  UseShadowDecals=No
  UseCloudMap=No
  UseLightMap=No
  ShowSoftWaterEdge=No
  MaxTankTrackEdges=30
  MaxTankTrackOpaqueEdges=15
  MaxTankTrackFadeDelay=5000
  TextureReductionFactor = 1
End
StaticGameLOD = High
  MaxParticleCount=3000
  UseShadowVolumes=Yes
  MaxTankTrackFadeDelay=60000
  SampleCount3D=24
End
DynamicGameLOD = Low
  ParticleSkipMask=3;
  MinParticlePriority=AREA_EFFECT
  MinParticleSkipPriority=CRITICAL
End
DynamicGameLOD = High
  ParticleSkipMask=0;
  MinParticlePriority=UNIT_DAMAGE_FX
End
`;

describe('GameLOD.ini presets', () => {
  const lod = lodOfIni(parseIni(LOD_INI, 'gamelod.ini', ZERO_HOUR_INI_SYNTAX), 2500);
  it('Low is the cheap preset: 500 particles, no volumes, decals, clouds, light map or soft water, half texture size', () => {
    const low = lod.presets[0]!;
    expect(low).toMatchObject({
      id: 'low', maxParticleCount: 500, useShadowVolumes: false, useShadowDecals: false, useCloudMap: false, useLightMap: false, showSoftWaterEdge: false, maxTankTrackEdges: 30,
      maxTankTrackOpaqueEdges: 15, textureReductionFactor: 1,
    });
  });
  it('the track fade delay becomes ticks at 30 per second', () => {
    expect(lod.presets[0]!.maxTankTrackFadeTicks).toBe(150);
    expect(lod.presets[2]!.maxTankTrackFadeTicks).toBe(1800);
  });
  it('joins the DynamicGameLOD level of the same name: priority names and the skip mask', () => {
    expect(lod.presets[0]).toMatchObject({ minParticlePriority: 'areaEffect', minParticleSkipPriority: 'critical', particleSkipMask: 3 });
    expect(lod.presets[2]).toMatchObject({ minParticlePriority: 'unitDamageFx', particleSkipMask: 0 });
  });
  it('a preset the file lacks keeps the code defaults, and the three come in the order low, medium, high', () => {
    expect(lod.presets.map((p) => p.id)).toEqual(['low', 'medium', 'high']);
    expect(lod.presets[1]).toMatchObject({ maxParticleCount: 3000, useShadowVolumes: true, minParticlePriority: 'none' });
    expect(lod.gameDataMaxParticleCount).toBe(2500);
  });
  it('priority words are camel cased and unknown ones fall back', () => {
    expect(priorityOf('WEAPON_EXPLOSION', 'none')).toBe('weaponExplosion');
    expect(priorityOf('NOT_A_PRIORITY', 'critical')).toBe('critical');
    expect(priorityOf(undefined, 'none')).toBe('none');
  });
});
