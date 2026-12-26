// The environment against solar.io's install (Look milestone WP-C): environment.json from GameData, Weather.ini and the hard-coded textures; lod.json from GameLOD.ini; the snow and rain of the
// maps' own map.ini. Local only (reads the install READ ONLY).
import { validateEnvironment, validateLod, mapWeatherOf } from '@threat-command/packs';
import type { EnvironmentV0, LodV0, MapLookV0 } from '@threat-command/packs';
import { expect, it } from 'vitest';
import { convertMap } from '../../src/maps/convertMap';
import { fsDirectory, zlibDeflate } from '../../src/node';
import { loadText } from '../../src/pipeline/importPacks';
import { ConversionSession } from '../../src/pipeline/session';
import { findBaseDirectory, openGameData } from '../../src/source/openGameData';
import { buildEnvironment } from '../../src/skin/env/environment';
import { buildLod } from '../../src/skin/env/lod';
import { ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

describeReal('real data: environment, detail levels and weather', () => {
  it('environment.json: map lighting, infantry x2 at evening and night, the sky box at -100 scaled 8.4, the cloud slide, the water layers and the snow defaults', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const env = (await buildEnvironment({ data, session: null, text: await loadText(data.vfs, data.language) })) as EnvironmentV0;
    expect(validateEnvironment(env).ok).toBe(true);
    expect(env.lighting).toBe('map');
    expect(env.infantryLightScale).toEqual({ morning: 1, afternoon: 1, evening: 2, night: 2 });
    expect(env.skyBox).toMatchObject({ enabled: true, model: 'models/new_skybox.glb', positionZ: -100, scale: 8.4 });
    expect(env.clouds).toEqual({ texture: 'textures/tscloudmed.png', scrollPerSecond: [-0.02, -0.03], offAtNight: true });
    expect(env.water).toMatchObject({ bubbles: 'textures/watersurfacebubbles.png', noise: 'textures/noise0000.png', alphaEdge: 'textures/twalphaedge.png', moon: 'textures/tsmoonlarg.png' });
    expect(env.lightMap.texture).toBe('textures/tsnoiseurb.png');
    expect(env.snow).toMatchObject({ enabled: false, texture: 'textures/exsnowflake.png', boxDimensions: 200, boxDensity: 1, velocity: 4, amplitude: 5, pointSprites: true });
    await zh.close();
  });

  it('lod.json: Low, Medium and High as GameLOD.ini has them (500, 1500 and 3000 particles), GameData caps at 2500', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const lod = (await buildLod({ data, session: null, text: null })) as LodV0;
    expect(validateLod(lod).ok).toBe(true);
    expect(lod.presets.map((p) => [p.id, p.maxParticleCount, p.useShadowVolumes, p.useShadowDecals, p.useCloudMap, p.useLightMap, p.showSoftWaterEdge])).toEqual([
      ['low', 500, false, false, false, false, false], ['medium', 1500, false, true, true, true, true], ['high', 3000, true, true, true, true, true],
    ]);
    expect(lod.presets.map((p) => p.maxTankTrackFadeTicks)).toEqual([150, 900, 1800]);
    expect(lod.presets.map((p) => [p.minParticlePriority, p.particleSkipMask])).toEqual([['areaEffect', 3], ['weaponTrail', 1], ['unitDamageFx', 0]]);
    expect(lod.gameDataMaxParticleCount).toBe(2500);
    await zh.close();
  });

  it('the maps carry their own weather: Bitter Winter snows with the snowflake, Rocky Rampage rains, Tournament Desert has none', async () => {
    const zh = fsDirectory(ZH!);
    const data = await openGameData(zh, await findBaseDirectory(zh), { profile: 'stock' });
    const session = new ConversionSession(data, { deflate: zlibDeflate, retainBytes: false });
    const weatherOf = async (id: string): Promise<ReturnType<typeof mapWeatherOf>> => mapWeatherOf((await convertMap(data, id, { session, deflate: zlibDeflate })).look as MapLookV0);
    const snow = await weatherOf('zh.bitter-winter');
    expect(snow).toMatchObject({ enabled: true, texture: 'textures/exsnowflake1.png' });
    const rain = await weatherOf('zh.rocky-rampage');
    expect(rain).toMatchObject({ enabled: true, texture: 'textures/exraindrop.png' });
    expect(await weatherOf('zh.tournament-desert')).toBeNull();
    await zh.close();
  }, 120_000);
});
