// The Defensive mode's tells in the world (FI-5d; the rules are packages/client/src/render/modeLookRules.ts): procedural meshes on the object's own root, sized from its picture's box, and
// puffs out of the shared puff layer. Visual only. Arc coil: three lit rings round the Relay Pylon's upper mast that breathe and throw sparks (Argent light). Smog: a thick, low,
// sulphur-brown plume out of the Fusion Furnace's top, wide enough to read from across the map. Tow hitch: an A-frame drawbar in Fray paint with a steel hook at the Tinker's tail.
import { Color3, MeshBuilder, StandardMaterial, TransformNode, Vector3, type Mesh, type Scene } from '@babylonjs/core';
import { coilGlow, type ModeLookKind } from '@threat-command/client/render/modeLookRules';
import type { RigBounds } from './gatherRig';
import type { PuffLayer } from './puffs';

const ARGENT = Color3.FromHexString('#6fd3ec');
const FRAY = Color3.FromHexString('#a9d05e');
const STEEL = Color3.FromHexString('#4a4f55');

function mat(scene: Scene, name: string, color: Color3, lit: boolean): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = color;
  m.specularColor = new Color3(0.15, 0.15, 0.15);
  if (lit) { m.emissiveColor = color; m.disableLighting = true; }
  return m;
}

export class ModeLook {
  private readonly node: TransformNode;
  private readonly mats: StandardMaterial[] = [];
  private readonly rings: Mesh[] = [];
  private acc = 0;
  private readonly local = new Vector3();
  private readonly world = new Vector3();

  constructor(scene: Scene, private readonly parent: TransformNode, key: string, readonly kind: ModeLookKind, private readonly b: RigBounds) {
    this.node = new TransformNode(`modeLook${key}`, scene);
    this.node.parent = parent;
    const w = Math.max(2, Math.min(b.maxX - b.minX, b.maxZ - b.minZ));
    const h = Math.max(4, b.maxY - b.minY);
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    if (kind === 'arcCoil') {
      const m = mat(scene, `modeCoil${key}`, ARGENT, true);
      this.mats.push(m);
      const d = Math.max(3, Math.min(w * 0.55, h * 0.3));
      for (let i = 0; i < 3; i++) {
        const ring = MeshBuilder.CreateTorus(`modeCoil${key}_${i}`, { diameter: d * (1 - i * 0.14), thickness: Math.max(0.35, d * 0.07), tessellation: 28 }, scene);
        ring.material = m;
        ring.isPickable = false;
        ring.parent = this.node;
        ring.position.set(cx, b.minY + h * (0.62 + i * 0.1), cz);
        this.rings.push(ring);
      }
    } else if (kind === 'towHitch') {
      const paint = mat(scene, `modeHitch${key}`, FRAY, false);
      paint.emissiveColor = FRAY.scale(0.55); // a painted part that still reads in shadow and at the game's camera height
      const steel = mat(scene, `modeHook${key}`, STEEL, false);
      this.mats.push(paint, steel);
      // sized to read from the game's camera: the Tinker is a person-sized unit, so the hitch is about as long as the Tinker is tall
      const len = Math.max(5.5, (b.maxX - b.minX) * 0.6);
      const half = Math.max(1.6, (b.maxZ - b.minZ) * 0.4);
      const y = b.minY + h * 0.22;
      const bar = Math.max(0.36, len * 0.075);
      const tip = new Vector3(b.minX - len, y, cz);
      // two arms from the rear corners to the tip, a crossbar near the body, the hook and a pin under the tip
      for (const side of [-1, 1]) {
        const from = new Vector3(b.minX + 0.2, y, cz + side * half);
        const arm = MeshBuilder.CreateTube(`modeHitchArm${key}${side}`, { path: [from, tip], radius: bar, tessellation: 8, cap: 3 }, scene);
        arm.material = paint;
        arm.isPickable = false;
        arm.parent = this.node;
      }
      const cross = MeshBuilder.CreateTube(`modeHitchCross${key}`, { path: [new Vector3(b.minX - len * 0.3, y, cz - half * 0.7), new Vector3(b.minX - len * 0.3, y, cz + half * 0.7)], radius: bar * 0.8, tessellation: 8, cap: 3 }, scene);
      cross.material = paint;
      cross.isPickable = false;
      cross.parent = this.node;
      const eye = MeshBuilder.CreateTorus(`modeHitchEye${key}`, { diameter: bar * 5, thickness: bar * 1.1, tessellation: 18 }, scene);
      eye.material = steel;
      eye.isPickable = false;
      eye.parent = this.node;
      eye.position.copyFrom(tip).addInPlaceFromFloats(-bar * 2, 0, 0);
      const hook = MeshBuilder.CreateTorus(`modeHitchHook${key}`, { diameter: bar * 4.5, thickness: bar * 1.2, tessellation: 18, arc: 0.7 } as Parameters<typeof MeshBuilder.CreateTorus>[1], scene);
      hook.material = steel;
      hook.isPickable = false;
      hook.parent = this.node;
      hook.rotation.x = Math.PI / 2;
      hook.position.copyFrom(tip).addInPlaceFromFloats(-bar * 4.2, -bar * 2.6, 0);
    }
  }

  /** Per frame: the coil breathes and throws sparks; the furnace puts out smog. `t` seconds of page time. */
  update(t: number, dt: number, puffs: PuffLayer | null): void {
    if (this.kind === 'arcCoil') {
      const g = coilGlow(t);
      const m = this.mats[0];
      if (m !== undefined) m.emissiveColor = ARGENT.scale(g);
      for (let i = 0; i < this.rings.length; i++) (this.rings[i] as Mesh).rotation.y = t * (0.6 + i * 0.35) * (i % 2 === 0 ? 1 : -1);
      if (puffs === null) return;
      this.acc += dt * 3;
      while (this.acc >= 1) {
        this.acc -= 1;
        const ring = this.rings[Math.floor(Math.random() * this.rings.length)];
        if (ring === undefined) break;
        const a = Math.random() * Math.PI * 2;
        const r = (ring.getBoundingInfo().boundingBox.extendSize.x || 1);
        this.at(ring.position.x + Math.cos(a) * r, ring.position.y, ring.position.z + Math.sin(a) * r);
        for (let i = 0; i < 2; i++) puffs.emit('spark', this.world.x, this.world.y, this.world.z, { vx: (Math.random() - 0.5) * 18, vy: 4 + Math.random() * 10, vz: (Math.random() - 0.5) * 18, size: 1.4, life: 0.35, keep: 0.3 });
      }
    } else if (this.kind === 'smog' && puffs !== null) {
      const b = this.b;
      const w = Math.max(2, Math.min(b.maxX - b.minX, b.maxZ - b.minZ));
      this.acc += dt * 2.6;
      while (this.acc >= 1) {
        this.acc -= 1;
        this.at((b.minX + b.maxX) / 2 + (Math.random() - 0.5) * w * 0.4, b.maxY * 0.92, (b.minZ + b.maxZ) / 2 + (Math.random() - 0.5) * w * 0.4);
        puffs.emit('smog', this.world.x, this.world.y, this.world.z, { vy: 10 + Math.random() * 5, vx: 3 + Math.random() * 2, vz: -1.5, size: Math.max(8, w * 0.35) });
      }
    }
  }

  private at(x: number, y: number, z: number): void {
    this.local.set(x, y, z);
    this.parent.computeWorldMatrix(true);
    Vector3.TransformCoordinatesToRef(this.local, this.parent.getWorldMatrix(), this.world);
  }

  dispose(): void {
    this.node.dispose(false, false);
    for (const m of this.mats) m.dispose();
  }
}
