// Hand-built `RawMap` values for the map conversion tests. Nothing here comes from the game, and nothing goes through the
// binary reader: the conversion is tested on its input type.
import type { RawBlendTile, RawCliffInfo, RawLight, RawMap, RawMapObject, RawPolygon } from '@threat-command/formats';

export const W = 6;
export const H = 6;

export const blendDesc = (o: Partial<RawBlendTile> & { blendNdx: number }): RawBlendTile => ({
  horiz: 0, vert: 0, rightDiagonal: 0, leftDiagonal: 0, inverted: 0, longDiagonal: 0, customBlendEdgeClass: -1, ...o,
});

/** The tile index world-position tiling picks for cell (x, y) in a class: tile (x>>1 mod W, y>>1 mod W), quarter (x&1, y&1). */
export function posTile(firstTile: number, width: number, x: number, y: number): number {
  return ((firstTile + ((x >> 1) % width) + ((y >> 1) % width) * width) << 2) | (x & 1) | ((y & 1) << 1);
}

const light = (n: number): RawLight => ({ ambient: [0.1 * n, 0.2, 0.3], diffuse: [0.5, 0.25, 0.125], lightPos: [-0.5, 0.25, -1] });

export interface RawOptions {
  width?: number;
  height?: number;
  heights?: (x: number, y: number) => number;
  blendVersion?: number;
}

/** A 6 x 6 sample map: class 0 "GrassA" (2 x 2 tiles, tiles 0..3), class 1 "RockA" (1 tile, tile 4), all cells positional in class 0. */
export function rawMap(opts: RawOptions = {}): RawMap {
  const w = opts.width ?? W;
  const h = opts.height ?? H;
  const n = w * h;
  const heights = opts.heights ?? (() => 10);
  const data = new Uint8Array(n);
  const tileNdx = new Int16Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      data[y * w + x] = heights(x, y);
      tileNdx[y * w + x] = posTile(0, 2, x, y);
    }
  }
  const stride = (w + 7) >> 3;
  return {
    compression: 'none',
    chunks: [],
    heightMap: { version: 4, width: w, height: h, border: 1, boundaries: [[3, 4]], data },
    blendTiles: {
      version: opts.blendVersion ?? 8,
      tileNdx,
      blendTileNdx: new Int16Array(n),
      extraBlendTileNdx: new Int16Array(n),
      cliffInfoNdx: new Int16Array(n),
      cliffState: new Uint8Array(h * stride),
      numBitmapTiles: 5,
      numBlendedTiles: 1,
      textureClasses: [{ firstTile: 0, numTiles: 4, width: 2, name: 'GrassA' }, { firstTile: 4, numTiles: 1, width: 1, name: 'RockA' }],
      edgeTextureClasses: [],
      numEdgeTiles: 0,
      blendedTiles: [blendDesc({ blendNdx: 0 })],
      cliffInfo: [{ tileIndex: 0, uv: [0, 0, 0, 0, 0, 0, 0, 0], flip: 0, mutant: 0 }] as RawCliffInfo[],
    },
    worldInfo: [['mapName', { type: 'ascii', value: 'MAP:Sample' }], ['weather', { type: 'int', value: 0 }], ['compression', { type: 'ascii', value: 'refpack' }]],
    sides: [
      { dict: [['playerName', { type: 'ascii', value: '' }]], buildList: [] },
      { dict: [['playerName', { type: 'ascii', value: 'Player_1' }], ['playerFaction', { type: 'ascii', value: 'FactionAmerica' }], ['playerIsHuman', { type: 'bool', value: true }], ['playerColor', { type: 'int', value: 0xff0000 }]], buildList: [] },
      { dict: [['playerName', { type: 'ascii', value: 'Player_2' }], ['playerFaction', { type: 'ascii', value: 'FactionChina' }]], buildList: [] },
    ],
    teams: [
      [['teamName', { type: 'ascii', value: 'teamPlayer_1' }], ['teamOwner', { type: 'ascii', value: 'Player_1' }]],
      [['teamName', { type: 'ascii', value: 'teamPlayer_2' }], ['teamOwner', { type: 'ascii', value: 'Player_2' }]],
    ],
    scriptsBytes: 77,
    objects: [],
    droppedObjects: 0,
    polygons: [],
    lighting: {
      version: 3,
      timeOfDay: 1,
      terrain: [0, 1, 2, 3].map((t) => [light(t + 1), light(t + 2), light(t + 3)]),
      objects: [0, 1, 2, 3].map((t) => [light(t + 1), light(t + 2), light(t + 3)]),
      shadowColor: 0x80404040,
    },
    waypointLinks: [],
    unknownChunks: [],
  };
}

export function mapObject(name: string, x: number, y: number, extra: Partial<RawMapObject> = {}): RawMapObject {
  return { x, y, z: 0, angle: 0, flags: 0, name, dict: [['originalOwner', { type: 'ascii', value: 'teamPlayer_1' }]], chunkVersion: 3, ...extra };
}

export const waypoint = (id: number, name: string, x: number, y: number): RawMapObject =>
  mapObject('*Waypoints/Waypoint', x, y, { dict: [['waypointID', { type: 'int', value: id }], ['waypointName', { type: 'ascii', value: name }]] });

export const polygon = (name: string, isRiver: boolean, z: number, riverStart = 0): RawPolygon => ({
  name, layerName: '', id: 1, isWater: true, isRiver, riverStart, points: [[0, 0, z], [10, 0, z], [10, 10, z], [0, 10, z]],
});
