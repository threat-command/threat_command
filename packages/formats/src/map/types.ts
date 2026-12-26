// Raw .map types (Milestone 3 plan section 5.1). EA names are allowed here: this is the raw reader.
export interface RawChunk { name: string; version: number; offset: number /* first payload byte */; size: number; children?: RawChunk[] }
export type RawDictValue = { type: 'bool'; value: boolean } | { type: 'int'; value: number } | { type: 'real'; value: number /* float32 as read */ }
  | { type: 'ascii'; value: string } | { type: 'unicode'; value: string };
export type RawDict = Array<[key: string, value: RawDictValue]>;                // file order kept
export interface RawLight { ambient: [number, number, number]; diffuse: [number, number, number]; lightPos: [number, number, number] }
export interface RawTextureClass { firstTile: number; numTiles: number; width: number; name: string }
export interface RawBlendTile { blendNdx: number; horiz: number; vert: number; rightDiagonal: number; leftDiagonal: number; inverted: number; longDiagonal: number; customBlendEdgeClass: number }
export interface RawCliffInfo { tileIndex: number; uv: [number, number, number, number, number, number, number, number]; flip: number; mutant: number }
export interface RawMapObject { x: number; y: number; z: number; angle: number; flags: number; name: string; dict: RawDict; chunkVersion: number }
export interface RawPolygon { name: string; layerName: string; id: number; isWater: boolean; isRiver: boolean; riverStart: number; points: [number, number, number][] }
export interface RawSide { dict: RawDict; buildList: Array<{ buildingName: string; templateName: string; x: number; y: number; angle: number; initiallyBuilt: boolean; numRebuilds: number }> }
export interface RawMap {
  compression: 'none' | 'refpack' | 'zlib';
  chunks: RawChunk[];                                   // full tree, for reporting
  heightMap: { version: number; width: number; height: number; border: number; boundaries: [number, number][]; data: Uint8Array };
  blendTiles: { version: number; tileNdx: Int16Array; blendTileNdx: Int16Array; extraBlendTileNdx: Int16Array; cliffInfoNdx: Int16Array;
    cliffState: Uint8Array /* rows of (width+7)>>3 bytes, normalised from v7 */; numBitmapTiles: number; numBlendedTiles: number;
    textureClasses: RawTextureClass[]; edgeTextureClasses: RawTextureClass[]; numEdgeTiles: number;
    blendedTiles: RawBlendTile[] /* index 0 unused (null descriptor) */; cliffInfo: RawCliffInfo[] /* index 0 = default */ };
  worldInfo: RawDict;
  sides: RawSide[]; teams: RawDict[]; scriptsBytes: number /* size of the skipped PlayerScriptsList */;
  objects: RawMapObject[];                              // file order, after EA's z-range drop
  droppedObjects: number;
  polygons: RawPolygon[];                               // after EA's < 2 point drop; v1 auto water area added
  lighting: { version: number; timeOfDay: number; terrain: RawLight[][] /* [4][3] */; objects: RawLight[][] /* [4][3] */; shadowColor: number | null };
  waypointLinks: Array<[number, number]>;               // WaypointsList
  unknownChunks: string[];                              // top-level chunk names with no parser (kept for the report)
}
export class MapFormatError extends Error {
  constructor(message: string, readonly offset: number) { super(message); this.name = 'MapFormatError'; }
}
