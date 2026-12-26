// A construction site on screen (see `siteRules.ts` for the geometry and the timing): the foundation slab, the scaffold that climbs with the build, the deck at the reveal line,
// the height clip that shows the model in stages, dust and sparks while it is worked, and the flash and dust ring when it is done. One `Site` per structure under construction.
// The clip is `Material.clipPlane` on the materials of the model's own instance; the shared-material mode (`?instancing=1`) cannot clip one instance, so there the model keeps
// Zero Hour's lowering (the caller passes `canClip: false`) and the site still stands round it.
import { Color3, Material, Mesh, MultiMaterial, Plane, StandardMaterial, TransformNode, Vector3, VertexData, type AbstractMesh, type Scene } from '@babylonjs/core';
import type { PuffLayer } from './puffs';
import {
  SCAFFOLD_UNTIL, boxesToMesh, deckBoxes, edgePoint, levelHeight, revealFraction, scaffoldBoxes, siteDustRate, slabBoxes, type Footprint, type SiteBox,
} from './siteRules';

/** How long the scaffold and slab take to go once the building is finished. */
export const SITE_FINISH_MS = 750;

export interface Site {
  root: TransformNode;
  fp: Footprint;
  slab: Mesh;
  scaffold: Mesh | null;
  scaffoldMat: StandardMaterial | null;
  scaffoldHeight: number;
  deck: Mesh;
  /** The two clip planes: one for the model, one for the scaffold. Their `d` follows the reveal line. */
  modelPlane: Plane;
  scaffoldPlane: Plane;
  clipped: Set<Material>;
  dust: number;
  sparks: number;
  finishedAt: number | null;
  /** The last reveal height, local to the footprint's ground. */
  reveal: number;
  meshes: Mesh[];
}

function meshOf(scene: Scene, name: string, boxes: readonly SiteBox[], mat: Material, parent: TransformNode): Mesh {
  const data = boxesToMesh(boxes);
  const m = new Mesh(name, scene);
  const vd = new VertexData();
  vd.positions = data.positions; vd.normals = data.normals; vd.indices = data.indices; vd.colors = data.colors;
  vd.applyToMesh(m);
  m.material = mat;
  m.parent = parent;
  m.isPickable = false;
  m.alwaysSelectAsActiveMesh = true;
  return m;
}

/** The materials of every mesh under a node (a multi-material's sub-materials too). */
export function materialsUnder(node: TransformNode): Material[] {
  const out = new Set<Material>();
  for (const m of node.getChildMeshes() as AbstractMesh[]) {
    const mat = m.material;
    if (mat === null) continue;
    if (mat instanceof MultiMaterial) { for (const s of mat.subMaterials) if (s) out.add(s); } else out.add(mat);
  }
  return [...out];
}

export class SiteLook {
  private readonly baseMat: StandardMaterial;

  constructor(private readonly scene: Scene, private readonly puffs: PuffLayer) {
    const m = new StandardMaterial('siteBase', scene);
    m.diffuseColor = Color3.White();
    m.specularColor = new Color3(0.08, 0.08, 0.08);
    m.backFaceCulling = false;
    this.baseMat = m;
  }

  /** Starts the site of a structure: its slab, deck and (once the height is known) scaffold, parented to the structure's root so they turn with its heading. */
  begin(parent: TransformNode, id: number, fp: Footprint, height: number): Site {
    const root = new TransformNode(`site${id}`, this.scene);
    root.parent = parent;
    const slab = meshOf(this.scene, `site${id}Slab`, slabBoxes(fp), this.baseMat, root);
    const deck = meshOf(this.scene, `site${id}Deck`, deckBoxes(fp), this.baseMat, root);
    deck.setEnabled(false);
    const site: Site = {
      root, fp, slab, scaffold: null, scaffoldMat: null, scaffoldHeight: 0, deck, modelPlane: new Plane(0, 1, 0, 0), scaffoldPlane: new Plane(0, 1, 0, 0),
      clipped: new Set(), dust: 0, sparks: 0, finishedAt: null, reveal: 0, meshes: [slab, deck],
    };
    this.ensureScaffold(site, id, height);
    return site;
  }

  /** The model's real extent can differ from the sim footprint (it streams in, and a model rarely fills its footprint): the slab, deck and scaffold follow it when it moves by more than a tenth. */
  private ensureShape(site: Site, id: number, fp: Footprint): void {
    const near = (a: number, b: number): boolean => Math.abs(a - b) <= 0.1 * Math.max(a, b);
    if (near(fp.halfX, site.fp.halfX) && near(fp.halfZ, site.fp.halfZ)) return;
    site.fp = fp;
    const had = site.deck.isEnabled();
    for (const m of [site.slab, site.deck]) { site.meshes.splice(site.meshes.indexOf(m), 1); m.dispose(); }
    site.slab = meshOf(this.scene, `site${id}Slab`, slabBoxes(fp), this.baseMat, site.root);
    site.deck = meshOf(this.scene, `site${id}Deck`, deckBoxes(fp), this.baseMat, site.root);
    site.deck.setEnabled(had);
    site.meshes.push(site.slab, site.deck);
    site.scaffoldHeight = 0; // rebuilt below for the new footprint
  }

  private ensureScaffold(site: Site, id: number, height: number): void {
    if (site.scaffold !== null && site.scaffoldHeight > 0 && Math.abs(height - site.scaffoldHeight) < site.scaffoldHeight * 0.12) return;
    if (site.scaffold !== null) { site.meshes.splice(site.meshes.indexOf(site.scaffold), 1); site.scaffold.dispose(); site.scaffoldMat?.dispose(); }
    const mat = this.baseMat.clone(`site${id}ScaffoldMat`);
    mat.clipPlane = site.scaffoldPlane;
    site.scaffoldMat = mat;
    site.scaffoldHeight = height;
    const top = levelHeight(height) * Math.max(1, Math.ceil(height / levelHeight(height)));
    site.scaffold = meshOf(this.scene, `site${id}Scaffold`, scaffoldBoxes(site.fp, top), mat, site.root);
    site.meshes.push(site.scaffold);
  }

  /** One frame of a site that is being built. `top` is the finished model's height above the ground; `canClip` whether the model's materials are this instance's own. */
  update(site: Site, id: number, o: { percent: number; top: number; fp?: Footprint; groundY: number; model: TransformNode | null; canClip: boolean; dt: number }): void {
    const H = Math.max(6, o.top);
    if (o.fp !== undefined) this.ensureShape(site, id, o.fp);
    this.ensureScaffold(site, id, H);
    const reveal = revealFraction(o.percent) * H;
    site.reveal = reveal;
    const level = levelHeight(H);
    const scaffoldTop = o.percent >= SCAFFOLD_UNTIL ? H + level : Math.min(H + level, reveal + level * 1.2);
    site.modelPlane.d = -(o.groundY + reveal);
    site.scaffoldPlane.d = -(o.groundY + scaffoldTop);
    if (o.canClip && o.model !== null) {
      // parts of the model stream in while it is built: any material not clipped yet is clipped now
      for (const mat of materialsUnder(o.model)) if (!site.clipped.has(mat)) { mat.clipPlane = site.modelPlane; site.clipped.add(mat); }
    }
    site.deck.setEnabled(reveal > 0.5 && reveal < H * 0.995);
    site.deck.position.y = reveal;
    this.work(site, o.groundY, reveal, o.dt);
  }

  /** The crew at work: dust round the edge at the reveal line and bursts of welding sparks. */
  private work(site: Site, groundY: number, reveal: number, dt: number): void {
    site.dust += dt * siteDustRate(site.fp);
    site.sparks += dt * 7;
    site.root.computeWorldMatrix(true);
    const m = site.root.getWorldMatrix();
    const at = (u: number, up: number): Vector3 => {
      const [x, z] = edgePoint(site.fp, u);
      return Vector3.TransformCoordinates(new Vector3(x, up, z), m);
    };
    while (site.dust >= 1) {
      site.dust -= 1;
      const p = at(Math.random(), Math.max(1.5, reveal * 0.35 * Math.random()) + 1);
      this.puffs.emit('dust', p.x, p.y, p.z, { vy: 3 + Math.random() * 5, vx: (Math.random() - 0.5) * 5, vz: (Math.random() - 0.5) * 5, size: 6 + Math.random() * 5, life: 1.8 });
    }
    while (site.sparks >= 1) {
      site.sparks -= 1;
      const p = at(Math.random(), reveal + 1.5);
      for (let i = 0; i < 3; i++) this.puffs.emit('spark', p.x, p.y, p.z, { vx: (Math.random() - 0.5) * 40, vy: 10 + Math.random() * 28, vz: (Math.random() - 0.5) * 40, size: 1.5, life: 0.4, keep: 0.25 });
    }
    void groundY;
  }

  /** The build ended: the model unclips, the flash and the dust ring play, and the site starts to come down. */
  finish(site: Site, groundY: number, nowMs: number): void {
    if (site.finishedAt !== null) return;
    site.finishedAt = nowMs;
    for (const mat of site.clipped) mat.clipPlane = null;
    site.clipped.clear();
    site.deck.setEnabled(false);
    site.root.computeWorldMatrix(true);
    const c = Vector3.TransformCoordinates(Vector3.Zero(), site.root.getWorldMatrix());
    const r = Math.max(site.fp.halfX, site.fp.halfZ);
    this.puffs.emit('flash', c.x, groundY + site.scaffoldHeight * 0.45, c.z, { size: Math.max(30, r * 2.6), life: 0.6 });
    const n = Math.max(12, Math.min(40, Math.round((4 * (site.fp.halfX + site.fp.halfZ)) / 14)));
    const m = site.root.getWorldMatrix();
    for (let i = 0; i < n; i++) {
      const [x, z] = edgePoint(site.fp, i / n);
      const p = Vector3.TransformCoordinates(new Vector3(x, 2, z), m);
      const out = new Vector3(p.x - c.x, 0, p.z - c.z).normalize();
      this.puffs.emit('dust', p.x, groundY + 2, p.z, { vx: out.x * 16, vy: 5, vz: out.z * 16, size: 9 + Math.random() * 5, life: 1.6, keep: 0.5 });
      if (i % 2 === 0) this.puffs.emit('spark', p.x, groundY + 4, p.z, { vx: out.x * 20, vy: 28, vz: out.z * 20, size: 1.8, life: 0.5, keep: 0.3 });
    }
  }

  /** Fades a finished site out. Returns true once it is gone and has been disposed. */
  tickFinish(site: Site, nowMs: number): boolean {
    if (site.finishedAt === null) return false;
    const t = (nowMs - site.finishedAt) / SITE_FINISH_MS;
    if (t >= 1) { this.dispose(site); return true; }
    for (const m of site.meshes) m.visibility = 1 - t;
    return false;
  }

  /** Removes a site, and un-clips whatever it still clips (a structure destroyed or sold while it was being built). */
  dispose(site: Site): void {
    for (const mat of site.clipped) mat.clipPlane = null;
    site.clipped.clear();
    site.scaffoldMat?.dispose();
    for (const m of site.meshes) m.dispose();
    site.meshes.length = 0;
    site.root.dispose(false, false);
  }
}
