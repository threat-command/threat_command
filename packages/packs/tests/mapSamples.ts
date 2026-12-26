// Valid sample map documents, written out by hand (not derived from the validators' tables).
import type { MapIndexV0, MapLookV0, MapV0, TerrainTypesV0, WaterSettingsV0 } from '../src/maps';

export const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const light = (n: number) => ({ ambient: [0.1 * n, 0.2, 0.3] as [number, number, number], diffuse: [0.5, 0.6, 0.7] as [number, number, number], direction: [-0.5, 0.25, -1] as [number, number, number] });
const lights = () => ({ terrain: [light(1), light(2), light(3)], objects: [light(1), light(2), light(3)] });

export const mapIndex = (): MapIndexV0 => ({
  schema: 'gen.maps/0',
  maps: [
    { id: 'zh.alpha', label: 'Alpha', path: 'maps/alpha/map.json', official: true, skirmish: true, players: 2, size: [2000, 2700] },
    { id: 'zh.beta', label: null, path: 'maps/beta/map.json', official: true, skirmish: false, players: 0, size: [100, 100] },
  ],
});

export const map = (): MapV0 => ({
  schema: 'gen.map/0',
  id: 'zh.alpha',
  label: 'Alpha',
  grid: { samplesX: 6, samplesY: 5, cellSize: 10, heightStep: 0.625, border: 1 },
  heights: 'maps/alpha/height.png',
  cliffs: 'maps/alpha/cliffs.png',
  boundaries: [[4, 3]],
  weather: 'normal',
  players: [{ name: '', faction: null, human: false, color: null }, { name: 'Player_1', faction: 'zh.FactionAmerica', human: true, color: '#ff0000' }],
  teams: [{ name: 'teamPlayer_1', player: 1 }],
  startPositions: [[10, 20, 0]],
  waypoints: [{ id: 3, name: 'Player_1_Start', position: [10, 20, 0], labels: ['a'], biDirectional: false, links: [4] }],
  objects: [{ object: 'zh.TreeDogwood3', position: [30, 40, 1.5], angle: 1.5, team: 0, name: null, health: null, snowModels: null, nightModels: null, mirror: false, unmapped: [{ key: 'uniqueID', value: 'Tree 1' }] }],
  waterAreas: [
    { name: 'Lake', kind: 'standing', height: 86, riverStart: null, points: [[0, 0, 86], [10, 0, 86], [10, 10, 86]] },
    { name: 'Creek', kind: 'river', height: 4, riverStart: 1, points: [[0, 0, 4], [10, 0, 4]] },
  ],
  deferred: { roads: 0, bridges: 2, scorches: 1, lights: 0, unresolved: [{ name: 'Foo', count: 3 }], scriptsBytes: 120 },
  unmapped: [{ key: 'compression', value: 'refpack' }],
});

export const look = (): MapLookV0 => ({
  schema: 'gen.map-look/0',
  id: 'zh.alpha',
  cells: 'maps/alpha/cells.png',
  textures: [{ type: 'zh.GrassType1', tilesAcross: 4 }, { type: 'zh.RockType1', tilesAcross: 2 }],
  cliffUvs: [{ slot: 1, uv: [0, 1, 0.5, 1, 0.5, 1.5, 0, 1.5] }],
  timeOfDay: 'morning',
  lighting: { morning: lights(), afternoon: lights(), evening: lights(), night: lights() },
  shadowColor: '#80404040',
  water: { minOpacity: 0.6, transparentDepth: 8, color: null, texture: null, additive: null },
  playerColors: ['#ffffff', '#ff0000'],
  macroTexture: 'textures/tsnoiseurb.png',
});

export const terrainTypes = (): TerrainTypesV0 => ({
  schema: 'gen.terrain-types/0',
  types: [
    { id: 'zh.GrassType1', texture: 'terrain/ttgrass01.png', tilesAcross: 4, className: 'grass', blendEdges: false, restrictConstruction: false },
    { id: 'zh.Missing', texture: null, tilesAcross: 0, className: 'none', blendEdges: false, restrictConstruction: true },
  ],
});

const waterSet = () => ({
  skyTexture: 'textures/tscloudwis.png', waterTexture: null, diffuse: [0.5, 0.5, 0.5, 1] as [number, number, number, number],
  transparentDiffuse: [0.5, 0.5, 0.5, 0.5] as [number, number, number, number],
  vertexColors: [[1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1]] as WaterSettingsV0['sets']['morning']['vertexColors'],
  scrollPerMs: [0.002, 0.002] as [number, number], skyTexelsPerUnit: 0.8, repeatCount: 32,
});
export const water = (): WaterSettingsV0 => ({
  schema: 'gen.water/0',
  sets: { morning: waterSet(), afternoon: waterSet(), evening: waterSet(), night: waterSet() },
  transparency: { minOpacity: 1, transparentDepth: 3, standingColor: [1, 1, 1], standingTexture: 'textures/twwater01.png', additive: false, radarColor: [0.55, 0.55, 1] },
});
