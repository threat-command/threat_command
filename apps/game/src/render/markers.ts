// Rally flags (plan 6.12 step 4): a small flag at each selected producer's rally point, joined to the producer by a line.
import { Color3, DynamicTexture, Mesh, MeshBuilder, StandardMaterial, TransformNode, Vector3, type LinesMesh, type Scene } from '@babylonjs/core';
import { markerPhase, RALLY_FLAG } from '@threat-command/client/render/overlayRules';
import { keepPixels } from '@threat-command/client/render/dynamicPixels';
import type { ClickMarkerKind } from '@threat-command/client/input/orders';

export interface RallyMarker { from: { x: number; y: number }; to: { x: number; y: number } }

export class RallyFlags {
  private readonly root: TransformNode;
  private readonly flags: { node: TransformNode; line: LinesMesh | null }[] = [];
  private readonly mat: StandardMaterial;

  constructor(private readonly scene: Scene, private readonly heightAt: () => (x: number, y: number) => number) {
    this.root = new TransformNode('rally-flags', scene);
    this.mat = new StandardMaterial('rally-flag-mat', scene);
    this.mat.disableLighting = true;
    this.mat.emissiveColor = new Color3(1, 0.85, 0.2);
    this.mat.backFaceCulling = false;
  }

  private make(): { node: TransformNode; line: LinesMesh | null } {
    const node = new TransformNode('rally-flag', this.scene);
    node.parent = this.root;
    const pole = MeshBuilder.CreateCylinder('rally-pole', { diameter: RALLY_FLAG.poleDiameter, height: RALLY_FLAG.poleHeight }, this.scene);
    pole.parent = node;
    pole.position.y = RALLY_FLAG.poleHeight / 2;
    pole.material = this.mat;
    pole.isPickable = false;
    const cloth = MeshBuilder.CreatePlane('rally-cloth', { width: RALLY_FLAG.clothWidth, height: RALLY_FLAG.clothHeight }, this.scene);
    cloth.parent = node;
    cloth.position.set(RALLY_FLAG.clothWidth / 2, RALLY_FLAG.poleHeight - RALLY_FLAG.clothHeight / 2, 0);
    cloth.material = this.mat;
    cloth.isPickable = false;
    cloth.billboardMode = Mesh.BILLBOARDMODE_Y;
    return { node, line: null };
  }

  /** Shows one flag per marker (extra flags are hidden). */
  set(markers: readonly RallyMarker[]): void {
    const heightAt = this.heightAt();
    while (this.flags.length < markers.length) this.flags.push(this.make());
    this.flags.forEach((f, i) => {
      const m = markers[i];
      f.line?.dispose();
      f.line = null;
      if (m === undefined) { f.node.setEnabled(false); return; }
      f.node.setEnabled(true);
      const z = heightAt(m.to.x, m.to.y);
      f.node.position.set(m.to.x, z, -m.to.y);
      f.line = MeshBuilder.CreateLines('rally-line', { points: [new Vector3(m.from.x, heightAt(m.from.x, m.from.y) + 2, -m.from.y), new Vector3(m.to.x, z + 2, -m.to.y)] }, this.scene);
      f.line.color = new Color3(1, 0.85, 0.2);
      f.line.isPickable = false;
      f.line.parent = this.root;
    });
  }

  /** Number of flags currently shown (QA hook). */
  get shown(): number { return this.flags.filter((f) => f.node.isEnabled()).length; }
}

const MARKER_LOOK: Record<ClickMarkerKind, { color: string; size: number }> = {
  move: { color: '#5cff6a', size: 34 },
  attackMove: { color: '#ffb23a', size: 38 },
  attack: { color: '#ff4a3a', size: 46 },
};

/**
 * Where an order was given (the original's `MoveHint`: a green marker on the ground at the destination, gone after 40 frames). A ring with four ticks for a move,
 * an orange one for an attack-move, a red flash on an attack's target. The original's marker is the W3D model `SCMoveHint`; this is drawn with a texture, so it
 * needs no model conversion. Markers lie on the terrain, never block a click, and are drawn over it (no depth test) so a hill cannot hide one.
 */
export class ClickMarkers {
  private readonly root: TransformNode;
  private readonly mats = new Map<ClickMarkerKind, StandardMaterial>();
  private readonly live: { kind: ClickMarkerKind; mesh: Mesh; born: number }[] = [];

  constructor(private readonly scene: Scene, private readonly heightAt: () => (x: number, y: number) => number) {
    this.root = new TransformNode('click-markers', scene);
  }

  private matFor(kind: ClickMarkerKind): StandardMaterial {
    let m = this.mats.get(kind);
    if (m) return m;
    const tex = new DynamicTexture(`click-marker-${kind}`, { width: 128, height: 128 }, this.scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 128, 128);
    ctx.strokeStyle = MARKER_LOOK[kind].color;
    ctx.fillStyle = MARKER_LOOK[kind].color;
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(64, 64, kind === 'attack' ? 40 : 46, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 6;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + (kind === 'move' ? 0 : Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(64 + Math.cos(a) * 24, 64 + Math.sin(a) * 24);
      ctx.lineTo(64 + Math.cos(a) * 62, 64 + Math.sin(a) * 62);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(64, 64, 6, 0, Math.PI * 2);
    ctx.fill();
    tex.hasAlpha = true;
    tex.update(); keepPixels(tex);
    m = new StandardMaterial(`click-marker-mat-${kind}`, this.scene);
    m.disableLighting = true;
    m.diffuseColor = Color3.Black();
    m.emissiveTexture = tex;
    m.opacityTexture = tex;
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    this.mats.set(kind, m);
    return m;
  }

  /** Drops a marker at a ground point at `nowMs`. */
  add(kind: ClickMarkerKind, x: number, y: number, nowMs: number): void {
    const base = this.matFor(kind);
    const size = MARKER_LOOK[kind].size;
    const mesh = MeshBuilder.CreatePlane(`click-marker-${kind}`, { size }, this.scene);
    mesh.parent = this.root;
    mesh.rotation.x = Math.PI / 2; // lies flat on the ground
    mesh.position.set(x, this.heightAt()(x, y) + 1.5, -y);
    mesh.material = base; // shared per kind: Material.clone() would clone the texture too, and a cloned DynamicTexture comes back blank and never ready
    mesh.isPickable = false;
    mesh.renderingGroupId = 1;
    this.live.push({ kind, mesh, born: nowMs });
  }

  /** Animates and retires markers. Call once a frame. */
  update(nowMs: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const m = this.live[i]!;
      const ph = markerPhase(m.kind, nowMs - m.born);
      if (ph === null) { m.mesh.dispose(); this.live.splice(i, 1); continue; }
      m.mesh.visibility = ph.alpha;
      m.mesh.scaling.setAll(ph.scale);
    }
  }

  /** Markers currently shown, with their kinds (QA hook). */
  get shown(): { kind: ClickMarkerKind; x: number; y: number }[] {
    return this.live.map((m) => ({ kind: m.kind, x: m.mesh.position.x, y: -m.mesh.position.z }));
  }
}

