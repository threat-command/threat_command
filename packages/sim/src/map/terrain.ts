// Ground queries over a `MapSource` (plan section 8; EA `BaseHeightMapRenderObjClass::getHeightMapHeight` and
// `TerrainLogic::isUnderwater`).
//
// Height: bilinear over two triangles per cell, the diagonal running from sample (i, j) to (i + 1, j + 1):
//   3-----2        fy > fx : upper triangle  h = p3 + (1 - fy)(p0 - p3) + fx (p2 - p3)
//   |    /|        else    : lower triangle  h = p1 + fy (p2 - p1) + (1 - fx)(p0 - p1)
//   |  /  |
//   0-----1
// Outside the sample grid the query clamps to the nearest edge cell (EA returns a clip height there).

import type { MapSource, Terrain, Vec2, Vec3 } from '../contracts';
import { BRIDGE_FLOAT_AMOUNT, BridgeSet } from '../bridge/set';
import { MAP_CELL, mapCells } from './mapSource';

export interface TerrainQueries extends Terrain {
  /** Water surface height at a point, or null when the point is not under a water area that covers the ground. */
  waterHeightAt(x: number, y: number): number | null;
  /** Milestone 3b: the bridges of this world; absent on a terrain stub with none. */
  readonly bridges?: BridgeSet;
}

/** What `createTerrain` builds: the queries with the bridge set and the layer-aware heights always present. */
export interface WorldTerrain extends TerrainQueries {
  readonly bridges: BridgeSet;
  layerHeightAt(x: number, y: number, layer: number, clip?: boolean): number;
  layerForDestination(x: number, y: number, z: number): number;
  highestLayerForDestination(x: number, y: number, z: number, onlyHealthyBridges?: boolean): number;
}

function pointInPolygon(poly: readonly Vec2[], px: number, py: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Vec2;
    const b = poly[j] as Vec2;
    if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function createTerrain(map: MapSource): WorldTerrain {
  const { cols, rows } = mapCells(map);
  const ox = map.fullExtent.lo.x;
  const oy = map.fullExtent.lo.y;

  interface Cell { i: number; j: number; fx: number; fy: number }
  function locate(x: number, y: number): Cell {
    let u = (x - ox) / MAP_CELL;
    let v = (y - oy) / MAP_CELL;
    if (u < 0) u = 0;
    if (v < 0) v = 0;
    if (u > cols) u = cols;
    if (v > rows) v = rows;
    let i = Math.floor(u);
    let j = Math.floor(v);
    if (i > cols - 1) i = cols - 1;
    if (j > rows - 1) j = rows - 1;
    return { i, j, fx: u - i, fy: v - j };
  }

  function heightAt(x: number, y: number): number {
    const { i, j, fx, fy } = locate(x, y);
    const p0 = map.height(i, j);
    const p2 = map.height(i + 1, j + 1);
    if (fy > fx) {
      const p3 = map.height(i, j + 1);
      return p3 + (1 - fy) * (p0 - p3) + fx * (p2 - p3);
    }
    const p1 = map.height(i + 1, j);
    return p1 + fy * (p2 - p1) + (1 - fx) * (p0 - p1);
  }

  function normalAt(x: number, y: number): Vec3 {
    const { i, j, fx, fy } = locate(x, y);
    const p0 = map.height(i, j);
    const p2 = map.height(i + 1, j + 1);
    let dzdx: number;
    let dzdy: number;
    if (fy > fx) {
      const p3 = map.height(i, j + 1);
      dzdx = (p2 - p3) / MAP_CELL;
      dzdy = (p3 - p0) / MAP_CELL;
    } else {
      const p1 = map.height(i + 1, j);
      dzdx = (p1 - p0) / MAP_CELL;
      dzdy = (p2 - p1) / MAP_CELL;
    }
    const len = Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
    return { x: -dzdx / len, y: -dzdy / len, z: 1 / len };
  }

  // Each water area's bounding box: a point outside it is outside the polygon, so the polygon test is skipped (the same answers; the grid classification asks
  // four corners of every pathfinding cell, which on a city map with many water areas was most of the time a world takes to build)
  const waterBoxes = map.water.map((area) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const v of area.polygon) { if (v.x < x0) x0 = v.x; if (v.x > x1) x1 = v.x; if (v.y < y0) y0 = v.y; if (v.y > y1) y1 = v.y; }
    return { x0, y0, x1, y1 };
  });

  /** EA rounds the query point to whole units before the polygon test (`floor(x + 0.5)`). */
  function waterHeightAt(x: number, y: number): number | null {
    const px = Math.floor(x + 0.5);
    const py = Math.floor(y + 0.5);
    let best: number | null = null;
    for (let w = 0; w < map.water.length; w++) {
      const area = map.water[w] as (typeof map.water)[number];
      if (best !== null && area.height <= best) continue;
      const box = waterBoxes[w] as (typeof waterBoxes)[number];
      if (px < box.x0 || px > box.x1 || py < box.y0 || py > box.y1) continue;
      if (pointInPolygon(area.polygon, px, py)) best = area.height;
    }
    if (best === null) return null;
    return heightAt(x, y) < best ? best : null;
  }

  // Milestone 3b: the map's own bridges (EA `W3DBridgeBuffer::loadBridges`: the end points sit `BRIDGE_FLOAT_AMOUNT` above the terrain)
  const bridges = new BridgeSet();
  for (const b of map.bridges ?? []) {
    const from = { x: b.from.x, y: b.from.y, z: heightAt(b.from.x, b.from.y) + BRIDGE_FLOAT_AMOUNT };
    const to = { x: b.to.x, y: b.to.y, z: heightAt(b.to.x, b.to.y) + BRIDGE_FLOAT_AMOUNT };
    bridges.addPlaced(b.template, from, to, b.minY, b.maxY, b.scale);
  }

  return {
    heightAt,
    normalAt,
    isUnderWater: (x, y) => waterHeightAt(x, y) !== null,
    waterHeightAt,
    bridges,
    layerHeightAt: (x, y, layer, clip = true) => bridges.layerHeight(x, y, layer, heightAt(x, y), clip),
    layerForDestination: (x, y, z) => (bridges.size === 0 ? 0 : bridges.layerForDestination(x, y, z, heightAt(x, y))),
    highestLayerForDestination: (x, y, z, onlyHealthy = false) => (bridges.size === 0 ? 0 : bridges.highestLayerForDestination(x, y, z, heightAt(x, y), onlyHealthy)),
  };
}

/** Slope limit of the derived cliff rule: a cell is a cliff when its corner heights differ by more than this. */
export const CLIFF_SLOPE_LIMIT = 9.8;

/**
 * Whether the cell with top-left sample (i, j) is a cliff: the stored bit when the map has one, else
 * max - min of the four corner heights > 9.8 (EA `WorldHeightMap::setCellCliffFlagFromHeights`).
 */
export function isCliffCell(map: MapSource, i: number, j: number): boolean {
  const stored = map.cliff(i, j);
  if (stored !== null) return stored;
  const h1 = map.height(i, j);
  const h2 = map.height(i + 1, j);
  const h3 = map.height(i, j + 1);
  const h4 = map.height(i + 1, j + 1);
  const lo = Math.min(h1, h2, h3, h4);
  const hi = Math.max(h1, h2, h3, h4);
  return hi - lo > CLIFF_SLOPE_LIMIT;
}
