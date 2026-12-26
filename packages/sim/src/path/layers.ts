// Bridge layers of the pathfinding grid (Milestone 3b; EA `PathfindLayer`, `Pathfinder::addBridge`, `changeBridgeState`).
//
// A bridge is a second sheet of cells over the ground, covering the bridge's bounding box plus one cell all round. A layer cell is
//  - clear when all four corners are on the deck, or when it is crossed by the end line one cell inside either end (the ramp);
//  - a connection (clear, and joined to the ground cell at the same place) when it is crossed by the entry line half a cell outside each end;
//  - a bridge piece (`PATH_CELL_BRIDGE_IMPASSABLE`) when it touches the deck or is crossed by a side line;
//  - impassable otherwise, and then it is not a cell at all (`PathGrid.cellOn` hides it).
// Where the deck is less than `LAYER_Z_CLOSE_ENOUGH` above the ground (the ramps) the ground cell under a non-connecting layer cell becomes a bridge piece, so
// nobody walks under the ramp. A destroyed bridge is all bridge pieces and its connections are cut; repairing it classifies the cells again.

import { PATH_CELL_BRIDGE_IMPASSABLE, PATH_CELL_CLEAR, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE } from '../contracts';
import { LAYER_Z_CLOSE_ENOUGH } from '../bridge/geometry';
import type { Bridge } from '../bridge/set';
import type { PathGrid, GridLayer } from './grid';
import { CELL_SIZE } from './grid';
import { persistClasses } from '../persist/registry';

export class PathLayers {
  private readonly grid: PathGrid;
  private readonly groundHeight: (x: number, y: number) => number;

  constructor(grid: PathGrid, groundHeight: (x: number, y: number) => number) {
    this.grid = grid;
    this.groundHeight = groundHeight;
  }

  /** Allocates the bridge's window (EA `PathfindLayer::allocateCells`) and classifies its cells. Returns false when the bridge is off the map. */
  add(bridge: Bridge): boolean {
    const g = this.grid;
    const b = bridge.geometry.bounds;
    const eps = CELL_SIZE / 100;
    // EA works in absolute cell numbers; ours count from the grid origin, a multiple of the cell size away
    let x0 = Math.floor((b.lo.x - eps - g.originX) / CELL_SIZE);
    let y0 = Math.floor((b.lo.y - eps - g.originY) / CELL_SIZE);
    let x1 = Math.ceil((b.hi.x + eps - g.originX) / CELL_SIZE);
    let y1 = Math.ceil((b.hi.y + eps - g.originY) / CELL_SIZE);
    x0--; y0--; x1++; y1++; // pad with one cell
    const win = g.addLayer(bridge.layer, x0, y0, x1, y1);
    if (win === null) return false;
    this.classify(bridge, win);
    return true;
  }

  /** `PathfindLayer::setDestroyed`: closes or reopens the layer. Returns whether the state changed. */
  setClosed(bridge: Bridge, closed: boolean): boolean {
    if (bridge.closed === closed) return false;
    bridge.closed = closed;
    const win = this.grid.layerWindow(bridge.layer);
    if (win !== undefined) this.classify(bridge, win);
    return true;
  }

  /** `PathfindLayer::classifyCells`. */
  classify(bridge: Bridge, win: GridLayer): void {
    const g = this.grid;
    for (let j = 0; j < win.h; j++) {
      for (let i = 0; i < win.w; i++) this.classifyCell(bridge, win, win.x0 + i, win.y0 + j);
    }
    if (!bridge.closed) this.markPinched(win);
    if (bridge.closed) {
      for (let k = 0; k < win.w * win.h; k++) {
        const idx = win.base + k;
        const link = g.connect[idx] as number;
        if (link !== -1) {
          g.connect[link] = -1; // disconnect the ground cell
          g.connect[idx] = -1;
        }
        g.type[idx] = PATH_CELL_BRIDGE_IMPASSABLE;
      }
    }
  }

  /**
   * Not in EA (docs/components/bridges.md, deviation 5): a clear deck cell that touches a bridge-impassable cell of the same layer is marked pinched, the way the ground's cliff ring is. It
   * costs more to path through and the smoother will not cut across it, so a route along a diagonal deck keeps to the middle instead of hugging the edge, where a unit that cuts a stair
   * corner lands on the impassable side cells and cannot steer back out (found on Final Crusade's diagonal arch bridge with a group of eight tanks).
   */
  private markPinched(win: GridLayer): void {
    const g = this.grid;
    for (let j = 0; j < win.h; j++) {
      for (let i = 0; i < win.w; i++) {
        const idx = win.base + j * win.w + i;
        if (g.type[idx] !== PATH_CELL_CLEAR || g.connect[idx] !== -1) continue;
        let near = false;
        for (let dj = -1; dj <= 1 && !near; dj++) {
          for (let di = -1; di <= 1; di++) {
            const ni = i + di;
            const nj = j + dj;
            if ((di === 0 && dj === 0) || ni < 0 || nj < 0 || ni >= win.w || nj >= win.h) continue;
            if (g.type[win.base + nj * win.w + ni] === PATH_CELL_BRIDGE_IMPASSABLE) {
              near = true;
              break;
            }
          }
        }
        if (near) g.pinched[idx] = 1;
      }
    }
  }

  /** `PathfindLayer::classifyLayerMapCell`. */
  private classifyCell(bridge: Bridge, win: GridLayer, cx: number, cy: number): void {
    const g = this.grid;
    const idx = win.base + (cy - win.y0) * win.w + (cx - win.x0);
    const x0 = g.originX + cx * CELL_SIZE;
    const y0 = g.originY + cy * CELL_SIZE;
    const x1 = x0 + CELL_SIZE;
    const y1 = y0 + CELL_SIZE;
    const geo = bridge.geometry;
    let count = 0;
    if (geo.isPointOnBridge(x0, y0)) count++;
    if (geo.isPointOnBridge(x0, y1)) count++;
    if (geo.isPointOnBridge(x1, y1)) count++;
    if (geo.isPointOnBridge(x1, y0)) count++;
    g.pinched[idx] = 0;
    g.obstacle[idx] = 0;
    // reset: a connection made by an earlier classification is undone before the new one
    const old = g.connect[idx] as number;
    if (old !== -1) {
      g.connect[old] = -1;
      g.connect[idx] = -1;
    }
    let type: number = PATH_CELL_IMPASSABLE;
    if (count === 4) {
      type = PATH_CELL_CLEAR;
    } else {
      if (count !== 0) type = PATH_CELL_BRIDGE_IMPASSABLE; // off the bridge
      const bounds = { lo: { x: x0, y: y0 }, hi: { x: x1, y: y1 } };
      if (geo.isCellOnSide(bounds)) {
        type = PATH_CELL_BRIDGE_IMPASSABLE;
      } else {
        if (geo.isCellOnEnd(bounds)) type = PATH_CELL_CLEAR;
        if (geo.isCellEntryPoint(bounds)) {
          type = PATH_CELL_CLEAR;
          const ground = g.index(cx, cy);
          g.connect[idx] = ground;
          g.connect[ground] = idx;
        }
      }
    }
    g.type[idx] = type;
    if (type !== PATH_CELL_IMPASSABLE && g.connect[idx] === -1) {
      // clearance: where the ground is less than a cell below the deck, the ground cell under the layer cell is a bridge piece
      const mx = x0 + CELL_SIZE / 2;
      const my = y0 + CELL_SIZE / 2;
      const ground = this.groundHeight(mx, my);
      const deck = geo.heightAt(mx, my);
      if (ground + LAYER_Z_CLOSE_ENOUGH > deck) {
        const gi = g.index(cx, cy);
        if (g.type[gi] !== PATH_CELL_OBSTACLE) g.type[gi] = PATH_CELL_BRIDGE_IMPASSABLE;
      }
    }
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(PathLayers);
