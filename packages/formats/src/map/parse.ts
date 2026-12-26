// Raw .map reader. Follows EA's DataChunkInput + the per-chunk parsers in WorldHeightMap.cpp,
// PolygonTrigger.cpp and SidesList.cpp. EA names are allowed here; nothing downstream of the importer sees them.
import { decompressEa } from './decompress';
import { ChunkCursor } from './cursor';
import {
  MapFormatError,
  type RawBlendTile,
  type RawChunk,
  type RawCliffInfo,
  type RawLight,
  type RawMap,
  type RawMapObject,
  type RawPolygon,
  type RawSide,
  type RawTextureClass,
} from './types';

const CHUNK_HEADER_BYTES = 10; // u32 id, u16 version, i32 size
const FLAG_VAL = 0x7ada0000;
/** EA: `loc.z` outside [-100 * MAP_XY_FACTOR, 255 * 10 * MAP_HEIGHT_SCALE] drops the object. MAP_HEIGHT_SCALE = 10/16. */
const OBJECT_MIN_Z = -1000;
const OBJECT_MAX_Z = 255 * 10 * (10 / 16); // 1593.75
/** `PATHFIND_CLIFF_SLOPE_LIMIT_F` in WorldHeightMap.cpp. */
const CLIFF_SLOPE_LIMIT = Math.fround(9.8);
const HEIGHT_SCALE = Math.fround(10 / 16);

type HeightMap = RawMap['heightMap'];
type BlendTiles = RawMap['blendTiles'];
type Lighting = RawMap['lighting'];

function emptyLight(): RawLight {
  return { ambient: [0, 0, 0], diffuse: [0, 0, 0], lightPos: [0, 0, -1] };
}

/** The CkMp name table and the top-level chunk list (header + payload extent only). */
function readTocAndChunks(data: Uint8Array): { toc: Map<number, string>; top: RawChunk[] } {
  if (data.length < 8 || data[0] !== 0x43 || data[1] !== 0x6b || data[2] !== 0x4d || data[3] !== 0x70) {
    throw new MapFormatError("missing 'CkMp' chunk table of contents", 0);
  }
  const toc = new Map<number, string>();
  const whole = new ChunkCursor(data, 4, data.length, toc, 'table of contents');
  const count = whole.i32();
  if (count < 0 || count > 1 << 20) whole.fail(`implausible chunk name count ${count}`);
  for (let i = 0; i < count; i++) {
    const len = whole.u8();
    let name = '';
    for (const b of whole.raw(len)) name += String.fromCharCode(b);
    toc.set(whole.u32(), name);
  }
  const top: RawChunk[] = [];
  let p = whole.pos;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  while (p < data.length) {
    if (p + CHUNK_HEADER_BYTES > data.length) throw new MapFormatError(`truncated chunk header at ${p}`, p);
    const id = dv.getUint32(p, true);
    const version = dv.getUint16(p + 4, true);
    const size = dv.getInt32(p + 6, true);
    const offset = p + CHUNK_HEADER_BYTES;
    const name = toc.get(id) ?? `?${id}`;
    if (size < 0 || offset + size > data.length) throw new MapFormatError(`chunk '${name}' at ${p} declares ${size} bytes but only ${data.length - offset} remain`, p);
    top.push({ name, version, offset, size });
    p = offset + size;
  }
  return { toc, top };
}

/** Walk the child chunks that fill the rest of `cur` (`ObjectsList` entirely, `SidesList` after its own data). */
function readChildren(cur: ChunkCursor, visit: (child: RawChunk, sub: ChunkCursor) => void): RawChunk[] {
  const out: RawChunk[] = [];
  while (cur.remaining >= CHUNK_HEADER_BYTES) {
    const id = cur.u32();
    const version = cur.u16();
    const size = cur.i32();
    const name = cur.toc.get(id) ?? `?${id}`;
    if (size < 0 || cur.pos + size > cur.end) cur.fail(`child chunk '${name}' declares ${size} bytes but only ${cur.end - cur.pos} remain`);
    const child: RawChunk = { name, version, offset: cur.pos, size };
    out.push(child);
    visit(child, new ChunkCursor(cur.bytes, cur.pos, cur.pos + size, cur.toc, `chunk '${name}'`));
    cur.pos += size;
  }
  if (cur.remaining !== 0) cur.fail(`${cur.remaining} stray bytes after the last child chunk`);
  return out;
}

interface HeightMapParse { map: HeightMap; origWidth: number; origHeight: number }

function parseHeightMap(cur: ChunkCursor, version: number): HeightMapParse {
  const origWidth = cur.i32();
  const origHeight = cur.i32();
  const border = version >= 3 ? cur.i32() : 0;
  let boundaries: [number, number][];
  if (version >= 4) {
    const n = cur.i32();
    if (n < 0 || n * 8 > cur.remaining) cur.fail(`implausible boundary count ${n}`);
    boundaries = [];
    for (let i = 0; i < n; i++) boundaries.push([cur.i32(), cur.i32()]);
  } else {
    boundaries = [[origWidth - 2 * border, origHeight - 2 * border]];
  }
  const dataSize = cur.i32();
  if (dataSize <= 0 || dataSize !== origWidth * origHeight) cur.fail(`data size ${dataSize} does not match ${origWidth} x ${origHeight}`);
  let data = cur.raw(dataSize).slice();
  let width = origWidth;
  let height = origHeight;
  if (version === 1) {
    // Half-resolution heights: keep every second sample (WorldHeightMap::ParseSizeOnly).
    width = (origWidth + 1) >> 1;
    height = (origHeight + 1) >> 1;
    const out = new Uint8Array(width * height);
    for (let i = 0; i < height; i++) for (let j = 0; j < width; j++) out[i * width + j] = data[2 * i * origWidth + 2 * j]!;
    data = out;
  }
  cur.assertConsumed();
  return { map: { version, width, height, border, boundaries, data }, origWidth, origHeight };
}

/** WorldHeightMap::initCliffFlagsFromHeights, used by blend versions before 7. */
function cliffFromHeights(hm: HeightMap): Uint8Array {
  const { width, height, data } = hm;
  const rowBytes = (width + 7) >> 3;
  const out = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const z0 = Math.fround(data[y * width + x]! * HEIGHT_SCALE);
      const z1 = Math.fround(data[y * width + x + 1]! * HEIGHT_SCALE);
      const z2 = Math.fround(data[(y + 1) * width + x]! * HEIGHT_SCALE);
      const z3 = Math.fround(data[(y + 1) * width + x + 1]! * HEIGHT_SCALE);
      if (Math.max(z0, z1, z2, z3) - Math.min(z0, z1, z2, z3) > CLIFF_SLOPE_LIMIT) out[y * rowBytes + (x >> 3)]! |= 1 << (x & 7);
    }
  }
  return out;
}

function parseBlendTiles(cur: ChunkCursor, version: number, hp: HeightMapParse): BlendTiles {
  const { origWidth, origHeight } = hp;
  const dataSize = origWidth * origHeight;
  const len = cur.i32();
  if (len !== dataSize) cur.fail(`BlendTileData length ${len} does not match the height map's ${dataSize}`);
  let tileNdx = cur.i16Array(len);
  let blendTileNdx = cur.i16Array(len);
  let extraBlendTileNdx = version >= 6 ? cur.i16Array(len) : new Int16Array(len);
  let cliffInfoNdx = version >= 5 ? cur.i16Array(len) : new Int16Array(len);
  const rowBytes = (origWidth + 7) >> 3;
  let cliffState: Uint8Array | null = null;
  if (version >= 7) {
    if (version === 7) {
      // Historical bug: v7 files stored rows of (width+1)/8 bytes, not (width+7)/8. Normalise to full rows.
      const stored = (origWidth + 1) >> 3;
      const raw = cur.raw(origHeight * stored);
      cliffState = new Uint8Array(rowBytes * origHeight);
      for (let y = 0; y < origHeight; y++) for (let i = 0; i < stored; i++) cliffState[y * rowBytes + i] = raw[y * stored + i]!;
    } else {
      cliffState = cur.raw(origHeight * rowBytes).slice();
    }
  }
  const numBitmapTiles = cur.i32();
  let numBlendedTiles = cur.i32();
  let numCliffInfo = version >= 5 ? cur.i32() : 1;
  const numTextureClasses = cur.i32();
  if (numTextureClasses < 0 || numTextureClasses > 1 << 16) cur.fail(`implausible texture class count ${numTextureClasses}`);
  const textureClasses: RawTextureClass[] = [];
  for (let i = 0; i < numTextureClasses; i++) {
    const firstTile = cur.i32();
    const numTiles = cur.i32();
    const width = cur.i32();
    cur.i32(); // legacy GDF flag
    textureClasses.push({ firstTile, numTiles, width, name: cur.ascii() });
  }
  let numEdgeTiles = 0;
  const edgeTextureClasses: RawTextureClass[] = [];
  if (version >= 4) {
    numEdgeTiles = cur.i32();
    const n = cur.i32();
    if (n < 0 || n > 1 << 16) cur.fail(`implausible edge texture class count ${n}`);
    for (let i = 0; i < n; i++) {
      const firstTile = cur.i32();
      const numTiles = cur.i32();
      const width = cur.i32();
      edgeTextureClasses.push({ firstTile, numTiles, width, name: cur.ascii() });
    }
  }
  if (numBlendedTiles < 1 || numBlendedTiles * 12 > cur.remaining + 12) cur.fail(`implausible blended tile count ${numBlendedTiles}`);
  const blendedTiles: RawBlendTile[] = [{ blendNdx: 0, horiz: 0, vert: 0, rightDiagonal: 0, leftDiagonal: 0, inverted: 0, longDiagonal: 0, customBlendEdgeClass: -1 }];
  for (let i = 1; i < numBlendedTiles; i++) {
    const blendNdx = cur.i32();
    const horiz = cur.u8();
    const vert = cur.u8();
    const rightDiagonal = cur.u8();
    const leftDiagonal = cur.u8();
    const inverted = cur.u8();
    const longDiagonal = version >= 3 ? cur.u8() : 0;
    const customBlendEdgeClass = version >= 4 ? cur.i32() : -1;
    const flag = cur.i32();
    if (flag !== (FLAG_VAL | 0)) cur.fail(`blend tile ${i} has bad terminator 0x${(flag >>> 0).toString(16)}`);
    blendedTiles.push({ blendNdx, horiz, vert, rightDiagonal, leftDiagonal, inverted, longDiagonal, customBlendEdgeClass });
  }
  if (numCliffInfo < 0) cur.fail(`implausible cliff info count ${numCliffInfo}`);
  const cliffInfo: RawCliffInfo[] = [{ tileIndex: 0, uv: [0, 0, 0, 0, 0, 0, 0, 0], flip: 0, mutant: 0 }];
  if (version >= 5) {
    for (let i = 1; i < numCliffInfo; i++) {
      const tileIndex = cur.i32();
      const uv: number[] = [];
      for (let k = 0; k < 8; k++) uv.push(cur.f32());
      cliffInfo.push({ tileIndex, uv: uv as RawCliffInfo['uv'], flip: cur.u8(), mutant: cur.u8() });
    }
  }
  if (version === 1) {
    // Half-resolution tiles: keep every second base tile, drop all blends (WorldHeightMap::ParseBlendTileData).
    const nw = (origWidth + 1) >> 1;
    const nh = (origHeight + 1) >> 1;
    const base = new Int16Array(nw * nh);
    for (let i = 0; i < nh; i++) for (let j = 0; j < nw; j++) base[i * nw + j] = tileNdx[2 * i * origWidth + 2 * j]!;
    tileNdx = base;
    blendTileNdx = new Int16Array(nw * nh);
    extraBlendTileNdx = new Int16Array(nw * nh);
    cliffInfoNdx = new Int16Array(nw * nh);
    numBlendedTiles = 1;
    numCliffInfo = 1;
    blendedTiles.length = 1;
    cliffInfo.length = 1;
  }
  cur.assertConsumed();
  return {
    version,
    tileNdx,
    blendTileNdx,
    extraBlendTileNdx,
    cliffInfoNdx,
    cliffState: cliffState ?? cliffFromHeights(hp.map),
    numBitmapTiles,
    numBlendedTiles,
    textureClasses,
    edgeTextureClasses,
    numEdgeTiles,
    blendedTiles,
    cliffInfo,
  };
}

function parseObject(cur: ChunkCursor, version: number): RawMapObject | null {
  const x = cur.f32();
  const y = cur.f32();
  let z = cur.f32();
  if (version <= 2) z = 0;
  const angle = cur.f32();
  const flags = cur.i32();
  const name = cur.ascii();
  const dict = version >= 2 ? cur.dict() : [];
  cur.assertConsumed();
  if (z < OBJECT_MIN_Z || z > OBJECT_MAX_Z) return null;
  return { x, y, z, angle, flags, name, dict, chunkVersion: version };
}

function parsePolygons(cur: ChunkCursor, version: number): RawPolygon[] {
  const count = cur.i32();
  const out: RawPolygon[] = [];
  let maxId = 0;
  for (let n = 0; n < count; n++) {
    const name = cur.ascii();
    const layerName = version >= 4 ? cur.ascii() : '';
    const id = cur.i32();
    const isWater = version >= 2 ? cur.u8() !== 0 : false;
    let isRiver = false;
    let riverStart = 0;
    if (version >= 3) {
      isRiver = cur.u8() !== 0;
      riverStart = cur.i32();
    }
    const numPoints = cur.i32();
    if (numPoints < 0 || numPoints * 12 > cur.remaining) cur.fail(`polygon '${name}' declares ${numPoints} points`);
    const points: [number, number, number][] = [];
    for (let i = 0; i < numPoints; i++) points.push([cur.i32(), cur.i32(), cur.i32()]);
    if (id > maxId) maxId = id;
    if (numPoints < 2) continue; // EA deletes degenerate polygons
    out.push({ name, layerName, id, isWater, isRiver, riverStart, points });
  }
  if (version === 1) {
    // Before water areas existed EA adds one covering the map at the old water height (WaterExtentX/Y default 0).
    out.push({
      name: 'AutoAddedWaterAreaTrigger',
      layerName: '',
      id: maxId,
      isWater: true,
      isRiver: false,
      riverStart: 0,
      points: [[-300, -300, 7], [300, -300, 7], [300, 300, 7], [-300, 300, 7]],
    });
  }
  cur.assertConsumed();
  return out;
}

function readLight(cur: ChunkCursor): RawLight {
  const ambient: [number, number, number] = [cur.f32(), cur.f32(), cur.f32()];
  const diffuse: [number, number, number] = [cur.f32(), cur.f32(), cur.f32()];
  const lightPos: [number, number, number] = [cur.f32(), cur.f32(), cur.f32()];
  return { ambient, diffuse, lightPos };
}

function parseLighting(cur: ChunkCursor, version: number): Lighting {
  const timeOfDay = cur.i32();
  const terrain: RawLight[][] = [];
  const objects: RawLight[][] = [];
  for (let i = 0; i < 4; i++) {
    const t = [emptyLight(), emptyLight(), emptyLight()];
    const o = [emptyLight(), emptyLight(), emptyLight()];
    t[0] = readLight(cur);
    o[0] = readLight(cur);
    if (version >= 2) for (let j = 1; j < 3; j++) o[j] = readLight(cur);
    if (version >= 3) for (let j = 1; j < 3; j++) t[j] = readLight(cur);
    terrain.push(t);
    objects.push(o);
  }
  const shadowColor = cur.remaining > 0 ? cur.u32() : null;
  cur.assertConsumed();
  return { version, timeOfDay, terrain, objects, shadowColor };
}

function parseSides(cur: ChunkCursor, version: number): { sides: RawSide[]; teams: ReturnType<ChunkCursor['dict']>[]; scriptsBytes: number; children: RawChunk[] } {
  const count = cur.i32();
  if (count < 0 || count > 1 << 16) cur.fail(`implausible side count ${count}`);
  const sides: RawSide[] = [];
  for (let i = 0; i < count; i++) {
    const dict = cur.dict();
    const n = cur.i32();
    if (n < 0 || n > 1 << 20) cur.fail(`implausible build list length ${n}`);
    const buildList: RawSide['buildList'] = [];
    for (let j = 0; j < n; j++) {
      const buildingName = cur.ascii();
      const templateName = cur.ascii();
      const x = cur.f32();
      const y = cur.f32();
      cur.f32(); // z: EA forces ground level
      const angle = cur.f32();
      const initiallyBuilt = cur.u8() !== 0;
      const numRebuilds = cur.i32();
      if (version >= 3) {
        cur.ascii(); // script
        cur.i32(); // health
        cur.u8(); // whiner
        cur.u8(); // unsellable
        cur.u8(); // repairable
      }
      buildList.push({ buildingName, templateName, x, y, angle, initiallyBuilt, numRebuilds });
    }
    sides.push({ dict, buildList });
  }
  const teams: ReturnType<ChunkCursor['dict']>[] = [];
  if (version >= 2) {
    const n = cur.i32();
    if (n < 0 || n > 1 << 20) cur.fail(`implausible team count ${n}`);
    for (let i = 0; i < n; i++) teams.push(cur.dict());
  }
  // The rest is PlayerScriptsList (scripts are out of scope: skipped by size, but the chunk walk must be exact).
  let scriptsBytes = 0;
  const children = readChildren(cur, (child) => {
    if (child.name === 'PlayerScriptsList') scriptsBytes += child.size;
  });
  return { sides, teams, scriptsBytes, children };
}

/** `bytes` as stored, compressed or not. */
export async function parseRawMap(bytes: Uint8Array): Promise<RawMap> {
  const { data, compression } = await decompressEa(bytes);
  const { toc, top } = readTocAndChunks(data);
  const cursorFor = (c: RawChunk): ChunkCursor => new ChunkCursor(data, c.offset, c.offset + c.size, toc, `chunk '${c.name}' (v${c.version})`);

  const result: RawMap = {
    compression,
    chunks: top,
    heightMap: { version: 0, width: 0, height: 0, border: 0, boundaries: [], data: new Uint8Array(0) },
    blendTiles: {
      version: 0, tileNdx: new Int16Array(0), blendTileNdx: new Int16Array(0), extraBlendTileNdx: new Int16Array(0), cliffInfoNdx: new Int16Array(0),
      cliffState: new Uint8Array(0), numBitmapTiles: 0, numBlendedTiles: 1, textureClasses: [], edgeTextureClasses: [], numEdgeTiles: 0, blendedTiles: [], cliffInfo: [],
    },
    worldInfo: [],
    sides: [],
    teams: [],
    scriptsBytes: 0,
    objects: [],
    droppedObjects: 0,
    polygons: [],
    lighting: { version: 0, timeOfDay: 1, terrain: [0, 1, 2, 3].map(() => [emptyLight(), emptyLight(), emptyLight()]), objects: [0, 1, 2, 3].map(() => [emptyLight(), emptyLight(), emptyLight()]), shadowColor: null },
    waypointLinks: [],
    unknownChunks: [],
  };

  const byName = (name: string): RawChunk[] => top.filter((c) => c.name === name);
  // The height map first: the blend data is sized by it. Within a name the last chunk wins, as in EA.
  const heightChunk = byName('HeightMapData').at(-1);
  if (!heightChunk) throw new MapFormatError("missing 'HeightMapData' chunk", 0);
  const hp = parseHeightMap(cursorFor(heightChunk), heightChunk.version);
  result.heightMap = hp.map;
  const blendChunk = byName('BlendTileData').at(-1);
  if (!blendChunk) throw new MapFormatError("missing 'BlendTileData' chunk", 0);
  result.blendTiles = parseBlendTiles(cursorFor(blendChunk), blendChunk.version, hp);

  for (const c of top) {
    switch (c.name) {
      case 'HeightMapData':
      case 'BlendTileData':
        break;
      case 'WorldInfo': {
        const cur = cursorFor(c);
        result.worldInfo = cur.dict();
        cur.assertConsumed();
        break;
      }
      case 'SidesList': {
        const s = parseSides(cursorFor(c), c.version);
        result.sides = s.sides;
        result.teams = s.teams;
        result.scriptsBytes = s.scriptsBytes;
        c.children = s.children;
        break;
      }
      case 'ObjectsList': {
        const objects: RawMapObject[] = [];
        let dropped = 0;
        c.children = readChildren(cursorFor(c), (child, sub) => {
          if (child.name !== 'Object') return;
          const o = parseObject(sub, child.version);
          if (o) objects.push(o);
          else dropped++;
        });
        result.objects = objects;
        result.droppedObjects = dropped;
        break;
      }
      case 'PolygonTriggers':
        result.polygons = parsePolygons(cursorFor(c), c.version);
        break;
      case 'GlobalLighting':
        result.lighting = parseLighting(cursorFor(c), c.version);
        break;
      case 'WaypointsList': {
        const cur = cursorFor(c);
        const n = cur.i32();
        if (n < 0 || n * 8 > cur.remaining) cur.fail(`implausible waypoint link count ${n}`);
        const links: [number, number][] = [];
        for (let i = 0; i < n; i++) links.push([cur.i32(), cur.i32()]);
        cur.assertConsumed();
        result.waypointLinks = links;
        break;
      }
      default:
        result.unknownChunks.push(c.name);
    }
  }
  return result;
}
