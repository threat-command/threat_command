// What a red placement ghost explains in the world (solar.io, 2026-10-23: "Why can't I place the building here? It's not close to anything."): the objects the sim names as in the way get a red
// footprint outline, and the factory exit lanes that take part (the ghost's own, a neighbour's) are laid on the ground as translucent strips. The sim says which; this only draws.
import { Color3, Color4, MeshBuilder, StandardMaterial, TransformNode, type Mesh, type Scene } from '@babylonjs/core';
import type { PlacementHints } from '@threat-command/client/ui/placement';
import type { TemplateInfo } from '../sim/protocol';
import { ghostBox } from './ghostRules';

const RED = new Color3(0.95, 0.2, 0.15);
// a lane is green when clear and red when it is part of the problem: the ghost's own two colours, so no other colour appears during placement
const GREEN = new Color3(0.2, 0.95, 0.35);
const LANE_FREE = GREEN;
const LANE_HOT = RED;

interface Slot { mesh: Mesh; mat: StandardMaterial }

export class PlacementHints3d {
  private readonly root: TransformNode;
  private readonly boxes: Slot[] = [];
  private readonly lanes: Slot[] = [];

  constructor(private readonly scene: Scene, private readonly catalog: ReadonlyMap<string, TemplateInfo>, private readonly heightAt: (x: number, y: number) => number) {
    this.root = new TransformNode('placement-hints', scene);
  }

  private make(pool: Slot[], name: string, alpha: number, edges: boolean): Slot {
    const mat = new StandardMaterial(`${name}-mat`, this.scene);
    mat.disableLighting = true;
    mat.alpha = alpha;
    const mesh = MeshBuilder.CreateBox(name, { size: 1 }, this.scene);
    mesh.parent = this.root;
    mesh.material = mat;
    mesh.isPickable = false;
    if (edges) { mesh.enableEdgesRendering(); mesh.edgesWidth = 6; }
    pool.push({ mesh, mat });
    return pool[pool.length - 1] as Slot;
  }

  private place(slot: Slot, x: number, y: number, yawRad: number, width: number, depth: number, height: number, c: Color3): void {
    slot.mesh.setEnabled(true);
    slot.mesh.position.set(x, this.heightAt(x, y) + height / 2 + 1, -y);
    slot.mesh.rotation.y = yawRad;
    slot.mesh.scaling.set(width, height, depth);
    slot.mat.emissiveColor = c;
    slot.mat.diffuseColor = c;
    slot.mesh.edgesColor = new Color4(c.r, c.g, c.b, 1);
  }

  /** Draws `h`, or hides everything for null. */
  set(h: PlacementHints | null): void {
    const blockers = h?.blockers ?? [];
    const lanes = h?.lanes ?? [];
    while (this.boxes.length < blockers.length) this.make(this.boxes, 'placement-blocker', 0.4, true);
    while (this.lanes.length < lanes.length) this.make(this.lanes, 'placement-lane', 0.38, true);
    this.boxes.forEach((slot, i) => {
      const b = blockers[i];
      if (b === undefined) { slot.mesh.setEnabled(false); return; }
      const g = this.catalog.get(b.template)?.geometry ?? { shape: 'box' as const, majorRadius: 30, minorRadius: 30, height: 20 };
      const box = ghostBox(g);
      this.place(slot, b.x, b.y, b.yaw, box.width, box.depth, 3, RED);
    });
    this.lanes.forEach((slot, i) => {
      const l = lanes[i];
      if (l === undefined) { slot.mesh.setEnabled(false); return; }
      this.place(slot, l.lane.x, l.lane.y, l.lane.yaw, l.lane.halfLen * 2, l.lane.halfWid * 2, 1.5, l.hot ? LANE_HOT : LANE_FREE);
    });
  }

  /** How many red outlines and lane strips are on screen (QA). */
  get shown(): { blockers: number; lanes: number } {
    return { blockers: this.boxes.filter((s) => s.mesh.isEnabled()).length, lanes: this.lanes.filter((s) => s.mesh.isEnabled()).length };
  }

  dispose(): void {
    for (const s of [...this.boxes, ...this.lanes]) s.mat.dispose();
    this.root.dispose(false, true);
  }
}
