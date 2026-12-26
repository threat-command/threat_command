// The engine's own pictures of a supply load (docs/components/supply-visuals.md), for art that has none: a winch with a claw and a slung bundle of crates under a flying gatherer, and a stack of
// crates on the bed of a ground one. Procedural meshes, engine-generic: nothing here names a game, a unit or a model. The motion is `gatherMath` over the sim's dock timings (the snapshot's
// gather byte); a unit whose own art states `DOCKING` / `CARRYING` (Zero Hour's Chinook and trucks) draws its own and does not get these.
import { writeVector } from './still';
import { Color3, DynamicTexture, MeshBuilder, StandardMaterial, TransformNode, Vector3, type Mesh, type Scene } from '@babylonjs/core';
import { BUNDLE_PER_LAYER, bundleSlots, crateSlots, pileSlots, rigPose } from '@threat-command/client/render/gatherMath';
import { keepPixels } from '@threat-command/client/render/dynamicPixels';
import type { Pose } from '../sim/snapshotStore';
import { CrateBatch } from './crateBatch';

/** The box a unit's picture occupies, in the unit's own frame (x forward, y up, z to its right-hand side as the scene sees it). */
export interface RigBounds { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }

const mats = new WeakMap<Scene, { crate: StandardMaterial; steel: StandardMaterial; claw: StandardMaterial }>();

function materials(scene: Scene): { crate: StandardMaterial; steel: StandardMaterial; claw: StandardMaterial } {
  let m = mats.get(scene);
  if (m !== undefined) return m;
  // a shipping crate: planks with a cross brace, drawn once on a small canvas
  const tex = new DynamicTexture('gatherCrateTex', { width: 64, height: 64 }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = '#8f7a4c';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#7a6639';
  for (let y = 0; y < 64; y += 16) ctx.fillRect(0, y, 64, 2);
  ctx.strokeStyle = '#4a3f25';
  ctx.lineWidth = 5;
  ctx.strokeRect(2.5, 2.5, 59, 59);
  ctx.beginPath();
  ctx.moveTo(4, 4); ctx.lineTo(60, 60); ctx.moveTo(60, 4); ctx.lineTo(4, 60);
  ctx.stroke();
  tex.update(); keepPixels(tex);
  const crate = new StandardMaterial('gatherCrate', scene);
  crate.diffuseTexture = tex;
  crate.specularColor = Color3.Black();
  crate.emissiveColor = new Color3(0.32, 0.27, 0.16);
  const steel = new StandardMaterial('gatherSteel', scene);
  steel.diffuseColor = new Color3(0.16, 0.17, 0.2);
  steel.emissiveColor = new Color3(0.07, 0.07, 0.08);
  steel.specularColor = new Color3(0.2, 0.2, 0.2);
  const claw = new StandardMaterial('gatherClaw', scene);
  claw.diffuseColor = new Color3(0.85, 0.62, 0.12);
  claw.emissiveColor = new Color3(0.12, 0.08, 0.01);
  claw.specularColor = new Color3(0.2, 0.2, 0.2);
  m = { crate, steel, claw };
  mats.set(scene, m);
  return m;
}

function makeCrate(scene: Scene, name: string, size: number, parent: TransformNode | null): Mesh {
  const c = MeshBuilder.CreateBox(name, { size }, scene);
  c.material = materials(scene).crate;
  c.isPickable = false;
  if (parent !== null) c.parent = parent;
  CrateBatch.of(scene, c.material).add(c, size);
  return c;
}

/** Crates stacked on a truck's bed or a worker's back. The slots fill in a fixed order (`crateSlots`), so a bigger load only adds. */
export class BedCrates {
  private readonly node: TransformNode;
  private readonly crates: Mesh[] = [];
  private shown = -1;

  constructor(
    private readonly scene: Scene, parent: TransformNode, key: string, readonly size: number, private readonly capacity: number,
    private readonly layout: typeof crateSlots = crateSlots,
  ) {
    this.node = new TransformNode(`${key}Bed`, scene);
    this.node.parent = parent;
  }

  /** Places the stack at `base` (the middle of its footprint, on the bed) and shows `level` crates. */
  update(level: number, base: { x: number; y: number; z: number }): void {
    writeVector(this.node.position, base.x, base.y, base.z);
    const count = Math.min(Math.max(0, Math.trunc(level)), this.capacity);
    if (count === this.shown) return;
    this.shown = count;
    const slots = this.layout(count, this.size);
    while (this.crates.length < count) this.crates.push(makeCrate(this.scene, `${this.node.name}${this.crates.length}`, this.size, this.node));
    this.crates.forEach((c, i) => {
      const s = slots[i];
      c.setEnabled(s !== undefined);
      if (s !== undefined) writeVector(c.position, s.x, s.y, s.z);
    });
  }

  /** Crates enabled now (tests and QA). */
  visibleCount(): number { return this.crates.filter((c) => c.isEnabled()).length; }

  dispose(): void { this.node.dispose(false, false); }
}

/** A pile of crates beside a supply source whose art has no numbered boxes of its own: it shrinks as the stock is drained. */
export class StockPile extends BedCrates {
  constructor(scene: Scene, parent: TransformNode, key: string, size: number, readonly slots: number) {
    super(scene, parent, key, size, slots, pileSlots);
  }
}

/**
 * The winch of a flying gatherer. One line with a claw to take a crate from the pile (gather), and a sling carrying the bundle of what it has gathered (set down and released at a supply center).
 * Drawn under the unit's root: the line hangs from the belly, so it banks and turns with the aircraft.
 */
export class FlierRig {
  private readonly root: TransformNode;
  private readonly winchA: TransformNode;
  private readonly cableA: Mesh;
  private readonly clawNode: TransformNode;
  private readonly prongs: TransformNode[] = [];
  private readonly held: Mesh;
  private readonly winchB: TransformNode;
  private readonly cableB: Mesh;
  private readonly hook: Mesh;
  private readonly bundle: TransformNode;
  private readonly crates: Mesh[] = [];
  private grounded = false;
  private shownCrates = -1;
  /** Art that hangs its own load (a node under the hull: the Ferry's crates): the rig lowers and raises that node on the sling instead of drawing a bundle. */
  private art: { node: TransformNode; pos: Vector3; scale: Vector3 } | null = null;
  /** How far the art's load hangs below the sling's top (its own height): a lowered load stands on the ground, not in it. */
  private artDrop = 0;
  /** How far the art's load is lowered now, in the rig's units (QA and tests). */
  private artDown = 0;
  private readonly tmpA = new Vector3();
  private readonly tmpB = new Vector3();
  /** The pieces' sizes: a crate's edge and the line's thickness. */
  readonly crate: number;
  private readonly slingBase: number;

  constructor(private readonly scene: Scene, parent: TransformNode, key: string, crate: number, private readonly capacity: number) {
    const m = materials(scene);
    this.crate = crate;
    this.slingBase = crate * 0.3;
    const thin = Math.max(0.35, crate * 0.09);
    this.root = new TransformNode(`${key}Rig`, scene);
    this.root.parent = parent;
    const cyl = (name: string): Mesh => {
      const c = MeshBuilder.CreateCylinder(name, { height: 1, diameter: thin, tessellation: 6 }, scene);
      c.material = m.steel;
      c.isPickable = false;
      return c;
    };
    this.winchA = new TransformNode(`${key}WinchA`, scene);
    this.winchA.parent = this.root;
    this.cableA = cyl(`${key}CableA`);
    this.cableA.parent = this.winchA;
    this.clawNode = new TransformNode(`${key}Claw`, scene);
    this.clawNode.parent = this.winchA;
    const hub = MeshBuilder.CreateBox(`${key}Hub`, { width: crate * 0.34, height: crate * 0.22, depth: crate * 0.34 }, scene);
    hub.material = m.claw;
    hub.isPickable = false;
    hub.parent = this.clawNode;
    for (let k = 0; k < 4; k++) {
      const pivot = new TransformNode(`${key}Prong${k}`, scene);
      pivot.parent = this.clawNode;
      pivot.rotation.y = -(k * Math.PI) / 2;
      pivot.position.set(Math.cos((k * Math.PI) / 2) * crate * 0.15, -crate * 0.1, Math.sin((k * Math.PI) / 2) * crate * 0.15);
      const prong = MeshBuilder.CreateBox(`${key}ProngBox${k}`, { width: crate * 0.1, height: crate * 0.7, depth: crate * 0.14 }, scene);
      prong.material = m.claw;
      prong.isPickable = false;
      prong.parent = pivot;
      prong.position.y = -crate * 0.35;
      this.prongs.push(pivot);
    }
    this.held = makeCrate(scene, `${key}HeldCrate`, crate, this.root);
    this.held.setEnabled(false);
    this.winchB = new TransformNode(`${key}WinchB`, scene);
    this.winchB.parent = this.root;
    this.cableB = cyl(`${key}CableB`);
    this.cableB.parent = this.winchB;
    this.hook = MeshBuilder.CreateBox(`${key}Hook`, { width: crate * 0.3, height: crate * 0.16, depth: crate * 0.3 }, scene);
    this.hook.material = m.claw;
    this.hook.isPickable = false;
    this.hook.parent = this.winchB;
    this.bundle = new TransformNode(`${key}Bundle`, scene);
    this.bundle.parent = this.winchB;
  }

  /** Height of the crates in the bundle (layers of `BUNDLE_PER_LAYER`). */
  private bundleHeight(count: number): number {
    return Math.ceil(Math.max(0, count) / BUNDLE_PER_LAYER) * this.crate * 1.02;
  }

  /**
   * Hands the load to the art: `node` (a part of the unit's own model, shown by the art's own `carrying` state) lowers on the sling in a delivery and rises again, and is
   * shrunk away as the load is taken, in place of the bundle of crates this rig would draw. Null gives the load back to the rig. The node's rest place and size are kept.
   */
  useArt(node: TransformNode | null, height = 0): void {
    this.artDrop = Math.max(0, height);
    if (this.art?.node === node) return;
    if (this.art !== null) { this.art.node.position.copyFrom(this.art.pos); this.art.node.scaling.copyFrom(this.art.scale); }
    this.art = node === null ? null : { node, pos: node.position.clone(), scale: node.scaling.clone() };
    this.bundle.setEnabled(node === null);
    if (node !== null) {
      this.crates.forEach((c) => c.setEnabled(false));
      this.shownCrates = -1;
      if (this.grounded) { this.bundle.parent = this.winchB; this.bundle.rotation.set(0, 0, 0); this.bundle.position.set(0, 0, 0); this.grounded = false; }
    }
  }

  /** Whether the art holds the load. */
  get artLoad(): boolean { return this.art !== null; }

  /** Moves the art's load `down` below where it hangs at rest, in the rig's frame, and sizes it. */
  private driveArt(down: number, scale: number): void {
    const a = this.art;
    if (a === null) return;
    this.artDown = down;
    const parent = a.node.parent as TransformNode | null;
    a.node.scaling.copyFrom(a.scale).scaleInPlace(Math.max(0.001, scale));
    if (parent === null) return;
    this.root.computeWorldMatrix(true);
    parent.computeWorldMatrix(true);
    // the rig's "down" as a direction in the world, then in the node's parent's own space (the model carries its own scale and axes)
    Vector3.TransformNormalToRef(this.tmpA.set(0, -down, 0), this.root.getWorldMatrix(), this.tmpB);
    const inv = parent.getWorldMatrix().clone().invert();
    Vector3.TransformNormalToRef(this.tmpB, inv, this.tmpA);
    a.node.position.copyFrom(a.pos).addInPlace(this.tmpA);
  }

  /**
   * One frame. `belly` is the unit's lowest point in its own frame, `height` its height above the ground, `anchorA` / `anchorB` the x of the claw's winch and the sling (both on the centre line),
   * `groundY` the ground's height in scene space and `yaw` the unit's heading (for the bundle left standing on the ground). Art that has winch nodes gives `bellyA` / `bellyB`, the height each line
   * hangs from (the claw's hatch, the top of the art's load) where the picture's lowest point would be wrong once its load is shown, and `zA` / `zB` how far each is off the centre line.
   */
  update(pose: Pose, o: { belly: number; height: number; anchorA: number; anchorB: number; groundY: number; yaw: number; bellyA?: number; bellyB?: number; zA?: number; zB?: number }): void {
    const count = Math.min(Math.max(0, pose.supply), this.capacity);
    const art = this.art !== null;
    const bellyA = o.bellyA ?? o.belly;
    const bellyB = o.bellyB ?? o.belly;
    const clearance = o.height + (art ? Math.min(bellyA, bellyB) : o.belly) - 0.05;
    const sling0 = (art ? 0 : this.slingBase) + (art ? this.artDrop : this.bundleHeight(count));
    const reach = pose.gatherMode === 'deliver' ? Math.max(0, clearance - sling0) : Math.max(0, clearance - this.crate * 1.12);
    const r = rigPose({ mode: pose.gatherMode, progress: pose.gatherProgress, level: count, reach });

    // the claw's line
    const zA = o.zA ?? 0;
    const zB = o.zB ?? 0;
    this.winchA.position.set(o.anchorA, bellyA, zA);
    const lineA = Math.max(0.01, r.clawLine);
    this.cableA.scaling.y = lineA;
    this.cableA.position.y = -lineA / 2;
    this.cableA.setEnabled(r.clawLine > 0.02);
    this.clawNode.position.y = -r.clawLine - this.crate * 0.12;
    this.clawNode.setEnabled(r.clawLine > 0.02 || (pose.gatherMode === 'gather' && r.crate === 'held'));
    const open = r.clawOpen * 0.85 - 0.15;
    for (const p of this.prongs) p.rotation.z = open;
    // the crate on the claw swings into the bundle at the end of the interval
    if (r.crate === 'held') {
      const slot = bundleSlots(count + 1, this.crate)[count];
      // art that hangs its own load takes the crate up into it: the crate rises to the sling's top and the art's load (shown by `carrying`) takes its place
      const baseY = art ? bellyB - this.crate * 0.5 : o.belly - this.slingBase - this.bundleHeight(count);
      const tx = o.anchorB + (art ? 0 : slot?.x ?? 0);
      const ty = baseY + (art ? 0 : slot?.y ?? 0);
      const tz = art ? zB : slot?.z ?? 0;
      const e = r.stow * r.stow * (3 - 2 * r.stow);
      const hx = o.anchorA;
      const hy = bellyA - r.clawLine - this.crate * 0.62;
      this.held.position.set(hx + (tx - hx) * e, hy + (ty - hy) * e, zA + (tz - zA) * e);
      this.held.setEnabled(true);
    } else this.held.setEnabled(false);

    // the sling and the bundle
    this.winchB.position.set(o.anchorB, bellyB, zB);
    if (art) {
      // the art's load hangs flush under the hull: the line shows only as it lowers, the load goes down with it and is shrunk away as it is taken
      const lineB = r.slingExtra;
      this.cableB.scaling.y = Math.max(0.01, lineB);
      this.cableB.position.y = -Math.max(0.01, lineB) / 2;
      this.cableB.setEnabled(lineB > 0.02);
      this.hook.position.y = -lineB - this.crate * 0.05;
      this.hook.setEnabled(lineB > 0.02);
      this.hook.rotation.z = r.hookOpen ? 0.5 : 0;
      this.driveArt(r.slingExtra, r.bundleScale);
      return;
    }
    this.cableB.setEnabled(true);
    this.hook.setEnabled(true);
    const lineB = this.slingBase + r.slingExtra;
    this.cableB.scaling.y = lineB;
    this.cableB.position.y = -lineB / 2;
    this.hook.position.y = -lineB - this.crate * 0.05;
    this.hook.rotation.z = r.hookOpen ? 0.5 : 0;
    this.layoutBundle(count, r.bundleCount === 0);
    if (r.bundleGrounded && !this.grounded) {
      // let go: the bundle stands where it was set down, whatever the aircraft does next
      this.bundle.computeWorldMatrix(true);
      const at = this.bundle.getAbsolutePosition().clone();
      this.bundle.parent = null;
      this.bundle.position.set(at.x, o.groundY + 0.05, at.z);
      this.bundle.rotation.set(0, o.yaw, 0);
      this.grounded = true;
    } else if (!r.bundleGrounded && this.grounded) {
      this.bundle.parent = this.winchB;
      this.bundle.rotation.set(0, 0, 0);
      this.bundle.position.set(0, 0, 0);
      this.grounded = false;
    }
    this.bundle.scaling.setAll(Math.max(0.001, r.bundleScale));
    // the bundle's base is its origin: hanging, it sits below the end of the sling by its own height
    if (!this.grounded) this.bundle.position.y = -this.slingBase - r.slingExtra - this.bundleHeight(count);
  }

  private layoutBundle(count: number, empty: boolean): void {
    if (count === this.shownCrates) return;
    this.shownCrates = count;
    const slots = bundleSlots(count, this.crate);
    while (this.crates.length < count) this.crates.push(makeCrate(this.scene, `${this.bundle.name}${this.crates.length}`, this.crate, this.bundle));
    this.crates.forEach((c, i) => {
      const s = slots[i];
      c.setEnabled(s !== undefined);
      if (s !== undefined) writeVector(c.position, s.x, s.y, s.z);
    });
    void empty;
  }

  /** State for tests and QA: line lengths, the crates in the bundle, whether the bundle stands on the ground. */
  probe(): { artLoad: boolean; artDown: number; anchorA: number; anchorB: number; zA: number; zB: number; clawLine: number; sling: number; slingExtra: number; bundleCrates: number; held: boolean; grounded: boolean; clawOpen: number } {
    return {
      artLoad: this.art !== null,
      artDown: this.artDown,
      anchorA: this.winchA.position.x,
      anchorB: this.winchB.position.x,
      zA: this.winchA.position.z,
      zB: this.winchB.position.z,
      clawLine: this.cableA.isEnabled() ? this.cableA.scaling.y : 0,
      sling: this.cableB.scaling.y,
      slingExtra: this.cableB.scaling.y - this.slingBase,
      bundleCrates: this.crates.filter((c) => c.isEnabled()).length,
      held: this.held.isEnabled(),
      grounded: this.grounded,
      clawOpen: this.prongs[0]?.rotation.z ?? 0,
    };
  }

  dispose(): void {
    this.bundle.dispose(false, false);
    this.root.dispose(false, false);
  }
}
