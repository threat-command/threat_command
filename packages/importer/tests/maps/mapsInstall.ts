// The synthetic install of the pipeline tests plus a maps layer: Terrain.ini, Water.ini, two terrain TGAs, a water texture and
// two maps (one skirmish map with a map.ini, one single-player map). Built in code; no Zero Hour data.
import { buildDds, buildMapFile, buildTga, dxtColourBlock, rgb565 } from '@threat-command/formats/testing';
import type { MapBuildInput } from '@threat-command/formats/testing';
import { big } from '../helpers/memoryDirectory';
import type { MemoryTree } from '../helpers/memoryDirectory';
import { installTree } from '../pipeline/syntheticInstall';
import { mapObject, polygon, rawMap, waypoint } from './rawFixture';

const tga = (size: number, r: number, g: number, b: number): Uint8Array =>
  buildTga({ width: size, height: size, type: 2, bpp: 24, descriptor: 0x20, pixels: Array.from({ length: size * size * 3 }, (_, i) => [b, g, r][i % 3]!) });

const dds = (r: number, g: number, b: number): Uint8Array =>
  buildDds({ width: 4, height: 4, fourcc: 'DXT1', data: dxtColourBlock(rgb565(r, g, b), rgb565(0, 0, 0), new Array<number>(16).fill(0)) });

const WATER_SET = (n: string): string => `WaterSet ${n}
  SkyTexture = Sky.tga
  WaterTexture = TWWater01.tga
  Vertex00Color = R:200 G:200 B:200
  Vertex10Color = R:200 G:200 B:200
  Vertex01Color = R:200 G:200 B:200
  Vertex11Color = R:200 G:200 B:200
  DiffuseColor = R:175 G:175 B:175 A:255
  TransparentDiffuseColor = R:150 G:150 B:150 A:128
  UScrollPerMS = 0.002
  VScrollPerMS = 0.002
  SkyTexelsPerUnit = 0.8
  WaterRepeatCount = 32
End
`;

export const WATER_INI = `${['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT'].map(WATER_SET).join('')}
WaterTransparency
  TransparentWaterMinOpacity = 1.0
  TransparentWaterDepth = 3.0
  StandingWaterColor = R:255 G:255 B:255
  StandingWaterTexture = TWWater01.tga
  AdditiveBlending = no
  RadarWaterColor = R:140 G:140 B:255
End
`;

export const TERRAIN_INI = `Terrain GrassA
  Texture = GrassA.tga
  Class = GRASS
End
Terrain RockA
  Texture = RockA.tga
  Class = ROCK
End
Terrain GrassA
  RestrictConstruction = Yes
End
`;

function mapInput(starts: readonly number[]): MapBuildInput {
  const raw = rawMap({ heights: (x, y) => x + y });
  raw.blendTiles.blendTileNdx[7] = 1;
  raw.blendTiles.numBlendedTiles = 2;
  raw.blendTiles.blendedTiles[1] = { blendNdx: (4 << 2) | 3, horiz: 1, vert: 0, rightDiagonal: 0, leftDiagonal: 0, inverted: 0, longDiagonal: 0, customBlendEdgeClass: -1 };
  const objects = [
    mapObject('UvTank', 20, 30, { angle: 1 }),
    mapObject('UvJeep', 40, 30),
    ...starts.map((n) => waypoint(n, `Player_${n}_Start`, 10 * n, 10)),
  ];
  return {
    heightMap: raw.heightMap, blendTiles: raw.blendTiles, worldInfo: raw.worldInfo, sides: raw.sides, teams: raw.teams, objects,
    polygons: [polygon('Lake', false, 20)], lighting: raw.lighting, scriptsBytes: 12,
  };
}

export function mapsInstallTree(): MemoryTree {
  const tree = installTree();
  return {
    ...tree,
    'PatchINI.big': big({ 'Data\\INI\\Terrain.ini': TERRAIN_INI, 'Data\\INI\\Water.ini': WATER_INI, 'Data\\INI\\Default\\Terrain.ini': 'Terrain DefaultTerrain\n  Texture = NoTexture.tga\n  Class = NONE\nEnd\n' }),
    'TerrainZH.big': big({ 'Art\\Terrain\\GrassA.tga': tga(128, 0, 200, 0), 'Art\\Terrain\\RockA.tga': tga(64, 120, 120, 120) }),
    'MapTexturesZH.big': big({ 'Art\\Textures\\TWWater01.dds': dds(0, 0, 255), 'Art\\Textures\\TSNoiseUrb.dds': dds(128, 128, 128) }),
    'MapsZH.big': big({
      'Maps\\Alpha Plain\\Alpha Plain.map': buildMapFile(mapInput([1, 2])),
      'Maps\\Alpha Plain\\map.ini': 'WaterTransparency\n  TransparentWaterMinOpacity = 0.6\n  TransparentWaterDepth = 8.0\nEnd\n',
      'Maps\\Beta Solo\\Beta Solo.map': buildMapFile(mapInput([1])),
      'Maps\\Gamma Gap\\Gamma Gap.map': buildMapFile(mapInput([1, 3])),
    }),
  };
}

/** The `.map` bytes of a synthetic map with start waypoints 1..n (n = 0 for none), for a loose `Maps/` folder. */
export const looseMapBytes = (...starts: number[]): Uint8Array => buildMapFile(mapInput(starts));

/** `mapsInstallTree()` plus loose map folders beside the archives, as a player puts them in the install's `Maps/` folder (folder name to `.map` bytes). */
export function mapsInstallWithLooseMaps(loose: Record<string, Uint8Array>): MemoryTree {
  const maps: MemoryTree = {};
  for (const [name, bytes] of Object.entries(loose)) maps[name] = { [`${name}.map`]: bytes };
  return { ...mapsInstallTree(), Maps: maps };
}
