// The ground overlay (docs/plans/maps-2050.md 5.3 "layers and overlays"): a thin vertex-coloured copy of the terrain, a little above it, tinted per sample by `overlayColors`. It reuses
// the terrain's own patch builder, so it follows every hill, and an edit refreshes only the patches it touched.

import { Color3, Mesh, StandardMaterial, VertexBuffer, VertexData, type Scene, type TransformNode } from '@babylonjs/core';
import { buildTerrainPatch, PATCH_CELLS } from '../map/terrainMesh';
import type { TerrainGridSpec, TerrainPatchData } from '../map/terrainMesh';
import { DEFAULT_OVERLAY_PALETTE, overlayColors } from './overlayColors';
import type { OverlayInput, OverlayMode, OverlayPalette } from './overlayColors';

const LIFT = 0.8;

export class OverlayLayer {
  private meshes: Mesh[] = [];
  private patches: TerrainPatchData[] = [];
  private mat: StandardMaterial | null = null;
  private key = '';
  mode: OverlayMode = 'none';
  /** The colours the overlays tint with (the screens' theme); the next `show` uses them. */
  palette: OverlayPalette = DEFAULT_OVERLAY_PALETTE;

  constructor(private readonly scene: Scene, private readonly root: TransformNode) {}

  private material(): StandardMaterial {
    if (this.mat === null) {
      const m = new StandardMaterial('editor-overlay', this.scene);
      m.disableLighting = true;
      m.emissiveColor = Color3.White();
      m.backFaceCulling = false;
      m.zOffset = -2;
      m.zOffsetUnits = -2;
      this.mat = m;
    }
    return this.mat;
  }

  private lifted(p: TerrainPatchData): TerrainPatchData {
    for (let k = 2; k < p.positions.length; k += 3) p.positions[k] = (p.positions[k] as number) + LIFT;
    return p;
  }

  /** Draws the overlay for a mode, or hides it. `box` limits the refresh to the patches an edit touched (inclusive samples); without it everything is redrawn. */
  show(mode: OverlayMode, input: OverlayInput, box?: { x0: number; y0: number; x1: number; y1: number }): void {
    this.mode = mode;
    const colors = overlayColors(mode, input, this.palette);
    if (colors === null) { for (const m of this.meshes) m.setEnabled(false); return; }
    const spec: TerrainGridSpec = { samplesX: input.samplesX, samplesY: input.samplesY, border: input.border };
    const cx = input.samplesX - 1;
    const cy = input.samplesY - 1;
    const flips = new Uint8Array(cx * cy);
    const key = `${input.samplesX}x${input.samplesY}`;
    if (key !== this.key) { this.dispose(); this.key = key; }
    if (this.meshes.length === 0) {
      for (let y0 = 0; y0 < cy; y0 += PATCH_CELLS) {
        for (let x0 = 0; x0 < cx; x0 += PATCH_CELLS) {
          const p = this.lifted(buildTerrainPatch(spec, input.heights, flips, colors, x0, y0, Math.min(PATCH_CELLS, cx - x0), Math.min(PATCH_CELLS, cy - y0)));
          const mesh = new Mesh(`editor-overlay-${this.meshes.length}`, this.scene);
          const vd = new VertexData();
          vd.positions = p.positions;
          vd.colors = p.colors;
          vd.indices = p.indices;
          vd.applyToMesh(mesh, true);
          mesh.hasVertexAlpha = true;
          mesh.material = this.material();
          mesh.parent = this.root;
          mesh.isPickable = false;
          this.meshes.push(mesh);
          this.patches.push(p);
        }
      }
      return;
    }
    this.patches.forEach((old, n) => {
      if (box !== undefined && (old.cellX0 > box.x1 + 1 || old.cellX0 + old.cellsX < box.x0 - 1 || old.cellY0 > box.y1 + 1 || old.cellY0 + old.cellsY < box.y0 - 1)) return;
      const p = this.lifted(buildTerrainPatch(spec, input.heights, flips, colors, old.cellX0, old.cellY0, old.cellsX, old.cellsY));
      this.patches[n] = p;
      const mesh = this.meshes[n] as Mesh;
      mesh.setEnabled(true);
      mesh.updateVerticesData(VertexBuffer.PositionKind, p.positions);
      mesh.updateVerticesData(VertexBuffer.ColorKind, p.colors);
      mesh.refreshBoundingInfo();
    });
    if (box === undefined) for (const m of this.meshes) m.setEnabled(true);
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.meshes = [];
    this.patches = [];
    this.key = '';
  }
}
