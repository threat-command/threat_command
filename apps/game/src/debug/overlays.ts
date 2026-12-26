// Debug overlays (plan 11.1 `overlays.ts`): paths, weapon ranges and the pathfinding grid, from the sim's debug
// channels. Rebuilt when a new debug frame arrives; off by default.
import { Color3, Color4, DynamicTexture, MeshBuilder, StandardMaterial, Vector3, type LinesMesh, type Mesh, type Scene } from '@babylonjs/core';
import { PATH_CELL_BRIDGE_IMPASSABLE, PATH_CELL_CLIFF, PATH_CELL_IMPASSABLE, PATH_CELL_OBSTACLE, PATH_CELL_PINCHED, PATH_CELL_RUBBLE, PATH_CELL_TYPE_MASK, PATH_CELL_WATER } from '@threat-command/sim';
import type { DebugFrame, DebugGridMsg } from '../sim/protocol';
import { keepPixels } from '@threat-command/client/render/dynamicPixels';

/** RGBA of a pathfinding cell byte (clear is transparent). Pure, so a test can pin the legend. */
export function cellColor(cell: number): [number, number, number, number] {
  const type = cell & PATH_CELL_TYPE_MASK;
  if (type === PATH_CELL_WATER) return [40, 110, 220, 120];
  if (type === PATH_CELL_CLIFF) return [220, 50, 40, 150];
  if (type === PATH_CELL_OBSTACLE) return [240, 150, 30, 150];
  if (type === PATH_CELL_IMPASSABLE) return [0, 0, 0, 170];
  if (type === PATH_CELL_RUBBLE) return [150, 120, 80, 130];
  if (type === PATH_CELL_BRIDGE_IMPASSABLE) return [170, 70, 210, 150]; // Milestone 3b: the side cells of a bridge deck and the ground under a ramp
  if (cell & PATH_CELL_PINCHED) return [240, 220, 60, 90];
  return [0, 0, 0, 0];
}

/** How far above the ground a range circle is drawn, so the line is not buried in the terrain's own surface. */
export const RANGE_CIRCLE_LIFT = 1.5;
/** Segments of a range circle: enough that the circle follows hills, not just a coarse polygon laid on them. */
export const RANGE_CIRCLE_SEGMENTS = 96;

/**
 * The points of a weapon-range circle in scene space (x, up, z; sim y is -z), draped over the terrain: each point is lifted `RANGE_CIRCLE_LIFT` above the ground under it.
 * `heightAt` takes SIM coordinates (x, y) like the map's `heightAt`. A circle at a constant height (the old 1.5) ran under every hill, and under the whole map when the ground is far above 0.
 */
export function rangeCirclePoints(cx: number, cz: number, range: number, heightAt: (x: number, y: number) => number, segments = RANGE_CIRCLE_SEGMENTS): Vector3[] {
  const pts: Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const x = cx + Math.cos(a) * range;
    const z = cz + Math.sin(a) * range;
    pts.push(new Vector3(x, heightAt(x, -z) + RANGE_CIRCLE_LIFT, z));
  }
  return pts;
}

export class Overlays {
  private paths: LinesMesh | null = null;
  private ranges: LinesMesh | null = null;
  private grid: Mesh | null = null;
  private pathTick = -1;
  private gridKey = '';

  constructor(private readonly scene: Scene) {}

  clearAll(): void {
    this.paths?.dispose(); this.paths = null;
    this.ranges?.dispose(); this.ranges = null;
    this.grid?.dispose(); this.grid = null;
    this.pathTick = -1; this.gridKey = '';
  }

  showFrame(frame: DebugFrame | null, wantPaths: boolean, wantRanges: boolean, position: (id: number) => { x: number; y: number; z: number } | null, heightAt: (x: number, y: number) => number = () => 0): void {
    if (!frame || (!wantPaths && !wantRanges)) { this.paths?.dispose(); this.paths = null; this.ranges?.dispose(); this.ranges = null; this.pathTick = -1; return; }
    if (frame.tick === this.pathTick) return;
    this.pathTick = frame.tick;
    this.paths?.dispose(); this.paths = null;
    this.ranges?.dispose(); this.ranges = null;
    if (wantPaths && frame.paths.length > 0) {
      const lines: Vector3[][] = frame.paths.map((p) => {
        const pts: Vector3[] = [];
        for (let i = 0; i + 2 < p.nodes.length; i += 3) pts.push(new Vector3(p.nodes[i] as number, (p.nodes[i + 2] as number) + 2, -(p.nodes[i + 1] as number)));
        return pts;
      }).filter((l) => l.length >= 2);
      if (lines.length > 0) {
        this.paths = MeshBuilder.CreateLineSystem('paths', { lines }, this.scene);
        this.paths.color = new Color3(0.2, 0.9, 1);
        this.paths.isPickable = false;
      }
    }
    if (wantRanges && frame.ranges.length > 0) {
      const lines: Vector3[][] = [];
      const colors: Color4[][] = [];
      for (const r of frame.ranges) {
        const c = position(r.id);
        if (!c) continue;
        const pts = rangeCirclePoints(c.x, c.z, r.range, heightAt);
        lines.push(pts);
        const col = r.slot === 'primary' ? new Color4(1, 0.8, 0.2, 1) : new Color4(1, 0.4, 0.2, 1);
        colors.push(pts.map(() => col));
      }
      if (lines.length > 0) {
        this.ranges = MeshBuilder.CreateLineSystem('ranges', { lines, colors }, this.scene);
        this.ranges.isPickable = false;
      }
    }
  }

  showGrid(grid: DebugGridMsg | null, visible: boolean): void {
    if (!grid || !visible) { this.grid?.dispose(); this.grid = null; this.gridKey = ''; return; }
    const key = `${grid.cols}x${grid.rows}`;
    if (this.grid && this.gridKey === key) return;
    this.grid?.dispose();
    const tex = new DynamicTexture('gridTex', { width: grid.cols, height: grid.rows }, this.scene, false);
    const ctx = tex.getContext() as CanvasRenderingContext2D;
    const img = ctx.createImageData(grid.cols, grid.rows);
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const [R, G, B, A] = cellColor(grid.cells[r * grid.cols + c] ?? 0);
        // texture row 0 is the top of the plane, which is the highest sim y
        const o = ((grid.rows - 1 - r) * grid.cols + c) * 4;
        img.data[o] = R; img.data[o + 1] = G; img.data[o + 2] = B; img.data[o + 3] = A;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.hasAlpha = true;
    tex.update(false); keepPixels(tex, false);
    tex.updateSamplingMode(1); // nearest: cells stay crisp
    const w = grid.cols * grid.cellSize;
    const h = grid.rows * grid.cellSize;
    const plane = MeshBuilder.CreateGround('gridOverlay', { width: w, height: h }, this.scene);
    plane.position.set(grid.origin.x + w / 2, 0.6, -(grid.origin.y + h / 2));
    const m = new StandardMaterial('gridOverlayMat', this.scene);
    m.diffuseTexture = tex;
    m.useAlphaFromDiffuseTexture = true;
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.backFaceCulling = false;
    plane.material = m;
    plane.isPickable = false;
    this.grid = plane;
    this.gridKey = key;
  }
}
