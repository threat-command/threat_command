// The placeholder terrain used until WP-C's TerrainView is wired in: one lit mesh over the height grid in EA coordinates, shaded by height.
// It implements the same seam (`TerrainLayer`) as the real view, so integration swaps the factory and nothing else.
import { Color3, Mesh, StandardMaterial, VertexData, type Scene, type TransformNode } from '@babylonjs/core';
import { MAP_HEIGHT_SCALE, MAP_XY_FACTOR, type HeightGrid } from './placement';

export interface TerrainLayerSnapshot { kind: string; patches: number; textureSlots: number; missingSlots: number; waterAreasDrawn: number; [extra: string]: unknown }
/** `minimap` (Milestone 6): the picture the game's minimap draws, baked from the same decoded data; absent for the placeholder. */
export interface TerrainLayer {
  snapshot(): TerrainLayerSnapshot;
  dispose(): void;
  minimap?: import('./minimapBake').MinimapImage;
  /** Pins the water's animation clock (seconds) for repeatable pictures; null returns to the real clock. Absent where there is no water view. */
  setWaterTime?(seconds: number | null): void;
  /** The terrain type id (`u2050.terrain.Grass`) a sim point's cell is mostly painted with, or null off the map; what the ground decor of the 2050 environment look proof is placed by. Absent for the placeholder. */
  typeAt?(x: number, y: number): string | null;
}

export function buildPlaceholderTerrain(scene: Scene, parent: TransformNode, grid: HeightGrid): TerrainLayer {
  const { samplesX: nx, samplesY: ny, border, heights } = grid;
  const positions = new Float32Array(nx * ny * 3);
  const normals = new Float32Array(nx * ny * 3);
  const colors = new Float32Array(nx * ny * 4);
  let min = 255, max = 0;
  for (const h of heights) { if (h < min) min = h; if (h > max) max = h; }
  const at = (i: number, j: number): number => heights[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))] as number;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const h = heights[k] as number;
      positions[k * 3] = (i - border) * MAP_XY_FACTOR;
      positions[k * 3 + 1] = (j - border) * MAP_XY_FACTOR;
      positions[k * 3 + 2] = h * MAP_HEIGHT_SCALE;
      // normal from central differences, like EA's terrain (z up)
      const dx = (at(i + 1, j) - at(i - 1, j)) * MAP_HEIGHT_SCALE;
      const dy = (at(i, j + 1) - at(i, j - 1)) * MAP_HEIGHT_SCALE;
      const len = Math.hypot(dx, dy, 2 * MAP_XY_FACTOR);
      normals[k * 3] = -dx / len; normals[k * 3 + 1] = -dy / len; normals[k * 3 + 2] = (2 * MAP_XY_FACTOR) / len;
      const t = max > min ? (h - min) / (max - min) : 0.5;
      const inside = i >= border && j >= border && i <= nx - 1 - border && j <= ny - 1 - border;
      const shade = inside ? 1 : 0.55; // the border ring outside the playable area is darker
      colors[k * 4] = (0.28 + 0.4 * t) * shade; colors[k * 4 + 1] = (0.42 + 0.25 * t) * shade; colors[k * 4 + 2] = (0.22 + 0.2 * t) * shade; colors[k * 4 + 3] = 1;
    }
  }
  const indices = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let o = 0;
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx + 1, d = a + nx;
      indices.set([a, b, c, a, c, d], o);
      o += 6;
    }
  }
  const vd = new VertexData();
  vd.positions = positions; vd.normals = normals; vd.colors = colors; vd.indices = indices;
  const mesh = new Mesh('placeholder-terrain', scene);
  vd.applyToMesh(mesh);
  const mat = new StandardMaterial('placeholder-terrain-mat', scene);
  mat.backFaceCulling = false;
  mat.specularColor = new Color3(0, 0, 0);
  mesh.material = mat;
  mesh.parent = parent;
  mesh.isPickable = false;
  return {
    snapshot: () => ({ kind: 'placeholder', patches: 1, textureSlots: 0, missingSlots: 0, waterAreasDrawn: 0, vertices: nx * ny }),
    dispose: () => { mesh.dispose(false, false); mat.dispose(); },
  };
}
