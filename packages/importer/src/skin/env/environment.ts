// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// `zh-skin/environment.json` (gen.environment/0): sky box, cloud map, light map, water extras, snow defaults, the lighting mode and the infantry light scale.
// Sources (docs/plans/milestone-look.md 5.4): GameData.ini (`DrawSkyBox`, `SkyBoxPositionZ`, `SkyBoxScale`, `InfantryLight*Scale`), Water.ini (`SkyboxTexture*`), Weather.ini, and the
// textures W3D hard-codes: `TSCloudMed.tga` slid at (-0.02, -0.03) per second (TerrainTex.cpp CloudMapTerrainTextureClass), `TSNoiseUrb.tga` (the light map when the map names none; it is
// the macro texture the terrain already multiplies), `WaterSurfaceBubbles`, `Noise0000`, `TWAlphaEdge` and `TSMoonLarg` (W3DWater.cpp). A texture the install lacks is null.
import { ZERO_HOUR_INI_SYNTAX, decodeIniText, field, parseIni } from '@threat-command/formats';
import type { IniBlock, Vfs } from '@threat-command/formats';
import type { EnvironmentV0 } from '@threat-command/packs';
import type { SkinBuildContext } from '../docs';
import { WEATHER_DEFAULTS, readWeatherDefaults, texturePackPath } from './weather';

const num = (s: string | undefined, d: number): number => {
  const v = s === undefined ? Number.NaN : Number.parseFloat(s);
  return Number.isFinite(v) ? v : d;
};
const yes = (s: string | undefined, d: boolean): boolean => (s === undefined ? d : /^(yes|true|1)$/i.test(s));

/** Whether the install has the texture a pack path `textures/<stem>.png` stands for (a .tga or .dds of that name, localized art first). */
export function hasTexture(vfs: Vfs, language: string, packPath: string): boolean {
  const stem = /^textures\/(.+)\.png$/.exec(packPath)?.[1];
  if (stem === undefined) return false;
  return ['tga', 'dds'].some((ext) => vfs.get(`art/textures/${stem}.${ext}`) !== undefined || vfs.get(`data/${language.toLowerCase()}/art/textures/${stem}.${ext}`) !== undefined);
}

async function iniBlock(vfs: Vfs, path: string, type: string): Promise<IniBlock | undefined> {
  const f = vfs.get(path);
  if (f === undefined) return undefined;
  return parseIni(decodeIniText(await vfs.read(path)), f.path, ZERO_HOUR_INI_SYNTAX).blocks.find((b) => b.type.toLowerCase() === type);
}

/** `InfantryLightMorningScale = 100f` is 1; `200f` is 2. */
const scale = (s: string | undefined, d: number): number => num(s?.replace(/f$/i, ''), d * 100) / 100;

export async function buildEnvironment(ctx: SkinBuildContext): Promise<EnvironmentV0> {
  const { vfs, language } = ctx.data;
  const tex = (stem: string): string | null => (hasTexture(vfs, language, texturePackPath(stem)) ? texturePackPath(stem) : null);
  const gd = await iniBlock(vfs, 'data/ini/gamedata.ini', 'gamedata');
  const g = (k: string): string | undefined => (gd === undefined ? undefined : field(gd, k)?.values[0]);
  const model = vfs.get('art/w3d/new_skybox.w3d') !== undefined ? 'models/new_skybox.glb' : null;

  const water = await iniBlock(vfs, 'data/ini/water.ini', 'waterset');
  const sb = (k: string): string | null => {
    const v = water === undefined ? undefined : field(water, k)?.values[0];
    return v === undefined ? null : tex(v);
  };
  const snow = await readWeatherDefaults(vfs, (p) => hasTexture(vfs, language, p));
  return {
    schema: 'gen.environment/0',
    lighting: 'map',
    infantryLightScale: {
      morning: scale(g('InfantryLightMorningScale'), 1), afternoon: scale(g('InfantryLightAfternoonScale'), 1),
      evening: scale(g('InfantryLightEveningScale'), 1), night: scale(g('InfantryLightNightScale'), 1),
    },
    skyBox: {
      enabled: yes(g('DrawSkyBox'), false) && model !== null, model, positionZ: num(g('SkyBoxPositionZ'), 0), scale: num(g('SkyBoxScale'), 1),
      textureOverrides: { north: sb('SkyboxTextureNorth'), east: sb('SkyboxTextureEast'), south: sb('SkyboxTextureSouth'), west: sb('SkyboxTextureWest'), up: sb('SkyboxTextureUp'), down: sb('SkyboxTextureDown') },
    },
    clouds: { texture: tex('TSCloudMed'), scrollPerSecond: [-0.02, -0.03], offAtNight: true },
    lightMap: { texture: tex('TSNoiseUrb') },
    water: { bubbles: tex('WaterSurfaceBubbles'), noise: tex('Noise0000'), alphaEdge: tex('TWAlphaEdge'), moon: tex('TSMoonLarg'), caustics: [] },
    snow: { ...WEATHER_DEFAULTS, ...snow },
  };
}
