// Owner: WP-C (World look, UI importer, music and audio links). Stub of the Look milestone phase 0, filled by WP-C:
// The `Weather` block of a map's `map.ini` (SnowEnabled and its box, speed and size keys) for `look.weather` of gen.map-look/1, and the defaults of Weather.ini for the environment.
// Keys and defaults follow Weather.cpp (`WeatherSetting`): a key a block does not write keeps the value Weather.ini (or the code default) gave it.
import { ZERO_HOUR_INI_SYNTAX, decodeIniText, field, parseIni } from '@threat-command/formats';
import type { IniBlock, IniDocument, Vfs } from '@threat-command/formats';
import type { WeatherSnowV0 } from '@threat-command/packs';

/** `Weather.cpp` constructor defaults, which Weather.ini overrides in stock. */
export const WEATHER_DEFAULTS: WeatherSnowV0 = {
  enabled: false, texture: 'textures/exsnowflake.png', boxDimensions: 200, boxDensity: 1, frequencyScaleX: 0.0533, frequencyScaleY: 0.0275, amplitude: 5, velocity: 4,
  pointSize: 1, maxPointSize: 64, minPointSize: 0, pointSprites: true, quadSize: 0.5,
};

const yes = (s: string | undefined, fallback: boolean): boolean => (s === undefined ? fallback : /^(yes|true|1)$/i.test(s));
const num = (s: string | undefined, fallback: number): number => {
  const v = s === undefined ? Number.NaN : Number.parseFloat(s);
  return Number.isFinite(v) ? v : fallback;
};

/** The pack path of a texture file name (`ExSnowFlake.tga` is `textures/exsnowflake.png`), the form the P0 texture resolver serves. */
export const texturePackPath = (file: string): string => `textures/${file.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '').toLowerCase()}.png`;

/** One `Weather` block applied on top of `base`. `has` says whether the install has the snow texture (null when it does not). */
export function weatherOfBlock(b: IniBlock, base: WeatherSnowV0, has: (texturePath: string) => boolean = () => true): WeatherSnowV0 {
  const v = (key: string): string | undefined => field(b, key)?.values[0];
  const tex = v('SnowTexture');
  const path = tex === undefined ? base.texture : has(texturePackPath(tex)) ? texturePackPath(tex) : null;
  return {
    enabled: yes(v('SnowEnabled'), base.enabled), texture: path,
    boxDimensions: num(v('SnowBoxDimensions'), base.boxDimensions), boxDensity: num(v('SnowBoxDensity'), base.boxDensity),
    frequencyScaleX: num(v('SnowFrequencyScaleX'), base.frequencyScaleX), frequencyScaleY: num(v('SnowFrequencyScaleY'), base.frequencyScaleY),
    amplitude: num(v('SnowAmplitude'), base.amplitude), velocity: num(v('SnowVelocity'), base.velocity),
    pointSize: num(v('SnowPointSize'), base.pointSize), maxPointSize: num(v('SnowMaxPointSize'), base.maxPointSize), minPointSize: num(v('SnowMinPointSize'), base.minPointSize),
    pointSprites: yes(v('SnowPointSprites'), base.pointSprites), quadSize: num(v('SnowQuadSize'), base.quadSize),
  };
}

/** The snow of a map document (its `map.ini` already parsed): the `Weather` block over the defaults; null when the map writes none. */
export function weatherOfIniDoc(doc: IniDocument | undefined, defaults: WeatherSnowV0 = WEATHER_DEFAULTS, has?: (texturePath: string) => boolean): WeatherSnowV0 | null {
  const b = doc?.blocks.find((x) => x.type.toLowerCase() === 'weather');
  return b === undefined ? null : weatherOfBlock(b, defaults, has);
}

/** The snow of one map, from its `map.ini` text; null when the map sets none. */
export function weatherOfMapIni(mapIni: string | null, defaults: WeatherSnowV0 = WEATHER_DEFAULTS, has?: (texturePath: string) => boolean): WeatherSnowV0 | null {
  return mapIni === null ? null : weatherOfIniDoc(parseIni(mapIni, 'map.ini', ZERO_HOUR_INI_SYNTAX), defaults, has);
}

/** Weather.ini (Default folder first, then the plain one, as the game loads them): the defaults every map starts from. */
export async function readWeatherDefaults(vfs: Vfs, has: (texturePath: string) => boolean): Promise<WeatherSnowV0> {
  let w = WEATHER_DEFAULTS;
  for (const path of ['data/ini/default/weather.ini', 'data/ini/weather.ini']) {
    const f = vfs.get(path);
    if (f === undefined) continue;
    const doc = parseIni(decodeIniText(await vfs.read(path)), f.path, ZERO_HOUR_INI_SYNTAX);
    const b = doc.blocks.find((x) => x.type.toLowerCase() === 'weather');
    if (b !== undefined) w = weatherOfBlock(b, w, has);
  }
  return w;
}
