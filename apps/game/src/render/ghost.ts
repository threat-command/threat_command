// The placement ghost (plan 6.12 step 4): the structure's footprint as a tinted box, and its default-state model when art is
// available, following the pointer. Green or red is the colour the placement state machine says (the sim's answer).
import { AbstractMesh, Color3, Color4, MeshBuilder, StandardMaterial, TransformNode, type Material, type Mesh, type Scene } from '@babylonjs/core';
import type { GhostState } from '@threat-command/client/ui/placement';
import type { TemplateInfo } from '../sim/protocol';
import type { Pose } from '../sim/snapshotStore';
import { ghostBox } from './ghostRules';
import { SkinInstance } from './skin';
import type { SkinTemplate } from './skin';

const COLORS: Readonly<Record<GhostState, Color3>> = {
  ok: new Color3(0.2, 0.95, 0.35),
  blocked: new Color3(0.95, 0.2, 0.15),
};

const NEUTRAL_POSE: Pose = {
  id: -1, template: '', owner: 1, x: 0, y: 0, z: 0, yaw: 0, turretYaw: [0, 0], turretPitch: [0, 0], conditions: new Uint32Array(4), health: 1, veterancy: 'regular',
  dead: false, airborne: false, construction: -1, underpowered: false, contained: false, selectable: true, ghost: false, stealthOpacity: 0, aflame: false, garrison: 0, detected: false, masked: false, disguise: null, supply: 0, gatherMode: null, gatherProgress: 0,
};

export class PlacementGhost {
  private readonly root: TransformNode;
  private readonly box: Mesh;
  private readonly mat: StandardMaterial;
  private skin: SkinInstance | null = null;
  private tinted = 0;
  private state: GhostState = 'ok';

  constructor(private readonly scene: Scene, info: TemplateInfo | undefined, skin: SkinTemplate | undefined, private readonly heightAt: (x: number, y: number) => number) {
    const g = info?.geometry ?? { shape: 'box' as const, majorRadius: 30, minorRadius: 30, height: 20 };
    this.root = new TransformNode('placement-ghost', scene);
    this.mat = new StandardMaterial('placement-ghost-mat', scene);
    this.mat.disableLighting = true;
    this.mat.alpha = 0.32;
    const b = ghostBox(g);
    this.box = b.shape === 'box'
      ? MeshBuilder.CreateBox('placement-ghost-box', { width: b.width, depth: b.depth, height: b.height }, scene)
      : MeshBuilder.CreateCylinder('placement-ghost-box', { diameter: b.width, height: b.height }, scene);
    this.box.parent = this.root;
    this.box.position.y = b.height / 2 + 0.5;
    this.box.enableEdgesRendering();
    this.box.edgesWidth = 6;
    this.box.material = this.mat;
    this.box.isPickable = false;
    if (skin !== undefined) {
      this.skin = new SkinInstance(skin, 'placement-ghost');
      this.skin.root.parent = this.root;
      this.skin.setTeam('#3a76d8');
    }
    this.apply('ok');
    this.root.setEnabled(false);
  }

  private apply(state: GhostState): void {
    this.state = state;
    const c = COLORS[state];
    this.mat.emissiveColor = c;
    this.mat.diffuseColor = c;
    this.box.edgesColor = new Color4(c.r, c.g, c.b, 1);
    this.tinted = 0; // the model's materials are tinted again on the next update
  }

  /** Moves the ghost (sim point `pos`, `yawDeg`) and tints it by `state`; hides it with no position. */
  update(pos: { x: number; y: number } | null, yawDeg: number, state: GhostState, dt: number): void {
    if (pos === null) { this.root.setEnabled(false); return; }
    if (state !== this.state) this.apply(state);
    this.root.setEnabled(true);
    this.root.position.set(pos.x, this.heightAt(pos.x, pos.y), -pos.y);
    this.root.rotation.y = (yawDeg * Math.PI) / 180;
    if (this.skin !== null) {
      this.skin.update(NEUTRAL_POSE, dt);
      const meshes = this.skin.root.getChildMeshes(false);
      if (meshes.length !== this.tinted) {
        this.tinted = meshes.length;
        const c = COLORS[this.state];
        for (const m of meshes) this.tint(m, c);
      }
    }
  }

  private tint(m: AbstractMesh, c: Color3): void {
    const mat = m.material as (Material & { emissiveColor?: Color3; alpha: number }) | null;
    if (mat === null) return;
    mat.alpha = 0.55;
    if (mat.emissiveColor !== undefined) mat.emissiveColor = c.scale(0.55);
    m.isPickable = false;
  }

  dispose(): void {
    this.skin?.dispose();
    this.mat.dispose();
    this.root.dispose(false, true);
    void this.scene;
  }
}
