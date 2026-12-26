import { Color3, DynamicTexture, MeshBuilder, StandardMaterial, TransformNode, Mesh, Scene } from '@babylonjs/core';
import { keepPixels } from './dynamicPixels';

export const PLACEHOLDER_SIZE = 10;

/**
 * Missing or failed model: a magenta wireframe box (10 units) with a text label
 * (milestone-1.md section 5.8). Returns a TransformNode whose children are the box and label.
 */
export function createPlaceholder(scene: Scene, name: string, label: string): TransformNode {
  const root = new TransformNode(`placeholder:${name}`, scene);
  const box = MeshBuilder.CreateBox(`${root.name}:box`, { size: PLACEHOLDER_SIZE }, scene);
  const mat = new StandardMaterial(`${root.name}:mat`, scene);
  mat.wireframe = true;
  mat.emissiveColor = new Color3(1, 0, 1);
  mat.disableLighting = true;
  box.material = mat;
  box.position.y = PLACEHOLDER_SIZE / 2;
  box.parent = root;
  box.isPickable = false;
  box.metadata = { placeholder: true };

  const tex = new DynamicTexture(`${root.name}:tex`, { width: 512, height: 128 }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 512, 128);
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff5cff';
  ctx.fillText('MISSING MODEL', 256, 52);
  ctx.font = '26px system-ui, sans-serif';
  ctx.fillStyle = '#ffd0ff';
  ctx.fillText(label.length > 34 ? `${label.slice(0, 33)}...` : label, 256, 92);
  tex.update(); keepPixels(tex);
  const plane = MeshBuilder.CreatePlane(`${root.name}:label`, { width: PLACEHOLDER_SIZE, height: PLACEHOLDER_SIZE / 4 }, scene);
  const pm = new StandardMaterial(`${root.name}:labelMat`, scene);
  pm.diffuseTexture = tex;
  pm.emissiveTexture = tex;
  pm.useAlphaFromDiffuseTexture = true;
  pm.disableLighting = true;
  pm.backFaceCulling = false;
  plane.material = pm;
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  plane.position.y = PLACEHOLDER_SIZE + 1.5;
  plane.parent = root;
  plane.isPickable = false;
  plane.metadata = { placeholder: true };
  return root;
}
